// Tela do aplicativo: login, início, menu, SIAGE e as três ferramentas.
const $ = (id) => document.getElementById(id);
const FERRAMENTAS = {
  notas: { titulo: "Registrar notas", sub: "Planilha de notas e lançamento no SIAGE", icone: "icone-notas.png" },
  presenca: { titulo: "Registrar frequência", sub: "Presença pelo seu horário e calendário letivo", icone: "icone-presenca.png" },
  registro: { titulo: "Registrar aulas", sub: "Conteúdo e metodologia de cada aula do ano", icone: "icone-registro.png" },
};
let estado = null;
let siageWv = null, siagePronto = false;
let tela = "inicio";
const popups = {};

// ---------- Navegação ----------
function ir(dest) {
  tela = dest;
  document.querySelectorAll(".nav").forEach((b) => b.classList.toggle("on", b.dataset.ir === dest));
  document.body.classList.toggle("modoSiage", dest === "siage");
  $("inicio").hidden = dest !== "inicio";
  $("ferramenta").hidden = !FERRAMENTAS[dest];
  if (FERRAMENTAS[dest]) abrirFerramenta(dest);
  if (dest === "siage" && siageWv) { siageWv.focus(); tentouEscolha = 0; checarLogin(); }
  if (dest === "inicio") lerSiageSePreciso();
}
document.querySelectorAll("[data-ir]").forEach((b) => b.addEventListener("click", () => ir(b.dataset.ir)));
$("voltarInicio").onclick = () => ir("inicio");
$("siageVoltar").onclick = () => { if (siageWv && siageWv.canGoBack()) siageWv.goBack(); };
$("siageRecarregar").onclick = () => siageWv && siageWv.reload();

function abrirFerramenta(id) {
  const f = FERRAMENTAS[id];
  $("ferIcone").src = f.icone;
  $("ferTitulo").textContent = f.titulo;
  $("ferSub").textContent = f.sub;
  if (!popups[id]) {
    const wv = document.createElement("webview");
    wv.setAttribute("src", `ext://${id}/popup.html`);
    wv.addEventListener("dom-ready", () => app.painelId(id, wv.getWebContentsId()));
    $("popups").appendChild(wv);
    popups[id] = wv;
  }
  for (const [k, wv] of Object.entries(popups)) wv.style.visibility = k === id ? "visible" : "hidden";
  ultimoEspelho = null;
  atualizarEspelho();
}

// ---------- Andamento (o painel que a extensão desenha na página do SIAGE) ----------
let ultimoEspelho = null;
async function atualizarEspelho() {
  if (!FERRAMENTAS[tela]) return;
  const id = tela;
  const html = await app.painelSiage(id);
  if (id !== tela) return;
  $("semAndamento").hidden = !!html;
  $("espelho").hidden = !html;
  $("parar").hidden = !html || !/>\s*Parar\s*</.test(html);
  if (html && html !== ultimoEspelho) {
    ultimoEspelho = html;
    // Troca só o conteúdo (sem recarregar a moldura), para a rolagem não voltar ao topo a cada registro
    const doc = $("espelho").contentDocument, alvo = doc && doc.getElementById("conteudo");
    if (alvo) { alvo.innerHTML = html; mostrarAgora(doc); }
    else $("espelho").srcdoc = `<!doctype html><meta charset="utf-8"><style>
      body{margin:0;font:14px "Segoe UI",system-ui,sans-serif;color:#1f2328;background:#fff}
      #conteudo{padding:12px 18px 16px}
      #agora{position:sticky;top:0;z-index:5;background:#faf9f6;border-bottom:2px solid #0e7490;padding:10px 18px 12px;box-shadow:0 2px 6px rgba(0,0,0,.06)}
      #agora[hidden]{display:none}
      #agoraCartao>div:first-child{margin:0!important;background:#ecfeff!important;border-left-color:#0e7490!important}
      #agoraCartao b{color:#0e7490!important}
      #agora .barra{height:6px;border-radius:3px;background:#e6e2d9;margin-top:8px}
      #agora .barra i{display:block;height:6px;border-radius:3px;background:#0e7490}
      #agora .rotulo{font-size:11px;font-weight:700;letter-spacing:.06em;color:#0e7490;margin-bottom:6px}
      button{display:none}
      #siage-fila-lista{display:block!important}#siage-fila-detalhes{pointer-events:none;color:#6b665c!important;text-decoration:none}</style>
      <div id="agora" hidden><div class="rotulo">AGORA</div><div id="agoraCartao"></div></div>
      <div id="conteudo">${html}</div>`;
  }
}
// Opção B (professor, 19/10): o cartão da turma que está sendo registrada sai da lista e fica fixo no topo,
// com barra de progresso; a lista embaixo rola livre e não volta ao topo a cada registro.
$("espelho").addEventListener("load", () => { const doc = $("espelho").contentDocument; if (doc) mostrarAgora(doc); });
function mostrarAgora(doc) {
  const caixa = doc.getElementById("agora"), lugar = doc.getElementById("agoraCartao");
  if (!caixa || !lugar) return;
  // Avisos da leitura ("✓ Turmas lidas…", "✓ … registrada pelo padrão") vão para o final da lista (professor, 19/10)
  const conteudo = doc.getElementById("conteudo");
  const avisos = conteudo ? [...conteudo.children].filter((e) => e.tagName === "DIV" && !e.children.length && /^\s*✓/.test(e.textContent)) : [];
  if (avisos.length) {
    const fim = doc.createElement("div");
    fim.style.cssText = "margin-top:12px;padding-top:8px;border-top:1px solid #e6e2d9";
    avisos.forEach((e) => { e.style.color = "#6b665c"; fim.append(e); });
    conteudo.append(fim);
  }
  const card = [...doc.querySelectorAll("#conteudo div, #conteudo li")].reverse()
    .find((e) => /●\s*(Registrando|Lançando|Lendo|Conferindo)/.test(e.textContent) && e.children.length && e.textContent.length < 800);
  caixa.hidden = !card;
  lugar.innerHTML = card ? card.outerHTML : "";
  if (card) {
    card.style.display = "none";
    const re = /(\d+)\s*✔?\s*(?:\d+\s*✖\s*)?de\s+(\d+)/, selo = card.querySelector("span");
    // 6.0.9 põe o progresso no selo ("● Registrando 4 de 38"); as versões antigas, no texto do cartão
    const m = (selo && selo.textContent.match(re)) || card.textContent.match(re);
    if (m && +m[2]) lugar.insertAdjacentHTML("beforeend", `<div class="barra"><i style="width:${Math.min(100, Math.round((100 * m[1]) / m[2]))}%"></i></div>`);
  }
}
setInterval(atualizarEspelho, 1000);
$("parar").onclick = () => { if (FERRAMENTAS[tela]) app.parar(tela); };

// ---------- SIAGE ----------
function criarSiage() {
  siageWv = document.createElement("webview");
  siageWv.id = "siage";
  siageWv.setAttribute("partition", "persist:siage");
  siageWv.setAttribute("src", estado.siageUrl);
  $("barraSiage").after(siageWv);
  siageWv.addEventListener("dom-ready", () => {
    if (!siagePronto) { siagePronto = true; app.siageId(siageWv.getWebContentsId()); }
    checarLogin();
  });
  const mostrarUrl = () => { try { const u = new URL(siageWv.getURL()); $("siageUrl").textContent = "🔒 " + u.host + u.pathname; } catch (e) {} };
  siageWv.addEventListener("did-navigate", mostrarUrl);
  siageWv.addEventListener("did-navigate-in-page", mostrarUrl);
}

// Lê a página do SIAGE: tela de login? já entrou? nome do professor?
const DETECTA = `(() => {
  const vis = (e) => !!(e && (e.offsetWidth || e.offsetHeight || e.getClientRects().length));
  // Senha de LOGIN: fora do diário e fora de janelas. A senha que o SIAGE pede ao salvar (frequência, notas, aulas) não conta.
  const pw = !/^\\/diario/.test(location.pathname) && [...document.querySelectorAll('input[type=password]')].some((e) => vis(e) && !e.closest('.modal, .swal2-popup, [role=dialog], .ui-dialog, .p-dialog, mat-dialog-container, p-dialog'));
  const textos = [...document.querySelectorAll('input')].filter((e) => vis(e) && /^(text|email|tel|number|)$/.test(e.type));
  const govbr = /acesso\\.gov\\.br$/.test(location.hostname);
  const corpo = (document.body && document.body.innerText) || "";
  // Tela de escolher ano letivo / escola (logo depois do login): ainda não está dentro do diário
  const escolhas = [...document.querySelectorAll('select, mat-select, ng-select, p-dropdown, .ng-select, [role=combobox]')].filter(vis);
  // A tela "Selecionar Ano e Matrícula" (componente app-selecionar-ano-matricula), pelo endereço ou pelo que está na tela
  const telaAno = document.querySelector('app-selecionar-ano-matricula');
  const naTelaAno = !!(telaAno && [...telaAno.querySelectorAll('input, button')].some(vis));
  const escolha = !pw && !govbr && (/selecionar-ano/.test(location.href) || naTelaAno || (!/\\/diario/.test(location.pathname) && escolhas.length > 0 && /escola|ano letivo|matr[íi]cula/i.test(corpo)));
  const logado = !pw && !govbr && !escolha && (/\\/diario/.test(location.pathname) || /\\bSair\\b/.test(corpo) || /Ano Letivo\\s*:\\s*\\d{4}/i.test(corpo));
  const erroEl = [...document.querySelectorAll('[role=alert], .alert, .alert-danger, .toast-message, .p-toast-detail, .ui-toast-detail, .swal2-html-container, .invalid-feedback, .error, .erro, mat-error')].find(vis);
  const nomeEl = document.querySelector('app-listagem-escolas .card-body h4');
  const auto = [...document.querySelectorAll('app-selecionar-ano-matricula p-autocomplete input, app-selecionar-ano-matricula input')];
  const selecionados = !escolha ? [] : auto.length ? auto.map((i) => i.value.trim()) : [...document.querySelectorAll('select')].filter(vis).map((x) => (x.selectedOptions[0] || {}).text || "").filter((t) => t && !/selecione/i.test(t));
  // Aviso "Falha na operação." do SIAGE (ele não conseguiu carregar a página)
  const falha = [...document.querySelectorAll('.swal2-popup')].some((e) => vis(e) && /falha na opera/i.test(e.innerText));
  return { falha, govbr, caminho: location.pathname, pw, cpfSo: govbr && !pw && textos.length > 0, logado, escolha, selecionados, erro: erroEl ? erroEl.innerText.trim().slice(0, 200) : "", nome: nomeEl ? nomeEl.innerText.trim() : "", carregando: document.readyState !== "complete" };
})()`;
// Preenche o login do SIAGE (ou do gov.br) e clica em Entrar
const PREENCHE = (u, s) => `(() => {
  const vis = (e) => !!(e && (e.offsetWidth || e.offsetHeight || e.getClientRects().length));
  const pw = [...document.querySelectorAll('input[type=password]')].find(vis);
  const textos = [...document.querySelectorAll('input')].filter((e) => vis(e) && /^(text|email|tel|number|)$/.test(e.type));
  const usu = textos.find((e) => /cpf|login|usu|user|email|matr|ident/i.test([e.name, e.id, e.placeholder, e.getAttribute('formcontrolname'), e.getAttribute('aria-label')].join(' '))) || textos[0];
  const pôr = (el, v) => {
    const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    el.focus(); d.set.call(el, v);
    for (const t of ['input', 'change', 'blur']) el.dispatchEvent(new Event(t, { bubbles: true }));
  };
  if (usu && !(pw && usu.value && usu.value.replace(/\\D/g, '') === ${JSON.stringify(u)}.replace(/\\D/g, '') )) pôr(usu, ${JSON.stringify(u)});
  if (pw) pôr(pw, ${JSON.stringify(s)});
  const botoes = [...document.querySelectorAll('button, input[type=submit]')].filter(vis);
  const btn = botoes.find((b) => /^(entrar|acessar|login|continuar|avançar|logar)/i.test((b.innerText || b.value || '').trim())) || botoes.find((b) => b.type === 'submit');
  setTimeout(() => { if (btn) btn.click(); else { const f = (pw || usu || {}).form; if (f) f.requestSubmit ? f.requestSubmit() : f.submit(); } }, 400);
  return { usuario: !!usu, senha: !!pw, botao: !!btn };
})()`;

// Escolhe sozinho o ano letivo e a escola (listas comuns): a última escolha do professor, o ano atual ou a única opção
const ESCOLHE = (lembrado) => `(() => {
  const vis = (e) => !!(e && (e.offsetWidth || e.offsetHeight || e.getClientRects().length));
  const lembrado = ${JSON.stringify(lembrado)};
  const ano = String(new Date().getFullYear());
  const listas = [...document.querySelectorAll('select')].filter(vis);
  if (!listas.length) return { feito: false };
  for (const sel of listas) {
    const reais = [...sel.options].filter((o) => o.value !== "" && !/selecione/i.test(o.text));
    const atual = sel.selectedOptions[0];
    if (atual && reais.includes(atual) && !lembrado.length) continue;
    const opc = reais.find((o) => lembrado.includes(o.text)) || reais.find((o) => o.text.trim() === ano || o.text.trim().startsWith(ano + " ")) || (reais.length === 1 ? reais[0] : null);
    if (!opc) return { feito: false };
    sel.value = opc.value;
    for (const t of ['input', 'change']) sel.dispatchEvent(new Event(t, { bubbles: true }));
  }
  const botoes = [...document.querySelectorAll('button, input[type=submit]')].filter(vis);
  const btn = botoes.find((b) => /^(acessar|entrar|confirmar|continuar|selecionar|avançar|ok)/i.test((b.innerText || b.value || '').trim()));
  if (!btn) return { feito: false };
  setTimeout(() => btn.click(), 400);
  return { feito: true };
})()`;
// Tela do SIAGE "Selecionar Ano e Matrícula": Ano Letivo e Matrícula são listas p-autocomplete + botão "Selecionar"
const ESCOLHE_ANO_MATRICULA = (lembrado) => `(async () => {
  const lembrado = ${JSON.stringify(lembrado)};
  const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
  const vis = (e) => !!(e && (e.offsetWidth || e.offsetHeight || e.getClientRects().length));
  const norm = (t) => (t || "").replace(/\\s+/g, " ").trim();
  const aguardar = async (f, ms) => { for (let t = 0; t < ms; t += 200) { const r = f(); if (r) return r; await esperar(200); } return null; };
  const clicar = (el) => { for (const t of ["mousedown", "mouseup", "click"]) el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window })); };
  const itens = () => [...document.querySelectorAll("li.ui-autocomplete-list-item, li.p-autocomplete-item")].filter(vis);
  const campo = (re) => [...document.querySelectorAll("app-field, .form-group")].find((b) => re.test(norm((b.querySelector("label") || {}).textContent)));
  async function escolher(re, escolheItem) {
    const bloco = campo(re);
    if (!bloco) return { erro: "campo" };
    const input = bloco.querySelector("input");
    const seta = bloco.querySelector(".ui-autocomplete-dropdown, .p-autocomplete-dropdown");
    for (let t = 0; t < 4; t++) {
      if (itens().length) { clicar(document.body); await esperar(300); }
      input.focus(); clicar(seta || input);
      const lista = await aguardar(() => itens().length ? itens() : null, 3000);
      if (!lista) { await esperar(800); continue; } // a lista de matrículas carrega depois do ano
      const item = escolheItem(lista);
      if (!item) return { erro: "varias", opcoes: lista.map((l) => norm(l.textContent)) };
      clicar(item); await esperar(600);
      return { ok: norm(item.textContent) };
    }
    return { erro: "lista vazia" };
  }
  // O aplicativo é feito para o ano letivo 2026 da ECIT Dom Marcelo Pinto Carvalheira (calendário e horário da escola)
  const ANO = "2026";
  const semAcento = (t) => norm(t).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
  const daEscola = (t) => /MARCELO/.test(semAcento(t)) && /CARVALHEIRA/.test(semAcento(t));
  const rAno = await escolher(/^ano/i, (l) => l.find((i) => norm(i.textContent) === ANO) || l.find((i) => norm(i.textContent) === String(new Date().getFullYear())) || (l.length === 1 ? l[0] : null));
  if (!rAno.ok) return { feito: false, onde: "ano", ...rAno };
  await esperar(800);
  const rMat = await escolher(/matr/i, (l) => {
    const escola = l.filter((i) => daEscola(i.textContent));
    return escola.find((i) => lembrado[1] && norm(i.textContent) === lembrado[1]) || escola[0]
      || l.find((i) => lembrado[1] && norm(i.textContent) === lembrado[1]) || (l.length === 1 ? l[0] : null);
  });
  if (!rMat.ok) return { feito: false, onde: "matricula", ...rMat };
  const btn = document.getElementById("btn-submit") || [...document.querySelectorAll("button")].find((b) => vis(b) && /selecionar/i.test(b.textContent));
  if (!btn) return { feito: false, onde: "botao" };
  await esperar(300); btn.click();
  return { feito: true, ano: rAno.ok, matricula: rMat.ok };
})()`;
let ultimaEscolha = [], tentouEscolha = 0, escolhendo = false;
let fase = "nada", enviadoEm = 0, tentativas = 0, inicioLogin = Date.now();
let logadoDesde = 0, autoEntrou = false; const abertoEm = Date.now(); // 3.0.1
let estadoSiage = null; // o que a página do SIAGE mostrava na última olhada
// "Falha na operação." no meio de um registro: fecha o aviso e recarrega a página (no máximo 6 vezes em 10 minutos)
let falhas = [];
async function recuperarFalha() {
  if (!(await ferramentaRodando())) return;
  falhas = falhas.filter((t) => Date.now() - t < 10 * 60 * 1000);
  if (falhas.length >= 6) return;
  falhas.push(Date.now());
  app.log("siage: Falha na operação, fechando o aviso e recarregando (" + falhas.length + ")");
  await siageWv.executeJavaScript(`(() => { const b = document.querySelector('.swal2-confirm'); if (b) b.click(); })()`).catch(() => {});
  setTimeout(() => siageWv.reload(), 1500);
}
// Página do SIAGE em branco (sem login, sem escolha, fora do diário): recarrega sozinho, até 3 vezes seguidas
let brancoDesde = 0, recargas = 0;
function conexao(txt, tipo) { $("conexao").textContent = "● " + txt; $("conexao").className = "chip " + (tipo || ""); }
function avisoManual(txt) {
  fase = "manual";
  $("avisoLoginTxt").textContent = txt;
  $("avisoLogin").hidden = false;
  conexao("Precisa entrar no SIAGE", "atencao");
}
$("avisoLoginBtn").onclick = () => ir("siage");
// Diário do aplicativo (fica só neste computador): ajuda a entender o que o SIAGE mostrou. Sem senhas.
const ultimoAnotado = {};
function anotar(onde, s) {
  const chave = JSON.stringify([s.caminho, s.pw, s.cpfSo, s.logado, s.escolha, s.erro, s.carregando, fase]);
  if (ultimoAnotado[onde] === chave) return;
  ultimoAnotado[onde] = chave;
  app.log(`${onde}: ${s.caminho} fase=${fase} login=${s.pw} logado=${s.logado} escolha=${s.escolha}${s.erro ? " erro=" + s.erro : ""}${s.carregando ? " carregando" : ""}`);
}
async function checarLogin() {
  if (!siagePronto || !estado.login) return;
  let s;
  try { s = await siageWv.executeJavaScript(DETECTA); } catch (e) { return; }
  anotar("siage", s);
  estadoSiage = s;
  if (s.nome) guardarNome(s.nome);
  if (s.logado || s.escolha || s.pw || s.cpfSo) brancoDesde = 0;
  if (s.logado) recargas = 0;
  // 20/10 (professor): a tela de login do aplicativo só fecha quando o SIAGE confirma a entrada
  if (s.logado || s.escolha) autorizado = false;
  // 3.0.1 (professor 01/12): ao abrir, o SIAGE às vezes mostra a sessão antiga como logada e só depois manda para o login.
  // A tela inicial só aparece quando o servidor do SIAGE aceitou a sessão (ou ela ficou logada por 8 s).
  if (s.logado) { if (!logadoDesde) logadoDesde = Date.now(); autoEntrou = false; } else logadoDesde = 0;
  if (s.logado && !$("telaLogin").hidden && $("camposLogin").hidden && $("entrarSalvo").hidden) {
    const api = await app.apiSiage().catch(() => null);
    if ((api && api.okEm && api.okEm > abertoEm) || Date.now() - logadoDesde > 8000) { $("telaLogin").hidden = true; entrandoDesde = 0; }
  }
  if (s.escolha && !$("verificando").hidden) $("verificandoTxt").textContent = "Escolhendo 2026 e ECIT Dom Marcelo…";
  if (s.logado) {
    if (fase === "escolha" && tela === "siage") ir("inicio");
    if (ultimaEscolha.length) { try { localStorage.setItem("escolhaSiage", JSON.stringify(ultimaEscolha)); } catch (e) {} ultimaEscolha = []; }
    tentouEscolha = 0;
    // Entrou pela página inicial do SIAGE: vai direto para Diário > Minhas Turmas (como clicar em "Diário")
    if (fase !== "ok" && /^\/?(home|inicio)?\/?$/.test(new URL(siageWv.getURL()).pathname)) siageWv.loadURL(estado.siageUrl + "diario/minhas-turmas/listagem-turmas");
    if (fase !== "ok") { fase = "ok"; $("avisoLoginBtn").textContent = "Abrir o SIAGE para entrar"; tentativas = 0; $("avisoLogin").hidden = true; conexao("Conectado ao SIAGE", "ok"); setTimeout(lerSiageSePreciso, 3000); }
    $("siageLogado").textContent = "● Logado";
    if (s.falha && !/cadastrar/.test(s.caminho)) await recuperarFalha();
    return;
  }
  $("siageLogado").textContent = "";
  if (s.escolha) {
    if (s.selecionados.length) ultimaEscolha = s.selecionados;
    if (escolhendo) return;
    if (tentouEscolha < 4 && !s.carregando && fase !== "escolha") {
      tentouEscolha++;
      let lembrado = [];
      try { lembrado = JSON.parse(localStorage.getItem("escolhaSiage") || "[]"); } catch (e) {}
      conexao("Escolhendo ano letivo e matrícula…");
      const telaAnoMatricula = /selecionar-ano/.test(siageWv.getURL());
      escolhendo = true;
      const r = await siageWv.executeJavaScript(telaAnoMatricula ? ESCOLHE_ANO_MATRICULA(lembrado) : ESCOLHE(lembrado)).catch(() => ({}));
      escolhendo = false;
      app.log("escolha automática: " + JSON.stringify(r));
      if (r && r.feito && r.ano) ultimaEscolha = [r.ano, r.matricula];
      if (r && r.feito) { conexao("Escolhendo a escola no SIAGE…"); return; }
    }
    if (fase !== "escolha") {
      fase = "escolha";
      $("avisoLoginTxt").textContent = "O SIAGE pediu para escolher o ano letivo e a matrícula. Escolha uma vez na tela do SIAGE e clique em Selecionar; das próximas vezes o aplicativo escolhe sozinho.";
      $("avisoLoginBtn").textContent = "Escolher no SIAGE";
      $("avisoLogin").hidden = false;
      $("telaLogin").hidden = true; entrandoDesde = 0;
      conexao("Escolha a escola no SIAGE", "atencao");
    }
    return;
  }
  if (fase === "escolha") { fase = "nada"; $("avisoLoginBtn").textContent = "Abrir o SIAGE para entrar"; }
  if (fase === "ok") { fase = "nada"; inicioLogin = Date.now(); conexao("Conectando ao SIAGE…"); } // a sessão do SIAGE expirou
  if (s.pw || s.cpfSo) {
    // O SIAGE saiu da conta no meio de um registro: entra sozinho com o login guardado e o registro continua
    if (!autorizado && (await ferramentaRodando())) { autorizado = true; app.log("siage: saiu da conta durante um registro, entrando sozinho"); }
    if (fase === "enviado" && Date.now() - enviadoEm > 9000) {
      // Senha ou login errados: volta para os campos do login do aplicativo, sem mandar abrir o SIAGE
      if (s.pw && s.erro) { fase = "recusado"; autorizado = false; mostrarLogin("O SIAGE não aceitou: " + s.erro, true); return; }
      if (tentativas >= 2) { fase = "recusado"; autorizado = false; mostrarLogin("Não consegui entrar com esse login e senha. Confira e tente de novo.", true); return; }
      fase = "nada";
    }
    if (fase === "nada" && !s.carregando && !autorizado) {
      // 3.0.1 (professor 01/12): sessão do SIAGE expirada e senha guardada: entra sozinho, sem a tela "Entrar"
      // (uma vez; se o SIAGE recusar a senha, aparecem os campos do login como antes)
      if (!autoEntrou) {
        const c = await app.credenciais().catch(() => null);
        if (c && c.senha) { autoEntrou = true; autorizado = true; tentativas = 0; mostrarEntrando(); app.log("siage: sessão expirada, entrando sozinho com o login guardado"); return; }
      }
      // Sem senha guardada: o professor entra pela tela de login
      if ($("telaLogin").hidden || !$("verificando").hidden) mostrarLogin();
      return;
    }
    if (fase === "nada" && !s.carregando) {
      const c = await app.credenciais();
      if (!c) return;
      tentativas++;
      fase = "enviado"; enviadoEm = Date.now();
      conexao("Entrando no SIAGE…");
      siageWv.executeJavaScript(PREENCHE(c.usuario, c.senha)).catch(() => {});
    }
  } else {
    if (!brancoDesde) brancoDesde = Date.now();
    if (!s.carregando && !s.govbr && recargas < 3 && Date.now() - brancoDesde > 12000) {
      recargas++; brancoDesde = Date.now();
      app.log("siage: página em branco, recarregando (" + recargas + ")");
      conexao("Recarregando o SIAGE…");
      siageWv.reload();
      return;
    }
    if (fase !== "manual" && recargas >= 3 && Date.now() - inicioLogin > 45000)
      avisoManual("O SIAGE está demorando para abrir. Veja na tela do SIAGE o que aconteceu.");
  }
}
setInterval(checarLogin, 1500);

// ---------- Login do aplicativo ----------
function mostrarLogin(erro, campos) {
  entrandoDesde = 0;
  $("telaLogin").hidden = false;
  $("erroLogin").hidden = !erro;
  $("erroLogin").textContent = erro || "";
  if (estado.login) $("usuario").value = estado.login.usuario;
  $("senhaLogin").value = "";
  modoLogin(false);
  setTimeout(() => ($("usuario").value ? $("senhaLogin") : $("usuario")).focus(), 50);
  // Senha guardada e o SIAGE não disse que ela está errada: basta um botão (a senha nunca aparece na tela)
  if (!campos && !/inv[aá]lid|incorret|errad/i.test(erro || "")) app.credenciais().then((c) => {
    if (!c || !c.senha || $("telaLogin").hidden) return;
    $("salvoUsuario").textContent = localStorage.getItem("nome") || c.usuario;
    if (!erro) $("erroLogin").hidden = true;
    modoLogin(true);
    setTimeout(() => $("entrarSalvoBtn").focus(), 50);
  }).catch(() => {});
}
function modoLogin(salvo) { $("verificando").hidden = true; $("entrarSalvo").hidden = !salvo; $("camposLogin").hidden = salvo; }
let autorizado = false; // o professor pediu para entrar (botão Entrar)
// Depois de clicar em Entrar, a tela de login fica com "Entrando no SIAGE…" até o SIAGE confirmar
let entrandoDesde = 0;
function mostrarEntrando() {
  $("telaLogin").hidden = false; $("erroLogin").hidden = true;
  $("verificandoTxt").textContent = "Entrando no SIAGE…";
  $("verificando").hidden = false; $("entrarSalvo").hidden = true; $("camposLogin").hidden = true;
  entrandoDesde = Date.now();
}
setInterval(() => {
  if (entrandoDesde && Date.now() - entrandoDesde > 90000 && !$("telaLogin").hidden && !$("verificando").hidden) {
    fase = "recusado"; autorizado = false;
    mostrarLogin("O SIAGE está demorando para responder. Tente entrar de novo.", true);
  }
}, 2000);
function mostrarVerificando() {
  $("telaLogin").hidden = false; $("erroLogin").hidden = true;
  $("verificandoTxt").textContent = "Verificando sua conta no SIAGE…";
  $("verificando").hidden = false; $("entrarSalvo").hidden = true; $("camposLogin").hidden = true;
  setTimeout(() => { if (!entrandoDesde && !$("telaLogin").hidden && !$("verificando").hidden) mostrarLogin(); }, 25000);
}
$("entrarSalvoBtn").onclick = () => {
  autorizado = true;
  mostrarEntrando();
  fase = "nada"; tentativas = 0; inicioLogin = Date.now();
  conexao("Entrando no SIAGE…");
  ir("inicio");
  if (siageWv) siageWv.loadURL(estado.siageUrl);
  saudar();
};
$("outraConta").onclick = () => { modoLogin(false); $("usuario").value = ""; $("usuario").focus(); };
$("verSenha").onclick = () => { const c = $("senhaLogin"); c.type = c.type === "password" ? "text" : "password"; };
$("formLogin").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const l = { usuario: $("usuario").value.trim(), senha: $("senhaLogin").value, lembrar: $("lembrar").checked };
  if (!l.usuario || !l.senha) return;
  const r = await app.entrar(l, telaLocal());
  if (r && r.outraConta) apagarLocal(); else fecharFerramentas(); // as ferramentas recarregam com a senha desta conta
  // Dados guardados deste professor (de quando ele saiu): voltam para a tela
  if (r && r.restaurado) { for (const [k, v] of Object.entries(r.restaurado)) try { localStorage.setItem(k, v); } catch (e) {} if (typeof mostrarLeitura === "function") mostrarLeitura(); saudar(); }
  autorizado = true;
  mostrarEntrando();
  estado.login = { usuario: l.usuario, lembrar: l.lembrar };
  fase = "nada"; tentativas = 0; inicioLogin = Date.now();
  conexao("Entrando no SIAGE…");
  ir("inicio");
  if (siageWv) { if (!/professor\.see\.pb\.gov\.br/.test(siageWv.getURL())) siageWv.loadURL(estado.siageUrl); else checarLogin(); }
  saudar();
});
// Fecha as telas das ferramentas: abrem de novo, limpas, quando o professor clicar nelas
function fecharFerramentas() {
  for (const [k, wv] of Object.entries(popups)) { wv.remove(); delete popups[k]; }
  ultimoEspelho = null;
}
// O que a tela guardou (turmas lidas, conferência, escolha da escola, nome) vai junto com os dados do professor
function telaLocal() { const o = {}; try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); o[k] = localStorage.getItem(k); } } catch (e) {} return o; }
function apagarLocal() {
  try { localStorage.clear(); } catch (e) {}
  ultimaEscolha = []; tentouEscolha = 0;
  fecharFerramentas();
  if (typeof leitorWv !== "undefined" && leitorWv) { leitorWv.remove(); leitorWv = null; }
  for (const el of ["Notas", "Presenca", "Registro"]) $("det" + el).textContent = "";
  mostrarResumo({});
  if (typeof mostrarLeitura === "function") mostrarLeitura();
}
$("sair").onclick = () => { $("caixaSair").hidden = false; $("sairNao").focus(); };
$("sairNao").onclick = () => { $("caixaSair").hidden = true; };
$("sairSim").onclick = async () => {
  $("caixaSair").hidden = true;
  await app.sair(telaLocal());
  estado.login = null; autorizado = false;
  apagarLocal();
  fase = "nada";
  conexao("Desconectado");
  siageWv.loadURL(estado.siageUrl);
  saudar();
  $("usuario").value = "";
  mostrarLogin();
};

// ---------- Início ----------
function guardarNome(n) {
  n = n.replace(/\d/g, "").replace(/\s+/g, " ").trim();
  if (!n || localStorage.getItem("nome") === n) return;
  localStorage.setItem("nome", n);
  saudar();
}
function saudar() {
  const h = new Date().getHours();
  const nome = localStorage.getItem("nome") || "";
  const primeiro = nome ? nome.split(" ")[0].toLowerCase().replace(/^./, (c) => c.toUpperCase()) : "professor";
  $("saudacao").textContent = `${h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite"}, ${primeiro}`;
  const curto = nome ? nome.split(" ").map((p, i, a) => (i === 0 || i === a.length - 1 ? p : p[0] + ".")).join(" ") : (estado.login ? estado.login.usuario : "Professor");
  $("nomeProf").textContent = curto.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
  $("avatar").textContent = (nome || curto || "P")[0].toUpperCase();
}
const data = (iso) => iso.split("-").reverse().join("/");
// Antes da primeira leitura do SIAGE: o que o aplicativo já fez
function mostrarResumo(r) {
  resumoAtual = r || {};
  if (typeof mostrarLeitura === "function") mostrarLeitura();
}
app.aoResumo((r) => mostrarResumo(r)); // cada aula registrada atualiza os cartões na hora

// ---------- Avisos de arquivo baixado ----------
let toastTimer;
function toast(txt, caminho) {
  $("toastTxt").textContent = txt;
  $("toastBtn").hidden = !caminho;
  $("toastBtn").onclick = () => app.mostrarArquivo(caminho);
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("toast").hidden = true), 12000);
}
$("toastX").onclick = () => ($("toast").hidden = true);
app.aoBaixar((d) => toast(d.estado === "completed" ? `Arquivo salvo: ${d.nome}` : `Não consegui salvar ${d.nome}.`, d.estado === "completed" ? d.caminho : null));

// ---------- Começo ----------
(async () => {
  estado = await app.estado();
  if (document.readyState === "loading") await new Promise((r) => document.addEventListener("DOMContentLoaded", r, { once: true })); // leitor.js carregado
  $("versao").textContent = `SIAGE Professor ${estado.versao} · Notas ${estado.versoes.notas} · Frequência ${estado.versoes.presenca} · Registro de aulas ${estado.versoes.registro}`;
  mostrarResumo(estado.resumo || {});
  saudar();
  criarSiage();
  mostrarLeitura();
  if (!estado.login) mostrarLogin(); else mostrarVerificando();
})();

// ---------- Atualização automática (3.0.0) ----------
function mostrarAtualizacao(a) {
  if (!a) return;
  const t = {
    app: [`Nova versão ${a.versao} pronta`, "O aplicativo fecha, atualiza e abre de novo sozinho.", "Atualizar agora"],
    mac: [`Nova versão ${a.versao} disponível`, "Baixe e arraste para Aplicativos, como na instalação.", "Baixar"],
    extensoes: ["Ferramentas atualizadas", "Reinicie o aplicativo para usar as novas versões.", "Reiniciar agora"],
  }[a.tipo] || [];
  [$("atuTitulo").textContent, $("atuSub").textContent, $("atuAgora").textContent] = t;
  $("atuAgora").disabled = false;
  $("atualizacao").hidden = false;
}
$("atuDepois").onclick = () => { $("atualizacao").hidden = true; };
$("atuAgora").onclick = async () => {
  $("atuAgora").disabled = true;
  const r = await window.app.atualizar();
  if (r === "aberto") { $("atualizacao").hidden = true; return; }
  if (r === "trabalhando") {
    $("atuSub").textContent = "Uma ferramenta está registrando agora. Atualize quando ela terminar.";
    $("atuAgora").disabled = false;
  }
};
window.app.aoAtualizacao(mostrarAtualizacao);
window.app.atualizacao().then(mostrarAtualizacao);
