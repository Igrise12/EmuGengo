// window.platform for the renderer: exactly the Platform interface in app/src/contracts.ts.
const { contextBridge, ipcRenderer } = require('electron');

const call = (name) => (...args) => ipcRenderer.invoke(`platform:${name}`, ...args);

contextBridge.exposeInMainWorld('platform', {
  listRoms: call('listRoms'),
  romSize: call('romSize'),
  readRom: call('readRom'),
  readSave: call('readSave'),
  writeSave: call('writeSave'),
  openGamesFolder: call('openGamesFolder'),
  openYomitanSettings: call('openYomitanSettings'),
  ...(process.argv.includes('--app-dev') && { saveTestFrame: call('saveTestFrame') }),
});
