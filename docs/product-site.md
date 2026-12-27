# 日迹官网维护

[日迹官网](https://gbcdef.github.io/calendar-journal/) 是独立的静态介绍页。页面和发布资源位于 [site/](../site/)，服务端、PWA 构建与 Android 安装包各自维护。页面使用相对资源路径，分享卡和规范链接使用正式的 Pages HTTPS 地址。

## 预览与发布

从仓库根目录启动本地静态预览，用正式站相同的子路径检查资源。

```sh
preview="$(mktemp -d)"
ln -s "$PWD/site" "$preview/calendar-journal"
python3 -m http.server 4173 --bind 127.0.0.1 --directory "$preview"
```

打开 <http://127.0.0.1:4173/calendar-journal/>。检查桌面和手机首屏、导航、链接、图片和常见问题。产品预览支持左右方向键、Home、End、Enter 和空格，也支持触屏。禁用 JavaScript 时可通过锚点阅读三种预览。检查窄屏、键盘焦点、缩放、控制台和网络请求。页面的脚本、样式、图标和图片从本站加载，CSP 限制资源来源，页面没有统计脚本或账号输入。

仓库的 Pages 来源选 **GitHub Actions**。[`pages.yml`](../.github/workflows/pages.yml) 监听 `main` 中的官网目录与工作流变化，也可在 Actions 中手动选择 `main` 运行。工作流以只读权限打包 `site/`，另一个任务使用 GitHub Pages 发布权限部署。仅将面向访客的静态文件放在 `site/`。

发布后确认 **Deploy product site** 的部署任务成功、线上 HTTPS 首页和资源可访问，并对照本地测试复查桌面、手机和站外链接。出错时通过新的提交修正页面，或撤销出错的官网提交以重新部署。

## 截图和照片来源

- 在回环地址和全新临时数据目录初始化实例。准备虚构的日记本、正文、地名和照片，从 Day One JSON ZIP 导入。桌面截图取自生产构建运行的日迹 Web。Android 图片取自独立模拟器中的调试包，用隔离实例同步样本，画面保留日历和阅读界面。
- 旅行截图使用程序生成的虚构 GPX，拍摄时切换「无底图」。网站的地图画面是静态截图。
- 海面、沙滩、船只、山雾、树木、咖啡和天空的素材来自 Pexels。按 [Pexels 许可](https://www.pexels.com/license/) 用于演示日记与产品截图，原始照片未随官网发布。素材编号和来源见下方。
- 从界面导出后只裁切或等比缩放，用 WebP 保存截图并移除 EXIF、XMP、ICC 等非必要元数据。将桌面阅读画面另存为适配较低分辨率的版本。分享卡为使用产品标志和桌面实拍画面排版的 1200 × 630 JPEG。
- 检查画面、原始附件和成品元数据。使用新建的演示账号与无真实位置的文本，截图前收起地址栏、设置和通知。演示数据、导入包、账号口令和 APK 留在临时环境。确认编码后的截图与替代文本描述一致，每幅图的 `width`、`height` 与宽高比相符。

| 内容 | Pexels 素材 |
| --- | --- |
| 海面、沙滩、船只 | [1001682](https://www.pexels.com/photo/1001682/)、[533923](https://www.pexels.com/photo/533923/)、[1295036](https://www.pexels.com/photo/1295036/) |
| 山雾、林地、松果、秋路 | [167699](https://www.pexels.com/photo/167699/)、[1770809](https://www.pexels.com/photo/1770809/)、[1310182](https://www.pexels.com/photo/1310182/)、[240040](https://www.pexels.com/photo/240040/)、[1496372](https://www.pexels.com/photo/1496372/) |
| 咖啡、晚霞 | [302899](https://www.pexels.com/photo/302899/)、[1831234](https://www.pexels.com/photo/1831234/) |
