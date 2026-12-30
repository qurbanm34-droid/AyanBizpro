const {contextBridge, ipcRenderer} = require('electron');

const folderLabel = 'IPKbizpro-Data';

contextBridge.exposeInMainWorld('ipkNativeBridge', {
  platform: 'electron',
  folderLabel,
  writeDataFile: (filename, content) => ipcRenderer.invoke('ipk:write-data', filename, content),
  readDataFile: (filename) => ipcRenderer.invoke('ipk:read-data', filename),
});
