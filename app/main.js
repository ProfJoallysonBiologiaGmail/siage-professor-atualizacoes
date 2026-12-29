// SIAGE Professor: aplicativo que abre o SIAGE e roda as três extensões (Notas, Frequência, Registro de aulas)
// sem o Chrome. As extensões vêm sem alteração na pasta extensoes/; este arquivo imita a parte do Chrome que elas usam
// (chrome.storage, chrome.tabs, chrome.scripting, chrome.runtime).
const { app, BrowserWindow, ipcMain, session, safeStorage, protocol, net, shell, webContents, Menu } = require("electron");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const { pathToFileURL } = require("url");

const SIAGE_URL = "https://professor.see.pb.gov.br/";
const TESTE = process.env.SIAGE_TESTE_DIR || ""; // só nos testes: serve páginas salvas no lugar do SIAGE de verdade
const EXTENSOES = {
  notas: { mundo: 1001, painel: "siage-notas-painel" },
  presenca: { mundo: 1002, painel: "siage-fila-painel" },
  registro: { mundo: 1003, painel: "siage-registro-painel" },
};
let PASTA_EXT = path.join(__dirname, "extensoes"); // 3.0.0: pode ser a pasta do pacote baixado (atualizacao.js)
const atualizacao = require("./atualizacao");

// Sites que podem abrir dentro do aplicativo. Qualquer outro abre no navegador normal.
function permitido(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return false;
    return u.hostname === "professor.see.pb.gov.br" || u.hostname.endsWith(".pb.gov.br") || u.hostname === "pb.gov.br"
      || u.hostname === "acesso.gov.br" || u.hostname.endsWith(".acesso.gov.br");
  } catch (e) { return false; }
}

protocol.registerSchemesAsPrivileged([
  { scheme: "ext", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);
if (!app.requestSingleInstanceLock()) app.quit();

let janela = null;
let siage = null; // webContents da página do SIAGE
const paineis = {}; // id da extensão -> webContents da tela da ferramenta

// ---------- Login guardado no cofre do Windows/Mac ----------
const arqLogin = () => path.join(app.getPath("userData"), "login.dat");
let login = null; // { usuario, senha, lembrar }
function lerLogin() {
  try {
    if (!safeStorage.isEncryptionAvailable()) return null;
    return JSON.parse(safeStorage.decryptString(fs.readFileSync(arqLogin())));
  } catch (e) { return null; }
}
function gravarLogin(l) {
  login = l;
  try { fs.rmSync(arqLogin(), { force: true }); } catch (e) {}
  if (l && l.lembrar && safeStorage.isEncryptionAvailable()) fs.writeFileSync(arqLogin(), safeStorage.encryptString(JSON.stringify(l)));
}

// ---------- chrome.storage de cada extensão ----------
const local = {}, sessao = {}, timers = {};
const arqLocal = (id) => path.join(app.getPath("userData"), `extensao-${id}.json`);
function carregarStorage() {
  for (const id of Object.keys(EXTENSOES)) {
    try { local[id] = JSON.parse(fs.readFileSync(arqLocal(id), "utf8")); } catch (e) { local[id] = {}; }
    sessao[id] = {};
  }
  pararTrabalhos();
}
// Fechar o aplicativo encerra o trabalho: nada continua sozinho na próxima vez que ele abrir (professor, 19/10)
function pararTrabalhos() {
  for (const id of Object.keys(EXTENSOES)) {
    const job = local[id] && local[id].job;
    if (job && job.status === "rodando") {
      job.status = "parado";
      clearTimeout(timers[id]);
      try { fs.writeFileSync(arqLocal(id), JSON.stringify(local[id])); } catch (e) {}
    }
  }
}
function salvarLocal(id) {
  clearTimeout(timers[id]);
  timers[id] = setTimeout(() => { try { fs.writeFileSync(arqLocal(id), JSON.stringify(local[id])); } catch (e) {} }, 150);
}
const copia = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
function storage(id, area, op, arg) {
  const s = area === "session" ? sessao[id] : local[id];
  if (op === "get") {
    if (arg === null || arg === undefined) return copia(s);
    if (typeof arg === "string") arg = [arg];
    const r = {};
    if (Array.isArray(arg)) { for (const k of arg) if (k in s) r[k] = copia(s[k]); }
    else for (const [k, padrao] of Object.entries(arg)) r[k] = k in s ? copia(s[k]) : padrao;
    // A senha do SIAGE nunca "some" para as ferramentas: se a extensão já apagou a dela, vale a guardada no aplicativo
    // e é sempre a da conta que está no aplicativo agora (nunca a de quem entrou antes)
    if (area === "session" && login && login.senha && (Array.isArray(arg) ? arg.includes("senha") : arg && "senha" in arg)) r.senha = login.senha;
    return r;
  }
  const mud = {};
  if (op === "set") {
    for (const [k, v] of Object.entries(arg || {})) { mud[k] = { oldValue: copia(s[k]), newValue: copia(v) }; s[k] = copia(v); }
  } else if (op === "remove") {
    for (const k of typeof arg === "string" ? [arg] : arg || []) if (k in s) { mud[k] = { oldValue: s[k] }; delete s[k]; }
  } else if (op === "clear") {
    for (const k of Object.keys(s)) { mud[k] = { oldValue: s[k] }; delete s[k]; }
  }
  if (area !== "session") salvarLocal(id);
  if (Object.keys(mud).length) avisarMudanca(id, mud, area === "session" ? "session" : "local");
  return undefined;
}
function avisarMudanca(id, mud, area) {
  if (id === "registro" && area === "local" && mud.planilhaGerada && mud.planilhaGerada.newValue) anotarGerada(mud.planilhaGerada.newValue);
  const p = paineis[id];
  if (p && !p.isDestroyed()) p.send("storage-mudou", mud, area);
  if (siage && !siage.isDestroyed())
    siage.executeJavaScriptInIsolatedWorld(EXTENSOES[id].mundo, [{ code: `window.__mudou && window.__mudou(${JSON.stringify(mud)}, ${JSON.stringify(area)})` }]).catch(() => {});
  if (area === "local" && (mud.job || mud.registrados)) atualizarResumo(id, local[id].job, mud.registrados && mud.registrados.newValue);
}

// ---------- Resumo da tela de início (último bimestre / última aula) ----------
const arqResumo = () => path.join(app.getPath("userData"), "resumo.json");
let resumo = {};
// Cada aula registrada pelas ferramentas fica guardada na hora (não só no fim do trabalho), por turma·componente:
// resumo.presenca/registro.turmas[chave] = última aula; resumo.notas.turmas[chave] = maior bimestre lançado.
// A tela inicial é montada só com esses dados (professor, 19/10). Frequência 6.0.9 também guarda "registrados".
const normR = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s*-\s.*$/, "").replace(/\s+/g, " ").trim().toLowerCase();
const chaveR = (turma, comp) => normR(turma) + "|" + normR(comp);
function atualizarResumo(id, job, registrados) {
  const r = (resumo[id] = resumo[id] && resumo[id].turmas ? resumo[id] : { turmas: {} });
  let mudou = false;
  const pôr = (chave, valor) => { if (chave && valor && (!r.turmas[chave] || valor > r.turmas[chave])) { r.turmas[chave] = valor; mudou = true; } };
  if (registrados) for (const [k, d] of Object.entries(registrados)) { const [t, c] = k.split("|"); pôr(chaveR(t, c), d); }
  for (const g of (job && Array.isArray(job.grupos) ? job.grupos : [])) {
    if (!g.turma) continue;
    const chave = chaveR(g.turma, g.componente);
    if (id === "notas") {
      if ((job.modo === "lancar" || !job.modo) && g.estado === "ok" && g.bimestre) pôr(chave, Number(g.bimestre));
      continue;
    }
    for (const a of g.aulas || []) if (a.estado === "ok") pôr(chave, a.data);
    pôr(chave, g.ultimo || g.ultimoNoSiage);
  }
  if (mudou) {
    r.em = Date.now();
    try { fs.writeFileSync(arqResumo(), JSON.stringify(resumo)); } catch (e) {}
    if (janela) janela.webContents.send("resumo", resumo);
  }
}

// ---------- Scripts das extensões dentro da página do SIAGE ----------
const manifestos = {};
function arquivoExt(id, rel) { return fs.readFileSync(path.join(PASTA_EXT, id, rel), "utf8"); }
function scriptsDoConteudo(id) {
  return manifestos[id].content_scripts.flatMap((c) => c.js);
}
// Imita o chrome.* que um content script enxerga. A ponte (__ponte) vem do preload-siage.js.
function codigoChrome(id) {
  return `
  if (!window.__chromeExt) {
    const P = window.__ponte, ouvintes = [], mudancas = [];
    const comCb = (p, cb) => { if (typeof cb === "function") { p.then((r) => cb(r)); return; } return p; };
    const area = (a) => ({
      get: (k, cb) => typeof k === "function" ? comCb(P.st(a, "get", null), k) : comCb(P.st(a, "get", k === undefined ? null : k), cb),
      set: (o, cb) => comCb(P.st(a, "set", o), cb),
      remove: (k, cb) => comCb(P.st(a, "remove", k), cb),
      clear: (cb) => comCb(P.st(a, "clear"), cb),
      setAccessLevel: async () => {},
    });
    window.__chromeExt = {
      runtime: {
        id: ${JSON.stringify(id)},
        getManifest: () => (${JSON.stringify(manifestos[id])}),
        getURL: (p) => "ext://${id}/" + String(p).replace(/^\\//, ""),
        onMessage: { addListener: (f) => ouvintes.push(f), removeListener: (f) => { const i = ouvintes.indexOf(f); if (i >= 0) ouvintes.splice(i, 1); }, hasListener: (f) => ouvintes.includes(f) },
        sendMessage: (m, cb) => comCb(P.msg(m), cb),
      },
      storage: { local: area("local"), session: area("session"),
        onChanged: { addListener: (f) => mudancas.push(f), removeListener: (f) => { const i = mudancas.indexOf(f); if (i >= 0) mudancas.splice(i, 1); } } },
    };
    window.__entregar = (msg) => new Promise((res) => {
      if (!ouvintes.length) return res({ semReceptor: true });
      let esperar = false, feito = false;
      const responder = (r) => { if (!feito) { feito = true; res({ r }); } };
      for (const f of ouvintes.slice()) { try { if (f(msg, { id: ${JSON.stringify(id)} }, responder) === true) esperar = true; } catch (e) {} }
      if (!esperar && !feito) { feito = true; res({ r: undefined }); }
    });
    window.__mudou = (mud, a) => mudancas.forEach((f) => { try { f(mud, a); } catch (e) {} });
  }`;
}
async function injetar(id, arquivos) {
  if (!siage || siage.isDestroyed()) return;
  const corpo = arquivos.map((a) => arquivoExt(id, a)).join("\n;\n");
  const code = `${codigoChrome(id)}\n;(function (chrome) {\n${corpo}\n}).call(window, window.__chromeExt);`;
  await siage.executeJavaScriptInIsolatedWorld(EXTENSOES[id].mundo, [{ code }]);
}
function abaSiage() {
  const url = siage && !siage.isDestroyed() ? siage.getURL() : "";
  return { id: 1, windowId: 1, index: 0, active: true, url, status: siage && siage.isLoading() ? "loading" : "complete", title: siage ? siage.getTitle() : "" };
}

// Outra ferramenta trabalhando agora na página do SIAGE (o painel dela apareceu nesta sessão)
const NOME_FERRAMENTA = { notas: "notas", presenca: "frequência", registro: "registro de aulas" };
function outraTrabalhando(id) {
  return Object.keys(EXTENSOES).find((o) => o !== id && ultimoPainel[o] && local[o] && local[o].job && local[o].job.status === "rodando");
}

// Pedidos chrome.tabs / chrome.scripting vindos da tela da ferramenta
ipcMain.handle("chrome", async (e, id, api, op, a) => {
  if (!EXTENSOES[id] || !e.sender.getURL().startsWith(`ext://${id}/`)) throw new Error("extensão desconhecida");
  if (api === "storage") return storage(id, a.area, op, a.arg);
  // Mudar de página ou ler a listagem no meio do trabalho de outra ferramenta faria ela se perder
  const outra = (api === "tabs" && op === "update") || (api === "scripting" && op === "executeScript" && !a.files) ? outraTrabalhando(id) : null;
  if (outra) throw new Error(`a ${NOME_FERRAMENTA[outra]} está sendo registrada no SIAGE agora. Espere terminar (ou clique em Parar nela) e tente de novo.`);
  if (api === "tabs") {
    if (op === "query" || op === "get") return op === "query" ? [abaSiage()] : abaSiage();
    if (op === "update") { if (a.props && a.props.url && permitido(a.props.url)) siage.loadURL(a.props.url); return abaSiage(); }
    if (op === "sendMessage") {
      const r = await siage.executeJavaScriptInIsolatedWorld(EXTENSOES[id].mundo,
        [{ code: `window.__entregar ? window.__entregar(${JSON.stringify(a.msg)}) : ({ semReceptor: true })` }]);
      if (!r || r.semReceptor) throw new Error("Could not establish connection. Receiving end does not exist.");
      return r.r;
    }
  }
  if (api === "scripting" && op === "executeScript") {
    if (a.files) { await injetar(id, a.files); return a.files.map(() => ({ result: undefined })); }
    const code = `${codigoChrome(id)}\n;(function (chrome) { return (${a.func}).apply(null, ${JSON.stringify(a.args || [])}); }).call(window, window.__chromeExt);`;
    const result = await siage.executeJavaScriptInIsolatedWorld(EXTENSOES[id].mundo, [{ code }]);
    return [{ result: copia(result) }];
  }
  throw new Error(`chrome.${api}.${op} não existe no aplicativo`);
});
ipcMain.on("ext-senha", (e) => { e.returnValue = login && /^ext:\/\//.test(e.sender.getURL()) ? login.senha : ""; });

// Mensagens dos scripts da página (chrome.runtime.sendMessage) vão para a tela da ferramenta
// Leitura rápida das ferramentas (JSON do SIAGE): só a página do SIAGE pede, e só para LER
ipcMain.handle("ponte-api", (e) => (e.sender === siage ? { ...apiSiage } : null));
ipcMain.handle("ponte-st", (e, id, area, op, arg) => { if (e.sender !== siage) throw new Error("origem"); return storage(id, area, op, arg); });
ipcMain.handle("ponte-msg", async (e, id, msg) => {
  if (e.sender !== siage) throw new Error("origem");
  const p = paineis[id];
  if (!p || p.isDestroyed()) return undefined;
  return p.executeJavaScript(`window.__entregar ? window.__entregar(${JSON.stringify(msg)}) : undefined`).catch(() => undefined);
});


// ---------- Planejamento anual do Registro de aulas: fica guardado no aplicativo ----------
const pastaPlan = () => path.join(app.getPath("userData"), "planejamento");
const arqPlanInfo = () => path.join(pastaPlan(), "info.json");
function lerPlanInfo() { try { return JSON.parse(fs.readFileSync(arqPlanInfo(), "utf8")); } catch (e) { return {}; } }
function gravarPlanInfo(i) { fs.mkdirSync(pastaPlan(), { recursive: true }); fs.writeFileSync(arqPlanInfo(), JSON.stringify(i)); }
function anotarGerada(g) {
  const m = /(\d+) aulas em (\d+) abas/.exec(g.resumo || "");
  gravarPlanInfo({ ...lerPlanInfo(), gerada: { em: Date.now(), aulas: m ? +m[1] : null, turmas: m ? +m[2] : null } });
}
const doRegistro = (e) => /^ext:\/\/registro\//.test(e.sender.getURL());
// 05/11 (professor): horários escolhidos para disciplinas do SIAGE que não estão no horário da escola.
// Valem para a frequência e para o registro de aulas; ficam guardados com os dados da frequência (vão junto ao Sair).
ipcMain.handle("horarios", (e, op, obj) => {
  if (!/^ext:\/\//.test(e.sender.getURL())) throw new Error("origem");
  if (op === "salvar") return storage("presenca", "local", "set", { horariosEscolhidos: obj || {} });
  return copia((local.presenca || {}).horariosEscolhidos || {});
});
ipcMain.handle("plan-ler", (e) => {
  if (!doRegistro(e)) return null;
  const i = lerPlanInfo();
  let dados = null;
  if (i.arquivo) { try { dados = fs.readFileSync(path.join(pastaPlan(), i.arquivo)); } catch (x) { delete i.arquivo; } }
  return { gerada: i.gerada || null, plano: dados ? { nome: i.nome, salvo: i.salvo, dados } : null };
});
ipcMain.handle("plan-salvar", (e, nome, dados) => {
  if (!doRegistro(e)) return false;
  const i = lerPlanInfo();
  fs.mkdirSync(pastaPlan(), { recursive: true });
  const ext = /\.xls$/i.test(nome) ? ".xls" : ".xlsx";
  if (i.arquivo) { try { fs.unlinkSync(path.join(pastaPlan(), i.arquivo)); } catch (x) {} }
  // guarda com o nome original (sem caminho) para "Abrir planilha" mostrar o nome certo
  const arquivo = (String(nome).replace(/[\\/:*?"<>|]/g, "_").replace(/\.xlsx?$/i, "").slice(0, 120) || "planejamento") + ext;
  fs.writeFileSync(path.join(pastaPlan(), arquivo), Buffer.from(dados));
  const novo = { ...i, arquivo, nome: String(nome), salvo: Date.now() };
  gravarPlanInfo(novo);
  return { nome: novo.nome, salvo: novo.salvo };
});
// Botão "Remover planilha": apaga o planejamento guardado (o "Gerada em" continua)
ipcMain.handle("plan-remover", (e) => {
  if (!doRegistro(e)) return false;
  const i = lerPlanInfo();
  if (i.arquivo) { try { fs.unlinkSync(path.join(pastaPlan(), i.arquivo)); } catch (x) {} }
  delete i.arquivo; delete i.nome; delete i.salvo;
  gravarPlanInfo(i);
  return true;
});
ipcMain.handle("plan-abrir", (e) => {
  if (!doRegistro(e)) return;
  const i = lerPlanInfo();
  if (i.arquivo) shell.openPath(path.join(pastaPlan(), i.arquivo));
});

// ---------- Pedidos da tela do aplicativo ----------
ipcMain.handle("app-estado", () => ({
  login: login ? { usuario: login.usuario, lembrar: login.lembrar } : null,
  resumo, versao: require("./package.json").version, siageUrl: SIAGE_URL,
  versoes: Object.fromEntries(Object.keys(EXTENSOES).map((id) => [id, manifestos[id].version])),
}));
// Leitura rápida (JSON do SIAGE): a identificação que a página do SIAGE manda ao servidor dela.
// Fica só na memória, nunca em arquivo, e some ao Sair. Só é usada para LER.
const apiSiage = {};
const comAutorizacao = new Set(); // pedidos ao servidor do SIAGE que levaram a identificação da sessão
ipcMain.handle("app-api-siage", (e) => (e.sender === janela.webContents ? { ...apiSiage } : null));
// ---------- Dados guardados de cada professor (20/10, professor) ----------
// Ao Sair (ou quando outra pessoa entra), os dados das ferramentas, as planilhas e os registros do aplicativo
// vão para uma pasta só desse professor. Quando ele entra de novo, voltam. A senha e a sessão do SIAGE não ficam.
const idConta = (u) => crypto.createHash("sha256").update(String(u || "").replace(/\D/g, "") || String(u || "")).digest("hex").slice(0, 16);
const pastaConta = (u) => path.join(app.getPath("userData"), "contas", idConta(u));
function guardarConta(u, telaLocal) {
  if (!u) return;
  const dest = pastaConta(u);
  try {
    fs.rmSync(dest, { recursive: true, force: true });
    fs.mkdirSync(dest, { recursive: true });
    for (const id of Object.keys(EXTENSOES)) {
      const dados = { ...(local[id] || {}) };
      for (const k of Object.keys(dados)) if (/senha/i.test(k)) delete dados[k];
      if (dados.job && dados.job.status === "rodando") dados.job.status = "parado";
      fs.writeFileSync(path.join(dest, `extensao-${id}.json`), JSON.stringify(dados));
    }
    fs.writeFileSync(path.join(dest, "resumo.json"), JSON.stringify(resumo || {}));
    if (fs.existsSync(pastaPlan())) fs.cpSync(pastaPlan(), path.join(dest, "planejamento"), { recursive: true });
    fs.writeFileSync(path.join(dest, "tela.json"), JSON.stringify(telaLocal || {}));
  } catch (e) {}
}
// Devolve os dados guardados deste professor (se houver) e apaga a cópia guardada
function voltarConta(u) {
  const orig = pastaConta(u);
  if (!u || !fs.existsSync(orig)) return null;
  let tela = null;
  try {
    for (const id of Object.keys(EXTENSOES)) {
      try { local[id] = JSON.parse(fs.readFileSync(path.join(orig, `extensao-${id}.json`), "utf8")); } catch (e) { local[id] = {}; }
      fs.writeFileSync(arqLocal(id), JSON.stringify(local[id]));
    }
    try { resumo = JSON.parse(fs.readFileSync(path.join(orig, "resumo.json"), "utf8")); } catch (e) { resumo = {}; }
    fs.writeFileSync(arqResumo(), JSON.stringify(resumo));
    if (fs.existsSync(path.join(orig, "planejamento"))) fs.cpSync(path.join(orig, "planejamento"), pastaPlan(), { recursive: true });
    try { tela = JSON.parse(fs.readFileSync(path.join(orig, "tela.json"), "utf8")); } catch (e) { tela = {}; }
    fs.rmSync(orig, { recursive: true, force: true });
  } catch (e) {}
  if (janela) janela.webContents.send("resumo", resumo);
  return tela;
}
// Apaga tudo o que o aplicativo guardou desta conta (Sair, ou outra pessoa entrando) e para as ferramentas
async function apagarDados() {
  // As ferramentas trabalham dentro da página do SIAGE: sair dela para tudo na hora
  if (siage && !siage.isDestroyed()) { try { siage.stop(); await siage.loadURL("about:blank"); } catch (e) {} }
  for (const wc of Object.values(paineis)) { try { if (!wc.isDestroyed()) wc.loadURL("about:blank"); } catch (e) {} }
  for (const id of Object.keys(EXTENSOES)) {
    clearTimeout(timers[id]);
    local[id] = {}; sessao[id] = {}; delete ultimoPainel[id];
    try { fs.rmSync(arqLocal(id), { force: true }); } catch (e) {}
  }
  resumo = {};
  for (const k of Object.keys(apiSiage)) delete apiSiage[k];
  try { fs.rmSync(arqResumo(), { force: true }); } catch (e) {}
  try { fs.rmSync(pastaPlan(), { recursive: true, force: true }); } catch (e) {}
  await session.fromPartition("persist:siage").clearStorageData();
}
ipcMain.handle("app-entrar", async (e, l, telaLocal) => {
  const usuario = String(l.usuario || "").replace(/\D/g, "") || String(l.usuario || "");
  const anterior = login && (String(login.usuario).replace(/\D/g, "") || login.usuario);
  const outraConta = !!anterior && anterior !== usuario;
  // outra pessoa: os dados de quem estava vão para a pasta dele e saem da tela (senha e sessão do SIAGE são apagadas)
  if (outraConta) { guardarConta(anterior, telaLocal); await apagarDados(); }
  const restaurado = voltarConta(usuario);
  for (const id of Object.keys(EXTENSOES)) delete sessao[id].senha; // a senha das ferramentas passa a ser a nova
  gravarLogin({ usuario: String(l.usuario || ""), senha: String(l.senha || ""), lembrar: !!l.lembrar });
  return { outraConta, restaurado };
});
ipcMain.handle("app-credenciais", (e) => {
  // Só a tela do aplicativo pede, para preencher o login do SIAGE
  if (!janela || e.sender !== janela.webContents) return null;
  return login ? { usuario: login.usuario, senha: login.senha } : null;
});
ipcMain.handle("app-sair", async (e, telaLocal) => {
  if (login) guardarConta(login.usuario, telaLocal);
  gravarLogin(null);
  await apagarDados(); // para os trabalhos em andamento e apaga senha, dados das ferramentas e sessão do SIAGE
  return true;
});
ipcMain.handle("app-siage-id", (e, wcId) => {
  const wc = webContents.fromId(wcId);
  if (wc && wc.getType() === "webview" && permitido(wc.getURL() || SIAGE_URL)) {
    siage = wc; prepararSiage(wc);
    if (!wc.isLoading() && permitido(wc.getURL())) for (const id of Object.keys(EXTENSOES)) injetar(id, scriptsDoConteudo(id)).catch(() => {});
  }
  return true;
});
ipcMain.handle("app-painel-id", (e, id, wcId) => { const wc = webContents.fromId(wcId); if (wc && EXTENSOES[id]) paineis[id] = wc; return true; });
// Diário do aplicativo: só neste computador (pasta de dados do aplicativo), sem senhas
ipcMain.on("app-log", (e, txt) => {
  if (!janela || e.sender !== janela.webContents) return;
  diario(txt);
});
function diario(txt) {
  try {
    const arq = path.join(app.getPath("userData"), "diario.txt");
    if (fs.existsSync(arq) && fs.statSync(arq).size > 300000) fs.renameSync(arq, arq + ".antigo");
    fs.appendFileSync(arq, `${new Date().toLocaleString("pt-BR")}  ${String(txt).slice(0, 2000)}\n`);
  } catch (err) {}
}

// ---------- Atualização automática (3.0.0) ----------
let atualizadorApp = null, avisoAtualizacao = null;
function avisarAtualizacao(a) {
  if (avisoAtualizacao && avisoAtualizacao.tipo !== "extensoes" && a.tipo === "extensoes") return; // o aviso do aplicativo vale mais
  avisoAtualizacao = a;
  if (janela) janela.webContents.send("atualizacao", a);
}
const trabalhando = () => Object.keys(EXTENSOES).some((id) => local[id] && local[id].job && local[id].job.status === "rodando");
ipcMain.handle("app-atualizacao", () => avisoAtualizacao);
ipcMain.handle("app-atualizar", (e) => {
  if (!janela || e.sender !== janela.webContents || !avisoAtualizacao) return false;
  if (avisoAtualizacao.tipo !== "mac" && trabalhando()) return "trabalhando";
  pararTrabalhos();
  if (avisoAtualizacao.tipo === "mac" && atualizadorApp) { atualizadorApp.instalar(); return "aberto"; } // Mac: só abre o download
  if (avisoAtualizacao.tipo === "app" && atualizadorApp) { setImmediate(() => atualizadorApp.instalar()); return true; }
  app.relaunch(); app.quit(); return true;
});
ipcMain.handle("app-mostrar-arquivo", (e, p) => { if (p && fs.existsSync(p)) shell.showItemInFolder(p); });
// Enquanto a página do SIAGE recarrega entre uma aula e outra, o painel some por instantes:
// se o trabalho continua rodando, vale o último painel visto (não pisca a tela vazia)
const ultimoPainel = {};
ipcMain.handle("app-painel-siage", async (e, id) => {
  if (!siage || siage.isDestroyed() || !EXTENSOES[id]) return null;
  const html = await siage.executeJavaScript(`(() => { const p = document.getElementById(${JSON.stringify(EXTENSOES[id].painel)}); return p ? p.innerHTML : null; })()`).catch(() => null);
  if (html) { ultimoPainel[id] = html; return html; }
  const job = local[id] && local[id].job;
  return job && job.status === "rodando" ? ultimoPainel[id] || null : null;
});
ipcMain.handle("app-parar", async (e, id) => {
  if (!siage || !EXTENSOES[id]) return;
  // Igual a clicar em "Parar" no painel da página do SIAGE: a própria ferramenta para e redesenha
  // o painel na hora ("Parando depois da aula atual…"). Sem o painel, para pelo armazenamento.
  const clicou = await siage.executeJavaScript(`(() => {
    const p = document.getElementById(${JSON.stringify(EXTENSOES[id].painel)});
    const b = p && [...p.querySelectorAll("button")].find((x) => /^\\s*Parar\\s*$/.test(x.textContent));
    if (b) b.click();
    return !!b;
  })()`).catch(() => false);
  if (clicou) return;
  const job = copia(local[id].job);
  if (job && job.status === "rodando") { job.status = "parado"; storage(id, "local", "set", { job }); }
});

function prepararSiage(wc) {
  if (wc.__preparado) return;
  wc.__preparado = true;
  wc.on("dom-ready", async () => {
    if (!permitido(wc.getURL())) return;
    for (const id of Object.keys(EXTENSOES)) {
      try { await injetar(id, scriptsDoConteudo(id)); } catch (err) { console.error("injetar", id, err.message); }
    }
  });
}

// ---------- Segurança das páginas ----------
app.on("web-contents-created", (_e, wc) => {
  wc.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) {
      if (wc.getType() === "webview" && permitido(url)) { wc.loadURL(url); return { action: "deny" }; }
      shell.openExternal(url);
    }
    return { action: "deny" };
  });
  wc.on("will-navigate", (ev, url) => {
    if (wc.getType() !== "webview") { if (!url.startsWith("file:")) ev.preventDefault(); return; }
    if (url.startsWith("ext://")) return;
    if (!permitido(url)) { ev.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); }
  });
  wc.on("will-attach-webview", (ev, prefs, params) => {
    // O preload é sempre escolhido aqui, pelo endereço: a página não escolhe
    const src = params.src || "";
    delete prefs.preloadURL;
    prefs.nodeIntegration = false;
    prefs.nodeIntegrationInSubFrames = false;
    prefs.webSecurity = true;
    prefs.sandbox = true;
    prefs.backgroundThrottling = false; // o SIAGE trabalha escondido: não pode ficar lento
    if (/^ext:\/\/(notas|presenca|registro)\/popup\.html$/.test(src)) {
      prefs.preload = path.join(__dirname, "preload-ext.js");
      prefs.contextIsolation = false; // a tela da extensão precisa enxergar o chrome.* que o preload cria
    } else if (permitido(src)) {
      prefs.preload = path.join(__dirname, "preload-siage.js");
      prefs.contextIsolation = true;
    } else ev.preventDefault();
  });
});

// Planilhas e arquivos baixados: abre a janela "Salvar como" (começa na pasta Downloads)
function prepararDownloads(ses) {
  ses.on("will-download", (_e, item) => {
    const nome = item.getFilename().replace(/[\\/:*?"<>|]/g, "_") || "arquivo";
    const ext = path.extname(nome).replace(".", "");
    if (TESTE) item.setSavePath(path.join(app.getPath("downloads"), nome)); // testes: sem janela
    else item.setSaveDialogOptions({
      title: "Salvar arquivo", defaultPath: path.join(app.getPath("downloads"), nome), buttonLabel: "Salvar",
      filters: ext ? [{ name: ext === "xlsx" || ext === "xlsm" ? "Planilha do Excel" : ext.toUpperCase(), extensions: [ext] }, { name: "Todos os arquivos", extensions: ["*"] }] : [],
    });
    item.once("done", (_ev, estado) => {
      const destino = item.getSavePath();
      // 29/12 (professor): a planilha foi feita pelo próprio aplicativo. Sem a marca "veio da internet" do Windows,
      // o Excel não bloqueia as macros dos botões; o professor só clica em "Habilitar Conteúdo".
      if (estado === "completed" && process.platform === "win32" && /\.(xlsm|xlsx)$/i.test(destino || "")) {
        const tirarMarca = () => fs.unlink(destino + ":Zone.Identifier", () => {});
        tirarMarca(); setTimeout(tirarMarca, 1500); setTimeout(tirarMarca, 5000);
      }
      if (janela && estado !== "cancelled") janela.webContents.send("baixado", { estado, caminho: destino, nome: path.basename(destino || nome) });
    });
  });
}

function servirExtensoes(ses) {
  ses.protocol.handle("ext", (req) => {
    const u = new URL(req.url);
    const id = u.hostname;
    if (!EXTENSOES[id]) return new Response("não encontrado", { status: 404 });
    const rel = decodeURIComponent(u.pathname).replace(/^\/+/, "");
    if (rel === "__app.css") return net.fetch(pathToFileURL(path.join(__dirname, "ui", "extensao.css")).href);
    const arq = path.normalize(path.join(PASTA_EXT, id, rel));
    if (!arq.startsWith(path.join(PASTA_EXT, id) + path.sep) || !fs.existsSync(arq)) return new Response("não encontrado", { status: 404 });
    return net.fetch(pathToFileURL(arq).href);
  });
}

// Testes: as páginas salvas do SIAGE fazem o papel do site
function servirTeste(ses) {
  if (!TESTE) return;
  ses.protocol.handle("https", (req) => {
    const u = new URL(req.url);
    if (u.hostname !== "professor.see.pb.gov.br") return new Response("", { status: 404 });
    let rel = u.pathname === "/" ? "index.html" : u.pathname.replace(/^\/+/, "").replace(/turma\/[0-9a-f-]{36}/, "turma/ID");
    let arq = path.join(TESTE, rel);
    if (!fs.existsSync(arq) || fs.statSync(arq).isDirectory()) arq = path.join(TESTE, rel.replace(/\/$/, "") + ".html");
    if (!fs.existsSync(arq)) arq = path.join(TESTE, "index.html");
    return net.fetch(pathToFileURL(arq).href, { bypassCustomProtocolHandlers: true });
  });
}

function criarJanela() {
  janela = new BrowserWindow({
    width: 1280, height: 820, minWidth: 1000, minHeight: 680,
    title: "SIAGE Professor", backgroundColor: "#faf9f6", show: false,
    icon: path.join(__dirname, "build", "icon.png"),
    webPreferences: { preload: path.join(__dirname, "preload-app.js"), contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: true, backgroundThrottling: false },
  });
  janela.once("ready-to-show", () => janela.show());
  janela.loadFile(path.join(__dirname, "ui", "index.html"));
  janela.on("closed", () => { janela = null; });
}

// 21/10 (professor): com o aplicativo atrás de outras janelas ou minimizado, o Windows/Chromium deixava o SIAGE "dormindo"
// (temporizadores e desenho da página em câmera lenta) e o registro só andava ao voltar para o aplicativo.
app.commandLine.appendSwitch("disable-renderer-backgrounding");
app.commandLine.appendSwitch("disable-background-timer-throttling");
app.commandLine.appendSwitch("disable-backgrounding-occluded-windows");
app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion");
app.whenReady().then(async () => {
  // Extensões: pacote mais novo do GitHub (espera no máximo 5 s; se não der, segue com o que já tem)
  if (!TESTE || process.env.SIAGE_URL_PACOTE) await atualizacao.extensoesAoAbrir(diario);
  PASTA_EXT = atualizacao.pastaExtensoes(diario);
  try { for (const id of Object.keys(EXTENSOES)) manifestos[id] = JSON.parse(arquivoExt(id, "manifest.json")); }
  catch (e) { // pacote baixado com problema: volta para as extensões que vieram no instalador
    diario("extensões: pacote baixado com problema, usando as do instalador: " + e.message);
    PASTA_EXT = path.join(__dirname, "extensoes");
    for (const id of Object.keys(EXTENSOES)) manifestos[id] = JSON.parse(arquivoExt(id, "manifest.json"));
  }
  carregarStorage();
  try { resumo = JSON.parse(fs.readFileSync(arqResumo(), "utf8")); } catch (e) { resumo = {}; }
  // O que já foi registrado antes desta versão também alimenta a tela inicial
  for (const id of Object.keys(EXTENSOES)) atualizarResumo(id, local[id].job, local[id].registrados);
  login = lerLogin();
  servirExtensoes(session.defaultSession);
  const sesSiage = session.fromPartition("persist:siage");
  servirTeste(sesSiage);
  prepararDownloads(session.defaultSession);
  prepararDownloads(sesSiage);
  sesSiage.webRequest.onBeforeSendHeaders({ urls: ["https://api.esaber-professor.see.pb.gov.br/*"] }, (d, cb) => {
    const h = d.requestHeaders || {};
    const aut = h.Authorization || h.authorization;
    if (aut) { apiSiage.autorizacao = aut; comAutorizacao.add(d.id); }
    try {
      for (const [k, v] of new URL(d.url).searchParams) {
        if (/^anoLetivoId$/i.test(k) && v) apiSiage.ano = v;
        if (/^profissionalMatriculaId$/i.test(k) && v) apiSiage.matricula = v;
      }
    } catch (e) {}
    cb({ requestHeaders: h });
  });
  // Modo anotar (versão de teste, professor 20/10): quando a página do SIAGE SALVA algo (frequência, nota, aula),
  // copia o pedido que ela mesma manda ao servidor para envios-siage.txt. Não muda nem envia nada; senhas são apagadas.
  const pedidos = {}, lidos = new Set();
  const esconderSenha = (t) => String(t).replace(/("[^"]*(senha|pass|pwd)[^"]*"\s*:\s*)"[^"]*"/gi, '$1"***"').replace(/((senha|pass|pwd)[^=&]*=)[^&]*/gi, "$1***");
  sesSiage.webRequest.onBeforeRequest({ urls: ["https://api.esaber-professor.see.pb.gov.br/*"] }, (d, cb) => {
    try {
      // Leituras (GET): só o endereço, uma vez cada, para saber de onde vêm alunos, avaliações e códigos da turma
      if (/^GET$/i.test(d.method)) { const chave = d.url.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, "<id>"); if (!lidos.has(chave)) { lidos.add(chave); pedidos[d.id] = { em: Date.now(), metodo: "GET", url: d.url, corpo: "" }; } }
      else if (!/^(OPTIONS|HEAD)$/i.test(d.method) && !/\/usuario\/login/i.test(d.url)) { // o login não interessa
        const corpo = (d.uploadData || []).map((u) => (u.bytes ? u.bytes.toString("utf8") : "")).join("");
        pedidos[d.id] = { em: Date.now(), metodo: d.method, url: d.url, corpo: esconderSenha(corpo).slice(0, 20000) };
      }
    } catch (e) {}
    cb({});
  });
  const anotarEnvio = (d, resultado) => {
    const p = pedidos[d.id];
    if (!p) return;
    delete pedidos[d.id];
    try {
      const arq = path.join(app.getPath("userData"), "envios-siage.txt");
      if (fs.existsSync(arq) && fs.statSync(arq).size > 2000000) fs.renameSync(arq, arq + ".antigo");
      fs.appendFileSync(arq, `${new Date(p.em).toLocaleString("pt-BR")}  ${p.metodo} ${p.url}  → ${resultado}\n${p.corpo}\n\n`);
    } catch (e) {}
  };
  sesSiage.webRequest.onCompleted({ urls: ["https://api.esaber-professor.see.pb.gov.br/*"] }, (d) => {
    // 3.0.1: o servidor do SIAGE aceitou (200) ou recusou (401/403) a sessão. A tela inicial só abre com a sessão aceita.
    if (comAutorizacao.delete(d.id)) {
      if (d.statusCode >= 200 && d.statusCode < 300) apiSiage.okEm = Date.now();
      else if (d.statusCode === 401 || d.statusCode === 403) apiSiage.okEm = 0;
    }
    anotarEnvio(d, d.statusCode);
  });
  sesSiage.webRequest.onErrorOccurred({ urls: ["https://api.esaber-professor.see.pb.gov.br/*"] }, (d) => anotarEnvio(d, d.error));
  // O SIAGE não precisa de câmera, microfone, localização etc.
  for (const s of [session.defaultSession, sesSiage]) s.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  if (process.platform !== "darwin") Menu.setApplicationMenu(null);
  criarJanela();
  atualizadorApp = atualizacao.iniciarAtualizadorApp(diario, avisarAtualizacao);
  // Com o aplicativo aberto o dia todo: confere as extensões de novo a cada 4 horas e avisa para reiniciar
  if (!TESTE) setInterval(() => atualizacao.atualizarExtensoes(diario)
    .then((n) => { if (n) avisarAtualizacao({ tipo: "extensoes" }); })
    .catch((e) => diario("extensões: " + e.message)), 4 * 60 * 60 * 1000);
});
app.on("second-instance", () => { if (janela) { if (janela.isMinimized()) janela.restore(); janela.focus(); } });
app.on("before-quit", pararTrabalhos);
app.on("window-all-closed", () => { app.quit(); });
module.exports = { permitido };
