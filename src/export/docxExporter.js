import {
  AlignmentType,
  Bookmark,
  BorderStyle,
  Document,
  ExternalHyperlink,
  Footer,
  HeadingLevel,
  ImageRun,
  ImportedXmlComponent,
  InternalHyperlink,
  LevelFormat,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  UnderlineType,
  VerticalAlign,
  WidthType
} from 'docx';
import katex from 'katex';
import { mml2omml } from 'mathml2omml';
import mermaid from 'mermaid';
import { lowlightInstance, initMermaidTheme } from '../editor/extensions.js';
import { resolveMarkdownAssetUrl } from '../markdown/parser.js';

const MAX_CONTENT_IMAGE_WIDTH = 560;
const MAX_CONTENT_IMAGE_HEIGHT = 720;

const HEADING_LEVEL_MAP = {
  1: HeadingLevel.HEADING_1,
  2: HeadingLevel.HEADING_2,
  3: HeadingLevel.HEADING_3,
  4: HeadingLevel.HEADING_4,
  5: HeadingLevel.HEADING_5,
  6: HeadingLevel.HEADING_6
};

const ALERT_META = {
  note: { title: 'ℹ 说明 (NOTE)', border: '0969DA', bg: 'F0F7FF', text: '0969DA' },
  tip: { title: '✦ 技巧 (TIP)', border: '1A7F37', bg: 'F0FDF4', text: '1A7F37' },
  important: { title: '◈ 重要 (IMPORTANT)', border: '8250DF', bg: 'FAF5FF', text: '8250DF' },
  warning: { title: '⚠ 注意 (WARNING)', border: 'BF8700', bg: 'FEFCE8', text: '9A6700' },
  caution: { title: '⛔ 警告 (CAUTION)', border: 'CF222E', bg: 'FEF2F2', text: 'CF222E' }
};

function getThemeFonts(theme = 'github') {
  const isSerif = theme === 'newsprint' || theme === 'pixyll';
  return {
    body: isSerif
      ? { ascii: 'Georgia', hAnsi: 'Georgia', eastAsia: 'SimSun', cs: 'Georgia' }
      : { ascii: 'Segoe UI', hAnsi: 'Segoe UI', eastAsia: 'Microsoft YaHei', cs: 'Segoe UI' },
    heading: isSerif
      ? { ascii: 'Georgia', hAnsi: 'Georgia', eastAsia: 'Microsoft YaHei', cs: 'Georgia' }
      : { ascii: 'Segoe UI', hAnsi: 'Segoe UI', eastAsia: 'Microsoft YaHei', cs: 'Segoe UI' },
    mono: { ascii: 'Consolas', hAnsi: 'Consolas', eastAsia: 'Microsoft YaHei', cs: 'Consolas' }
  };
}

function base64ToUint8Array(base64) {
  const clean = base64.replace(/^data:[^;]+;base64,/, '');
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function fitDimensions(naturalWidth, naturalHeight, maxW = MAX_CONTENT_IMAGE_WIDTH, maxH = MAX_CONTENT_IMAGE_HEIGHT) {
  let w = Number(naturalWidth) || 400;
  let h = Number(naturalHeight) || 260;
  if (w > maxW) {
    const ratio = maxW / w;
    w = maxW;
    h = Math.round(h * ratio);
  }
  if (h > maxH) {
    const ratio = maxH / h;
    h = maxH;
    w = Math.round(w * ratio);
  }
  return { width: Math.max(24, Math.round(w)), height: Math.max(24, Math.round(h)) };
}

/**
 * 加载任意本地/在线/DataURL 图片并在离屏 Canvas 转为标准 PNG 字节数组与自适应尺寸
 */
async function loadImageAsPngPayload(rawSrc, baseDir) {
  if (!rawSrc) return null;
  const resolvedUrl = resolveMarkdownAssetUrl(rawSrc, baseDir);

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = setTimeout(() => resolve(null), 4500);

    img.onload = () => {
      clearTimeout(timer);
      try {
        const natW = img.naturalWidth || img.width || 480;
        const natH = img.naturalHeight || img.height || 300;
        const canvas = document.createElement('canvas');
        canvas.width = natW;
        canvas.height = natH;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, natW, natH);
        const dataUrl = canvas.toDataURL('image/png');
        const data = base64ToUint8Array(dataUrl);
        const { width, height } = fitDimensions(natW, natH);
        resolve({ data, width, height });
      } catch (_) {
        resolve(null);
      }
    };

    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };

    img.src = resolvedUrl;
  });
}

/**
 * 将 SVG 字符串光栅化为 2.5x 高清白底 PNG
 */
async function rasterizeSvgStringToPng(svgMarkup) {
  if (!svgMarkup) return null;
  const parser = new DOMParser();
  const svgDoc = parser.parseFromString(svgMarkup, 'image/svg+xml');
  const svgEl = svgDoc.querySelector('svg');
  if (!svgEl) return null;

  let logicW = 600;
  let logicH = 320;
  const vb = svgEl.getAttribute('viewBox');
  if (vb) {
    const parts = vb.trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
      logicW = parts[2];
      logicH = parts[3];
    }
  } else {
    const attrW = parseFloat(svgEl.getAttribute('width'));
    const attrH = parseFloat(svgEl.getAttribute('height'));
    if (attrW > 0 && attrH > 0) {
      logicW = attrW;
      logicH = attrH;
    }
  }

  svgEl.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  svgEl.setAttribute('width', `${Math.ceil(logicW)}`);
  svgEl.setAttribute('height', `${Math.ceil(logicH)}`);
  svgEl.style.maxWidth = 'none';

  const serialized = new XMLSerializer().serializeToString(svgEl);
  const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(serialized)}`;

  return new Promise((resolve) => {
    const img = new Image();
    const timer = setTimeout(() => resolve(null), 4000);
    img.onload = () => {
      clearTimeout(timer);
      try {
        const scale = 2.5;
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(logicW * scale);
        canvas.height = Math.ceil(logicH * scale);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0, logicW, logicH);
        const pngUrl = canvas.toDataURL('image/png');
        const { width, height } = fitDimensions(logicW, logicH);
        resolve({
          data: base64ToUint8Array(pngUrl),
          width,
          height
        });
      } catch (_) {
        resolve(null);
      }
    };
    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    img.src = dataUrl;
  });
}

/**
 * 将 Mermaid 源码渲染为高清白底 PNG（即使当前 UI 处于暗黑主题，导出到 Word 也自动使用清爽浅色主题；若含 foreignObject 污染画布则自动回退纯 SVG text 模式）
 */
async function renderMermaidToPngPayload(codeText, currentThemeIsDark) {
  const trimmed = (codeText || '').trim();
  if (!trimmed) return null;

  try {
    // 第一轮尝试：标准浅色主题渲染
    mermaid.initialize({
      startOnLoad: false,
      theme: 'default',
      securityLevel: 'loose',
      fontFamily: '"Segoe UI", "Microsoft YaHei", sans-serif'
    });
    const uid1 = `docx-mmd-${Math.random().toString(36).slice(2, 10)}`;
    const { svg: svg1 } = await mermaid.render(uid1, trimmed);
    const firstTry = await rasterizeSvgStringToPng(svg1);
    if (firstTry) return firstTry;

    // 第二轮兜底：禁用 htmlLabels (避免 foreignObject 触发 Canvas Taint)
    mermaid.initialize({
      startOnLoad: false,
      theme: 'default',
      securityLevel: 'loose',
      htmlLabels: false,
      flowchart: { htmlLabels: false },
      sequence: { actorFontFamily: 'Microsoft YaHei', messageFontFamily: 'Microsoft YaHei' },
      fontFamily: '"Segoe UI", "Microsoft YaHei", sans-serif'
    });
    const uid2 = `docx-mmd-pure-${Math.random().toString(36).slice(2, 10)}`;
    const { svg: svg2 } = await mermaid.render(uid2, trimmed);
    return await rasterizeSvgStringToPng(svg2);
  } catch (_) {
    return null;
  } finally {
    // 恢复界面原本的 Mermaid 明暗主题设置
    initMermaidTheme(currentThemeIsDark);
  }
}

/**
 * 将 LaTeX 公式通过 KaTeX MathML -> mathml2omml 转换为 Word 原生可编辑 OMML 公式组件
 */
function buildWordMathComponent(latex = '', displayMode = false) {
  const trimmed = (latex || '').trim();
  if (!trimmed) {
    return new TextRun({ text: '', italics: true });
  }
  try {
    const rawMml = katex.renderToString(trimmed, {
      output: 'mathml',
      displayMode,
      throwOnError: false,
      strict: false
    });
    const mathMatch = rawMml.match(/<math[\s\S]*?<\/math>/);
    if (!mathMatch) throw new Error('No MathML root');

    const cleanMml = mathMatch[0]
      .replace(/<annotation[\s\S]*?<\/annotation>/g, '')
      .replace(/<mpadded[^>]*>([\s\S]*?)<\/mpadded>/g, '<mrow>$1</mrow>');

    const omml = mml2omml(cleanMml);
    const comp = ImportedXmlComponent.fromXmlString(omml);
    if (comp) return comp;
  } catch (_) {
    // fallback below
  }
  return new TextRun({
    text: trimmed,
    italics: true,
    font: { ascii: 'Cambria Math', hAnsi: 'Cambria Math', eastAsia: 'Microsoft YaHei' }
  });
}

/**
 * 利用 lowlight 将代码文本拆分为带语法高亮颜色的各行 TextRun
 */
function highlightCodeToParagraphs(code = '', language = '', fonts) {
  const lines = [[]];

  const colorFromClasses = (classes) => {
    for (const cls of classes) {
      if (cls.includes('hljs-comment') || cls.includes('hljs-quote')) {
        return { color: '6A737D', italics: true };
      }
      if (cls.includes('hljs-keyword') || cls.includes('hljs-selector-tag') || cls.includes('hljs-literal')) {
        return { color: 'CF222E', bold: true };
      }
      if (cls.includes('hljs-string') || cls.includes('hljs-doctag') || cls.includes('hljs-regexp')) {
        return { color: '0A3069' };
      }
      if (cls.includes('hljs-title') || cls.includes('hljs-section') || cls.includes('hljs-built_in') || cls.includes('hljs-function')) {
        return { color: '8250DF' };
      }
      if (cls.includes('hljs-number') || cls.includes('hljs-variable') || cls.includes('hljs-attr')) {
        return { color: '0550AE' };
      }
      if (cls.includes('hljs-type')) {
        return { color: '953800' };
      }
    }
    return { color: '24292F' };
  };

  const pushStyledText = (str, style) => {
    const parts = String(str).split('\n');
    for (let i = 0; i < parts.length; i++) {
      if (i > 0) lines.push([]);
      if (parts[i].length > 0) {
        lines[lines.length - 1].push(
          new TextRun({
            text: parts[i],
            font: fonts.mono,
            size: 19, // 9.5pt
            color: style.color,
            bold: Boolean(style.bold),
            italics: Boolean(style.italics)
          })
        );
      }
    }
  };

  const walkHast = (nodes, activeClasses = []) => {
    for (const n of nodes) {
      if (n.type === 'text') {
        pushStyledText(n.value || '', colorFromClasses(activeClasses));
      } else if (n.type === 'element') {
        const cls = Array.isArray(n.properties?.className) ? n.properties.className : [];
        walkHast(n.children || [], [...activeClasses, ...cls]);
      }
    }
  };

  try {
    const lang = (language || '').trim().toLowerCase();
    let tree;
    if (lang && lowlightInstance.registered(lang)) {
      tree = lowlightInstance.highlight(lang, code);
    } else {
      pushStyledText(code, { color: '24292F' });
    }
    if (tree && tree.children) {
      walkHast(tree.children, []);
    }
  } catch (_) {
    lines.length = 0;
    lines.push([]);
    pushStyledText(code, { color: '24292F' });
  }

  return lines.map(
    (runs) =>
      new Paragraph({
        children: runs.length > 0 ? runs : [new TextRun({ text: ' ', font: fonts.mono, size: 19 })],
        spacing: { before: 0, after: 20, line: 300 }
      })
  );
}

/**
 * 构建带浅灰底纹边框的代码块容器 Table
 */
function buildCodeBlockTable(code, language, fonts) {
  const headerRuns = [];
  if (language) {
    headerRuns.push(
      new Paragraph({
        alignment: AlignmentType.RIGHT,
        spacing: { before: 0, after: 60 },
        children: [
          new TextRun({
            text: language.toUpperCase(),
            font: fonts.mono,
            size: 16,
            color: '8C959F',
            bold: true
          })
        ]
      })
    );
  }

  const codeParagraphs = highlightCodeToParagraphs(code, language, fonts);

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    margins: { top: 140, bottom: 140, left: 200, right: 200 },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 4, color: 'D0D7DE' },
      bottom: { style: BorderStyle.SINGLE, size: 4, color: 'D0D7DE' },
      left: { style: BorderStyle.SINGLE, size: 4, color: 'D0D7DE' },
      right: { style: BorderStyle.SINGLE, size: 4, color: 'D0D7DE' }
    },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            shading: { type: ShadingType.CLEAR, fill: 'F6F8FA', color: 'auto' },
            children: [...headerRuns, ...codeParagraphs]
          })
        ]
      })
    ]
  });
}

/**
 * 核心入口：将 ProseMirror 文档 AST 转换为标准 Word (.docx) Uint8Array 字节流
 */
export async function buildDocxBuffer({
  pmDoc,
  baseDir = '',
  theme = 'github',
  fontSize = 16
}) {
  const fonts = getThemeFonts(theme);
  const currentThemeIsDark = theme === 'night' || theme === 'onedark';
  // 基准字号映射：16px -> 11pt (22 half-points)
  const baseHalfPt = Math.max(18, Math.min(32, Math.round((Number(fontSize) || 16) * 1.375)));

  // 预先收集所有标题及其唯一书签锚点（供 [TOC] 与页内 #锚点 跳转共用）
  const headingRecords = [];
  const headingBookmarkByPos = new Map();
  let headingCounter = 0;

  pmDoc.descendants((node, pos) => {
    if (node.type.name === 'heading') {
      headingCounter++;
      const bookmarkId = `_TyporaMD_Toc_${headingCounter}`;
      const text = node.textContent || '（无标题）';
      const record = {
        id: bookmarkId,
        level: Number(node.attrs.level) || 1,
        text,
        slug: text.trim().toLowerCase().replace(/\s+/g, '-')
      };
      headingRecords.push(record);
      headingBookmarkByPos.set(pos, record);
    }
  });

  // 转换行内子节点数组
  async function convertInlineNodes(parentNode, extraStyle = {}) {
    const runs = [];
    const children = [];
    parentNode.forEach((child) => children.push(child));

    for (const child of children) {
      const type = child.type.name;

      if (type === 'text') {
        const text = child.text || '';
        if (!text) continue;
        const marks = child.marks || [];
        const hasBold = extraStyle.bold || marks.some((m) => m.type.name === 'bold');
        const hasItalic = extraStyle.italics || marks.some((m) => m.type.name === 'italic');
        const hasUnderline = marks.some((m) => m.type.name === 'underline');
        const hasStrike = extraStyle.strike || marks.some((m) => m.type.name === 'strike');
        const hasHighlight = marks.some((m) => m.type.name === 'highlight');
        const hasCode = marks.some((m) => m.type.name === 'code');
        const hasSub = marks.some((m) => m.type.name === 'subscript');
        const hasSup = marks.some((m) => m.type.name === 'superscript');
        const linkMark = marks.find((m) => m.type.name === 'link');

        const runOpts = {
          text,
          font: hasCode ? fonts.mono : extraStyle.font || fonts.body,
          size: hasCode ? Math.max(16, baseHalfPt - 2) : extraStyle.size || baseHalfPt,
          bold: hasBold,
          italics: hasItalic,
          strike: hasStrike,
          subScript: hasSub,
          superScript: hasSup,
          color: linkMark
            ? '0969DA'
            : extraStyle.color || (hasCode ? '24292F' : '1F2328'),
          ...(hasUnderline || linkMark
            ? { underline: { type: UnderlineType.SINGLE, color: linkMark ? '0969DA' : undefined } }
            : {}),
          ...(hasHighlight ? { highlight: 'yellow' } : {}),
          ...(hasCode
            ? { shading: { type: ShadingType.CLEAR, fill: 'EFF1F3', color: 'auto' } }
            : {})
        };

        const textRun = new TextRun(runOpts);

        if (linkMark && linkMark.attrs?.href) {
          const href = String(linkMark.attrs.href).trim();
          if (href.startsWith('#')) {
            const targetSlug = decodeURIComponent(href.slice(1)).trim().toLowerCase();
            const matchedHeading = headingRecords.find(
              (h) => h.slug === targetSlug || h.text.trim().toLowerCase() === targetSlug
            );
            if (matchedHeading) {
              runs.push(
                new InternalHyperlink({
                  anchor: matchedHeading.id,
                  children: [textRun]
                })
              );
              continue;
            }
          }
          runs.push(
            new ExternalHyperlink({
              link: href,
              children: [textRun]
            })
          );
        } else {
          runs.push(textRun);
        }
      } else if (type === 'hardBreak') {
        runs.push(new TextRun({ text: '', break: 1 }));
      } else if (type === 'mathInline') {
        runs.push(buildWordMathComponent(child.attrs.latex || '', false));
      } else if (type === 'image') {
        const rawSrc = child.attrs.rawSrc || child.attrs.src || '';
        const payload = await loadImageAsPngPayload(rawSrc, baseDir);
        if (payload) {
          runs.push(
            new ImageRun({
              type: 'png',
              data: payload.data,
              transformation: { width: payload.width, height: payload.height }
            })
          );
        } else {
          runs.push(
            new TextRun({
              text: `[图片: ${child.attrs.alt || rawSrc}]`,
              color: '57606A',
              italics: true
            })
          );
        }
      }
    }

    return runs;
  }

  // 转换块级节点数组
  async function convertBlockNode(node, nodePos = -1, listContext = null) {
    const out = [];
    const type = node.type.name;

    switch (type) {
      case 'frontmatter': {
        const yamlText = (node.attrs.content || '').trim();
        if (yamlText) {
          const yamlLines = yamlText.split(/\r?\n/).map(
            (line) =>
              new Paragraph({
                spacing: { before: 0, after: 20 },
                children: [
                  new TextRun({
                    text: line,
                    font: fonts.mono,
                    size: 18,
                    color: '57606A'
                  })
                ]
              })
          );
          out.push(
            new Table({
              width: { size: 100, type: WidthType.PERCENTAGE },
              margins: { top: 100, bottom: 100, left: 160, right: 160 },
              borders: {
                top: { style: BorderStyle.DASHED, size: 4, color: 'D0D7DE' },
                bottom: { style: BorderStyle.DASHED, size: 4, color: 'D0D7DE' },
                left: { style: BorderStyle.DASHED, size: 4, color: 'D0D7DE' },
                right: { style: BorderStyle.DASHED, size: 4, color: 'D0D7DE' }
              },
              rows: [
                new TableRow({
                  children: [
                    new TableCell({
                      shading: { type: ShadingType.CLEAR, fill: 'F8F9FA', color: 'auto' },
                      children: yamlLines
                    })
                  ]
                })
              ]
            }),
            new Paragraph({ spacing: { before: 0, after: 160 }, children: [] })
          );
        }
        break;
      }

      case 'tocBlock': {
        const tocRows = [
          new Paragraph({
            spacing: { before: 40, after: 100 },
            children: [
              new TextRun({
                text: '目录',
                font: fonts.heading,
                size: baseHalfPt + 2,
                bold: true,
                color: '1F2328'
              })
            ]
          })
        ];

        if (headingRecords.length === 0) {
          tocRows.push(
            new Paragraph({
              children: [new TextRun({ text: '（文档暂无标题）', color: '8C959F', size: baseHalfPt - 2 })]
            })
          );
        } else {
          const minLvl = Math.min(...headingRecords.map((h) => h.level));
          for (const h of headingRecords) {
            tocRows.push(
              new Paragraph({
                indent: { left: (h.level - minLvl) * 280 },
                spacing: { before: 30, after: 40 },
                children: [
                  new InternalHyperlink({
                    anchor: h.id,
                    children: [
                      new TextRun({
                        text: h.text,
                        font: fonts.body,
                        size: h.level === 1 ? baseHalfPt : baseHalfPt - 1,
                        bold: h.level === 1,
                        color: '0969DA'
                      })
                    ]
                  })
                ]
              })
            );
          }
        }

        out.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            margins: { top: 140, bottom: 140, left: 220, right: 200 },
            borders: {
              top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
              bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
              right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
              left: { style: BorderStyle.SINGLE, size: 18, color: '0969DA' }
            },
            rows: [
              new TableRow({
                children: [
                  new TableCell({
                    shading: { type: ShadingType.CLEAR, fill: 'F6F8FA', color: 'auto' },
                    children: tocRows
                  })
                ]
              })
            ]
          }),
          new Paragraph({ spacing: { before: 0, after: 160 }, children: [] })
        );
        break;
      }

      case 'heading': {
        const level = Math.min(Math.max(Number(node.attrs.level) || 1, 1), 6);
        const sizeMap = { 1: 40, 2: 32, 3: 27, 4: 24, 5: 22, 6: 21 };
        const colorMap = {
          1: '1F2328',
          2: '1F2328',
          3: '1F2328',
          4: '24292F',
          5: '57606A',
          6: '6E7781'
        };
        const inlineRuns = await convertInlineNodes(node, {
          bold: true,
          font: fonts.heading,
          size: sizeMap[level],
          color: colorMap[level]
        });

        const record = headingBookmarkByPos.get(nodePos);
        const children = record
          ? [new Bookmark({ id: record.id, children: inlineRuns })]
          : inlineRuns;

        out.push(
          new Paragraph({
            heading: HEADING_LEVEL_MAP[level],
            keepNext: true,
            spacing: {
              before: level === 1 ? 320 : level === 2 ? 260 : 200,
              after: level <= 2 ? 160 : 110
            },
            ...(level <= 2
              ? {
                  border: {
                    bottom: { style: BorderStyle.SINGLE, size: 6, space: 4, color: 'D8DEE4' }
                  }
                }
              : {}),
            children
          })
        );
        break;
      }

      case 'paragraph': {
        const extraStyle = {};
        if (listContext?.taskChecked) {
          extraStyle.color = '8C959F';
          extraStyle.strike = true;
        }
        const runs = await convertInlineNodes(node, extraStyle);

        if (listContext) {
          const prefixRuns = [];
          if (listContext.marker) {
            prefixRuns.push(
              new TextRun({
                text: listContext.marker,
                font: fonts.body,
                size: baseHalfPt,
                bold: listContext.isTask,
                color: listContext.taskChecked ? '0969DA' : '57606A'
              })
            );
          }
          out.push(
            new Paragraph({
              indent: { left: 360 * listContext.depth, hanging: 260 },
              spacing: { before: 30, after: 70, line: 340 },
              children: [...prefixRuns, ...runs]
            })
          );
        } else {
          out.push(
            new Paragraph({
              alignment: extraStyle.alignment,
              spacing: { before: 0, after: 150, line: 360 },
              children: runs
            })
          );
        }
        break;
      }

      case 'codeBlock': {
        const lang = (node.attrs.language || '').trim().toLowerCase();
        const codeText = node.textContent || '';

        if (lang === 'mermaid') {
          const mmdPng = await renderMermaidToPngPayload(codeText, currentThemeIsDark);
          if (mmdPng) {
            out.push(
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 140, after: 180 },
                children: [
                  new ImageRun({
                    type: 'png',
                    data: mmdPng.data,
                    transformation: { width: mmdPng.width, height: mmdPng.height }
                  })
                ]
              })
            );
            break;
          }
        }

        out.push(
          buildCodeBlockTable(codeText, lang, fonts),
          new Paragraph({ spacing: { before: 0, after: 140 }, children: [] })
        );
        break;
      }

      case 'mathBlock': {
        const mathComp = buildWordMathComponent(node.attrs.latex || '', true);
        out.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 160, after: 180 },
            children: [mathComp]
          })
        );
        break;
      }

      case 'blockquote': {
        const alertKey = node.attrs.alert ? String(node.attrs.alert).toLowerCase() : null;
        const alertCfg = alertKey ? ALERT_META[alertKey] : null;

        const innerChildren = [];
        const childNodes = [];
        node.forEach((c) => childNodes.push(c));

        if (alertCfg) {
          innerChildren.push(
            new Paragraph({
              spacing: { before: 20, after: 80 },
              children: [
                new TextRun({
                  text: alertCfg.title,
                  font: fonts.heading,
                  size: baseHalfPt - 1,
                  bold: true,
                  color: alertCfg.text
                })
              ]
            })
          );
        }

        for (const c of childNodes) {
          if (c.type.name === 'paragraph') {
            const runs = await convertInlineNodes(c, {
              color: alertCfg ? '24292F' : '57606A'
            });
            innerChildren.push(
              new Paragraph({
                spacing: { before: 20, after: 80, line: 340 },
                children: runs
              })
            );
          } else {
            const nested = await convertBlockNode(c);
            innerChildren.push(...nested);
          }
        }

        out.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            margins: { top: 110, bottom: 110, left: 200, right: 160 },
            borders: {
              top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
              bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
              right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
              left: {
                style: BorderStyle.SINGLE,
                size: 24,
                color: alertCfg ? alertCfg.border : 'D0D7DE'
              }
            },
            rows: [
              new TableRow({
                children: [
                  new TableCell({
                    shading: {
                      type: ShadingType.CLEAR,
                      fill: alertCfg ? alertCfg.bg : 'F9FAFB',
                      color: 'auto'
                    },
                    children:
                      innerChildren.length > 0
                        ? innerChildren
                        : [new Paragraph({ children: [] })]
                  })
                ]
              })
            ]
          }),
          new Paragraph({ spacing: { before: 0, after: 140 }, children: [] })
        );
        break;
      }

      case 'bulletList': {
        const depth = (listContext?.depth || 0) + 1;
        const bullets = ['•  ', '◦  ', '▪  '];
        const bulletChar = bullets[(depth - 1) % bullets.length];

        const items = [];
        node.forEach((item) => items.push(item));
        for (const item of items) {
          const itemBlocks = [];
          item.forEach((b) => itemBlocks.push(b));
          for (let i = 0; i < itemBlocks.length; i++) {
            const converted = await convertBlockNode(itemBlocks[i], -1, {
              depth,
              marker: i === 0 ? bulletChar : '   '
            });
            out.push(...converted);
          }
        }
        break;
      }

      case 'orderedList': {
        const depth = (listContext?.depth || 0) + 1;
        const start = Number(node.attrs.start) || 1;
        const items = [];
        node.forEach((item) => items.push(item));

        for (let idx = 0; idx < items.length; idx++) {
          const itemBlocks = [];
          items[idx].forEach((b) => itemBlocks.push(b));
          for (let i = 0; i < itemBlocks.length; i++) {
            const converted = await convertBlockNode(itemBlocks[i], -1, {
              depth,
              marker: i === 0 ? `${start + idx}. ` : '   '
            });
            out.push(...converted);
          }
        }
        break;
      }

      case 'taskList': {
        const depth = (listContext?.depth || 0) + 1;
        const items = [];
        node.forEach((item) => items.push(item));

        for (const item of items) {
          const checked = Boolean(item.attrs.checked);
          const marker = checked ? '☑  ' : '☐  ';
          const itemBlocks = [];
          item.forEach((b) => itemBlocks.push(b));

          for (let i = 0; i < itemBlocks.length; i++) {
            const converted = await convertBlockNode(itemBlocks[i], -1, {
              depth,
              isTask: true,
              taskChecked: checked,
              marker: i === 0 ? marker : '   '
            });
            out.push(...converted);
          }
        }
        break;
      }

      case 'table': {
        const docRows = [];
        const rowNodes = [];
        node.forEach((r) => rowNodes.push(r));

        for (let rIdx = 0; rIdx < rowNodes.length; rIdx++) {
          const rowNode = rowNodes[rIdx];
          const isHeaderRow = rIdx === 0;
          const isEvenBodyRow = rIdx > 0 && rIdx % 2 === 0;
          const docCells = [];

          const cellNodes = [];
          rowNode.forEach((c) => cellNodes.push(c));

          for (const cellNode of cellNodes) {
            const alignAttr = cellNode.attrs.textAlign;
            const alignment =
              alignAttr === 'center'
                ? AlignmentType.CENTER
                : alignAttr === 'right'
                ? AlignmentType.RIGHT
                : AlignmentType.LEFT;

            const cellParagraphs = [];
            const cellBlocks = [];
            cellNode.forEach((b) => cellBlocks.push(b));

            for (const b of cellBlocks) {
              if (b.type.name === 'paragraph') {
                const runs = await convertInlineNodes(b, {
                  bold: isHeaderRow,
                  size: Math.max(18, baseHalfPt - 1)
                });
                cellParagraphs.push(
                  new Paragraph({
                    alignment,
                    spacing: { before: 40, after: 40, line: 300 },
                    children: runs
                  })
                );
              } else {
                const nested = await convertBlockNode(b);
                cellParagraphs.push(...nested);
              }
            }

            docCells.push(
              new TableCell({
                verticalAlign: VerticalAlign.CENTER,
                shading: isHeaderRow
                  ? { type: ShadingType.CLEAR, fill: 'F3F5F8', color: 'auto' }
                  : isEvenBodyRow
                  ? { type: ShadingType.CLEAR, fill: 'FAFBFD', color: 'auto' }
                  : undefined,
                margins: { top: 90, bottom: 90, left: 140, right: 140 },
                children:
                  cellParagraphs.length > 0
                    ? cellParagraphs
                    : [new Paragraph({ alignment, children: [] })]
              })
            );
          }

          docRows.push(
            new TableRow({
              tableHeader: isHeaderRow,
              children: docCells
            })
          );
        }

        if (docRows.length > 0) {
          out.push(
            new Table({
              width: { size: 100, type: WidthType.PERCENTAGE },
              borders: {
                top: { style: BorderStyle.SINGLE, size: 6, color: 'D0D7DE' },
                bottom: { style: BorderStyle.SINGLE, size: 6, color: 'D0D7DE' },
                left: { style: BorderStyle.SINGLE, size: 6, color: 'D0D7DE' },
                right: { style: BorderStyle.SINGLE, size: 6, color: 'D0D7DE' },
                insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: 'D8DEE4' },
                insideVertical: { style: BorderStyle.SINGLE, size: 4, color: 'D8DEE4' }
              },
              rows: docRows
            }),
            new Paragraph({ spacing: { before: 0, after: 160 }, children: [] })
          );
        }
        break;
      }

      case 'horizontalRule': {
        out.push(
          new Paragraph({
            spacing: { before: 200, after: 200 },
            border: {
              bottom: { style: BorderStyle.SINGLE, size: 8, space: 1, color: 'D0D7DE' }
            },
            children: []
          })
        );
        break;
      }

      case 'image': {
        const rawSrc = node.attrs.rawSrc || node.attrs.src || '';
        const payload = await loadImageAsPngPayload(rawSrc, baseDir);
        if (payload) {
          out.push(
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { before: 120, after: 140 },
              children: [
                new ImageRun({
                  type: 'png',
                  data: payload.data,
                  transformation: { width: payload.width, height: payload.height }
                })
              ]
            })
          );
        }
        break;
      }

      default: {
        if (node.isTextblock) {
          const runs = await convertInlineNodes(node);
          out.push(new Paragraph({ spacing: { after: 140 }, children: runs }));
        }
        break;
      }
    }

    return out;
  }

  // 按顺序转换顶层块级节点
  const topBlocks = [];
  pmDoc.forEach((child, offset) => {
    topBlocks.push({ node: child, pos: offset });
  });

  const sectionChildren = [];
  for (const { node, pos } of topBlocks) {
    const converted = await convertBlockNode(node, pos, null);
    sectionChildren.push(...converted);
  }

  if (sectionChildren.length === 0) {
    sectionChildren.push(new Paragraph({ children: [] }));
  }

  const wordDoc = new Document({
    creator: 'TyporaMD Desktop',
    description: 'Exported from TyporaMD',
    styles: {
      default: {
        document: {
          run: {
            font: fonts.body,
            size: baseHalfPt,
            color: '1F2328'
          },
          paragraph: {
            spacing: { line: 360 }
          }
        }
      }
    },
    numbering: {
      config: [
        {
          reference: 'default-numbering',
          levels: [
            {
              level: 0,
              format: LevelFormat.DECIMAL,
              text: '%1.',
              alignment: AlignmentType.START
            }
          ]
        }
      ]
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 }, // A4
            margin: { top: 1247, bottom: 1247, left: 1361, right: 1361 }
          }
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({
                    children: [PageNumber.CURRENT],
                    font: fonts.body,
                    size: 18,
                    color: '8C959F'
                  })
                ]
              })
            ]
          })
        },
        children: sectionChildren
      }
    ]
  });

  const blob = await Packer.toBlob(wordDoc);
  const arrayBuf = await blob.arrayBuffer();
  return new Uint8Array(arrayBuf);
}
