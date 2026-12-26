import MarkdownIt from 'markdown-it';

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * 在渲染进程同步将 Markdown 中的相对图片路径解析为 typora-asset:// URL
 */
export function resolveMarkdownAssetUrl(rawSrc, baseDir) {
  if (!rawSrc) return '';
  const trimmed = rawSrc.trim();
  if (/^(https?:|data:|typora-asset:|blob:)/i.test(trimmed)) {
    return trimmed;
  }

  // 处理 file://
  if (/^file:\/\//i.test(trimmed)) {
    const filePath = decodeURIComponent(trimmed.replace(/^file:\/\/\/?/, ''));
    return `typora-asset://local/?path=${encodeURIComponent(filePath)}`;
  }

  let decoded = trimmed;
  try {
    decoded = decodeURIComponent(trimmed);
  } catch (_) {}

  // 判断是否已经是绝对路径（Windows 盘符 C:\ 或 UNC \\ 或 Unix /）
  const isWinAbs = /^[a-zA-Z]:[\\/]/.test(decoded) || /^\\\\/.test(decoded);
  const isUnixAbs = decoded.startsWith('/');

  if (isWinAbs || (isUnixAbs && !baseDir)) {
    return `typora-asset://local/?path=${encodeURIComponent(decoded)}`;
  }

  if (!baseDir) return trimmed;

  // 拼接 baseDir 与相对路径（规范化 . 和 ..）
  const sep = baseDir.includes('\\') ? '\\' : '/';
  const baseParts = baseDir.replace(/[\\/]+$/, '').split(/[\\/]/);
  const relParts = decoded.split(/[\\/]/);

  for (const part of relParts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (baseParts.length > 1) baseParts.pop();
    } else {
      baseParts.push(part);
    }
  }

  const absPath = baseParts.join(sep);
  return `typora-asset://local/?path=${encodeURIComponent(absPath)}`;
}

/**
 * 自定义 markdown-it 插件：支持 [TOC]、$$...$$ 块公式、$...$ 行内公式、==高亮==、~下标~、^上标^、任务列表与 GFM Alert
 */
function typoraExtensionsPlugin(md) {
  // 1. [TOC] 块规则
  md.block.ruler.before('paragraph', 'toc_block', (state, startLine, _endLine, silent) => {
    const pos = state.bMarks[startLine] + state.tShift[startLine];
    const max = state.eMarks[startLine];
    const lineText = state.src.slice(pos, max).trim();
    if (!/^\[toc\]$/i.test(lineText)) return false;
    if (silent) return true;

    state.line = startLine + 1;
    const token = state.push('toc_block', 'div', 0);
    token.map = [startLine, state.line];
    return true;
  });

  md.renderer.rules.toc_block = () => '<div data-type="toc-block"></div>\n';

  // 2. $$ ... $$ 数学公式块规则
  md.block.ruler.before('fence', 'math_block', (state, startLine, endLine, silent) => {
    const pos = state.bMarks[startLine] + state.tShift[startLine];
    const max = state.eMarks[startLine];
    const firstLine = state.src.slice(pos, max).trim();

    if (!firstLine.startsWith('$$')) return false;

    // 单行 $$ ... $$
    if (firstLine.length > 4 && firstLine.endsWith('$$')) {
      if (silent) return true;
      const latex = firstLine.slice(2, -2).trim();
      state.line = startLine + 1;
      const token = state.push('math_block', 'div', 0);
      token.content = latex;
      token.map = [startLine, state.line];
      return true;
    }

    // 多行 $$\n ... \n$$
    if (firstLine !== '$$') return false;
    let nextLine = startLine;
    let found = false;
    while (nextLine + 1 < endLine) {
      nextLine++;
      const lPos = state.bMarks[nextLine] + state.tShift[nextLine];
      const lMax = state.eMarks[nextLine];
      const text = state.src.slice(lPos, lMax).trim();
      if (text === '$$') {
        found = true;
        break;
      }
    }
    if (!found) return false;
    if (silent) return true;

    const content = state.getLines(startLine + 1, nextLine, state.tShift[startLine], false);
    state.line = nextLine + 1;
    const token = state.push('math_block', 'div', 0);
    token.content = content.replace(/\n$/, '');
    token.map = [startLine, state.line];
    return true;
  });

  md.renderer.rules.math_block = (tokens, idx) => {
    const latex = tokens[idx].content || '';
    return `<div data-type="math-block" data-latex="${escapeHtml(latex)}"></div>\n`;
  };

  // 3. $...$ 行内数学公式规则
  md.inline.ruler.after('escape', 'math_inline', (state, silent) => {
    if (state.src[state.pos] !== '$') return false;
    // 排除 $$
    if (state.src[state.pos + 1] === '$') return false;

    const start = state.pos + 1;
    if (start >= state.posMax) return false;

    // 起始 $ 右侧不能是空格或 Tab
    const firstCh = state.src[start];
    if (firstCh === ' ' || firstCh === '\t' || firstCh === '\n') return false;

    let match = start;
    let found = -1;
    while (match < state.posMax) {
      const ch = state.src[match];
      if (ch === '\\') {
        match += 2;
        continue;
      }
      if (ch === '$') {
        const prevCh = state.src[match - 1];
        const nextCh = state.src[match + 1] || '';
        // 闭合 $ 左侧不能为空白，右侧不能紧接数字
        if (prevCh !== ' ' && prevCh !== '\t' && !/[0-9]/.test(nextCh)) {
          found = match;
          break;
        }
      }
      match++;
    }

    if (found === -1) return false;
    const latex = state.src.slice(start, found);
    if (!latex.trim()) return false;

    if (!silent) {
      const token = state.push('math_inline', 'span', 0);
      token.content = latex;
    }
    state.pos = found + 1;
    return true;
  });

  md.renderer.rules.math_inline = (tokens, idx) => {
    const latex = tokens[idx].content || '';
    return `<span data-type="math-inline" data-latex="${escapeHtml(latex)}"></span>`;
  };

  // 4. ==高亮== 规则
  md.inline.ruler.before('emphasis', 'mark_highlight', (state, silent) => {
    const start = state.pos;
    if (state.src[start] !== '=' || state.src[start + 1] !== '=') return false;
    const contentStart = start + 2;
    if (contentStart >= state.posMax || state.src[contentStart] === '=') return false;

    const closeIdx = state.src.indexOf('==', contentStart);
    if (closeIdx === -1 || closeIdx >= state.posMax) return false;
    const inner = state.src.slice(contentStart, closeIdx);
    if (!inner.trim() || inner.includes('\n')) return false;

    if (!silent) {
      state.push('mark_open', 'mark', 1);
      const t = state.push('text', '', 0);
      t.content = inner;
      state.push('mark_close', 'mark', -1);
    }
    state.pos = closeIdx + 2;
    return true;
  });

  // 5. ~下标~ 规则（避开 ~~删除线~~）
  md.inline.ruler.after('strikethrough', 'subscript_inline', (state, silent) => {
    const start = state.pos;
    if (state.src[start] !== '~' || state.src[start + 1] === '~') return false;
    let pos = start + 1;
    while (pos < state.posMax && state.src[pos] !== '~' && !/\s/.test(state.src[pos])) {
      pos++;
    }
    if (pos === start + 1 || pos >= state.posMax || state.src[pos] !== '~' || state.src[pos + 1] === '~') {
      return false;
    }
    if (!silent) {
      state.push('sub_open', 'sub', 1);
      const t = state.push('text', '', 0);
      t.content = state.src.slice(start + 1, pos);
      state.push('sub_close', 'sub', -1);
    }
    state.pos = pos + 1;
    return true;
  });

  // 6. ^上标^ 规则
  md.inline.ruler.after('strikethrough', 'superscript_inline', (state, silent) => {
    const start = state.pos;
    if (state.src[start] !== '^') return false;
    let pos = start + 1;
    while (pos < state.posMax && state.src[pos] !== '^' && !/\s/.test(state.src[pos])) {
      pos++;
    }
    if (pos === start + 1 || pos >= state.posMax || state.src[pos] !== '^') {
      return false;
    }
    if (!silent) {
      state.push('sup_open', 'sup', 1);
      const t = state.push('text', '', 0);
      t.content = state.src.slice(start + 1, pos);
      state.push('sup_close', 'sup', -1);
    }
    state.pos = pos + 1;
    return true;
  });

  // 7. GFM 任务列表 (- [ ] / - [x]) 与 GFM Alerts (> [!NOTE])
  md.core.ruler.after('inline', 'typora_postprocess', (state) => {
    const tokens = state.tokens;

    for (let i = 0; i < tokens.length; i++) {
      // 处理 GFM Alert 引用块 > [!TIP]
      if (tokens[i].type === 'blockquote_open') {
        const nextP = tokens[i + 1];
        const nextInline = tokens[i + 2];
        if (
          nextP &&
          nextP.type === 'paragraph_open' &&
          nextInline &&
          nextInline.type === 'inline' &&
          nextInline.children &&
          nextInline.children.length > 0
        ) {
          const firstChild = nextInline.children[0];
          if (firstChild.type === 'text') {
            const m = firstChild.content.match(
              /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/i
            );
            if (m) {
              const alertType = m[1].toLowerCase();
              tokens[i].attrSet('data-alert', alertType);
              firstChild.content = firstChild.content.slice(m[0].length);
              // 如果第一行后面紧接 softbreak，去掉该空行断行
              if (!firstChild.content && nextInline.children[1]?.type === 'softbreak') {
                nextInline.children.splice(0, 2);
              }
            }
          }
        }
      }

      // 处理任务列表
      if (tokens[i].type === 'bullet_list_open') {
        // 找到配对的 bullet_list_close
        let depth = 1;
        let closeIdx = i + 1;
        const directItems = [];
        while (closeIdx < tokens.length && depth > 0) {
          if (tokens[closeIdx].type === 'bullet_list_open') depth++;
          else if (tokens[closeIdx].type === 'bullet_list_close') depth--;
          else if (depth === 1 && tokens[closeIdx].type === 'list_item_open') {
            directItems.push(closeIdx);
          }
          closeIdx++;
        }

        let isTaskList = false;
        const itemChecks = new Map();

        for (const itemIdx of directItems) {
          // 查找该 list_item 下的第一个 inline token
          const inlineTok =
            tokens[itemIdx + 1]?.type === 'paragraph_open'
              ? tokens[itemIdx + 2]
              : tokens[itemIdx + 1];
          if (
            inlineTok &&
            inlineTok.type === 'inline' &&
            inlineTok.children &&
            inlineTok.children.length > 0
          ) {
            const first = inlineTok.children[0];
            if (first.type === 'text') {
              const m = first.content.match(/^\[([ xX])\]\s+/);
              if (m) {
                isTaskList = true;
                const checked = m[1].toLowerCase() === 'x';
                itemChecks.set(itemIdx, checked);
                first.content = first.content.slice(m[0].length);
              }
            }
          }
        }

        if (isTaskList) {
          tokens[i].attrSet('data-type', 'taskList');
          for (const itemIdx of directItems) {
            tokens[itemIdx].attrSet('data-type', 'taskItem');
            tokens[itemIdx].attrSet(
              'data-checked',
              itemChecks.get(itemIdx) ? 'true' : 'false'
            );
          }
        }
      }
    }
  });
}

export function createMarkdownParser(getBaseDir) {
  const md = new MarkdownIt({
    html: true,
    linkify: true,
    typographer: false,
    breaks: false
  });

  md.use(typoraExtensionsPlugin);

  // 自定义图片渲染：同时保留原始路径 data-raw-src 与本地可加载 URL src
  md.renderer.rules.image = (tokens, idx) => {
    const token = tokens[idx];
    const rawSrc = token.attrGet('src') || '';
    const title = token.attrGet('title') || '';
    const alt = token.content || '';
    const baseDir = typeof getBaseDir === 'function' ? getBaseDir() : '';
    const resolvedSrc = resolveMarkdownAssetUrl(rawSrc, baseDir);

    const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
    return `<img src="${escapeHtml(resolvedSrc)}" data-raw-src="${escapeHtml(rawSrc)}" alt="${escapeHtml(alt)}"${titleAttr}>`;
  };

  return {
    parse(markdownText = '') {
      if (!markdownText) return '<p></p>';
      let text = String(markdownText).replace(/\r\n/g, '\n');
      let frontMatterHtml = '';

      // 解析顶部 YAML Front Matter
      if (text.startsWith('---\n')) {
        const fmMatch = text.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
        if (fmMatch) {
          const yamlContent = fmMatch[1];
          frontMatterHtml = `<div data-type="frontmatter" data-content="${escapeHtml(yamlContent)}"></div>\n`;
          text = text.slice(fmMatch[0].length);
        }
      }

      const bodyHtml = md.render(text);
      const combined = frontMatterHtml + bodyHtml;
      return combined.trim() || '<p></p>';
    }
  };
}
