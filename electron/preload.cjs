const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('rpm', {
  isDesktop: true,
  win: {
    minimize: () => ipcRenderer.send('win:minimize'),
    toggleMaximize: () => ipcRenderer.send('win:toggleMaximize'),
    close: () => ipcRenderer.send('win:close'),
    isMaximized: () => ipcRenderer.invoke('win:isMaximized'),
    onMaximized: (cb) => {
      const h = (_e, v) => cb(v);
      ipcRenderer.on('win:maximized', h);
      return () => ipcRenderer.removeListener('win:maximized', h);
    },
  },
  vanilla: {
    releases: () => ipcRenderer.invoke('vanilla:releases'),
    ensure: (id) => ipcRenderer.invoke('vanilla:ensure', id),
    versions: () => ipcRenderer.invoke('vanilla:versions'),
    list: (version) => ipcRenderer.invoke('vanilla:list', version),
    read: (version, rel) => ipcRenderer.invoke('vanilla:read', version, rel),
    readSound: (version, rel) => ipcRenderer.invoke('vanilla:readSound', version, rel),
    openFolder: () => ipcRenderer.invoke('vanilla:openFolder'),
    onProgress: (cb) => {
      const h = (_e, p) => cb(p);
      ipcRenderer.on('vanilla:progress', h);
      return () => ipcRenderer.removeListener('vanilla:progress', h);
    },
  },
  saveZip: (name, bytes, title) => ipcRenderer.invoke('file:saveZip', name, bytes, title),
});
