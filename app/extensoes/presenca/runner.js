// Motor da extensão: roda dentro do SIAGE (professor.see.pb.gov.br).
// O trabalho fica salvo em chrome.storage, então continua mesmo se a página recarregar.
(() => {
  if (window.__siageRunner) return;
  window.__siageRunner = true;

  const norm = (s) => (s || "").toString().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
  const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
  const visivel = (el) => !!el && !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
  const q = (sel, raiz = document) => [...raiz.querySelectorAll(sel)];
  async function aguardar(fn, ms = 8000) {
    const fim = Date.now() + ms;
    while (Date.now() < fim) { const r = fn(); if (r) return r; await esperar(150); }
    return null;
  }
  const botoes = () => q("button, a.btn, [role=button]").filter((b) => visivel(b) && !b.closest("#siage-fila-painel"));
  const botaoComTexto = (re) => botoes().find((b) => re.test(norm(b.textContent || b.value)));
  function campo(re) {
    const lab = q("label").filter(visivel).find((l) => re.test(norm(l.textContent)));
    if (!lab) return null;
    return lab.closest(".form-group, app-field") || lab.parentElement;
  }
  const naTelaDeCadastro = () => !!botaoComTexto(/^salvar/);
  const naLista = () => !naTelaDeCadastro() && !!botaoComTexto(/registrar frequencia/);
  function mensagemDoSistema() {
    const m = q(".toast-message, .toast-body, .ui-toast-detail, .ui-toast-summary, .p-toast-detail, .swal2-html-container, .swal2-title, .alert, .invalid-feedback, .ui-message-error")
      .filter(visivel).map((e) => e.textContent.trim()).filter(Boolean);
    return m.join(" ").slice(0, 160);
  }


  const URL_LISTAGEM = location.origin + "/diario/minhas-turmas/listagem-turmas";
  const dataBR = (iso) => iso.split("-").reverse().join("/");
  const lerJob = async () => (await chrome.storage.local.get("job")).job;
  const gravarJob = (job) => chrome.storage.local.set({ job });
  // 6.0.9: última aula registrada de cada turma·componente (só turma e data; nada de aluno ou senha).
  // Na próxima vez, a turma cujas aulas pendentes são todas até essa data aparece "em dia" sem abrir o SIAGE.
  const chaveMemoria = (g) => `${norm(g.turma)}|${norm(g.componente)}`;
  const lerMemoria = async () => (await chrome.storage.local.get("registrados")).registrados || {};
  async function lembrar(g, data) {
    if (!g.turma || !data) return;
    const mem = await lerMemoria();
    const k = chaveMemoria(g);
    if (!mem[k] || data > mem[k]) { mem[k] = data; await chrome.storage.local.set({ registrados: mem }); }
  }
  async function lerSenha() {
    try { return (await chrome.storage.session.get("senha")).senha || ""; } catch (e) { return ""; }
  }

  // "2ª SÉRIE H" -> reconhece "2ª SÉRIE H", "2a serie h", "2º Série - H"...
  function reTurma(turma) {
    const m = norm(turma).match(/(\d+)\s*[ªaº°o]?\s*serie\s*-?\s*([a-z])\b/);
    if (!m) return new RegExp(norm(turma).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    return new RegExp(`(^|[^0-9])${m[1]}\\s*[ªaº°o]?\\s*serie\\s*-?\\s*${m[2]}([^a-z]|$)`);
  }
  // "Práticas Integradoras I" não pode casar com "Práticas Integradoras II"
  const APELIDOS = { isc: "Inovação Social e Científica" };
  const nomeComponente = (c) => APELIDOS[norm(c)] || c;
  const reComp = (comp) => new RegExp(`(^|[^a-z])${norm(comp).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z]|$)`);

  // Confere no cabeçalho da página de frequência se é a turma/componente certos
  function paginaDaTurma(grupo) {
    const h4 = q("h4").map((e) => norm(e.innerText || e.textContent)).join(" | ");
    const comp = q("strong").filter((s) => /componente curricular/.test(norm(s.textContent)))
      .map((s) => norm(s.parentElement.innerText || s.parentElement.textContent)).join(" | ");
    return reTurma(grupo.turma).test(h4) && (!grupo.componente || reComp(nomeComponente(grupo.componente)).test(comp));
  }
  // ---------- Frequência pelo JSON do SIAGE (só dentro do aplicativo SIAGE Professor) ----------
  // O aplicativo entrega a identificação que a própria página do SIAGE usa (window.__ponte.api). Com ela a extensão
  // lê a última aula, lê os alunos e grava a frequência direto no SIAGE, sem abrir a turma nem preencher a tela.
  // No Chrome não existe: tudo continua como antes. Se algo não der certo pelo JSON, a turma é feita pela página.
  const API_SIAGE = "https://api.esaber-professor.see.pb.gov.br/api/";
  let apiId = null, turmasApi = null;
  const temJson = () => !!(window.__ponte && typeof window.__ponte.api === "function");
  async function identificacaoApi() {
    if (!temJson()) return null;
    for (let i = 0; i < 20; i++) {
      const a = await window.__ponte.api().catch(() => null);
      if (a && a.autorizacao && a.ano && a.matricula) return (apiId = a);
      await esperar(500);
    }
    return null;
  }
  async function pedirApi(caminho, metodo = "GET", corpo) {
    try {
      const op = { method: metodo, headers: { Authorization: apiId.autorizacao } };
      if (corpo !== undefined) { op.headers["Content-Type"] = "application/json"; op.body = JSON.stringify(corpo); }
      const r = await fetch(API_SIAGE + caminho, op);
      let b = null; try { b = await r.json(); } catch (e) {}
      return { s: r.status, b };
    } catch (e) { return { s: 0, b: null }; }
  }
  const getApi = async (c) => { const r = await pedirApi(c); return r.s === 200 ? r.b : null; };
  const listaJson = (b) => Array.isArray(b) ? b : b && typeof b === "object" ? (Array.isArray(b.data) ? b.data : b.data && typeof b.data === "object" ? listaJson(b.data) : b.items || b.itens || b.content || []) : [];
  const nomeDe = (v) => (v && typeof v === "object" ? v.nome || v.descricao || "" : v || "");
  const textoDoSiage = (b) => { if (typeof b === "string") return b.slice(0, 200); const m = b && (b.message || b.mensagem || b.erro || b.error || (Array.isArray(b.errors) && b.errors.join(" ")) || (b.data && typeof b.data === "string" && b.data)); return m ? String(m).slice(0, 200) : b ? JSON.stringify(b).slice(0, 200) : ""; };
  // Códigos da turma·componente no SIAGE (lista de turmas do professor, em páginas)
  async function idsDoGrupo(grupo) {
    if (!grupo.turma || !(apiId || (await identificacaoApi()))) return null;
    if (!turmasApi) {
      const base = `formacao-turma-aluno/curriculo-professor/turmas?anoLetivoId=${apiId.ano}&profissionalMatriculaId=${apiId.matricula}&numPerPage=100&page=`;
      const b1 = await getApi(base + 1);
      const t1 = b1 && b1.data && b1.data.turmas;
      if (!t1) return null;
      let itens = listaJson(t1);
      const vistos = new Set(itens.map((x) => JSON.stringify(x)));
      for (let p = 2; p <= Math.min(Number(t1.pageCount) || 1, 30); p++) {
        const novos = listaJson(((await getApi(base + p)) || {}).data?.turmas).filter((x) => !vistos.has(JSON.stringify(x)));
        if (!novos.length) break;
        novos.forEach((x) => vistos.add(JSON.stringify(x))); itens = itens.concat(novos);
      }
      turmasApi = { itens, escolaId: b1.data.escolaId || "" };
    }
    const comp = grupo.componente ? reComp(nomeComponente(grupo.componente)) : null;
    let achou = turmasApi.itens.filter((it) => it.formacaoTurmaId && it.componenteCurricularLocalId
      && reTurma(grupo.turma).test(norm(it.nomeTurma || it.turma)) && (!comp || comp.test(norm(nomeDe(it.componenteCurricular)))));
    if (achou.length > 1 && grupo.componente) achou = achou.filter((it) => norm(nomeDe(it.componenteCurricular)) === norm(nomeComponente(grupo.componente)));
    const ids = [...new Set(achou.map((it) => it.formacaoTurmaId + "|" + it.componenteCurricularLocalId))];
    if (ids.length !== 1) return null; // nenhuma ou mais de uma: a página decide
    const it = achou[0];
    return { tId: it.formacaoTurmaId, cId: it.componenteCurricularLocalId, bncc: it.curriculoMatrizCurricularBnccComponenteCurricularId || null, itin: it.curriculoMatrizItinerarioComponenteCurricularId || null };
  }
  // Última aula com frequência lançada (null = não deu para ler)
  async function ultimoPeloJson(ids) {
    const q = `DiarioClasseFrequencia/listagem-frequencia?formacaoTurmaId=${ids.tId}&anoLetivoId=${apiId.ano}&componenteCurricularId=${ids.cId}`;
    const b = await getApi(q);
    if (!b) return null;
    const hoje = new Date().toISOString().slice(0, 10);
    const datas = (l) => l.map((x) => String(x.data || x.dataAula || "").match(/^(\d{4})-(\d{2})-(\d{2})/) || String(x.data || x.dataAula || "").match(/^(\d{2})\/(\d{2})\/(\d{4})/))
      .filter(Boolean).map((m) => (m[1].length === 4 ? `${m[1]}-${m[2]}-${m[3]}` : `${m[3]}-${m[2]}-${m[1]}`));
    const l1 = listaJson(b);
    let todas = datas(l1);
    if (l1.length && !todas.length) return null; // formato desconhecido
    const d = b.data && !Array.isArray(b.data) ? b.data : b;
    const paginas = Math.min(Number(d.totalPages || d.pageCount || 1), 40);
    const outras = await Promise.all(Array.from({ length: Math.max(0, paginas - 1) }, (_, i) => getApi(q + "&page=" + (i + 2))));
    for (const o of outras) { if (!o) return null; todas = todas.concat(datas(listaJson(o))); }
    todas = todas.filter((x) => x.startsWith(hoje.slice(0, 4)) && x <= hoje).sort();
    return { data: todas.length ? todas.pop() : null };
  }
  // Alunos da turma naquele dia, como a tela de Registrar Frequência mostra: [{ id, nome }] (null = não deu)
  const nomeAluno = (it) => {
    for (const k of ["nome", "nomeAluno", "nomeEstudante", "alunoNome", "estudanteNome", "nomeCompleto"]) if (typeof it[k] === "string" && it[k].trim()) return it[k];
    for (const k of ["aluno", "estudante", "pessoa"]) if (it[k] && typeof it[k] === "object" && typeof it[k].nome === "string") return it[k].nome;
    const k = Object.keys(it).find((c) => /nome/i.test(c) && typeof it[c] === "string" && !/escola|turma|componente|mae|pai|social/i.test(c));
    return k ? it[k] : "";
  };
  let chavesAlunosJson = null, formatoAlunosJson = null;
  // 21/10: a lista de alunos não vem em data/items: procura a primeira lista de objetos na resposta
  function listaFunda(b) {
    const fila = [b];
    for (let n = 0; fila.length && n < 200; n++) {
      const o = fila.shift();
      if (Array.isArray(o)) { if (o.length && o[0] && typeof o[0] === "object" && !Array.isArray(o[0])) return o; o.forEach((x) => x && typeof x === "object" && fila.push(x)); }
      else if (o && typeof o === "object") Object.values(o).forEach((v) => v && typeof v === "object" && fila.push(v));
    }
    return [];
  }
  const formato = (b, nivel = 0) => (b && typeof b === "object" && nivel < 3 ? (Array.isArray(b) ? `[${b.length}:${formato(b[0], nivel + 1)}]` : `{${Object.keys(b).slice(0, 15).map((k) => k + (b[k] && typeof b[k] === "object" ? ":" + formato(b[k], nivel + 1) : "")).join(",")}}`) : "");
  async function alunosPeloJson(ids, data) {
    const tentar = (itens, aceitaId) => {
      if (itens[0] && !chavesAlunosJson) chavesAlunosJson = Object.keys(itens[0]).slice(0, 40);
      const l = itens.map((it) => ({ id: it.formacaoTurmaAlunoId || (aceitaId && it.id) || "", nome: String(nomeAluno(it)).replace(/\s+/g, " ").trim() }));
      return l.length && l.every((a) => a.id && a.nome) ? l : null;
    };
    const dia = encodeURIComponent(`${data || new Date().toISOString().slice(0, 10)} 00:00:00`);
    const bEst = await getApi(`diario-classe-registro-aula/estudante/${ids.tId}?data=${dia}`);
    const est = listaFunda(bEst);
    if (!est.length && !formatoAlunosJson) formatoAlunosJson = "estudante " + formato(bEst).slice(0, 400);
    const r1 = tentar(est, false);
    if (r1) return r1;
    let itens = [];
    for (let p = 1; p <= 10; p++) {
      const b = await getApi(`formacao-turma-aluno/professor/turmas/${ids.tId}/alunos?componenteCurricularId=${ids.cId}&profissionalMatriculaId=${apiId.matricula}&page=${p}`);
      const l = listaFunda(b);
      if (!l.length && p === 1 && !formatoAlunosJson) formatoAlunosJson = "alunos " + formato(b).slice(0, 400);
      if (!l.length || (itens.length && JSON.stringify(l[0]) === JSON.stringify(itens[0]))) break;
      itens = itens.concat(l);
      const d = b && b.data && !Array.isArray(b.data) ? b.data : b;
      if (!(Number(d && (d.pageCount || d.totalPages)) > p)) break;
    }
    return tentar(itens, true);
  }
  // Grava uma aula pelo JSON. Devolve { ok, msg, parar, repetida }, ou null / { pagina } quando não deu (faz pela página).
  async function gravarPeloJson(ids, aula) {
    if (!aula.periodo || !aula.tempos || !aula.tempos.length) return null;
    const alunos = await alunosPeloJson(ids, aula.data);
    if (!alunos) return null;
    const faltas = {};
    const fora = [];
    for (const f of aula.faltas || []) {
      const a = alunos.find((x) => norm(x.nome) === norm(f.nome));
      if (!a) { fora.push(f.nome); continue; }
      faltas[a.id] = new Set(f.tempos.map(Number));
    }
    if (fora.length) return { ok: false, msg: "não consegui marcar a falta de " + fora.map((n) => `${n} (não está na lista)`).join(", ") };
    const senha = await lerSenha();
    if (!senha) return { ok: false, msg: "o SIAGE pediu a senha; digite-a na extensão", parar: true };
    const v = await pedirApi("usuario/validar-senha", "POST", { password: senha });
    if (v.s !== 200) return { pagina: true, msg: `validar senha (${v.s}) ${textoDoSiage(v.b)}` }; // a página confere a senha do jeito dela
    const tempos = aula.tempos.map(Number);
    const corpo = {
      formacaoTurmaId: ids.tId, matriculaId: apiId.matricula, componenteCurricularId: ids.cId, anoLetivoId: apiId.ano,
      matrizCurricularBnccComponenteId: ids.bncc, matrizItinerarioComponenteId: ids.itin, // 21/10: componente de itinerário sem este código → 400
      dataAula: `${aula.data} 00:00:00`, periodo: `PERIODO_${aula.periodo}`, tempo: tempos.map((t) => `TEMPO_${t}`),
      alunos: tempos.flatMap((t) => alunos.map((a) => ({ formacaoTurmaAlunoId: a.id, tempo: `TEMPO_${t}`, presenca: !(faltas[a.id] && faltas[a.id].has(t)) }))),
    };
    const r = await pedirApi("DiarioClasseFrequencia", "POST", corpo);
    if (r.s === 200 || r.s === 201 || r.s === 204) return { ok: true, msg: "gravada pelo JSON" };
    const t = textoDoSiage(r.b);
    if (/ja (existe|possui|foi|cadastrad|registrad|lancad)|duplic/.test(norm(t))) return { ok: false, repetida: true, msg: t };
    // Não gravou: a aula é feita pela página (e a resposta fica no trabalho para ajustar o envio)
    return { pagina: true, msg: `frequência (${r.s}) ${t}` };
  }

  const naPaginaDeFrequencia = () => /\/turma\/[^/]+\/frequencia/.test(location.pathname);

  // ---------- Painel ----------
  const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;");
  let painel;
  let detalhesAbertos = false;
  // 6.0.9: em cima só o que está acontecendo e quantas turmas terminaram; avisos de uma turma ficam no cartão dela,
  // o resto em "Detalhes da leitura" (fechado). Laranja = faltam registros, verde = em dia/atualizada, vermelho = erro.
  function desenharPainel(job, atual) {
    if (!painel || !document.body.contains(painel)) {
      painel = document.createElement("div");
      painel.id = "siage-fila-painel";
      painel.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:2147483647;width:340px;max-height:60vh;overflow:auto;background:#fff;color:#1f2937;border:1px solid #d1d5db;border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,.2);font:13px system-ui,sans-serif;padding:12px";
      document.body.appendChild(painel);
    }
    const rodando = job.status === "rodando";
    const lendo = job.leitura || job.status === "lido";
    const pend = (g) => g.aulas.filter((a) => a.estado === "pendente").length;
    const atualGi = !rodando ? -1 : job.leitura ? job.grupos.findIndex((g) => !g.lido) : job.grupos.findIndex((g) => pend(g) > 0);
    const conferida = (g) => job.modo !== "atualizar" || "ultimo" in g || !g.turma;
    const COR = {
      verde: { fundo: "#f0fdf4", borda: "#16a34a", cor: "#15803d" },
      laranja: { fundo: "#fff7ed", borda: "#ea580c", cor: "#c2410c" },
      vermelho: { fundo: "#fef2f2", borda: "#dc2626", cor: "#b91c1c" },
      cinza: { fundo: "#fff", borda: "#d1d5db", cor: "#374151" },
    };
    const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
    // Avisos e trocas que falam de uma turma·componente vão para o cartão dela
    const doGrupo = (g, txt) => g.turma && reTurma(g.turma).test(norm(txt)) && (!g.componente || reComp(nomeComponente(g.componente)).test(norm(txt)));
    const notaCurta = (txt) => {
      const i = txt.indexOf(": ");
      if (i < 0) return txt;
      const m = txt.slice(0, i).match(/\((\d)º semestre\)/);
      return (m ? `${m[1]}º semestre: ` : "") + txt.slice(i + 2);
    };
    const notas = [...(job.resumo || []), ...(job.avisos || [])];
    const estado = job.grupos.map((g, i) => {
      const p = pend(g), ok = g.aulas.filter((a) => a.estado === "ok").length, erro = g.aulas.filter((a) => a.estado === "erro").length;
      if (lendo) {
        if (g.lido) return erro ? { cor: "vermelho", selo: "✖ Com erro", ordem: 3 } : { cor: "verde", selo: "✔ Lida", ordem: 4 };
        return i === atualGi ? { cor: "laranja", selo: "● Lendo", ordem: 0 } : { cor: "cinza", selo: "Na fila", ordem: 2 };
      }
      if (p) {
        if (!conferida(g)) return i === atualGi ? { cor: "laranja", selo: "● Conferindo", ordem: 0 } : { cor: "cinza", selo: "Na fila", ordem: 2 };
        if (i === atualGi) return { cor: "laranja", selo: `● Registrando ${ok + erro + 1} de ${ok + erro + p}`, ordem: 0 };
        return { cor: "laranja", selo: `● ${p === 1 ? "Falta 1 registro" : `Faltam ${p} registros`}`, ordem: 1 };
      }
      if (erro) return { cor: "vermelho", selo: `✖ ${plural(erro, "com erro", "com erro")}`, ordem: 3 };
      return ok ? { cor: "verde", selo: "✔ Atualizada", ordem: 4 } : { cor: "verde", selo: "✔ Em dia", ordem: 4 };
    });
    const cartao = (g, i) => {
      const e = estado[i], c = COR[e.cor];
      const ok = g.aulas.filter((a) => a.estado === "ok").length;
      const nome = g.turma ? `${g.turma}${g.componente ? " · " + g.componente : ""}` : "Turma aberta";
      const sem = g.semestre ? (g.anoTodo ? " · ano todo" : ` · ${g.semestre}º semestre`) : "";
      let sub;
      if (lendo) sub = g.lido ? `${plural(pend(g), "aula a registrar", "aulas a registrar")} · ${(g.alunos || []).length} alunos` : "";
      else if (e.selo === "Na fila") sub = "vai conferir no SIAGE";
      else if (ok) sub = `${plural(ok, "registro feito", "registros feitos")} · última: ${dataBR(g.aulas.filter((a) => a.estado === "ok").map((a) => a.data).sort().at(-1))}`;
      else if ("ultimo" in g) sub = g.ultimo ? `última: ${dataBR(g.ultimo)}${g.daMemoria ? " · conferida antes" : ""}` : "nenhuma aula lançada ainda";
      else sub = "";
      sub += sub || !sem ? sem : sem.slice(3);
      // Erros iguais da mesma turma viram uma linha só
      const porMsg = new Map();
      g.aulas.filter((a) => a.estado === "erro").forEach((a) => { if (!porMsg.has(a.msg)) porMsg.set(a.msg, []); porMsg.get(a.msg).push(a.data); });
      const erros = [...porMsg].map(([msg, ds]) => `<div style="margin-top:3px;font-size:11.5px;color:#b91c1c">✖ ${esc(msg)} (${ds.length > 1 ? `${ds.length} aulas, ${dataBR(ds[0])} a ${dataBR(ds.at(-1))}` : dataBR(ds[0])})</div>`).join("");
      const minhas = notas.filter((t) => doGrupo(g, t)).map((t) => `<div style="margin-top:3px;font-size:11px;color:#6b7280;font-style:italic">ⓘ ${esc(notaCurta(t))}</div>`).join("");
      return `<div style="margin-top:5px;padding:6px 8px;border-radius:6px;background:${c.fundo};border-left:3px solid ${c.borda}"><span style="float:right;font-size:11px;font-weight:700;margin-left:6px;color:${e.selo === "Na fila" ? "#9ca3af" : c.cor}">${e.selo}</span><b style="color:${c.cor}">${esc(nome)}</b>${sub ? `<br><small style="color:#6b7280">${sub}</small>` : ""}${erros}${minhas}</div>`;
    };
    const ordem = job.grupos.map((g, i) => i).sort((x, y) => estado[x].ordem - estado[y].ordem || x - y);
    const nFim = lendo ? job.grupos.filter((g) => g.lido).length : job.grupos.filter((g) => !pend(g)).length;
    const nErro = estado.filter((e) => e.cor === "vermelho").length;
    const contagem = `<div style="font-size:12px;font-weight:600;margin:6px 0 2px">Turmas ${lendo ? "lidas" : "finalizadas"}: ${nFim} de ${job.grupos.length}${nErro ? ` · <span style="color:#b91c1c">${nErro} com erro</span>` : ""}</div>`;
    // Avisos sem cartão (ex.: turma do horário que não está no SIAGE): texto vermelho embaixo
    const naoAchadas = (job.avisos || []).filter((t) => !job.grupos.some((g) => doGrupo(g, t)));
    const detalhes = [...(job.resumo || []).map((t) => "✓ " + t), ...(job.avisos || []).map((t) => "⚠ " + t),
      ...job.grupos.flatMap((g) => g.aulas.filter((a) => a.estado === "erro").map((a) => `✖ ${g.turma || ""}${g.componente ? " · " + g.componente : ""} ${dataBR(a.data)}: ${a.msg}`))];
    const titulo = rodando ? (job.leitura ? "Lendo turmas e alunos (sem registrar)" : (job.planoFaltas || []).length ? "Registrar frequências com faltas" : job.auto ? "Registrar frequências automaticamente" : "Registrando frequência")
      : job.status === "concluido" ? "Concluído" : job.status === "lido" ? "Leitura concluída" : "Parado";
    painel.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
      <b>${titulo}</b>
      <button type="button" id="siage-fila-botao" style="border:1px solid ${rodando ? "#b91c1c" : "#6b7280"};color:${rodando ? "#b91c1c" : "#374151"};background:#fff;border-radius:6px;padding:2px 8px;cursor:pointer">${rodando ? "Parar" : "Fechar"}</button></div>
      <div style="color:#1d4ed8;margin-bottom:6px">${esc(atual || "")}</div>${contagem}${ordem.map((i) => cartao(job.grupos[i], i)).join("")}
      ${naoAchadas.length ? `<div style="margin-top:8px;color:#b91c1c;font-size:12px">${naoAchadas.map((t) => "⚠ " + esc(t)).join("<br>")}</div>` : ""}
      ${detalhes.length ? `<div style="margin-top:8px;font-size:12px"><a href="#" id="siage-fila-detalhes" style="color:#2563eb">${detalhesAbertos ? "▾" : "▸"} Detalhes da leitura (${detalhes.length})</a></div>
      <div id="siage-fila-lista" style="${detalhesAbertos ? "" : "display:none;"}margin-top:6px;padding:6px 8px;background:#f9fafb;border-radius:6px;font-size:12px;color:#4b5563">${detalhes.map(esc).join("<br>")}</div>` : ""}`;
    painel.querySelector("#siage-fila-botao").onclick = async () => {
      if (rodando) { const j = await lerJob(); j.status = "parado"; await gravarJob(j); desenharPainel(j, "Parando depois da aula atual…"); }
      else painel.remove();
    };
    const link = painel.querySelector("#siage-fila-detalhes");
    if (link) link.onclick = (ev) => {
      ev.preventDefault();
      detalhesAbertos = !detalhesAbertos;
      painel.querySelector("#siage-fila-lista").style.display = detalhesAbertos ? "" : "none";
      link.textContent = `${detalhesAbertos ? "▾" : "▸"} Detalhes da leitura (${detalhes.length})`;
    };
  }

  // ---------- Última aula já lançada ----------
  // Na aba Frequência, a tabela "Data | Período | Tempo | Presença | Responsável" lista as aulas
  // lançadas, a mais recente em cima. Devolve a maior data da primeira página (aaaa-mm-dd) ou null.
  function tabelaDeAulas() {
    return q("table").filter(visivel).find((t) => {
      const ths = q("thead th", t).map((th) => norm(th.textContent));
      return ths[0] === "data" && ths.some((x) => /^tempo/.test(x));
    });
  }
  async function lerUltimoRegistro() {
    const datas = () => {
      const t = tabelaDeAulas();
      if (!t) return null;
      return q("tbody tr", t).map((tr) => (norm((tr.querySelector("td") || {}).textContent || "").match(/(\d{2})\/(\d{2})\/(\d{4})/) || []))
        .filter((m) => m.length).map((m) => `${m[3]}-${m[2]}-${m[1]}`);
    };
    // espera a lista carregar: linhas com data, ou a tabela vazia por alguns segundos
    let vaziaDesde = 0;
    const lidas = await aguardar(() => {
      const d = datas();
      if (d && d.length) return d;
      if (d) { vaziaDesde = vaziaDesde || Date.now(); if (Date.now() - vaziaDesde > 4000) return "vazia"; }
      return null;
    }, 15000);
    if (!lidas) return { erro: true };
    if (lidas === "vazia") return { data: null };
    return { data: lidas.sort().at(-1) };
  }

  // ---------- Abrir a turma ----------
  // Percorre as páginas da listagem (ngx-pagination) até achar a linha da turma+componente.
  // Depois de cada clique espera as LINHAS mudarem (o SIAGE pode demorar e mostrar "carregando"
  // com as linhas antigas na tela); se não achar, varre de novo desde a primeira página.
  async function acharNaListagem(grupo) {
    const rt = reTurma(grupo.turma);
    const linhas = () => q("tbody tr").filter((tr) => visivel(tr) && !tr.closest("#siage-fila-painel") && q("td", tr).length >= 4);
    const assinatura = () => linhas().map((tr) => tr.textContent.replace(/\s+/g, " ").trim()).join("¦");
    // Listagem do SIAGE: uma linha por turma+componente; colunas TURMA ("3ª SÉRIE L - ANÁLISES CLÍNICAS") e COMPONENTE CURRICULAR
    const acharLinha = () => linhas().find((tr) => {
      const celulas = q("td", tr).map((td) => norm(td.innerText || td.textContent));
      return celulas.some((c) => rt.test(c)) && (!grupo.componente || celulas.some((c) => c === norm(nomeComponente(grupo.componente))));
    });
    const paginaAtual = () => {
      const li = q(".ngx-pagination li.current, .pagination li.current, .pagination li.active")[0];
      const n = li ? parseInt(norm(li.textContent).replace(/\D+/g, " ").trim().split(" ").pop(), 10) : NaN;
      return Number.isFinite(n) ? n : 1;
    };
    const linkPagina = (n) => q(".ngx-pagination li a, .pagination li a").find((a) => visivel(a) && norm(a.textContent).replace(/page|pagina|you're on/g, "").trim() === String(n));
    async function irPara(clicar) {
      const antes = assinatura();
      clicar();
      const mudou = await aguardar(() => linhas().length > 0 && assinatura() !== antes, 20000);
      await esperar(600);
      return !!mudou;
    }
    for (let volta = 1; volta <= 2; volta++) {
      await aguardar(() => linhas().length > 0, 15000);
      const um = linkPagina(1);
      if (um && paginaAtual() !== 1) await irPara(() => um.click());
      for (let p = 1; p <= 30; p++) {
        await aguardar(() => linhas().length > 0, 15000);
        const linha = acharLinha();
        if (linha) return linha;
        const prox = linkPagina(paginaAtual() + 1)
          || q("li.pagination-next:not(.disabled) a, .pagination-next:not(.disabled) a, a[aria-label*='Next'], a[aria-label*='Próxima']").find(visivel);
        if (!prox) break;
        if (!(await irPara(() => prox.click()))) break; // clicou e nada mudou: era a última
      }
      await esperar(2000);
    }
    return null;
  }

  async function abrirTurma(job, gi) {
    const grupo = job.grupos[gi];
    if (naPaginaDeFrequencia() && paginaDaTurma(grupo)) { grupo.reaberturas = 0; return "ok"; } // abriu certo: zera as novas tentativas
    const chaveAbrindo = "siageAbrindo:" + norm(grupo.turma) + "|" + norm(grupo.componente);
    const idNaUrl = (location.pathname.match(/\/turma\/([0-9a-f-]{8,})/i) || [])[1];
    if (idNaUrl && !grupo.turmaId) {
      // Voltou de um clique em "Visualizar" que recarregou a página
      await aguardar(() => paginaDaTurma(grupo), 6000);
      if (paginaDaTurma(grupo) || sessionStorage.getItem(chaveAbrindo)) {
        grupo.turmaId = idNaUrl;
        sessionStorage.removeItem(chaveAbrindo);
        await gravarJob(job);
      }
    }
    if (grupo.turmaId) {
      const alvo = `${URL_LISTAGEM}/turma/${grupo.turmaId}/frequencia`;
      if (location.href !== alvo) { location.href = alvo; return "navegando"; }
      await aguardar(() => paginaDaTurma(grupo), 10000);
      return paginaDaTurma(grupo) ? "ok" : await reabrirPelaListagem(job, grupo);
    }
    if (!/\/listagem-turmas\/?$/.test(location.pathname)) { location.href = URL_LISTAGEM; return "navegando"; }
    const linha = await acharNaListagem(grupo);
    if (!linha) {
      // A listagem pode não ter carregado ("Falha na operação." do SIAGE): recarrega e procura de novo, até 3 vezes
      if ((grupo.buscas || 0) < 3) {
        grupo.buscas = (grupo.buscas || 0) + 1;
        await gravarJob(job);
        await esperar(5000 * grupo.buscas);
        location.reload();
        return "navegando";
      }
      return "nao-achou";
    }
    grupo.buscas = 0;
    const link = linha.querySelector("#btn-visualizar, button[title=Visualizar]") || q("a[href*='/turma/']", linha)[0]
      || q("button, a", linha).find((b) => /visualizar|acessar|abrir|frequencia|diario/.test(norm(b.title + " " + b.textContent)))
      || q("button, a", linha)[0] || linha;
    // Disciplina semestral: colunas "É semestral?" (Sim/Não) e "Semestre" (1º/2º semestre)
    const ths = q("thead th", linha.closest("table") || document).map((th) => norm(th.textContent));
    const tds = q("td", linha).map((td) => norm(td.innerText || td.textContent));
    const iS = ths.findIndex((t) => /semestral/.test(t)), iSem = ths.findIndex((t) => /^semestre/.test(t));
    grupo.semestre = iS >= 0 && /^sim/.test(tds[iS] || "") ? (/2/.test(tds[iSem] || "") ? 2 : 1) : 0;
    await gravarJob(job);
    sessionStorage.setItem(chaveAbrindo, "1");
    link.click();
    const id = await aguardar(() => (location.pathname.match(/\/turma\/([0-9a-f-]{8,})/i) || [])[1], 10000);
    if (!id) return "nao-abriu";
    grupo.turmaId = id;
    sessionStorage.removeItem(chaveAbrindo);
    await gravarJob(job);
    const aba = await aguardar(() => q("a#frequencia, a.nav-link").find((a) => visivel(a) && /^frequencia$/.test(norm(a.textContent))), 8000);
    if (aba) aba.click(); else { location.href = `${URL_LISTAGEM}/turma/${id}/frequencia`; return "navegando"; }
    await aguardar(() => naPaginaDeFrequencia() && paginaDaTurma(grupo), 10000);
    return paginaDaTurma(grupo) ? "ok" : await reabrirPelaListagem(job, grupo);
  }

  // O SIAGE abriu a turma com outro componente (ele guarda o último aberto, e uma página recarregada
  // perde essa escolha): volta para a listagem e clica em "Visualizar" de novo, até 2 vezes por turma
  async function reabrirPelaListagem(job, grupo) {
    if ((grupo.reaberturas || 0) >= 2) return "errada";
    grupo.reaberturas = (grupo.reaberturas || 0) + 1;
    delete grupo.turmaId;
    await gravarJob(job);
    location.href = URL_LISTAGEM;
    return "navegando";
  }

  const casaTempo = (texto, t) => new RegExp(`(^|[^0-9])${t}\\s*(º|°|o|a|ª)?(\\s|$|[^0-9:])`).test(norm(texto).replace(/[º°ª]/g, "º"));

  // ---------- Alunos (tela Registrar Frequência) ----------
  // Cada aluno é uma linha: td.nome-column com o nome e, para cada tempo escolhido, uma chave (p-inputswitch).
  // Chave ligada (ui-inputswitch-checked / aria-checked="true") = presente; desligada = falta.
  const linhasDeAlunos = () => q("tbody tr").filter((tr) => visivel(tr) && tr.querySelector("td.nome-column"));
  const nomeDoAluno = (tr) => (tr.querySelector("td.nome-column").innerText || tr.querySelector("td.nome-column").textContent).replace(/\s+/g, " ").trim();

  // 6.0.0 (botão lilás): abre Registrar Frequência, preenche data/tempo da primeira aula pendente SEM salvar e lê os nomes
  async function lerAlunos(aula) {
    const nomes = () => { const l = linhasDeAlunos(); return l.length ? l.map(nomeDoAluno).filter(Boolean) : null; };
    if (!naTelaDeCadastro()) {
      const reg = botaoComTexto(/registrar frequencia/);
      if (reg) { reg.click(); await aguardar(naTelaDeCadastro, 10000); await esperar(500); }
    }
    let lidos = await aguardar(nomes, 4000);
    if (!lidos) { await registrarAula(aula, false); lidos = await aguardar(nomes, 20000); }
    if (!lidos) return null;
    // espera a lista parar de crescer
    for (let k = 0, n = -1; k < 15 && lidos.length !== n; k++) { n = lidos.length; await esperar(700); lidos = nomes() || lidos; }
    return lidos;
  }

  // Desliga a chave dos alunos com falta nesta aula (aula.faltas = [{ nome, tempos }]). Devolve "" ou o problema.
  async function marcarFaltas(aula) {
    await aguardar(() => linhasDeAlunos().length, 20000);
    await esperar(800);
    const primeira = linhasDeAlunos()[0];
    const tabela = primeira && primeira.closest("table");
    if (!tabela) return "a lista de alunos não apareceu";
    const ths = q("thead th", tabela).map((th) => th.textContent);
    const problemas = [];
    for (const f of aula.faltas) {
      const tr = linhasDeAlunos().find((l) => norm(nomeDoAluno(l)) === norm(f.nome));
      if (!tr) { problemas.push(`${f.nome} (não está na lista)`); continue; }
      const tds = q(":scope > td", tr);
      for (const t of f.tempos) {
        let col = ths.findIndex((h) => casaTempo(h, t));
        if (col < 0 && ths.length === 2) col = 1; // só um tempo na tela
        const chave = tds[col] && tds[col].querySelector(".ui-inputswitch, .p-inputswitch");
        if (!chave) { problemas.push(`${f.nome} (${t}º tempo)`); continue; }
        const entrada = chave.querySelector("input");
        const ligada = () => /inputswitch-checked/.test(chave.className) || (!!entrada && entrada.getAttribute("aria-checked") === "true");
        if (ligada()) { chave.click(); await aguardar(() => !ligada(), 2000); }
        if (ligada()) problemas.push(`${f.nome} (${t}º tempo)`);
        await esperar(150);
      }
    }
    return problemas.length ? "não consegui marcar a falta de " + problemas.join(", ") : "";
  }

  // ---------- Registrar uma aula (tela Registrar Frequência) ----------
  async function registrarAula(aula, salvar) {
    // Volta para a lista se ficou em outra tela
    if (!naLista() && !naTelaDeCadastro()) await aguardar(() => naLista() || naTelaDeCadastro(), 8000);
    const [ano, mes, dia] = aula.data.split("-").map(Number);
    const resultado = { dataOk: false, temposOk: [], temposFalha: [...aula.tempos], salvou: false, aviso: "" };

    // 0) Se ainda está na lista, abre "Registrar Frequência"
    if (!botaoComTexto(/^salvar/)) {
      const registrar = botaoComTexto(/registrar frequencia/);
      if (registrar) {
        registrar.click();
        await aguardar(() => botaoComTexto(/^salvar/), 10000);
        await esperar(500);
      }
    }
    if (!botaoComTexto(/^salvar/) && !campo(/^tempo/)) {
      resultado.aviso = "Abra a tela de Registrar Frequência da turma.";
      return resultado;
    }

    // ---------- 1) Data (p-calendar) ----------
    const MESES = ["janeiro","fevereiro","marco","abril","maio","junho","julho","agosto","setembro","outubro","novembro","dezembro"];
    const MESES_EN = ["january","february","march","april","may","june","july","august","september","october","november","december"];
    const blocoData = campo(/^data/);
    const inputData = blocoData && (blocoData.querySelector("p-calendar input, input"));
    if (inputData) {
      const painelAberto = () => q(".ui-datepicker, .p-datepicker").find(visivel);
      async function abrirCalendario() {
        inputData.focus();
        inputData.click();
        let p = await aguardar(painelAberto, 2000);
        if (!p) {
          const gatilho = blocoData.querySelector(".ui-datepicker-trigger, .p-datepicker-trigger, button");
          if (gatilho) gatilho.click();
          p = await aguardar(painelAberto, 3000);
        }
        return p;
      }
      let painel = await abrirCalendario();
      if (painel) {
        // Lê mês/ano do cabeçalho. Cada um pode ser texto (span) ou lista (select, com yearNavigator).
        const lerMesAno = () => {
          const eMes = painel.querySelector(".ui-datepicker-month, .p-datepicker-month");
          const eAno = painel.querySelector(".ui-datepicker-year, .p-datepicker-year");
          if (!eMes || !eAno) return null;
          let m;
          if (eMes.tagName === "SELECT") m = eMes.selectedIndex + 1;
          else {
            const t = norm(eMes.textContent);
            m = Math.max(MESES.indexOf(t), MESES_EN.indexOf(t), t ? MESES.findIndex((x) => x.startsWith(t.slice(0, 3))) : -1) + 1;
          }
          const a = eAno.tagName === "SELECT" ? parseInt(eAno.value, 10) : parseInt(eAno.textContent, 10);
          return m && a > 1900 && a < 2100 ? { m, a, eMes, eAno } : null;
        };
        const escolherNaLista = (sel, valor) => {
          const op = [...sel.options].find((o) => o.value === String(valor) || norm(o.textContent) === String(valor));
          if (!op) return false;
          sel.value = op.value;
          sel.dispatchEvent(new Event("change", { bubbles: true }));
          return true;
        };
        // 6.0.11: se não chegar ao mês certo, fecha e reabre o calendário (até 4 tentativas) antes de dar erro
        for (let tentativa = 0; tentativa < 4; tentativa++) {
        if (tentativa) {
          if (painelAberto()) { document.body.click(); await aguardar(() => !painelAberto(), 2000); }
          await esperar(800 * tentativa);
          painel = await abrirCalendario();
          if (!painel) continue;
        }
        let anterior = "";
        let repetidas = 0;
        for (let i = 0; i < 40; i++) {
          const atual = lerMesAno();
          if (!atual) break;
          if (atual.a !== ano && atual.eAno.tagName === "SELECT" && escolherNaLista(atual.eAno, ano)) { await esperar(200); continue; }
          if (atual.m !== mes && atual.eMes.tagName === "SELECT" && escolherNaLista(atual.eMes, mes - 1)) { await esperar(200); continue; }
          const diff = (ano - atual.a) * 12 + (mes - atual.m);
          if (diff === 0) break;
          // Se o cabeçalho não muda depois de clicar, algo está errado: para em vez de sair navegando
          const chave = atual.m + "/" + atual.a;
          repetidas = chave === anterior ? repetidas + 1 : 0;
          anterior = chave;
          if (repetidas >= 3) break;
          const nav = painel.querySelector(diff > 0 ? ".ui-datepicker-next, .p-datepicker-next" : ".ui-datepicker-prev, .p-datepicker-prev");
          if (!nav) break;
          nav.click();
          await esperar(200);
        }
        const ok = painel && lerMesAno();
        if (ok && ok.m === mes && ok.a === ano) break;
        }
        const conferido = painel && lerMesAno();
        if (!conferido || conferido.m !== mes || conferido.a !== ano) {
          resultado.aviso = "Não consegui chegar ao mês certo no calendário.";
          if (painel && visivel(painel)) document.body.click();
          return resultado;
        }
        const celula = q("td", painel).find((td) =>
          !/other-month|ui-datepicker-other|p-datepicker-other/.test(td.className) && norm(td.textContent) === String(dia));
        const alvo = celula && celula.querySelector("a, span");
        if (alvo && !/ui-state-disabled|p-disabled/.test(alvo.className + " " + celula.className)) {
          alvo.click();
          await esperar(300);
          // Confere a data que ficou no campo antes de seguir (nunca salva data errada)
          const dd = String(dia).padStart(2, "0"), mm = String(mes).padStart(2, "0");
          const valor = (inputData.value || "").replace(/\s/g, "");
          resultado.dataOk = [`${dd}/${mm}/${ano}`, `${dd}/${mm}/${String(ano).slice(2)}`, `${ano}-${mm}-${dd}`].some((f) => valor.includes(f));
          if (!resultado.dataOk) resultado.aviso = `O campo ficou com "${inputData.value}", não com a data pedida.`;
        } else {
          resultado.aviso = "O dia escolhido está bloqueado no calendário do SIAGE.";
        }
        if (visivel(painel)) document.body.click();
      }
    }
    if (!resultado.dataOk) {
      if (!resultado.aviso) resultado.aviso = "Não consegui escolher a data no calendário.";
      return resultado;
    }
    await esperar(600); // o SIAGE pode carregar os tempos depois da data

    // ---------- 1b) Período (p-autocomplete) ----------
    if (aula.periodo) {
      const blocoPer = campo(/^periodo/);
      if (blocoPer) {
        const inputPer = blocoPer.querySelector("input");
        const itemPer = "li.ui-autocomplete-list-item, li.p-autocomplete-item";
        const casaPer = (li) => new RegExp(`^${aula.periodo}\\s*(º|°|o)?\\s*periodo`).test(norm(li.textContent));
        const jaTem = () => inputPer && new RegExp(`^${aula.periodo}\\D`).test(norm(inputPer.value));
        if (!jaTem()) {
          const abrir = () => {
            const dd = blocoPer.querySelector(".ui-autocomplete-dropdown, .p-autocomplete-dropdown");
            if (dd) dd.click(); else if (inputPer) { inputPer.focus(); inputPer.click(); }
          };
          abrir();
          let item = await aguardar(() => q(itemPer).filter(visivel).find(casaPer), 3000);
          if (!item && inputPer) {
            // alguns autocompletes só listam ao digitar
            inputPer.focus();
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(inputPer, String(aula.periodo));
            inputPer.dispatchEvent(new Event("input", { bubbles: true }));
            inputPer.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: String(aula.periodo) }));
            item = await aguardar(() => q(itemPer).filter(visivel).find(casaPer), 4000);
          }
          if (item) { item.click(); await esperar(400); }
        }
        if (!jaTem()) {
          resultado.aviso = `Não consegui escolher o ${aula.periodo}º Período.`;
          return resultado;
        }
        await esperar(400);
      }
    }

    // ---------- 2) Tempo (p-multiselect ou p-dropdown) ----------
    const blocoTempo = await aguardar(() => campo(/^tempo/), 4000);
    const seletor = blocoTempo && blocoTempo.querySelector(".ui-multiselect, .p-multiselect, .ui-dropdown, .p-dropdown");
    if (seletor) {
      const multi = /multiselect/.test(seletor.className);
      const itemSel = multi ? "li.ui-multiselect-item, li.p-multiselect-item" : "li.ui-dropdown-item, li.p-dropdown-item";
      const abrir = async () => {
        if (!q(itemSel).some(visivel)) { seletor.click(); await aguardar(() => q(itemSel).some(visivel), 3000); }
      };
      resultado.temposFalha = [];
      for (const t of aula.tempos) {
        await abrir();
        const item = await aguardar(() => q(itemSel).filter(visivel).find((li) => casaTempo(li.textContent, t)), 4000);
        if (!item) { resultado.temposFalha.push(t); continue; }
        const marcado = /ui-state-highlight|p-highlight/.test(item.className) || item.getAttribute("aria-selected") === "true" || item.getAttribute("aria-checked") === "true";
        if (!marcado) item.click();
        resultado.temposOk.push(t);
        await esperar(200);
        if (!multi) break;
      }
      // fecha a lista
      if (q(itemSel).some(visivel)) { seletor.click(); await esperar(200); }
      if (q(itemSel).some(visivel)) document.body.click();
    } else {
      resultado.aviso = "Não encontrei o campo Tempo.";
      return resultado;
    }

    // ---------- 2b) Faltas (6.0.0): só os alunos escolhidos; os outros continuam presentes ----------
    if (salvar && !resultado.temposFalha.length && aula.faltas && aula.faltas.length) {
      const problema = await marcarFaltas(aula);
      if (problema) { resultado.aviso = problema; return resultado; }
    }

    // ---------- 3) Salvar ----------
    if (salvar && !resultado.temposFalha.length) {
      const salvar = await aguardar(() => { const b = botaoComTexto(/^salvar/); return b && !b.disabled ? b : null; }, 5000);
      if (salvar) { salvar.click(); resultado.salvou = true; }
      else resultado.aviso = "O botão Salvar está desativado; confira os campos.";
    }
    return resultado;

  }


  async function voltarParaLista() {
    if (naLista()) return true;
    const cancelar = botaoComTexto(/^(cancelar|voltar)/);
    if (cancelar) cancelar.click(); else history.back();
    await esperar(800);
    const confirmar = q(".swal2-confirm, .modal.show .btn-primary, .ui-dialog .ui-button, .p-dialog .p-button").find(visivel);
    if (confirmar && !naLista()) confirmar.click();
    return !!(await aguardar(naLista, 10000));
  }

  // Janelas de aviso do SIAGE (swal/toast). Não inclui textos fixos da página.
  function avisoNaTela() {
    return q(".swal2-popup .swal2-title, .swal2-popup .swal2-html-container, .toast-message, .toast-body, .ui-toast-detail, .ui-toast-summary, .p-toast-detail")
      .filter(visivel).map((e) => e.textContent.trim()).filter(Boolean).join(" ").slice(0, 160);
  }
  function tipoDoAviso(texto) {
    const t = norm(texto);
    if (/ja exist|ja registr|ja possui|ja foi|duplic/.test(t)) return "repetida";
    if ((/senha/.test(t) && /incorret|invalid|errad|nao confere|nao corresponde/.test(t)) || /credenc/.test(t)) return "senha";
    if (/sucesso|salv[oa] com|registrad[oa] com|realizad[oa] com/.test(t)) return "sucesso";
    if (/deseja|tem certeza|confirma/.test(t) && q(".swal2-cancel").some(visivel)) return "pergunta";
    return "falha"; // qualquer outro erro: repetir a aula
  }
  function fecharAviso() {
    const b = q(".swal2-confirm, .swal2-close").find(visivel);
    if (b) b.click();
  }
  // O SIAGE pode passar minutos carregando antes de mostrar "falha na operação".
  const ESPERA_MAXIMA = 180000;

  // Depois de clicar em Salvar: senha, confirmação e resposta do SIAGE
  async function confirmarSalvamento(senha) {
    const primeiro = await aguardar(() => {
      if (naLista()) return "lista";
      return q("input[type=password]").find(visivel) || (avisoNaTela() ? "aviso" : false);
    }, 8000);
    if (primeiro && primeiro.tagName) {
      if (!senha) return { ok: false, msg: "o SIAGE pediu a senha; digite-a na extensão", parar: true };
      const campoSenha = primeiro;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(campoSenha, senha);
      for (const t of ["input", "keyup", "change", "blur"]) campoSenha.dispatchEvent(new Event(t, { bubbles: true }));
      await esperar(300);
      let caixa = campoSenha.closest(".modal-content, .modal, .ui-dialog, .p-dialog, .swal2-popup, [role=dialog], mat-dialog-container");
      if (!caixa) { caixa = campoSenha; for (let k = 0; k < 6 && caixa.parentElement; k++) { caixa = caixa.parentElement; if (q("button", caixa).length) break; } }
      const ok = q("button, input[type=submit], .swal2-confirm", caixa).filter((b) => visivel(b) && !b.disabled)
        .find((b) => /^(confirmar|salvar|ok|enviar|assinar|registrar|continuar|sim)/.test(norm(b.textContent || b.value)));
      if (ok) ok.click();
      else campoSenha.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Enter", keyCode: 13 }));
      await esperar(1000);
    } else if (!primeiro) {
      const confirmar = q(".modal.show .btn-primary, .ui-confirmdialog .ui-button, .p-confirm-dialog-accept").find(visivel);
      if (confirmar && /sim|confirmar|ok|salvar/.test(norm(confirmar.textContent))) confirmar.click();
    }

    // Espera o resultado: volta à lista (salvou) ou uma janela de aviso.
    const fim = Date.now() + ESPERA_MAXIMA;
    while (Date.now() < fim) {
      if (naLista()) return { ok: true };
      const aviso = avisoNaTela();
      if (aviso) {
        const tipo = tipoDoAviso(aviso);
        if (tipo === "senha") return { ok: false, msg: "senha não aceita: " + aviso, parar: true };
        if (tipo === "pergunta") { q(".swal2-confirm").find(visivel).click(); await esperar(1000); continue; }
        fecharAviso();
        await esperar(800);
        if (tipo === "sucesso") { await aguardar(naLista, 10000); return { ok: true }; }
        if (tipo === "repetida") return { ok: false, repetida: true, msg: aviso };
        return { ok: false, travou: true, msg: "o SIAGE respondeu: " + aviso };
      }
      // Senha errada mostrada embaixo do campo, sem janela
      if (q("input[type=password]").some(visivel) && tipoDoAviso(mensagemDoSistema()) === "senha")
        return { ok: false, msg: "senha não aceita: " + mensagemDoSistema(), parar: true };
      await esperar(400);
    }
    return { ok: false, travou: true, msg: "o SIAGE não respondeu" };
  }

  // ---------- Laço principal ----------
  let trabalhando = false;
  let pedido = false; // "iniciar" chegou enquanto outro trabalho terminava
  async function trabalhar() {
    if (trabalhando) { pedido = true; return; }
    trabalhando = true;
    try {
      let job = await lerJob();
      const trabalhou = !!(job && job.status === "rodando");
      // Se o trabalho for descartado e outro começar no meio, este para e o novo segue do zero
      const criado = job && job.criado;
      const mesmo = (j) => !!j && j.criado === criado;
      while (mesmo(job) && job.status === "rodando") {
        const gi = job.leitura ? job.grupos.findIndex((g) => !g.lido) : job.grupos.findIndex((g) => g.aulas.some((a) => a.estado === "pendente"));
        if (gi < 0) { job.status = job.leitura ? "lido" : "concluido"; job.fim = Date.now(); await gravarJob(job); break; }
        const grupo = job.grupos[gi];
        const nome = grupo.turma ? `${grupo.turma}${grupo.componente ? " · " + grupo.componente : ""}` : "turma aberta";

        // 6.0.9: já registrada até a última aula pendente numa vez anterior: não precisa abrir
        if (job.modo === "atualizar" && !job.conferirTudo && grupo.turma && !("ultimo" in grupo)) {
          const lembrada = (await lerMemoria())[chaveMemoria(grupo)];
          // disciplina semestral: aula do outro semestre não conta, a não ser que já tenha aula lá (ano todo)
          const f1 = job.fimSemestre1, sem = grupo.semestre && f1 ? grupo.semestre : 0;
          const anoTodo = sem && lembrada && (sem === 1 ? lembrada > f1 : lembrada <= f1);
          const conta = (a) => !sem || anoTodo || (sem === 1 ? a.data <= f1 : a.data > f1);
          if (lembrada && !grupo.aulas.some((a) => a.estado === "pendente" && a.data > lembrada && conta(a))) {
            grupo.ultimo = lembrada;
            grupo.daMemoria = true;
            grupo.aulas = grupo.aulas.filter((a) => a.estado !== "pendente");
            if (job.leitura) { grupo.lido = true; grupo.alunos = []; }
            await gravarJob(job);
            continue;
          }
        }

        // 2.0.2 (aplicativo): turma·componente achada no JSON do SIAGE = não precisa abrir a página
        let ids = null;
        if (grupo.turma && !grupo.semJson && !job.teste && temJson()) {
          try { ids = await idsDoGrupo(grupo); } catch (e) { ids = null; }
          if (!ids) { grupo.semJson = true; await gravarJob(job); }
        }

        if (grupo.turma && !ids) {
          desenharPainel(job, `Abrindo ${nome}…`);
          const r = await abrirTurma(job, gi);
          if (r === "navegando") return; // a página vai recarregar e o trabalho continua sozinho
          if (r !== "ok") {
            const motivo = { "nao-achou": "turma não encontrada na listagem do SIAGE", "nao-abriu": "não consegui abrir a turma", errada: "a página aberta não é dessa turma/componente" }[r] || r;
            grupo.aulas.forEach((a) => { if (a.estado === "pendente") { a.estado = "erro"; a.msg = motivo; } });
            if (job.leitura) { grupo.lido = true; grupo.alunos = []; }
            await gravarJob(job);
            continue;
          }
        } else if (!grupo.turma && !naLista() && !naTelaDeCadastro()) {
          job.status = "parado"; await gravarJob(job);
          desenharPainel(job, "Abra a aba Frequência da turma e clique em Continuar na extensão.");
          return;
        }

        // Semestral: 1º semestre só 1º e 2º bimestres; 2º semestre só 3º e 4º.
        // Vale o SIAGE (6.0.4): se a turma já tem aula lançada no outro semestre, registra o ano todo.
        if (grupo.semestre && job.fimSemestre1 && !grupo.semestreFiltrado && (job.modo !== "atualizar" || "ultimo" in grupo)) {
          const u = grupo.ultimo;
          if (u && (grupo.semestre === 1 ? u > job.fimSemestre1 : u <= job.fimSemestre1)) {
            grupo.semestreFiltrado = true; grupo.anoTodo = true;
            await gravarJob(job);
            continue;
          }
          const fora = (a) => a.estado === "pendente" && (grupo.semestre === 1 ? a.data > job.fimSemestre1 : a.data <= job.fimSemestre1);
          grupo.foraDoSemestre = grupo.aulas.filter(fora).length;
          grupo.aulas = grupo.aulas.filter((a) => !fora(a));
          grupo.semestreFiltrado = true;
          await gravarJob(job);
          continue;
        }

        // Atualizar registro: só as aulas depois da última já lançada no SIAGE
        if (job.modo === "atualizar" && !("ultimo" in grupo)) {
          if (!grupo.turma && !naLista()) await aguardar(naLista, 8000);
          desenharPainel(job, `${nome}: lendo a última aula lançada…`);
          let u = null;
          if (ids) {
            u = await ultimoPeloJson(ids).catch(() => null);
            if (!u) { job = await lerJob(); if (!mesmo(job)) break; job.grupos[gi].semJson = true; await gravarJob(job); continue; }
          } else u = await lerUltimoRegistro();
          job = await lerJob();
          if (!mesmo(job)) break;
          const g2 = job.grupos[gi];
          if (u.erro) {
            g2.aulas.forEach((a) => { if (a.estado === "pendente") { a.estado = "erro"; a.msg = "não consegui ler as aulas já lançadas"; } });
          } else {
            g2.ultimo = u.data;
            await lembrar(g2, u.data);
            if (u.data) g2.aulas = g2.aulas.filter((a) => a.estado !== "pendente" || a.data > u.data);
          }
          await gravarJob(job);
          continue;
        }

        // Botão lilás: só lê os alunos da turma, sem registrar
        if (job.leitura) {
          const primeira = grupo.aulas.find((a) => a.estado === "pendente");
          if (!primeira) { grupo.lido = true; grupo.alunos = []; await gravarJob(job); continue; }
          desenharPainel(job, `${nome}: lendo os alunos (nada é salvo)…`);
          let alunos = null;
          if (ids) {
            const l = await alunosPeloJson(ids, primeira.data).catch(() => null);
            if (!l) { job = await lerJob(); if (!mesmo(job)) break; job.grupos[gi].semJson = true; if (chavesAlunosJson) job.jsonAlunosChaves = chavesAlunosJson; if (formatoAlunosJson) job.jsonAlunosFormato = formatoAlunosJson; await gravarJob(job); continue; }
            job = await lerJob();
            if (!mesmo(job)) break;
            job.grupos[gi].alunos = l.map((a) => a.nome);
            job.grupos[gi].lido = true;
            await gravarJob(job);
            continue;
          }
          try { alunos = await lerAlunos(primeira); } catch (e) { alunos = null; }
          job = await lerJob();
          if (!mesmo(job)) break;
          const g2 = job.grupos[gi];
          g2.alunos = alunos || [];
          g2.lido = true;
          if (!alunos) g2.aulas.forEach((a) => { if (a.estado === "pendente") { a.estado = "erro"; a.msg = "não consegui ler os alunos"; } });
          await gravarJob(job);
          await voltarParaLista();
          continue;
        }

        const ai = grupo.aulas.findIndex((a) => a.estado === "pendente");
        const aula = grupo.aulas[ai];
        desenharPainel(job, `${nome}: ${dataBR(aula.data)} · ${aula.periodo}º per. · tempo ${aula.tempos.join(", ")}`);
        if (ids) {
          let c = null;
          try { c = await gravarPeloJson(ids, aula); } catch (e) { c = null; }
          job = await lerJob();
          if (!mesmo(job)) break;
          if (chavesAlunosJson && !job.jsonAlunosChaves) job.jsonAlunosChaves = chavesAlunosJson;
          if (formatoAlunosJson && !job.jsonAlunosFormato) job.jsonAlunosFormato = formatoAlunosJson;
          if (!c || c.pagina) {
            // não deu pelo JSON: esta turma segue pela página, como antes
            job.grupos[gi].semJson = true;
            if (c && c.msg) (job.jsonErros = job.jsonErros || []).push(`${nome} ${aula.data}: ${c.msg}`.slice(0, 300));
            await gravarJob(job);
            continue;
          }
          const aj = job.grupos[gi].aulas[ai];
          aj.estado = c.ok ? "ok" : "erro";
          aj.msg = c.msg || "";
          if (c.repetida) { aj.estado = "ok"; aj.msg = "já estava registrada no SIAGE"; }
          if (c.parar) job.status = "parado";
          if (aj.estado === "ok") { aj.json = true; await lembrar(job.grupos[gi], aj.data); }
          await gravarJob(job);
          continue;
        }
        let r;
        try { r = await registrarAula(aula, !job.teste); } catch (e) { r = { aviso: "erro: " + e.message }; }

        job = await lerJob(); // pode ter sido parado pelo botão
        if (!mesmo(job)) break;
        const a2 = job.grupos[gi].aulas[ai];
        if (job.teste) {
          const tudo = r.dataOk && r.temposFalha && !r.temposFalha.length;
          a2.estado = tudo ? "ok" : "erro";
          a2.msg = tudo ? "preenchida (teste)" : r.aviso || "tempo não encontrado";
          job.status = "parado";
          await gravarJob(job);
          desenharPainel(job, tudo ? "Teste: primeira aula preenchida sem salvar. Confira e clique em Cancelar." : "Teste falhou: " + a2.msg);
          return;
        }
        if (!r.salvou) {
          a2.estado = "erro";
          a2.msg = r.aviso || (r.temposFalha && r.temposFalha.length ? `tempo ${r.temposFalha.join(", ")} não existe` : "não salva");
          await gravarJob(job);
          await voltarParaLista();
          continue;
        }
        const c = await confirmarSalvamento(await lerSenha());
        job = await lerJob();
        if (!mesmo(job)) break;
        const a3 = job.grupos[gi].aulas[ai];
        a3.estado = c.ok ? "ok" : "erro";
        a3.msg = c.msg || "";
        if (c.repetida && a3.tentativas) {
          // Já tinha travado antes: o SIAGE gravou numa das tentativas anteriores.
          a3.estado = "ok"; a3.msg = "já estava registrada (gravada numa tentativa anterior)";
        }
        if (c.parar) job.status = "parado";
        if (c.travou) {
          // Faz sozinho o que o professor faria: F5 e continuar, repetindo a aula que travou.
          job.travamentos = (job.travamentos || 0) + 1;
          a3.estado = "pendente"; a3.msg = ""; a3.tentativas = (a3.tentativas || 0) + 1; // tenta de novo, sem limite (o professor pode clicar em Parar)
          await gravarJob(job);
          // Pausa crescente entre as tentativas (5s, 10s, 15s... até 60s) para não sobrecarregar o SIAGE
          const pausa = Math.min(60, 5 * job.travamentos);
          desenharPainel(job, `${c.msg} (tentativa ${job.travamentos}). Recarregando em ${pausa}s para repetir a aula…`);
          await esperar(pausa * 1000);
          const j3 = await lerJob();
          if (!mesmo(j3) || j3.status !== "rodando") return; // clicou em Parar durante a pausa
          // Recarregar a página da turma faz o SIAGE perder o componente (abre o outro da mesma turma):
          // volta para a listagem e abre a turma pelo "Visualizar", como o professor faria
          delete j3.grupos[gi].turmaId;
          j3.grupos[gi].reaberturas = 0;
          await gravarJob(j3);
          location.href = URL_LISTAGEM;
          return;
        }
        if (c.ok) job.travamentos = 0;
        if (a3.estado === "ok") await lembrar(job.grupos[gi], a3.data);
        await gravarJob(job);
        if (!c.ok && !c.parar) await voltarParaLista();
        await esperar(800);
      }
      if (mesmo(job) && trabalhou) {
        desenharPainel(job, job.status === "concluido" ? "Todas as aulas foram processadas. Confira no SIAGE."
          : job.status === "lido" ? "Leitura concluída. Escolha os alunos e a % de frequência na extensão." : "");
        if (job.status !== "rodando") { try { await chrome.storage.session.remove("senha"); } catch (e) {} }
      }
    } finally {
      trabalhando = false;
      if (pedido) { pedido = false; setTimeout(trabalhar, 300); }
    }
  }

  // ---------- 6.3.0: Mudar a frequência de um aluno em aulas já lançadas (só no aplicativo, pelo JSON) ----------
  // Como a página do SIAGE faz ao clicar em "Atualizar": GET DiarioClasseFrequencia/<id> → validar-senha →
  // PUT DiarioClasseFrequencia com a aula inteira (todos os alunos), mudando só o aluno escolhido.
  // 6.3.1: o SIAGE às vezes demora ou a rede cai; tenta de novo até 3 vezes
  async function getInsistente(c) {
    for (let i = 0; i < 3; i++) {
      const r = await pedirApi(c);
      if (r.s === 200) return r.b;
      if (r.s && r.s < 500 && r.s !== 429) return null;
      await esperar(1000 * (i + 1));
    }
    return null;
  }
  const marcarAndamento = (o) => chrome.storage.local.set({ mfAndamento: { ...o, em: Date.now() } }).catch(() => {});
  async function carregarTurmasApi() {
    if (turmasApi) return turmasApi;
    if (!(apiId || (await identificacaoApi()))) return null;
    await idsDoGrupo({ turma: "0ª série z", componente: "" }); // só para carregar a lista
    return turmasApi;
  }
  const dataIso = (v) => {
    const s = String(v || "");
    let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/); return m ? `${m[3]}-${m[2]}-${m[1]}` : "";
  };
  const numTempo = (t) => { const m = String(t == null ? "" : typeof t === "object" ? t.nome || t.descricao || t.tempo || "" : t).match(/(\d+)/); return m ? Number(m[1]) : null; };
  const corpoDe = (b) => (b && b.data && typeof b.data === "object" && !Array.isArray(b.data) ? b.data : b);
  // Lista de presenças de uma aula: [{ aluno, tempo, presenca }] (aceita aluno→frequencias[] ou uma linha por aluno·tempo)
  function presencasDe(d) {
    const fila = [d];
    for (let n = 0; fila.length && n < 300; n++) {
      const o = fila.shift();
      if (Array.isArray(o) && o.length && o[0] && typeof o[0] === "object" && "formacaoTurmaAlunoId" in o[0]) {
        const l = [];
        for (const it of o) {
          const subs = Array.isArray(it.frequencias) && it.frequencias.length ? it.frequencias : Array.isArray(it.tempos) && it.tempos.length && typeof it.tempos[0] === "object" ? it.tempos : [it];
          for (const f of subs) {
            const p = "presenca" in f ? f.presenca : "presente" in f ? f.presente : undefined;
            const t = numTempo(f.tempo);
            if (typeof p !== "boolean" || !t) return null;
            l.push({ aluno: it.formacaoTurmaAlunoId, tempo: t, presenca: p });
          }
        }
        return l.length ? l : null;
      }
      if (Array.isArray(o)) o.forEach((x) => x && typeof x === "object" && fila.push(x));
      else if (o && typeof o === "object") Object.values(o).forEach((v) => v && typeof v === "object" && fila.push(v));
    }
    return null;
  }
  async function mfAulas(ids, de, ate) {
    const q = `DiarioClasseFrequencia/listagem-frequencia?formacaoTurmaId=${ids.tId}&anoLetivoId=${apiId.ano}&componenteCurricularId=${ids.cId}`;
    await marcarAndamento({ fase: "lista", feitas: 0, total: 0 });
    const b = await getInsistente(q);
    if (!b) return { erro: "não consegui ler as aulas lançadas no SIAGE" };
    let itens = listaJson(b);
    const d = corpoDe(b);
    const paginas = Math.min(Number((d && (d.totalPages || d.pageCount)) || 1), 40);
    // 6.3.1: as outras páginas em paralelo (de 5 em 5)
    const resto = Array.from({ length: Math.max(0, paginas - 1) }, (_, i) => i + 2);
    let lidasP = 1;
    for (let i = 0; i < resto.length; i += 5) {
      const ps = await Promise.all(resto.slice(i, i + 5).map(async (p) => { const o = await getInsistente(q + "&page=" + p); lidasP++; await marcarAndamento({ fase: "lista", feitas: lidasP, total: paginas }); return o; }));
      if (ps.some((o) => !o)) return { erro: "não consegui ler todas as páginas de aulas" };
      ps.forEach((o) => { itens = itens.concat(listaJson(o)); });
    }
    const aulas = [], vistos = new Set();
    for (const it of itens) {
      const id = it.id || it.diarioClasseFrequenciaId || it.frequenciaId;
      const data = dataIso(it.data || it.dataAula);
      if (!id || !data || vistos.has(id)) continue;
      vistos.add(id);
      if (data < de || data > ate) continue;
      const tl = Array.isArray(it.tempo) ? it.tempo : Array.isArray(it.tempos) ? it.tempos : it.tempo != null ? [it.tempo] : [];
      aulas.push({ id, data, tempos: tl.map(numTempo).filter(Boolean) });
    }
    if (itens.length && !vistos.size) return { erro: "formato da lista de aulas desconhecido", formato: formato(b).slice(0, 400) };
    return { aulas: aulas.sort((x, y) => (x.data + x.tempos.join()).localeCompare(y.data + y.tempos.join())) };
  }
  async function mfLerAula(aulaId) {
    const b = await getInsistente(`DiarioClasseFrequencia/${aulaId}`);
    if (!b) return { erro: "não consegui abrir a aula no SIAGE" };
    const d = corpoDe(b);
    const pres = presencasDe(d);
    if (!pres) return { erro: "formato da aula desconhecido", formato: formato(b).slice(0, 500) };
    return { d, pres };
  }
  // Situação do aluno em cada aula: [{ id, data, tempos:[{ t, presenca }] }]
  async function mfSituacao(ids, alunoId, de, ate) {
    const r = await mfAulas(ids, de, ate);
    if (r.erro) return r;
    const lista = [];
    let feitas = 0;
    await marcarAndamento({ fase: "aulas", feitas: 0, total: r.aulas.length });
    for (let i = 0; i < r.aulas.length; i += 8) {
      const lidas = await Promise.all(r.aulas.slice(i, i + 8).map(async (a) => { const l = await mfLerAula(a.id); feitas++; await marcarAndamento({ fase: "aulas", feitas, total: r.aulas.length }); return l; }));
      for (let k = 0; k < lidas.length; k++) {
        const a = r.aulas[i + k], l = lidas[k];
        if (l.erro) return { erro: `${dataBR(a.data)}: ${l.erro}`, formato: l.formato };
        const meus = l.pres.filter((p) => p.aluno === alunoId);
        if (!meus.length) continue; // aluno não estava na turma nesse dia
        lista.push({ id: a.id, data: a.data, tempos: meus.map((p) => ({ t: p.tempo, presenca: p.presenca })).sort((x, y) => x.t - y.t) });
      }
    }
    return { aulas: lista };
  }
  // Muda o aluno numa aula: novo = { tempo: true/false }. Confere depois lendo de volta.
  async function mfGravar(ids, aulaId, alunoId, novo) {
    const l = await mfLerAula(aulaId);
    if (l.erro) return { ok: false, msg: l.erro };
    const { d, pres } = l;
    if (!pres.some((p) => p.aluno === alunoId)) return { ok: false, msg: "o aluno não está nessa aula" };
    const tempos = [...new Set(pres.map((p) => p.tempo))].sort((x, y) => x - y);
    let periodo = typeof d.periodo === "string" && /^PERIODO_\d$/.test(d.periodo) ? d.periodo : null;
    const data = dataIso(d.dataAula || d.data);
    if (!data) return { ok: false, msg: "a aula veio sem data" };
    if (!periodo && turmasApi && turmasApi.escolaId) {
      const p = await getApi(`DiarioClasseFrequencia/get-nome-periodo?anoLetivoId=${apiId.ano}&escolaId=${turmasApi.escolaId}&data=${encodeURIComponent(data + "T00:00:00")}`);
      const s = JSON.stringify(p || "").match(/PERIODO_\d/); if (s) periodo = s[0];
    }
    if (!periodo) return { ok: false, msg: "não descobri o período (bimestre) da aula" };
    const senha = await lerSenha();
    if (!senha) return { ok: false, msg: "o SIAGE pediu a senha", parar: true };
    const v = await pedirApi("usuario/validar-senha", "POST", { password: senha });
    if (v.s !== 200) return { ok: false, msg: `senha não confirmada (${v.s}) ${textoDoSiage(v.b)}`, parar: true };
    const alunos = pres.map((p) => ({ formacaoTurmaAlunoId: p.aluno, tempo: `TEMPO_${p.tempo}`,
      presenca: p.aluno === alunoId && typeof novo[p.tempo] === "boolean" ? novo[p.tempo] : p.presenca }));
    const corpo = {
      id: aulaId, formacaoTurmaId: d.formacaoTurmaId || ids.tId, matriculaId: d.matriculaId || apiId.matricula,
      componenteCurricularId: d.componenteCurricularId || ids.cId, anoLetivoId: d.anoLetivoId || apiId.ano,
      matrizCurricularBnccComponenteId: d.matrizCurricularBnccComponenteId !== undefined ? d.matrizCurricularBnccComponenteId : ids.bncc,
      matrizItinerarioComponenteId: d.matrizItinerarioComponenteId !== undefined ? d.matrizItinerarioComponenteId : ids.itin,
      dataAula: `${data}T00:00:00`, periodo, tempo: tempos.map((t) => `TEMPO_${t}`), alunos,
    };
    const r = await pedirApi("DiarioClasseFrequencia", "PUT", corpo);
    if (!(r.s === 200 || r.s === 201 || r.s === 204)) return { ok: false, msg: `o SIAGE recusou (${r.s}) ${textoDoSiage(r.b)}` };
    const c = await mfLerAula(aulaId);
    if (c.erro) return { ok: true, msg: "gravada (não consegui conferir)" };
    const errado = c.pres.filter((p) => {
      const antes = pres.find((x) => x.aluno === p.aluno && x.tempo === p.tempo);
      const esperado = p.aluno === alunoId && typeof novo[p.tempo] === "boolean" ? novo[p.tempo] : antes ? antes.presenca : p.presenca;
      return p.presenca !== esperado;
    });
    return errado.length ? { ok: false, msg: "o SIAGE salvou, mas a conferência não bateu" } : { ok: true, msg: "gravada e conferida" };
  }
  async function mudarFrequencia(msg) {
    if (!temJson()) return { erro: "Esta opção funciona só dentro do aplicativo SIAGE Professor." };
    if (!(apiId || (await identificacaoApi()))) return { erro: "Não consegui falar com o SIAGE. Entre no SIAGE e tente de novo." };
    const job = await lerJob();
    if (job && job.status === "rodando" && msg.tipo === "mf-gravar") return { erro: "Há um registro de frequência em andamento. Espere terminar." };
    if (msg.tipo === "mf-turmas") {
      const t = await carregarTurmasApi();
      if (!t) return { erro: "Não consegui ler suas turmas no SIAGE." };
      const vistos = new Set();
      const lista = t.itens.filter((it) => it.formacaoTurmaId && it.componenteCurricularLocalId).map((it) => ({
        turma: String(it.nomeTurma || it.turma || "").trim(), componente: String(nomeDe(it.componenteCurricular)).trim(),
        ids: { tId: it.formacaoTurmaId, cId: it.componenteCurricularLocalId, bncc: it.curriculoMatrizCurricularBnccComponenteCurricularId || null, itin: it.curriculoMatrizItinerarioComponenteCurricularId || null },
      })).filter((x) => { const k = x.ids.tId + "|" + x.ids.cId; if (vistos.has(k)) return false; vistos.add(k); return true; });
      return { turmas: lista.sort((a, b) => (a.turma + a.componente).localeCompare(b.turma + b.componente, "pt")) };
    }
    if (msg.tipo === "mf-alunos") {
      const l = await alunosPeloJson(msg.ids, msg.data);
      return l ? { alunos: l.sort((a, b) => a.nome.localeCompare(b.nome, "pt")) } : { erro: "Não consegui ler os alunos dessa turma." };
    }
    if (msg.tipo === "mf-situacao") return mfSituacao(msg.ids, msg.aluno, msg.de, msg.ate);
    if (msg.tipo === "mf-gravar") return mfGravar(msg.ids, msg.aula, msg.aluno, msg.novo);
    return { erro: "pedido desconhecido" };
  }

  chrome.runtime.onMessage.addListener((msg, _s, responder) => {
    if (msg && msg.tipo === "ping") responder({ ok: true });
    if (msg && msg.tipo === "iniciar") { trabalhar(); responder({ ok: true }); }
    if (msg && /^mf-/.test(msg.tipo || "")) {
      mudarFrequencia(msg).catch((e) => ({ erro: "Erro: " + (e && e.message) })).then(responder);
      return true;
    }
  });
  // Retoma sozinho depois de uma navegação/recarga
  setTimeout(trabalhar, 1500);
})();
