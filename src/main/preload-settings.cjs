const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('goose', {
  load: () => ipcRenderer.invoke('settings:load'),
  update: (patch) => ipcRenderer.invoke('settings:update', patch),
  addPicture: () => ipcRenderer.invoke('settings:add-picture'),
  removePicture: (id) => ipcRenderer.invoke('settings:remove-picture', id),
  openAtLogin: (on) => ipcRenderer.invoke('settings:open-at-login', on),
  throwBread: () => ipcRenderer.invoke('settings:bread'),
  onChange: (listener) => ipcRenderer.on('settings:changed', (_event, data) => listener(data)),
});
