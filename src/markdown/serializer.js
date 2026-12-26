/**
 * 将 ProseMirror 文档 AST 无损序列化为规范的 GFM + Typora 扩展 Markdown
 */

function wrapMark(text, open, close = open) {
  if (!text) return '';
  const leadMatch = text.match(/^\s+/);
  const trailMatch = text.match(/\s+$/);
  const lead = leadMatch ? leadMatch[0] : '';
  const trail = trailMatch && lead.length < text.length ? trailMatch[0] : '';
  const core = text.slice(lead.length, text.length - trail.length);
  if (!core) return text;
  return `${lead}${open}${core}${close}${trail}`;
}

function serializeTextNode(node, inTable = false) {
  let text = node.text || '';
  if (!text) return '';

  const marks = node.marks || [];
  const codeMark = marks.find((m) => m.type.name === 'code');

  if (codeMark) {
    const hasBacktick = text.includes('`');
    const delim = hasBacktick ? '``' : '`';
    const pad = hasBacktick && (text.startsWith('`') || text.endsWith('`')) ? ' ' : '';
    text = `${delim}${pad}${text}${pad}${delim}`;
  } else if (inTable) {
    text = text.replace(/\|/g, '\\|');
  }

  for (const mark of marks) {
    const name = mark.type.name;
    if (name === 'code') continue;
    if (name === 'bold') {
      text = wrapMark(text, '**');
    } else if (name === 'italic') {
      text = wrapMark(text, '*');
    } else if (name === 'strike') {
      text = wrapMark(text, '~~');
    } else if (name === 'highlight') {
      text = wrapMark(text, '==');
    } else if (name === 'underline') {
      text = wrapMark(text, '<u>', '</u>');
    } else if (name === 'subscript') {
      text = wrapMark(text, '~');
    } else if (name === 'superscript') {
      text = wrapMark(text, '^');
    } else if (name === 'link') {
      const href = mark.attrs.href || '';
      const title = mark.attrs.title ? ` "${mark.attrs.title.replace(/"/g, '\\"')}"` : '';
      text = `[${text}](${href}${title})`;
    }
  }

  return text;
}

function serializeInline(parentNode, inTable = false) {
  const parts = [];
  parentNode.forEach((child) => {
    const type = child.type.name;
    if (type === 'text') {
      parts.push(serializeTextNode(child, inTable));
    } else if (type === 'hardBreak') {
      parts.push(inTable ? '<br>' : '  \n');
    } else if (type === 'mathInline') {
      const latex = (child.attrs.latex || '').trim();
      parts.push(`$${latex}$`);
    } else if (type === 'image') {
      const src = child.attrs.rawSrc || child.attrs.src || '';
      const alt = child.attrs.alt || '';
      const title = child.attrs.title ? ` "${child.attrs.title.replace(/"/g, '\\"')}"` : '';
      parts.push(`![${alt}](${src}${title})`);
    }
  });
  return parts.join('');
}

function serializeTable(tableNode) {
  const rows = [];
  const aligns = [];

  tableNode.forEach((rowNode, _offset, rowIdx) => {
    const cells = [];
    rowNode.forEach((cellNode, _cOffset, colIdx) => {
      if (rowIdx === 0) {
        aligns[colIdx] = cellNode.attrs.textAlign || null;
      }
      const cellParts = [];
      cellNode.forEach((block) => {
        if (block.type.name === 'paragraph') {
          cellParts.push(serializeInline(block, true));
        } else {
          cellParts.push(serializeBlock(block).replace(/\n+/g, '<br>'));
        }
      });
      cells.push(cellParts.join('<br>').trim());
    });
    rows.push(cells);
  });

  if (rows.length === 0) return '';
  const colCount = Math.max(...rows.map((r) => r.length), 1);

  const formatRow = (row) => {
    const padded = Array.from({ length: colCount }, (_, i) => row[i] ?? '');
    return `| ${padded.join(' | ')} |`;
  };

  const sepCells = Array.from({ length: colCount }, (_, i) => {
    const align = aligns[i];
    if (align === 'center') return ':---:';
    if (align === 'right') return '---:';
    if (align === 'left') return ':---';
    return '---';
  });

  const lines = [
    formatRow(rows[0]),
    `| ${sepCells.join(' | ')} |`,
    ...rows.slice(1).map(formatRow)
  ];

  return lines.join('\n');
}

function serializeListItemChildren(itemNode, prefix, childIndent) {
  const blocks = [];
  itemNode.forEach((child) => {
    blocks.push(serializeBlock(child));
  });
  if (blocks.length === 0) return `${prefix}`;

  const first = blocks[0];
  const rest = blocks
    .slice(1)
    .map((b) =>
      b
        .split('\n')
        .map((line) => (line ? `${childIndent}${line}` : ''))
        .join('\n')
    );

  return [`${prefix}${first}`, ...rest].join('\n');
}

function serializeBlock(node) {
  const type = node.type.name;

  switch (type) {
    case 'frontmatter':
      return `---\n${node.attrs.content || ''}\n---`;

    case 'tocBlock':
      return '[TOC]';

    case 'heading': {
      const level = Math.min(Math.max(Number(node.attrs.level) || 1, 1), 6);
      return `${'#'.repeat(level)} ${serializeInline(node)}`;
    }

    case 'paragraph':
      return serializeInline(node);

    case 'codeBlock': {
      const lang = (node.attrs.language || '').trim();
      const code = node.textContent || '';
      const tickMatches = code.match(/`{3,}/g);
      const maxTicks = tickMatches ? Math.max(...tickMatches.map((m) => m.length)) : 2;
      const fence = '`'.repeat(Math.max(3, maxTicks + 1));
      return `${fence}${lang}\n${code}\n${fence}`;
    }

    case 'mathBlock': {
      const latex = node.attrs.latex || '';
      return `$$\n${latex}\n$$`;
    }

    case 'horizontalRule':
      return '---';

    case 'blockquote': {
      const innerBlocks = [];
      node.forEach((child) => innerBlocks.push(serializeBlock(child)));
      const rawInner = innerBlocks.join('\n\n');
      const quotedLines = rawInner
        .split('\n')
        .map((l) => (l.length > 0 ? `> ${l}` : '>'))
        .join('\n');
      if (node.attrs.alert) {
        return `> [!${String(node.attrs.alert).toUpperCase()}]\n${quotedLines}`;
      }
      return quotedLines;
    }

    case 'bulletList': {
      const items = [];
      node.forEach((item) => {
        items.push(serializeListItemChildren(item, '- ', '  '));
      });
      return items.join('\n');
    }

    case 'orderedList': {
      const start = Number(node.attrs.start) || 1;
      const items = [];
      node.forEach((item, _offset, idx) => {
        const marker = `${start + idx}. `;
        items.push(serializeListItemChildren(item, marker, ' '.repeat(marker.length)));
      });
      return items.join('\n');
    }

    case 'taskList': {
      const items = [];
      node.forEach((item) => {
        const checked = item.attrs.checked ? 'x' : ' ';
        items.push(serializeListItemChildren(item, `- [${checked}] `, '  '));
      });
      return items.join('\n');
    }

    case 'table':
      return serializeTable(node);

    case 'image': {
      const src = node.attrs.rawSrc || node.attrs.src || '';
      const alt = node.attrs.alt || '';
      const title = node.attrs.title ? ` "${node.attrs.title.replace(/"/g, '\\"')}"` : '';
      return `![${alt}](${src}${title})`;
    }

    default:
      if (node.isTextblock) return serializeInline(node);
      return node.textContent || '';
  }
}

export function serializeDocToMarkdown(doc) {
  if (!doc) return '';
  const blocks = [];
  doc.forEach((child) => {
    blocks.push(serializeBlock(child));
  });
  return blocks.join('\n\n') + '\n';
}
