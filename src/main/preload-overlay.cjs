const { contextBridge, ipcRenderer } = require('electron');

const inbound = new Set(['config', 'frame', 'crumbs', 'happening']);
const outbound = new Set(['ready', 'press', 'release', 'menu', 'visible']);

contextBridge.exposeInMainWorld('goose', {
  on(channel, listener) {
    if (inbound.has(channel)) ipcRenderer.on(`overlay:${channel}`, (_event, data) => listener(data));
  },
  send(channel, data) {
    if (outbound.has(channel)) ipcRenderer.send(`overlay:${channel}`, data);
  },
});
