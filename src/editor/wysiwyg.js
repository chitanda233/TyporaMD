import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Table from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Link from '@tiptap/extension-link';
import Highlight from '@tiptap/extension-highlight';
import Underline from '@tiptap/extension-underline';
import Subscript from '@tiptap/extension-subscript';
import Superscript from '@tiptap/extension-superscript';
import Placeholder from '@tiptap/extension-placeholder';

import {
  lowlightInstance,
  FrontMatterNode,
  TocBlockNode,
  MathBlockNode,
  MathInlineNode,
  EnhancedCodeBlock,
  createEnhancedImage,
  AlertBlockquote,
  AlignableTableHeader,
  AlignableTableCell
} from './extensions.js';
import { createMarkdownParser } from '../markdown/parser.js';
import { serializeDocToMarkdown } from '../markdown/serializer.js';

export class WysiwygController {
  constructor({
    mountEl,
    scrollContainerEl,
    getBaseDir,
    onChange,
    onSelectionUpdate,
    onPasteImage,
    onOpenLink
  }) {
    this.mountEl = mountEl;
    this.scrollContainerEl = scrollContainerEl;
    this.getBaseDir = getBaseDir;
    this.onChange = onChange;
    this.onSelectionUpdate = onSelectionUpdate;
    this.onPasteImage = onPasteImage;
    this.onOpenLink = onOpenLink;

    this.parser = createMarkdownParser(getBaseDir);
    this.isProgrammaticLoad = false;
    this.typewriterMode = false;
    this.focusMode = false;

    this.editor = new Editor({
      element: mountEl,
      extensions: [
        StarterKit.configure({
          codeBlock: false,
          blockquote: false,
          heading: { levels: [1, 2, 3, 4, 5, 6] }
        }),
        AlertBlockquote,
        EnhancedCodeBlock.configure({
          lowlight: lowlightInstance,
          defaultLanguage: ''
        }),
        createEnhancedImage(getBaseDir).configure({
          inline: true,
          allowBase64: true
        }),
        Table.configure({
          resizable: false
        }),
        TableRow,
        AlignableTableHeader,
        AlignableTableCell,
        TaskList,
        TaskItem.configure({
          nested: true
        }),
        Link.configure({
          openOnClick: false,
          autolink: true
        }),
        Highlight.configure({ multicolor: false }),
        Underline,
        Subscript,
        Superscript,
        FrontMatterNode,
        TocBlockNode,
        MathBlockNode,
        MathInlineNode,
        Placeholder.configure({
          placeholder: '在此输入内容，或拖拽 Markdown 文件进窗口...'
        })
      ],
      content: '<p></p>',
      editorProps: {
        attributes: {
          class: 'typora-wysiwyg-prosemirror',
          spellcheck: 'false'
        },
        handleClick: (_view, _pos, event) => {
          const anchor = event.target.closest('a');
          if (anchor && (event.ctrlKey || event.metaKey || !this.editor.isEditable)) {
            const href = anchor.getAttribute('href');
            if (href) {
              event.preventDefault();
              if (href.startsWith('#')) {
                this.scrollToHeadingSlug(href.slice(1));
              } else if (this.onOpenLink) {
                this.onOpenLink(href);
              }
              return true;
            }
          }
          return false;
        },
        handlePaste: (_view, event) => {
          if (!this.editor.isEditable) return false;
          const items = event.clipboardData?.items;
          if (!items) return false;
          for (const item of items) {
            if (item.type.startsWith('image/')) {
              const file = item.getAsFile();
              if (file && this.onPasteImage) {
                event.preventDefault();
                this.onPasteImage(file);
                return true;
              }
            }
          }
          return false;
        }
      },
      onUpdate: () => {
        if (this.isProgrammaticLoad) return;
        if (this.typewriterMode) this.centerCursorInViewport();
        this.updateActiveFocusBlock();
        if (this.onChange) this.onChange();
      },
      onSelectionUpdate: () => {
        if (this.typewriterMode) this.centerCursorInViewport();
        this.updateActiveFocusBlock();
        if (this.onSelectionUpdate) this.onSelectionUpdate();
      }
    });
  }

  loadMarkdown(markdownText) {
    this.isProgrammaticLoad = true;
    try {
      const html = this.parser.parse(markdownText);
      this.editor.commands.setContent(html, false);
    } finally {
      this.isProgrammaticLoad = false;
    }
    this.updateActiveFocusBlock();
  }

  getMarkdown() {
    return serializeDocToMarkdown(this.editor.state.doc);
  }

  setEditable(editable) {
    this.editor.setEditable(editable);
  }

  setFocusMode(enabled) {
    this.focusMode = enabled;
    this.mountEl.classList.toggle('typora-focus-mode', enabled);
    this.updateActiveFocusBlock();
  }

  setTypewriterMode(enabled) {
    this.typewriterMode = enabled;
    this.mountEl.classList.toggle('typora-typewriter-mode', enabled);
    if (enabled) this.centerCursorInViewport();
  }

  updateActiveFocusBlock() {
    const prev = this.mountEl.querySelectorAll('.is-focus-active');
    prev.forEach((el) => el.classList.remove('is-focus-active'));
    if (!this.focusMode) return;

    try {
      const { from } = this.editor.state.selection;
      const $pos = this.editor.state.doc.resolve(from);
      if ($pos.depth >= 1) {
        const topPos = $pos.before(1);
        const domNode = this.editor.view.nodeDOM(topPos);
        if (domNode && domNode.classList) {
          domNode.classList.add('is-focus-active');
        }
      }
    } catch (_) {}
  }

  centerCursorInViewport() {
    if (!this.scrollContainerEl) return;
    try {
      const { from } = this.editor.state.selection;
      const coords = this.editor.view.coordsAtPos(from);
      const containerRect = this.scrollContainerEl.getBoundingClientRect();
      const targetCenter = containerRect.top + containerRect.height / 2;
      const delta = coords.top - targetCenter;
      if (Math.abs(delta) > 12) {
        this.scrollContainerEl.scrollTop += delta;
      }
    } catch (_) {}
  }

  extractHeadings() {
    const headings = [];
    this.editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'heading') {
        headings.push({
          level: node.attrs.level,
          text: node.textContent || '（无标题）',
          pos
        });
      }
    });
    return headings;
  }

  scrollToPos(pos) {
    try {
      const domNode = this.editor.view.nodeDOM(pos);
      if (domNode && domNode.scrollIntoView) {
        domNode.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    } catch (_) {}
  }

  scrollToHeadingSlug(slug) {
    const target = decodeURIComponent(slug).trim().toLowerCase();
    const headings = this.extractHeadings();
    const found = headings.find(
      (h) =>
        h.text.trim().toLowerCase().replace(/\s+/g, '-') === target ||
        h.text.trim().toLowerCase() === target
    );
    if (found) this.scrollToPos(found.pos);
  }

  getWordStats() {
    const fullText = this.editor.state.doc.textBetween(
      0,
      this.editor.state.doc.content.size,
      '\n',
      ''
    );
    const { from, to } = this.editor.state.selection;
    const selectedText =
      to > from ? this.editor.state.doc.textBetween(from, to, '\n', '') : '';

    return {
      full: computeTextMetrics(fullText),
      selected: selectedText ? computeTextMetrics(selectedText) : null
    };
  }

  isInTable() {
    return this.editor.isActive('table');
  }

  setTableColumnAlign(align) {
    const { state, view } = this.editor;
    const { $from } = state.selection;

    let tableDepth = -1;
    let cellDepth = -1;
    for (let d = $from.depth; d > 0; d--) {
      const name = $from.node(d).type.name;
      if (name === 'tableCell' || name === 'tableHeader') cellDepth = d;
      if (name === 'table') {
        tableDepth = d;
        break;
      }
    }
    if (tableDepth === -1 || cellDepth === -1) return;

    const rowDepth = cellDepth - 1;
    const colIndex = $from.index(rowDepth);
    const tableNode = $from.node(tableDepth);
    const tableStart = $from.start(tableDepth);

    let tr = state.tr;
    tableNode.forEach((rowNode, rowOffset) => {
      if (colIndex < rowNode.childCount) {
        let cellOffset = 0;
        for (let i = 0; i < colIndex; i++) {
          cellOffset += rowNode.child(i).nodeSize;
        }
        const cellNode = rowNode.child(colIndex);
        const cellPos = tableStart + rowOffset + 1 + cellOffset;
        tr = tr.setNodeMarkup(cellPos, undefined, {
          ...cellNode.attrs,
          textAlign: align
        });
      }
    });
    view.dispatch(tr);
  }
}

export function computeTextMetrics(text = '') {
  if (!text) {
    return { words: 0, chars: 0, charsNoSpace: 0, lines: 0, readingMinutes: 0 };
  }
  const cjkMatches = text.match(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g);
  const cjkCount = cjkMatches ? cjkMatches.length : 0;
  const nonCjkText = text.replace(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g, ' ');
  const latinMatches = nonCjkText.trim().match(/\S+/g);
  const latinWords = latinMatches ? latinMatches.length : 0;

  const words = cjkCount + latinWords;
  const chars = text.length;
  const charsNoSpace = text.replace(/\s/g, '').length;
  const lines = text.split(/\r?\n/).length;
  const readingMinutes = Math.max(1, Math.ceil(words / 320));

  return { words, chars, charsNoSpace, lines, readingMinutes };
}
