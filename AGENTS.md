# 日迹协作约定

- 开工前读 [README.md](README.md) 和 [项目记忆](docs/project-memory.md)，对应的平台约定见 [移动端](mobile/README.md) 和 [部署](deploy/README.md)。
- 优先沿用严格 TypeScript、Fastify、React、SQLite、Rust 和 Flutter 的现有模块。变更同步或存储时，同时核对 Web、Android、旧数据、重试与并发编辑行为。
- 开发与测试使用合成样本及临时目录。生产地址、真实日记与轨迹、运行数据、凭据、签名与构建产物留在私有环境。生产运行、设备安装和发布操作按当前任务授权执行。
- 提交前执行受影响的验证命令。产品约定、数据格式、部署方式或验证方式发生长期变化时，同次维护项目记忆，并附日期、证据、已验证范围和待核实事项。
