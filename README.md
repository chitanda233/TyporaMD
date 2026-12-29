# TyporaMD

一款对标 **Typora Windows 一体化（Unibody）体验** 的 Markdown 阅读与所见即所得桌面软件（基于 Electron + TipTap/ProseMirror + CodeMirror 6 + KaTeX + Mermaid）。

## 核心功能

- **1:1 一体化无边框窗口**：顶部紧凑七大菜单栏（文件、编辑、段落、格式、视图、主题、帮助）+ 自定义窗口控制栏 + 底部极简状态栏。
- **无缝双模阅读与编辑**：
  - 默认 **所见即所得（WYSIWYG）** 阅读与实时排版编辑；
  - 按 `Ctrl + /` 或左下角 `</>` 按钮一键切换 **CodeMirror 6 源代码模式**，双向无损同步；
  - 支持 **只读阅读锁定（`Ctrl + Shift + R`）**，看重要技术文档时防误触修改。
- **左侧三合一侧边栏**：
  - **大纲（Outline）**：提取 H1~H6 层级目录，支持筛选与正文滚动自动高亮联动；
  - **文件（Files）**：支持「文件夹树状视图」与「Typora 经典卡片摘要列表视图」一键切换，支持右键新建、重命名、资源管理器定位与回收站删除；
  - **全文搜索（Search）**：`Ctrl + Shift + F` 跨文档快速检索关键词并跳转定位。
- **高阶技术排版开箱即用**：
  - **KaTeX 数学公式**：支持 `$...$` 行内公式与 `$$...$$` 块级公式（点击公式即可展开 LaTeX 源码实时预览）；
  - **Mermaid 矢量图表**：支持流程图、时序图、状态图等实时 SVG 渲染，右上角一键切换源码编辑；
  - **代码块增强**：内置 35+ 编程语言高亮、右上角语言切换器与一键复制；
  - **表格悬浮操作栏**：光标进入表格自动显示增删行列与左/中/右列对齐工具条；
  - **GFM 完整扩展**：任务列表 `- [x]`、高亮 `==text==`、上下标、`[TOC]` 动态目录、YAML Front Matter、`> [!TIP]` 彩色提示框、剪贴板图片粘贴自动落盘至 `assets/`。
- **六套经典排版主题**：`GitHub`、`Newsprint`（衬线护眼）、`Night`（深邃暗黑）、`Pixyll`、`Gothic`、`One Dark`。
- **多格式原生导出**：内置纯正 OpenXML 引擎，无需外部安装 Pandoc，直接一键导出 **Word (`.docx`，支持原生大纲标题、语法高亮代码块、原生可编辑数学公式与高清 Mermaid 插图)**、多页高清矢量 **PDF** 以及带主题样式的独立 **HTML**。

## 开发与打包命令

```bash
# 构建前端并直接启动桌面端
npm start

# 打包 Windows 免安装独立可执行程序 (输出至 dist/win-unpacked/TyporaMD.exe)
npm run pack:dir

# 将全部 12 种 Markdown 及类似格式 (.md/.markdown/.mdown/.mkdn/.mkd/.mdwn/.mdtxt/.mdtext/.mmd/.mdx/.rmd/.qmd) 关联至 TyporaMD
pwsh -ExecutionPolicy Bypass -File ./scripts/register-file-assoc.ps1
```
