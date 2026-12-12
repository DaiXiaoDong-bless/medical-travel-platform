# 医居优选｜异地就医服务平台

Vue 3 + Fastify 全栈作品集项目，将异地就医政策、医院科室和周边空间数据整理为可查询的 API，并通过响应式页面与 Three.js 场景展示。医保结果仅供学习演示，不构成待遇承诺或办理依据。

```text
client/                    Vue 3 页面、组件、API 客户端与空间数据视图
server/                    Fastify API、数据校验与医保估算
server/data/source-data.json 经过筛选的本地数据集
server/scripts/             标准库数据导入脚本
shared/                     前后端共享类型
.github/workflows/ci.yml    GitHub Actions 类型检查与构建
server/vercel.json          Vercel API 数据文件打包配置
client/vercel.json          Vercel 单页应用路由配置
render.yaml                 Render 单服务部署配置（备用）
```

## 开发

需要 Node.js 20+、npm 和（重导入源数据时）Python 3：

```bash
npm install
npm run typecheck
npm run dev
```

- Vue 页面：`http://localhost:5173`
- Fastify 健康检查：`http://localhost:3000/health`

生产构建与类型检查：

```bash
npm run build
npm run typecheck
```

## 主要页面与 API

- 医保计算：`POST /api/reimbursement/calculate`
- 医保政策搜索：`GET /api/policies?keyword=...`
- 医院列表与科室筛选：`GET /api/hospitals?department=...`
- 下拉选项：`GET /api/options`
- 指定医院周边资源：`GET /api/spatial/nearby?hospitalId=...&radiusMeters=1000`
- 健康检查：`GET /health`

## 用户提供的数据

后端读取 `server/data/source-data.json`，而不是在 `server/src/data.ts` 中维护演示数据。可用用户提供的数据目录重新生成该文件：

```powershell
python .\server\scripts\import_source_data.py "C:\path\to\C2716 相关数据"
```

导入脚本只使用 Python 标准库，读取医保政策、疾病目录、医院、住宿、交通枢纽和陪护资源，并输出字段经过筛选的 JSON。当前数据包含 92 条政策、52 条疾病记录、10 家医院、1,429 条住宿、225 个交通枢纽和 293 条陪护资源。请勿手动修改生成的 JSON；更新源文件后重新运行导入命令。服务端启动时会用 Zod 校验该 JSON。原始表格不包含在仓库中。

数据边界需要在展示或面试说明中明确：

- 当前政策源表覆盖 20 个地区，但没有广州政策；不能据此推算广州待遇。医保结果是基于源表条件的学习估算，不是官方核定结果。跨省直接结算资格仍需以当地医保部门和权威目录为准。
- 住宿价格是源表记录的每日估算价，不是月租或实时房价。地图和 3D 页面会将其标注为“元/日”。
- 医院坐标是医院 POI 点位的代表位置，不保证是主入口；不同数据源的坐标系未完全确认统一。当前显示的距离是坐标直线距离，不是道路距离。
- 源数据没有可用于导航的道路网络；地图和 3D 场景中的道路仅为视觉示意，不提供步行或驾车路线。
- 便民设施点文件的属性列与记录内容不匹配，暂不展示该层数据；不要把它标成便利店或修补成推测名称。联系电话和图片链接等非展示必需字段不会导出到 JSON。

地图模块按需加载，不会增加首屏 JavaScript。地图页通过 Fastify 查询医院、住宿、交通枢纽和陪护资源，支持医院与半径筛选、图层开关和点位详情。便民设施点文件的属性未通过核验，因此不展示该层。

Three.js Demo 也是独立的懒加载页面：使用医院和住宿点位的经纬度构建局部 3D 场景，支持医院与搜索半径切换、OrbitControls、点位拾取、详情联动和导入单文件 GLB 医院模型。真实数据点位与程序生成的建筑示意模型是两回事；GLB 导入仅在当前浏览器会话中有效。

## 性能与数据边界

- 地图组件使用动态导入，医保首屏不加载地图代码。
- Three.js 场景组件通过动态导入隔离；只有进入 3D 页面时才下载 Three.js 场景代码，只有选择 GLB 文件时才动态加载 GLTFLoader。渲染器限制设备像素比，并在组件卸载时释放资源。
- 页面不从第三方字体 CDN 加载字体，避免外部请求阻塞首屏。
- 独立的初始化 API 并行请求。
- 前后端共享 API 类型，减少字段不一致。
- 当前服务端将清洗后的 JSON 加载到内存；数据规模扩大后应迁移到数据库，并按范围、分页查询，避免一次返回或渲染过多地图要素。

接入正式业务前，需要持续核验数据来源、更新时间与坐标系，并补充数据库持久化、权威疾病结算目录及基于正式路网的路线规划。

GLB 模型应尽量控制网格面数和贴图尺寸；带外部纹理引用的 `.gltf` 不等同于单文件 `.glb`。Draco 压缩模型需要另行配置解码器，模型资产正式接入前应由美术/产品团队确认尺寸单位、朝向、原点和授权。

## 线上演示部署（Vercel）

Vercel 支持 Fastify 与 Vite。此仓库是 npm workspaces 单仓库，部署时在同一个 GitHub 仓库上创建两个 Vercel Project：

1. API 项目名可设为 `medical-travel-api`，Root Directory 选 `server`。保持默认的 Fastify 检测和构建设置；`server/vercel.json` 会将经过筛选的 JSON 数据包含进函数包。
2. Web 项目名可设为 `medical-travel-web`，Root Directory 选 `client`，框架选择 Vite。先部署 API，再为 Web 项目添加环境变量 `VITE_API_BASE_URL`，值为 API 的公开 HTTPS 域名（不要在末尾加 `/`），然后重新部署 Web。
3. 复制 Web 的公开 HTTPS 域名，在 API 项目的 Environment Variables 添加 `CORS_ORIGIN`，值为该域名；重新部署 API。它限制浏览器只允许作品集网站跨域访问 API。
4. 在 API 域名打开 `/health` 应得到 `{"status":"ok"}`；访问 Web 域名并检查政策、地图与 3D 页面。

本地开发时 `VITE_API_BASE_URL` 留空，Vite 仍会将 `/api` 代理到本机 Fastify。`client/.env.example` 仅用于说明变量名，不含密钥。不要把任何实际凭据写入代码或提交 `.env` 文件。GitHub Actions 会在推送和 Pull Request 时运行类型检查与构建。

Render 的单服务 `render.yaml` 配置仍保留为备用方案；如果 Render 账户要求不便提供的银行卡验证，可以不使用它。部署前请确认有权公开整理后的数据；免费方案也有平台使用限制。
