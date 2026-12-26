import { Node, mergeAttributes, InputRule } from '@tiptap/core';
import Blockquote from '@tiptap/extension-blockquote';
import Image from '@tiptap/extension-image';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import { common, createLowlight } from 'lowlight';
import katex from 'katex';
import mermaid from 'mermaid';
import { resolveMarkdownAssetUrl } from '../markdown/parser.js';

export const lowlightInstance = createLowlight(common);

export const CODE_LANGUAGES = [
  { value: '', label: '纯文本 (Plain Text)' },
  { value: 'javascript', label: 'JavaScript' },
  { value: 'typescript', label: 'TypeScript' },
  { value: 'python', label: 'Python' },
  { value: 'java', label: 'Java' },
  { value: 'c', label: 'C' },
  { value: 'cpp', label: 'C++' },
  { value: 'csharp', label: 'C#' },
  { value: 'go', label: 'Go' },
  { value: 'rust', label: 'Rust' },
  { value: 'html', label: 'HTML' },
  { value: 'css', label: 'CSS' },
  { value: 'scss', label: 'SCSS' },
  { value: 'json', label: 'JSON' },
  { value: 'yaml', label: 'YAML' },
  { value: 'markdown', label: 'Markdown' },
  { value: 'bash', label: 'Bash / Shell' },
  { value: 'sql', label: 'SQL' },
  { value: 'php', label: 'PHP' },
  { value: 'ruby', label: 'Ruby' },
  { value: 'swift', label: 'Swift' },
  { value: 'kotlin', label: 'Kotlin' },
  { value: 'lua', label: 'Lua' },
  { value: 'xml', label: 'XML' },
  { value: 'diff', label: 'Diff' },
  { value: 'mermaid', label: 'Mermaid (流程图/时序图)' }
];

let mermaidInitializedTheme = null;
export function initMermaidTheme(isDark = false) {
  const targetTheme = isDark ? 'dark' : 'default';
  if (mermaidInitializedTheme === targetTheme) return;
  mermaidInitializedTheme = targetTheme;
  mermaid.initialize({
    startOnLoad: false,
    theme: targetTheme,
    securityLevel: 'loose',
    fontFamily: '"Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif'
  });
}

// 1. YAML Front Matter 顶部元数据节点
export const FrontMatterNode = Node.create({
  name: 'frontmatter',
  group: 'block',
  atom: true,

  addAttributes() {
    return {
      content: {
        default: 'title: 未命名文档',
        parseHTML: (el) => el.getAttribute('data-content') || '',
        renderHTML: (attrs) => ({ 'data-content': attrs.content })
      }
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="frontmatter"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'frontmatter' })];
  },

  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = document.createElement('div');
      dom.className = 'typora-frontmatter-block';
      dom.contentEditable = 'false';

      const header = document.createElement('div');
      header.className = 'typora-frontmatter-label';
      header.textContent = 'YAML Front Matter (元数据)';

      const textarea = document.createElement('textarea');
      textarea.className = 'typora-frontmatter-input';
      textarea.spellcheck = false;
      textarea.value = node.attrs.content || '';

      const autoResize = () => {
        textarea.style.height = 'auto';
        textarea.style.height = `${Math.max(46, textarea.scrollHeight)}px`;
      };

      textarea.addEventListener('input', () => {
        autoResize();
        if (typeof getPos === 'function' && editor.isEditable) {
          editor.view.dispatch(
            editor.view.state.tr.setNodeMarkup(getPos(), undefined, {
              content: textarea.value
            })
          );
        }
      });

      textarea.addEventListener('keydown', (e) => e.stopPropagation());
      setTimeout(autoResize, 0);

      dom.append(header, textarea);
      return {
        dom,
        update(updatedNode) {
          if (updatedNode.type.name !== 'frontmatter') return false;
          if (document.activeElement !== textarea) {
            textarea.value = updatedNode.attrs.content || '';
            autoResize();
          }
          textarea.readOnly = !editor.isEditable;
          return true;
        },
        ignoreMutation: () => true,
        stopEvent: () => true
      };
    };
  }
});

// 2. [TOC] 动态目录节点
export const TocBlockNode = Node.create({
  name: 'tocBlock',
  group: 'block',
  atom: true,

  parseHTML() {
    return [{ tag: 'div[data-type="toc-block"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'toc-block' })];
  },

  addInputRules() {
    return [
      new InputRule({
        find: /^\[toc\]\s$/i,
        handler: ({ state, range }) => {
          state.tr.replaceWith(range.from, range.to, this.type.create());
        }
      })
    ];
  },

  addNodeView() {
    return ({ editor }) => {
      const dom = document.createElement('div');
      dom.className = 'typora-toc-block';
      dom.contentEditable = 'false';

      const renderToc = () => {
        const headings = [];
        editor.state.doc.descendants((n, pos) => {
          if (n.type.name === 'heading') {
            headings.push({
              level: n.attrs.level,
              text: n.textContent || '（无标题）',
              pos
            });
          }
        });

        dom.innerHTML = '';
        const title = document.createElement('div');
        title.className = 'typora-toc-header';
        title.textContent = '目录';
        dom.appendChild(title);

        if (headings.length === 0) {
          const empty = document.createElement('div');
          empty.className = 'typora-toc-empty';
          empty.textContent = '（文档暂无标题，添加 # 标题后自动生成目录）';
          dom.appendChild(empty);
          return;
        }

        const minLevel = Math.min(...headings.map((h) => h.level));
        const list = document.createElement('ul');
        list.className = 'typora-toc-list';

        for (const h of headings) {
          const li = document.createElement('li');
          li.className = 'typora-toc-item';
          li.style.paddingLeft = `${(h.level - minLevel) * 18}px`;
          const a = document.createElement('a');
          a.textContent = h.text;
          a.href = '#';
          a.addEventListener('click', (e) => {
            e.preventDefault();
            const domNode = editor.view.nodeDOM(h.pos);
            if (domNode && domNode.scrollIntoView) {
              domNode.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
          });
          li.appendChild(a);
          list.appendChild(li);
        }
        dom.appendChild(list);
      };

      setTimeout(renderToc, 20);
      const onUpdate = () => renderToc();
      editor.on('update', onUpdate);

      return {
        dom,
        destroy() {
          editor.off('update', onUpdate);
        },
        ignoreMutation: () => true,
        stopEvent: () => true
      };
    };
  }
});

// 3. 块级数学公式 $$ ... $$（点击展开 LaTeX 源码，失焦收起为精美公式，1:1 还原 Typora 交互）
export const MathBlockNode = Node.create({
  name: 'mathBlock',
  group: 'block',
  atom: true,

  addAttributes() {
    return {
      latex: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-latex') || '',
        renderHTML: (attrs) => ({ 'data-latex': attrs.latex })
      }
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="math-block"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'math-block' })];
  },

  addInputRules() {
    return [
      new InputRule({
        find: /^\$\$\s$/,
        handler: ({ state, range }) => {
          state.tr.replaceWith(range.from, range.to, this.type.create({ latex: '' }));
        }
      })
    ];
  },

  addNodeView() {
    return ({ node, editor, getPos }) => {
      let currentLatex = node.attrs.latex || '';
      let isEditing = !currentLatex.trim();

      const dom = document.createElement('div');
      dom.className = 'typora-math-block';
      dom.contentEditable = 'false';

      const preview = document.createElement('div');
      preview.className = 'typora-math-preview';
      preview.title = '点击编辑 LaTeX 数学公式';

      const editPanel = document.createElement('div');
      editPanel.className = 'typora-math-editor';

      const editHeader = document.createElement('div');
      editHeader.className = 'typora-math-editor-bar';
      editHeader.innerHTML = '<span>$$ 数学公式块 (LaTeX)</span><span class="hint">点击外部或按 Ctrl+Enter 完成</span>';

      const textarea = document.createElement('textarea');
      textarea.className = 'typora-math-textarea';
      textarea.placeholder = '输入 LaTeX 公式，例如：\\int_0^\\infty e^{-x^2} dx = \\frac{\\sqrt{\\pi}}{2}';
      textarea.spellcheck = false;
      textarea.value = currentLatex;

      editPanel.append(editHeader, textarea);
      dom.append(editPanel, preview);

      const renderFormula = () => {
        if (!currentLatex.trim()) {
          preview.innerHTML = '<span class="typora-math-placeholder">点击输入 LaTeX 公式...</span>';
          return;
        }
        try {
          katex.render(currentLatex, preview, {
            displayMode: true,
            throwOnError: false,
            strict: false
          });
        } catch (err) {
          preview.textContent = currentLatex;
        }
      };

      const syncModeUI = () => {
        dom.classList.toggle('is-editing', isEditing);
        editPanel.style.display = isEditing ? 'block' : 'none';
        if (isEditing) {
          textarea.style.height = 'auto';
          textarea.style.height = `${Math.max(64, textarea.scrollHeight)}px`;
        }
      };

      const commitLatex = () => {
        if (typeof getPos === 'function' && editor.isEditable) {
          const pos = getPos();
          if (typeof pos === 'number') {
            editor.view.dispatch(
              editor.view.state.tr.setNodeMarkup(pos, undefined, { latex: currentLatex })
            );
          }
        }
      };

      preview.addEventListener('click', () => {
        if (!editor.isEditable) return;
        isEditing = true;
        syncModeUI();
        setTimeout(() => textarea.focus(), 10);
      });

      textarea.addEventListener('input', () => {
        currentLatex = textarea.value;
        textarea.style.height = 'auto';
        textarea.style.height = `${Math.max(64, textarea.scrollHeight)}px`;
        renderFormula();
        commitLatex();
      });

      textarea.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
          e.preventDefault();
          isEditing = false;
          syncModeUI();
          editor.commands.focus();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          isEditing = false;
          syncModeUI();
          editor.commands.focus();
        }
      });

      textarea.addEventListener('blur', () => {
        if (currentLatex.trim()) {
          isEditing = false;
          syncModeUI();
        }
      });

      renderFormula();
      syncModeUI();

      return {
        dom,
        update(updatedNode) {
          if (updatedNode.type.name !== 'mathBlock') return false;
          if (updatedNode.attrs.latex !== currentLatex && document.activeElement !== textarea) {
            currentLatex = updatedNode.attrs.latex || '';
            textarea.value = currentLatex;
            renderFormula();
          }
          return true;
        },
        ignoreMutation: () => true,
        stopEvent: (event) => isEditing || event.target === textarea
      };
    };
  }
});

// 4. 行内数学公式 $ ... $
export const MathInlineNode = Node.create({
  name: 'mathInline',
  group: 'inline',
  inline: true,
  atom: true,

  addAttributes() {
    return {
      latex: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-latex') || '',
        renderHTML: (attrs) => ({ 'data-latex': attrs.latex })
      }
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-type="math-inline"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { 'data-type': 'math-inline' })];
  },

  addInputRules() {
    return [
      new InputRule({
        find: /\$([^$\s][^$]*?[^$\s]|\S)\$$/,
        handler: ({ state, range, match }) => {
          const latex = match[1];
          state.tr.replaceWith(range.from, range.to, this.type.create({ latex }));
        }
      })
    ];
  },

  addNodeView() {
    return ({ node, editor, getPos }) => {
      let currentLatex = node.attrs.latex || '';
      const dom = document.createElement('span');
      dom.className = 'typora-math-inline';
      dom.contentEditable = 'false';
      dom.title = '点击编辑行内公式';

      const render = () => {
        try {
          katex.render(currentLatex || '\\square', dom, {
            displayMode: false,
            throwOnError: false,
            strict: false
          });
        } catch (_) {
          dom.textContent = `$${currentLatex}$`;
        }
      };

      dom.addEventListener('click', (e) => {
        if (!editor.isEditable) return;
        e.stopPropagation();
        window.dispatchEvent(
          new CustomEvent('typora:edit-inline-math', {
            detail: {
              latex: currentLatex,
              rect: dom.getBoundingClientRect(),
              onSave: (newLatex) => {
                currentLatex = newLatex;
                render();
                if (typeof getPos === 'function') {
                  editor.view.dispatch(
                    editor.view.state.tr.setNodeMarkup(getPos(), undefined, {
                      latex: newLatex
                    })
                  );
                }
              }
            }
          })
        );
      });

      render();
      return {
        dom,
        update(updatedNode) {
          if (updatedNode.type.name !== 'mathInline') return false;
          currentLatex = updatedNode.attrs.latex || '';
          render();
          return true;
        },
        ignoreMutation: () => true
      };
    };
  }
});

// 5. 增强型代码块（右上角语言选择 + 一键复制 + Mermaid 图表实时 SVG 渲染切换）
export const EnhancedCodeBlock = CodeBlockLowlight.extend({
  addNodeView() {
    return ({ node, editor, getPos }) => {
      let currentLang = (node.attrs.language || '').toLowerCase();
      let isEditingMermaid = false;
      let mermaidTimer = null;

      const dom = document.createElement('div');
      dom.className = 'typora-codeblock-wrapper';

      // 顶部悬浮操作栏
      const toolbar = document.createElement('div');
      toolbar.className = 'typora-codeblock-toolbar';
      toolbar.contentEditable = 'false';

      const langSelect = document.createElement('select');
      langSelect.className = 'typora-code-lang-select';
      langSelect.title = '选择代码块语言';
      for (const item of CODE_LANGUAGES) {
        const opt = document.createElement('option');
        opt.value = item.value;
        opt.textContent = item.label;
        langSelect.appendChild(opt);
      }
      // 如果原文件使用了不在预设里的语言名，动态追加选项以保留原语言
      const ensureLangOption = (lang) => {
        if (!lang) {
          langSelect.value = '';
          return;
        }
        const exists = Array.from(langSelect.options).some((o) => o.value === lang);
        if (!exists) {
          const opt = document.createElement('option');
          opt.value = lang;
          opt.textContent = lang;
          langSelect.appendChild(opt);
        }
        langSelect.value = lang;
      };
      ensureLangOption(currentLang);

      const toggleMermaidBtn = document.createElement('button');
      toggleMermaidBtn.type = 'button';
      toggleMermaidBtn.className = 'typora-code-btn mermaid-toggle-btn';
      toggleMermaidBtn.textContent = '编辑源码';

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'typora-code-btn';
      copyBtn.textContent = '复制';

      toolbar.append(langSelect, toggleMermaidBtn, copyBtn);

      // 代码内容容器 (ProseMirror contentDOM)
      const pre = document.createElement('pre');
      const contentDOM = document.createElement('code');
      if (currentLang) contentDOM.className = `language-${currentLang}`;
      pre.appendChild(contentDOM);

      // Mermaid SVG 预览容器
      const mermaidContainer = document.createElement('div');
      mermaidContainer.className = 'typora-mermaid-preview';
      mermaidContainer.contentEditable = 'false';

      dom.append(toolbar, pre, mermaidContainer);

      let lastRenderedMermaidCode = null;
      let lastRenderedTheme = null;

      const renderMermaidDiagram = async (codeText) => {
        const activeTheme = document.documentElement.dataset.theme || 'github';
        const isDark = activeTheme === 'night' || activeTheme === 'onedark';
        initMermaidTheme(isDark);

        const trimmed = (codeText || '').trim();
        if (!trimmed) {
          mermaidContainer.innerHTML =
            '<div class="mermaid-empty">输入 Mermaid 语法以生成图表...</div>';
          return;
        }

        if (trimmed === lastRenderedMermaidCode && activeTheme === lastRenderedTheme) {
          return;
        }
        lastRenderedMermaidCode = trimmed;
        lastRenderedTheme = activeTheme;

        const uid = `mmd-${Math.random().toString(36).slice(2, 10)}`;
        try {
          const { svg } = await mermaid.render(uid, trimmed);
          mermaidContainer.innerHTML = svg;
        } catch (err) {
          document.getElementById(uid)?.remove();
          document.getElementById(`d${uid}`)?.remove();
          mermaidContainer.innerHTML = `<div class="mermaid-error">Mermaid 语法解析提示：${
            err?.message ? String(err.message).split('\n')[0] : '请检查图表语法'
          }</div>`;
        }
      };

      const updateLayout = (codeText) => {
        const isMermaid = currentLang === 'mermaid';
        dom.classList.toggle('is-mermaid', isMermaid);
        toggleMermaidBtn.style.display = isMermaid ? 'inline-flex' : 'none';

        if (isMermaid) {
          mermaidContainer.style.display = 'flex';
          pre.style.display = isEditingMermaid ? 'block' : 'none';
          toggleMermaidBtn.textContent = isEditingMermaid ? '收起源码' : '编辑源码';
          if (mermaidTimer) clearTimeout(mermaidTimer);
          mermaidTimer = setTimeout(() => renderMermaidDiagram(codeText), 120);
        } else {
          mermaidContainer.style.display = 'none';
          pre.style.display = 'block';
        }
      };

      langSelect.addEventListener('change', () => {
        if (!editor.isEditable) {
          ensureLangOption(currentLang);
          return;
        }
        currentLang = langSelect.value;
        if (typeof getPos === 'function') {
          editor.view.dispatch(
            editor.view.state.tr.setNodeMarkup(getPos(), undefined, {
              ...node.attrs,
              language: currentLang
            })
          );
        }
        updateLayout(contentDOM.textContent);
      });

      toggleMermaidBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!editor.isEditable && !isEditingMermaid) return;
        isEditingMermaid = !isEditingMermaid;
        updateLayout(contentDOM.textContent);
      });

      mermaidContainer.addEventListener('dblclick', () => {
        if (!editor.isEditable) return;
        isEditingMermaid = true;
        updateLayout(contentDOM.textContent);
      });

      copyBtn.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        try {
          await navigator.clipboard.writeText(contentDOM.textContent || '');
          copyBtn.textContent = '已复制 ✓';
          setTimeout(() => {
            copyBtn.textContent = '复制';
          }, 1500);
        } catch (_) {}
      });

      // 主题切换时自动重绘 Mermaid
      const onThemeChanged = () => {
        if (currentLang === 'mermaid') {
          lastRenderedTheme = null;
          renderMermaidDiagram(contentDOM.textContent);
        }
      };
      window.addEventListener('typora:theme-changed', onThemeChanged);

      updateLayout(node.textContent);

      return {
        dom,
        contentDOM,
        update(updatedNode) {
          if (updatedNode.type.name !== 'codeBlock') return false;
          const nextLang = (updatedNode.attrs.language || '').toLowerCase();
          if (nextLang !== currentLang) {
            currentLang = nextLang;
            ensureLangOption(currentLang);
          }
          updateLayout(updatedNode.textContent);
          return true;
        },
        ignoreMutation(mutation) {
          if (mutation.type === 'selection') return false;
          return !contentDOM.contains(mutation.target);
        },
        destroy() {
          if (mermaidTimer) clearTimeout(mermaidTimer);
          window.removeEventListener('typora:theme-changed', onThemeChanged);
        }
      };
    };
  }
});

// 6. 增强型图片（保留原始相对路径 data-raw-src + 点击灯箱放大查看）
export function createEnhancedImage(getBaseDir) {
  return Image.extend({
    addAttributes() {
      return {
        ...this.parent?.(),
        rawSrc: {
          default: null,
          parseHTML: (el) => el.getAttribute('data-raw-src') || el.getAttribute('src'),
          renderHTML: (attrs) => (attrs.rawSrc ? { 'data-raw-src': attrs.rawSrc } : {})
        }
      };
    },
    addNodeView() {
      return ({ node }) => {
        const wrapper = document.createElement('span');
        wrapper.className = 'typora-image-figure';
        wrapper.contentEditable = 'false';

        const img = document.createElement('img');
        const updateImg = (n) => {
          const raw = n.attrs.rawSrc || n.attrs.src || '';
          const baseDir = typeof getBaseDir === 'function' ? getBaseDir() : '';
          img.src = resolveMarkdownAssetUrl(raw, baseDir);
          img.alt = n.attrs.alt || '';
          if (n.attrs.title) img.title = n.attrs.title;
        };
        updateImg(node);

        img.addEventListener('dblclick', (e) => {
          e.stopPropagation();
          window.dispatchEvent(
            new CustomEvent('typora:preview-image', {
              detail: { src: img.src, alt: img.alt }
            })
          );
        });

        wrapper.appendChild(img);
        return {
          dom: wrapper,
          update(updatedNode) {
            if (updatedNode.type.name !== 'image') return false;
            updateImg(updatedNode);
            return true;
          }
        };
      };
    }
  });
}

// 7. 支持 GFM 提示框 (> [!NOTE] / [!TIP] / [!IMPORTANT] / [!WARNING] / [!CAUTION]) 的引用块
export const AlertBlockquote = Blockquote.extend({
  addAttributes() {
    return {
      alert: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-alert') || null,
        renderHTML: (attrs) => (attrs.alert ? { 'data-alert': attrs.alert } : {})
      }
    };
  }
});

// 8. 支持左/中/右列对齐属性的表格单元格
export const AlignableTableHeader = TableHeader.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      textAlign: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-align') || el.style.textAlign || null,
        renderHTML: (attrs) =>
          attrs.textAlign
            ? {
                'data-align': attrs.textAlign,
                style: `text-align: ${attrs.textAlign}`
              }
            : {}
      }
    };
  }
});

export const AlignableTableCell = TableCell.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      textAlign: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-align') || el.style.textAlign || null,
        renderHTML: (attrs) =>
          attrs.textAlign
            ? {
                'data-align': attrs.textAlign,
                style: `text-align: ${attrs.textAlign}`
              }
            : {}
      }
    };
  }
});
