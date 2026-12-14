// 6.0.0: "Registrar frequências com faltas" (botão lilás).
// 1) Lê as turmas no SIAGE, a última aula lançada em cada uma e os alunos (o motor faz isso na página, sem registrar).
// 2) O professor escolhe turma, aluno e a % de frequência; a extensão calcula as faltas sobre as aulas que faltam registrar.
// 3) "Registrar frequências com estas faltas" registra tudo; só os alunos da lista ganham faltas.

const tempoDaAula = (a) => a.tempos.length;
const pendentes = (grupo) => grupo.aulas.filter((a) => a.estado === "pendente");
const nomeGrupo = (grupo) => `${grupo.turma}${grupo.componente ? " · " + grupo.componente : ""}`;
const curtaTurma = (t) => (t || "").replace(/\s*s[ée]rie\s*/i, " ").replace(/\s+/g, " ").trim();

// Faltas em dias inteiros, espalhadas por igual entre as aulas; devolve [{i, tempos}] (i = índice em "aulas").
function planejarFaltas(aulas, pct) {
  const total = aulas.reduce((s, a) => s + tempoDaAula(a), 0);
  const faltas = Math.round(total * (100 - pct) / 100);
  const plano = new Map();
  let lancadas = 0, acumulado = 0;
  aulas.forEach((a, i) => {
    const n = tempoDaAula(a);
    acumulado += n;
    const devido = faltas * acumulado / total;
    if (devido - lancadas >= n / 2 && lancadas + n <= faltas) { plano.set(i, [...a.tempos]); lancadas += n; }
  });
  // Sobrou falta que não fecha um dia inteiro: entra em parte de um dia, começando pelo meio do período
  let resto = faltas - lancadas;
  const livres = aulas.map((_, i) => i).filter((i) => !plano.has(i));
  const meio = livres.length / 2;
  livres.sort((x, y) => Math.abs(x - livres[Math.floor(meio)]) - Math.abs(y - livres[Math.floor(meio)]));
  for (const i of livres) {
    if (resto <= 0) break;
    const t = aulas[i].tempos.slice(0, resto);
    plano.set(i, t); resto -= t.length;
  }
  const lista = [...plano].map(([i, tempos]) => ({ i, tempos })).sort((x, y) => x.i - y.i);
  return { total, faltas, lista, freq: total ? Math.round((total - faltas) * 1000 / total) / 10 : 100 };
}

let jobF = null; // cópia do trabalho de leitura

function fecharCaixaFaltas() { $("fAguarde").hidden = true; $("fCaixa").hidden = true; }

function mostrarAguarde(job) {
  $("fCaixa").hidden = true;
  $("fAguarde").hidden = false;
  const n = job.grupos.length;
  const lidos = job.grupos.filter((g) => g.lido).length;
  const agora = job.grupos.find((g) => !g.lido);
  $("fAndamento").textContent = job.status === "parado"
    ? `Leitura parada (${lidos} de ${n}). Clique no botão lilás para ler de novo.`
    : `Lendo turma ${Math.min(lidos + 1, n)} de ${n}${agora ? ": " + curtaTurma(agora.turma) + (agora.componente ? " · " + agora.componente : "") : ""}…`;
  $("fBarra").style.width = `${n ? Math.round(lidos * 100 / n) : 0}%`;
  if (job.status === "parado") { $("fAguarde").querySelector(".roda").style.display = "none"; $("faltas").disabled = false; }
  else $("fAguarde").querySelector(".roda").style.display = "";
}

// 6.1.3 (professor 01/12): depois de adicionar CADA aluno, os campos de escolha somem e aparece
// "+ Adicionar outro aluno", para ficar claro que é preciso escolher o próximo
function camposAluno(abertos) {
  $("fCampos").hidden = !abertos;
  $("fOutro").hidden = abertos;
}

function mostrarCaixa(job) {
  jobF = job;
  $("fAguarde").hidden = true;
  $("fCaixa").hidden = false;
  camposAluno(true);
  $("faltas").disabled = false;
  const nT = new Set(job.grupos.map((g) => g.turma)).size;
  $("fLido").textContent = `✔ ${nT} turma(s) lida(s) no SIAGE`;
  const sel = $("fTurma"), antes = sel.value;
  sel.innerHTML = "";
  job.grupos.forEach((g, gi) => {
    const t = pendentes(g).reduce((s, a) => s + tempoDaAula(a), 0);
    const o = document.createElement("option");
    o.value = gi;
    const erro = g.aulas.find((a) => a.estado === "erro");
    o.textContent = `${curtaTurma(g.turma)} · ${g.componente} ${t ? `(${t} tempos a registrar)` : erro ? "(erro: " + erro.msg + ")" : "(em dia)"}`;
    o.disabled = !t || !(g.alunos || []).length;
    sel.append(o);
  });
  if (antes && sel.querySelector(`option[value="${antes}"]:not([disabled])`)) sel.value = antes;
  else { const p = sel.querySelector("option:not([disabled])"); if (p) sel.value = p.value; }
  encherAlunos();
  desenharLista();
}

// 6.2.2: o professor digita qualquer parte do nome (sem ligar para acento ou maiúscula) e a lista mostra só quem combina
const semAcento = (s) => (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function encherAlunos() {
  const g = jobF && jobF.grupos[+$("fTurma").value];
  const sel = $("fAluno"), antes = sel.value;
  const busca = semAcento($("fBusca").value).trim().split(/\s+/).filter(Boolean);
  sel.innerHTML = "";
  const todos = (g && g.alunos) || [];
  todos.filter((nome) => busca.every((p) => semAcento(nome).includes(p)))
    .forEach((nome) => { const o = document.createElement("option"); o.value = o.textContent = nome; sel.append(o); });
  $("fNada").hidden = !(todos.length && busca.length && !sel.options.length);
  if ([...sel.options].some((o) => o.value === antes)) sel.value = antes;
  calcular();
}

function calcular() {
  const el = $("fCalc");
  el.innerHTML = "";
  const g = jobF && jobF.grupos[+$("fTurma").value];
  const pct = parseFloat(String($("fPct").value).replace(",", "."));
  if (!g || !Number.isFinite(pct)) return null;
  if (pct < 0 || pct > 100) { el.innerHTML = `<b class="r">Digite uma % entre 0 e 100.</b>`; return null; }
  const aulas = pendentes(g);
  const p = planejarFaltas(aulas, pct);
  const dias = p.lista.map((x) => `<span>${aulas[x.i].data.slice(8, 10)}/${aulas[x.i].data.slice(5, 7)}${x.tempos.length < aulas[x.i].tempos.length ? ` (${x.tempos.length} tempo)` : ""}</span>`).join("");
  el.innerHTML = `Aulas a registrar: <b>${p.total} tempos</b> (${aulas.length} dias)<br>Faltas: <b class="r">${p.faltas} tempo(s)</b> em ${p.lista.length} dia(s) &nbsp;→ frequência <b class="g">${String(p.freq).replace(".", ",")}%</b>${dias ? `<div class="dias">${dias}</div>` : ""}`;
  return p;
}

function desenharLista() {
  const plano = (jobF && jobF.planoFaltas) || [];
  $("fLista").innerHTML = "";
  if (plano.length) {
    const t = document.createElement("div");
    t.className = "tit";
    t.textContent = `Alunos que vão receber faltas (${plano.length})`;
    $("fLista").append(t);
  }
  plano.forEach((x, k) => {
    const d = document.createElement("div");
    const g = jobF.grupos[x.gi];
    d.className = "cx";
    d.innerHTML = `<div class="nm"></div><div class="inf"></div><a href="#">✖ tirar</a>`;
    d.querySelector(".nm").textContent = x.nome;
    d.querySelector(".inf").textContent = `${curtaTurma(g.turma)} · frequência ${String(x.pct).replace(".", ",")}%`;
    d.lastChild.onclick = async (ev) => { ev.preventDefault(); jobF.planoFaltas.splice(k, 1); await salvarPlano(); desenharLista(); };
    $("fLista").append(d);
  });
  $("fIr").disabled = !plano.length;
}

async function salvarPlano() {
  const { job } = await chrome.storage.local.get("job");
  if (!job || job.criado !== jobF.criado) return;
  job.planoFaltas = jobF.planoFaltas;
  await chrome.storage.local.set({ job });
}

let avisoOk = null;
function avisarAdicionado() {
  $("fOk").hidden = false;
  clearTimeout(avisoOk);
  avisoOk = setTimeout(() => { $("fOk").hidden = true; }, 4000);
}

$("fTurma").addEventListener("change", () => { $("fBusca").value = ""; encherAlunos(); });
$("fBusca").addEventListener("input", encherAlunos);
$("fPct").addEventListener("input", calcular);
$("fAdd").addEventListener("click", async () => {
  const gi = +$("fTurma").value, nome = $("fAluno").value;
  const pct = parseFloat(String($("fPct").value).replace(",", "."));
  if (!jobF || !nome) return mostrar("Escolha a turma e o aluno.", "erro");
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) return mostrar("Digite a frequência desejada (0 a 100%).", "erro");
  jobF.planoFaltas = (jobF.planoFaltas || []).filter((x) => !(x.gi === gi && x.nome === nome));
  jobF.planoFaltas.push({ gi, nome, pct });
  await salvarPlano();
  desenharLista();
  mostrar("");
  camposAluno(false);
  avisarAdicionado();
});
$("fOutro").addEventListener("click", () => {
  $("fPct").value = "";
  $("fBusca").value = "";
  $("fOk").hidden = true;
  encherAlunos();
  camposAluno(true);
  $("fBusca").focus();
});

// Botão lilás: lê turmas, últimas aulas e alunos, sem registrar
$("faltas").addEventListener("click", async () => {
  const aba = await abaDoSiage();
  if (!aba) return mostrar("Abra o SIAGE (professor.see.pb.gov.br) nesta aba e tente de novo.", "erro");
  const { job: antigo } = await chrome.storage.local.get("job");
  if (antigo && antigo.status === "rodando") return mostrar("Já há um registro em andamento. Pare pelo painel da página antes.", "erro");
  mostrar("");
  $("faltas").disabled = true;
  $("fCaixa").hidden = true;
  $("fAguarde").hidden = false;
  $("fAguarde").querySelector(".roda").style.display = "";
  $("fAndamento").textContent = "Lendo as turmas no SIAGE…";
  $("fBarra").style.width = "0%";
  try {
    const r = await aulasAutomaticas(aba);
    await comecar({ ...r, leitura: true });
    const { job } = await chrome.storage.local.get("job");
    if (!job || !job.leitura) { fecharCaixaFaltas(); $("faltas").disabled = false; }
  } catch (e) {
    fecharCaixaFaltas();
    $("faltas").disabled = false;
    mostrar("Não consegui ler suas turmas: " + e.message, "erro");
  }
});

// Registrar: as faltas entram em cada aula; os outros alunos ficam presentes
$("fIr").addEventListener("click", async () => {
  if (!$("senha").value) return mostrar("Digite a senha do SIAGE primeiro.", "erro");
  const aba = await abaDoSiage();
  if (!aba) return mostrar("Abra o SIAGE (professor.see.pb.gov.br) nesta aba e tente de novo.", "erro");
  const { job } = await chrome.storage.local.get("job");
  if (!job || job.status !== "lido") return mostrar("Clique de novo no botão lilás para ler as turmas.", "erro");
  job.planoFaltas = jobF.planoFaltas || [];
  job.grupos.forEach((g) => g.aulas.forEach((a) => { delete a.faltas; }));
  for (const x of job.planoFaltas) {
    const aulas = pendentes(job.grupos[x.gi]);
    planejarFaltas(aulas, x.pct).lista.forEach(({ i, tempos }) => { (aulas[i].faltas = aulas[i].faltas || []).push({ nome: x.nome, tempos }); });
  }
  const nAlunos = job.planoFaltas.length;
  job.leitura = false;
  job.status = "rodando";
  job.resumo = [...(job.resumo || []), `Faltas para ${nAlunos} aluno(s); os outros ficam presentes`];
  await chrome.storage.session.set({ senha: $("senha").value });
  await chrome.storage.local.set({ job });
  try {
    await acordarMotor(aba);
    fecharCaixaFaltas();
    mostrar("Começou! Acompanhe o painel na página do SIAGE.", "ok");
  } catch (e) {
    mostrar("Erro: " + e.message, "erro");
  }
  mostrarTrabalho();
});

function acompanharLeitura(job) {
  if (!job) return;
  if (job.leitura && (job.status === "rodando" || job.status === "parado")) mostrarAguarde(job);
  else if (job.status === "lido") mostrarCaixa(job);
}
chrome.storage.onChanged.addListener((mud, area) => {
  if (area === "local" && mud.job) acompanharLeitura(mud.job.newValue);
});
chrome.storage.local.get("job", ({ job }) => {
  if (job && job.leitura && job.status === "rodando") $("faltas").disabled = true;
  acompanharLeitura(job);
});
