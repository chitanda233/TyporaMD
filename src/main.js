import { WysiwygController, computeTextMetrics } from './editor/wysiwyg.js';
import { SourceEditorController } from './editor/sourceEditor.js';
import { initMermaidTheme } from './editor/extensions.js';
import { buildExportHtmlDocument } from './export/exporter.js';
import { buildDocxBuffer } from './export/docxExporter.js';

const api = window.typoraAPI;
const MD_FAMILY_RE = /\.(md|markdown|mdown|mkdn|mkd|mdwn|mdtxt|mdtext|mmd|mdx|rmd|qmd)$/i;
const MD_DROP_RE = /\.(md|markdown|mdown|mkdn|mkd|mdwn|mdtxt|mdtext|mmd|mdx|rmd|qmd|txt)$/i;

const THEMES = [
  { id: 'github', label: 'GitHub（经典清爽技术风）', isDark: false },
  { id: 'newsprint', label: 'Newsprint（报刊衬线护眼风）', isDark: false },
  { id: 'night', label: 'Night（深邃暗黑护眼风）', isDark: true },
  { id: 'pixyll', label: 'Pixyll（优雅宽行距博客风）', isDark: false },
  { id: 'gothic', label: 'Gothic（现代极简几何风）', isDark: false },
  { id: 'onedark', label: 'One Dark（极客高对比暗黑风）', isDark: true }
];

const state = {
  filePath: null,
  fileName: '未命名.md',
  baseDir: '',
  rawMarkdown: '',
  hasUserEdited: false,
  isDirty: false,
  isSourceMode: false,

  folderPath: null,
  folderName: '',
  dirTree: [],
  collapsedDirs: new Set(),

  samplesDir: '',
  activeMenuName: null,
  autoSaveTimer: null,
  outlineTimer: null,

  // 页内查找状态
  findVisible: false,
  replaceVisible: false,
  findCaseSensitive: false,
  findRanges: [],
  findDocMatches: [],
  findActiveIdx: -1,

  // 全局搜索状态
  globalCaseSensitive: false,

  // 偏好配置
  config: {
    theme: 'github',
    sidebarVisible: true,
    sidebarTab: 'outline',
    fileViewMode: 'tree',
    fontSize: 16,
    showLineNumbers: true,
    autoSave: false,
    focusMode: false,
    typewriterMode: false,
    readOnly: false,
    recentFiles: [],
    recentFolders: []
  }
};

let wysiwyg = null;
let sourceEditor = null;

// ==================== DOM 引用 ====================
const $ = (sel) => document.querySelector(sel);

const dom = {
  titleText: $('#doc-title-text'),
  dirtyDot: $('#doc-dirty-dot'),
  readonlyBadge: $('#doc-readonly-badge'),
  menuDropdown: $('#menu-dropdown'),
  contextMenu: $('#context-menu'),
  sidebar: $('#sidebar'),
  sidebarResizer: $('#sidebar-resizer'),
  tabBtnFiles: $('#tab-btn-files'),
  tabBtnOutline: $('#tab-btn-outline'),
  tabBtnSearch: $('#tab-btn-search'),
  panelOutline: $('#panel-outline'),
  panelFiles: $('#panel-files'),
  panelSearch: $('#panel-search'),
  outlineFilterInput: $('#outline-filter-input'),
  outlineTree: $('#outline-tree'),
  filesContainer: $('#files-container'),
  currentFolderLabel: $('#current-folder-label'),
  globalSearchInput: $('#global-search-input'),
  globalSearchCaseBtn: $('#global-search-case-btn'),
  globalSearchSummary: $('#global-search-summary'),
  globalSearchResults: $('#global-search-results'),
  findBar: $('#find-bar'),
  findInput: $('#find-input'),
  findCaseBtn: $('#find-case-btn'),
  findCount: $('#find-count'),
  replaceRow: $('#replace-row'),
  replaceInput: $('#replace-input'),
  findToggleReplace: $('#find-toggle-replace'),
  tableToolbar: $('#table-toolbar'),
  wysiwygScroll: $('#wysiwyg-scroll'),
  wysiwygMount: $('#wysiwyg-mount'),
  sourceMount: $('#source-mount'),
  btnToggleSidebar: $('#btn-toggle-sidebar'),
  btnToggleSource: $('#btn-toggle-source'),
  sourceModeLabel: $('#source-mode-label'),
  badgeFocus: $('#badge-focus-mode'),
  badgeTypewriter: $('#badge-typewriter-mode'),
  btnToggleReadonly: $('#btn-toggle-readonly'),
  readonlyStatusText: $('#readonly-status-text'),
  btnWordCount: $('#btn-word-count'),
  wordCountText: $('#word-count-text'),
  wordStatsPopover: $('#word-stats-popover'),
  inlineMathPopover: $('#inline-math-popover'),
  inlineMathInput: $('#inline-math-input'),
  quickOpenOverlay: $('#quick-open-overlay'),
  quickOpenInput: $('#quick-open-input'),
  quickOpenList: $('#quick-open-list'),
  modalOverlay: $('#modal-overlay'),
  modalCard: $('#modal-card'),
  lightboxOverlay: $('#lightbox-overlay'),
  lightboxImg: $('#lightbox-img'),
  lightboxCaption: $('#lightbox-caption'),
  toastContainer: $('#toast-container')
};

// ==================== 工具通知 ====================
function showToast(msg, duration = 2200) {
  const item = document.createElement('div');
  item.className = 'toast-item';
  item.textContent = msg;
  dom.toastContainer.appendChild(item);
  setTimeout(() => item.remove(), duration);
}

function updateConfig(partial) {
  state.config = { ...state.config, ...partial };
  api.saveConfig(partial);
}

// ==================== 初始化应用 ====================
async function bootstrap() {
  const init = await api.getInitState();
  state.config = { ...state.config, ...(init.config || {}) };
  state.samplesDir = init.samplesDir || '';

  applyTheme(state.config.theme, false);
  applyFontSize(state.config.fontSize, false);

  // 初始化双模编辑器内核
  wysiwyg = new WysiwygController({
    mountEl: dom.wysiwygMount,
    scrollContainerEl: dom.wysiwygScroll,
    getBaseDir: () => state.baseDir,
    onChange: handleWysiwygDocChanged,
    onSelectionUpdate: handleWysiwygSelectionChanged,
    onPasteImage: handlePasteImageFile,
    onOpenLink: handleOpenLink
  });

  sourceEditor = new SourceEditorController({
    mountEl: dom.sourceMount,
    showLineNumbers: state.config.showLineNumbers,
    onChange: handleSourceDocChanged
  });

  // 应用视图配置
  setSidebarVisible(state.config.sidebarVisible, false);
  switchSidebarTab(state.config.sidebarTab || 'outline', false);
  setFocusMode(Boolean(state.config.focusMode), false);
  setTypewriterMode(Boolean(state.config.typewriterMode), false);
  setReadOnlyMode(Boolean(state.config.readOnly), false);

  bindGlobalUIEvents();
  bindKeyboardShortcuts();
  bindIpcListeners();

  // 加载初始文件夹与文档
  if (init.initialFolder) {
    await openFolder(init.initialFolder, false);
  }
  if (init.initialFile) {
    await openFile(init.initialFile, false);
  } else {
    newUntitledDocument();
  }
}

// ==================== 文档生命周期与双模同步 ====================
function getCurrentMarkdownContent() {
  if (state.isSourceMode) {
    return sourceEditor.getValue();
  }
  if (!state.hasUserEdited) {
    return state.rawMarkdown;
  }
  return wysiwyg.getMarkdown();
}

function markDirty(dirty) {
  state.isDirty = dirty;
  dom.dirtyDot.classList.toggle('hidden', !dirty);
  updateTitleBar();

  if (dirty && state.config.autoSave && state.filePath) {
    if (state.autoSaveTimer) clearTimeout(state.autoSaveTimer);
    state.autoSaveTimer = setTimeout(() => {
      saveCurrentFile(true);
    }, 1500);
  }
}

function updateTitleBar() {
  const displayName = state.fileName || '未命名.md';
  dom.titleText.textContent = displayName;
  dom.titleText.title = state.filePath || displayName;
  dom.readonlyBadge.classList.toggle('hidden', !state.config.readOnly);
  api.setWindowTitle(`${state.isDirty ? '● ' : ''}${displayName} - TyporaMD`);
}

async function confirmDiscardIfDirty() {
  if (!state.isDirty) return true;
  const choice = await api.confirmUnsaved(state.fileName);
  if (choice === 0) {
    return await saveCurrentFile();
  }
  if (choice === 1) {
    return true;
  }
  return false;
}

function newUntitledDocument() {
  state.filePath = null;
  state.fileName = '未命名.md';
  state.baseDir = state.folderPath || '';
  state.rawMarkdown = '';
  state.hasUserEdited = false;
  wysiwyg.loadMarkdown('');
  sourceEditor.setValue('');
  markDirty(false);
  refreshOutline();
  refreshWordStats();
  highlightActiveFileInSidebar();
}

async function openFile(filePath, checkUnsaved = true) {
  if (!filePath) return;
  if (checkUnsaved) {
    const ok = await confirmDiscardIfDirty();
    if (!ok) return;
  }

  try {
    const data = await api.readFile(filePath);
    state.filePath = data.path;
    state.fileName = data.name;
    state.baseDir = data.dir;
    state.rawMarkdown = data.content;
    state.hasUserEdited = false;

    // 更新最近记录内存态
    const filtered = (state.config.recentFiles || []).filter(
      (p) => p.toLowerCase() !== data.path.toLowerCase()
    );
    filtered.unshift(data.path);
    state.config.recentFiles = filtered.slice(0, 15);

    // 如果当前未打开文件夹，自动挂载该文件所在目录
    if (!state.folderPath) {
      await openFolder(data.dir, false);
    }

    wysiwyg.loadMarkdown(data.content);
    if (state.isSourceMode) {
      sourceEditor.setValue(data.content);
    }
    dom.wysiwygScroll.scrollTop = 0;

    markDirty(false);
    refreshOutline();
    refreshWordStats();
    highlightActiveFileInSidebar();

    if (state.findVisible) runFindInPage();
  } catch (err) {
    showToast(`打开文件失败：${err.message || err}`);
  }
}

async function saveCurrentFile(silent = false) {
  try {
    const content = getCurrentMarkdownContent();
    const res = await api.writeFile(state.filePath, content);
    if (!res) return false;

    state.filePath = res.path;
    state.fileName = res.name;
    state.baseDir = res.dir;
    state.rawMarkdown = content;
    state.hasUserEdited = false;
    markDirty(false);

    if (state.folderPath) {
      await refreshFolderTree();
    }
    if (!silent) showToast('已保存');
    return true;
  } catch (err) {
    showToast(`保存失败：${err.message || err}`);
    return false;
  }
}

async function saveAsFile() {
  try {
    const content = getCurrentMarkdownContent();
    const res = await api.saveAs(state.fileName, content);
    if (!res) return false;

    state.filePath = res.path;
    state.fileName = res.name;
    state.baseDir = res.dir;
    state.rawMarkdown = content;
    state.hasUserEdited = false;
    markDirty(false);
    showToast(`已另存为 ${res.name}`);
    return true;
  } catch (err) {
    showToast(`另存为失败：${err.message || err}`);
    return false;
  }
}

function handleWysiwygDocChanged() {
  state.hasUserEdited = true;
  markDirty(true);
  scheduleOutlineRefresh();
  refreshWordStats();
  if (state.findVisible) runFindInPage(false);
}

function handleWysiwygSelectionChanged() {
  refreshWordStats();
  const inTable = !state.isSourceMode && !state.config.readOnly && wysiwyg.isInTable();
  dom.tableToolbar.classList.toggle('hidden', !inTable);
}

function handleSourceDocChanged(newVal) {
  state.rawMarkdown = newVal;
  state.hasUserEdited = false;
  markDirty(true);
  refreshWordStats();
}

function toggleSourceMode() {
  state.isSourceMode = !state.isSourceMode;

  if (state.isSourceMode) {
    const md = state.hasUserEdited ? wysiwyg.getMarkdown() : state.rawMarkdown;
    state.rawMarkdown = md;
    state.hasUserEdited = false;
    sourceEditor.setValue(md);

    dom.wysiwygScroll.classList.add('hidden');
    dom.sourceMount.classList.remove('hidden');
    dom.tableToolbar.classList.add('hidden');
    dom.btnToggleSource.classList.add('active-source');
    dom.sourceModeLabel.textContent = '退出源代码模式';
    clearPageHighlights();
    sourceEditor.focus();
  } else {
    const md = sourceEditor.getValue();
    state.rawMarkdown = md;
    state.hasUserEdited = false;
    wysiwyg.loadMarkdown(md);

    dom.sourceMount.classList.add('hidden');
    dom.wysiwygScroll.classList.remove('hidden');
    dom.btnToggleSource.classList.remove('active-source');
    dom.sourceModeLabel.textContent = '';
    refreshOutline();
    refreshWordStats();
    if (state.findVisible) runFindInPage(false);
  }
}

// ==================== 文件夹树、文件列表与全局搜索 ====================
async function openFolder(folderPath, switchTab = true) {
  if (!folderPath) return;
  try {
    const res = await api.readDirTree(folderPath);
    state.folderPath = res.rootPath;
    state.folderName = res.rootName;
    state.dirTree = res.tree || [];
    dom.currentFolderLabel.textContent = res.rootName || '文件夹';
    dom.currentFolderLabel.title = res.rootPath;

    const filtered = (state.config.recentFolders || []).filter(
      (p) => p.toLowerCase() !== res.rootPath.toLowerCase()
    );
    filtered.unshift(res.rootPath);
    state.config.recentFolders = filtered.slice(0, 10);

    renderFilesPanel();
    if (switchTab) {
      setSidebarVisible(true);
      switchSidebarTab('files');
    }
  } catch (err) {
    showToast(`读取文件夹失败：${err.message || err}`);
  }
}

async function refreshFolderTree() {
  if (!state.folderPath) return;
  const res = await api.readDirTree(state.folderPath);
  state.dirTree = res.tree || [];
  renderFilesPanel();
}

function flattenFiles(nodes, list = []) {
  for (const n of nodes) {
    if (n.type === 'file') list.push(n);
    else if (n.children) flattenFiles(n.children, list);
  }
  return list;
}

function formatShortDate(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  const now = new Date();
  const isToday =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (isToday) {
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

function renderFilesPanel() {
  dom.filesContainer.innerHTML = '';

  if (!state.folderPath) {
    const empty = document.createElement('div');
    empty.className = 'files-empty';
    empty.innerHTML = '尚未打开本地文件夹<br/><br/><button class="btn-secondary" id="empty-open-folder-btn">打开文件夹...</button>';
    dom.filesContainer.appendChild(empty);
    empty.querySelector('#empty-open-folder-btn')?.addEventListener('click', async () => {
      const folder = await api.openFolderDialog();
      if (folder) openFolder(folder, true);
    });
    return;
  }

  if (state.dirTree.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'files-empty';
    empty.textContent = '当前文件夹下暂无 Markdown 文档';
    dom.filesContainer.appendChild(empty);
    return;
  }

  if (state.config.fileViewMode === 'list') {
    const allFiles = flattenFiles(state.dirTree).sort((a, b) => (b.mtimeMs || 0) - (a.mtimeMs || 0));
    for (const file of allFiles) {
      const card = document.createElement('div');
      const isActive =
        state.filePath && state.filePath.toLowerCase() === file.path.toLowerCase();
      card.className = `file-list-card${isActive ? ' active' : ''}`;
      card.dataset.filePath = file.path;

      const header = document.createElement('div');
      header.className = 'file-card-header';
      const title = document.createElement('div');
      title.className = 'file-card-title';
      title.textContent = file.name.replace(MD_FAMILY_RE, '');
      const date = document.createElement('div');
      date.className = 'file-card-date';
      date.textContent = formatShortDate(file.mtimeMs);
      header.append(title, date);

      const snippet = document.createElement('div');
      snippet.className = 'file-card-snippet';
      snippet.textContent = file.snippet || '（空白文档）';

      card.append(header, snippet);
      card.addEventListener('click', () => openFile(file.path));
      card.addEventListener('contextmenu', (e) => showFileContextMenu(e, file));
      dom.filesContainer.appendChild(card);
    }
    return;
  }

  // 文件树视图
  const renderTreeNodes = (nodes, container, depth = 0) => {
    for (const node of nodes) {
      if (node.type === 'directory') {
        const isCollapsed = state.collapsedDirs.has(node.path);
        const row = document.createElement('div');
        row.className = 'tree-node-row';
        row.style.paddingLeft = `${8 + depth * 14}px`;
        row.innerHTML = `
          <span class="tree-arrow">${isCollapsed ? '▸' : '▾'}</span>
          <span class="tree-icon">📁</span>
          <span class="tree-label">${escapeHtmlText(node.name)}</span>
        `;
        const childWrap = document.createElement('div');
        childWrap.style.display = isCollapsed ? 'none' : 'block';

        row.addEventListener('click', () => {
          if (state.collapsedDirs.has(node.path)) {
            state.collapsedDirs.delete(node.path);
          } else {
            state.collapsedDirs.add(node.path);
          }
          renderFilesPanel();
        });
        row.addEventListener('contextmenu', (e) => showFileContextMenu(e, node));

        container.append(row, childWrap);
        if (!isCollapsed && node.children?.length) {
          renderTreeNodes(node.children, childWrap, depth + 1);
        }
      } else {
        const isActive =
          state.filePath && state.filePath.toLowerCase() === node.path.toLowerCase();
        const row = document.createElement('div');
        row.className = `tree-node-row${isActive ? ' active' : ''}`;
        row.dataset.filePath = node.path;
        row.style.paddingLeft = `${20 + depth * 14}px`;
        row.title = node.path;
        row.innerHTML = `
          <span class="tree-icon">📄</span>
          <span class="tree-label">${escapeHtmlText(node.name)}</span>
        `;
        row.addEventListener('click', () => openFile(node.path));
        row.addEventListener('contextmenu', (e) => showFileContextMenu(e, node));
        container.appendChild(row);
      }
    }
  };

  renderTreeNodes(state.dirTree, dom.filesContainer, 0);
}

function highlightActiveFileInSidebar() {
  const activeLower = (state.filePath || '').toLowerCase();
  dom.filesContainer.querySelectorAll('[data-file-path]').forEach((el) => {
    const match = el.dataset.filePath.toLowerCase() === activeLower;
    el.classList.toggle('active', match);
  });
}

// ==================== 大纲目录与滚动联动 ====================
function scheduleOutlineRefresh() {
  if (state.outlineTimer) clearTimeout(state.outlineTimer);
  state.outlineTimer = setTimeout(refreshOutline, 180);
}

let cachedHeadings = [];

function refreshOutline() {
  if (!wysiwyg) return;
  cachedHeadings = wysiwyg.extractHeadings();
  const filter = (dom.outlineFilterInput.value || '').trim().toLowerCase();

  dom.outlineTree.innerHTML = '';
  const list = filter
    ? cachedHeadings.filter((h) => h.text.toLowerCase().includes(filter))
    : cachedHeadings;

  if (list.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'outline-empty';
    empty.textContent = filter ? '无匹配标题' : '文档暂无标题大纲';
    dom.outlineTree.appendChild(empty);
    return;
  }

  const minLevel = Math.min(...list.map((h) => h.level));
  list.forEach((h, index) => {
    const item = document.createElement('div');
    item.className = `outline-item outline-level-${h.level}`;
    item.style.paddingLeft = `${10 + (h.level - minLevel) * 14}px`;
    item.dataset.pos = String(h.pos);
    item.dataset.idx = String(index);
    item.textContent = h.text;
    item.title = h.text;
    item.addEventListener('click', () => {
      if (state.isSourceMode) {
        toggleSourceMode();
      }
      wysiwyg.scrollToPos(h.pos);
      dom.outlineTree.querySelectorAll('.outline-item').forEach((el) => el.classList.remove('active'));
      item.classList.add('active');
    });
    dom.outlineTree.appendChild(item);
  });

  syncOutlineScrollSpy();
}

function syncOutlineScrollSpy() {
  if (state.isSourceMode || cachedHeadings.length === 0) return;
  const scrollRect = dom.wysiwygScroll.getBoundingClientRect();
  let activePos = cachedHeadings[0].pos;

  for (const h of cachedHeadings) {
    try {
      const nodeDom = wysiwyg.editor.view.nodeDOM(h.pos);
      if (nodeDom && nodeDom.getBoundingClientRect) {
        const rect = nodeDom.getBoundingClientRect();
        if (rect.top <= scrollRect.top + 96) {
          activePos = h.pos;
        } else {
          break;
        }
      }
    } catch (_) {}
  }

  dom.outlineTree.querySelectorAll('.outline-item').forEach((el) => {
    el.classList.toggle('active', Number(el.dataset.pos) === activePos);
  });
}

// ==================== 字数与阅读时间统计 ====================
function refreshWordStats() {
  let stats;
  if (state.isSourceMode && sourceEditor) {
    stats = { full: computeTextMetrics(sourceEditor.getValue()), selected: null };
  } else if (wysiwyg) {
    stats = wysiwyg.getWordStats();
  } else {
    return;
  }

  const { full, selected } = stats;
  if (selected && selected.words > 0) {
    dom.wordCountText.textContent = `已选 ${selected.words.toLocaleString()} / ${full.words.toLocaleString()} 词`;
  } else {
    dom.wordCountText.textContent = `${full.words.toLocaleString()} 词`;
  }

  $('#stat-minutes').textContent = `约 ${full.readingMinutes} 分钟`;
  $('#stat-words').textContent = full.words.toLocaleString();
  $('#stat-chars').textContent = full.chars.toLocaleString();
  $('#stat-chars-nospace').textContent = full.charsNoSpace.toLocaleString();
  $('#stat-lines').textContent = full.lines.toLocaleString();
}

// ==================== 主题、模式与视图切换 ====================
function applyTheme(themeId, persist = true) {
  const found = THEMES.find((t) => t.id === themeId) || THEMES[0];
  document.documentElement.dataset.theme = found.id;
  initMermaidTheme(found.isDark);
  window.dispatchEvent(new CustomEvent('typora:theme-changed', { detail: found }));
  if (persist) updateConfig({ theme: found.id });
}

function applyFontSize(px, persist = true) {
  const clamped = Math.min(Math.max(12, Number(px) || 16), 28);
  document.documentElement.style.setProperty('--editor-font-size', `${clamped}px`);
  if (persist) updateConfig({ fontSize: clamped });
}

function setSidebarVisible(visible, persist = true) {
  dom.sidebar.classList.toggle('collapsed', !visible);
  dom.btnToggleSidebar.classList.toggle('active', visible);
  if (persist) updateConfig({ sidebarVisible: visible });
}

function switchSidebarTab(tabName, persist = true) {
  dom.tabBtnFiles.classList.toggle('active', tabName === 'files');
  dom.tabBtnOutline.classList.toggle('active', tabName === 'outline');
  dom.tabBtnSearch.classList.toggle('active', tabName === 'search');

  dom.panelFiles.classList.toggle('active', tabName === 'files');
  dom.panelOutline.classList.toggle('active', tabName === 'outline');
  dom.panelSearch.classList.toggle('active', tabName === 'search');

  if (tabName === 'search') {
    setTimeout(() => dom.globalSearchInput.focus(), 20);
  }
  if (persist) updateConfig({ sidebarTab: tabName });
}

function setFocusMode(enabled, persist = true) {
  wysiwyg?.setFocusMode(enabled);
  dom.badgeFocus.classList.toggle('hidden', !enabled);
  if (persist) updateConfig({ focusMode: enabled });
}

function setTypewriterMode(enabled, persist = true) {
  wysiwyg?.setTypewriterMode(enabled);
  dom.badgeTypewriter.classList.toggle('hidden', !enabled);
  if (persist) updateConfig({ typewriterMode: enabled });
}

function setReadOnlyMode(readOnly, persist = true) {
  state.config.readOnly = readOnly;
  wysiwyg?.setEditable(!readOnly);
  sourceEditor?.setEditable(!readOnly);
  dom.readonlyStatusText.textContent = readOnly ? '🔒 只读阅读' : '✏️ 编辑模式';
  if (readOnly) dom.tableToolbar.classList.add('hidden');
  updateTitleBar();
  if (persist) updateConfig({ readOnly });
}

// ==================== 页内查找与替换 (CSS Custom Highlight API) ====================
function clearPageHighlights() {
  if (window.CSS && CSS.highlights) {
    CSS.highlights.delete('typora-find');
    CSS.highlights.delete('typora-find-active');
  }
  state.findRanges = [];
  state.findDocMatches = [];
  state.findActiveIdx = -1;
}

function openFindBar(withReplace = false) {
  state.findVisible = true;
  state.replaceVisible = withReplace;
  dom.findBar.classList.remove('hidden');
  dom.replaceRow.classList.toggle('hidden', !withReplace);
  dom.findToggleReplace.textContent = withReplace ? '▾' : '▸';
  dom.findInput.focus();
  dom.findInput.select();
  runFindInPage(true);
}

function closeFindBar() {
  state.findVisible = false;
  dom.findBar.classList.add('hidden');
  clearPageHighlights();
}

function runFindInPage(scrollToFirst = true) {
  clearPageHighlights();
  const query = dom.findInput.value;
  if (!query) {
    dom.findCount.textContent = '0 / 0';
    return;
  }

  const caseSensitive = state.findCaseSensitive;
  const needle = caseSensitive ? query : query.toLowerCase();

  if (state.isSourceMode) {
    const text = sourceEditor.getValue();
    const hay = caseSensitive ? text : text.toLowerCase();
    let idx = 0;
    while ((idx = hay.indexOf(needle, idx)) !== -1) {
      state.findDocMatches.push({ from: idx, to: idx + query.length });
      idx += query.length;
    }
    const total = state.findDocMatches.length;
    state.findActiveIdx = total > 0 ? 0 : -1;
    dom.findCount.textContent = `${total > 0 ? 1 : 0} / ${total}`;
    if (total > 0 && scrollToFirst) focusSourceMatch(0);
    return;
  }

  // WYSIWYG 模式：收集 DOM Range 高亮与 ProseMirror 位置对
  const proseEl = dom.wysiwygMount.querySelector('.typora-wysiwyg-prosemirror');
  if (!proseEl) return;

  const walker = document.createTreeWalker(proseEl, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (
        node.parentElement?.closest(
          '.typora-codeblock-toolbar, .typora-math-editor, .typora-toc-block'
        )
      ) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    }
  });

  let textNode;
  while ((textNode = walker.nextNode())) {
    const raw = textNode.nodeValue || '';
    const hay = caseSensitive ? raw : raw.toLowerCase();
    let start = 0;
    while ((start = hay.indexOf(needle, start)) !== -1) {
      const range = new Range();
      range.setStart(textNode, start);
      range.setEnd(textNode, start + query.length);
      state.findRanges.push(range);
      start += query.length;
    }
  }

  // 收集 ProseMirror 文档坐标用于精准替换
  wysiwyg.editor.state.doc.descendants((node, pos) => {
    if (node.isText && node.text) {
      const hay = caseSensitive ? node.text : node.text.toLowerCase();
      let idx = 0;
      while ((idx = hay.indexOf(needle, idx)) !== -1) {
        state.findDocMatches.push({ from: pos + idx, to: pos + idx + query.length });
        idx += query.length;
      }
    }
  });

  const total = state.findRanges.length;
  if (total > 0) {
    state.findActiveIdx = 0;
    if (window.CSS && CSS.highlights) {
      CSS.highlights.set('typora-find', new Highlight(...state.findRanges));
    }
    updateActiveFindHighlight(scrollToFirst);
  } else {
    dom.findCount.textContent = '0 / 0';
  }
}

function updateActiveFindHighlight(scroll = true) {
  const total = state.isSourceMode ? state.findDocMatches.length : state.findRanges.length;
  if (total === 0 || state.findActiveIdx < 0) {
    dom.findCount.textContent = '0 / 0';
    return;
  }
  dom.findCount.textContent = `${state.findActiveIdx + 1} / ${total}`;

  if (state.isSourceMode) {
    if (scroll) focusSourceMatch(state.findActiveIdx);
    return;
  }

  const activeRange = state.findRanges[state.findActiveIdx];
  if (activeRange && window.CSS && CSS.highlights) {
    CSS.highlights.set('typora-find-active', new Highlight(activeRange));
  }
  if (scroll && activeRange) {
    const el = activeRange.startContainer.parentElement;
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

function focusSourceMatch(index) {
  const m = state.findDocMatches[index];
  if (!m) return;
  sourceEditor.view.dispatch({
    selection: { anchor: m.from, head: m.to },
    scrollIntoView: true
  });
}

function stepFindMatch(delta) {
  const total = state.isSourceMode ? state.findDocMatches.length : state.findRanges.length;
  if (total === 0) return;
  state.findActiveIdx = (state.findActiveIdx + delta + total) % total;
  updateActiveFindHighlight(true);
}

function replaceCurrentMatch() {
  if (state.config.readOnly) {
    showToast('当前处于只读阅读模式，请先解锁编辑');
    return;
  }
  const replacement = dom.replaceInput.value || '';
  if (state.findDocMatches.length === 0) return;
  const idx = Math.max(0, Math.min(state.findActiveIdx, state.findDocMatches.length - 1));
  const target = state.findDocMatches[idx];

  if (state.isSourceMode) {
    sourceEditor.view.dispatch({
      changes: { from: target.from, to: target.to, insert: replacement }
    });
  } else {
    const tr = wysiwyg.editor.state.tr.insertText(replacement, target.from, target.to);
    wysiwyg.editor.view.dispatch(tr);
  }
  runFindInPage(true);
}

function replaceAllMatches() {
  if (state.config.readOnly) {
    showToast('当前处于只读阅读模式，请先解锁编辑');
    return;
  }
  const replacement = dom.replaceInput.value || '';
  const count = state.findDocMatches.length;
  if (count === 0) return;

  if (state.isSourceMode) {
    const changes = state.findDocMatches.map((m) => ({
      from: m.from,
      to: m.to,
      insert: replacement
    }));
    sourceEditor.view.dispatch({ changes });
  } else {
    let tr = wysiwyg.editor.state.tr;
    for (let i = state.findDocMatches.length - 1; i >= 0; i--) {
      const m = state.findDocMatches[i];
      tr = tr.insertText(replacement, m.from, m.to);
    }
    wysiwyg.editor.view.dispatch(tr);
  }
  runFindInPage(false);
  showToast(`已替换 ${count} 处匹配项`);
}

// ==================== 剪贴板图片保存与链接跳转 ====================
async function handlePasteImageFile(file) {
  try {
    const reader = new FileReader();
    const base64 = await new Promise((resolve, reject) => {
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    const ext = (file.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
    const saved = await api.savePastedImage(state.filePath, base64, ext);
    const resolvedSrc = await api.resolveAssetUrl(saved.relativePath, state.baseDir);
    wysiwyg.editor
      .chain()
      .focus()
      .setImage({
        src: resolvedSrc,
        rawSrc: saved.relativePath,
        alt: file.name || 'image'
      })
      .run();
    showToast(`图片已保存至 ${saved.relativePath}`);
  } catch (err) {
    showToast(`粘贴图片失败：${err.message || err}`);
  }
}

async function handleOpenLink(href) {
  if (/^https?:\/\//i.test(href)) {
    api.openExternal(href);
  } else if (MD_FAMILY_RE.test(href) && state.baseDir) {
    const sep = state.baseDir.includes('\\') ? '\\' : '/';
    const target = `${state.baseDir}${sep}${href.replace(/^\.[\\/]/, '')}`;
    openFile(target);
  }
}

// ==================== 七大顶部菜单定义与渲染 ====================
function getMenuDefinitions() {
  const ed = wysiwyg?.editor;
  const ro = state.config.readOnly;

  const recentFileItems =
    (state.config.recentFiles || []).length > 0
      ? [
          { group: '最近打开的文件' },
          ...state.config.recentFiles.slice(0, 8).map((fp) => ({
            label: fp.split(/[\\/]/).pop(),
            shortcut: fp.length > 34 ? '...' + fp.slice(-31) : fp,
            action: () => openFile(fp)
          })),
          {
            label: '清除最近文件记录',
            action: () => {
              state.config.recentFiles = [];
              state.config.recentFolders = [];
              api.clearRecent();
              showToast('已清除历史记录');
            }
          }
        ]
      : [];

  return {
    file: [
      { label: '新建', shortcut: 'Ctrl+N', action: async () => { if (await confirmDiscardIfDirty()) newUntitledDocument(); } },
      { label: '打开...', shortcut: 'Ctrl+O', action: async () => { const f = await api.openFileDialog(); if (f) openFile(f); } },
      { label: '打开文件夹...', action: async () => { const d = await api.openFolderDialog(); if (d) openFolder(d, true); } },
      { label: '快速打开...', shortcut: 'Ctrl+P', action: () => openQuickOpenModal() },
      { sep: true },
      { label: '保存', shortcut: 'Ctrl+S', action: () => saveCurrentFile() },
      { label: '另存为...', shortcut: 'Ctrl+Shift+S', action: () => saveAsFile() },
      {
        label: '在资源管理器中显示',
        disabled: !state.filePath && !state.folderPath,
        action: () => api.showInFolder(state.filePath || state.folderPath)
      },
      { sep: true },
      { group: '导出文档' },
      { label: '导出为 PDF...', action: () => handleExport('pdf') },
      { label: '导出为 Word (.docx)...', shortcut: 'Ctrl+Alt+W', action: () => handleExport('docx') },
      { label: '导出为 HTML (带主题样式)...', action: () => handleExport('html-styled') },
      { label: '导出为 HTML (纯净无样式)...', action: () => handleExport('html-plain') },
      ...(recentFileItems.length ? [{ sep: true }, ...recentFileItems] : []),
      { sep: true },
      { label: '偏好设置...', shortcut: 'Ctrl+,', action: () => openPreferencesModal() },
      { label: '关闭窗口', shortcut: 'Alt+F4', action: () => requestCloseWindow() }
    ],

    edit: [
      { label: '撤销', shortcut: 'Ctrl+Z', disabled: ro, action: () => (state.isSourceMode ? sourceEditor.view.focus() : ed.chain().focus().undo().run()) },
      { label: '重做', shortcut: 'Ctrl+Y', disabled: ro, action: () => (state.isSourceMode ? sourceEditor.view.focus() : ed.chain().focus().redo().run()) },
      { sep: true },
      { label: '复制为 Markdown', action: () => copyAsMarkdown() },
      { label: '复制为 HTML 代码', action: () => copyAsHtml() },
      { sep: true },
      { label: '查找...', shortcut: 'Ctrl+F', action: () => openFindBar(false) },
      { label: '查找与替换...', shortcut: 'Ctrl+H', action: () => openFindBar(true) },
      { label: '在文件夹中全文搜索...', shortcut: 'Ctrl+Shift+F', action: () => { setSidebarVisible(true); switchSidebarTab('search'); } }
    ],

    paragraph: [
      ...[1, 2, 3, 4, 5, 6].map((lvl) => ({
        label: `${['一', '二', '三', '四', '五', '六'][lvl - 1]}级标题`,
        shortcut: `Ctrl+${lvl}`,
        checked: !state.isSourceMode && ed?.isActive('heading', { level: lvl }),
        disabled: ro || state.isSourceMode,
        action: () => ed.chain().focus().toggleHeading({ level: lvl }).run()
      })),
      {
        label: '普通段落',
        shortcut: 'Ctrl+0',
        checked: !state.isSourceMode && ed?.isActive('paragraph'),
        disabled: ro || state.isSourceMode,
        action: () => ed.chain().focus().setParagraph().run()
      },
      { sep: true },
      { label: '插入表格...', shortcut: 'Ctrl+T', disabled: ro || state.isSourceMode, action: () => openInsertTableModal() },
      { label: '代码块', shortcut: 'Ctrl+Shift+K', disabled: ro || state.isSourceMode, action: () => ed.chain().focus().toggleCodeBlock().run() },
      { label: 'Mermaid 流程图块', disabled: ro || state.isSourceMode, action: () => insertMermaidTemplate() },
      { label: '数学公式块 ($$)', shortcut: 'Ctrl+Shift+M', disabled: ro || state.isSourceMode, action: () => insertMathBlock() },
      { sep: true },
      { label: '引用块', shortcut: 'Ctrl+Shift+Q', disabled: ro || state.isSourceMode, action: () => ed.chain().focus().toggleBlockquote().run() },
      { label: '提示框 [!TIP]', disabled: ro || state.isSourceMode, action: () => insertAlertBlock('tip') },
      { label: '说明框 [!NOTE]', disabled: ro || state.isSourceMode, action: () => insertAlertBlock('note') },
      { label: '注意框 [!WARNING]', disabled: ro || state.isSourceMode, action: () => insertAlertBlock('warning') },
      { sep: true },
      { label: '无序列表', shortcut: 'Ctrl+Shift+]', disabled: ro || state.isSourceMode, action: () => ed.chain().focus().toggleBulletList().run() },
      { label: '有序列表', shortcut: 'Ctrl+Shift+[', disabled: ro || state.isSourceMode, action: () => ed.chain().focus().toggleOrderedList().run() },
      { label: '任务列表', shortcut: 'Ctrl+Shift+X', disabled: ro || state.isSourceMode, action: () => ed.chain().focus().toggleTaskList().run() },
      { sep: true },
      { label: '内容目录 [TOC]', disabled: ro || state.isSourceMode, action: () => ed.chain().focus().insertContent({ type: 'tocBlock' }).run() },
      { label: '水平分割线', disabled: ro || state.isSourceMode, action: () => ed.chain().focus().setHorizontalRule().run() }
    ],

    format: [
      { label: '加粗', shortcut: 'Ctrl+B', checked: !state.isSourceMode && ed?.isActive('bold'), disabled: ro || state.isSourceMode, action: () => ed.chain().focus().toggleBold().run() },
      { label: '斜体', shortcut: 'Ctrl+I', checked: !state.isSourceMode && ed?.isActive('italic'), disabled: ro || state.isSourceMode, action: () => ed.chain().focus().toggleItalic().run() },
      { label: '下划线', shortcut: 'Ctrl+U', checked: !state.isSourceMode && ed?.isActive('underline'), disabled: ro || state.isSourceMode, action: () => ed.chain().focus().toggleUnderline().run() },
      { label: '删除线', shortcut: 'Alt+Shift+5', checked: !state.isSourceMode && ed?.isActive('strike'), disabled: ro || state.isSourceMode, action: () => ed.chain().focus().toggleStrike().run() },
      { label: '高亮标记 (==)', shortcut: 'Ctrl+Shift+H', checked: !state.isSourceMode && ed?.isActive('highlight'), disabled: ro || state.isSourceMode, action: () => ed.chain().focus().toggleHighlight().run() },
      { label: '行内代码', shortcut: 'Ctrl+Shift+`', checked: !state.isSourceMode && ed?.isActive('code'), disabled: ro || state.isSourceMode, action: () => ed.chain().focus().toggleCode().run() },
      { label: '上标', checked: !state.isSourceMode && ed?.isActive('superscript'), disabled: ro || state.isSourceMode, action: () => ed.chain().focus().toggleSuperscript().run() },
      { label: '下标', checked: !state.isSourceMode && ed?.isActive('subscript'), disabled: ro || state.isSourceMode, action: () => ed.chain().focus().toggleSubscript().run() },
      { sep: true },
      { label: '插入超链接...', shortcut: 'Ctrl+K', disabled: ro || state.isSourceMode, action: () => openInsertLinkModal() },
      { label: '插入行内公式 ($)', disabled: ro || state.isSourceMode, action: () => openInsertInlineMathModal() },
      { label: '插入图片...', shortcut: 'Ctrl+Shift+I', disabled: ro || state.isSourceMode, action: () => openInsertImageModal() },
      { sep: true },
      { label: '清除文本样式', shortcut: 'Ctrl+\\', disabled: ro || state.isSourceMode, action: () => ed.chain().focus().unsetAllMarks().run() }
    ],

    view: [
      { label: '显示 / 隐藏侧边栏', shortcut: 'Ctrl+Shift+L', checked: state.config.sidebarVisible, action: () => setSidebarVisible(!state.config.sidebarVisible) },
      { label: '大纲视图', shortcut: 'Ctrl+Shift+1', checked: state.config.sidebarVisible && state.config.sidebarTab === 'outline', action: () => { setSidebarVisible(true); switchSidebarTab('outline'); } },
      { label: '文档列表视图', shortcut: 'Ctrl+Shift+2', checked: state.config.sidebarVisible && state.config.sidebarTab === 'files', action: () => { setSidebarVisible(true); switchSidebarTab('files'); } },
      {
        label: '切换文件树 / 卡片摘要列表',
        action: () => {
          const next = state.config.fileViewMode === 'tree' ? 'list' : 'tree';
          updateConfig({ fileViewMode: next });
          renderFilesPanel();
          setSidebarVisible(true);
          switchSidebarTab('files');
        }
      },
      { sep: true },
      { label: '源代码模式', shortcut: 'Ctrl+/', checked: state.isSourceMode, action: () => toggleSourceMode() },
      { label: '只读阅读锁定（防误改）', shortcut: 'Ctrl+Shift+R', checked: state.config.readOnly, action: () => setReadOnlyMode(!state.config.readOnly) },
      { sep: true },
      { label: '专注模式', shortcut: 'F8', checked: state.config.focusMode, action: () => setFocusMode(!state.config.focusMode) },
      { label: '打字机模式', shortcut: 'F9', checked: state.config.typewriterMode, action: () => setTypewriterMode(!state.config.typewriterMode) },
      { sep: true },
      { label: '放大正文字号', shortcut: 'Ctrl+=', action: () => applyFontSize(state.config.fontSize + 1) },
      { label: '缩小正文字号', shortcut: 'Ctrl+-', action: () => applyFontSize(state.config.fontSize - 1) },
      { label: '重置默认字号 (16px)', action: () => applyFontSize(16) },
      { sep: true },
      { label: '全屏阅读模式', shortcut: 'F11', action: () => api.toggleFullscreen() }
    ],

    themes: THEMES.map((t) => ({
      label: t.label,
      checked: state.config.theme === t.id,
      action: () => applyTheme(t.id)
    })),

    help: [
      {
        label: '打开全景排版与示例文档集',
        action: () => {
          if (state.samplesDir) openFolder(state.samplesDir, true);
        }
      },
      { label: '快捷键速查表', action: () => openShortcutsModal() },
      { label: '管理默认文件关联 (Windows 设置)...', action: () => api.openDefaultAppsSettings() },
      { sep: true },
      { label: '关于 TyporaMD', action: () => openAboutModal() }
    ]
  };
}

function renderDropdownItems(container, items, onClose) {
  container.innerHTML = '';
  for (const item of items) {
    if (item.sep) {
      const sep = document.createElement('div');
      sep.className = 'menu-sep';
      container.appendChild(sep);
      continue;
    }
    if (item.group) {
      const grp = document.createElement('div');
      grp.className = 'menu-group-header';
      grp.textContent = item.group;
      container.appendChild(grp);
      continue;
    }
    const btn = document.createElement('button');
    btn.className = 'menu-item';
    btn.disabled = Boolean(item.disabled);
    btn.innerHTML = `
      <span class="menu-check">${item.checked ? '✓' : ''}</span>
      <span class="menu-label">${escapeHtmlText(item.label)}</span>
      <span class="menu-shortcut">${escapeHtmlText(item.shortcut || '')}</span>
    `;
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      onClose();
      if (item.action) item.action();
    });
    container.appendChild(btn);
  }
}

function openTopMenu(menuName, triggerEl) {
  const defs = getMenuDefinitions();
  const items = defs[menuName];
  if (!items) return;

  state.activeMenuName = menuName;
  document.querySelectorAll('.menu-trigger').forEach((b) => {
    b.classList.toggle('active', b.dataset.menu === menuName);
  });

  renderDropdownItems(dom.menuDropdown, items, closeAllMenus);
  const rect = triggerEl.getBoundingClientRect();
  dom.menuDropdown.style.left = `${rect.left}px`;
  dom.menuDropdown.style.top = `${rect.bottom + 2}px`;
  dom.menuDropdown.classList.remove('hidden');
}

function closeAllMenus() {
  state.activeMenuName = null;
  dom.menuDropdown.classList.add('hidden');
  dom.contextMenu.classList.add('hidden');
  document.querySelectorAll('.menu-trigger').forEach((b) => b.classList.remove('active'));
}

function showContextMenuAt(x, y, items) {
  closeAllMenus();
  renderDropdownItems(dom.contextMenu, items, closeAllMenus);
  dom.contextMenu.classList.remove('hidden');

  const rect = dom.contextMenu.getBoundingClientRect();
  const clampedX = Math.min(x, window.innerWidth - rect.width - 8);
  const clampedY = Math.min(y, window.innerHeight - rect.height - 8);
  dom.contextMenu.style.left = `${Math.max(6, clampedX)}px`;
  dom.contextMenu.style.top = `${Math.max(6, clampedY)}px`;
}

function showFileContextMenu(event, node) {
  event.preventDefault();
  event.stopPropagation();
  const parentDir =
    node.type === 'directory'
      ? node.path
      : node.path.replace(/[\\/][^\\/]+$/, '');

  showContextMenuAt(event.clientX, event.clientY, [
    ...(node.type === 'file'
      ? [{ label: '打开文档', action: () => openFile(node.path) }, { sep: true }]
      : []),
    { label: '在此新建 Markdown 文件...', action: () => openCreateItemModal(parentDir, false) },
    { label: '在此新建子文件夹...', action: () => openCreateItemModal(parentDir, true) },
    { sep: true },
    { label: '重命名...', action: () => openRenameModal(node) },
    {
      label: '复制完整路径',
      action: () => {
        navigator.clipboard.writeText(node.path);
        showToast('已复制路径');
      }
    },
    { label: '在资源管理器中显示', action: () => api.showInFolder(node.path) },
    { sep: true },
    { label: '移入回收站', action: () => handleTrashNode(node) }
  ]);
}

// ==================== 段落插入与导出辅助动作 ====================
function insertMathBlock() {
  wysiwyg.editor.chain().focus().insertContent({ type: 'mathBlock', attrs: { latex: '' } }).run();
}

function insertMermaidTemplate() {
  wysiwyg.editor
    .chain()
    .focus()
    .insertContent({
      type: 'codeBlock',
      attrs: { language: 'mermaid' },
      content: [
        {
          type: 'text',
          text: 'flowchart LR\n    A["开始"] --> B{"判断条件"}\n    B -->|"是"| C["执行动作"]\n    B -->|"否"| D["结束"]'
        }
      ]
    })
    .run();
}

function insertAlertBlock(alertType) {
  wysiwyg.editor
    .chain()
    .focus()
    .insertContent({
      type: 'blockquote',
      attrs: { alert: alertType },
      content: [{ type: 'paragraph', content: [{ type: 'text', text: '在此输入提示说明内容...' }] }]
    })
    .run();
}

async function copyAsMarkdown() {
  const md = getCurrentMarkdownContent();
  await navigator.clipboard.writeText(md);
  showToast('已复制 Markdown 源码');
}

async function copyAsHtml() {
  const proseRoot = document.querySelector('#wysiwyg-mount .typora-wysiwyg-prosemirror');
  await navigator.clipboard.writeText(proseRoot ? proseRoot.innerHTML : '');
  showToast('已复制 HTML 代码');
}

async function handleExport(mode) {
  if (state.isSourceMode) {
    wysiwyg.loadMarkdown(sourceEditor.getValue());
  }

  try {
    if (mode === 'pdf') {
      showToast('正在生成高清矢量 PDF...');
      const htmlDoc = buildExportHtmlDocument({
        title: state.fileName,
        theme: state.config.theme,
        fontSize: state.config.fontSize,
        styled: true,
        forPdf: true
      });
      const out = await api.exportPDF(state.fileName, htmlDoc);
      if (out) showToast('PDF 导出成功');
    } else if (mode === 'docx') {
      const savePath = await api.selectExportDocxPath(state.fileName);
      if (!savePath) return;
      showToast('正在生成 Word (.docx) 文档...');
      const bytes = await buildDocxBuffer({
        pmDoc: wysiwyg.editor.state.doc,
        baseDir: state.baseDir,
        theme: state.config.theme,
        fontSize: state.config.fontSize
      });
      const out = await api.writeDocxFile(savePath, bytes, true);
      if (out) showToast('Word (.docx) 导出成功');
    } else {
      const styled = mode === 'html-styled';
      const htmlDoc = buildExportHtmlDocument({
        title: state.fileName,
        theme: state.config.theme,
        fontSize: state.config.fontSize,
        styled,
        forPdf: false
      });
      const out = await api.exportHTML(state.fileName, htmlDoc);
      if (out) showToast('HTML 导出成功');
    }
  } catch (err) {
    showToast(`导出失败：${err.message || err}`);
  }
}

// ==================== 模态对话框集 (表格 / 链接 / 图片 / 文件管理 / 偏好设置) ====================
function showModal(innerHTML, onMount) {
  dom.modalCard.innerHTML = innerHTML;
  dom.modalOverlay.classList.remove('hidden');
  if (onMount) onMount(dom.modalCard);
}

function closeModal() {
  dom.modalOverlay.classList.add('hidden');
  dom.modalCard.innerHTML = '';
}

function openInsertTableModal() {
  showModal(
    `
    <h3 class="modal-title">插入表格</h3>
    <div class="modal-row-2">
      <div class="modal-field">
        <label>行数（含表头）</label>
        <input type="number" id="tbl-rows" value="4" min="2" max="50" />
      </div>
      <div class="modal-field">
        <label>列数</label>
        <input type="number" id="tbl-cols" value="3" min="1" max="20" />
      </div>
    </div>
    <div class="modal-actions">
      <button class="btn-secondary" id="modal-cancel">取消</button>
      <button class="btn-primary" id="modal-ok">插入</button>
    </div>
    `,
    (card) => {
      const rowsEl = card.querySelector('#tbl-rows');
      const colsEl = card.querySelector('#tbl-cols');
      rowsEl.focus();
      rowsEl.select();
      const submit = () => {
        const rows = Math.max(2, Math.min(50, Number(rowsEl.value) || 3));
        const cols = Math.max(1, Math.min(20, Number(colsEl.value) || 3));
        closeModal();
        wysiwyg.editor.chain().focus().insertTable({ rows, cols, withHeaderRow: true }).run();
      };
      card.querySelector('#modal-cancel').onclick = closeModal;
      card.querySelector('#modal-ok').onclick = submit;
      card.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
    }
  );
}

function openInsertLinkModal() {
  const prevHref = wysiwyg.editor.getAttributes('link').href || '';
  const { from, to } = wysiwyg.editor.state.selection;
  const selectedText = wysiwyg.editor.state.doc.textBetween(from, to, ' ');

  showModal(
    `
    <h3 class="modal-title">插入超链接</h3>
    <div class="modal-field">
      <label>显示文本</label>
      <input type="text" id="lnk-text" value="${escapeHtmlText(selectedText)}" placeholder="链接标题" />
    </div>
    <div class="modal-field">
      <label>链接地址 (URL 或 #标题锚点)</label>
      <input type="text" id="lnk-url" value="${escapeHtmlText(prevHref)}" placeholder="https://example.com" />
    </div>
    <div class="modal-actions">
      <button class="btn-secondary" id="modal-cancel">取消</button>
      <button class="btn-primary" id="modal-ok">确定</button>
    </div>
    `,
    (card) => {
      const textEl = card.querySelector('#lnk-text');
      const urlEl = card.querySelector('#lnk-url');
      (selectedText ? urlEl : textEl).focus();
      const submit = () => {
        const url = urlEl.value.trim();
        const label = textEl.value.trim() || url;
        closeModal();
        if (!url) {
          wysiwyg.editor.chain().focus().unsetLink().run();
          return;
        }
        if (selectedText) {
          wysiwyg.editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
        } else {
          wysiwyg.editor
            .chain()
            .focus()
            .insertContent({
              type: 'text',
              text: label,
              marks: [{ type: 'link', attrs: { href: url } }]
            })
            .run();
        }
      };
      card.querySelector('#modal-cancel').onclick = closeModal;
      card.querySelector('#modal-ok').onclick = submit;
      card.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
    }
  );
}

function openInsertInlineMathModal() {
  showModal(
    `
    <h3 class="modal-title">插入行内数学公式 ($...$)</h3>
    <div class="modal-field">
      <label>LaTeX 表达式</label>
      <input type="text" id="in-latex" placeholder="例如：E = mc^2 或 \\alpha + \\beta" />
    </div>
    <div class="modal-actions">
      <button class="btn-secondary" id="modal-cancel">取消</button>
      <button class="btn-primary" id="modal-ok">插入</button>
    </div>
    `,
    (card) => {
      const input = card.querySelector('#in-latex');
      input.focus();
      const submit = () => {
        const latex = input.value.trim();
        closeModal();
        if (latex) {
          wysiwyg.editor.chain().focus().insertContent({ type: 'mathInline', attrs: { latex } }).run();
        }
      };
      card.querySelector('#modal-cancel').onclick = closeModal;
      card.querySelector('#modal-ok').onclick = submit;
      card.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
    }
  );
}

function openInsertImageModal() {
  showModal(
    `
    <h3 class="modal-title">插入图片</h3>
    <div class="modal-field">
      <label>图片路径（本地路径 / 相对路径 / 网络 URL）</label>
      <div style="display:flex;gap:6px;">
        <input type="text" id="img-src" placeholder="./assets/demo.png 或 https://..." />
        <button class="btn-secondary" id="img-browse" style="white-space:nowrap;">浏览...</button>
      </div>
    </div>
    <div class="modal-field">
      <label>替代文本 (Alt)</label>
      <input type="text" id="img-alt" placeholder="图片说明" />
    </div>
    <div class="modal-actions">
      <button class="btn-secondary" id="modal-cancel">取消</button>
      <button class="btn-primary" id="modal-ok">插入</button>
    </div>
    `,
    (card) => {
      const srcEl = card.querySelector('#img-src');
      const altEl = card.querySelector('#img-alt');
      srcEl.focus();
      card.querySelector('#img-browse').onclick = async () => {
        const picked = await api.openImageDialog();
        if (picked) {
          srcEl.value = picked;
          if (!altEl.value) altEl.value = picked.split(/[\\/]/).pop();
        }
      };
      const submit = async () => {
        const rawSrc = srcEl.value.trim();
        const alt = altEl.value.trim();
        closeModal();
        if (!rawSrc) return;
        const resolved = await api.resolveAssetUrl(rawSrc, state.baseDir);
        wysiwyg.editor.chain().focus().setImage({ src: resolved, rawSrc, alt }).run();
      };
      card.querySelector('#modal-cancel').onclick = closeModal;
      card.querySelector('#modal-ok').onclick = submit;
    }
  );
}

function openCreateItemModal(parentDir, isDirectory) {
  if (!parentDir) {
    showToast('请先打开一个本地文件夹');
    return;
  }
  showModal(
    `
    <h3 class="modal-title">${isDirectory ? '新建文件夹' : '新建 Markdown 文档'}</h3>
    <div class="modal-field">
      <label>名称</label>
      <input type="text" id="new-item-name" value="${isDirectory ? '新建文件夹' : '未命名笔记.md'}" />
    </div>
    <div class="modal-actions">
      <button class="btn-secondary" id="modal-cancel">取消</button>
      <button class="btn-primary" id="modal-ok">创建</button>
    </div>
    `,
    (card) => {
      const input = card.querySelector('#new-item-name');
      input.focus();
      input.select();
      const submit = async () => {
        const name = input.value.trim();
        if (!name) return;
        try {
          const createdPath = await api.createItem(parentDir, name, isDirectory);
          closeModal();
          await refreshFolderTree();
          if (!isDirectory && createdPath) {
            await openFile(createdPath);
          }
        } catch (err) {
          showToast(err.message || '创建失败');
        }
      };
      card.querySelector('#modal-cancel').onclick = closeModal;
      card.querySelector('#modal-ok').onclick = submit;
      card.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
    }
  );
}

function openRenameModal(node) {
  showModal(
    `
    <h3 class="modal-title">重命名</h3>
    <div class="modal-field">
      <label>新名称</label>
      <input type="text" id="rename-input" value="${escapeHtmlText(node.name)}" />
    </div>
    <div class="modal-actions">
      <button class="btn-secondary" id="modal-cancel">取消</button>
      <button class="btn-primary" id="modal-ok">确定</button>
    </div>
    `,
    (card) => {
      const input = card.querySelector('#rename-input');
      input.focus();
      const dotIdx = node.name.lastIndexOf('.');
      input.setSelectionRange(0, dotIdx > 0 ? dotIdx : node.name.length);
      const submit = async () => {
        const newName = input.value.trim();
        if (!newName || newName === node.name) {
          closeModal();
          return;
        }
        try {
          const newPath = await api.renameItem(node.path, newName);
          closeModal();
          if (state.filePath && state.filePath.toLowerCase() === node.path.toLowerCase()) {
            state.filePath = newPath;
            state.fileName = newName;
            updateTitleBar();
          }
          await refreshFolderTree();
        } catch (err) {
          showToast(err.message || '重命名失败');
        }
      };
      card.querySelector('#modal-cancel').onclick = closeModal;
      card.querySelector('#modal-ok').onclick = submit;
      card.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
    }
  );
}

async function handleTrashNode(node) {
  try {
    await api.trashItem(node.path);
    if (state.filePath && state.filePath.toLowerCase() === node.path.toLowerCase()) {
      newUntitledDocument();
    }
    await refreshFolderTree();
    showToast(`已将 ${node.name} 移入回收站`);
  } catch (err) {
    showToast(`删除失败：${err.message || err}`);
  }
}

function openPreferencesModal() {
  showModal(
    `
    <h3 class="modal-title">偏好设置</h3>
    <div class="modal-field">
      <label>外观排版主题</label>
      <select id="pref-theme">
        ${THEMES.map(
          (t) => `<option value="${t.id}" ${state.config.theme === t.id ? 'selected' : ''}>${t.label}</option>`
        ).join('')}
      </select>
    </div>
    <div class="modal-field">
      <label>阅读与编辑字号 (12px ~ 28px)</label>
      <input type="number" id="pref-fontsize" value="${state.config.fontSize}" min="12" max="28" />
    </div>
    <div class="modal-check-row">
      <span>编辑已有文件时自动保存</span>
      <input type="checkbox" id="pref-autosave" ${state.config.autoSave ? 'checked' : ''} />
    </div>
    <div class="modal-check-row">
      <span>源代码模式显示行号</span>
      <input type="checkbox" id="pref-linenum" ${state.config.showLineNumbers ? 'checked' : ''} />
    </div>
    <div class="modal-check-row">
      <span>默认启用只读阅读锁定（防误触修改）</span>
      <input type="checkbox" id="pref-readonly" ${state.config.readOnly ? 'checked' : ''} />
    </div>
    <div class="modal-check-row">
      <span>文件格式关联（.md / .markdown / .mdx / .rmd 等 12 种格式）</span>
      <button class="btn-secondary" id="pref-assoc-btn">打开系统默认应用设置</button>
    </div>
    <div class="modal-actions">
      <button class="btn-primary" id="modal-ok">完成</button>
    </div>
    `,
    (card) => {
      card.querySelector('#pref-theme').onchange = (e) => applyTheme(e.target.value);
      card.querySelector('#pref-fontsize').onchange = (e) => applyFontSize(Number(e.target.value));
      card.querySelector('#pref-autosave').onchange = (e) => updateConfig({ autoSave: e.target.checked });
      card.querySelector('#pref-linenum').onchange = (e) => {
        updateConfig({ showLineNumbers: e.target.checked });
        sourceEditor.setLineNumbers(e.target.checked);
      };
      card.querySelector('#pref-readonly').onchange = (e) => setReadOnlyMode(e.target.checked);
      card.querySelector('#pref-assoc-btn').onclick = () => api.openDefaultAppsSettings();
      card.querySelector('#modal-ok').onclick = closeModal;
    }
  );
}

function openShortcutsModal() {
  showModal(
    `
    <h3 class="modal-title">TyporaMD 快捷键速查</h3>
    <div class="stats-grid" style="max-height:330px;overflow-y:auto;padding-right:6px;">
      <div class="stats-label">切换源代码模式</div><div class="stats-val">Ctrl + /</div>
      <div class="stats-label">快速打开文档</div><div class="stats-val">Ctrl + P</div>
      <div class="stats-label">显示 / 隐藏侧边栏</div><div class="stats-val">Ctrl + Shift + L</div>
      <div class="stats-label">只读阅读锁定 / 解锁</div><div class="stats-val">Ctrl + Shift + R</div>
      <div class="stats-label">页内查找 / 查找替换</div><div class="stats-val">Ctrl + F / Ctrl + H</div>
      <div class="stats-label">文件夹内全文搜索</div><div class="stats-val">Ctrl + Shift + F</div>
      <div class="stats-label">专注模式 / 打字机模式</div><div class="stats-val">F8 / F9</div>
      <div class="stats-label">全屏沉浸阅读</div><div class="stats-val">F11</div>
      <div class="stats-label">1~6 级标题 / 段落</div><div class="stats-val">Ctrl + 1~6 / Ctrl + 0</div>
      <div class="stats-label">插入表格 / 超链接</div><div class="stats-val">Ctrl + T / Ctrl + K</div>
      <div class="stats-label">插入代码块 / 公式块</div><div class="stats-val">Ctrl+Shift+K / M</div>
      <div class="stats-label">加粗 / 斜体 / 下划线</div><div class="stats-val">Ctrl + B / I / U</div>
      <div class="stats-label">导出为 Word (.docx)</div><div class="stats-val">Ctrl + Alt + W</div>
    </div>
    <div class="modal-actions">
      <button class="btn-primary" id="modal-ok">知道了</button>
    </div>
    `,
    (card) => {
      card.querySelector('#modal-ok').onclick = closeModal;
    }
  );
}

function openAboutModal() {
  showModal(
    `
    <h3 class="modal-title">关于 TyporaMD</h3>
    <p style="font-size:13px;line-height:1.65;color:var(--text-secondary);margin:0 0 12px;">
      <strong>TyporaMD v1.0.0</strong><br/>
      1:1 复刻 Typora 一体化极简界面的 Markdown 阅读与所见即所得桌面软件。<br/>
      内置六套经典排版主题、大纲滚动联动、CodeMirror 6 源码模式、KaTeX 数学公式、Mermaid 矢量流程图与原生多页 PDF 导出。
    </p>
    <div class="modal-actions">
      <button class="btn-primary" id="modal-ok">关闭</button>
    </div>
    `,
    (card) => {
      card.querySelector('#modal-ok').onclick = closeModal;
    }
  );
}

// ==================== Ctrl+P 快速打开面板 ====================
let quickOpenSelectedIndex = 0;
let quickOpenCandidates = [];

function openQuickOpenModal() {
  const folderFiles = flattenFiles(state.dirTree).map((f) => ({
    name: f.name,
    path: f.path
  }));
  const recentExtra = (state.config.recentFiles || [])
    .filter((p) => !folderFiles.some((f) => f.path.toLowerCase() === p.toLowerCase()))
    .map((p) => ({ name: p.split(/[\\/]/).pop(), path: p }));

  const allPool = [...folderFiles, ...recentExtra];
  dom.quickOpenOverlay.classList.remove('hidden');
  dom.quickOpenInput.value = '';
  dom.quickOpenInput.focus();

  const renderList = () => {
    const q = dom.quickOpenInput.value.trim().toLowerCase();
    quickOpenCandidates = q
      ? allPool.filter(
          (item) =>
            item.name.toLowerCase().includes(q) || item.path.toLowerCase().includes(q)
        )
      : allPool;
    quickOpenSelectedIndex = 0;
    paintQuickOpenSelection();
  };

  dom.quickOpenInput.oninput = renderList;
  renderList();
}

function paintQuickOpenSelection() {
  dom.quickOpenList.innerHTML = '';
  if (quickOpenCandidates.length === 0) {
    dom.quickOpenList.innerHTML = '<div class="outline-empty">未找到匹配的 Markdown 文档</div>';
    return;
  }
  quickOpenCandidates.slice(0, 30).forEach((item, idx) => {
    const row = document.createElement('div');
    row.className = `quick-open-item${idx === quickOpenSelectedIndex ? ' selected' : ''}`;
    row.innerHTML = `
      <span class="quick-open-name">${escapeHtmlText(item.name)}</span>
      <span class="quick-open-path">${escapeHtmlText(item.path)}</span>
    `;
    row.onclick = () => {
      dom.quickOpenOverlay.classList.add('hidden');
      openFile(item.path);
    };
    dom.quickOpenList.appendChild(row);
  });
}

// ==================== 全局事件与快捷键绑定 ====================
async function requestCloseWindow() {
  const ok = await confirmDiscardIfDirty();
  if (ok) api.forceClose();
}

function bindGlobalUIEvents() {
  // 窗口三键
  $('#win-min-btn').onclick = () => api.minimize();
  $('#win-max-btn').onclick = () => api.toggleMaximize();
  $('#win-close-btn').onclick = () => requestCloseWindow();

  // 顶部菜单栏触发与悬停平滑切换
  document.querySelectorAll('.menu-trigger').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const name = btn.dataset.menu;
      if (state.activeMenuName === name) {
        closeAllMenus();
      } else {
        openTopMenu(name, btn);
      }
    });
    btn.addEventListener('mouseenter', () => {
      if (state.activeMenuName && state.activeMenuName !== btn.dataset.menu) {
        openTopMenu(btn.dataset.menu, btn);
      }
    });
  });

  // 点击空白处收起菜单与浮窗
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.menu-dropdown') && !e.target.closest('.menu-trigger')) {
      closeAllMenus();
    }
    if (!e.target.closest('#word-stats-popover') && !e.target.closest('#btn-word-count')) {
      dom.wordStatsPopover.classList.add('hidden');
    }
    if (!e.target.closest('#inline-math-popover')) {
      dom.inlineMathPopover.classList.add('hidden');
    }
  });

  // 侧边栏 Tab 与拖拽调宽
  dom.tabBtnFiles.onclick = () => switchSidebarTab('files');
  dom.tabBtnOutline.onclick = () => switchSidebarTab('outline');
  dom.tabBtnSearch.onclick = () => switchSidebarTab('search');
  dom.outlineFilterInput.oninput = () => refreshOutline();

  let isResizing = false;
  dom.sidebarResizer.addEventListener('mousedown', (e) => {
    e.preventDefault();
    isResizing = true;
    dom.sidebarResizer.classList.add('dragging');
  });
  window.addEventListener('mousemove', (e) => {
    if (!isResizing) return;
    const width = Math.max(180, Math.min(480, e.clientX));
    dom.sidebar.style.width = `${width}px`;
  });
  window.addEventListener('mouseup', () => {
    if (isResizing) {
      isResizing = false;
      dom.sidebarResizer.classList.remove('dragging');
    }
  });

  // 侧栏底部操作按钮
  $('#folder-switcher-btn').onclick = (e) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const recentFolderItems = (state.config.recentFolders || []).map((fp) => ({
      label: fp.split(/[\\/]/).pop() || fp,
      shortcut: fp.length > 26 ? '...' + fp.slice(-24) : fp,
      action: () => openFolder(fp, true)
    }));
    showContextMenuAt(rect.left, rect.top - 180, [
      { label: '打开本地文件夹...', action: async () => { const d = await api.openFolderDialog(); if (d) openFolder(d, true); } },
      ...(state.folderPath
        ? [{ label: '在资源管理器中显示', action: () => api.showInFolder(state.folderPath) }]
        : []),
      ...(recentFolderItems.length ? [{ sep: true }, { group: '最近文件夹' }, ...recentFolderItems] : [])
    ]);
  };

  $('#btn-new-file-side').onclick = () => openCreateItemModal(state.folderPath, false);
  $('#btn-new-folder-side').onclick = () => openCreateItemModal(state.folderPath, true);
  $('#btn-toggle-file-view').onclick = () => {
    const next = state.config.fileViewMode === 'tree' ? 'list' : 'tree';
    updateConfig({ fileViewMode: next });
    renderFilesPanel();
    showToast(next === 'list' ? '已切换为卡片摘要列表视图' : '已切换为文件树视图');
  };

  // 全局文件夹全文搜索
  let globalSearchTimer = null;
  const triggerGlobalSearch = async () => {
    const q = dom.globalSearchInput.value.trim();
    if (!state.folderPath) {
      dom.globalSearchSummary.textContent = '请先打开一个本地文件夹';
      return;
    }
    if (!q) {
      dom.globalSearchSummary.textContent = '输入关键词检索当前文件夹所有文档';
      dom.globalSearchResults.innerHTML = '';
      return;
    }
    dom.globalSearchSummary.textContent = '正在检索...';
    const results = await api.searchInFolder(state.folderPath, q, state.globalCaseSensitive);
    const totalHits = results.reduce((sum, r) => sum + r.matches.length, 0);
    dom.globalSearchSummary.textContent = `在 ${results.length} 个文档中找到 ${totalHits} 处匹配`;
    dom.globalSearchResults.innerHTML = '';

    for (const fileRes of results) {
      const group = document.createElement('div');
      group.className = 'search-file-group';
      const title = document.createElement('div');
      title.className = 'search-file-title';
      title.textContent = `${fileRes.name} (${fileRes.matches.length})`;
      group.appendChild(title);

      for (const hit of fileRes.matches) {
        const row = document.createElement('div');
        row.className = 'search-hit-item';
        row.innerHTML = `<span class="search-hit-line">L${hit.line}</span>${escapeHtmlText(hit.text)}`;
        row.onclick = async () => {
          await openFile(fileRes.path);
          dom.findInput.value = q;
          openFindBar(false);
        };
        group.appendChild(row);
      }
      dom.globalSearchResults.appendChild(group);
    }
  };

  dom.globalSearchInput.addEventListener('input', () => {
    if (globalSearchTimer) clearTimeout(globalSearchTimer);
    globalSearchTimer = setTimeout(triggerGlobalSearch, 240);
  });
  dom.globalSearchCaseBtn.onclick = () => {
    state.globalCaseSensitive = !state.globalCaseSensitive;
    dom.globalSearchCaseBtn.classList.toggle('active', state.globalCaseSensitive);
    triggerGlobalSearch();
  };

  // 页内查找与替换事件
  dom.findInput.addEventListener('input', () => runFindInPage(true));
  dom.findInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      stepFindMatch(e.shiftKey ? -1 : 1);
    } else if (e.key === 'Escape') {
      closeFindBar();
    }
  });
  dom.replaceInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      replaceCurrentMatch();
    } else if (e.key === 'Escape') {
      closeFindBar();
    }
  });
  dom.findCaseBtn.onclick = () => {
    state.findCaseSensitive = !state.findCaseSensitive;
    dom.findCaseBtn.classList.toggle('active', state.findCaseSensitive);
    runFindInPage(true);
  };
  dom.findToggleReplace.onclick = () => {
    state.replaceVisible = !state.replaceVisible;
    dom.replaceRow.classList.toggle('hidden', !state.replaceVisible);
    dom.findToggleReplace.textContent = state.replaceVisible ? '▾' : '▸';
  };
  $('#find-prev-btn').onclick = () => stepFindMatch(-1);
  $('#find-next-btn').onclick = () => stepFindMatch(1);
  $('#find-close-btn').onclick = () => closeFindBar();
  $('#replace-one-btn').onclick = () => replaceCurrentMatch();
  $('#replace-all-btn').onclick = () => replaceAllMatches();

  // 表格悬浮工具条按钮
  dom.tableToolbar.querySelectorAll('button[data-table-cmd]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cmd = btn.dataset.tableCmd;
      const chain = wysiwyg.editor.chain().focus();
      if (cmd === 'addRowBefore') chain.addRowBefore().run();
      else if (cmd === 'addRowAfter') chain.addRowAfter().run();
      else if (cmd === 'addColBefore') chain.addColumnBefore().run();
      else if (cmd === 'addColAfter') chain.addColumnAfter().run();
      else if (cmd === 'deleteRow') chain.deleteRow().run();
      else if (cmd === 'deleteCol') chain.deleteColumn().run();
      else if (cmd === 'deleteTable') chain.deleteTable().run();
      else if (cmd === 'alignLeft') wysiwyg.setTableColumnAlign('left');
      else if (cmd === 'alignCenter') wysiwyg.setTableColumnAlign('center');
      else if (cmd === 'alignRight') wysiwyg.setTableColumnAlign('right');
    });
  });

  // 正文滚动触发大纲联动
  let scrollRaf = null;
  dom.wysiwygScroll.addEventListener('scroll', () => {
    if (scrollRaf) return;
    scrollRaf = requestAnimationFrame(() => {
      scrollRaf = null;
      syncOutlineScrollSpy();
    });
  });

  // 编辑器区域右键上下文菜单
  dom.wysiwygScroll.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const ro = state.config.readOnly;
    const ed = wysiwyg.editor;
    showContextMenuAt(e.clientX, e.clientY, [
      { label: '复制为 Markdown', action: () => copyAsMarkdown() },
      { label: '复制为 HTML', action: () => copyAsHtml() },
      { label: '导出为 Word (.docx)...', shortcut: 'Ctrl+Alt+W', action: () => handleExport('docx') },
      { sep: true },
      { label: '插入表格...', disabled: ro, action: () => openInsertTableModal() },
      { label: '插入代码块', disabled: ro, action: () => ed.chain().focus().toggleCodeBlock().run() },
      { label: '插入数学公式块', disabled: ro, action: () => insertMathBlock() },
      { label: '插入 Mermaid 流程图', disabled: ro, action: () => insertMermaidTemplate() },
      { label: '插入本地图片...', disabled: ro, action: () => openInsertImageModal() },
      { sep: true },
      { label: state.config.readOnly ? '解锁编辑模式' : '开启只读阅读锁', action: () => setReadOnlyMode(!state.config.readOnly) },
      { label: '切换到源代码模式', shortcut: 'Ctrl+/', action: () => toggleSourceMode() }
    ]);
  });

  // 底部状态栏按钮
  dom.btnToggleSidebar.onclick = () => setSidebarVisible(!state.config.sidebarVisible);
  dom.btnToggleSource.onclick = () => toggleSourceMode();
  dom.badgeFocus.onclick = () => setFocusMode(false);
  dom.badgeTypewriter.onclick = () => setTypewriterMode(false);
  dom.btnToggleReadonly.onclick = () => {
    setReadOnlyMode(!state.config.readOnly);
    showToast(state.config.readOnly ? '已开启只读阅读锁定（防误触修改）' : '已切换为可编辑模式');
  };
  dom.btnWordCount.onclick = (e) => {
    e.stopPropagation();
    refreshWordStats();
    dom.wordStatsPopover.classList.toggle('hidden');
  };

  // 行内公式点击编辑浮窗
  let inlineMathSaveCb = null;
  window.addEventListener('typora:edit-inline-math', (e) => {
    const { latex, rect, onSave } = e.detail;
    inlineMathSaveCb = onSave;
    dom.inlineMathInput.value = latex || '';
    dom.inlineMathPopover.style.left = `${Math.min(rect.left, window.innerWidth - 310)}px`;
    dom.inlineMathPopover.style.top = `${rect.bottom + 6}px`;
    dom.inlineMathPopover.classList.remove('hidden');
    setTimeout(() => {
      dom.inlineMathInput.focus();
      dom.inlineMathInput.select();
    }, 10);
  });
  dom.inlineMathInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (inlineMathSaveCb) inlineMathSaveCb(dom.inlineMathInput.value);
      dom.inlineMathPopover.classList.add('hidden');
    } else if (e.key === 'Escape') {
      dom.inlineMathPopover.classList.add('hidden');
    }
  });

  // 图片双击灯箱放大查看
  window.addEventListener('typora:preview-image', (e) => {
    dom.lightboxImg.src = e.detail.src;
    dom.lightboxCaption.textContent = e.detail.alt || '';
    dom.lightboxOverlay.classList.remove('hidden');
  });
  dom.lightboxOverlay.onclick = () => dom.lightboxOverlay.classList.add('hidden');

  // 遮罩点击关闭弹窗
  dom.modalOverlay.addEventListener('click', (e) => {
    if (e.target === dom.modalOverlay) closeModal();
  });
  dom.quickOpenOverlay.addEventListener('click', (e) => {
    if (e.target === dom.quickOpenOverlay) dom.quickOpenOverlay.classList.add('hidden');
  });
  dom.quickOpenInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      dom.quickOpenOverlay.classList.add('hidden');
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (quickOpenCandidates.length) {
        quickOpenSelectedIndex = (quickOpenSelectedIndex + 1) % Math.min(30, quickOpenCandidates.length);
        paintQuickOpenSelection();
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (quickOpenCandidates.length) {
        const len = Math.min(30, quickOpenCandidates.length);
        quickOpenSelectedIndex = (quickOpenSelectedIndex - 1 + len) % len;
        paintQuickOpenSelection();
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const chosen = quickOpenCandidates[quickOpenSelectedIndex];
      if (chosen) {
        dom.quickOpenOverlay.classList.add('hidden');
        openFile(chosen.path);
      }
    }
  });

  // 支持拖拽外部 .md 文件、文件夹或图片直接进入窗口
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', async (e) => {
    e.preventDefault();
    const files = e.dataTransfer?.files;
    if (!files || files.length === 0) return;
    const first = files[0];
    if (first.type && first.type.startsWith('image/') && !state.config.readOnly && !state.isSourceMode) {
      await handlePasteImageFile(first);
      return;
    }
    const localPath = api.getPathForFile(first);
    if (!localPath) return;
    if (MD_DROP_RE.test(localPath)) {
      await openFile(localPath);
    } else {
      await openFolder(localPath, true);
    }
  });
}

function bindKeyboardShortcuts() {
  window.addEventListener('keydown', async (e) => {
    const ctrl = e.ctrlKey || e.metaKey;
    const shift = e.shiftKey;
    const key = e.key.toLowerCase();

    if (e.key === 'F8') {
      e.preventDefault();
      setFocusMode(!state.config.focusMode);
      return;
    }
    if (e.key === 'F9') {
      e.preventDefault();
      setTypewriterMode(!state.config.typewriterMode);
      return;
    }
    if (e.key === 'F11') {
      e.preventDefault();
      api.toggleFullscreen();
      return;
    }
    if (e.key === 'Escape') {
      closeAllMenus();
      if (!dom.lightboxOverlay.classList.contains('hidden')) {
        dom.lightboxOverlay.classList.add('hidden');
      } else if (!dom.modalOverlay.classList.contains('hidden')) {
        closeModal();
      } else if (!dom.quickOpenOverlay.classList.contains('hidden')) {
        dom.quickOpenOverlay.classList.add('hidden');
      } else if (state.findVisible) {
        closeFindBar();
      }
      return;
    }

    if (!ctrl) return;

    // Ctrl + / 切换源代码模式
    if (e.key === '/' || e.code === 'Slash') {
      e.preventDefault();
      toggleSourceMode();
      return;
    }

    if (e.altKey && !shift && key === 'w') {
      e.preventDefault();
      handleExport('docx');
      return;
    }

    if (!shift && key === 's') {
      e.preventDefault();
      saveCurrentFile();
    } else if (shift && key === 's') {
      e.preventDefault();
      saveAsFile();
    } else if (!shift && key === 'o') {
      e.preventDefault();
      const f = await api.openFileDialog();
      if (f) openFile(f);
    } else if (!shift && key === 'n') {
      e.preventDefault();
      if (await confirmDiscardIfDirty()) newUntitledDocument();
    } else if (!shift && key === 'p') {
      e.preventDefault();
      openQuickOpenModal();
    } else if (!shift && key === 'f') {
      e.preventDefault();
      openFindBar(false);
    } else if (!shift && key === 'h') {
      e.preventDefault();
      openFindBar(true);
    } else if (shift && key === 'f') {
      e.preventDefault();
      setSidebarVisible(true);
      switchSidebarTab('search');
    } else if (shift && key === 'l') {
      e.preventDefault();
      setSidebarVisible(!state.config.sidebarVisible);
    } else if (shift && key === 'r') {
      e.preventDefault();
      setReadOnlyMode(!state.config.readOnly);
      showToast(state.config.readOnly ? '已开启只读阅读锁' : '已切换为编辑模式');
    } else if (e.key === ',') {
      e.preventDefault();
      openPreferencesModal();
    } else if (shift && e.code === 'Digit1') {
      e.preventDefault();
      setSidebarVisible(true);
      switchSidebarTab('outline');
    } else if (shift && e.code === 'Digit2') {
      e.preventDefault();
      setSidebarVisible(true);
      switchSidebarTab('files');
    } else if (!shift && (e.key === '=' || e.key === '+')) {
      e.preventDefault();
      applyFontSize(state.config.fontSize + 1);
    } else if (!shift && e.key === '-') {
      e.preventDefault();
      applyFontSize(state.config.fontSize - 1);
    } else if (!state.isSourceMode && !state.config.readOnly) {
      const ed = wysiwyg.editor;
      if (!shift && /^[1-6]$/.test(e.key)) {
        e.preventDefault();
        ed.chain().focus().toggleHeading({ level: Number(e.key) }).run();
      } else if (!shift && e.key === '0') {
        e.preventDefault();
        ed.chain().focus().setParagraph().run();
      } else if (!shift && key === 't') {
        e.preventDefault();
        openInsertTableModal();
      } else if (!shift && key === 'k') {
        e.preventDefault();
        openInsertLinkModal();
      } else if (shift && key === 'k') {
        e.preventDefault();
        ed.chain().focus().toggleCodeBlock().run();
      } else if (shift && key === 'm') {
        e.preventDefault();
        insertMathBlock();
      } else if (shift && key === 'q') {
        e.preventDefault();
        ed.chain().focus().toggleBlockquote().run();
      } else if (shift && key === 'h') {
        e.preventDefault();
        ed.chain().focus().toggleHighlight().run();
      } else if (shift && key === 'i') {
        e.preventDefault();
        openInsertImageModal();
      } else if (shift && key === 'x') {
        e.preventDefault();
        ed.chain().focus().toggleTaskList().run();
      } else if (!shift && e.key === '\\') {
        e.preventDefault();
        ed.chain().focus().unsetAllMarks().run();
      }
    }
  });
}

function bindIpcListeners() {
  api.onFolderChanged(() => {
    refreshFolderTree();
  });

  api.onOpenExternalTarget(async (target) => {
    if (!target) return;
    if (target.type === 'file') {
      const targetDir = target.path.replace(/[\\/][^\\/]+$/, '');
      const inCurrentFolder =
        state.folderPath &&
        target.path.toLowerCase().startsWith(state.folderPath.toLowerCase() + '\\');
      if (targetDir && !inCurrentFolder) {
        await openFolder(targetDir, false);
      }
      await openFile(target.path);
    } else if (target.type === 'folder') {
      await openFolder(target.path, true);
    }
  });
}

function escapeHtmlText(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

window.__typoraExportDocxToPath = async (targetPath) => {
  if (state.isSourceMode) {
    wysiwyg.loadMarkdown(sourceEditor.getValue());
  }
  const bytes = await buildDocxBuffer({
    pmDoc: wysiwyg.editor.state.doc,
    baseDir: state.baseDir,
    theme: state.config.theme,
    fontSize: state.config.fontSize
  });
  return await api.writeDocxFile(targetPath, bytes, false);
};

bootstrap();
