# 日迹项目记忆

本页记录产品约定、存储兼容性和公开源码的验证范围。开发和回归使用合成样本及隔离实例。

## 产品与模块

日迹是自托管的私密日记。目标是接近 Day One 的原生浏览和编辑手感，保留多个日记本、日历补记、Markdown 与正文内媒体、读写离线恢复，以及独立的旅行足迹。已有 Day One 用户通过 JSON ZIP 迁移。服务由管理员建号，按账号隔离。

| 位置 | 责任与证据 |
| --- | --- |
| `src/` | React Web/PWA。`main.tsx` 从轻量索引加载摘要和全文，`Editor.tsx` 和 `drafts.ts` 处理草稿及同步。`vite.config.ts` 配置 Workbox，应用外壳可缓存，登录后的 API 数据由应用按需访问。 |
| `server/` | Fastify 路由、会话、SQLite 和文件。`main.ts` 管理 API 和修订校验，`model.ts` 写事务、初始化及升级表，`archive.ts` 管理 Day One ZIP、媒体及预览。 |
| `mobile/` | Flutter 界面与 Android 宿主。`lib/core/journal.dart` 管理按账号分区的 SQLite、草稿、同步和垃圾箱，`lib/core/api.dart` 使用同一服务协议，`lib/main.dart` 通过系统安全存储恢复会话。 |
| `gpx/`、`scripts/build-map.ts` | Rust 可执行程序处理、分类和导出轨迹。Leaflet 模板由 TypeScript 脚本同时供 Web 服务和 Android 构建使用。新旧轨迹 HTML 的数据兼容由 `server/travel.ts` 和移动端地图实现维护。 |
| `scripts/build-places.py`、`server/places.ts`、`server/place-search.ts` | PBF 可重建 SQLite R*Tree。坐标反查在本地完成。主动提交地址关键词时以 Photon 查询，参考坐标以 0.25 度取整，精确距离在服务内排序。浏览地图时底图提供方可看到瓦片区域与连接信息。 |
| `compose.yaml`、`compose.override.yaml`、`Dockerfile`、`deploy/` | 单个服务镜像及运行合同。各实例独立管理运行配置、代理和备份。 |

## 数据流与必须保留的行为

- Web 编辑把正文、字段和附件写入 IndexedDB，重连后同步。Web Locks 协调同浏览器并发，只有服务端确认后才标记已保存。PWA 缓存更新需考虑已打开页面的懒加载资源。
- Android 依据登录索引中的 `mobileSync: 1` 与条目 `rev`，经 `/api/calendar-journal/sync/read` 批量更新本地正文，未缓存原件按需读。草稿及附件写入本机后固定不可变 outbox 请求。失败重试复用写入标识和序号，收到回执后才能提交后续编辑。`pendingAddress` 随草稿保留，在后续前台同步前重试位置解析。
- 服务端用 `(owner, writer)` 标识 `editor_saves` 回执，将条目与回执放在同一 SQLite 事务。重复 `seq` 返回原回执，`rev` 冲突时保留本地稿，交由用户核对。`seq = 0` 表示取消，阻止迟到的创建请求。草稿删除、软删除、恢复和永久删除由客户端按现有版本及回执机制操作，垃圾箱保留 30 天。清理附件时核对账号内共享引用。
- 垃圾箱入口固定在 Android 抽屉和 Web/PWA 侧栏最底部。日记本较多时，菜单主体独立滚动。垃圾箱列表可打开完整的只读正文和附件，并可在列表恢复或永久删除。Android 复用 `EntryPage.trash`，正文的常规链接通过系统打开。Web/PWA 复用 `EntryArticle`，原设备上的垃圾箱草稿从 IndexedDB 读取本机快照和附件。
- 服务端通过 `GET /trash/:id` 和 `GET /trash/:id/media/:index`（均在 `/api/calendar-journal/` 下）提供账号内、保留期内的只读访问。垃圾箱附件沿用原件、预览、修订和 Range 下载合同。普通日记读写入口及编辑事务仅处理有效日记，恢复后可按新修订号编辑。浏览垃圾箱不会打开编辑器或创建草稿。其他设备删除前已存在的本机草稿按原冲突流程处理。垃圾箱里的服务端正文和未下载的附件需要服务器同步升级。
- 定位选择允许精确坐标和手动候选，改显示名称时保留原坐标。Web 处理独立批次的首图时间与 GPS，并允许读取同一 JPEG 中相符的内嵌 EXIF。Android 保留首图时间，若首图无 GPS，只从本批后续照片借用首个有效坐标并标明来源。相册原始位置权限与实时定位权限分别处理。旅行地图单指平移、双指缩放，播放时可暂停自动跟随。
- Day One JSON ZIP 按账号、日记本与 UUID 导入，保留正文内媒体顺序、时区、日期、位置、标签和源缺失附件占位。日记交换归档与旅行备份分别维护。旅行的 `travel/<账号 ID>/trips/` 与 `removed/` 包含原件、结果和清单，`library.sqlite3` 可重建，旧清单缺少 `revision` 时视为 `0`。保留历史归档格式及同账号校验。

## 中英文界面

- 2026-12-27 起，官网、各 Docker 交付入口、Web/PWA 和 Android 都维护简体中文和英文。修改界面、编辑器提示、错误或无障碍名称时同步两种资源。根目录 `README.md` 默认英文，与 `README.zh-CN.md` 顶部双向互链，内容同步。
- 首次和跟随系统只读系统语言列表的第一项。任何地区或字形的 `zh` 都以简体中文显示，其他语言和缺失值使用英文。选择 System、中文或 English 后立即切换，并保存在设备本地。Web 浏览器在同一来源的标签页间同步语言偏好。语言切换保留位置、日期存储、正文、附件、光标和同步状态，也保留系统键盘。
- Web 文案在 `src/messages.ts`，语言偏好与格式化环境在 `src/i18n.tsx`。编辑器更新无障碍名称、拼写语言、内嵌媒体和状态提示，渲染现有草稿。浏览器和操作系统负责键盘、媒体播放控件、日期输入控件及实际拼写词典。
- API 请求按当前客户端发 `Accept-Language: zh` 或 `en`。服务端按请求选择 `server/messages.ts`，保留 HTTP 状态、`{error}` 响应与原数据协议。错误响应同时带 `Content-Language`、`Vary: Accept-Language` 和可选的 `X-Journal-Message`，新网页据此实时重绘已有错误。旧客户端可读取原 `error` 字段。所有 Docker 构建与运行路径共享此行为。新的默认旅行标题随发起导入的语言生成一次；没有语言头的旧导入沿用原命名。
- 旅行地图共享双语模板 `gpx/map/`，在线地图支持 `/api/calendar-journal/trips/:id/map?lang=zh|en`，无参数时采用请求头。Android 自带地图将 `?lang=zh|en` 附在本地 WebView 页面地址上即可指定语言，旧调用仍能读取 `const tracks=` 轨迹数据。打开旧旅行时用当前播放器读取历史轨迹，独立 HTML 下载可离线切换。原始轨迹、CSV/KML 交换字段、历史 ZIP 成员和第三方地名保留其原格式。
- PWA 按当前语言链接两份清单之一，共用应用 ID、启动地址和安装范围。Workbox 预缓存两个清单和共享应用壳，新版本等待仍使用旧壳的窗口关闭后激活。已安装到桌面的应用名称和快捷方式由系统更新。
- 维护时回归首屏、320 像素窄屏、地区和字形、首选非中文而次选中文、未知和缺失、手选重开、恢复系统、编辑中的语言切换、离线恢复、地图和同一服务上的多客户端。Web 验证入口包括 `npm run build`、`npm test`、`npm run test:ui` 及两种 Compose 配置。新镜像使用内置双语资源，升级沿用现有数据路径和 UID/GID。

2026-12-27 使用合成数据验证 Web、API 和共享地图。Node 12 项、Rust 5 项和 Playwright 17 项通过，覆盖默认语言、并发客户端、窄屏、草稿、附件和地图进度。隔离 Compose 镜像额外通过两个中英文浏览器用例，具名 `tracks` 构建上下文也验证了双语清单和播放器资源。在 Chromium 中从公开版本 `1719179` 的 PWA 缓存更新到双语构建，并验证旧草稿与照片、新清单的离线缓存及 API 数据排除。验证范围不含原生设备上的系统拼写、输入法和已安装 PWA 图标名称刷新行为。

2026-12-27 将双语 README、官网、Web/PWA 及共享播放器、Android `1.6.0+12` 合入基线 `1719179`。集成工作树复验 Node 12 项、Rust 5 项、Playwright 17 项、Flutter 27 项、Flutter 静态分析及 Android 调试构建。Chromium 桌面和移动视口、WebKit 移动视口验证官网语言首选项、手动切换、英文直接入口及资源。合成的新旧轨迹均在在线地图、独立网页及 Android 模拟器 WebView 验证中英文播放。Android 使用同一 `geolocator_android` 版本，基线与集成版的 `:app:lintRelease` 均报告插件后台通知路径的 `NotificationPermission`。日迹定位使用前台单次读取，未增加通知权限或改动 Lint 配置。发行签名、覆盖安装及系统控件行为由实际发布环境验证。

## 兼容约束

- 保留服务根路径与 `/api/calendar-journal/`、`calendar_journal` Cookie 名称和路径、原有会话密钥和账号编号。代理保留 Host，TLS 下按原运行方案设置安全 Cookie。变更服务来源会改变浏览器草稿的来源范围和 Android 本地缓存分区。
- Compose 项目仍为 `calendar-journal`，运行镜像 `calendar-journal:local`，容器端口 8080，默认宿主机回环 8717，健康路径 `/health`。更新目录由仓库私有 `.env` 的 `DEPLOY_DIR` 设置。运行 `.env` 的 `DATA_DIR` 沿用原绝对路径并挂至 `/data`。旧库保留 `journal.sqlite`、`session.key`、`media/` 和 `travel/`，升级沿用 UID/GID。保留一个应用写进程。
- `entries.deleted_at`、清理队列表与索引由服务初始化时补齐。Android SQLite 从版本 1 升级到 2 增加 `bin`。回滚前检查旧版本解释新数据的行为。跨旧版回滚以隔离恢复结果为依据。
- Android 覆盖安装沿用原应用标识、签名与递增构建号。应用标识由 `JOURNAL_ANDROID_APPLICATION_ID` 配置，启动组件仍为应用标识下的 `MainActivity`。新建通用构建默认使用 `org.calendarjournal.app`。原会话键为 `session`，本机目录按服务器来源、用户 ID、账号名派生。私有安装包可在发布时设置登录页预填 `JOURNAL_DEFAULT_ORIGIN`。已安装账号优先使用既有登录配置。

## 验证入口

验证使用 Node 24.19、npm、Rust stable、Flutter 3.50.3、Dart 3.14.3 与 Android SDK 36。Android Lint 使用 JDK 21 以上。Web UI 测试使用 Playwright Chromium。

```sh
npm ci
npm run build
npm test
cargo test --locked --manifest-path gpx/Cargo.toml
npx playwright install chromium
npm run test:ui
docker compose -f compose.yaml -f compose.override.yaml config --quiet
docker build -t calendar-journal:local-check .
```

```sh
cd mobile
flutter pub get --enforce-lockfile
flutter analyze --no-pub
flutter test --no-pub
flutter build apk --debug --no-pub
```

关注正文和附件断线重启、确认响应丢失、跨端冲突、删除与取消的时序、旧 ZIP 和 GPX 文件、媒体引用和账号隔离。测试需要旧数据时，用早期源码生成合成库并升级副本。

网页回归覆盖小屏侧栏、垃圾箱深链、离线附件、恢复后编辑和跨端修订冲突。Android 回归覆盖垃圾箱导航、草稿恢复和同步重试。API 用例覆盖 30 天到期、账号隔离、原件和预览、恢复及永久删除。升级 Flutter 前应重新验证仍使用旧 Kotlin Gradle Plugin 的 `native_exif`。

2026-12-27 公开源码快照验证通过。Node 测试 8 项、Rust 5 项、Playwright 15 项、Flutter 21 项通过，Flutter 静态分析、Android 调试构建、Web/PWA 与 Docker 构建、Compose 配置和两种发布演练通过。回归使用合成日记、生成图片与轨迹，测试地址使用回环、保留域名或公开地名。

## 发布与维护

2026-12-27 新增独立的[日迹官网](https://gbcdef.github.io/calendar-journal/)。源码在 `site/`，Pages 工作流只上传该目录，从 `main` 的官网改动自动发布。用 Chromium 桌面、Android 视口和 WebKit iPhone 视口检查了项目子路径、键盘与触屏预览、常见问题、响应式布局和资源请求。截图来自隔离 Web 实例和 Android 模拟器，iOS 产品入口为浏览器与 PWA。发布记录见 [GitHub Actions](https://github.com/gbcdef/calendar-journal/actions/workflows/pages.yml)，素材、预览与发布回退见[官网维护说明](product-site.md)。

2026-12-27 为公开仓确认源码许可。Web/PWA、服务端、Flutter/Android、Rust 及其他自有代码统一采用 `AGPL-3.0-only`。根目录 [LICENSE](../LICENSE) 的英文全文与 GitHub Choose a License 收录的文本逐字节一致，并按 SPDX 文本核对全部条款。验证范围为源码许可和 npm、Cargo 元数据。Flutter 客户端的许可随仓库声明，第三方材料按各自条件分发，二进制产物的依赖与署名在实际分发前核对。[第三方声明](third-party-notices.md)

Web 更新与 Android 发布共用 `scripts/local-release.ts`，从仓库私有 `.env` 读取指定选项并提供演练。Vite 禁用项目环境变量注入，公开静态资源和 Docker 构建上下文使用白名单。安装包使用的签名证书和显式启用的预填地址可从产物读取。

权限、运行路径、更新和回滚见[运维说明](../deploy/README.md)。签名和客户端构建见[移动端说明](../mobile/README.md)。分发前参考[第三方声明](third-party-notices.md)。记录长期设计变化时注明日期、需求、源码入口、影响范围及验证结果。真实账号、地址、凭据、签名、导出、运行配置和发布产物保存在各部署方的私有目录。

Day One 官方客户端对导出 ZIP 特别是 PDF 扩展标记的反向导入，以及 iOS 原生宿主仍待验证。现有 iOS 入口为浏览器 PWA。真实签名覆盖安装、代理接入和完整区域地点库按实际发布环境验证。
