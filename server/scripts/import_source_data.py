#!/usr/bin/env python3
"""Convert the supplied CSV, XLSX, and DBF files into a curated server dataset."""

import csv
import json
import math
import re
import struct
import sys
import zipfile
from pathlib import Path
from xml.etree import ElementTree


NAMESPACES = {
    "main": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
    "rel": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
}


def text(value):
    return str(value or "").strip()


def number(value):
    try:
        result = float(text(value).replace(",", ""))
    except (TypeError, ValueError):
        return None
    return result if math.isfinite(result) else None


def xlsx_sheets(path):
    with zipfile.ZipFile(path) as archive:
        workbook = ElementTree.fromstring(archive.read("xl/workbook.xml"))
        relationships = ElementTree.fromstring(archive.read("xl/_rels/workbook.xml.rels"))
        targets = {item.attrib["Id"]: item.attrib["Target"] for item in relationships}
        shared_strings = []
        if "xl/sharedStrings.xml" in archive.namelist():
            strings = ElementTree.fromstring(archive.read("xl/sharedStrings.xml"))
            for item in strings.findall("main:si", NAMESPACES):
                shared_strings.append("".join(
                    part.text or ""
                    for part in item.iter(f"{{{NAMESPACES['main']}}}t")
                ))

        sheets = []
        for sheet in workbook.findall("main:sheets/main:sheet", NAMESPACES):
            target = targets[sheet.attrib[f"{{{NAMESPACES['rel']}}}id"]].lstrip("/")
            if not target.startswith("xl/"):
                target = f"xl/{target}"
            root = ElementTree.fromstring(archive.read(target))
            rows = []
            for row in root.findall(".//main:sheetData/main:row", NAMESPACES):
                values = {}
                for cell in row.findall("main:c", NAMESPACES):
                    ref = cell.attrib.get("r", "")
                    column = 0
                    for char in re.match(r"[A-Z]+", ref).group(0):
                        column = column * 26 + ord(char) - ord("A") + 1
                    column -= 1
                    value_node = cell.find("main:v", NAMESPACES)
                    value = value_node.text if value_node is not None else ""
                    if cell.attrib.get("t") == "s" and value:
                        value = shared_strings[int(value)]
                    elif cell.attrib.get("t") == "inlineStr":
                        value = "".join(
                            part.text or ""
                            for part in cell.iter(f"{{{NAMESPACES['main']}}}t")
                        )
                    values[column] = text(value)
                if values:
                    rows.append([
                        values.get(index, "")
                        for index in range(max(values) + 1)
                    ])
            sheets.append(rows)
        return sheets


def find_xlsx_with_header(paths, required):
    for path in paths:
        for rows in xlsx_sheets(path):
            for index, row in enumerate(rows):
                if set(required).issubset(set(row)):
                    headers = row
                    return headers, rows[index + 1:]
    raise ValueError(f"Could not find spreadsheet columns: {required}")


def records_from_rows(headers, rows):
    return [
        {header: row[index] if index < len(row) else "" for index, header in enumerate(headers)}
        for row in rows
        if any(text(value) for value in row)
    ]


def read_csv(path):
    with path.open("r", encoding="utf-8-sig", newline="") as stream:
        return list(csv.DictReader(stream))


def csv_by_headers(paths, required):
    for path in paths:
        if path.suffix.lower() != ".csv":
            continue
        rows = read_csv(path)
        if rows and set(required).issubset(set(rows[0])):
            return path, rows
    raise ValueError(f"Could not find CSV columns: {required}")


def decode_dbf_value(raw, field_type, encoding, decimals):
    value = raw.strip()
    if not value:
        return None
    if field_type in ("N", "F"):
        parsed = number(value.decode("ascii", "ignore"))
        if parsed is None:
            return None
        return int(parsed) if decimals == 0 else parsed
    if field_type == "L":
        return value[:1].upper() in (b"Y", b"T")
    try:
        return value.decode(encoding).strip()
    except UnicodeDecodeError:
        return value.decode("gb18030", "replace").strip()


def read_dbf(path):
    encoding = "utf-8"
    codepage = path.with_suffix(".cpg")
    if codepage.exists():
        declared = codepage.read_text(encoding="ascii", errors="ignore").strip()
        if declared:
            encoding = declared.lower().replace("-", "")
            if encoding in ("utf8", "65001"):
                encoding = "utf-8"
            elif encoding in ("936", "cp936", "gbk"):
                encoding = "gb18030"

    with path.open("rb") as stream:
        header = stream.read(32)
        if len(header) != 32:
            raise ValueError(f"Invalid DBF header: {path}")
        record_count = struct.unpack("<I", header[4:8])[0]
        header_length = struct.unpack("<H", header[8:10])[0]
        record_length = struct.unpack("<H", header[10:12])[0]
        fields = []
        while stream.tell() < header_length:
            descriptor = stream.read(32)
            if not descriptor or descriptor[0] == 13:
                break
            name_bytes = descriptor[:11].split(b"\0", 1)[0]
            try:
                name = name_bytes.decode(encoding).strip()
            except UnicodeDecodeError:
                name = name_bytes.decode("gb18030", "replace").strip()
            fields.append((
                name,
                descriptor[11:12].decode("ascii"),
                descriptor[16],
                descriptor[17],
            ))

        records = []
        for _ in range(record_count):
            raw_record = stream.read(record_length)
            if len(raw_record) != record_length or raw_record[:1] == b"*":
                continue
            offset = 1
            record = {}
            for name, field_type, length, decimals in fields:
                raw_value = raw_record[offset:offset + length]
                record[name] = decode_dbf_value(
                    raw_value, field_type, encoding, decimals
                )
                offset += length
            records.append(record)
    return records


def valid_location(longitude, latitude):
    longitude = number(longitude)
    latitude = number(latitude)
    if longitude is None or latitude is None:
        return None
    if not (-180 <= longitude <= 180 and -90 <= latitude <= 90):
        return None
    return [longitude, latitude]


def haversine_meters(first, second):
    lon1, lat1 = map(math.radians, first)
    lon2, lat2 = map(math.radians, second)
    lat_delta = lat2 - lat1
    lon_delta = lon2 - lon1
    value = (
        math.sin(lat_delta / 2) ** 2
        + math.cos(lat1) * math.cos(lat2) * math.sin(lon_delta / 2) ** 2
    )
    return 12_742_000 * math.atan2(math.sqrt(value), math.sqrt(1 - value))


def hospital_categories(value):
    return [
        segment.strip().split(";")[-1].strip()
        for item in text(value).split("|")
        for segment in [item]
    ]


def build_hospitals(branch_rows, specialties_rows):
    specialties = {}
    for row in specialties_rows:
        name = text(row.get("医院名称"))
        raw = text(row.get("优势医疗科室"))
        if not name or not raw:
            continue
        specialties[name] = list(dict.fromkeys(
            part.strip()
            for part in re.split(r"[、，,；;/\n]+", raw)
            if part.strip()
        ))

    grouped = {}
    all_by_name = {}
    for row in branch_rows:
        name = text(row.get("医院名称"))
        location = valid_location(row.get("经度"), row.get("纬度"))
        if name in specialties and location:
            all_by_name.setdefault(name, []).append((row, location, hospital_categories(row.get("类型"))))
        categories = hospital_categories(row.get("类型"))
        is_hospital = any(
            "综合医院" in category or "专科医院" in category
            for category in categories
        )
        if not name or not location or not is_hospital:
            continue
        grouped.setdefault(name, []).append((row, location, categories))

    hospitals = []
    for index, name in enumerate(sorted(specialties), start=1):
        candidates = grouped.get(name) or all_by_name.get(name, [])
        if not candidates:
            continue
        medoid = min(
            candidates,
            key=lambda candidate: sum(
                haversine_meters(candidate[1], other[1])
                for other in candidates
            ),
        )
        poi_id = text(medoid[0].get("POI_ID"))
        item = {
            "id": f"hospital-{index:02d}",
            "name": name,
            "level": (
                "三级甲等"
                if any("三级甲等医院" in category for row, _, categories in candidates for category in categories)
                else "等级待核验"
            ),
            "departments": specialties.get(name, []),
            "location": medoid[1],
            "branchCount": len(candidates),
            "poiId": poi_id,
            "locationNote": "医院POI记录的空间中位点，仅用于示意定位",
        }
        hospitals.append(item)
    return hospitals


def clean_price(value):
    parsed = number(value)
    if parsed is None or parsed <= 0:
        return None
    return round(parsed, 2)


def canonical_hospital_id(source_name, hospitals):
    normalized = re.sub(r"\s+", "", text(source_name))
    exact = [
        item for item in hospitals
        if re.sub(r"\s+", "", item["name"]) == normalized
    ]
    if len(exact) == 1:
        return exact[0]["id"]
    prefix_matches = [
        item for item in hospitals
        if normalized.startswith(re.sub(r"\s+", "", item["name"]))
        or re.sub(r"\s+", "", item["name"]).startswith(normalized)
    ]
    return prefix_matches[0]["id"] if len(prefix_matches) == 1 else None


def build_accommodations(rows, hospitals, amenity_counts):
    output = []
    for row in rows:
        name = text(row.get("name"))
        hospital_name = text(row.get("belong_hospital"))
        location = valid_location(row.get("lng"), row.get("lat"))
        hospital_id = canonical_hospital_id(hospital_name, hospitals)
        if not name or not location or not hospital_id:
            continue
        poi_id = text(row.get("poi_id"))
        output.append({
            "id": poi_id or f"stay-{len(output) + 1}",
            "hospitalId": hospital_id,
            "hospitalName": hospital_name,
            "name": name,
            "category": text(row.get("keytag")) or text(row.get("type")),
            "type": text(row.get("type")),
            "district": text(row.get("adname")),
            "address": text(row.get("address")),
            "location": location,
            "distanceMeters": number(row.get("distance")),
            "homestayDailyPrice": clean_price(row.get("民宿1日出租价格")),
            "singleRoomDailyPrice": clean_price(row.get("单人间1日价格")),
            "doubleRoomDailyPrice": clean_price(row.get("双人间1日价格")),
            "priceConfidence": text(row.get("价格可信度")),
            "amenities": amenity_counts.get(poi_id, {}),
        })
    return output


def build_simple_points(rows, name_key, type_key, keyword_key=None):
    output = []
    for index, row in enumerate(rows, start=1):
        location = valid_location(row.get("经度"), row.get("纬度"))
        name = text(row.get(name_key))
        if not location or not name:
            continue
        output.append({
            "id": text(row.get("POI_ID")) or f"point-{index}",
            "name": name,
            "category": text(row.get(type_key)),
            "keyword": text(row.get(keyword_key)) if keyword_key else "",
            "district": text(row.get("行政区")) or text(row.get("区域")),
            "address": text(row.get("地址")),
            "location": location,
        })
    return output


def build_policies(rows):
    output = []
    for row in rows:
        policy_id = text(row.get("policy_id"))
        if not re.fullmatch(r"P\d+_\d+", policy_id):
            continue
        policy = {
            "id": policy_id,
            "regionCode": text(row.get("insured_region_code")),
            "regionName": text(row.get("insured_region_name")),
            "insuranceType": text(row.get("insurance_type")),
            "medicalType": text(row.get("medical_type")),
            "hospitalLevel": text(row.get("hospital_level")),
            "deductible": number(row.get("deductible_元")),
            "reimbursementRatio": number(row.get("reimbursement_ratio_%")),
            "ceiling": number(row.get("ceiling_元")),
            "referralReductionPoints": number(row.get("remit_ratio_降幅百分点")),
            "nonReferralReductionPoints": number(row.get("non_remit_ratio_降幅百分点")),
            "longTermReductionPoints": number(row.get("long_term_ratio_降幅百分点")),
            "directSettlementAvailable": text(row.get("is_direct_settlement")) == "1",
            "sourceUrl": text(row.get("source_url")),
            "effectiveDate": text(row.get("effective_date")),
            "expiryDate": text(row.get("expiry_date")),
            "lastUpdated": text(row.get("last_updated")),
            "notes": text(row.get("notes")),
        }
        if all(policy[key] is not None for key in (
            "deductible", "reimbursementRatio", "ceiling",
            "referralReductionPoints", "nonReferralReductionPoints",
        )):
            output.append(policy)
    return output


def build_diseases(rows):
    output = []
    current_department_code = ""
    current_department = ""
    for row in rows:
        code = text(row.get("疾病编码"))
        name = text(row.get("病种名称"))
        if not code or not name or code == "疾病编码":
            continue
        if text(row.get("科室代码")):
            current_department_code = text(row.get("科室代码"))
        if text(row.get("归属科室")):
            current_department = text(row.get("归属科室"))
        eligibility = text(row.get("跨省结算"))
        if "可跨省" in eligibility:
            can_cross_province = True
        elif eligibility and eligibility not in ("—", "-", "不支持"):
            can_cross_province = None
        else:
            can_cross_province = False
        output.append({
            "id": code,
            "departmentCode": current_department_code,
            "department": current_department,
            "name": name,
            "canCrossProvince": can_cross_province,
        })
    return output


def amenity_counts_from_dbf(records):
    output = {}
    aliases = {
        "餐饮": "restaurants",
        "便利店": "convenienceStores",
        "医疗": "medicalFacilities",
        "公交车": "busStops",
        "公交站": "busStops",
        "地铁站": "metroStations",
        "公园": "parks",
    }
    for row in records:
        poi_id = text(row.get("poi_id"))
        if not poi_id:
            continue
        counts = {}
        for field, key in aliases.items():
            value = number(row.get(field))
            if value is not None:
                counts[key] = max(0, int(value))
        if counts:
            output[poi_id] = counts
    return output


def main():
    if len(sys.argv) != 2:
        raise SystemExit("Usage: python scripts/import_source_data.py <source-data-folder>")
    source_root = Path(sys.argv[1]).expanduser().resolve()
    if not source_root.is_dir():
        raise SystemExit(f"Source data folder does not exist: {source_root}")

    all_files = [path for path in source_root.rglob("*") if path.is_file()]
    spreadsheets = [path for path in all_files if path.suffix.lower() == ".xlsx"]
    csv_paths = [path for path in all_files if path.suffix.lower() == ".csv"]

    policy_headers, policy_rows = find_xlsx_with_header(spreadsheets, ["policy_id", "insured_region_name"])
    specialty_headers, specialty_rows = find_xlsx_with_header(spreadsheets, ["医院名称", "优势医疗科室"])
    disease_headers, disease_rows = find_xlsx_with_header(spreadsheets, ["疾病编码", "病种名称", "跨省结算"])
    policies = build_policies(records_from_rows(policy_headers, policy_rows))
    diseases = build_diseases(records_from_rows(disease_headers, disease_rows))
    specialties = records_from_rows(specialty_headers, specialty_rows)

    branch_path = next(
        path for path in csv_paths
        if path.name.lower() == "guangzhou_hospitals_branches.csv"
    )
    branch_rows = read_csv(branch_path)
    hospitals = build_hospitals(branch_rows, specialties)

    lodging_path, lodging_rows = csv_by_headers(
        csv_paths, ["belong_hospital", "poi_id", "lng", "lat", "单人间1日价格"]
    )
    transport_path, transport_rows = csv_by_headers(
        csv_paths, ["名称", "经度", "纬度", "所属分类码"]
    )
    care_path, care_rows = csv_by_headers(
        csv_paths, ["名称", "经度", "纬度", "搜索关键词"]
    )

    dbf_paths = [path for path in all_files if path.suffix.lower() == ".dbf"]
    house_dbf = next(
        path for path in dbf_paths
        if path.stem == "房源" and "网络分析" in str(path)
    )
    house_records = read_dbf(house_dbf)
    amenity_counts = amenity_counts_from_dbf(house_records)
    data = {
        "metadata": {
            "description": "Curated, privacy-filtered local source datasets.",
            "policySourceFile": "广东省及各地市异地就医参保政策表.xlsx",
            "hospitalSourceFile": branch_path.name,
            "hospitalSpecialtySourceFile": "广州医院优势科室.xlsx",
            "lodgingSourceFile": lodging_path.name,
            "transportSourceFile": transport_path.name,
            "careResourceSourceFile": care_path.name,
            "amenitySourceFile": "myData/convenience_stores.shp (excluded: attributes unverified)",
            "priceSourceNote": "房间价格为源表提供的每日估算价，不代表实时房态或成交价。",
            "coordinateNote": "空间点位用于本地演示；源文件含CGCS2000/WGS84/GCJ-02等标注，未进行统一测绘校准。",
            "excludedFields": [
                "telephone",
                "detail_tel",
                "photo_urls",
                "unverified convenience-store attributes",
            ],
        },
        "policies": policies,
        "diseases": diseases,
        "hospitals": hospitals,
        "accommodations": build_accommodations(lodging_rows, hospitals, amenity_counts),
        "transportHubs": build_simple_points(
            transport_rows, "名称", "类型", "所属分类码"
        ),
        "careResources": build_simple_points(
            care_rows, "名称", "类别", "搜索关键词"
        ),
        "amenities": [],
    }

    output_path = Path(__file__).resolve().parents[1] / "data" / "source-data.json"
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(
        json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )
    print(json.dumps({
        "output": str(output_path),
        "policies": len(policies),
        "policyRegions": len({item["regionName"] for item in policies}),
        "diseases": len(diseases),
        "hospitals": len(hospitals),
        "accommodations": len(data["accommodations"]),
        "transportHubs": len(data["transportHubs"]),
        "careResources": len(data["careResources"]),
        "amenities": len(data["amenities"]),
        "bytes": output_path.stat().st_size,
    }))


if __name__ == "__main__":
    main()
