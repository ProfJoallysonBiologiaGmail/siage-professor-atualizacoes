const $ = (id) => document.getElementById(id);
const { montarDeAbas, CAMPOS } = window.Planilha;

let linhasDoArquivo = null;
let arquivoEscolhido = null; // { nome, base64 } guardado para gerar a planilha atualizada depois da comparação
let arquivosEscolhidos = []; // várias planilhas de uma vez (ex.: uma por bimestre); arquivoEscolhido = a primeira
let unica = null; // planilha única (todos os bimestres): o bimestre a lançar é escolhido aqui, sem valor inicial
let bimLancar = []; // 29/12 (professor): pode marcar mais de um bimestre; lança do menor para o maior

function atual() {
  if (!linhasDoArquivo) return { grupos: [], erros: [] };
  return montarDeAbas(linhasDoArquivo, "planilha"); // bimestre sempre do topo da aba ("Bimestre:") ou da coluna Bimestre
}

function atualizarPrevia() {
  const { grupos, erros } = atual();
  const el = $("previa"), res = $("resumo");
  el.innerHTML = ""; res.innerHTML = "";
  $("linhaBim").hidden = !unica;
  $("montar").textContent = unica ? "Atualizar minha planilha pelo SIAGE" : "Baixar planilha pelo SIAGE";
  $("detalhes").hidden = !grupos.length;
  if (unica && !bimLancar.length) { res.textContent = "Marque o(s) bimestre(s) que vai lançar."; return { grupos: [], erros: [] }; }
  if (grupos.length) {
    const P = window.Planilha;
    const comNota = grupos.filter((g) => g.alunos.some((a) => P.contarNotas(a)));
    const notas = grupos.reduce((n, g) => n + g.alunos.reduce((m, a) => m + P.contarNotas(a), 0), 0);
    const apagar = comNota.reduce((n, g) => n + g.alunos.reduce((m, a) => m + P.contarApagar(a), 0), 0);
    const lista = [...new Set(grupos.map((g) => Number(g.bimestre)))].sort();
    for (const b of lista) {
      const gs = comNota.filter((g) => Number(g.bimestre) === b);
      const n = gs.reduce((t, g) => t + g.alunos.reduce((m, a) => m + P.contarNotas(a), 0), 0);
      const linha = document.createElement("div");
      linha.innerHTML = `<b>${b}º bimestre</b> · ${n} nota(s) em ${gs.length} turma(s)`;
      res.append(linha);
    }
    if (apagar) { const a = document.createElement("div"); a.className = "aviso"; a.textContent = `⚠ ${apagar} campo(s) em branco: a nota que estiver no SIAGE nesses campos será apagada.`; res.append(a); }
    el.append(grupos.map((g) => `• ${g.turma} · ${g.componente}: ${g.alunos.filter((a) => P.contarNotas(a)).length} de ${g.todos.length} com nota`).join("\n"));
  }
  erros.slice(0, 8).forEach((e) => { const d = document.createElement("div"); d.className = "erro"; d.textContent = e; res.append(d); });
  if (erros.length > 8) { const d = document.createElement("div"); d.className = "erro"; d.textContent = `…e mais ${erros.length - 8} problema(s).`; res.append(d); }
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
    // Planilha única (todos os bimestres): lê só o bimestre escolhido no painel
    if (window.Unica && window.Unica.ehUnica(wb)) { unica = { wb }; return [].concat(...bimLancar.map((b) => window.Unica.linhasDoBimestre(wb, b))); }
    // Uma lista de linhas por aba (pode haver uma aba por turma)
    return window.Planilha.completarBimestre(wb.SheetNames.map((n) => ({ nome: n, linhas: XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: "" }) })));
  }
}
const paraBytes = (b64) => { const bin = atob(b64), bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); return bytes.buffer; };
// Junta as abas de todas as planilhas escolhidas: cada turma/bimestre vira um grupo próprio
function lerPlanilhas(lista) {
  linhasDoArquivo = []; unica = null;
  for (const a of lista) {
    try { linhasDoArquivo.push(...abasDaPlanilha(a.nome, paraBytes(a.base64))); }
    catch (e) { mostrar(`Não consegui ler a planilha ${a.nome}: ` + e.message, "erro"); }
  }
  if (!linhasDoArquivo.length && !unica) linhasDoArquivo = null;
  if (unica && lista.length > 1) { unica = null; linhasDoArquivo = null; mostrar("A planilha com todos os bimestres vai sozinha: escolha só ela.", "erro"); }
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
  const fs = [...(e.dataTransfer.files || [])].filter((x) => /\.(xlsx|xlsm|xls|csv)$/i.test(x.name));
  if (fs.length) escolherArquivos(fs); else mostrar("Solte um arquivo de planilha (.xlsx, .xlsm, .xls ou .csv).", "erro");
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
  bimLancar = []; $("bimLancar").querySelectorAll("span").forEach((x) => x.classList.remove("on"));
  $("arquivo").value = ""; // permite escolher o mesmo arquivo de novo depois de alterá-lo
  chrome.storage.local.set({ planilhasEscolhidas: lista }).catch(() => {});
  chrome.storage.local.remove("planilhaEscolhida").catch(() => {});
  mostrarNomes();
  $("tirarPlanilha").style.display = "";
  lerPlanilhas(lista);
}
$("tirarPlanilha").addEventListener("click", () => {
  arquivoEscolhido = null; arquivosEscolhidos = []; linhasDoArquivo = null; unica = null; bimLancar = []; $("bimLancar").querySelectorAll("span").forEach((x) => x.classList.remove("on"));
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
  if (unica && !bimLancar.length) return mostrar("Marque o(s) bimestre(s) que vai lançar.", "erro");
  let { grupos, erros } = atualizarPrevia();
  if (erros.length) return mostrar("Corrija os problemas marcados em vermelho.", "erro");
  // Turma sem nenhuma nota na planilha: nada a lançar (e nada é apagado nela, por segurança)
  if (modo === "lancar") grupos = grupos.filter((g) => g.alunos.some((a) => window.Planilha.contarNotas(a)));
  // Vários bimestres: o SIAGE pede os anteriores lançados primeiro, então vai do menor para o maior
  grupos = grupos.map((g, i) => [g, i]).sort((a, b) => (Number(a[0].bimestre) - Number(b[0].bimestre)) || (a[1] - b[1])).map((x) => x[0]);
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
$("bimLancar").querySelectorAll("span").forEach((b) => b.addEventListener("click", () => {
  b.classList.toggle("on");
  bimLancar = [...$("bimLancar").querySelectorAll("span.on")].map((x) => +x.dataset.b).sort();
  mostrar("");
  if (arquivosEscolhidos.length) lerPlanilhas(arquivosEscolhidos);
}));
// As turmas já lançadas antes não são abertas de novo. "Conferir todas as turmas no SIAGE" abre todas mesmo assim.
$("conferirTudo").addEventListener("click", (ev) => { ev.preventDefault(); comecar("lancar", { conferirTudo: true }); });

// ---------- Planilha única pelo SIAGE (baixar nova ou atualizar a que já uso) ----------
$("montar").addEventListener("click", async () => {
  const atualizar = !!unica;
  const aba = await abaDoSiage();
  if (!aba) return mostrar("Abra o SIAGE (professor.see.pb.gov.br) nesta aba e tente de novo.", "erro");
  const { job: antigo } = await chrome.storage.local.get("job");
  if (antigo && antigo.status === "rodando") return mostrar("Já há um trabalho em andamento. Pare pelo painel da página antes.", "erro");
  if (atualizar) await chrome.storage.local.set({ arquivo: arquivoEscolhido }); else await chrome.storage.local.remove("arquivo");
  await chrome.storage.local.set({ job: { status: "rodando", modo: "montar", unica: true, atualizar, teste: false, bimestreEscolhido: "planilha", bimestreMontar: 1, listado: false, temArquivo: false, referencia: null, grupos: [], criado: Date.now() } });
  try {
    await acordarMotor(aba);
    mostrar("Lendo suas turmas e alunos no SIAGE. Nenhuma nota é digitada.", "ok");
  } catch (e) {
    mostrar("Erro: " + e.message, "erro");
  }
  mostrarTrabalho();
});
const lerRecurso = async (nome) => new Uint8Array(await (await fetch(chrome.runtime.getURL(nome))).arrayBuffer());
$("montada").addEventListener("click", async () => {
  const { job, arquivo } = await chrome.storage.local.get(["job", "arquivo"]);
  try {
    const P = window.Planilha, U = window.Unica, nrm = P.norm;
    const lidos = job.grupos.filter((g) => g.estado === "ok" && g.siage && g.siage.length);
    const contagem = {};
    lidos.forEach((g) => { contagem[nrm(g.componente)] = (contagem[nrm(g.componente)] || 0) + 1; });
    const principal = Object.entries(contagem).sort((a, b) => b[1] - a[1])[0]?.[0];
    let antigas = {};
    if (job.atualizar) {
      if (!arquivo) return mostrar("Não achei a planilha usada. Escolha-a de novo e atualize outra vez.", "erro");
      antigas = U.lerUnica(XLSX.read(paraBytes(arquivo.base64), { type: "array" }));
    }
    const resumo = { turmasNovas: [], alunosNovos: 0 };
    const usadas = new Set();
    const turmas = lidos.slice().sort((a, b) => (nrm(a.componente) === principal ? 0 : 1) - (nrm(b.componente) === principal ? 0 : 1) || (a.turma + a.componente).localeCompare(b.turma + b.componente, "pt-BR", { numeric: true }))
      .map((g) => {
        const chave = nrm(g.turma) + "|" + nrm(g.componente), velha = antigas[chave];
        usadas.add(chave);
        const valores = {};
        (velha ? velha.alunos : []).forEach((a) => (valores[nrm(a.nome)] = a.valores));
        const alunos = g.siage.map(P.caixaAlta).map((nome) => ({ nome, valores: valores[nrm(nome)] }));
        if (velha) {
          const ja = new Set(alunos.map((a) => nrm(a.nome)));
          resumo.alunosNovos += alunos.filter((a) => !valores[nrm(a.nome)]).length;
          velha.alunos.forEach((a) => { if (!ja.has(nrm(a.nome))) alunos.push(a); }); // quem saiu do SIAGE continua na planilha
        } else if (job.atualizar) resumo.turmasNovas.push(`${g.turma} · ${g.componente}`);
        const bims = [...new Set([...(g.bimestres || [1, 2, 3, 4]), ...(velha ? velha.bimestres : [])])].sort();
        return { turma: g.turma, componente: g.componente, aba: window.Montar.nomeDeAba(g.turma, g.componente, principal, new Set()), bimestres: bims, alunos, totais: velha ? velha.totais : {} };
      });
    // turmas da planilha antiga que não vieram do SIAGE: continuam como estavam (nada é apagado)
    Object.entries(antigas).forEach(([k, t]) => { if (!usadas.has(k)) turmas.push(t); });
    if (!turmas.length) return mostrar("Não li nenhuma turma no SIAGE.", "erro");
    const vba = { info: await lerRecurso("vba/dirinfo.bin"), siage: new TextDecoder().decode(await lerRecurso("vba/SIAGE.bas")), thisWorkbook: new TextDecoder().decode(await lerRecurso("vba/ThisWorkbook.cls")) };
    const ano = new Date().getFullYear();
    const saida = U.montar({ turmas, professor: job.professor || "", ano, sel: 1, vba });
    baixarBytes(saida, `NOTAS ${ano} - SIAGE${job.professor ? " - " + job.professor : ""}.xlsm`);
    const partes = [job.atualizar ? `Planilha atualizada: ${turmas.length} turma(s), as notas digitadas foram mantidas` : `Planilha com ${turmas.length} turma(s) baixada`];
    if (job.atualizar && resumo.turmasNovas.length) partes.push(`Turmas novas: ${resumo.turmasNovas.join(", ")}`);
    if (job.atualizar && resumo.alunosNovos) partes.push(`${resumo.alunosNovos} aluno(s) novo(s)`);
    const erros = job.grupos.filter((g) => g.estado === "erro");
    if (erros.length) partes.push(`Com erro, ficaram de fora: ${erros.map((g) => `${g.turma} · ${g.componente}`).join(", ")}`);
    mostrar(partes.join(".\n") + ".", "ok");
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
