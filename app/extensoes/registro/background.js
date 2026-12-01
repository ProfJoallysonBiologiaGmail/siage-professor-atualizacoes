// Permite que o motor (runner.js) leia a senha guardada só na memória (storage.session).
function liberarSessao() {
  chrome.storage.session.setAccessLevel({ accessLevel: "TRUSTED_AND_UNTRUSTED_CONTEXTS" });
}
chrome.runtime.onInstalled.addListener(liberarSessao);
chrome.runtime.onStartup.addListener(liberarSessao);
liberarSessao();

// A janela da extensão abre no painel lateral do Chrome: fica aberta ao mudar o tamanho da janela ou clicar na página.
// Clicar no ícone abre o painel; clicar de novo fecha.
const paineis = new Map(); // windowId -> conexão com o painel aberto
chrome.runtime.onConnect.addListener((porta) => {
  if (!porta.name.startsWith("painel:")) return;
  const janela = +porta.name.slice(7);
  paineis.set(janela, porta);
  porta.onDisconnect.addListener(() => { if (paineis.get(janela) === porta) paineis.delete(janela); });
});
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});
chrome.action.onClicked.addListener((aba) => {
  const porta = paineis.get(aba.windowId);
  if (porta) { porta.postMessage("fechar"); return; }
  chrome.sidePanel.open({ windowId: aba.windowId });
});
