const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('typoraAPI', {
  // 窗口控制
  minimize: () => ipcRenderer.invoke('window:minimize'),
  toggleMaximize: () => ipcRenderer.invoke('window:toggle-maximize'),
  toggleFullscreen: () => ipcRenderer.invoke('window:toggle-fullscreen'),
  isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
  forceClose: () => ipcRenderer.invoke('window:force-close'),
  setWindowTitle: (title) => ipcRenderer.invoke('window:set-title', title),

  // 初始化与配置
  getInitState: () => ipcRenderer.invoke('app:get-init-state'),
  saveConfig: (partial) => ipcRenderer.invoke('config:save', partial),
  clearRecent: () => ipcRenderer.invoke('config:clear-recent'),

  // 对话框
  openFileDialog: () => ipcRenderer.invoke('dialog:open-file'),
  openFolderDialog: () => ipcRenderer.invoke('dialog:open-folder'),
  openImageDialog: () => ipcRenderer.invoke('dialog:open-image'),
  confirmUnsaved: (fileName) => ipcRenderer.invoke('dialog:confirm-unsaved', fileName),

  // 文件系统
  readFile: (filePath) => ipcRenderer.invoke('fs:read-file', filePath),
  writeFile: (filePath, content) => ipcRenderer.invoke('fs:write-file', { filePath, content }),
  saveAs: (defaultName, content) => ipcRenderer.invoke('fs:save-as', { defaultName, content }),
  readDirTree: (folderPath) => ipcRenderer.invoke('fs:read-dir-tree', folderPath),
  createItem: (parentDir, name, isDirectory) =>
    ipcRenderer.invoke('fs:create-item', { parentDir, name, isDirectory }),
  renameItem: (oldPath, newName) =>
    ipcRenderer.invoke('fs:rename-item', { oldPath, newName }),
  trashItem: (targetPath) => ipcRenderer.invoke('fs:trash-item', targetPath),
  searchInFolder: (folderPath, query, caseSensitive) =>
    ipcRenderer.invoke('fs:search-in-folder', { folderPath, query, caseSensitive }),
  savePastedImage: (currentFilePath, base64Data, ext) =>
    ipcRenderer.invoke('fs:save-pasted-image', { currentFilePath, base64Data, ext }),
  resolveAssetUrl: (rawSrc, baseDir) =>
    ipcRenderer.invoke('fs:resolve-asset-url', { rawSrc, baseDir }),

  // 获取拖拽文件的真实本地路径（兼容 Electron 32+ webUtils）
  getPathForFile: (file) => {
    try {
      return webUtils && webUtils.getPathForFile ? webUtils.getPathForFile(file) : file.path;
    } catch (_) {
      return file?.path || '';
    }
  },

  // 系统与导出
  showInFolder: (targetPath) => ipcRenderer.invoke('shell:show-in-folder', targetPath),
  openExternal: (url) => ipcRenderer.invoke('shell:open-external', url),
  openDefaultAppsSettings: () => ipcRenderer.invoke('shell:open-default-apps-settings'),
  exportPDF: (defaultName, htmlDocument) =>
    ipcRenderer.invoke('export:pdf', { defaultName, htmlDocument }),
  exportHTML: (defaultName, htmlDocument) =>
    ipcRenderer.invoke('export:html', { defaultName, htmlDocument }),
  selectExportDocxPath: (defaultName) =>
    ipcRenderer.invoke('export:select-docx-path', defaultName),
  writeDocxFile: (targetPath, bytes, reveal = true) =>
    ipcRenderer.invoke('export:write-docx', { targetPath, bytes, reveal }),

  // 事件订阅
  onMaximizedChanged: (cb) => ipcRenderer.on('window:maximized-changed', (_e, val) => cb(val)),
  onFullscreenChanged: (cb) => ipcRenderer.on('window:fullscreen-changed', (_e, val) => cb(val)),
  onFolderChanged: (cb) => ipcRenderer.on('fs:folder-changed', (_e, folder) => cb(folder)),
  onOpenExternalTarget: (cb) =>
    ipcRenderer.on('app:open-external-target', (_e, target) => cb(target))
});
