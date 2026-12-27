# 第三方材料与许可

## 源码与构建依赖

- Android 工程含 Flutter 项目模板生成的配置和资源。模板的版权声明及 BSD 3-Clause 条款随源码保留。[Flutter 模板许可证](licenses/flutter-bsd-3-clause.txt)
- Web 地图和旅行回放使用 Leaflet。生成独立行程 HTML 时会嵌入 Leaflet 的 BSD 2-Clause 声明。Web 图标通过 Lucide React 引入，其中部分来自采用 MIT 许可的 Feather 图标。[Leaflet 许可证](licenses/leaflet-bsd-2-clause.txt) · [Lucide 与 Feather 声明](licenses/lucide-and-feather.txt)
- npm、Cargo、Pub 和 Gradle 通过锁文件或配置获取依赖，源码仓交付依赖声明及锁定信息。分发包含依赖的 Web 产物、容器镜像或安装包前，按实际产物收集各依赖的许可及署名，核对二进制分发条件，包括镜像基础层及 sharp 使用的 libvips 等原生组件。[npm 锁文件](../package-lock.json) · [Cargo 锁文件](../gpx/Cargo.lock) · [Pub 锁文件](../mobile/pubspec.lock)
- 行政区、城市和时区回退查询使用 `china-map-geojson`、`city-timezones` 和 `@photostructure/tz-lookup`。前两者的 npm 清单分别标为 ISC 和 MIT，已核对的包中缺少单独的许可证文本。分发包含这些数据库的构建产物前，核实其数据来源、署名和许可文本。[china-map-geojson](https://www.npmjs.com/package/china-map-geojson) · [city-timezones](https://www.npmjs.com/package/city-timezones) · [tz-lookup](https://www.npmjs.com/package/@photostructure/tz-lookup)

## 地图、地点和数据

- 在线底图通过 OpenStreetMap、FOSSGIS 或日本国土地理院获取。应用在地图界面展示对应来源。瓦片使用、缓存和再分发遵循对应提供方的规则。[OpenStreetMap 瓦片使用政策](https://operations.osmfoundation.org/policies/tiles/) · [FOSSGIS 瓦片](https://tile.openstreetmap.de/) · [国土地理院底图](https://maps.gsi.go.jp/development/ichiran.html)
- 可选地点索引由部署方使用 Geofabrik 提取的 OpenStreetMap 数据生成。分发提取数据或生成的数据库时，核对 ODbL 1.0 的署名、共享和衍生数据库条款。[Geofabrik 数据](https://download.geofabrik.de/) · [OpenStreetMap 署名](https://www.openstreetmap.org/copyright) · [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)
- Photon 提供地点搜索服务。公开源码保留服务调用和地图署名。部署者使用这些服务时应遵循服务方的条款。[Photon](https://photon.komoot.io/)

日迹自有代码适用 GNU Affero General Public License 第 3 版（`AGPL-3.0-only`）。[项目许可证](../LICENSE)
