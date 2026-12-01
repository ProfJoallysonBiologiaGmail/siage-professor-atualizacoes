const $ = (id) => document.getElementById(id);
const norm = (s) => (s || "").toString().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
const dataBR = (iso) => iso.split("-").reverse().join("/");
const hoje = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const URL_LISTAGEM = "https://professor.see.pb.gov.br/diario/minhas-turmas/listagem-turmas";
const DIA_CURTO = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const periodoPelaData = (iso) => (CALENDARIO.bimestres.find((x) => iso >= x.ini && iso <= x.fim) || {}).n || null;
const { METODOLOGIAS, LIMITE } = PlanilhaRegistro;

function mostrar(texto, classe) { $("status").className = classe || ""; $("status").textContent = texto; }

// ---------- Aba do SIAGE ----------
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

// ---------- 1. Gerar a planilha das aulas do ano ----------
// Roda dentro da página do SIAGE (Minhas Turmas): percorre todas as páginas da listagem.
async function lerListagemSiage() {
  const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
  const norm = (s) => (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
  const vis = (e) => !!e && e.offsetParent !== null;
  const linhas = () => [...document.querySelectorAll("tbody tr")].filter((tr) => vis(tr) && !tr.closest("#siage-registro-painel") && tr.querySelectorAll("td").length >= 4);
  for (let i = 0; i < 40 && !linhas().length; i++) await esperar(500);
  if (!linhas().length) return { erro: "Não achei a tabela de turmas na página." };
  const ths = [...document.querySelectorAll("thead th")].map((th) => norm(th.textContent));
  const col = (re, padrao) => { const i = ths.findIndex((t) => re.test(t)); return i >= 0 ? i : padrao; };
  const cT = col(/^turma/, 2), cC = col(/^componente/, 4), cS = col(/semestral/, -1), cSem = col(/^semestre/, -1);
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
    for (let i = 0; i < 80 && assinatura() === antes; i++) await esperar(250);
    await esperar(400);
    return assinatura() !== antes;
  }
  const um = linkPagina(1);
  if (um && paginaAtual() !== 1) await irPara(() => um.click());
  const turmas = [], vistos = new Set();
  for (let p = 1; p <= 20; p++) {
    for (let i = 0; i < 20 && !linhas().length; i++) await esperar(400);
    for (const tr of linhas()) {
      const td = [...tr.querySelectorAll("td")].map((t) => (t.innerText || t.textContent).trim());
      const k = td[cT] + "|" + td[cC];
      if (!td[cT] || vistos.has(k)) continue;
      vistos.add(k);
      const semestre = cS >= 0 && /^sim/i.test(td[cS] || "") ? (/2/.test(td[cSem] || "") ? 2 : 1) : 0;
      turmas.push({ turmaCompleta: td[cT], componente: td[cC], semestre });
    }
    const prox = linkPagina(p + 1) || [...document.querySelectorAll("li.pagination-next:not(.disabled) a, .pagination-next:not(.disabled) a")].find(vis);
    if (!prox) break;
    if (!(await irPara(() => prox.click()))) break;
  }
  const h4 = document.querySelector("app-listagem-escolas .card-body h4.font-weight-bold, .card-body h4.font-weight-bold");
  return { professor: h4 ? h4.textContent.replace(/\s+/g, " ").trim() : "", turmas };
}

async function esperarCarregar(tabId) {
  for (let i = 0; i < 60; i++) {
    const t = await chrome.tabs.get(tabId);
    if (t.status === "complete" && t.url.startsWith(URL_LISTAGEM)) return;
    await new Promise((r) => setTimeout(r, 500));
  }
}

async function lerTurmasNoSiage(aba) {
  if (!(aba.url || "").startsWith(URL_LISTAGEM) || /\/turma\//.test(aba.url)) {
    await chrome.tabs.update(aba.id, { url: URL_LISTAGEM });
    await new Promise((r) => setTimeout(r, 800));
    await esperarCarregar(aba.id);
  }
  const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: aba.id }, func: lerListagemSiage });
  if (!result || result.erro || !result.turmas.length) throw new Error((result && result.erro) || "nenhuma turma encontrada");
  return { professor: result.professor, turmas: result.turmas.map((t) => ({ ...t, turma: Horario.turmaCurta(t.turmaCompleta) })) };
}

// Acha o professor no horário da escola pelo nome do SIAGE e monta as aulas do ano.
// Vale o SIAGE: componente que no horário está em outra turma vai para a turma do SIAGE.
async function montarAulasDoAno(siage) {
  const dias = HORARIO_GERAL.dias;
  const nomes = [...new Set(dias.flatMap((d) => d.aulas.flatMap((a) => a.nomes)))];
  const cand = Horario.candidatosProfessor(nomes, siage.professor || "");
  if (!cand.length) throw new Error("não achei seu nome no horário da escola");
  const prof = cand[0].nome;
  const doProf = dias.flatMap((d) => d.aulas.filter((a) => a.nomes.includes(prof))
    .map((a) => ({ semana: d.semana, tempo: a.tempo, turma: a.turma, componente: a.componente, de: d.de, ate: d.ate })));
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
  const chaves = [...chavesMap.values()];
  const casados = Horario.casarComponentes(chaves, siage.turmas);
  // Vale o SIAGE: componente que no horário está em outra turma entra na turma do SIAGE
  const mapa = {}, avisos = [];
  for (const c of casados) {
    const certo = ["igual", "parecido", "outra-turma"].includes(c.como);
    mapa[c.chave] = certo ? c.alvo : -1;
    if (c.como === "outra-turma") {
      const sems = chavesMap.get(c.chave).semestres, alvo = siage.turmas[c.alvo].turma;
      avisos.push(`${c.componente}${sems.length === 1 ? ` (${sems[0]}º semestre)` : ""}: o horário diz ${c.turma}, mas no seu SIAGE é a ${alvo}. Usei a ${alvo}, como no SIAGE`);
    }
  }
  // Vale o SIAGE: Práticas Integradoras que está no SIAGE, mas sem aula no horário num semestre,
  // segue o padrão da escola: quarta-feira, PI I na 4ª e 5ª aula, PI II na 8ª e 9ª aula
  const PADRAO = [{ re: /praticas integradoras ii\b/, tempos: [8, 9], nome: "8ª e 9ª" }, { re: /praticas integradoras i\b/, tempos: [4, 5], nome: "4ª e 5ª" }];
  const QUARTA = 3, inicio2 = (CALENDARIO.bimestres.find((b) => b.ini > fim1) || {}).ini;
  siage.turmas.forEach((s, i) => {
    const p = PADRAO.find((x) => x.re.test(Horario.norm(s.componente)));
    if (!p) return;
    const cobertos = new Set(casados.filter((c) => mapa[c.chave] === i).flatMap((c) => chavesMap.get(c.chave).semestres));
    const faltam = [1, 2].filter((n) => !cobertos.has(n));
    if (!faltam.length) return;
    mapa[s.turma + "|" + s.componente] = i;
    for (const n of faltam) for (const tempo of p.tempos)
      doProf.push({ semana: QUARTA, tempo, turma: s.turma, componente: s.componente, de: n === 2 ? inicio2 : undefined, ate: n === 1 ? fim1 : undefined });
    // O horário pode ter essa mesma Práticas Integradoras em outra turma nesse semestre: vale a turma do SIAGE
    const doHorario = casados.filter((c) => mapa[c.chave] === -1 && Horario.norm(c.componente) === Horario.norm(s.componente)
      && chavesMap.get(c.chave).semestres.some((n) => faltam.includes(n)));
    doHorario.forEach((c) => { c.explicado = true; });
    const quais = doHorario.map((c) => c.turma).join(" e ");
    avisos.push(quais
      ? `${s.componente} (${faltam.join("º e ")}º semestre): o horário diz ${quais}, mas no seu SIAGE é a ${s.turma}. Usei a ${s.turma}, como no SIAGE (quarta, ${p.nome} aula)`
      : `${s.turma} · ${s.componente}: sem aula no horário no ${faltam.join("º e ")}º semestre; usei o padrão (quarta, ${p.nome} aula)`);
  });
  // Aplicativo (05/11, professor): disciplina do SIAGE sem aula no horário → o professor escolhe os dias e tempos dela
  if (typeof window.__horariosNoApp === "function") await window.__horariosNoApp({ turmas: siage.turmas, mapa, casados, doProf, fim1, inicio2, linhas: avisos });
  casados.forEach((c) => { if (mapa[c.chave] === -1 && !c.explicado) avisos.push(`${c.turma} · ${c.componente}: está no horário, mas não no seu SIAGE; ficou de fora`); });
  const usados = new Set([...Object.values(mapa), ...casados.filter((c) => c.alvo != null).map((c) => c.alvo)]);
  siage.turmas.forEach((s, i) => { if (!usados.has(i)) avisos.push(`${s.turma} · ${s.componente}: está no SIAGE mas não tem aula no horário; ficou de fora`); });
  return { prof, aulas: Horario.gerarAulas(CALENDARIO, doProf, mapa, siage.turmas), avisos };
}

const nomeDoArquivo = (professor) =>
  `${(professor || "PROFESSOR").toUpperCase().replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim()} - REGISTRO DE AULAS ${CALENDARIO.ano}.xlsx`;

// Nome das abas como nas planilhas de notas: a turma; se o componente não for o principal, turma + sigla ("2ª SÉRIE I - ISC")
const ROMANO = /^(i|ii|iii|iv|v|vi)$/;
function sigla(comp) {
  const p = norm(comp).split(" ").filter(Boolean);
  const rom = p.filter((w) => ROMANO.test(w)).map((w) => w.toUpperCase());
  const ini = p.filter((w) => !ROMANO.test(w) && w.length > 2).map((w) => w[0].toUpperCase()).join("");
  return [ini, ...rom].join(" ");
}
function nomesDasAbas(grupos) {
  const contagem = {};
  grupos.forEach((g) => { contagem[norm(g.componente)] = (contagem[norm(g.componente)] || 0) + 1; });
  const principal = Object.entries(contagem).sort((a, b) => b[1] - a[1])[0]?.[0];
  return grupos.map((g) => (norm(g.componente) === principal ? g.turma : `${g.turma} - ${sigla(g.componente)}`));
}

// Coluna "Calendário": marca início, reta final (últimos 14 dias) e última aula de cada bimestre, mais as observações do calendário
const RETA_FINAL_DIAS = 14;
const METODOLOGIA_PADRAO = "Aula dialogada"; // o SIAGE não tem "Aula expositiva"
const FIM_DO_ANO = "Recuperação final 24 e 28/12 · Prova final 29 e 30/12"; // calendário da rede 2026 (não são dias letivos)
function marcarCalendario(aulas) {
  const obs = Object.fromEntries(CALENDARIO.letivos.filter((l) => l[2] && !/bimestre/.test(l[2])).map((l) => [l[0], l[2].replace(/:.*$/, "")]));
  const marcas = aulas.map((a) => ({ tipo: "", texto: obs[a.data] || "" }));
  const porBim = {};
  aulas.forEach((a, i) => (porBim[a.bimestre] = porBim[a.bimestre] || []).push(i));
  for (const [n, idx] of Object.entries(porBim)) {
    const bim = CALENDARIO.bimestres.find((b) => b.n === +n);
    const corte = new Date(bim.fim + "T12:00:00"); corte.setDate(corte.getDate() - RETA_FINAL_DIAS + 1);
    const desde = corte.toISOString().slice(0, 10);
    const pos = (i, tipo, texto) => { marcas[i].tipo = tipo; marcas[i].texto = [texto, marcas[i].texto].filter(Boolean).join(" · "); };
    // reta final: aulas dos últimos 14 dias, e no mínimo as 3 últimas (turmas com poucas aulas por semana)
    idx.forEach((i, j) => { if (aulas[i].data >= desde || j >= idx.length - 3) pos(i, "reta", `Reta final do ${n}º bimestre (termina ${dataBR(bim.fim).slice(0, 5)})`); });
    if (idx.length > 1) pos(idx[0], "inicio", `Início do ${n}º bimestre`);
    const ult = idx[idx.length - 1];
    marcas[ult].tipo = ""; marcas[ult].texto = obs[aulas[ult].data] || "";
    pos(ult, "ultima", +n === CALENDARIO.bimestres.length ? `ÚLTIMA AULA do ano (depois: ${FIM_DO_ANO})`
      : ult === aulas.length - 1 ? `ÚLTIMA AULA do ${n}º bimestre e do componente (semestral)` : `ÚLTIMA AULA do ${n}º bimestre`);
  }
  return marcas;
}

// Aba "Instruções": capa com as opções A e B, calendário, turmas, o prompt para a IA e a caixa de orientações
function instrucoes(professor, ano, abas) {
  const L = PlanilhaRegistro.LIMITE, T = PlanilhaRegistro.TOPO;
  const bims = CALENDARIO.bimestres.map((b) => ({ n: b.n, ini: dataBR(b.ini).slice(0, 5), fim: dataBR(b.fim).slice(0, 5), dias: CALENDARIO.letivos.filter((l) => l[1] === b.n).length }));
  const datas = bims.map((b) => `${b.n}º bimestre de ${b.ini} a ${b.fim}`).join("; ");
  const total = abas.reduce((s, a) => s + a.linhas.length, 0);
  return {
    ano,
    titulo: `REGISTRO DE AULAS ${ano}`,
    subtitulo: `${professor} · ${abas.length} turmas e componentes · ${total} aulas no ano`,
    opcaoA: [
      "Se quiser, escreva suas orientações na caixa amarela no fim desta aba (livro, conteúdos já dados, projetos).",
      "Envie esta planilha para uma IA que aceite Excel (ChatGPT, Gemini, Claude, Copilot).",
      "Escreva: \"Siga o PROMPT PARA A IA da aba Instruções desta planilha e me devolva a planilha preenchida em .xlsx\".",
      "Baixe a planilha que a IA devolver, confira e use na extensão.",
    ],
    opcaoB: [
      `Em cada aba, escreva o conteúdo da aula na coluna amarela "Objetos de Conhecimento" (até ${L} letras).`,
      "Escolha a Metodologia na lista. Para mais de uma, separe com ponto e vírgula. Se deixar em branco, entra Aula dialogada.",
      "Observações é opcional.",
      "Pode preencher aos poucos: linha em branco não é registrada.",
    ],
    nota: "Nas duas opções, depois use a planilha no passo 2 da extensão: ela só registra as linhas com conteúdo e com data até hoje, e pula as aulas que já estão no SIAGE. Metodologia \"Avaliação\" registra a aula como Avaliação. Não mude os nomes das colunas nem as colunas Data, Turma e Componente.",
    bimestres: bims,
    fimDoAno: `Depois do 4º bimestre: ${FIM_DO_ANO} (não são dias letivos). Nas abas, a coluna Calendário marca em azul o início, em laranja a reta final (últimas 2 semanas, no mínimo 3 aulas) e em vermelho a última aula de cada bimestre.`,
    abas: abas.map((a) => ({ nome: a.nome, componente: a.componente, aulas: a.linhas.length })),
    prompt: [
      `Você é especialista em planejamento pedagógico do Ensino Médio da rede estadual da Paraíba. Esta planilha tem todas as aulas do ano letivo de ${ano} do(a) professor(a) ${professor}, geradas a partir do SIAGE (sistema da Secretaria de Educação), do horário da escola e do calendário oficial da rede. Sua tarefa é criar TODOS os registros de aula do ano inteiro, aula por aula, em todas as abas, e devolver a mesma planilha em .xlsx pronta para ser lida de novo pela extensão "SIAGE Registro de Aula", que lança cada linha no SIAGE. Por isso a estrutura da planilha precisa ficar exatamente igual.`,
      `1. Abas a planejar: ${abas.map((a) => `"${a.nome}" (${a.turma}, ${a.componente}, ${a.linhas.length} aulas)`).join("; ")}. Não altere a aba "Instruções" nem a aba escondida "Listas" (ela alimenta a lista de metodologias).`,
      `2. Em cada aba, as linhas 2 a 5 dizem a turma, o componente curricular, o total de aulas e quantas aulas há em cada bimestre. A tabela começa na linha ${T} (cabeçalho) e cada linha abaixo dela é uma aula, com Data, Dia, Tempos, Bimestre e Calendário.`,
      `3. Calendário oficial: ${datas}. A coluna E "Calendário" mostra, aula por aula, o início do bimestre, a "Reta final" (aulas das duas últimas semanas do bimestre, no mínimo as 3 últimas aulas), a "ÚLTIMA AULA" do bimestre e datas especiais. Depois do 4º bimestre vêm: ${FIM_DO_ANO}, que não são aulas.`,
      "4. Planeje cada bimestre em função dessas datas: conteúdo novo do início até antes da reta final; na reta final, nesta ordem, uma aula de revisão, a avaliação bimestral (metodologia \"Avaliação\") e a recuperação/reposição bimestral (metodologia \"Avaliação\", com Observações começando por \"Recuperação\"); na ÚLTIMA AULA do bimestre, devolutiva dos resultados e fechamento. Se a reta final tiver poucas aulas, garanta pelo menos a avaliação e a recuperação. No 4º bimestre, as últimas aulas também revisam o ano para a recuperação final e a prova final.",
      "5. Para cada aba, monte o planejamento anual do componente para aquela série (1ª, 2ª ou 3ª série do Ensino Médio), seguindo a BNCC e a Proposta Curricular do Ensino Médio da Paraíba. Para componentes da parte diversificada ou dos itinerários formativos (por exemplo Práticas Integradoras, Inovação Social e Científica, Projeto de Vida, eletivas), use os objetivos usuais desses componentes na rede estadual; se o componente for semestral, feche o planejamento no último bimestre que tiver aulas. Distribua os conteúdos em sequência lógica e proporcional ao número de aulas de cada bimestre.",
      `6. Em TODAS as linhas da tabela, preencha: coluna H "Objetos de Conhecimento": o conteúdo específico daquela aula, numa frase objetiva, com no máximo ${L} caracteres contando os espaços; cada aula com um texto diferente. Coluna I "Metodologia": uma ou mais metodologias da lista abaixo, escritas exatamente como estão, separadas por "; ", variando ao longo do ano. Coluna J "Observações": uma descrição curta da atividade ou do recurso usado (por exemplo "Leitura do livro didático e resolução de exercícios em dupla"), com no máximo ${L} caracteres.`,
      `7. Metodologias permitidas (use só estas, com a mesma grafia): ${PlanilhaRegistro.METODOLOGIAS.join("; ")}.`,
      "8. Linhas com mais de um tempo na coluna Tempos (ex.: \"4,5\") são aulas duplas no mesmo dia: podem ter atividades mais longas, como seminários, laboratório ou avaliações. Turmas da mesma série com o mesmo componente devem seguir a mesma sequência de conteúdos, ajustada à quantidade de aulas de cada turma.",
      "9. Não mude nada além das colunas H, I e J: não renomeie, reordene, junte ou apague abas, linhas ou colunas; não altere cabeçalhos, datas, dias, tempos, bimestres, calendário, turmas e componentes. Se uma linha já tiver conteúdo escrito pelo professor, mantenha-o e continue a sequência a partir dele.",
      "10. Siga as orientações do professor escritas na caixa amarela no fim da aba Instruções, quando houver. Elas valem mais que as regras gerais acima, exceto as regras 6, 7 e 9.",
      `11. Antes de entregar, confira: nenhuma linha da tabela com H ou I em branco; nenhum texto de H ou J com mais de ${L} caracteres; metodologias só da lista; avaliação e recuperação na reta final de cada bimestre. Depois devolva a planilha completa em .xlsx para download, com o mesmo nome do arquivo acrescido de " - PLANEJADA". Se o arquivo for grande demais para uma resposta, preencha uma aba de cada vez, mas entregue um único arquivo .xlsx no final.`,
    ],
    orientacoes: "Escreva na caixa amarela abaixo, se quiser. Exemplos: livro didático adotado, conteúdos que já foram dados, projetos da escola, datas de provas da escola, temas que você quer priorizar.",
  };
}

$("gerar").addEventListener("click", async () => {
  const r = $("gResumo");
  const aba = await abaDoSiage();
  if (!aba) { r.className = "erro"; r.textContent = "Abra o SIAGE (professor.see.pb.gov.br) nesta aba e tente de novo."; return; }
  const { job } = await chrome.storage.local.get("job");
  if (job && job.status === "rodando") { r.className = "erro"; r.textContent = "Há um registro em andamento; espere terminar ou pare pelo painel."; return; }
  $("gerar").disabled = true;
  r.className = ""; r.textContent = "Lendo suas turmas no SIAGE…";
  $("guiaIA").style.display = "none";
  try {
    const siage = await lerTurmasNoSiage(aba);
    const { aulas, avisos } = await montarAulasDoAno(siage);
    if (!aulas.length) throw new Error("nenhuma aula montada pelo horário");
    const porTurma = new Map();
    for (const a of aulas) {
      const k = `${a.turma} ${a.componente}`;
      if (!porTurma.has(k)) porTurma.set(k, []);
      porTurma.get(k).push(a);
    }
    const grupos = [...porTurma.values()].map((lista) => {
      lista.sort((x, y) => x.data.localeCompare(y.data));
      const marcas = marcarCalendario(lista);
      const linhas = lista.map((a, i) => ({ tipo: marcas[i].tipo, v: [dataBR(a.data), DIA_CURTO[new Date(a.data + "T12:00:00").getDay()], a.tempos.join(","), `${a.bimestre}º`, marcas[i].texto, a.turma, a.componente, "", "", ""] }));
      return { turma: lista[0].turma, componente: lista[0].componente, ano: CALENDARIO.ano, linhas };
    });
    const nomesAbas = nomesDasAbas(grupos);
    const abas = grupos.map((g, i) => ({ ...g, nome: nomesAbas[i] }));
    const nome = nomeDoArquivo(siage.professor);
    PlanilhaRegistro.baixar(PlanilhaRegistro.gerar(abas, instrucoes(siage.professor || "PROFESSOR", CALENDARIO.ano, abas)), nome);
    const resumo = `Planilha baixada: ${nome}\n${aulas.length} aulas em ${abas.length} abas:\n`
      + abas.map((a) => `• ${a.nome} (${a.componente}): ${a.linhas.length}`).join("\n")
      + (avisos.length ? "\n" + avisos.map((a) => "⚠ " + a).join("\n") : "");
    await chrome.storage.local.set({ planilhaGerada: { nome, resumo } });
    mostrarGuiaIA({ nome, resumo });
  } catch (e) {
    r.className = "erro";
    r.textContent = "Não consegui gerar a planilha: " + e.message;
  } finally {
    $("gerar").disabled = false;
  }
});

// Depois de gerar: o resumo vai para "Detalhes" e aparece o passo a passo da IA (fica salvo até anexar a planilha)
function mostrarGuiaIA(g) {
  const r = $("gResumo");
  r.className = "ok"; r.textContent = "";
  const d = document.createElement("details"); d.id = "detalhesGerar";
  const s = document.createElement("summary"); s.textContent = `✔ ${g.nome}`;
  const t = document.createElement("div"); t.textContent = g.resumo; t.style.color = "#374151";
  d.append(s, t); r.append(d);
  $("guiaIA").style.display = "block";
}
$("copiarMsg").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText($("msgIA").textContent); }
  catch { const x = document.createElement("textarea"); x.value = $("msgIA").textContent; document.body.append(x); x.select(); document.execCommand("copy"); x.remove(); }
  $("copiarMsg").textContent = "Copiada ✔";
  setTimeout(() => ($("copiarMsg").textContent = "Copiar mensagem"), 2000);
});
chrome.storage.local.get("planilhaGerada").then(({ planilhaGerada }) => { if (planilhaGerada) mostrarGuiaIA(planilhaGerada); });

// ---------- 2. Ler a planilha preenchida ----------
let grupos = null, errosPlanilha = [];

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

// "aula pratica; avaliacao" -> nomes exatos da lista do SIAGE
function lerMetodologias(texto) {
  const partes = String(texto || "").split(/[;\n]+/).map((p) => p.trim()).filter(Boolean);
  const ok = [], ruins = [];
  for (const p of partes) {
    const n = norm(p);
    const m = (/expositiva/.test(n) && METODOLOGIA_PADRAO) || METODOLOGIAS.find((x) => norm(x) === n) || METODOLOGIAS.find((x) => norm(x).startsWith(n) && n.length >= 5);
    if (m) { if (!ok.includes(m)) ok.push(m); } else ruins.push(p);
  }
  return { ok, ruins };
}

// Lê todas as abas que têm as colunas Data, Turma, Componente e Objetos de Conhecimento
function lerPlanilha(wb) {
  const erros = [], mapa = new Map();
  for (const nomeAba of wb.SheetNames) {
    const linhas = XLSX.utils.sheet_to_json(wb.Sheets[nomeAba], { header: 1, raw: false, dateNF: "dd/mm/yyyy", defval: "" });
    const iCab = linhas.findIndex((l, i) => i < 10 && l.some((c) => norm(c) === "data") && l.some((c) => /^objetos?/.test(norm(c))));
    if (iCab < 0) continue;
    const cab = linhas[iCab].map(norm);
    const achar = (re) => cab.findIndex((c) => re.test(c));
    const c = { data: achar(/^data$/), turma: achar(/^turma/), comp: achar(/^(componente|disciplina)/), obj: achar(/^objetos?/), met: achar(/^metodologia/), obs: achar(/^observa/) };
    if (c.turma < 0 || c.comp < 0) { erros.push(`Aba "${nomeAba}": faltam as colunas Turma e Componente`); continue; }
    for (let i = iCab + 1; i < linhas.length; i++) {
      const l = linhas[i];
      if (!l.some((x) => String(x ?? "").trim())) continue;
      const onde = `${nomeAba}, linha ${i + 1}`;
      const data = lerData(l[c.data]);
      if (!data) { erros.push(`${onde}: data não reconhecida`); continue; }
      const objetos = String(l[c.obj] ?? "").replace(/\s+/g, " ").trim();
      const turma = String(l[c.turma] ?? "").trim(), componente = String(l[c.comp] ?? "").trim();
      const k = norm(turma) + "|" + norm(componente);
      if (!mapa.has(k)) mapa.set(k, { turma, componente, turmaId: null, aulas: [], vazias: 0, futuras: 0 });
      const g = mapa.get(k);
      if (!objetos) { g.vazias++; continue; }
      if (objetos.length > LIMITE) { erros.push(`${onde}: conteúdo com ${objetos.length} letras (o SIAGE aceita ${LIMITE})`); continue; }
      const obs = c.obs >= 0 ? String(l[c.obs] ?? "").replace(/\s+/g, " ").trim() : "";
      if (obs.length > LIMITE) { erros.push(`${onde}: observação com ${obs.length} letras (o SIAGE aceita ${LIMITE})`); continue; }
      const met = lerMetodologias(c.met >= 0 ? l[c.met] : "");
      if (met.ruins.length) { erros.push(`${onde}: metodologia "${met.ruins.join("; ")}" não existe na lista do SIAGE`); continue; }
      if (!met.ok.length) met.ok.push(METODOLOGIA_PADRAO); // sem metodologia na planilha: usa a padrão
      if (g.aulas.some((a) => a.data === data)) { erros.push(`${onde}: ${dataBR(data)} repetida nesta turma`); continue; }
      if (data > hoje()) { g.futuras++; continue; }
      g.aulas.push({ data, periodo: periodoPelaData(data), objetos, metodologias: met.ok, observacoes: obs, estado: "pendente", msg: "" });
    }
  }
  const lista = [...mapa.values()];
  lista.forEach((g) => g.aulas.sort((a, b) => a.data.localeCompare(b.data)));
  if (!lista.length && !erros.length) erros.push("Não achei abas com as colunas Data, Turma, Componente e Objetos de Conhecimento. Use a planilha gerada no passo 1.");
  return { grupos: lista, erros };
}

function desenharPrevia() {
  const el = $("previa");
  el.innerHTML = "";
  if (!grupos) return;
  const add = (t, cls) => { const d = document.createElement("div"); d.className = cls || ""; d.textContent = t; el.append(d); };
  const total = grupos.reduce((s, g) => s + g.aulas.length, 0);
  add(`${total} aula(s) com conteúdo até hoje, em ${grupos.filter((g) => g.aulas.length).length} turma(s):`, total ? "ok" : "erro");
  grupos.forEach((g) => add(`• ${g.turma} · ${g.componente}: ${g.aulas.length}${g.vazias ? ` (${g.vazias} sem conteúdo)` : ""}${g.futuras ? ` · ${g.futuras} depois de hoje` : ""}`));
  errosPlanilha.slice(0, 10).forEach((e) => add(e, "erro"));
  if (errosPlanilha.length > 10) add(`… e mais ${errosPlanilha.length - 10} problema(s)`, "erro");
}

$("arquivo").addEventListener("change", async () => {
  const f = $("arquivo").files[0];
  $("nomeArquivo").textContent = f ? f.name : "nenhuma escolhida";
  grupos = null; errosPlanilha = [];
  if (f) {
    try {
      const wb = XLSX.read(await f.arrayBuffer(), { type: "array", cellDates: true });
      ({ grupos, erros: errosPlanilha } = lerPlanilha(wb));
    } catch (e) {
      errosPlanilha = ["Não consegui ler a planilha: " + e.message]; grupos = [];
    }
  }
  desenharPrevia();
  if (grupos && grupos.some((g) => g.aulas.length)) {
    $("guiaIA").style.display = "none";            // planilha da IA anexada: o passo a passo já cumpriu o papel
    chrome.storage.local.remove("planilhaGerada");
  } else if (grupos && grupos.length && !errosPlanilha.length) {
    const v = document.createElement("div"); v.className = "erro";
    v.textContent = "Esta planilha está sem conteúdo nas aulas até hoje. Se veio da IA, peça para ela preencher as colunas Objetos de Conhecimento e Metodologia de todas as linhas e devolver o arquivo .xlsx.";
    $("previa").append(v);
  }
});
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


// ---------- 3. Registrar ----------
// 1.5.5: a extensão guarda o último registro de cada turma e só abre as que têm aula nova.
// "Conferir todas as turmas no SIAGE" faz a verificação completa (ex.: registro apagado ou feito à mão).
let conferirTudo = false;
$("conferirTudo").addEventListener("click", (ev) => {
  ev.preventDefault();
  conferirTudo = true;
  $("iniciar").click();
});
$("iniciar").addEventListener("click", async () => {
  const tudo = conferirTudo;
  conferirTudo = false;
  if (!grupos) return mostrar("Escolha a planilha preenchida primeiro.", "erro");
  if (errosPlanilha.length) return mostrar("Corrija os problemas da planilha marcados em vermelho.", "erro");
  const prontos = grupos.filter((g) => g.aulas.length);
  if (!prontos.length) return mostrar("Não há aulas com conteúdo até hoje para registrar.", "erro");
  const aba = await abaDoSiage();
  if (!aba) return mostrar("Abra o SIAGE (professor.see.pb.gov.br) nesta aba e tente de novo.", "erro");
  const { job: antigo } = await chrome.storage.local.get("job");
  if (antigo && antigo.status === "rodando") return mostrar("Já há um registro em andamento. Pare pelo painel da página antes.", "erro");
  const copia = JSON.parse(JSON.stringify(prontos));
  await chrome.storage.session.set({ senha: $("senha").value });
  await chrome.storage.local.set({ job: {
    status: "rodando", grupos: copia, criado: Date.now(), fimSemestre1: CALENDARIO.fimDoPrimeiroSemestre,
    conferirTudo: tudo,
    resumo: [`Planilha: ${$("nomeArquivo").textContent}`],
  } });
  try {
    await acordarMotor(aba);
    mostrar("Começou! Acompanhe o painel na página do SIAGE.", "ok");
  } catch (e) {
    mostrar("Erro: " + e.message, "erro");
  }
  mostrarTrabalho();
});

// 1.5.4 (como a presença 6.0.10): uma linha com a situação do registro (o andamento de cada turma fica no painel do SIAGE)
// Registrando a turma X de N · parado na turma X de N · N aulas não registradas · tudo em dia
let acaoTrabalho = "";
async function mostrarTrabalho() {
  const { job } = await chrome.storage.local.get("job");
  const caixa = $("trabalho"), botao = $("continuar");
  if (!job) { caixa.style.display = "none"; return; }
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
chrome.storage.onChanged.addListener((m, area) => { if (area === "local" && m.job) mostrarTrabalho(); });

mostrarTrabalho();

// Painel lateral: o ícone da extensão fecha o painel quando ele já está aberto
chrome.windows.getCurrent().then((j) => {
  const porta = chrome.runtime.connect({ name: "painel:" + j.id });
  porta.onMessage.addListener((m) => { if (m === "fechar") window.close(); });
}).catch(() => {});
