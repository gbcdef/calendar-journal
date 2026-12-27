# 日迹维护约定

- 在仓库修改 `compose.yaml`，用仓库的私有 `.env` 设置 `DEPLOY_DIR`，从仓库根目录执行 `make deploy local`。运行目录中的 `docker-compose.yml` 由此命令更新。
- 使用本机镜像 `calendar-journal:local`。保留 .env 中的绝对数据路径和 UID/GID。已有用户库升级时无需执行 init。
- 更新前从运行目录记录当前镜像 ID、备份配置及持久数据。恢复和低版本兼容检查见同目录的 `README.md`。
