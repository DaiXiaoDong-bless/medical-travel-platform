<script setup lang="ts">
import type { ReimbursementResult } from '@medical-travel/shared'

defineProps<{
  result: ReimbursementResult | null
}>()

function money(value: number) {
  return value.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}
</script>

<template>
  <section class="surface result-panel">
    <div class="section-heading">
      <div>
        <p class="eyebrow">ESTIMATED RESULT</p>
        <h2>报销计算结果</h2>
      </div>
      <span class="section-icon result-icon" aria-hidden="true">↗</span>
    </div>

    <div class="result-grid">
      <article class="result-tile reimbursement-tile">
        <span class="tile-label">可报销金额范围</span>
        <strong v-if="result" class="tile-value">
          {{ money(result.reimbursement.min) }}<small> — </small>{{ money(result.reimbursement.max) }}
        </strong>
        <strong v-else class="tile-value placeholder-value">等待计算</strong>
        <span class="tile-footnote">估算金额 · 元</span>
      </article>
      <article class="result-tile payment-tile">
        <span class="tile-label">个人支付金额范围</span>
        <strong v-if="result" class="tile-value">
          {{ money(result.personalPay.min) }}<small> — </small>{{ money(result.personalPay.max) }}
        </strong>
        <strong v-else class="tile-value placeholder-value">等待计算</strong>
        <span class="tile-footnote">估算金额 · 元</span>
      </article>
    </div>

    <div class="policy-detail">
      <div class="subheading">
        <h3>适用政策明细</h3>
        <span v-if="result" class="policy-badge">已匹配</span>
      </div>
      <dl v-if="result" class="policy-facts">
        <div><dt>参保地区</dt><dd>{{ result.policy.regionName }}</dd></div>
        <div><dt>医保类型</dt><dd>{{ result.policy.insuranceType }}</dd></div>
        <div><dt>医疗类型</dt><dd>{{ result.policy.medicalType }}</dd></div>
        <div><dt>医院等级</dt><dd>{{ result.policy.hospitalLevel }}</dd></div>
        <div><dt>起付线</dt><dd>{{ money(result.policy.deductible) }} 元</dd></div>
        <div><dt>报销比例</dt><dd>{{ result.policy.reimbursementRatio }}%</dd></div>
        <div><dt>年度封顶线</dt><dd>{{ money(result.policy.ceiling) }} 元</dd></div>
        <div><dt>转诊降幅</dt><dd>{{ result.policy.referralReductionPoints }} 个百分点</dd></div>
        <div><dt>自行就医降幅</dt><dd>{{ result.policy.nonReferralReductionPoints }} 个百分点</dd></div>
        <div><dt>直接结算</dt><dd>{{ result.policy.directSettlementAvailable ? '数据标记为支持' : '数据标记为不支持' }}</dd></div>
        <div class="fact-wide"><dt>政策有效期</dt><dd>{{ result.policy.effectiveDate }} 至 {{ result.policy.expiryDate }}</dd></div>
        <div class="fact-wide"><dt>源表更新时间</dt><dd>{{ result.policy.lastUpdated }}</dd></div>
        <div v-if="result.policy.notes" class="fact-wide"><dt>源表备注</dt><dd>{{ result.policy.notes }}</dd></div>
        <div v-if="result.policy.sourceUrl" class="fact-wide">
          <dt>来源链接</dt>
          <dd><a :href="result.policy.sourceUrl" target="_blank" rel="noopener noreferrer">查看源表引用 ↗</a></dd>
        </div>
      </dl>
      <p v-else class="empty-state result-empty">填写就医信息并计算后，这里会显示政策详情。</p>
    </div>

    <div
      v-if="result?.crossProvinceSettlement !== null && result"
      class="settlement-tip"
      :class="{ warning: !result.crossProvinceSettlement }"
      role="status"
    >
      <span aria-hidden="true">{{ result.crossProvinceSettlement ? '✓' : '!' }}</span>
      {{ result.crossProvinceSettlement ? '疾病对照表标记为支持跨省结算' : '疾病对照表标记为暂不支持跨省结算' }}
    </div>
    <p v-else-if="result" class="disclaimer settlement-disclaimer">
      未在导入的疾病对照表中找到该疾病，跨省直接结算资格需向参保地医保经办机构核实。
    </p>
  </section>
</template>
