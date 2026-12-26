/**
 * 导出引擎：生成自包含主题样式的打印 HTML（供原生 printToPDF 与独立 HTML 导出共用）
 */

function collectDocumentStyles() {
  const cssChunks = [];
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      const rules = sheet.cssRules || [];
      for (const rule of Array.from(rules)) {
        // 过滤掉打印不需要的 @import，直接收集已展开的规则
        if (rule.cssText && !rule.cssText.startsWith('@import')) {
          cssChunks.push(rule.cssText);
        }
      }
    } catch (_) {
      // 跨域样式表跳过
    }
  }
  return cssChunks.join('\n');
}

function convertAssetUrlForFilePrint(src) {
  if (!src || !src.startsWith('typora-asset://')) return src;
  try {
    const u = new URL(src);
    const localPath = u.searchParams.get('path');
    if (!localPath) return src;
    const normalized = localPath.replace(/\\/g, '/');
    return normalized.startsWith('/') ? `file://${normalized}` : `file:///${normalized}`;
  } catch (_) {
    return src;
  }
}

export function buildExportHtmlDocument({
  title = 'TyporaMD 文档',
  theme = 'github',
  fontSize = 16,
  styled = true,
  forPdf = false
}) {
  const proseRoot = document.querySelector('#wysiwyg-mount .typora-wysiwyg-prosemirror');
  const clone = proseRoot ? proseRoot.cloneNode(true) : document.createElement('div');

  // 清理编辑器交互控件，仅保留纯净阅读排版内容
  clone.removeAttribute('contenteditable');
  clone
    .querySelectorAll(
      '.typora-codeblock-toolbar, .typora-math-editor, .typora-frontmatter-label'
    )
    .forEach((el) => el.remove());

  // 将 FrontMatter 的 textarea 替换为静态 pre
  clone.querySelectorAll('.typora-frontmatter-input').forEach((ta) => {
    const pre = document.createElement('pre');
    pre.textContent = ta.value || '';
    pre.style.margin = '0';
    pre.style.fontFamily = 'monospace';
    pre.style.fontSize = '12px';
    ta.replaceWith(pre);
  });

  // 转换本地图片协议为标准 file:/// 以便离屏打印窗口和本地浏览器直接读取
  clone.querySelectorAll('img').forEach((img) => {
    const cur = img.getAttribute('src') || '';
    img.setAttribute('src', convertAssetUrlForFilePrint(cur));
  });

  if (!styled) {
    return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <title>${escapeTitle(title)}</title>
</head>
<body>
${clone.innerHTML}
</body>
</html>`;
  }

  const allCss = collectDocumentStyles();

  return `<!DOCTYPE html>
<html lang="zh-CN" data-theme="${theme}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeTitle(title)}</title>
  <style>
${allCss}

/* 导出与多页打印排版修正 */
html, body {
  height: auto !important;
  overflow: visible !important;
  user-select: text !important;
  background: var(--bg-color) !important;
  color: var(--text-color) !important;
}
.export-page-container {
  max-width: ${forPdf ? '100%' : '860px'};
  margin: 0 auto;
  padding: ${forPdf ? '12px 18px' : '48px 40px 96px'};
  --editor-font-size: ${fontSize}px;
}
.typora-codeblock-wrapper,
.typora-math-block,
blockquote,
table,
img {
  break-inside: avoid;
  page-break-inside: avoid;
}
h1, h2, h3, h4 {
  break-after: avoid;
  page-break-after: avoid;
}
  </style>
</head>
<body>
  <article class="export-page-container">
    <div class="typora-wysiwyg-prosemirror">
      ${clone.innerHTML}
    </div>
  </article>
</body>
</html>`;
}

function escapeTitle(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
