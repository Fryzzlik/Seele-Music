// Мост между страницей Seele и приложением: трей управляет плеером, плеер сообщает, что играет.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('seeleDesktop', {
  // Команды из трея: 'toggle' | 'next' | 'previous'
  onCommand: callback => ipcRenderer.on('seele-command', (event, name) => callback(String(name))),
  setState: state => ipcRenderer.send('seele-state', state),
  discordSettings: settings => ipcRenderer.invoke('seele-discord-settings', settings),
  setProfile: (account, language) => ipcRenderer.send('seele-profile', { account, language }),
  // Для экранов «Заставка» и «Нет связи»
  screen: action => ipcRenderer.send('seele-screen', String(action)),
  info: () => ipcRenderer.invoke('seele-info'),
  prepareAudio: track => ipcRenderer.invoke('seele-prepare-audio',track),
  prepareNextAudio: track => ipcRenderer.invoke('seele-prepare-audio',track,'next'),
  refreshAudio: track => ipcRenderer.invoke('seele-prepare-audio',track,'refresh'),
  fallbackAudio: track => ipcRenderer.invoke('seele-prepare-audio',track,'file'),
  activateAudio: track => ipcRenderer.send('seele-activate-audio',track),
  warmAudio: track => ipcRenderer.send('seele-warm-audio',track)
});
