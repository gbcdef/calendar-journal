# 日迹 · Calendar Journal

自托管私人日记，提供 Web/PWA 和原生 Android 客户端。网页桌面端采用日记本、时间列表和阅读区三栏布局，手机端分步浏览。支持日期和月历定位、星标与置顶、全文子串检索、标签、地点与天气展示、Markdown 编辑与预览、照片拼图与原图灯箱、音视频播放和 PDF 附件。

[日迹官网 · 产品截图与功能介绍](https://gbcdef.github.io/calendar-journal/)

开始迭代时先读[项目记忆](docs/project-memory.md)，其中记录模块边界、同步协议、兼容约束和验收路径。部署人员还可查阅[运维与回滚说明](deploy/README.md)。

前后端均使用 TypeScript 严格模式。Node.js 24 直接运行可擦除类型的服务端代码，SQLite 使用 node:sqlite。复用 [Fastify](https://github.com/fastify/fastify) 的会话、限速、multipart、静态文件与分段下载插件，以及 [CodeMirror](https://github.com/uiwjs/react-codemirror)、[react-markdown](https://github.com/remarkjs/react-markdown)、[DayPicker](https://github.com/gpbl/react-day-picker)、[React Photo Album](https://github.com/igordanchenko/react-photo-album)、[Yet Another React Lightbox](https://github.com/igordanchenko/yet-another-react-lightbox) 和 sharp。资源随应用构建，无需托管账户或远程 CDN。

## Android App

日迹 Android 版可从左侧菜单切换全部日记、日历、媒体库、旅行足迹、星标和各日记本，支持按日期补写、离线写作、照片与位置。获取管理员提供的 APK 后，填写服务器地址并用原账号登录。[使用、同步与构建说明](mobile/README.md)

## 全新部署

首次部署时，在仓库根目录以 0600 权限从 `.env.example` 创建 `.env`。已有文件时直接编辑。将 `APP_UID` 和 `APP_GID` 分别设为数据目录的属主和属组，通常可用 `id -u` 与 `id -g` 获取。以下以默认数据目录为例。

```sh
(umask 077; cp -n .env.example .env)
```

配置好容器用户后执行。

```sh
mkdir -p data
docker compose build
docker compose run --rm -T web node server/cli.ts init
docker compose up -d --wait
```

### 本地部署更新

在仓库的 `.env` 中用 `DEPLOY_DIR` 指定已有 Compose 实例的绝对运行目录。先执行 `make deploy-dry-run` 检查仓库配置，更新时执行 `make deploy local`（简写 `make deploy`）。发布会构建镜像，将 Compose 和运维文件复制到运行目录并等待健康检查。运行目录的 `.env` 继续提供既有数据路径、容器用户和端口。[配置、更新与回滚](deploy/README.md)

打开 <http://127.0.0.1:8717/>，用户名为 `admin`，初始密码由 init 生成并输出一次。init 只允许在空用户库执行。可在 .env 中设置 PORT 和 DATA_DIR，后者必须由容器 UID 可读写。默认只发布在回环地址。接入 HTTPS 时应保留原始 Host，设置 SECURE_COOKIE=1，按需配置反向代理上传限制和超时。

- 点阅读页或编辑页的垃圾桶可将当前日记移入垃圾箱。侧栏最底部的「垃圾箱」可打开完整的只读日记，也可恢复或永久删除。恢复后可继续编辑。保留期从移入时算起，共 30 天。垃圾箱里的日记不计入搜索、日历和导出。仅存在本机的草稿可在原设备查看和恢复。
- 左下角账号菜单可更改本人密码、导出本人的所有日记本。管理员可以创建普通账号、设置初始密码和重置用户密码。密码至少 10 位，使用带随机盐的 scrypt。改密使其他登录会话失效。无注册或邮件找回入口。
- 若管理员本人无法登录，在受信任的主机终端执行 `docker compose exec web node server/cli.ts reset-admin`，妥善保管输出的新密码。
- 用日记本标题旁的加号新建，名称旁的省略号改名、换色或删除空日记本。编辑日记时可修改时间、切换日记本、添加媒体和标签。支持 Cmd/Ctrl+S。月历可以点选年、月，选中某天后可为该日补记。

## 手机桌面、编辑与连续日历

- 用手机浏览器打开 HTTPS 入口，登录后从账号设置选择「添加到主屏幕」。Android 也可以在浏览器菜单选择「安装应用」。iPhone 在 Safari 的分享菜单选择「添加到主屏幕」，启用「作为 Web App 打开」。独立打开后可能需要重新登录。部分系统支持长按图标选「新建日记」。
- 在阅读区点铅笔就地编辑。新建使用独立页面 `/#/new`，编辑状态地址为 `/#/edit/日记编号`。正文、附件和表单字段会随编辑写入本机草稿，停笔约一秒开始同步。「已保存」表示服务器已确认。点「保存」或按 Cmd/Ctrl+S 可立即同步并退出。多设备编辑发生版本冲突时，可将本机草稿另存为新日记。
- 主日历可上下连续滚动，也可以用顶部年月或「今天」快速定位。选中某日后用「返回日历」回到原位置。侧边栏保留小月历。
- 日历、列表和媒体库使用 TanStack Virtual 按视口渲染。首屏只取全库轻量索引，摘要分批读取，正文和编辑器按需加载。搜索由服务器按当前用户筛选。列表和日历使用最长边 256 像素的按需缩略图，阅读区使用最长边 1280 像素预览。
- 应用外壳和脚本由 Workbox 缓存。已打开的编辑器使用单独的 IndexedDB 保存当前账号的草稿，可在断网时继续输入或在原标签页刷新恢复。联网后自动同步。关闭浏览器后，在同一浏览器重新登录原账号也可继续同步。浏览其他日记和导入依赖在线服务。

## 在正文中放置媒体

- 点选插入位置，点击「插入媒体」，可一次选择多张照片。也可以粘贴剪贴板中的图片文件，或将桌面文件拖入正文。编辑区用缩略图或媒体类型标注位置。预览和阅读按正文顺序展示，相邻照片自动拼图，两组图片之间写入文字即可分开。
- 在手机编辑区长按图片约 0.4 秒，看到浮动缩略图后拖到蓝色指示线处松手。靠近编辑区上下边缘会自动滚动，拖出编辑区松手可取消。也可点「移动」，在正文中点选新位置，再按「移到光标处」。桌面上也可以直接拖动。点「移除」并保存后才会解除日记和该附件的关联。
- 原始记录没有位置的媒体，以及被全选替换正文移出文本的附件，会保留在「文末附件」。可以用「插入光标处」放回正文。新增媒体随草稿写入本机，自动同步时上传。服务器已确认的附件按标识复用。

## 照片时间与定位

- 新建日记时向浏览器请求一次当前定位，需要 HTTPS 或本机回环地址及定位授权。可以点「重新定位」或 × 清除，拒绝授权或定位超时仍可写日记。修改旧日记时保留原位置，除非主动更改。保存时使用页面上已取得的位置，尚在定位时可稍等地址出现再保存。
- 选择、粘贴或拖入照片时，按需加载 exifr 读取本批首张照片的拍摄时间和 GPS。主 EXIF 的坐标无效时，会检查同一 JPEG 内拍摄时间、相机品牌和型号相符的内嵌 EXIF。每批独立处理，首张两项都缺失时不显示提示，移除首张也不会顺延到其他照片。编辑已有日记可以点「读取已有首张照片的时间和位置」，从保存的原件重新读取，再决定是否采用。
- 在同一条提示中预览拍摄时间和拍摄位置。点「采用照片信息」一次替换日记的创建时间和位置，点「保留原值」跳过整批。若只读到一项，仅替换该项，提示会说明另一项沿用日记原值。支持常见的 EXIF 拍摄时区偏移，缺失时优先使用拍摄地时区，其次使用日记时区。确认后可以手动修改日期或清除位置。清除日记位置不会移除照片原件内的 EXIF。
- 根据手机和照片坐标自动查地名时，精确坐标只发给本服务的登录接口。启用离线地点库后，优先匹配坐标落入的小区、商场、公园等范围，再查附近道路和地标。定位误差超过 120 米、地图覆盖不足等情况会退回城市、区县或坐标。室内 GPS 漂移、地图偏差及缺失都可能影响结果。
- 点编辑页地点名称展开列表，在 200 米内选择其他地点或手填名称。本人日记中 80 米内的历史地名也可供选择，不会自动套用。选名不会把原始坐标改成地点中心。保存时将经纬度、显示名称和可用的地址写入 Day One 的 location 字段，可按地名或道路检索并随 ZIP 导出。
- 点编辑页位置栏的「搜索」，输入地址或地名并提交。列表按名称匹配度和距离综合排序，优先参考当前定位，无法定位时参考日记位置。核对候选的国家、省、市、区等信息后点选，地图按地点范围缩放。可返回列表重新选择，点「使用此位置」才会替换日记位置。地图数据可能只匹配到街道，保存前请核对图钉。
- 搜索需联网。提交时日迹服务向 [Photon](https://photon.komoot.io/) 发送关键词和可用的参考区域（经纬度取整到最近的 0.25 度），服务器再按精确距离排序。预览时浏览器从 OpenStreetMap 或备用 [FOSSGIS](https://tile.openstreetmap.de/) 请求地图瓦片，底图服务可以看到视野范围和 IP。

### 构建离线地点库

应用只读打开容器 /data/places.sqlite。该库可独立重建，和私人日记分开存放。没有安装时仍可使用原行政区、城市和历史地名。数据来自 [Geofabrik 地图提取](https://download.geofabrik.de/asia/china.html)，© [OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)，适用 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)。只索引带名称的节点、道路和闭合路径，部分复杂多边形和无名称对象不在库中。从坐标自动查地名的过程不调用外部地图 API。

下载需要的区域 PBF，并核对提供方的校验和。支持一次传入多个分区文件。离线构建脚本用 uv 管理 pyosmium 依赖，运行容器无需 Python。以下使用默认数据目录和占位 PBF 路径。完整中国区构建需额外为临时节点索引预留数 GB 空间。

```sh
uv run scripts/build-places.py ./data/places-new.sqlite /path/to/region-latest.osm.pbf
mv ./data/places-new.sqlite ./data/places.sqlite
docker compose restart web
```

先确认脚本成功结束再替换文件。更新时按上述步骤从新 PBF 重建，保留上一份索引即可回滚。不要操作 journal.sqlite。

## 旅行足迹

从左侧「媒体库」下方打开「旅行足迹」或访问 `/#/trips`。每个日迹账号有独立的旅行库，与日记本筛选、Day One 导入导出及独立 travel-gpx 服务分开。

- 点「导入 GPX」，多选或拖入同一趟旅行的 GPX 1.1 文件。每个轨迹点需要带时区的时间。每批 1 至 100 份，最多 12 万个点，整个请求上限 32 MiB。留空名称会用出发日期命名。整批重复会打开已有旅行。同批重名、内容重复或任一文件无效时整批退回。
- 可按名称和行程覆盖日期筛选。在列表或地图上编辑名称、添加原件、移除或撤销移除，保存后生效。只改名保留已有统计，增删文件会重新处理。原件按字节保存，移除的原件独立归档。修改旅行不改变链接。
- 绿色表示步行，蓝色表示坐车。按真实时间排序，行程按起点当地日期归组。连续点间隔超过 300 秒、同时间位置不同、明显跳变或原始轨迹分段都会断开。分类结合位移、设备速度、水平精度和短暂停车，默认候选速度为 10 km/h。切换方式共享端点，距离只计一次。跑步、慢车、骑行和漂移可能误判。
- 点日期、出行方式、行程或路线筛选，再点取消。手机上点「行程」展开明细。「查看全部」重置筛选。播放器支持拖动和 1 至 600 倍回放，计入段内停留。跨段距离达到 100 米或屏幕距离达到 48 像素时，光标用 500 毫秒过渡，不补线、不计入时长和里程。
- 地图右侧支持重新定位、切换底图、缩放。日本地区默认使用[国土地理院](https://maps.gsi.go.jp/development/ichiran.html)底图，可切换标准地图或航拍。其他地区默认使用 [OpenStreetMap](https://www.openstreetmap.org/copyright)。在线底图服务会收到瓦片范围和 IP。缩略图在本地生成。
- 「旅行文件」提供原件、合并及分类 GPX、双色 KML、行程 CSV、独立 HTML 和整趟旅行 ZIP。独立网页内置 Leaflet、轨迹和播放器，可脱离服务器打开，离线使用「无底图」。分享前注意这些文件包含精确位置和时间。

### 备份及恢复

完整备份 `DATA_DIR/travel/<账号数字 ID>/`，包含 `trips/`、`removed/` 和可重建的 `library.sqlite3`。每趟旅行的 `manifest.json`、`originals/`、`processed/` 和 `preview.svg` 是恢复依据。恢复可信的单趟 ZIP 时，停服后解压到对应账号的 `trips/` 下新的独立目录，使清单位于该目录第一层。重启后首次读取该账号旅行时重建索引。兼容原版清单，缺少 revision 时按 0 处理。不要将同一旅行恢复两次。移除的原件存放在 `removed/<旅行 ID>/<SHA-256>/`，可手动重新添加。整趟 ZIP 不包含移除归档。

### 开发及命令行

React 和 Fastify 使用严格模式 TypeScript。地图脚本和 Leaflet 许可证由 `scripts/build-map.ts` 内嵌到模板，Rust 编译时读入模板。修改地图后执行 `npm run build:gpx`，已有旅行保存的是导入当时的地图。用新生成的 HTML 验证。服务端通过独立进程运行同一个 Rust 程序，只支持单个 Web 进程对本地数据目录写入。

```sh
npm ci
npm run build
cargo test --locked --manifest-path gpx/Cargo.toml
gpx/target/release/travel-gpx --speed 10 --gap 300 -o data/demo /path/to/trip/*.gpx
gpx/target/release/travel-gpx --render data/demo/merged.gpx -o data/demo/replay.html
```

默认 Docker 多阶段构建在 Rust 镜像内编译。若无法拉取 Rust 构建镜像，Apple Silicon 可用本机 rustup 交叉编译 Linux ARM64 后，通过 Docker BuildKit 的具名上下文替代 tracks 阶段。以下命令只构建测试镜像，不启动服务。

```sh
npm ci
npm run build:map
rustup target add aarch64-unknown-linux-musl
CARGO_TARGET_AARCH64_UNKNOWN_LINUX_MUSL_LINKER=rust-lld cargo build --release --locked --manifest-path gpx/Cargo.toml --target aarch64-unknown-linux-musl
context=$(mktemp -d)
mkdir -p "$context/app/gpx/target/release"
cp gpx/target/aarch64-unknown-linux-musl/release/travel-gpx "$context/app/gpx/target/release/"
docker build --build-context tracks="$context" -t calendar-journal:gpx-arm-check .
```

## Day One ZIP

从 Day One 导出包含媒体的 JSON ZIP，登录目标账号后选择「导入 Day One」。网页接受单个至多 8 GiB 的 ZIP，解压后总量限制 16 GiB，每个 JSON 小于 128 MiB。上传需预留压缩包临时空间。也可通过只读挂载直接导入，避免上传暂存。

```sh
docker compose run --rm -T -v "$PWD/Export-DayOne.zip:/input.zip:ro" web node server/cli.ts import admin /input.zip
```

- 每份 JSON 的文件名对应一个日记本，含 entries 数组，支持外层文件夹。按账号合并同名日记本、按 UUID 跳过已有日记。重复导入保留本地修改，已删除的记录在重新导入时可重新出现。
- 保留日期、时区、Markdown、富文本原始字段、地点、天气、星标、置顶和标签。用创建时间和原时区计算日历日期。阅读器按 Day One Markdown 的 dayone-moment 引用放置媒体，外部图片显示为链接。编辑正文或附件时按正文顺序同步 orderInEntry，清除已失效的 richText。照片、视频和录音引用沿用导出包中的格式。PDF 的位置使用应用扩展标记，官方客户端支持情况未知。
- 按媒体 MD5 或标识符匹配 photos、videos、audios、thumbnails 和 pdfAttachments。按用户和 SHA-256 存放原件，缺失附件显示占位，预览自动生成。未做音视频转码，播放、HEIC 预览能力取决于浏览器和 sharp 编解码支持。导入与导出针对 Day One JSON 1.0 ZIP；不处理加密备份、PDF 日记导出或云同步。未在官方客户端做反向导入验收。
- 移入垃圾箱后通过垃圾箱读取附件。到期或永久删除时，服务端核对同账号内的共享引用并清理失去引用的原件。异常中断的导入可能遗留无引用文件。不要手工按单篇删除原件。

## 备份与开发

数据目录包含 journal.sqlite、可能存在的 WAL/SHM 文件、media/、previews/ 和 session.key。停止 web 后备份整个目录，再启动 web。恢复时在停机状态下恢复整份备份和正确的文件权限。会话密钥需保密。SQLite 和媒体文件本身没有应用层加密。备份时一并保留 travel/ 旅行数据。日记 ZIP 不包含用户密码与应用配置。

开发使用 Node 24.19、npm 和 Rust stable（含 Cargo）。运行 `npm ci && npm run build`，再用 `node server/cli.ts init` 初始化独立的本地 data/，用 `HOST=127.0.0.1 npm start` 运行后端。另一个终端运行 `npm run dev`，Vite 将 /api 转到 8080。开发时不要指向生产数据目录。

```sh
npm run build
npm test
npx playwright install chromium
npm run test:ui
```

也可以用 CHROMIUM 指定现有 Chromium 可执行文件。测试使用合成数据、临时目录和独立服务。源码只提交脱敏的 `.env.example`。私人配置、签名、导出和构建产物存放在受保护的本机目录。Web 从同一来源读取 API，Vite 禁用项目环境变量注入，公开静态目录只接收应用图标。Docker 使用白名单构建上下文。

## 许可证

日迹自有代码统一采用 GNU Affero General Public License 第 3 版（SPDX：`AGPL-3.0-only`），涵盖 Web/PWA、服务端、Flutter/Android 客户端、Rust 轨迹处理工具及仓库内其他自有代码。[许可证全文](LICENSE)

第三方材料适用各自的许可与署名要求。地图、模板、图标和构建依赖的分发条件见[第三方声明](docs/third-party-notices.md)。
