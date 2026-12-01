const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("app", {
  estado: () => ipcRenderer.invoke("app-estado"),
  entrar: (l, tela) => ipcRenderer.invoke("app-entrar", l, tela),
  credenciais: () => ipcRenderer.invoke("app-credenciais"),
  sair: (tela) => ipcRenderer.invoke("app-sair", tela),
  siageId: (wcId) => ipcRenderer.invoke("app-siage-id", wcId),
  painelId: (id, wcId) => ipcRenderer.invoke("app-painel-id", id, wcId),
  painelSiage: (id) => ipcRenderer.invoke("app-painel-siage", id),
  parar: (id) => ipcRenderer.invoke("app-parar", id),
  mostrarArquivo: (p) => ipcRenderer.invoke("app-mostrar-arquivo", p),
  apiSiage: () => ipcRenderer.invoke("app-api-siage"),
  log: (txt) => ipcRenderer.send("app-log", txt),
  aoResumo: (f) => ipcRenderer.on("resumo", (_e, r) => f(r)),
  aoBaixar: (f) => ipcRenderer.on("baixado", (_e, d) => f(d)),
  atualizacao: () => ipcRenderer.invoke("app-atualizacao"),
  atualizar: () => ipcRenderer.invoke("app-atualizar"),
  aoAtualizacao: (f) => ipcRenderer.on("atualizacao", (_e, a) => f(a)),
});
