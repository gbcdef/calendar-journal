# 日迹数据工具

本文介绍 Day One 命令行导入、离线地点索引和旅行归档恢复。首次安装见[快速开始](../README.zh-CN.md#快速开始)，整机备份和回滚见[部署说明](../deploy/README.md)。

## Day One 命令行导入

从 Compose 运行目录执行，示例将 `Export-DayOne.zip` 以只读方式挂载并导入已有的 `admin` 账号。ZIP 及其附件可能包含私人信息，请在受信任的机器上操作。

```sh
docker compose run --rm -T -v "$PWD/Export-DayOne.zip:/input.zip:ro" web node server/cli.ts import admin /input.zip
```

- 使用未加密的 Day One JSON 1.0 ZIP。每份 JSON 对应一个日记本，应含有 `entries` 数组。网页上传上限为 8 GiB，两种导入方式的解包总量上限均为 16 GiB，每份 JSON 均须小于 128 MiB。
- 导入会按账号合并同名日记本，按 UUID 跳过库中已有条目。已经永久删除的记录可能在重新导入时再次出现。原件按账号保存，日迹不会转码音视频。预览和播放取决于客户端及服务端所用的编解码器。
- 日记 ZIP 用于交换日记和媒体。完整恢复还需备份 SQLite、媒体、旅行文件和会话密钥。日迹的 PDF 正文标记属于格式扩展，在 Day One 官方客户端中的反向导入仍待验证。

## 构建离线地点库

可选的地点库用于按坐标查找地名和附近道路，由容器从 `/data/places.sqlite` 只读加载。未安装时仍可使用行政区、城市和历史地名。在线地点搜索和地图瓦片另有网络请求。

从 [Geofabrik](https://download.geofabrik.de/asia/china/index.html) 下载所需区域的 OSM PBF，核对提供方的校验和。数据由 [OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright) 提供，适用 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)。安装 [uv](https://docs.astral.sh/uv/getting-started/installation/)，在源码根目录构建索引。以下使用默认数据目录，将 `/path/to/region-latest.osm.pbf` 替换为下载的文件路径。

```sh
uv run scripts/build-places.py ./data/places-new.sqlite /path/to/region-latest.osm.pbf
```

可传入多个 PBF。处理大区域时要为临时节点索引预留数 GB 空间。索引仅包含已命名的节点、道路和支持的闭合路径。确认构建成功后，备份旧的 `places.sqlite`，将新文件重命名为 `places.sqlite` 并放入实例的 `DATA_DIR`。核对容器读取权限后重启 Web 服务。日记数据库为单独的 `journal.sqlite`，更新地点索引时无需操作它。

## 旅行归档与恢复

旅行库与 Day One ZIP 分开。每趟旅行可导出 GPX 原件、处理后的轨迹与行程、包含播放器的独立 HTML 或完整 ZIP。独立 HTML 可离线使用无底图模式。分享前检查文件中的精确位置与时间。

- 实例备份应包含整个 `DATA_DIR/travel/<账号数字 ID>/`，包括 `trips/`、`removed/` 和可重建的索引。单趟 ZIP 不包含 `removed/` 中已归档的原件。
- 恢复可信的单趟 ZIP 前先备份并停止 Web 服务。解压到该账号的 `trips/` 下一个全新的子目录，使 `manifest.json` 位于该子目录的第一层，并核对数据权限。重启后首次访问该账号的旅行库会重建索引。同一趟旅行只应恢复一次。
