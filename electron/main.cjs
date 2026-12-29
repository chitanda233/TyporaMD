const {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  shell,
  protocol,
  net,
  Menu
} = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = require('fs/promises');
const { pathToFileURL } = require('url');

// 注册本地安全媒体资源协议（用于渲染 Markdown 中的本地相对/绝对路径图片）
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'typora-asset',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true
    }
  }
]);

const MD_EXTENSIONS = new Set([
  '.md',
  '.markdown',
  '.mdown',
  '.mkdn',
  '.mkd',
  '.mdwn',
  '.mdtxt',
  '.mdtext',
  '.mmd',
  '.mdx',
  '.rmd',
  '.qmd',
  '.txt'
]);
const MD_DIALOG_EXTS = [
  'md',
  'markdown',
  'mdown',
  'mkdn',
  'mkd',
  'mdwn',
  'mdtxt',
  'mdtext',
  'mmd',
  'mdx',
  'rmd',
  'qmd',
  'txt'
];
const MD_STRIP_RE = /\.(md|markdown|mdown|mkdn|mkd|mdwn|mdtxt|mdtext|mmd|mdx|rmd|qmd|txt)$/i;
const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  '.svn',
  '.hg',
  'dist',
  'dist-renderer',
  'build',
  'out',
  'release',
  '.idea',
  '.vscode',
  '__pycache__'
]);

let mainWindow = null;
let folderWatcher = null;
let watchDebounceTimer = null;

function getConfigPath() {
  return path.join(app.getPath('userData'), 'typora-md-config.json');
}

const DEFAULT_CONFIG = {
  theme: 'github',
  sidebarVisible: true,
  sidebarTab: 'outline', // 'outline' | 'files' | 'search'
  fileViewMode: 'tree',  // 'tree' | 'list'
  fontSize: 16,
  showLineNumbers: true,
  autoSave: false,
  focusMode: false,
  typewriterMode: false,
  readOnly: false,
  recentFiles: [],
  recentFolders: [],
  lastFile: null,
  lastFolder: null,
  windowBounds: { width: 1280, height: 840 }
};

function loadConfig() {
  try {
    const cfgPath = getConfigPath();
    if (fs.existsSync(cfgPath)) {
      const raw = fs.readFileSync(cfgPath, 'utf-8');
      return { ...DEFAULT_CONFIG, ...JSON.parse(raw) };
    }
  } catch (err) {
    console.error('Failed to load config:', err);
  }
  return { ...DEFAULT_CONFIG };
}

function saveConfig(partial) {
  try {
    const current = loadConfig();
    const merged = { ...current, ...partial };
    fs.writeFileSync(getConfigPath(), JSON.stringify(merged, null, 2), 'utf-8');
    return merged;
  } catch (err) {
    console.error('Failed to save config:', err);
    return null;
  }
}

function addRecentFile(filePath) {
  if (!filePath) return;
  const cfg = loadConfig();
  const norm = path.resolve(filePath);
  const filtered = (cfg.recentFiles || []).filter(
    (p) => p.toLowerCase() !== norm.toLowerCase()
  );
  filtered.unshift(norm);
  saveConfig({
    recentFiles: filtered.slice(0, 15),
    lastFile: norm
  });
}

function addRecentFolder(folderPath) {
  if (!folderPath) return;
  const cfg = loadConfig();
  const norm = path.resolve(folderPath);
  const filtered = (cfg.recentFolders || []).filter(
    (p) => p.toLowerCase() !== norm.toLowerCase()
  );
  filtered.unshift(norm);
  saveConfig({
    recentFolders: filtered.slice(0, 10),
    lastFolder: norm
  });
}

// 确保内置示例文档存在且可读写
function ensureSamplesFolder() {
  const devSamples = path.join(__dirname, '..', 'samples');
  const userSamples = path.join(app.getPath('userData'), 'samples');
  try {
    if (!app.isPackaged && fs.existsSync(devSamples)) {
      return devSamples;
    }
    const bundledSamples = fs.existsSync(devSamples)
      ? devSamples
      : path.join(process.resourcesPath, 'samples');
    if (!fs.existsSync(userSamples)) {
      fs.mkdirSync(userSamples, { recursive: true });
      if (fs.existsSync(bundledSamples)) {
        for (const name of fs.readdirSync(bundledSamples)) {
          const src = path.join(bundledSamples, name);
          const dest = path.join(userSamples, name);
          if (fs.statSync(src).isFile()) {
            fs.writeFileSync(dest, fs.readFileSync(src));
          }
        }
      }
    }
    return userSamples;
  } catch (e) {
    console.error('ensureSamplesFolder error:', e);
    return devSamples;
  }
}

function extractStartupTarget(argv, baseCwd = process.cwd()) {
  const args = app.isPackaged ? argv.slice(1) : argv.slice(2);
  for (const arg of args) {
    if (!arg || arg.startsWith('-')) continue;
    try {
      const resolved = path.isAbsolute(arg)
        ? path.normalize(arg)
        : path.resolve(baseCwd || process.cwd(), arg);
      if (fs.existsSync(resolved)) {
        const stat = fs.statSync(resolved);
        if (stat.isDirectory()) {
          return { type: 'folder', path: resolved };
        }
        if (stat.isFile()) {
          return { type: 'file', path: resolved };
        }
      }
    } catch (_) {
      // ignore invalid path arg
    }
  }
  return null;
}

// 单实例锁：双击打开其他 .md 文件时复用窗口
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, commandLine, workingDirectory) => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
      const target = extractStartupTarget(commandLine, workingDirectory);
      if (target) {
        mainWindow.webContents.send('app:open-external-target', target);
      }
    }
  });
}

function createWindow() {
  Menu.setApplicationMenu(null);
  const cfg = loadConfig();
  const bounds = cfg.windowBounds || { width: 1280, height: 840 };

  mainWindow = new BrowserWindow({
    width: bounds.width,
    height: bounds.height,
    minWidth: 720,
    minHeight: 480,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: cfg.theme === 'night' || cfg.theme === 'onedark' ? '#1e2022' : '#ffffff',
    show: false,
    paintWhenInitiallyHidden: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
      backgroundThrottling: false
    }
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    mainWindow.loadURL(devServerUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist-renderer', 'index.html'));
  }

  mainWindow.once('ready-to-show', () => {
    if (!process.argv.includes('--smoke-test')) {
      mainWindow.show();
    }
  });

  if (process.argv.includes('--smoke-test')) {
    const rendererErrors = [];
    mainWindow.webContents.on('console-message', (_e, level, message) => {
      if (level >= 3) rendererErrors.push(message);
    });
    mainWindow.webContents.on('render-process-gone', (_e, details) => {
      rendererErrors.push('render-process-gone: ' + details.reason);
    });
    mainWindow.webContents.once('did-finish-load', () => {
      setTimeout(async () => {
        try {
          const report = await mainWindow.webContents.executeJavaScript(`
            (async () => {
              const title = document.getElementById('doc-title-text')?.textContent;
              const h1 = document.querySelector('.typora-wysiwyg-prosemirror h1')?.textContent;
              const katexCount = document.querySelectorAll('.katex').length;
              const mermaidSvgCount = document.querySelectorAll('.typora-mermaid-preview svg').length;
              const outlineCount = document.querySelectorAll('.outline-item').length;
              const tableCount = document.querySelectorAll('.typora-wysiwyg-prosemirror table').length;
              const taskCheckboxCount = document.querySelectorAll('ul[data-type="taskList"] input[type="checkbox"]').length;
              const wordText = document.getElementById('word-count-text')?.textContent;

              // 测试切换源代码模式再切回所见即所得
              document.getElementById('btn-toggle-source').click();
              const inSource = !document.getElementById('source-mount').classList.contains('hidden');
              const cmLines = document.querySelectorAll('.cm-line').length;
              document.getElementById('btn-toggle-source').click();
              const backToWysiwyg = !document.getElementById('wysiwyg-scroll').classList.contains('hidden');

              let exportedDocx = null;
              const docxTarget = ${JSON.stringify(
                (process.argv.find((a) => a.startsWith('--docx-out=')) || '').slice(11)
              )};
              if (docxTarget && typeof window.__typoraExportDocxToPath === 'function') {
                exportedDocx = await window.__typoraExportDocxToPath(docxTarget);
              }

              return {
                title,
                h1,
                katexCount,
                mermaidSvgCount,
                outlineCount,
                tableCount,
                taskCheckboxCount,
                wordText,
                inSource,
                cmLines,
                backToWysiwyg,
                exportedDocx
              };
            })()
          `);
          console.log('SMOKE_TEST_REPORT:', JSON.stringify({ rendererErrors, report }, null, 2));
          app.exit(rendererErrors.length > 0 ? 1 : 0);
        } catch (err) {
          console.error('SMOKE_TEST_EXCEPTION:', err);
          app.exit(1);
        }
      }, 2400);
    });
  }

  mainWindow.on('maximize', () => {
    mainWindow.webContents.send('window:maximized-changed', true);
  });

  mainWindow.on('unmaximize', () => {
    mainWindow.webContents.send('window:maximized-changed', false);
  });

  mainWindow.on('enter-full-screen', () => {
    mainWindow.webContents.send('window:fullscreen-changed', true);
  });

  mainWindow.on('leave-full-screen', () => {
    mainWindow.webContents.send('window:fullscreen-changed', false);
  });

  mainWindow.on('resize', () => {
    if (!mainWindow.isMaximized() && !mainWindow.isFullScreen()) {
      const [width, height] = mainWindow.getSize();
      saveConfig({ windowBounds: { width, height } });
    }
  });

  mainWindow.on('closed', () => {
    stopWatchingFolder();
    mainWindow = null;
  });
}

function stopWatchingFolder() {
  if (watchDebounceTimer) {
    clearTimeout(watchDebounceTimer);
    watchDebounceTimer = null;
  }
  if (folderWatcher) {
    try {
      folderWatcher.close();
    } catch (_) {}
    folderWatcher = null;
  }
}

function startWatchingFolder(folderPath) {
  stopWatchingFolder();
  if (!folderPath || !fs.existsSync(folderPath)) return;
  try {
    folderWatcher = fs.watch(folderPath, { recursive: true }, (_eventType, filename) => {
      if (!filename) return;
      const parts = filename.split(/[\\/]/);
      if (parts.some((p) => IGNORED_DIRS.has(p) || p.startsWith('.'))) return;
      if (watchDebounceTimer) clearTimeout(watchDebounceTimer);
      watchDebounceTimer = setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('fs:folder-changed', folderPath);
        }
      }, 350);
    });
  } catch (err) {
    console.warn('fs.watch not supported or failed:', err.message);
  }
}

async function scanDirectoryTree(dirPath, depth = 0, maxDepth = 5) {
  if (depth > maxDepth) return [];
  let entries;
  try {
    entries = await fsp.readdir(dirPath, { withFileTypes: true });
  } catch (_) {
    return [];
  }

  const dirs = [];
  const files = [];

  for (const entry of entries) {
    const name = entry.name;
    if (name.startsWith('.')) continue;
    const fullPath = path.join(dirPath, name);

    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(name) || name.endsWith('.assets')) continue;
      const children = await scanDirectoryTree(fullPath, depth + 1, maxDepth);
      dirs.push({
        name,
        path: fullPath,
        type: 'directory',
        children
      });
    } else if (entry.isFile()) {
      const ext = path.extname(name).toLowerCase();
      if (!MD_EXTENSIONS.has(ext)) continue;
      try {
        const stat = await fsp.stat(fullPath);
        let snippet = '';
        if (stat.size > 0 && stat.size < 1024 * 1024 * 2) {
          const fd = await fsp.open(fullPath, 'r');
          const buf = Buffer.alloc(Math.min(512, stat.size));
          const { bytesRead } = await fd.read(buf, 0, buf.length, 0);
          await fd.close();
          snippet = buf
            .subarray(0, bytesRead)
            .toString('utf-8')
            .replace(/^---[\s\S]*?---/, '')
            .replace(/[#>*`~\[\]()!|-]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 90);
        }
        files.push({
          name,
          path: fullPath,
          type: 'file',
          size: stat.size,
          mtimeMs: stat.mtimeMs,
          snippet
        });
      } catch (_) {}
    }
  }

  dirs.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
  files.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
  return [...dirs, ...files];
}

async function collectMarkdownFiles(dirPath, list = [], depth = 0) {
  if (depth > 5 || list.length > 500) return list;
  let entries;
  try {
    entries = await fsp.readdir(dirPath, { withFileTypes: true });
  } catch (_) {
    return list;
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name) || entry.name.endsWith('.assets')) continue;
      await collectMarkdownFiles(full, list, depth + 1);
    } else if (entry.isFile() && MD_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      list.push(full);
    }
  }
  return list;
}

// IPC 注册
function registerIpcHandlers() {
  // 窗口控制
  ipcMain.handle('window:minimize', () => mainWindow?.minimize());
  ipcMain.handle('window:toggle-maximize', () => {
    if (!mainWindow) return false;
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
      return false;
    } else {
      mainWindow.maximize();
      return true;
    }
  });
  ipcMain.handle('window:toggle-fullscreen', () => {
    if (!mainWindow) return false;
    const next = !mainWindow.isFullScreen();
    mainWindow.setFullScreen(next);
    return next;
  });
  ipcMain.handle('window:is-maximized', () => mainWindow?.isMaximized() ?? false);
  ipcMain.handle('window:force-close', () => mainWindow?.destroy());
  ipcMain.handle('window:set-title', (_e, title) => mainWindow?.setTitle(title));

  // 启动上下文与配置
  ipcMain.handle('app:get-init-state', async () => {
    const cfg = loadConfig();
    const startupTarget = extractStartupTarget(process.argv);
    const samplesDir = ensureSamplesFolder();

    let initialFolder = cfg.lastFolder && fs.existsSync(cfg.lastFolder) ? cfg.lastFolder : null;
    let initialFile = cfg.lastFile && fs.existsSync(cfg.lastFile) ? cfg.lastFile : null;

    if (startupTarget) {
      if (startupTarget.type === 'file') {
        initialFile = startupTarget.path;
        initialFolder = path.dirname(startupTarget.path);
      } else if (startupTarget.type === 'folder') {
        initialFolder = startupTarget.path;
        initialFile = null;
      }
    }

    // 首次启动默认打开内置示例目录与第一篇欢迎指南
    if (!initialFile && !initialFolder && fs.existsSync(samplesDir)) {
      initialFolder = samplesDir;
      const sampleFiles = fs
        .readdirSync(samplesDir)
        .filter((f) => f.endsWith('.md'))
        .sort();
      if (sampleFiles.length > 0) {
        initialFile = path.join(samplesDir, sampleFiles[0]);
      }
    }

    return {
      config: cfg,
      initialFile,
      initialFolder,
      samplesDir,
      platform: process.platform
    };
  });

  ipcMain.handle('config:save', (_e, partial) => saveConfig(partial));
  ipcMain.handle('config:clear-recent', () =>
    saveConfig({ recentFiles: [], recentFolders: [] })
  );

  // 文件对话框与读写
  ipcMain.handle('dialog:open-file', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: '打开 Markdown 文档',
      properties: ['openFile'],
      filters: [
        { name: 'Markdown 及同系文档', extensions: MD_DIALOG_EXTS },
        { name: '所有文件', extensions: ['*'] }
      ]
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0];
  });

  ipcMain.handle('dialog:open-folder', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: '打开文件夹',
      properties: ['openDirectory']
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0];
  });

  ipcMain.handle('dialog:open-image', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: '选择本地图片',
      properties: ['openFile'],
      filters: [
        { name: '图片文件', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp'] }
      ]
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0];
  });

  ipcMain.handle('dialog:confirm-unsaved', async (_e, fileName) => {
    const res = await dialog.showMessageBox(mainWindow, {
      type: 'question',
      buttons: ['保存', '不保存', '取消'],
      defaultId: 0,
      cancelId: 2,
      title: 'TyporaMD',
      message: `是否保存对“${fileName || '未命名.md'}”的更改？`,
      detail: '如果不保存，您所做的更改将会丢失。'
    });
    // 0: save, 1: discard, 2: cancel
    return res.response;
  });

  ipcMain.handle('fs:read-file', async (_e, filePath) => {
    const resolved = path.resolve(filePath);
    const content = await fsp.readFile(resolved, 'utf-8');
    const stat = await fsp.stat(resolved);
    addRecentFile(resolved);
    return {
      path: resolved,
      name: path.basename(resolved),
      dir: path.dirname(resolved),
      content,
      mtimeMs: stat.mtimeMs
    };
  });

  ipcMain.handle('fs:write-file', async (_e, { filePath, content }) => {
    let targetPath = filePath;
    if (!targetPath) {
      const res = await dialog.showSaveDialog(mainWindow, {
        title: '保存 Markdown 文档',
        defaultPath: '未命名.md',
        filters: [{ name: 'Markdown 文档', extensions: ['md', 'markdown'] }]
      });
      if (res.canceled || !res.filePath) return null;
      targetPath = res.filePath;
    }
    const resolved = path.resolve(targetPath);
    await fsp.mkdir(path.dirname(resolved), { recursive: true });
    await fsp.writeFile(resolved, content, 'utf-8');
    addRecentFile(resolved);
    return {
      path: resolved,
      name: path.basename(resolved),
      dir: path.dirname(resolved)
    };
  });

  ipcMain.handle('fs:save-as', async (_e, { defaultName, content }) => {
    const res = await dialog.showSaveDialog(mainWindow, {
      title: '另存为',
      defaultPath: defaultName || '未命名.md',
      filters: [
        { name: 'Markdown 文档 (*.md)', extensions: ['md', 'markdown', 'mdown', 'mkdn', 'mkd', 'mmd'] },
        { name: '扩展 Markdown (*.mdx; *.rmd; *.qmd)', extensions: ['mdx', 'rmd', 'qmd'] },
        { name: '纯文本 (*.txt)', extensions: ['txt'] }
      ]
    });
    if (res.canceled || !res.filePath) return null;
    const resolved = path.resolve(res.filePath);
    await fsp.writeFile(resolved, content, 'utf-8');
    addRecentFile(resolved);
    return {
      path: resolved,
      name: path.basename(resolved),
      dir: path.dirname(resolved)
    };
  });

  ipcMain.handle('fs:read-dir-tree', async (_e, folderPath) => {
    const resolved = path.resolve(folderPath);
    const tree = await scanDirectoryTree(resolved);
    addRecentFolder(resolved);
    startWatchingFolder(resolved);
    return {
      rootPath: resolved,
      rootName: path.basename(resolved),
      tree
    };
  });

  ipcMain.handle('fs:create-item', async (_e, { parentDir, name, isDirectory }) => {
    const target = path.join(parentDir, name);
    if (fs.existsSync(target)) {
      throw new Error('同名文件或文件夹已存在');
    }
    if (isDirectory) {
      await fsp.mkdir(target, { recursive: true });
    } else {
      const finalPath = path.extname(target) ? target : `${target}.md`;
      if (fs.existsSync(finalPath)) {
        throw new Error('同名文件已存在');
      }
      await fsp.writeFile(finalPath, `# ${path.basename(finalPath, path.extname(finalPath))}\n\n`, 'utf-8');
      return finalPath;
    }
    return target;
  });

  ipcMain.handle('fs:rename-item', async (_e, { oldPath, newName }) => {
    const dir = path.dirname(oldPath);
    const newPath = path.join(dir, newName);
    if (oldPath.toLowerCase() !== newPath.toLowerCase() && fs.existsSync(newPath)) {
      throw new Error('目标名称已存在');
    }
    await fsp.rename(oldPath, newPath);
    return newPath;
  });

  ipcMain.handle('fs:trash-item', async (_e, targetPath) => {
    await shell.trashItem(path.resolve(targetPath));
    return true;
  });

  // 文件夹内全文搜索
  ipcMain.handle('fs:search-in-folder', async (_e, { folderPath, query, caseSensitive }) => {
    if (!folderPath || !query || !query.trim()) return [];
    const files = await collectMarkdownFiles(path.resolve(folderPath));
    const results = [];
    const needle = caseSensitive ? query : query.toLowerCase();

    for (const filePath of files) {
      try {
        const stat = await fsp.stat(filePath);
        if (stat.size > 1024 * 1024 * 5) continue;
        const content = await fsp.readFile(filePath, 'utf-8');
        const lines = content.split(/\r?\n/);
        const matches = [];
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          const hay = caseSensitive ? line : line.toLowerCase();
          const idx = hay.indexOf(needle);
          if (idx !== -1) {
            matches.push({
              line: i + 1,
              column: idx + 1,
              text: line.trim().slice(0, 140)
            });
            if (matches.length >= 25) break;
          }
        }
        if (matches.length > 0) {
          results.push({
            path: filePath,
            name: path.basename(filePath),
            relativePath: path.relative(folderPath, filePath),
            matches
          });
        }
      } catch (_) {}
      if (results.length >= 100) break;
    }
    return results;
  });

  // 粘贴截图自动保存到同级 assets 文件夹并返回相对路径
  ipcMain.handle('fs:save-pasted-image', async (_e, { currentFilePath, base64Data, ext = 'png' }) => {
    const baseDir = currentFilePath
      ? path.dirname(currentFilePath)
      : path.join(app.getPath('temp'), 'typora-md-assets');
    const assetsDir = path.join(baseDir, 'assets');
    await fsp.mkdir(assetsDir, { recursive: true });
    const stamp = new Date()
      .toISOString()
      .replace(/[-:T.Z]/g, '')
      .slice(0, 14);
    const rand = Math.random().toString(36).slice(2, 6);
    const fileName = `image-${stamp}-${rand}.${ext}`;
    const fullPath = path.join(assetsDir, fileName);
    const cleanBase64 = base64Data.replace(/^data:image\/\w+;base64,/, '');
    await fsp.writeFile(fullPath, Buffer.from(cleanBase64, 'base64'));
    return {
      fullPath,
      relativePath: currentFilePath ? `./assets/${fileName}` : fullPath
    };
  });

  // 解析相对路径为本地绝对路径与 typora-asset:// URL
  ipcMain.handle('fs:resolve-asset-url', (_e, { rawSrc, baseDir }) => {
    if (!rawSrc) return '';
    if (/^(https?:|data:|typora-asset:|blob:)/i.test(rawSrc)) return rawSrc;
    try {
      let absPath = rawSrc;
      if (rawSrc.startsWith('file://')) {
        absPath = decodeURIComponent(rawSrc.replace(/^file:\/\/\/?/, ''));
      } else if (!path.isAbsolute(rawSrc) && baseDir) {
        absPath = path.resolve(baseDir, decodeURIComponent(rawSrc));
      }
      return `typora-asset://local/?path=${encodeURIComponent(absPath)}`;
    } catch (_) {
      return rawSrc;
    }
  });

  // 系统 Shell 能力
  ipcMain.handle('shell:show-in-folder', (_e, targetPath) => {
    if (targetPath && fs.existsSync(targetPath)) {
      shell.showItemInFolder(path.resolve(targetPath));
    }
  });

  ipcMain.handle('shell:open-external', (_e, url) => {
    if (url && /^https?:\/\//i.test(url)) {
      shell.openExternal(url);
    }
  });

  ipcMain.handle('shell:open-default-apps-settings', () => {
    shell.openExternal('ms-settings:defaultapps?registeredAppUser=TyporaMD');
  });

  // 导出高清 PDF（使用隐藏打印窗口完整渲染多页矢量 PDF，不含 UI 顶栏/侧栏）
  ipcMain.handle('export:pdf', async (_e, { defaultName, htmlDocument }) => {
    const res = await dialog.showSaveDialog(mainWindow, {
      title: '导出为 PDF',
      defaultPath: (defaultName || '文档').replace(MD_STRIP_RE, '') + '.pdf',
      filters: [{ name: 'PDF 文档 (*.pdf)', extensions: ['pdf'] }]
    });
    if (res.canceled || !res.filePath) return null;

    const tempHtmlPath = path.join(app.getPath('temp'), `typoramd-print-${Date.now()}.html`);
    await fsp.writeFile(tempHtmlPath, htmlDocument, 'utf-8');

    const printWin = new BrowserWindow({
      show: false,
      paintWhenInitiallyHidden: true,
      width: 900,
      height: 1200,
      webPreferences: {
        contextIsolation: true,
        sandbox: false,
        backgroundThrottling: false
      }
    });

    try {
      await printWin.loadFile(tempHtmlPath);
      await new Promise((r) => setTimeout(r, 450));
      const pdfBuffer = await printWin.webContents.printToPDF({
        printBackground: true,
        pageSize: 'A4',
        margins: { top: 0.55, bottom: 0.55, left: 0.55, right: 0.55 }
      });
      await fsp.writeFile(res.filePath, pdfBuffer);
      shell.showItemInFolder(res.filePath);
      return res.filePath;
    } finally {
      printWin.destroy();
      fsp.unlink(tempHtmlPath).catch(() => {});
    }
  });

  // 导出独立 HTML
  ipcMain.handle('export:html', async (_e, { defaultName, htmlDocument }) => {
    const res = await dialog.showSaveDialog(mainWindow, {
      title: '导出为 HTML',
      defaultPath: (defaultName || '文档').replace(MD_STRIP_RE, '') + '.html',
      filters: [{ name: 'HTML 网页 (*.html)', extensions: ['html'] }]
    });
    if (res.canceled || !res.filePath) return null;
    await fsp.writeFile(res.filePath, htmlDocument, 'utf-8');
    shell.showItemInFolder(res.filePath);
    return res.filePath;
  });

  // 导出标准 Microsoft Word (.docx)
  ipcMain.handle('export:select-docx-path', async (_e, defaultName) => {
    const res = await dialog.showSaveDialog(mainWindow, {
      title: '导出为 Word (.docx)',
      defaultPath: (defaultName || '文档').replace(MD_STRIP_RE, '') + '.docx',
      filters: [{ name: 'Word 文档 (*.docx)', extensions: ['docx'] }]
    });
    if (res.canceled || !res.filePath) return null;
    return res.filePath;
  });

  ipcMain.handle('export:write-docx', async (_e, { targetPath, bytes, reveal = true }) => {
    if (!targetPath || !bytes) return null;
    const resolved = path.resolve(targetPath);
    await fsp.mkdir(path.dirname(resolved), { recursive: true });
    await fsp.writeFile(resolved, Buffer.from(bytes));
    if (reveal) {
      shell.showItemInFolder(resolved);
    }
    return resolved;
  });
}

app.whenReady().then(() => {
  // 处理自定义本地图片资源协议
  protocol.handle('typora-asset', (request) => {
    try {
      const u = new URL(request.url);
      const targetPath = u.searchParams.get('path');
      if (!targetPath || !fs.existsSync(targetPath)) {
        return new Response('Not Found', { status: 404 });
      }
      return net.fetch(pathToFileURL(targetPath).toString());
    } catch (err) {
      return new Response('Invalid Path', { status: 400 });
    }
  });

  registerIpcHandlers();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
