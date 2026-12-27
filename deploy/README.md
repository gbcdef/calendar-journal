# 日迹运维

在运行目录执行 `docker compose ps` 查看状态，执行 `docker compose logs --tail 100 web` 查看日志。默认健康检查地址为 `http://127.0.0.1:8717/health`，改过端口时使用运行配置中的端口。

## 配置与更新

在源码根目录将 `.env.example` 复制为权限 0600 的 `.env`，已有文件时在原文件中补齐配置。用 `DEPLOY_DIR` 指向已有实例的绝对运行目录，例如 `/path/to/journal-runtime`。Android 发布选项可保存在同一个仓库 `.env`。发布工具将文件按 dotenv 文本解析，使用绝对路径，支持引号和空格。路径里的 `~`、`$HOME` 和变量表达式按字面读取。

| 位置 | 用途 |
| --- | --- |
| 源码根目录的 `.env` | 发布目标 `DEPLOY_DIR`、Android 发布选项，以及从源码目录全新启动 Compose 的可选参数。 |
| 已有实例运行目录的 `.env` | `DATA_DIR` 指向原数据目录的绝对路径，`APP_UID` / `APP_GID` 沿用原容器用户，`PORT` 设置本机端口，HTTPS 接入设置 `SECURE_COOKIE=1`。 |

Web/PWA 与 Android 共用中英文 API，语言由每个客户端选择和保存。现有只启动镜像的运行目录、带源码的 Compose 构建和本地发布均使用同一套资源，升级沿用数据目录和容器 UID/GID。反向代理应转发 `Accept-Language`，并保留 API 的私有缓存策略及 `Vary`。更新后，关闭仍运行旧 PWA 外壳的窗口，再打开新版本。

在源码根目录运行 `make deploy-dry-run` 演练。它检查仓库配置和目标路径格式，跳过运行配置读取、构建与写入。实际更新用 `make deploy local`，也可以执行 `node scripts/local-release.ts web --deploy-dir /path/to/journal-runtime`。目录按 CLI `--deploy-dir`、调用环境 `DEPLOY_DIR`（含 `make deploy DEPLOY_DIR=…`）、仓库 `.env` 的顺序取值。更新时先由 Compose 校验运行配置和已有数据目录，再构建镜像、更新 Compose 与运维文件并等待 web 健康。更新使用运行目录的参数，构建阶段使用独立的默认参数。手工运行 `docker compose` 时仍遵循 Compose 的规则，调用环境可覆盖 dotenv 文件值。

新装默认绑定宿主机回环地址，数据目录为 `./data`，端口为 8717。已有库升级沿用原数据目录和会话密钥，直接更新即可。备份包含 `DATA_DIR` 指向的完整目录，初始密码文件由管理员独立保管。日常重启可在运行目录执行 `docker compose restart web`。发布脚本只输出步骤和状态，需要更多诊断时可在可信终端直接运行对应工具。分享日志前检查路径、部署配置、代理日志以及 init 或 reset-admin 输出的凭据。

## 发布、备份与回滚

1. 确认目标 Compose 项目、运行参数、镜像 ID 和数据卷路径。为当前镜像添加唯一的回滚标签，另存 Compose 和私有运行配置。先在临时数据目录完成构建和健康验证。
2. 有数据结构或文件格式变化时，在停写窗口备份完整数据目录，或使用经过验证的一致性备份流程。保留数据库、`media/`、`session.key` 和 `travel/`，将持久数据与运行配置一并验证。`previews/` 与 `places.sqlite` 可重建。Day One ZIP 用于日记交换，完整恢复还需要独立备份。
3. 发布后检查 `/health`、HTTPS 入口、既有账号与日记、客户端增量读取。备份恢复时核对 `PRAGMA quick_check`、数据目录 UID/GID 和各服务依赖。代理、接入证书和主机备份计划由部署方维护。
4. 应用文件回滚时，恢复原 Compose，将回滚镜像恢复为原运行标签后执行 `docker compose up -d --no-build --pull never --wait web`。先在隔离副本确认旧版本可以解释当前数据库和旅行目录。早于垃圾箱实现的版本可能将软删除条目显示为普通日记。需要数据回滚时，先停写并留存升级后的状态，再从发布前的一致性备份恢复，并核对升级期间的新增写入。
