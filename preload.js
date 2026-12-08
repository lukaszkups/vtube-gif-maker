const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  openImage: () => ipcRenderer.invoke('dialog:openImage'),
  chooseFolder: () => ipcRenderer.invoke('dialog:chooseFolder'),
  saveGif: (defaultName) => ipcRenderer.invoke('dialog:saveGif', defaultName),
  extractFromSheet: (filePath, options) =>
    ipcRenderer.invoke('sprites:extractFromSheet', { filePath, options }),
  recropFromSheet: (payload) => ipcRenderer.invoke('sprites:recropFromSheet', payload),
  previewCutout: (payload) => ipcRenderer.invoke('sprites:previewCutout', payload),
  previewCutoutFrames: (payload) => ipcRenderer.invoke('sprites:previewCutoutFrames', payload),
  exportStaticGifs: (payload) => ipcRenderer.invoke('export:staticGifs', payload),
  exportAnimatedGifs: (payload) => ipcRenderer.invoke('export:animatedGifs', payload),
});
