[English](README.md) | [**简体中文**](README.zh-CN.md)

# 日迹 · Calendar Journal

日迹是一款开源、自托管的私人日记，适合记录日常、整理照片日记和回看旅行。用 Markdown 写日记，在月历上找回当时的记录，把日记留在自己管理的服务器上。

[项目官网](https://gbcdef.github.io/calendar-journal/?lang=zh) · [Docker 快速开始](#快速开始) · [Android](#android-客户端) · [参与贡献](#参与贡献)

[![AGPL-3.0-only 许可证](https://img.shields.io/badge/License-AGPL--3.0--only-blue)](LICENSE)
[![项目官网部署状态](https://github.com/gbcdef/calendar-journal/actions/workflows/pages.yml/badge.svg?branch=main)](https://github.com/gbcdef/calendar-journal/actions/workflows/pages.yml)

![桌面网页同时展示日记本、按时间排列的条目和一篇照片日记](site/assets/journal-small.webp)

## 你可以用日迹做什么

- **写日记。** 用多个日记本分类，按日期浏览，或通过正文、标签和地点查找。可在 Markdown 正文中插入照片、视频、音频和 PDF。
- **在网页和 Android 上写作。** 桌面可直接使用浏览器，手机可添加网页到主屏幕，iPhone 可通过 Safari 使用。网页编辑器断网时可保留草稿和新增附件。Android 首次登录后还支持离线浏览已缓存的日记和离线写作。恢复连接后同步，遇到版本冲突时保留本机草稿。
- **回看旅行。** 将 GPX 轨迹导入独立的旅行库，在地图上回放路线，下载原始文件或可独立打开的交互回放网页。读写跨设备共用的旅行库需要连接服务器。
- **选择界面语言。** 官网、网页端、Android 客户端和旅行播放器支持简体中文及英文。跟随系统时，首选语言为中文则使用简体中文，其余情况使用英文。切换语言时可以继续编辑，已添加的附件会保留。

## 快速开始

在运行日迹的电脑上安装 Git 和带 Compose 插件的 Docker。以普通用户身份在终端运行以下命令。

```sh
git clone https://github.com/gbcdef/calendar-journal.git
cd calendar-journal
(
  umask 077
  mkdir -p data
  printf 'APP_UID=%s\nAPP_GID=%s\n' "$(id -u)" "$(id -g)" > .env
)
docker compose build
docker compose run --rm -T web node server/cli.ts init
docker compose up -d --wait
```

在同一台电脑上打开 <http://127.0.0.1:8717/>，以 `admin` 登录，密码由 `init` 输出。请妥善保管密码，并在账号菜单中更改。只有全新实例需要执行 `init`。管理员也可以在账号菜单中创建其他账号。

Compose 默认只监听本机回环地址，数据存放在 `./data`。如果端口已被占用，启动前在 `.env` 中设置 `PORT`，并在浏览器中使用新端口。配置、更新和回滚见[部署说明](deploy/README.md)。

## 安全与备份

- 其他设备访问时，请使用保留原始 `Host` 请求头的 HTTPS 反向代理，并在 `.env` 中设置 `SECURE_COOKIE=1`。请根据大文件上传需求设置代理的请求体大小上限和超时。
- 在服务停止时备份整个 `DATA_DIR`（默认 `./data`），其中包含 SQLite 数据库、媒体原件、旅行文件和会话密钥。请保护数据目录及备份。数据库和媒体文件没有应用层加密。恢复实例时使用完整备份。
- 忘记管理员密码时，在受信任的宿主机终端执行 `docker compose exec web node server/cli.ts reset-admin`，妥善保管新输出的密码。
- 在线底图服务会收到瓦片请求和 IP 地址。地点搜索会向 [Photon](https://photon.komoot.io/) 发送关键词和可用的粗略搜索区域。旅行回放也支持无底图模式。

## Android 客户端

安装由服务器管理员构建的 APK，填写实例的 HTTPS 地址，使用网页端的同一账号登录。安装、离线同步和构建方法见 [Android 说明](mobile/README.md)。

<img src="site/assets/android-calendar.webp" alt="带照片缩略图的 Android 月历，下方显示选中日期的日记" width="220">

## Day One ZIP

在网页侧栏选择「导入 Day One」，上传未加密的 Day One JSON 1.0 ZIP，可包含媒体。上传包最大 8 GiB，解压后总量最大 16 GiB，每份 JSON 小于 128 MiB。也可在网页账号菜单中将日记与媒体导出为 Day One ZIP。在 Day One 官方客户端中反向导入仍待验证。

命令行导入、离线地点索引与旅行归档恢复见[数据工具说明](docs/data-tools.zh-CN.md)。

## 参与贡献

欢迎在 [GitHub Issues](https://github.com/gbcdef/calendar-journal/issues) 报告问题或提出建议。修复代码或改进文档可提交 Pull Request。反馈和测试时请使用合成的日记、媒体和轨迹。

网页和服务端基于 React、Fastify 和 SQLite，使用 Node.js 24 与严格模式 TypeScript。GPX 处理使用 Rust，Android 客户端使用 Flutter。参阅[项目说明和测试命令](docs/project-memory.md#验证入口)与 [Android 构建说明](mobile/README.md#代码与构建)。

## 许可证

日迹自有代码采用 [AGPL-3.0-only](LICENSE)。依赖、地图资源及其他材料的许可见[第三方声明](docs/third-party-notices.md)。
