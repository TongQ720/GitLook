<p align="center"><img src="https://tongq720.github.io/GitLook/icons/icon-512.png" width="128" alt="GitLook 图标" /></p>

# GitLook · 看效果图和中文导读，发现开源项目

把 GitHub 上的开源项目放进双列图文卡片，像刷小红书一样逛开源：
先看**效果图**和**中文导读**，一眼知道项目是干嘛的、成果长什么样，再决定要不要读代码。无需登录就能开始浏览。

> 本项目是独立开发的开源项目浏览工具，**与 GitHub 无官方关联**。
> 项目数据来自 GitHub 公开 API，效果图来自各项目 README，版权归原作者所有；
> 标注「AI 示意图」的封面为示意生成，非项目真实截图。

<p align="center">
  <img src="https://vermillion-muffin-bb5d7d.netlify.app/screenshots/home.jpg" width="320" alt="GitLook 首页真实截图 screenshot" />
  <img src="https://vermillion-muffin-bb5d7d.netlify.app/screenshots/hot.jpg" width="320" alt="GitLook 热榜真实截图 screenshot" />
</p>

## 功能

- **双列卡片流**：关注 / 发现 / 最新页签，推荐、AI、效率、苹果、设计、影音、硬件、开发频道
- **效果图优先**：详情页最上面放 1–2 张最能说明成果的图，优先从 README 挑真实截图（自动过滤徽章/logo），
  没有时用按项目类型自绘的示意封面并标注「AI 示意图 · 非真实截图」，清单/书籍类不乱加图
- **通俗中文导读**：效果图下方一句话说清干嘛的 + 能做什么 + 适合谁，精选项目内置中文导读
- **完整 README**：原文不截断，图片/表格/代码正常渲染；多语言 README 链接**应用内直接切换**，不跳 GitHub
- **源码与动态**：目录树、文件查看、最近提交
- **热榜**：Star 总榜与近 1/3/7 天榜（近期新建高星近似，界面标注口径）
- **中文搜索**：中文关键词自动转英文检索，可按编程语言筛选
- **收藏 / 喜欢 / 私人笔记**：保存在本机浏览器，可导出清单、分享清单
- **作者核对**：点作者头像或名字直达其 GitHub 主页；可关注作者
- **分享回本平台**：微信/抖音分享的是本平台项目页链接，朋友点开直接到本平台看导读；
  另有系统分享、复制 GitHub 链接、保存竖版分享卡图片
- **PWA**：可安装到手机/电脑桌面当 App 用，有新版本自动提示刷新更新

## 在线使用 & 安装到桌面

打开在线地址即可使用（国内不开 VPN 也能打开）：

**[https://vermillion-muffin-bb5d7d.netlify.app/](https://vermillion-muffin-bb5d7d.netlify.app/)**

备用地址：[https://tongq720.github.io/GitLook/](https://tongq720.github.io/GitLook/)（分享链接点开直达项目页）

- **iPhone / iPad**：用 Safari 打开 → 点底部「分享」→「添加到主屏幕」，桌面出现 GitLook 图标，点开像 App 一样用
- **安卓 / 电脑**：浏览器地址栏点「安装」图标，或菜单里选「安装应用 / 添加到主屏幕」
- 装好后项目更新会自动同步：打开时检测到新版本会提示「刷新更新」，不用重新下载

也可以到 [Releases](../../releases) 下载构建产物 zip，解压后用任意静态服务器打开
（如 `npx serve .`），或部署到自己的服务器。

## 本地运行

需要 Node.js ≥ 20 或 Bun。

图标在仓库里以 base64 文本存放（`public/icons/*.png.b64`），克隆后先解码还原 PNG 再运行：

```bash
bash scripts/decode-icons.sh   # 还原 public/icons/*.png（只需首次或图标更新后执行）
bun install     # 或 npm install
bun run dev     # 开发预览
bun run build   # 构建到 dist/
bun run preview # 预览构建产物
```

## 部署到 GitHub Pages

仓库已内置 GitHub Actions：push 到 `main` 分支自动构建并部署到 GitHub Pages。
构建前 Actions 会先运行 `scripts/decode-icons.sh`，把 `public/icons/*.png.b64` 还原成 PNG 图标。
首次使用时在仓库 **Settings → Pages → Build and deployment** 里把 Source 选为 **GitHub Actions** 即可。

打 tag（如 `v1.0.0`）会自动生成 Release，并附带构建产物 zip 供下载。

构建使用相对路径（`base: './'`）+ hash 路由（`#/repo/owner/name`），
可部署在任意子路径下，深链接在 GitHub Pages 和微信里都能直接打开。
如需指定绝对 base，构建时设置环境变量 `VITE_BASE=/your-path/`。

## 关于 GitHub API 限额

数据走 GitHub REST 公开 API 浏览器直连，无需登录。
未登录时每小时约 60 次请求（搜索更少），刷多了可能触发限流，应用会用缓存兜底并提示。
在「我的」页填入自己的 GitHub Token（仅保存在本机浏览器，不上传）可大幅提高限额。

## 技术栈

Vite + React + TypeScript，纯前端无服务端，收藏/笔记/Token 只存本地。
PWA：Web App Manifest + Service Worker（导航 network-first、静态资源 cache-first、新版提示刷新）。

## 免责声明

- 本项目与 GitHub, Inc. 无任何官方关联；GitLook 为独立命名，与其他同名产品无关
- 展示的项目信息、README 与图片均来自 GitHub 公开数据，版权归各项目原作者所有
- 中文导读为整理/生成内容，可能有误，重要信息请以项目原仓库为准

## License

[MIT](LICENSE)
