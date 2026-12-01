// Página do SIAGE: cada extensão roda num "mundo" separado (como no Chrome) e só enxerga esta ponte.
const { contextBridge, ipcRenderer } = require("electron");
const MUNDOS = { notas: 1001, presenca: 1002, registro: 1003 };
for (const [id, mundo] of Object.entries(MUNDOS)) {
  contextBridge.exposeInIsolatedWorld(mundo, "__ponte", {
    st: (area, op, arg) => ipcRenderer.invoke("ponte-st", id, area, op, arg),
    msg: (m) => ipcRenderer.invoke("ponte-msg", id, m),
    api: () => ipcRenderer.invoke("ponte-api"),
  });
}
