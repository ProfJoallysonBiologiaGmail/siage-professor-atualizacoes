// "Gerar minhas aulas 2026": lê o nome e as turmas do professor no SIAGE, acha as aulas dele
// no horário geral da escola (horario-geral.js, ou PDFs novos do PROFTECH) e monta as aulas
// de todos os dias letivos do calendário, em uma planilha "<NOME> - AULAS 2026.xlsx".
pdfjsLib.GlobalWorkerOptions.workerSrc = "lib/pdf.worker.min.js";
const URL_LISTAGEM = "https://professor.see.pb.gov.br/diario/minhas-turmas/listagem-turmas";
const CABECALHO = ["Data", "Tempos", "Turma", "Componente", "Dia da semana"];
const NOME_DIA = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const DIA_PLANILHA = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const g = { siage: null, dias: null, pdf: false, prof: "", mapa: {}, linhas: null };
// Sem PDFs escolhidos, vale o horário geral que vem na extensão (1º semestre até 23/07, 2º a partir de 24/07)
const usarHorarioEmbutido = () => { g.dias = HORARIO_GERAL.dias; g.pdf = false; };
usarHorarioEmbutido();

$("gCal").textContent = `${CALENDARIO.nome}: ${CALENDARIO.letivos.length} dias letivos, já dentro da extensão.`;

// ---------- Estado guardado entre aberturas ----------
async function guardar() {
  await chrome.storage.local.set({ gerador: { siage: g.siage, dias: g.pdf ? g.dias : null, pdf: g.pdf, prof: g.prof, mapa: g.mapa, linhas: g.linhas } });
}
function usarLista(linhas) {
  g.linhas = linhas;
  if (linhas) {
    linhasDoArquivo = [CABECALHO, ...linhas];
    $("arquivo").value = "";
    // A planilha gerada já fica anexada, como se tivesse sido escolhida
    $("nomeArquivo").textContent = `${nomeArquivo()} (${linhas.length} aulas)`;
    $("nomeArquivo").className = "gerada";
    $("usandoGerada").style.display = "none";
  } else {
    $("usandoGerada").style.display = "none";
  }
  atualizarPrevia();
}
$("arquivo").addEventListener("change", () => { g.linhas = null; $("usandoGerada").style.display = "none"; guardar(); });
$("lista").addEventListener("input", () => { g.linhas = null; $("usandoGerada").style.display = "none"; guardar(); });

// ---------- 1. Turmas e nome no SIAGE ----------
// Roda dentro da página do SIAGE (Minhas Turmas): percorre as páginas da listagem.
async function lerListagemSiage() {
  const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
  const norm = (s) => (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
  const vis = (e) => !!e && e.offsetParent !== null;
  const linhas = () => [...document.querySelectorAll("tbody tr")].filter((tr) => vis(tr) && !tr.closest("#siage-fila-painel") && tr.querySelectorAll("td").length >= 4);
  for (let i = 0; i < 40 && !linhas().length; i++) await esperar(500);
  if (!linhas().length) return { erro: "Não achei a tabela de turmas na página." };
  const ths = [...document.querySelectorAll("thead th")].map((th) => norm(th.textContent));
  const col = (re, padrao) => { const i = ths.findIndex((t) => re.test(t)); return i >= 0 ? i : padrao; };
  const cT = col(/^turma/, 2), cC = col(/^componente/, 4), cS = col(/semestral/, -1), cSem = col(/^semestre/, -1);
  // Percorre todas as páginas da listagem (ngx-pagination): volta para a 1 e vai clicando
  // no número da página seguinte (ou em "próxima") até não haver mais.
  const assinatura = () => linhas().map((tr) => tr.textContent.replace(/\s+/g, " ").trim()).join("¦");
  const linkPagina = (n) => [...document.querySelectorAll(".ngx-pagination li a, .pagination li a")]
    .find((a) => vis(a) && norm(a.textContent).replace(/page|pagina|you're on/g, "").trim() === String(n));
  const paginaAtual = () => {
    const li = document.querySelector(".ngx-pagination li.current, .pagination li.current, .pagination li.active");
    const n = li ? parseInt(norm(li.textContent).replace(/\D+/g, " ").trim().split(" ").pop(), 10) : NaN;
    return Number.isFinite(n) ? n : null;
  };
  async function irPara(clicar) {
    const antes = assinatura();
    clicar();
    for (let i = 0; i < 40 && assinatura() === antes; i++) await esperar(250);
    await esperar(400);
    return assinatura() !== antes;
  }
  const um = linkPagina(1);
  if (um && paginaAtual() !== 1) await irPara(() => um.click());
  const turmas = [], vistos = new Set();
  let paginas = 0;
  for (let p = 1; p <= 20; p++) {
    for (let i = 0; i < 20 && !linhas().length; i++) await esperar(400);
    paginas = p;
    for (const tr of linhas()) {
      const td = [...tr.querySelectorAll("td")].map((t) => (t.innerText || t.textContent).trim());
      const k = td[cT] + "|" + td[cC];
      if (!td[cT] || vistos.has(k)) continue;
      vistos.add(k);
      const semestre = cS >= 0 && /^sim/i.test(td[cS] || "") ? (/2/.test(td[cSem] || "") ? 2 : 1) : 0;
      turmas.push({ turmaCompleta: td[cT], componente: td[cC], semestre });
    }
    const numero = linkPagina(p + 1);
    const prox = numero || [...document.querySelectorAll("li.pagination-next:not(.disabled) a, .pagination-next:not(.disabled) a")].find(vis);
    if (!prox) break;
    if (!(await irPara(() => prox.click()))) break; // clicou e nada mudou: era a última
  }
  const h4 = document.querySelector("app-listagem-escolas .card-body h4.font-weight-bold, .card-body h4.font-weight-bold");
  // "Exibindo 10 de 22 registros": o total que o SIAGE diz ter
  const m = (document.body.innerText || "").match(/exibindo\s+\d+\s+de\s+(\d+)\s+registro/i);
  return { professor: h4 ? h4.textContent.replace(/\s+/g, " ").trim() : "", turmas, paginas, total: m ? parseInt(m[1], 10) : 0 };
}

async function esperarCarregar(tabId) {
  for (let i = 0; i < 60; i++) {
    const t = await chrome.tabs.get(tabId);
    if (t.status === "complete" && t.url.startsWith(URL_LISTAGEM)) return;
    await new Promise((r) => setTimeout(r, 500));
  }
}

// Lê nome e turmas na aba do SIAGE (vai para "Minhas Turmas" se precisar) e já escolhe o nome no horário
async function lerTurmasNoSiage(aba) {
  if (!(aba.url || "").startsWith(URL_LISTAGEM) || /\/turma\//.test(aba.url)) {
    await chrome.tabs.update(aba.id, { url: URL_LISTAGEM });
    await new Promise((r) => setTimeout(r, 800));
    await esperarCarregar(aba.id);
  }
  // O SIAGE às vezes falha ao passar de página: lê de novo (até 3 vezes) se faltarem turmas em relação ao total
  let result = null;
  for (let t = 0; t < 3; t++) {
    if (t) { await chrome.tabs.update(aba.id, { url: URL_LISTAGEM }); await new Promise((r) => setTimeout(r, 2000)); await esperarCarregar(aba.id); }
    [{ result }] = await chrome.scripting.executeScript({ target: { tabId: aba.id }, func: lerListagemSiage });
    if (result && !result.erro && result.turmas.length && (!result.total || result.turmas.length >= result.total)) break;
  }
  if (!result || result.erro || !result.turmas.length) throw new Error((result && result.erro) || "nenhuma turma encontrada");
  if (result.total && result.turmas.length < result.total) throw new Error(`o SIAGE mostrou só ${result.turmas.length} de ${result.total} turmas; tente de novo em alguns minutos`);
  g.siage = { professor: result.professor, turmas: result.turmas.map((t) => ({ ...t, turma: Horario.turmaCurta(t.turmaCompleta) })) };
  g.siage.paginas = result.paginas || 1;
  g.prof = ""; g.mapa = {};
  await guardar();
  mostrarGerador();
}

// "Só baixar a planilha de aulas": monta e baixa, sem registrar
$("soBaixar").addEventListener("click", async (ev) => {
  ev.preventDefault();
  const aba = await abaDoSiage();
  if (!aba) return ($("gSiage").textContent = "Abra o SIAGE (professor.see.pb.gov.br) nesta aba e tente de novo.", $("gSiage").className = "erro");
  const { job } = await chrome.storage.local.get("job");
  if (job && job.status === "rodando") return ($("gSiage").textContent = "Há um registro em andamento; espere terminar ou pare pelo painel.", $("gSiage").className = "erro");
  $("gSiage").className = ""; $("gSiage").textContent = "Lendo as turmas no SIAGE…";
  try {
    await lerTurmasNoSiage(aba);
    gerar(true);
  } catch (e) {
    $("gSiage").className = "erro";
    $("gSiage").textContent = "Não consegui ler as turmas: " + e.message;
  }
});

// "Registrar presenças automaticamente": lê o SIAGE e monta as aulas, sem baixar.
// Componentes em dúvida (⚠) ficam de fora, para não lançar aula na turma errada.
async function aulasAutomaticas(aba) {
  await lerTurmasNoSiage(aba);
  if (!g.prof) throw new Error("não achei seu nome no horário da escola");
  const doProf = aulasDoProfessor();
  // Em que semestre(s) cada turma·componente aparece no horário (1º até 23/07, 2º depois)
  const fim1 = CALENDARIO.fimDoPrimeiroSemestre;
  const semestresDa = (a) => a.ate && a.ate <= fim1 ? [1] : a.de && a.de > fim1 ? [2] : [1, 2];
  const chavesMap = new Map();
  for (const a of doProf) {
    const k = a.turma + "|" + a.componente;
    if (!chavesMap.has(k)) chavesMap.set(k, { turma: a.turma, componente: a.componente, semestres: [] });
    const c = chavesMap.get(k);
    semestresDa(a).forEach((n) => { if (!c.semestres.includes(n)) c.semestres.push(n); });
  }
  const chaves = [...chavesMap.values()].sort((a, b) => a.turma.localeCompare(b.turma) || a.componente.localeCompare(b.componente));
  const casados = Horario.casarComponentes(chaves, g.siage.turmas);
  // Vale o SIAGE: componente que no horário está em outra turma é registrado na turma do SIAGE
  const mapa = {}, avisos = [], trocas = [];
  for (const c of casados) {
    const certo = c.como === "igual" || c.como === "parecido" || c.como === "outra-turma";
    mapa[c.chave] = certo ? c.alvo : -1;
    if (c.como === "outra-turma") {
      const sems = chavesMap.get(c.chave).semestres, alvo = g.siage.turmas[c.alvo].turma;
      trocas.push(`${c.componente}${sems.length === 1 ? ` (${sems[0]}º semestre)` : ""}: o horário diz ${c.turma}, mas no seu SIAGE é a ${alvo}. Registrada na ${alvo}, como no SIAGE`);
    }
  }
  // Vale o SIAGE (6.0.4): Práticas Integradoras que está no SIAGE, mas sem aula no horário num semestre,
  // segue o padrão da escola: quarta-feira, PI I na 4ª e 5ª aula, PI II na 8ª e 9ª aula
  const PADRAO = [{ re: /praticas integradoras ii\b/, tempos: [8, 9], nome: "8ª e 9ª" }, { re: /praticas integradoras i\b/, tempos: [4, 5], nome: "4ª e 5ª" }];
  const QUARTA = 3, inicio2 = (CALENDARIO.bimestres.find((b) => b.ini > fim1) || {}).ini;
  g.siage.turmas.forEach((s, i) => {
    const p = PADRAO.find((x) => x.re.test(Horario.norm(s.componente)));
    if (!p) return;
    const cobertos = new Set(casados.filter((c) => mapa[c.chave] === i).flatMap((c) => chavesMap.get(c.chave).semestres));
    const faltam = [1, 2].filter((n) => !cobertos.has(n));
    if (!faltam.length) return;
    const chave = s.turma + "|" + s.componente;
    mapa[chave] = i;
    for (const n of faltam) for (const tempo of p.tempos)
      doProf.push({ semana: QUARTA, tempo, turma: s.turma, componente: s.componente, de: n === 2 ? inicio2 : undefined, ate: n === 1 ? fim1 : undefined });
    // O horário pode ter essa mesma Práticas Integradoras em outra turma nesse semestre: vale a turma do SIAGE
    const doHorario = casados.filter((c) => mapa[c.chave] === -1 && Horario.norm(c.componente) === Horario.norm(s.componente)
      && chavesMap.get(c.chave).semestres.some((n) => faltam.includes(n)));
    doHorario.forEach((c) => { c.explicado = true; });
    const quais = doHorario.map((c) => c.turma).join(" e ");
    trocas.push(quais
      ? `${s.componente} (${faltam.join("º e ")}º semestre): o horário diz ${quais}, mas no seu SIAGE é a ${s.turma}. Registrada na ${s.turma}, como no SIAGE (quarta, ${p.nome} aula)`
      : `${s.turma} · ${s.componente}: sem aula no horário no ${faltam.join("º e ")}º semestre; registrada pelo padrão (quarta, ${p.nome} aula)`);
  });
  // Aplicativo (05/11, professor): disciplina do SIAGE sem aula no horário → o professor escolhe os dias e tempos dela
  if (typeof window.__horariosNoApp === "function") await window.__horariosNoApp({ turmas: g.siage.turmas, mapa, casados, doProf, fim1, inicio2, linhas: trocas });
  // Turma·componente do horário que não existe no seu SIAGE
  casados.forEach((c) => { if (mapa[c.chave] === -1 && !c.explicado) avisos.push(`${c.turma} · ${c.componente}: está no horário, mas não no seu SIAGE; não registrei, confira`); });
  // a turma do SIAGE já citada no aviso "está em outra turma" não ganha um segundo aviso
  const usados = new Set([...Object.values(mapa), ...casados.filter((c) => c.alvo != null).map((c) => c.alvo)]);
  g.siage.turmas.forEach((s, i) => { if (!usados.has(i)) avisos.push(`${s.turma} · ${s.componente}: sem aula no horário da escola; não registrei`); });
  const aulas = Horario.gerarAulas(CALENDARIO, doProf, mapa, g.siage.turmas);
  const linhas = aulas.map((a) => [dataBR(a.data), a.tempos.join(","), a.turma, a.componente, DIA_PLANILHA[new Date(a.data + "T12:00:00").getDay()]]);
  const nTurmas = new Set(g.siage.turmas.map((t) => t.turma)).size;
  return {
    linhas: [CABECALHO, ...linhas],
    resumo: [`Turmas lidas no SIAGE: ${nTurmas} turma(s), ${g.siage.turmas.length} componente(s)`, "Aulas montadas pelo horário e pelo calendário", ...trocas],
    avisos,
  };
}

// ---------- 2. PDFs do horário ----------
$("gPdfs").addEventListener("change", async () => {
  const arquivos = [...$("gPdfs").files];
  if (!arquivos.length) return;
  $("gPdfInfo").className = ""; $("gPdfInfo").textContent = "Lendo o horário…";
  try {
    const dias = [];
    for (const f of arquivos) dias.push(...await Horario.lerPdf(pdfjsLib, new Uint8Array(await f.arrayBuffer())));
    if (!dias.length) throw new Error("não reconheci a grade de horário nesses PDFs");
    // se o mesmo dia vier repetido, fica o último
    const porDia = new Map(dias.map((d) => [d.semana, d]));
    g.dias = [...porDia.values()].sort((a, b) => a.semana - b.semana);
    g.pdf = true;
    g.prof = ""; g.mapa = {};
    await guardar();
    mostrarGerador();
  } catch (e) {
    $("gPdfInfo").className = "erro";
    $("gPdfInfo").textContent = "Não consegui ler o horário: " + e.message;
  }
});

$("gVoltarEmbutido").addEventListener("click", (ev) => {
  ev.preventDefault();
  usarHorarioEmbutido(); $("gPdfs").value = "";
  g.prof = ""; g.mapa = {};
  guardar(); mostrarGerador();
});

// ---------- 3. Professor e nomes dos componentes ----------
const nomesNoHorario = () => [...new Set(g.dias.flatMap((d) => d.aulas.flatMap((a) => a.nomes)))].sort((a, b) => a.localeCompare(b));
const aulasDoProfessor = () => g.dias.flatMap((d) => d.aulas.filter((a) => a.nomes.includes(g.prof))
  .map((a) => ({ semana: d.semana, tempo: a.tempo, turma: a.turma, componente: a.componente, de: d.de, ate: d.ate })));
const rotulo = (i) => { const s = g.siage.turmas[i]; return `${s.turma} · ${s.componente}${s.semestre ? ` (${s.semestre}º semestre)` : ""}`; };

function mostrarGerador() {
  if (g.siage) {
    $("gSiage").className = "ok";
    const pg = g.siage.paginas ? ` (${g.siage.paginas} página${g.siage.paginas > 1 ? "s" : ""})` : "";
    $("gSiage").textContent = `${g.siage.turmas.length} turma(s)/componente(s) no SIAGE${pg}${g.siage.professor ? " · " + g.siage.professor : ""}.`;
  }
  if (g.dias) {
    $("gPdfInfo").className = "ok";
    const nomes = nomesNoHorario();
    $("gPdfInfo").textContent = g.pdf
      ? `Usando o horário dos PDFs escolhidos: ${g.dias.map((d) => NOME_DIA[d.semana]).join(", ")} · ${nomes.length} professores.`
      : `Usando o horário geral que vem na extensão (${HORARIO_GERAL.fonte}).`;
  }
  if (!g.siage || !g.dias) { $("gPasso3").style.display = "none"; return; }
  $("gPasso3").style.display = "block";

  // Nome: o mais parecido com o nome do SIAGE vem primeiro e já escolhido
  const nomes = nomesNoHorario();
  const cand = Horario.candidatosProfessor(nomes, g.siage.professor || "");
  if (!g.prof && cand.length) g.prof = cand[0].nome;
  const sel = $("gProf");
  sel.innerHTML = "";
  sel.append(new Option("Escolha seu nome…", ""));
  cand.forEach((c) => sel.append(new Option(c.nome + " (parecido com o SIAGE)", c.nome)));
  nomes.filter((n) => !cand.some((c) => c.nome === n)).forEach((n) => sel.append(new Option(n, n)));
  sel.value = g.prof;
  $("gProfInfo").className = cand.length > 1 && cand[1].nota >= cand[0].nota * 0.8 ? "erro" : "";
  $("gProfInfo").textContent = !g.siage.professor ? "Não achei seu nome no SIAGE; escolha na lista."
    : !cand.length ? "Nenhum nome do horário parece com o seu; escolha na lista."
    : cand.length > 1 && cand[1].nota >= cand[0].nota * 0.8 ? `Confira: "${cand[1].nome}" também parece com o seu nome.` : "";
  desenharMapa();
}

function desenharMapa() {
  const tab = $("gMapa");
  tab.innerHTML = "";
  $("gResumo").textContent = ""; $("gAcoes").style.display = "none";
  if (!g.prof) { $("gMapaBox").style.display = "none"; return; }
  $("gMapaBox").style.display = "";
  const aulas = aulasDoProfessor();
  const chaves = [...new Map(aulas.map((a) => [a.turma + "|" + a.componente, { turma: a.turma, componente: a.componente }])).values()]
    .sort((a, b) => a.turma.localeCompare(b.turma) || a.componente.localeCompare(b.componente));
  const casados = Horario.casarComponentes(chaves, g.siage.turmas, g.mapa);
  for (const c of casados) {
    if (!(c.chave in g.mapa)) g.mapa[c.chave] = c.alvo == null ? -1 : c.alvo;
    const certo = c.como === "igual" || c.como === "parecido" || c.como === "escolha" || c.como === "outra-turma";
    const tr = tab.insertRow();
    tr.insertCell().outerHTML = `<td class="s ${certo ? "ok" : "at"}">${certo ? "✓" : "⚠"}</td>`;
    const nome = tr.insertCell();
    nome.textContent = `${c.turma} · ${c.componente}`;
    if (c.como === "outra-turma") nome.innerHTML += "<br><small>no SIAGE está em outra turma; vale a do SIAGE</small>";
    if (c.como === "nao-achou") nome.innerHTML += "<br><small>não achei no SIAGE; escolha</small>";
    const s = document.createElement("select");
    s.append(new Option("Ignorar estas aulas", "-1"));
    g.siage.turmas.forEach((_, i) => s.append(new Option(rotulo(i), String(i))));
    s.value = String(g.mapa[c.chave]);
    s.addEventListener("change", () => { g.mapa[c.chave] = +s.value; guardar(); desenharMapa(); });
    tr.insertCell().append(s);
  }
  const sobram = g.siage.turmas.map((_, i) => i).filter((i) => !Object.values(g.mapa).includes(i));
  if (sobram.length) {
    const tr = tab.insertRow();
    tr.innerHTML = `<td class="s at">!</td><td colspan="2"><small>No SIAGE mas sem aula no horário: ${sobram.map(rotulo).join("; ")}</small></td>`;
  }
  guardar();
}

$("gProf").addEventListener("change", () => { g.prof = $("gProf").value; g.mapa = {}; guardar(); desenharMapa(); });

// ---------- Gerar ----------
function gerar(baixar) {
  if (!g.prof) return ($("gResumo").className = "erro", $("gResumo").textContent = "Escolha seu nome no horário.");
  const aulas = Horario.gerarAulas(CALENDARIO, aulasDoProfessor(), g.mapa, g.siage.turmas);
  if (!aulas.length) return ($("gResumo").className = "erro", $("gResumo").textContent = "Nenhuma aula gerada. Confira o nome e as correspondências.");
  const linhas = aulas.map((a) => [dataBR(a.data), a.tempos.join(","), a.turma, a.componente, DIA_PLANILHA[new Date(a.data + "T12:00:00").getDay()]]);
  const cont = new Map();
  aulas.forEach((a) => { const k = `${a.turma} · ${a.componente}`; cont.set(k, (cont.get(k) || 0) + 1); });
  $("gResumo").className = "ok";
  $("gResumo").textContent = `${aulas.length} aulas de ${dataBR(CALENDARIO.letivos[0][0])} a ${dataBR(CALENDARIO.letivos.at(-1)[0])}:\n`
    + [...cont].map(([k, n]) => `• ${k}: ${n}`).join("\n")
    + "\nA lista já está pronta para registrar logo abaixo (vale o filtro de datas).";
  $("gAcoes").style.display = "flex";
  usarLista(linhas);
  guardar();
  if (!baixar) return;
  // O botão principal sempre baixa; o que ficou em dúvida só é avisado
  baixarPlanilha();
  const duvidas = $("gMapa").querySelectorAll("td.at").length + ($("gProfInfo").className === "erro" ? 1 : 0);
  if (duvidas) {
    $("gSiage").textContent += `\n⚠ ${duvidas} componente(s) do horário não bateram exatamente com o SIAGE; confira na planilha.`;
  }
}
$("gGerar").addEventListener("click", () => gerar(false));

const nomeArquivo = () => {
  const nome = (g.siage && g.siage.professor) || g.prof || "PROFESSOR";
  return `${nome.toUpperCase().replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim()} - AULAS ${CALENDARIO.ano}.xlsx`;
};
function baixarPlanilha() {
  if (!g.linhas) return;
  const nome = nomeArquivo();
  PlanilhaPresenca.baixar(PlanilhaPresenca.gerar(CABECALHO, g.linhas, [14, 10, 14, 32, 16]), nome);
  $("gSiage").className = "ok";
  $("gSiage").textContent = `Planilha baixada: ${nome} (${g.linhas.length} aulas).`;
}
$("gBaixar").addEventListener("click", baixarPlanilha);

// ---------- Abertura ----------
chrome.storage.local.get("gerador", ({ gerador }) => {
  if (!gerador) return mostrarGerador();
  Object.assign(g, gerador);
  if (!g.pdf || !g.dias) usarHorarioEmbutido();
  // Nome guardado que não existe mais no horário (ex.: grafia corrigida) é escolhido de novo
  if (g.prof && !nomesNoHorario().includes(g.prof)) { g.prof = ""; g.mapa = {}; }

  mostrarGerador();
  if (g.linhas) usarLista(g.linhas);
});
