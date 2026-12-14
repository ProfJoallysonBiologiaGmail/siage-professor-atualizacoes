const $ = (id) => document.getElementById(id);
const { montarDeAbas, CAMPOS } = window.Planilha;

let linhasDoArquivo = null;
let arquivoEscolhido = null; // { nome, base64 } guardado para gerar a planilha atualizada depois da comparação
let arquivosEscolhidos = []; // várias planilhas de uma vez (ex.: uma por bimestre); arquivoEscolhido = a primeira

function atual() {
  if (!linhasDoArquivo) return { grupos: [], erros: [] };
  return montarDeAbas(linhasDoArquivo, "planilha"); // bimestre sempre do topo da aba ("Bimestre:") ou da coluna Bimestre
}

function atualizarPrevia() {
  const { grupos, erros } = atual();
  const el = $("previa");
  el.innerHTML = "";
  if (grupos.length) {
    const P = window.Planilha;
    const alunos = grupos.reduce((n, g) => n + g.alunos.filter((a) => P.contarNotas(a)).length, 0);
    const notas = grupos.reduce((n, g) => n + g.alunos.reduce((m, a) => m + P.contarNotas(a), 0), 0);
    const apagar = grupos.filter((g) => g.alunos.some((a) => P.contarNotas(a))).reduce((n, g) => n + g.alunos.reduce((m, a) => m + P.contarApagar(a), 0), 0);
    const usados = CAMPOS.filter((c) => grupos.some((g) => g.alunos.some((a) => a.notas[c.fc] !== undefined && a.notas[c.fc] !== null))).map((c) => c.rotulo);
    const bims = [...new Set(grupos.map((g) => g.bimestre + "º"))].join(", ");
    el.append(`Bimestre (lido da planilha): ${bims}\n${notas} nota(s) de ${alunos} aluno(s) em ${grupos.length} turma(s)` +
      (apagar ? `\n${apagar} campo(s) em branco na planilha: ficarão em branco no SIAGE (a nota que estiver lá será apagada)` : "") + `:\n` +
      grupos.map((g) => `• ${g.turma} · ${g.componente} · ${g.bimestre}º Bim: ${g.todos.length} aluno(s), ${g.alunos.filter((a) => P.contarNotas(a)).length} com nota`).join("\n") +
      `\nCampos: ${usados.join(", ")}`);
  }
  // Planilha de outro modelo: não lança notas, mas serve de referência para montar a planilha padrão
  const ref = erros.length && !grupos.length && linhasDoArquivo ? window.Planilha.referenciaDeAbas(linhasDoArquivo) : null;
  if (ref && (ref.turmas.length || ref.textos.some((t) => t.celula))) {
    const outros = ref.textos.filter((t) => t.celula).map((t) => t.original);
    const d = document.createElement("div");
    d.style.cssText = "background:#ecfdf5;border:1px solid #15803d;border-radius:6px;padding:6px;color:#14532d";
    d.textContent = "Planilha de outro modelo: não serve para lançar notas, mas serve de referência para Montar planilha (cria a planilha padrão só com estas turmas).\n" +
      (ref.turmas.length ? `Turmas: ${ref.turmas.map((t) => t.rotulo).join(", ")}` : "") + (outros.length ? `\nComponentes: ${outros.join(", ")}` : "");
    el.append(d);
    return { grupos, erros, ref };
  }
  erros.slice(0, 8).forEach((e) => { const d = document.createElement("div"); d.className = "erro"; d.textContent = e; el.append(d); });
  if (erros.length > 8) { const d = document.createElement("div"); d.className = "erro"; d.textContent = `…e mais ${erros.length - 8} problema(s).`; el.append(d); }
  return { grupos, erros };
}

// Lê a planilha escolhida (também ao reabrir o painel: a última planilha escolhida fica guardada)
function abasDaPlanilha(nome, buf) {
  {
    let wb;
    if (/\.csv$/i.test(nome)) {
      let texto;
      try { texto = new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch (e) { texto = new TextDecoder("windows-1252").decode(buf); }
      wb = XLSX.read(texto.replace(/^\uFEFF/, ""), { type: "string", raw: true });
    } else {
      wb = window.Planilha.resolverReferencias(XLSX.read(buf, { type: "array" }));
      // Fórmula salva sem valor: marca a célula para não ser lida como "em branco" (que apagaria a nota no SIAGE)
      const semValor = window.Formato ? window.Formato.formulasSemValor(new Uint8Array(buf)) : {};
      for (const [aba, refs] of Object.entries(semValor)) {
        const ws = wb.Sheets[aba];
        if (ws) refs.forEach((r) => { if (!ws[r] || ws[r].v === undefined || ws[r].v === "") ws[r] = { t: "s", v: window.Planilha.SEM_VALOR }; });
      }
    }
    // Uma lista de linhas por aba (pode haver uma aba por turma)
    return window.Planilha.completarBimestre(wb.SheetNames.map((n) => ({ nome: n, linhas: XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: "" }) })));
  }
}
const paraBytes = (b64) => { const bin = atob(b64), bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); return bytes.buffer; };
// Junta as abas de todas as planilhas escolhidas: cada turma/bimestre vira um grupo próprio
function lerPlanilhas(lista) {
  linhasDoArquivo = [];
  for (const a of lista) {
    try { linhasDoArquivo.push(...abasDaPlanilha(a.nome, paraBytes(a.base64))); }
    catch (e) { mostrar(`Não consegui ler a planilha ${a.nome}: ` + e.message, "erro"); }
  }
  if (!linhasDoArquivo.length) linhasDoArquivo = null;
  atualizarPrevia();
}
function mostrarNomes() {
  $("nomeArquivo").textContent = arquivosEscolhidos.length > 1 ? `${arquivosEscolhidos.length} planilhas: ${arquivosEscolhidos.map((a) => a.nome).join(", ")}` : (arquivosEscolhidos[0] || {}).nome || "nenhuma escolhida";
}
$("arquivo").addEventListener("change", () => {
  const fs = [...$("arquivo").files];
  if (fs.length) escolherArquivos(fs); // cancelou: continua com a planilha que já estava escolhida
});
// Arrastar e soltar a planilha no botão "Escolher planilha" faz o mesmo que escolher pelo botão
const botaoPlanilha = $("soltar");
botaoPlanilha.addEventListener("dragover", (e) => { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; botaoPlanilha.classList.add("sobre"); });
botaoPlanilha.addEventListener("dragleave", () => botaoPlanilha.classList.remove("sobre"));
botaoPlanilha.addEventListener("drop", (e) => {
  botaoPlanilha.classList.remove("sobre");
  e.preventDefault();
  const fs = [...(e.dataTransfer.files || [])].filter((x) => /\.(xlsx|xls|csv)$/i.test(x.name));
  if (fs.length) escolherArquivos(fs); else mostrar("Solte um arquivo de planilha (.xlsx, .xls ou .csv).", "erro");
});
// Soltar fora do botão não deixa o Chrome abrir o arquivo no lugar do painel
document.addEventListener("dragover", (e) => e.preventDefault());
document.addEventListener("drop", (e) => e.preventDefault());
async function escolherArquivos(arquivos) {
  mostrar("");
  const lista = [];
  for (const f of arquivos) {
    const bytes = new Uint8Array(await f.arrayBuffer());
    let bin = "";
    for (let i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode(...bytes.subarray(i, i + 32768));
    lista.push({ nome: f.name, base64: btoa(bin) });
  }
  arquivosEscolhidos = lista;
  arquivoEscolhido = lista[0];
  $("arquivo").value = ""; // permite escolher o mesmo arquivo de novo depois de alterá-lo
  chrome.storage.local.set({ planilhasEscolhidas: lista }).catch(() => {});
  chrome.storage.local.remove("planilhaEscolhida").catch(() => {});
  mostrarNomes();
  $("tirarPlanilha").style.display = "";
  lerPlanilhas(lista);
}
$("tirarPlanilha").addEventListener("click", () => {
  arquivoEscolhido = null; arquivosEscolhidos = []; linhasDoArquivo = null;
  $("nomeArquivo").textContent = "nenhuma escolhida";
  $("tirarPlanilha").style.display = "none";
  chrome.storage.local.remove(["planilhaEscolhida", "planilhasEscolhidas"]);
  mostrar("");
  atualizarPrevia();
});
chrome.storage.local.get(["planilhaEscolhida", "planilhasEscolhidas"], ({ planilhaEscolhida: g, planilhasEscolhidas: v }) => {
  const lista = (v && v.length) ? v : g ? [g] : [];
  if (!lista.length || arquivoEscolhido) return;
  arquivosEscolhidos = lista;
  arquivoEscolhido = lista[0];
  mostrarNomes();
  $("tirarPlanilha").style.display = "";
  lerPlanilhas(lista);
});
// Painel lateral: o ícone da extensão fecha o painel quando ele já está aberto
chrome.windows.getCurrent().then((j) => {
  const porta = chrome.runtime.connect({ name: "painel:" + j.id });
  porta.onMessage.addListener((m) => { if (m === "fechar") window.close(); });
}).catch(() => {});
$("parcial").addEventListener("change", () => chrome.storage.local.set({ parcial: $("parcial").checked }));
$("editarLancadas").addEventListener("change", () => chrome.storage.local.set({ editarLancadas: $("editarLancadas").checked }));

function mostrar(texto, classe) { $("status").className = classe || ""; $("status").textContent = texto; }

async function abaDoSiage() {
  const [aba] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!aba || !/^https:\/\/professor\.see\.pb\.gov\.br\//.test(aba.url || "")) return null;
  return aba;
}
async function acordarMotor(aba) {
  try { await chrome.tabs.sendMessage(aba.id, { tipo: "ping-notas" }); }
  catch (e) { await chrome.scripting.executeScript({ target: { tabId: aba.id }, files: ["planilha.js", "runner.js"] }); await new Promise((r) => setTimeout(r, 300)); }
  await chrome.tabs.sendMessage(aba.id, { tipo: "iniciar-notas" });
}

let acaoTrabalho = "";
async function mostrarTrabalho() {
  const { job } = await chrome.storage.local.get("job");
  const caixa = $("trabalho"), botao = $("continuar");
  if (!job || !job.grupos || job.teste) { caixa.style.display = "none"; return; }
  const ativos = job.grupos.filter((g) => g.estado !== "fora");
  const n = ativos.length;
  const gi = ativos.findIndex((g) => g.estado === "pendente");
  const erros = ativos.filter((g) => g.estado === "erro").length;
  const ok = ativos.filter((g) => g.estado === "ok").length;
  const montar = job.modo === "montar", comparar = job.modo === "comparar";
  const verbo = montar || comparar ? "Lendo" : "Lançando";
  const bim = (job.grupos[0] || {}).bimestre;
  let texto, acao = "";
  if (job.status === "rodando" && !n) { texto = "● Lendo a Listagem de Turmas"; acao = "ver"; }
  else if (job.status === "rodando") { texto = `● ${verbo} turma ${Math.max(gi, 0) + 1} de ${n}`; acao = "ver"; }
  else if (gi >= 0) { texto = `Parado na turma ${gi + 1} de ${n}`; acao = "continuar"; }
  else if (erros) { texto = `✖ ${erros} turma${erros === 1 ? "" : "s"} não ${montar || comparar ? "lida" : "lançada"}${erros === 1 ? "" : "s"}`; acao = "tentar"; }
  else if (montar) texto = `✔ Planilha montada com ${ok} turma${ok === 1 ? "" : "s"}`;
  else if (comparar) texto = `✔ Alunos comparados em ${ok} turma${ok === 1 ? "" : "s"}`;
  else if (ativos.some((g) => g.estado === "ok" && g.parcialAuto)) texto = `⚠ ${ativos.filter((g) => g.estado === "ok" && g.parcialAuto).length} turma(s) só salva(s) parcialmente: lance os bimestres anteriores e depois lance de novo`;
  else texto = `✔ ${[...new Set(job.grupos.map((g) => g.bimestre))].sort().join("º, ") || bim}º bimestre lançado em ${ok} turma${ok === 1 ? "" : "s"}`;
  if (job.erroListagem && !n) { texto = "✖ " + job.erroListagem; acao = ""; }
  $("trabalhoTexto").textContent = texto;
  $("trabalhoTexto").style.color = acao === "tentar" || /^✖/.test(texto) ? "#b91c1c" : texto.startsWith("✔") ? "#15803d" : "";
  acaoTrabalho = acao;
  botao.hidden = !acao;
  botao.textContent = { ver: "Ver andamento", continuar: "Continuar", tentar: "Tentar de novo" }[acao] || "";
  // Planilha montada pronta: o único botão é baixar. Lançamento terminado: o relatório fica como link discreto.
  const terminou = job.status !== "rodando" && gi < 0;
  $("montada").hidden = !(montar && terminou && ok && !acao);
  $("relatorio").hidden = !(!montar && !comparar && terminou && (ok || erros) && !acao);
  caixa.style.display = "block";
}

$("continuar").addEventListener("click", async () => {
  if (acaoTrabalho === "ver") {
    // o painel do andamento fica na página do SIAGE: traz a aba do SIAGE para a frente
    const [aba] = await chrome.tabs.query({ url: "https://professor.see.pb.gov.br/*" });
    if (aba) { await chrome.tabs.update(aba.id, { active: true }); if (aba.windowId) chrome.windows.update(aba.windowId, { focused: true }).catch(() => {}); }
    return;
  }
  const aba = await abaDoSiage();
  if (!aba) return mostrar("Abra o SIAGE (professor.see.pb.gov.br) nesta aba.", "erro");
  const { job } = await chrome.storage.local.get("job");
  if (!job) return mostrarTrabalho();
  if ($("senha").value) await chrome.storage.session.set({ senha: $("senha").value });
  // "Tentar de novo": as turmas com erro voltam para a fila
  if (acaoTrabalho === "tentar") job.grupos.forEach((g) => {
    if (g.estado !== "erro") return;
    g.estado = "pendente"; g.msg = ""; g.tentativas = 0; g.buscas = 0; g.reaberturas = 0; delete g.rel; delete g.turmaId;
  });
  job.status = "rodando";
  job.teste = false;
  await chrome.storage.local.set({ job });
  await acordarMotor(aba);
  mostrar("Continuando. Acompanhe o painel na página do SIAGE.", "ok");
  mostrarTrabalho();
});
$("limpar").addEventListener("click", async () => {
  await chrome.storage.local.remove("job");
  await chrome.storage.session.remove("senha");
  mostrarTrabalho();
});

async function comecar(modo, extra = {}) {
  let { grupos, erros } = atualizarPrevia();
  if (erros.length) return mostrar(atualizarPrevia().ref ? "Esta planilha é de outro modelo: use Montar planilha para criar a planilha padrão com as turmas dela." : "Corrija os problemas marcados em vermelho.", "erro");
  // Turma sem nenhuma nota na planilha: nada a lançar (e nada é apagado nela, por segurança)
  if (modo === "lancar") grupos = grupos.filter((g) => g.alunos.some((a) => window.Planilha.contarNotas(a)));
  if (!grupos.length) return mostrar(linhasDoArquivo ? "A planilha não tem nenhuma nota preenchida." : "Escolha a planilha de notas.", "erro");
  const aba = await abaDoSiage();
  if (!aba) return mostrar("Abra o SIAGE (professor.see.pb.gov.br) nesta aba e tente de novo.", "erro");
  const { job: antigo } = await chrome.storage.local.get("job");
  if (antigo && antigo.status === "rodando") return mostrar("Já há um lançamento em andamento. Pare pelo painel da página antes.", "erro");
  const teste = false;
  if (teste) grupos.splice(1);
  await chrome.storage.session.set({ senha: $("senha").value });
  if (modo === "comparar") await chrome.storage.local.set({ arquivo: arquivoEscolhido });
  await chrome.storage.local.set({ job: { status: "rodando", modo, teste, parcial: $("parcial").checked, editarLancadas: $("editarLancadas").checked, conferirTudo: !!extra.conferirTudo, bimestreEscolhido: "planilha", grupos, criado: Date.now() } });
  try {
    await acordarMotor(aba);
    mostrar("Começou! Acompanhe o painel no canto da página do SIAGE. Pode fechar esta janela.", "ok");
  } catch (e) {
    mostrar("Erro: " + e.message, "erro");
  }
  mostrarTrabalho();
}
$("iniciar").addEventListener("click", () => comecar("lancar"));
// As turmas já lançadas antes não são abertas de novo. "Conferir todas as turmas no SIAGE" abre todas mesmo assim.
$("conferirTudo").addEventListener("click", (ev) => { ev.preventDefault(); comecar("lancar", { conferirTudo: true }); });

// ---------- Montar/atualizar a planilha pelas turmas do SIAGE ----------
// Bimestre: círculos 1º 2º 3º 4º (nenhum vem marcado)
$("bimMontar").querySelectorAll("span").forEach((b) => b.addEventListener("click", () => {
  $("bimMontar").querySelectorAll("span").forEach((x) => x.classList.toggle("on", x === b));
  $("bimMontar").dataset.valor = b.dataset.b;
}));
$("montar").addEventListener("click", async () => {
  let grupos = [], referencia = null;
  let temArquivo = !!linhasDoArquivo;
  if (temArquivo && arquivosEscolhidos.length > 1) return mostrar("Para montar ou completar a planilha, escolha só uma planilha (as várias de uma vez servem para lançar notas).", "erro");
  if (temArquivo) {
    const r = atualizarPrevia();
    if (r.ref) { referencia = r.ref; temArquivo = false; } // outro modelo: só diz quais turmas entram
    else if (r.erros.length) return mostrar("Corrija os problemas marcados em vermelho (ou tire a planilha para montar uma nova).", "erro");
  }
  if (temArquivo) {
    const r = atualizarPrevia();
    if (!/\.xlsx$/i.test(arquivoEscolhido.nome)) return mostrar("Para completar uma planilha ela precisa ser .xlsx. Sem planilha escolhida, a extensão monta uma nova.", "erro");
    grupos = r.grupos;
  }
  if (!temArquivo && !$("bimMontar").dataset.valor) return mostrar("Escolha o bimestre da planilha nova (1º, 2º, 3º ou 4º).", "erro");
  const aba = await abaDoSiage();
  if (!aba) return mostrar("Abra o SIAGE (professor.see.pb.gov.br) nesta aba e tente de novo.", "erro");
  const { job: antigo } = await chrome.storage.local.get("job");
  if (antigo && antigo.status === "rodando") return mostrar("Já há um trabalho em andamento. Pare pelo painel da página antes.", "erro");
  const bimestreMontar = grupos.length ? grupos[0].bimestre : +$("bimMontar").dataset.valor;
  if (temArquivo) await chrome.storage.local.set({ arquivo: arquivoEscolhido }); else await chrome.storage.local.remove("arquivo");
  await chrome.storage.local.set({ job: { status: "rodando", modo: "montar", teste: false, bimestreEscolhido: "planilha", bimestreMontar, listado: false, temArquivo, referencia, grupos, criado: Date.now() } });
  try {
    await acordarMotor(aba);
    mostrar("Começou! A extensão vai ler a Listagem de Turmas e os alunos de cada turma. Nenhuma nota é digitada.", "ok");
  } catch (e) {
    mostrar("Erro: " + e.message, "erro");
  }
  mostrarTrabalho();
});
$("montada").addEventListener("click", async () => {
  const { job, arquivo } = await chrome.storage.local.get(["job", "arquivo"]);
  try {
    let bytes = null;
    const bim = job.bimestreMontar || (job.grupos.find((g) => g.bimestre) || {}).bimestre || "";
    const nome = `NOTAS ${bim}º BIMESTRE - SIAGE${job.professor ? " - " + job.professor : ""}.xlsx`;
    if (job.temArquivo) {
      if (!arquivo) return mostrar("Não achei a planilha usada. Escolha-a de novo e monte outra vez.", "erro");
      const bin = atob(arquivo.base64);
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    }
    const modelo = new Uint8Array(await (await fetch(chrome.runtime.getURL("modelo.xlsx"))).arrayBuffer());
    const { bytes: saida, resumo } = window.Montar.montarPlanilha(job, bytes, modelo);
    baixarBytes(saida, nome);
    const partes = [];
    if (resumo.abasNovas.length) partes.push(`${resumo.abasNovas.length} aba(s) nova(s): ${resumo.abasNovas.join(", ")}`);
    else partes.push("Nenhuma turma nova: todas já tinham aba");
    if (job.temArquivo) partes.push(`${resumo.corrigidos} nome(s) corrigido(s), ${resumo.acrescentados} aluno(s) acrescentado(s), ${resumo.verificar} para conferir (coluna "Atualização SIAGE")`);
    if (resumo.abasTiradas.length) partes.push(`Sem avaliação no ${job.bimestreMontar}º bimestre, saíram da planilha: ${resumo.abasTiradas.join(", ")}`);
    const semAval = job.grupos.filter((g) => g.estado === "fora" && g.novo);
    if (semAval.length) partes.push(`Sem avaliação no ${job.bimestreMontar}º bimestre, não ganharam aba: ${semAval.map((g) => `${g.turma} · ${g.componente}`).join(", ")}`);
    if (resumo.semEspaco.length) partes.push(`Sem linhas vagas para os alunos novos, não mexi em: ${resumo.semEspaco.join(", ")}`);
    const erros = job.grupos.filter((g) => g.estado === "erro");
    if (erros.length) partes.push(`Turmas com erro (ficaram de fora): ${erros.map((g) => `${g.turma} · ${g.componente}`).join(", ")}`);
    partes.push("Abra o arquivo no Excel ou Google Sheets e salve antes de usar na extensão (as fórmulas são recalculadas ao abrir).");
    mostrar(partes.join(".\n"), "ok");
  } catch (e) {
    mostrar("Não consegui montar a planilha: " + e.message, "erro");
  }
});

// Relatório do lançamento de notas (mesmas cores da planilha de notas)
$("relatorio").addEventListener("click", async (e) => {
  e.preventDefault();
  const { job } = await chrome.storage.local.get("job");
  if (!job) return;
  const d = new Date(), dd = (n) => String(n).padStart(2, "0");
  baixarBytes(window.Relatorio.relatorioLancamento(job, d), `relatorio-notas-${d.getFullYear()}-${dd(d.getMonth() + 1)}-${dd(d.getDate())}.xlsx`);
});

function baixarBytes(dados, nome) {
  const blob = new Blob([dados], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = nome;
  document.body.appendChild(a); // fora da página o Chrome pode ignorar o nome do arquivo
  a.click();
  setTimeout(() => { a.remove(); URL.revokeObjectURL(a.href); }, 1000);
}
function baixar(wb, nome) {
  const blob = new Blob([XLSX.write(wb, { bookType: "xlsx", type: "array" })], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = nome;
  document.body.appendChild(a); // fora da página o Chrome pode ignorar o nome do arquivo
  a.click();
  setTimeout(() => { a.remove(); URL.revokeObjectURL(a.href); }, 1000);
}

// O popup pode ficar aberto enquanto a extensão trabalha: atualiza sozinho quando o andamento muda
chrome.storage.onChanged.addListener((mud, area) => { if (area === "local" && mud.job) mostrarTrabalho(); });

chrome.storage.local.get(["teste", "parcial", "editarLancadas"], (cfg) => {
  $("parcial").checked = !!cfg.parcial;
  $("editarLancadas").checked = !!cfg.editarLancadas;
  atualizarPrevia();
  mostrarTrabalho();
});
