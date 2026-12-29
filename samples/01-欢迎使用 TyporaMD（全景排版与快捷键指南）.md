---
title: 欢迎使用 TyporaMD — 全景排版与快捷键指南
author: TyporaMD Desktop
tags: [Markdown, 阅读器, 所见即所得, Typora]
---

# 欢迎使用 TyporaMD

**TyporaMD** 是一款对标 **Typora Windows 一体化（Unibody）体验** 的 Markdown 阅读与所见即所得桌面软件。无论是沉浸式阅读万字长文，还是实时编写包含数学公式、流程图与表格的技术笔记，都能享受“**所见即所得，无分栏干扰**”的纯粹体验。

[TOC]

---

## 1. 核心阅读与写作体验

> [!TIP]
> **零干扰阅读小技巧**：按 `Ctrl + Shift + L` 可随时收起/展开左侧边栏；点击右下角状态栏的 **阅读锁图标** 可开启「只读防误触模式」，安心阅读重要文档而不必担心误改一个字符。

在所见即所得模式下，你可以直接输入 Markdown 语法并实时渲染：

- **加粗强调**（`Ctrl + B`）与 *斜体文本*（`Ctrl + I`）
- <u>下划线标注</u>（`Ctrl + U`）与 ~~删除线内容~~（`Alt + Shift + 5`）
- ==重点荧光笔高亮文本==（输入 `==文字==`）与行内代码 `const mode = "WYSIWYG"`
- 化学式与指数排版支持：H~2~O 下标与 E = mc^2^ 上标
- 随时按 `Ctrl + /` 或点击左下角 `</>` 按钮，毫秒级切换**源代码模式**！

### 交互式任务列表

- [x] 一体化无边框窗口 + 经典七大顶部菜单栏
- [x] 左侧边栏「大纲目录 / 文件树 & 列表 / 文件夹全文搜索」
- [x] 六套经典主题一键切换（GitHub / Newsprint / Night / Pixyll / Gothic / One Dark）
- [x] 支持 KaTeX 数学公式、Mermaid 矢量图表与 35+ 语言代码高亮
- [ ] 试试直接点击左侧复选框勾选这一项，或拖拽电脑上的 `.md` 文件进窗口！

---

## 2. 表格与悬浮工具栏

将光标点进下方表格的任意单元格，表格顶部会自动浮现 **Typora 同款行列操作与对齐工具栏**（也可以按 `Ctrl + T` 快速插入新表格）：

| 功能模块 | 快捷键 | 核心特性说明 | 状态 |
| :--- | :---: | :--- | :---: |
| **源代码模式** | `Ctrl + /` | 所见即所得与 CodeMirror 6 源码双向同步 | 已就绪 |
| **快速打开文档** | `Ctrl + P` | 模糊搜索当前文件夹下任意 `.md` 秒级切换 | 已就绪 |
| **页内查找替换** | `Ctrl + F` / `Ctrl + H` | 实时高亮匹配项、大小写开关与一键替换 | 已就绪 |
| **全局全文搜索** | `Ctrl + Shift + F` | 跨文件检索关键词并定位到具体行 | 已就绪 |
| **专注 / 打字机模式** | `F8` / `F9` | 淡化非当前段落 / 光标始终保持屏幕正中央 | 已就绪 |
| **原生导出** | `Ctrl + Alt + W` / 菜单 | 支持原生 **Word (.docx)**、高清矢量 **PDF** 与自包含 **HTML** | 已就绪 |

---

## 3. 代码块高亮与一键复制

鼠标移入代码块右上角，可**实时切换编程语言**或**一键复制代码**：

```typescript
interface ReaderTheme {
  id: 'github' | 'newsprint' | 'night' | 'pixyll' | 'gothic' | 'onedark';
  label: string;
  isDark: boolean;
}

export function switchTheme(theme: ReaderTheme): void {
  document.documentElement.dataset.theme = theme.id;
  console.log(`已切换至 ${theme.label} 主题`);
}
```

---

## 4. 数学公式（KaTeX 实时渲染）

既支持行内公式如欧拉恒等式 $e^{i\pi} + 1 = 0$ 与质能方程 $E = \gamma mc^2$，也支持独立公式块（**点击下方公式即可展开 LaTeX 源码实时编辑**）：

$$
\mathcal{L}(\theta) = -\frac{1}{N} \sum_{i=1}^{N} \left[ y_i \log \hat{y}_i + (1 - y_i) \log(1 - \hat{y}_i) \right] + \frac{\lambda}{2} \|\theta\|_2^2
$$

---

## 5. Mermaid 流程图（实时矢量渲染）

在代码块语言中选择 `mermaid`，即可直接渲染高清流程图（右上角点击 **编辑源码** 可实时修改）：

```mermaid
flowchart LR
    A["打开本地 .md 文档"] --> B{"选择阅读/编辑视图"}
    B -->|"默认"| C["无缝所见即所得视图"]
    B -->|"Ctrl + /"| D["CodeMirror 源代码模式"]
    C --> E["大纲联动 / 主题切换"]
    D --> E
    E --> F["导出 Word (.docx) / PDF / HTML"]
```

---

## 6. 提示框与经典引用

> [!NOTE]
> 你可以在左侧边栏切换到 **「文件」** 标签页，查看示例目录中的另外两篇文档：《技术架构与 Mermaid 图表示例》与《数学公式与学术阅读排版示例》。

> “好的阅读与写作工具应当像一张干净的纸，让注意力完全回归内容本身。”
