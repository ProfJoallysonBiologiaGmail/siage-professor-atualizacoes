// 3.0.0 (professor, 01/12): atualização automática, sem precisar receber .rar novo.
// 1) Extensões (Notas, Frequência, Registro): pacote assinado no repositório público do GitHub. Ao abrir, o aplicativo
//    confere se há pacote mais novo; se houver, baixa, confere a assinatura e passa a usar. Sem reinstalar.
// 2) Aplicativo: electron-updater lê as Releases do GitHub, baixa em segundo plano e pergunta "Atualizar agora?".
// Nada do professor sai do computador: só são BAIXADOS arquivos públicos (sem login, senha, CPF ou alunos).
const { app, net } = require("electron");
const path = require("path");
const fs = require("fs");
const zlib = require("zlib");
const crypto = require("crypto");

const REPO = "ProfJoallysonBiologiaGmail/siage-professor-atualizacoes";
const URL_PACOTE = process.env.SIAGE_URL_PACOTE || `https://raw.githubusercontent.com/${REPO}/main/extensoes/`;
// Só pacotes assinados com a chave do projeto são aceitos (a chave privada nunca vai para o GitHub)
const CHAVE_PUBLICA = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAD6UNsMbw3u5BtWTDmmVxNDN8p+rg4xslGEFOlOA0AD0=
-----END PUBLIC KEY-----`;
const IDS = ["notas", "presenca", "registro"];

const pastaBase = () => path.join(app.getPath("userData"), "extensoes-atualizadas");
const arqAtual = () => path.join(pastaBase(), "atual.json");
const embutida = () => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, "extensoes", "pacote.json"), "utf8")); } catch (e) { return { pacote: 0 }; } };

function novaVersao(a, b) { // a > b ("3.0.1" > "3.0.0")
  const pa = String(a).split(".").map(Number), pb = String(b).split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  return false;
}
const completo = (pasta) => IDS.every((id) => fs.existsSync(path.join(pasta, id, "manifest.json")));

// Pasta das extensões a usar nesta abertura: a baixada (se for mais nova que a que veio no instalador) ou a embutida
function pastaExtensoes(log) {
  const padrao = path.join(__dirname, "extensoes");
  try {
    const a = JSON.parse(fs.readFileSync(arqAtual(), "utf8"));
    const pasta = path.join(pastaBase(), `pacote-${a.pacote}`);
    if (a.pacote > embutida().pacote && !novaVersao(a.appMinimo || "0.0.0", app.getVersion()) && completo(pasta)) {
      log(`extensões: usando o pacote ${a.pacote} baixado (${IDS.map((id) => `${id} ${a.versoes[id]}`).join(", ")})`);
      return pasta;
    }
  } catch (e) {}
  return padrao;
}

// 3.0.4 (professor 01/12): "tem pacote novo?" vai pela API do GitHub, que responde sem cópia guardada (a mudança
// aparece na hora). Se a API recusar (limite de 60 consultas por hora na mesma internet), usa o endereço de sempre.
const URL_API_PACOTE = `https://api.github.com/repos/${REPO}/contents/extensoes/pacote.json?ref=main`;
async function lerInfoPacote() {
  if (!process.env.SIAGE_URL_PACOTE) {
    try {
      const r = await net.fetch(URL_API_PACOTE, { cache: "no-store", headers: { Accept: "application/vnd.github.raw+json", "User-Agent": "SIAGE-Professor" } });
      if (r.ok) return await r.text();
    } catch (e) {}
  }
  return baixar(URL_PACOTE + "pacote.json", true);
}

async function baixar(url, comoTexto) {
  const r = await net.fetch(url + (url.includes("?") ? "&" : "?") + "t=" + Date.now(), { cache: "no-store" });
  if (!r.ok) throw new Error(`HTTP ${r.status} em ${url}`);
  return comoTexto ? r.text() : Buffer.from(await r.arrayBuffer());
}

// Baixa o pacote novo (se houver). Devolve o número do pacote instalado agora, ou 0 se não havia nada novo.
async function atualizarExtensoes(log) {
  const info = JSON.parse(await lerInfoPacote());
  const assinado = Buffer.from(JSON.stringify({ ...info, assinatura: undefined }));
  if (!crypto.verify(null, assinado, CHAVE_PUBLICA, Buffer.from(info.assinatura || "", "base64"))) throw new Error("assinatura do pacote não confere");
  let atual = embutida().pacote;
  try { atual = Math.max(atual, JSON.parse(fs.readFileSync(arqAtual(), "utf8")).pacote); } catch (e) {}
  if (!(info.pacote > atual)) return 0;
  if (novaVersao(info.appMinimo || "0.0.0", app.getVersion())) { log(`extensões: pacote ${info.pacote} pede o aplicativo ${info.appMinimo}`); return 0; }
  const gz = await baixar(URL_PACOTE + info.arquivo);
  if (crypto.createHash("sha256").update(gz).digest("hex") !== info.sha256) throw new Error("arquivo do pacote corrompido");
  const arquivos = JSON.parse(zlib.gunzipSync(gz).toString("utf8"));
  const destino = path.join(pastaBase(), `pacote-${info.pacote}`), tmp = destino + ".baixando";
  fs.rmSync(tmp, { recursive: true, force: true });
  for (const [rel, b64] of Object.entries(arquivos)) {
    const arq = path.normalize(path.join(tmp, rel));
    if (!arq.startsWith(tmp + path.sep) || !IDS.includes(rel.split("/")[0])) throw new Error("caminho inválido no pacote");
    fs.mkdirSync(path.dirname(arq), { recursive: true });
    fs.writeFileSync(arq, Buffer.from(b64, "base64"));
  }
  if (!completo(tmp)) throw new Error("pacote incompleto");
  fs.rmSync(destino, { recursive: true, force: true });
  fs.renameSync(tmp, destino);
  fs.writeFileSync(arqAtual(), JSON.stringify({ pacote: info.pacote, versoes: info.versoes, appMinimo: info.appMinimo }));
  // Guarda só o pacote novo e o anterior
  for (const d of fs.readdirSync(pastaBase())) {
    const n = Number((d.match(/^pacote-(\d+)$/) || [])[1]);
    if (n && n < info.pacote - 1) fs.rmSync(path.join(pastaBase(), d), { recursive: true, force: true });
  }
  log(`extensões: pacote ${info.pacote} baixado (${IDS.map((id) => `${id} ${info.versoes[id]}`).join(", ")})`);
  return info.pacote;
}

// Ao abrir: espera no máximo alguns segundos pelo pacote novo; se demorar, termina em segundo plano e vale na próxima vez.
async function extensoesAoAbrir(log, espera = 5000) {
  const tarefa = atualizarExtensoes(log).catch((e) => { log("extensões: não foi possível conferir atualização: " + e.message); return 0; });
  await Promise.race([tarefa, new Promise((r) => setTimeout(r, espera))]);
  return tarefa;
}

// ---------- Aplicativo (instalador novo) ----------
function iniciarAtualizadorApp(log, avisar) {
  if (!app.isPackaged) return null;
  if (process.platform === "darwin") return iniciarAvisoMac(log, avisar);
  if (process.platform !== "win32") return null;
  let autoUpdater;
  try { ({ autoUpdater } = require("electron-updater")); } catch (e) { log("atualizador indisponível: " + e.message); return null; }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true; // se o professor só fechar o aplicativo, instala ao fechar
  autoUpdater.logger = { info: () => {}, warn: (m) => log("atualizador: " + m), error: (m) => log("atualizador: " + m), debug: () => {} };
  autoUpdater.on("update-downloaded", (i) => { log(`aplicativo: versão ${i.version} baixada`); avisar({ tipo: "app", versao: i.version }); });
  autoUpdater.on("error", (e) => log("atualizador: " + (e && e.message)));
  const conferir = () => autoUpdater.checkForUpdates().catch((e) => log("atualizador: " + e.message));
  setTimeout(conferir, 15000);
  setInterval(conferir, 4 * 60 * 60 * 1000);
  // 3.0.2: instalador visível (só a tela "Atualizando", sem cliques; ele mesmo abre o aplicativo no fim)
  return { instalar: () => autoUpdater.quitAndInstall(false, false) };
}

// Mac sem assinatura paga da Apple: o aplicativo não pode se reinstalar sozinho. Só confere se há versão nova
// e avisa; o botão abre a página de download no navegador. (As extensões se atualizam sozinhas normalmente.)
function iniciarAvisoMac(log, avisar) {
  let autoUpdater;
  try { ({ autoUpdater } = require("electron-updater")); } catch (e) { log("atualizador indisponível: " + e.message); return null; }
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.logger = { info: () => {}, warn: () => {}, error: (m) => log("atualizador: " + m), debug: () => {} };
  autoUpdater.on("update-available", (i) => { log(`aplicativo: versão ${i.version} disponível (Mac)`); avisar({ tipo: "mac", versao: i.version }); });
  autoUpdater.on("error", (e) => log("atualizador: " + (e && e.message)));
  const conferir = () => autoUpdater.checkForUpdates().catch((e) => log("atualizador: " + e.message));
  setTimeout(conferir, 15000);
  setInterval(conferir, 4 * 60 * 60 * 1000);
  return { instalar: () => require("electron").shell.openExternal(`https://github.com/${REPO}/releases/latest`) };
}

module.exports = { pastaExtensoes, extensoesAoAbrir, atualizarExtensoes, iniciarAtualizadorApp };
