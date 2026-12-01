const $ = (id) => document.getElementById(id);
const norm = (s) => (s || "").toString().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
const dataBR = (iso) => iso.split("-").reverse().join("/");

// Períodos (bimestres) do calendário da rede estadual, em calendario.js; são as mesmas datas do SIAGE.
const PERIODOS = CALENDARIO.bimestres;
const periodoPelaData = (iso) => (PERIODOS.find((x) => iso >= x.ini && iso <= x.fim) || {}).n || null;

let linhasDoArquivo = null; // linhas lidas da planilha escolhida (tem prioridade sobre o texto colado)

function lerData(v) {
  if (v instanceof Date) return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, "0")}-${String(v.getDate()).padStart(2, "0")}`;
  const s = String(v || "").trim();
  let m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})$/);
  if (m) {
    let [, d, mo, a] = m;
    if (a.length === 2) a = "20" + a;
    const dt = new Date(+a, +mo - 1, +d);
    if (dt.getMonth() !== +mo - 1) return null;
    return `${a}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`;
  }
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

// Recebe linhas (arrays de células) e monta os grupos turma+componente
// filtro: { de, ate } em aaaa-mm-dd; sem filtro usa as datas escolhidas na tela
function montarGrupos(linhas, filtro) {
  const de = filtro ? filtro.de : $("de").value, ate = filtro ? filtro.ate : $("ate").value;
  const erros = [];
  let col = { data: 0, tempos: 1, turma: 2, componente: 3 };
  let inicio = 0;
  const cab = (linhas[0] || []).map(norm);
  if (cab.some((c) => c === "data")) {
    const achar = (re) => cab.findIndex((c) => re.test(c));
    col = { data: achar(/^data$/), tempos: achar(/^tempo/), turma: achar(/^turma/), componente: achar(/^(componente|disciplina)/) };
    inicio = 1;
  }
  const grupos = new Map();
  for (let i = inicio; i < linhas.length; i++) {
    const l = linhas[i] || [];
    if (!l.some((c) => String(c ?? "").trim())) continue;
    const data = lerData(l[col.data]);
    if (!data) { erros.push(`Linha ${i + 1}: data não reconhecida`); continue; }
    if ((de && data < de) || (ate && data > ate)) continue;
    const tempos = (String(l[col.tempos] ?? "").match(/\d+/g) || []).filter((t) => +t > 0 && +t < 20);
    if (!tempos.length) { erros.push(`Linha ${i + 1}: falta o tempo`); continue; }
    const turma = col.turma >= 0 ? String(l[col.turma] ?? "").trim() || null : null;
    const componente = col.componente >= 0 ? String(l[col.componente] ?? "").trim() || null : null;
    const chave = norm(turma) + "|" + norm(componente);
    if (!grupos.has(chave)) grupos.set(chave, { turma, componente, turmaId: null, aulas: [], porData: new Map() });
    const g = grupos.get(chave);
    if (g.porData.has(data)) {
      const a = g.porData.get(data);
      tempos.forEach((t) => { if (!a.tempos.includes(t)) a.tempos.push(t); });
    } else {
      const a = { data, tempos, estado: "pendente", msg: "" };
      g.porData.set(data, a);
      g.aulas.push(a);
    }
  }
  const escolhido = "auto"; // o período sai sempre da data
  const lista = [...grupos.values()].filter((g) => g.aulas.length).map(({ porData, ...g }) => {
    g.aulas.sort((a, b) => a.data.localeCompare(b.data));
    g.aulas.forEach((a) => { a.periodo = escolhido === "auto" ? periodoPelaData(a.data) : +escolhido; });
    return g;
  });
  return { grupos: lista, erros };
}

function linhasDoTexto(texto) {
  return texto.split(/\r?\n/).map((l) => (l.includes("\t") ? l.split("\t") : (() => {
    // sem TAB: "23/07/2026 1,2" (só data e tempos)
    const m = l.trim().match(/^(\S+)\s+(.*)$/);
    return m ? [m[1], m[2]] : [l];
  })()));
}

function atual(filtro) {
  if (linhasDoArquivo) return montarGrupos(linhasDoArquivo, filtro);
  return montarGrupos(linhasDoTexto($("lista").value), filtro);
}

function atualizarPrevia() {
  const { grupos, erros } = atual();
  const el = $("previa");
  el.innerHTML = "";
  const semPeriodo = grupos.flatMap((g) => g.aulas.filter((a) => !a.periodo).map((a) => dataBR(a.data)));
  if (semPeriodo.length) erros.unshift(`Sem período (fora do ano letivo): ${semPeriodo.slice(0, 5).join(", ")}${semPeriodo.length > 5 ? "…" : ""}`);
  erros.slice(0, 8).forEach((e) => { const d = document.createElement("div"); d.className = "erro"; d.textContent = e; el.append(d); });
  if (!linhasDoArquivo) chrome.storage.local.set({ lista: $("lista").value });
  return { grupos, erros };
}

$("arquivo").addEventListener("change", async () => {
  const f = $("arquivo").files[0];
  $("nomeArquivo").textContent = f ? f.name : "nenhuma escolhida";
  $("nomeArquivo").className = "";
  if (!f) { linhasDoArquivo = null; atualizarPrevia(); return; }
  try {
    const buf = await f.arrayBuffer();
    let wb;
    if (/\.(csv|txt)$/i.test(f.name)) {
      // CSV do Excel pode vir em UTF-8 ou em Windows-1252
      let texto;
      try { texto = new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch (e) { texto = new TextDecoder("windows-1252").decode(buf); }
      wb = XLSX.read(texto.replace(/^\uFEFF/, ""), { type: "string", cellDates: true });
    } else {
      wb = XLSX.read(buf, { type: "array", cellDates: true });
    }
    const ws = wb.Sheets[wb.SheetNames[0]];
    linhasDoArquivo = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, dateNF: "dd/mm/yyyy", defval: "" });
  } catch (e) {
    linhasDoArquivo = null;
    mostrar("Não consegui ler a planilha: " + e.message, "erro");
  }
  atualizarPrevia();
});
$("lista").addEventListener("input", () => { linhasDoArquivo = null; $("arquivo").value = ""; $("nomeArquivo").textContent = "nenhuma escolhida"; atualizarPrevia(); });
// Arraste e solte: a planilha solta vira a escolhida, como pelo botão
for (const alvo of [$("soltar"), document.querySelector("label.arquivo")]) {
  alvo.addEventListener("dragover", (e) => { e.preventDefault(); $("soltar").classList.add("sobre"); });
  alvo.addEventListener("dragleave", () => $("soltar").classList.remove("sobre"));
  alvo.addEventListener("drop", (e) => {
    e.preventDefault(); $("soltar").classList.remove("sobre");
    const f = e.dataTransfer.files[0];
    if (!f) return;
    const dt = new DataTransfer(); dt.items.add(f);
    $("arquivo").files = dt.files;
    $("arquivo").dispatchEvent(new Event("change"));
  });
}
const hoje = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
$("de").addEventListener("change", () => { chrome.storage.local.set({ de: $("de").value }); atualizarPrevia(); });
$("ate").addEventListener("change", atualizarPrevia);

function mostrar(texto, classe) { $("status").className = classe || ""; $("status").textContent = texto; }

async function abaDoSiage() {
  const [aba] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!aba || !/^https:\/\/professor\.see\.pb\.gov\.br\//.test(aba.url || "")) return null;
  return aba;
}
async function acordarMotor(aba) {
  try { await chrome.tabs.sendMessage(aba.id, { tipo: "ping" }); }
  catch (e) { await chrome.scripting.executeScript({ target: { tabId: aba.id }, files: ["runner.js"] }); await new Promise((r) => setTimeout(r, 300)); }
  await chrome.tabs.sendMessage(aba.id, { tipo: "iniciar" });
}

// 6.0.10: uma linha com a situação do registro (o andamento de cada turma fica no painel do SIAGE)
// Registrando a turma X de N · parado na turma X de N · N aulas não registradas · tudo em dia
let acaoTrabalho = "";
async function mostrarTrabalho() {
  const { job } = await chrome.storage.local.get("job");
  const caixa = $("trabalho"), botao = $("continuar");
  if (!job || job.leitura || job.status === "lido" || job.teste) { caixa.style.display = "none"; return; }
  const gi = job.grupos.findIndex((g) => g.aulas.some((a) => a.estado === "pendente"));
  const erros = job.grupos.reduce((n, g) => n + g.aulas.filter((a) => a.estado === "erro").length, 0);
  const n = job.grupos.length;
  let texto, acao = "";
  if (job.status === "rodando") { texto = `● Registrando a turma ${Math.max(gi, 0) + 1} de ${n}`; acao = "ver"; }
  else if (gi >= 0) { texto = `Registro parado na turma ${gi + 1} de ${n}`; acao = "continuar"; }
  else if (erros) { texto = `✖ ${erros === 1 ? "1 aula não foi registrada" : `${erros} aulas não foram registradas`}`; acao = "tentar"; }
  else texto = `✔ Tudo em dia até ${dataCurta(job.fim || job.criado)}`;
  $("trabalhoTexto").textContent = texto;
  $("trabalhoTexto").style.color = acao === "tentar" ? "#b91c1c" : !acao ? "#15803d" : "";
  acaoTrabalho = acao;
  botao.hidden = !acao;
  botao.textContent = { ver: "Ver andamento", continuar: "Continuar", tentar: "Tentar de novo" }[acao] || "";
  caixa.style.display = "block";
}
const dataCurta = (t) => new Date(t).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
chrome.storage.onChanged.addListener((mud, area) => { if (area === "local" && mud.job) mostrarTrabalho(); });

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
  // "Tentar de novo": as aulas com erro voltam para a fila
  if (acaoTrabalho === "tentar") job.grupos.forEach((g) => {
    if (!g.aulas.some((a) => a.estado === "erro")) return;
    g.aulas.forEach((a) => { if (a.estado === "erro") { a.estado = "pendente"; a.msg = ""; } });
    g.buscas = 0; g.reaberturas = 0;
  });
  job.status = "rodando";
  job.teste = false;
  delete job.fim;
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

// Cada turma começa depois da última aula lançada no SIAGE (o motor lê na aba Frequência) e vai até hoje.
// extra.linhas: aulas montadas pela extensão (sem elas, usa a planilha escolhida)
async function comecar(extra) {
  const filtro = { de: "", ate: hoje() };
  const linhas = extra.linhas || linhasDoArquivo;
  const { grupos, erros } = montarGrupos(linhas || [], filtro);
  if (!grupos.length) return mostrar("Não há aulas até hoje para registrar.", "erro");
  if (erros.length) { if (!extra.linhas) atualizarPrevia(); return mostrar("Corrija os problemas da planilha marcados em vermelho.", "erro"); }
  const aba = await abaDoSiage();
  if (!aba) return mostrar("Abra o SIAGE (professor.see.pb.gov.br) nesta aba e tente de novo.", "erro");
  await chrome.storage.session.set({ senha: $("senha").value });
  await chrome.storage.local.set({ job: {
    status: "rodando", teste: false, modo: "atualizar", auto: true, grupos, criado: Date.now(),
    resumo: extra.resumo || [], avisos: extra.avisos || [], fimSemestre1: CALENDARIO.fimDoPrimeiroSemestre,
    leitura: !!extra.leitura, // 6.0.0: só lê turmas e alunos, sem registrar (botão lilás)
    conferirTudo: !!extra.conferirTudo, // 6.0.9: abre todas as turmas, sem confiar na última data guardada
  } });
  try {
    await acordarMotor(aba);
    if (!extra.leitura) mostrar("Começou! Acompanhe o painel na página do SIAGE.", "ok");
  } catch (e) {
    mostrar("Erro: " + e.message, "erro");
  }
  mostrarTrabalho();
}

// 6.0.9: a extensão guarda a última aula registrada de cada turma e só abre as que têm aula nova.
// "Conferir todas as turmas no SIAGE" faz a verificação completa (ex.: aula apagada ou lançada à mão).
let conferirTudo = false;
$("conferirTudo").addEventListener("click", (ev) => {
  ev.preventDefault();
  if ($("auto").disabled) return;
  conferirTudo = true;
  $("auto").click();
});

$("auto").addEventListener("click", async () => {
  const tudo = conferirTudo;
  conferirTudo = false;
  if (!$("senha").value) return mostrar("Digite a senha do SIAGE primeiro.", "erro");
  const aba = await abaDoSiage();
  if (!aba) return mostrar("Abra o SIAGE (professor.see.pb.gov.br) nesta aba e tente de novo.", "erro");
  const { job: antigo } = await chrome.storage.local.get("job");
  if (antigo && antigo.status === "rodando") return mostrar("Já há um registro em andamento. Pare pelo painel da página antes.", "erro");
  if (typeof fecharCaixaFaltas === "function") fecharCaixaFaltas();
  const botao = $("auto");
  botao.disabled = true;
  try {
    // Planilha escolhida por você tem prioridade; sem ela, a extensão monta as aulas pelo horário
    if (linhasDoArquivo && !g.linhas) {
      await comecar({ resumo: [`Planilha escolhida: ${$("nomeArquivo").textContent}`], conferirTudo: tudo });
    } else {
      mostrar("Lendo suas turmas no SIAGE…");
      const r = await aulasAutomaticas(aba);
      await comecar({ ...r, conferirTudo: tudo });
    }
  } catch (e) {
    mostrar("Não consegui montar suas aulas: " + e.message, "erro");
  } finally {
    botao.disabled = false;
  }
});

chrome.storage.local.get(["lista", "teste", "periodo", "de"], (cfg) => {
  $("de").value = cfg.de || "";
  $("ate").value = hoje();
  $("lista").value = ""; // não há mais quadro para colar linhas
  $("periodo").value = "auto";
  atualizarPrevia();
  mostrarTrabalho();
});

// Painel lateral: o ícone da extensão fecha o painel quando ele já está aberto
chrome.windows.getCurrent().then((j) => {
  const porta = chrome.runtime.connect({ name: "painel:" + j.id });
  porta.onMessage.addListener((m) => { if (m === "fechar") window.close(); });
}).catch(() => {});
