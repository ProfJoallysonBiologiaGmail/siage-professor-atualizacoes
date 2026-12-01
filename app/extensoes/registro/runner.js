// Motor da extensão de registro de aula: roda dentro do SIAGE (professor.see.pb.gov.br).
// O trabalho fica salvo em chrome.storage, então continua mesmo se a página recarregar.
(() => {
  if (window.__siageRegistro) return;
  window.__siageRegistro = true;

  const norm = (s) => (s || "").toString().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
  const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
  const visivel = (el) => !!el && !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
  const q = (sel, raiz = document) => [...raiz.querySelectorAll(sel)];
  async function aguardar(fn, ms = 8000) {
    const fim = Date.now() + ms;
    while (Date.now() < fim) { const r = fn(); if (r) return r; await esperar(150); }
    return null;
  }
  const ID_PAINEL = "siage-registro-painel";
  const botoes = () => q("button, a.btn, [role=button]").filter((b) => visivel(b) && !b.closest("#" + ID_PAINEL));
  const botaoComTexto = (re) => botoes().find((b) => re.test(norm(b.textContent || b.value)));
  function campo(re) {
    const lab = q("label").filter(visivel).find((l) => re.test(norm(l.textContent)));
    if (!lab) return null;
    return lab.closest(".form-group, app-field") || lab.parentElement;
  }
  // Angular só percebe o texto digitado com os eventos de teclado/entrada
  function digitar(el, valor) {
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    el.focus();
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, valor);
    for (const t of ["input", "keyup", "change"]) el.dispatchEvent(new Event(t, { bubbles: true }));
    el.dispatchEvent(new Event("blur", { bubbles: true }));
  }

  const URL_LISTAGEM = location.origin + "/diario/minhas-turmas/listagem-turmas";
  const dataBR = (iso) => iso.split("-").reverse().join("/");
  const lerJob = async () => (await chrome.storage.local.get("job")).job;
  const gravarJob = (job) => chrome.storage.local.set({ job });
  async function lerSenha() {
    try { return (await chrome.storage.session.get("senha")).senha || ""; } catch (e) { return ""; }
  }
  // 1.5.5 (como a presença 6.0.9): guarda o último registro de cada turma·componente para pular as que já estão em dia
  const chaveMemoria = (g) => `${norm(g.turma)}|${norm(g.componente)}`;
  const lerMemoria = async () => (await chrome.storage.local.get("registrosDeAula")).registrosDeAula || {};
  async function lembrar(g, data) {
    if (!g.turma || !data) return;
    const mem = await lerMemoria();
    const k = chaveMemoria(g);
    if (!mem[k] || data > mem[k]) { mem[k] = data; await chrome.storage.local.set({ registrosDeAula: mem }); }
  }

  // Telas: lista de registros da turma (.../turma/<id>/registro-aula) e formulário (.../registro-aula/registrar)
  const naListaDeRegistros = () => /\/turma\/[^/]+\/registro-aula\/?$/.test(location.pathname);
  const noFormulario = () => /\/registro-aula\/(registrar|cadastrar|novo)/.test(location.pathname) || (!!campo(/^modo de aula/) && !!botaoComTexto(/^salvar/));

  function reTurma(turma) {
    const m = norm(turma).match(/(\d+)\s*[ªaº°o]?\s*serie\s*-?\s*([a-z])\b/);
    if (!m) return new RegExp(norm(turma).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    return new RegExp(`(^|[^0-9])${m[1]}\\s*[ªaº°o]?\\s*serie\\s*-?\\s*${m[2]}([^a-z]|$)`);
  }
  const APELIDOS = { isc: "Inovação Social e Científica" };
  const nomeComponente = (c) => APELIDOS[norm(c)] || c;
  const reComp = (comp) => new RegExp(`(^|[^a-z])${norm(comp).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z]|$)`);
  // Cabeçalho da lista de registros: h4 "… - 3ª SÉRIE P - …" e "Componente Curricular: Biologia"
  function paginaDaTurma(grupo) {
    const h4 = q("h4").map((e) => norm(e.innerText || e.textContent)).join(" | ");
    const comp = q("strong").filter((s) => /componente curricular/.test(norm(s.textContent)))
      .map((s) => norm(s.parentElement.innerText || s.parentElement.textContent)).join(" | ");
    return reTurma(grupo.turma).test(h4) && reComp(nomeComponente(grupo.componente)).test(comp);
  }

  // ---------- Registro de aula pelo JSON do SIAGE (só dentro do aplicativo SIAGE Professor) ----------
  // O aplicativo entrega a identificação que a própria página do SIAGE usa (window.__ponte.api). Com ela a extensão
  // lê os registros que já existem e grava a aula direto no SIAGE, sem abrir a turma nem preencher o formulário.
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
      turmasApi = { itens, escolaId: b1.data.escolaId || "", professor: b1.data.professor };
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
  const ZERO = "00000000-0000-0000-0000-000000000000";
  // Datas que já têm registro de aula (null = não deu para ler)
  const datasDe = (o, nivel = 0, acc = []) => {
    if (!o || typeof o !== "object" || nivel > 4) return acc;
    for (const [k, v] of Object.entries(o)) {
      if (typeof v === "string" && /^data/i.test(k) && !/cadastr|cria|alter|atualiz|inclus|exclus|modific/i.test(k)) {
        const m = v.match(/^(\d{4})-(\d{2})-(\d{2})/) || v.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
        if (m) acc.push(m[1].length === 4 ? `${m[1]}-${m[2]}-${m[3]}` : `${m[3]}-${m[2]}-${m[1]}`);
      } else if (v && typeof v === "object") datasDe(v, nivel + 1, acc);
    }
    return acc;
  };
  function listaFunda(b) {
    const fila = [b];
    for (let n = 0; fila.length && n < 200; n++) {
      const o = fila.shift();
      if (Array.isArray(o)) { if (o.length && o[0] && typeof o[0] === "object" && !Array.isArray(o[0])) return o; o.forEach((x) => x && typeof x === "object" && fila.push(x)); }
      else if (o && typeof o === "object") Object.values(o).forEach((v) => v && typeof v === "object" && fila.push(v));
    }
    return [];
  }
  async function jaRegistradasPeloJson(ids) {
    // 27/10: o mesmo pedido que a página do SIAGE faz (só com componenteCurricularId a lista vinha vazia e o
    // aplicativo achava que nada estava registrado, abrindo aula por aula)
    const q = `diarioCurriculoRegistroDeAula?formacaoTurmaId=${ids.tId}&anoLetivoId=${apiId.ano}&componenteCurricularId=${ids.cId}`
      + `&curriculoComponenteCurricularId=${ids.cId}&matriculaId=${apiId.matricula}&profissionalMatriculaId=${apiId.matricula}`;
    const b = await getApi(q);
    if (!b) return null;
    const l1 = listaFunda(b); // 21/10: a lista não vinha em data/items (leu 0 aulas registradas)
    let todas = l1.flatMap((x) => datasDe(x).slice(0, 1));
    if (l1.length && !todas.length) return null; // formato desconhecido
    // lista vazia não prova que não há registro: a página confere (lê a tabela de registros)
    if (!l1.length) return null;
    const d = b.data && !Array.isArray(b.data) ? b.data : b;
    const paginas = Math.min(Number(d.totalPages || d.pageCount || 1), 40);
    const outras = await Promise.all(Array.from({ length: Math.max(0, paginas - 1) }, (_, i) => getApi(q + "&page=" + (i + 2))));
    for (const o of outras) { if (!o) return null; todas = todas.concat(listaFunda(o).flatMap((x) => datasDe(x).slice(0, 1))); }
    const ano = new Date().getFullYear() + "-";
    return [...new Set(todas.filter((x) => x.startsWith(ano)))];
  }
  // Código do profissional: no token, na página ou na lista de turmas (null = não achou)
  let profissionalId = null;
  function acharChave(o, re, nivel = 0) {
    if (!o || typeof o !== "object" || nivel > 5) return "";
    for (const [k, v] of Object.entries(o)) if (re.test(k) && typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v)) return v;
    for (const v of Object.values(o)) { const r = v && typeof v === "object" ? acharChave(v, re, nivel + 1) : ""; if (r) return r; }
    return "";
  }
  async function achaProfissional() {
    if (profissionalId) return profissionalId;
    const RE = /^(profissionalId|idProfissional)$/i;
    const fontes = [];
    try { fontes.push(JSON.parse(decodeURIComponent(escape(atob(apiId.autorizacao.split(" ").pop().split(".")[1].replace(/-/g, "+").replace(/_/g, "/")))))); } catch (e) {}
    try { for (let i = 0; i < localStorage.length; i++) { try { fontes.push(JSON.parse(localStorage.getItem(localStorage.key(i)))); } catch (e) {} } } catch (e) {}
    for (const f of fontes) { const v = acharChave(f, RE); if (v) return (profissionalId = v); }
    const prof = turmasApi && turmasApi.professor;
    if (prof && typeof prof === "object") { const v = acharChave(prof, RE) || (typeof prof.id === "string" && prof.id); if (v) return (profissionalId = v); }
    for (const c of ["profissional/minhas-matriculas", `profissional/matricula/${apiId.matricula}`]) {
      const b = await getApi(c);
      const v = b && acharChave(b, RE);
      if (v) return (profissionalId = v);
    }
    return null;
  }
  let metodologiasApi = null, metodologiasChaves = null;
  // Grava uma aula pelo JSON. Devolve { ok, msg, parar, repetida }, ou null / { pagina } quando não deu (faz pela página).
  async function gravarPeloJson(ids, aula) {
    if (!aula.periodo || !aula.objetos) return null;
    const prof = await achaProfissional();
    if (!prof) return { pagina: true, msg: "código do profissional não encontrado" };
    if (!metodologiasApi) {
      // 21/10: a tela usa diario-curriculo-registro-aula-metodologia (autocomplete/metodologia veio vazio)
      for (const c of [`DiarioCurriculoRegistroDeAula/diario-curriculo-registro-aula-metodologia?anoLetivoId=${apiId.ano}`, `autocomplete/metodologia?anoLetivoId=${apiId.ano}`]) {
        const b = await getApi(c);
        const l = listaJson(b);
        if (l[0] && !metodologiasChaves) metodologiasChaves = Object.keys(l[0]).slice(0, 20);
        metodologiasApi = l.filter((m) => m && m.id && (m.nome || m.descricao));
        if (metodologiasApi.length) break;
      }
    }
    const escolhidas = aula.metodologias.map((n) => metodologiasApi.find((m) => norm(m.nome || m.descricao) === norm(n))).filter(Boolean);
    if (!escolhidas.length) return { pagina: true, msg: `metodologia não encontrada (${metodologiasApi.length} na lista; chaves ${(metodologiasChaves || []).join(",")})` };
    const senha = await lerSenha();
    if (!senha) return { ok: false, msg: "o SIAGE pediu a senha; digite-a na extensão", parar: true };
    const v = await pedirApi("usuario/validar-senha", "POST", { password: senha });
    if (v.s !== 200) return { pagina: true, msg: `validar senha (${v.s}) ${textoDoSiage(v.b)}` };
    const avaliacao = aula.metodologias.some((m) => norm(m) === "avaliacao");
    const corpo = {
      anoLetivoId: apiId.ano, matriculaId: apiId.matricula, dataAula: `${aula.data} 00:00:00`, periodo: `PERIODO_${aula.periodo}`, tempo: [],
      modoAula: avaliacao ? "AVALIACAO" : "AULA", tipoAula: "AVULSO", profissionalId: prof, componenteCurricularTabComponenteCurricularLocalId: "",
      formacaoTurmaId: ids.tId, observacoes: aula.observacoes || "", objetosConhecimento: aula.objetos, metodologia: null,
      metodologiaData: escolhidas.map((m) => ({ id: m.id, unidadeTematicaId: m.unidadeTematicaId || ZERO, nome: m.nome || m.descricao, descricao: m.descricao && m.nome ? m.descricao : "" })),
      metodologias: escolhidas.map((m) => ({ metodologiaId: m.id, unidadeTematicaId: m.unidadeTematicaId || ZERO })),
      observacao: aula.observacoes || "", profissionalMatriculaId: apiId.matricula, curriculoComponenteCurricularId: ids.cId, objetoDoConhecimento: aula.objetos,
    };
    const r = await pedirApi("diarioCurriculoRegistroDeAula", "POST", corpo);
    if (r.s === 200 || r.s === 201 || r.s === 204) return { ok: true, msg: "gravada pelo JSON" };
    const t = textoDoSiage(r.b);
    if (/ja (existe|possui|foi|cadastrad|registrad|lancad)|duplic/.test(norm(t))) return { ok: false, repetida: true, msg: t };
    // a resposta pode não dizer o motivo: se a data já aparece nos registros, é aula repetida
    const ja = await jaRegistradasPeloJson(ids).catch(() => null);
    if (ja && ja.includes(aula.data)) return { ok: false, repetida: true, msg: t };
    return { pagina: true, msg: `registro (${r.s}) ${t}` };
  }

  // 28/10 (professor): na 1ª vez de cada turma·componente confere TODAS as páginas da tela "Registro de Aula" e preenche
  // o que faltou; depois disso começa do último registro. "Conferir todas as turmas no SIAGE" força a conferência completa.
  const lerConferidos = async () => (await chrome.storage.local.get("registrosConferidos")).registrosConferidos || {};
  async function marcarConferido(g) {
    const c = await lerConferidos();
    c[chaveMemoria(g)] = new Date().toISOString().slice(0, 10);
    await chrome.storage.local.set({ registrosConferidos: c });
  }

  // ---------- Painel ----------
  const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;");
  let painel;
  function desenharPainel(job, atual) {
    if (!painel || !document.body.contains(painel)) {
      painel = document.createElement("div");
      painel.id = ID_PAINEL;
      painel.style.cssText = "position:fixed;left:16px;bottom:16px;z-index:2147483647;width:340px;max-height:60vh;overflow:auto;background:#fff;color:#1f2937;border:1px solid #d1d5db;border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,.2);font:13px system-ui,sans-serif;padding:12px";
      document.body.appendChild(painel);
    }
    const rodando = job.status === "rodando";
    const atualGi = rodando ? job.grupos.findIndex((g) => g.aulas.some((a) => a.estado === "pendente")) : -1;
    const situacao = (g, i) => g.aulas.some((a) => a.estado === "pendente") ? (i === atualGi ? "agora" : "fila")
      : g.aulas.some((a) => a.estado === "erro") ? "erro" : "fim";
    const ESTILO = {
      fim: { fundo: "#f0fdf4", borda: "#16a34a", cor: "#15803d", selo: "✔ Finalizada" },
      agora: { fundo: "#eff6ff", borda: "#2563eb", cor: "#1d4ed8", selo: "● Registrando" },
      erro: { fundo: "#fef2f2", borda: "#dc2626", cor: "#b91c1c", selo: "✖ Com erro" },
      fila: { fundo: "#fff", borda: "#d1d5db", cor: "#374151", selo: "Na fila" },
    };
    const sits = job.grupos.map(situacao);
    const linhas = job.grupos.map((g, i) => {
      const ok = g.aulas.filter((a) => a.estado === "ok").length;
      const erro = g.aulas.filter((a) => a.estado === "erro").length;
      const e = ESTILO[sits[i]];
      const extra = g.daMemoria ? `<br><small style="color:#6b7280">em dia: último registro ${dataBR(g.ultimoNoSiage)} (guardado da última vez; não precisei abrir)</small>`
        : (g.jaNoSiage || g.ultimoNoSiage) ? `<br><small style="color:#6b7280">${g.ultimoNoSiage ? `último registro no SIAGE: ${dataBR(g.ultimoNoSiage)} · começa depois dele` : ""}${g.jaNoSiage ? ` · ${g.jaNoSiage} já estava(m) no SIAGE` : ""}${g.antesDoUltimo ? ` · ${g.antesDoUltimo} antes do último registro (puladas)` : ""}${g.foraDoSemestre ? ` · ${g.foraDoSemestre} fora do semestre` : ""}</small>`
        : g.foraDoSemestre ? `<br><small style="color:#6b7280">${g.foraDoSemestre} fora do semestre</small>` : "";
      const selo = `<span style="float:right;font-size:11px;font-weight:600;color:${e.cor};${sits[i] === "fila" ? "font-weight:400;color:#9ca3af;" : ""}">${e.selo}</span>`;
      return `<div style="margin-top:4px;padding:5px 7px;border-radius:6px;background:${e.fundo};border-left:3px solid ${e.borda}">${selo}<b style="color:${e.cor}">${esc(g.turma)} · ${esc(g.componente)}</b>: <b style="color:#15803d">${ok}✔</b>${erro ? ` <b style="color:#b91c1c">${erro}✖</b>` : ""} de ${g.aulas.length}${extra}</div>`;
    }).join("");
    const nFim = sits.filter((s) => s === "fim").length;
    const erros = job.grupos.flatMap((g) => {
      const porMsg = new Map();
      g.aulas.filter((a) => a.estado === "erro").forEach((a) => { if (!porMsg.has(a.msg)) porMsg.set(a.msg, []); porMsg.get(a.msg).push(a.data); });
      return [...porMsg].map(([msg, ds]) => ds.length > 1 ? `${g.turma}: ${msg} (${ds.length} aulas, ${dataBR(ds[0])} a ${dataBR(ds.at(-1))})` : `${g.turma} ${dataBR(ds[0])}: ${msg}`);
    }).slice(-8);
    painel.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
      <b>${rodando ? "Registrando aulas" : job.status === "concluido" ? "Concluído" : "Parado"}</b> <small style="color:#9ca3af">v${(() => { try { return chrome.runtime.getManifest().version; } catch (e) { return "?"; } })()}</small>
      <button type="button" id="siage-registro-botao" style="border:1px solid ${rodando ? "#b91c1c" : "#6b7280"};color:${rodando ? "#b91c1c" : "#374151"};background:#fff;border-radius:6px;padding:2px 8px;cursor:pointer">${rodando ? "Parar" : "Fechar"}</button></div>
      <div style="color:#1d4ed8;margin-bottom:6px">${esc(atual || "")}</div>
      ${(job.resumo || []).map((r) => `<div style="color:#15803d;font-size:12px">✓ ${esc(r)}</div>`).join("")}
      <div style="font-size:12px;color:#15803d;font-weight:600;margin:6px 0 2px">Turmas finalizadas: ${nFim} de ${job.grupos.length}</div>${linhas}
      ${erros.length ? `<div style="margin-top:6px;color:#b91c1c;font-size:12px">${erros.map((e) => "✖ " + esc(e)).join("<br>")}</div>` : ""}`;
    painel.querySelector("#siage-registro-botao").onclick = async () => {
      if (rodando) { const j = await lerJob(); j.status = "parado"; await gravarJob(j); desenharPainel(j, "Parando depois da aula atual…"); }
      else painel.remove();
    };
  }

  // ---------- Abrir a turma (listagem → Visualizar → aba Registro de Aula) ----------
  async function acharNaListagem(grupo) {
    const rt = reTurma(grupo.turma);
    const linhas = () => q("tbody tr").filter((tr) => visivel(tr) && !tr.closest("#" + ID_PAINEL) && q("td", tr).length >= 4);
    const assinatura = () => linhas().map((tr) => tr.textContent.replace(/\s+/g, " ").trim()).join("¦");
    const acharLinha = () => linhas().find((tr) => {
      const celulas = q("td", tr).map((td) => norm(td.innerText || td.textContent));
      return celulas.some((c) => rt.test(c)) && celulas.some((c) => c === norm(nomeComponente(grupo.componente)));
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
        const prox = linkPagina(paginaAtual() + 1) || q("li.pagination-next:not(.disabled) a, .pagination-next:not(.disabled) a").find(visivel);
        if (!prox) break;
        if (!(await irPara(() => prox.click()))) break;
      }
      await esperar(2000);
    }
    return null;
  }

  async function abrirTurma(job, gi) {
    const grupo = job.grupos[gi];
    const idNaUrl = (location.pathname.match(/\/turma\/([0-9a-f-]{8,})/i) || [])[1];
    const chaveAbrindo = "siageRegistroAbrindo:" + norm(grupo.turma) + "|" + norm(grupo.componente);
    if (idNaUrl && !grupo.turmaId && sessionStorage.getItem(chaveAbrindo)) {
      // Voltou de um clique em "Visualizar" que recarregou a página
      grupo.turmaId = idNaUrl;
      sessionStorage.removeItem(chaveAbrindo);
      await gravarJob(job);
    }
    if (grupo.turmaId) {
      const lista = `${URL_LISTAGEM}/turma/${grupo.turmaId}/registro-aula`;
      if (idNaUrl === grupo.turmaId && noFormulario()) return "ok";
      // o endereço já é o desta turma: confere o cabeçalho (o SIAGE pode ter aberto o outro componente da turma)
      if (idNaUrl === grupo.turmaId && naListaDeRegistros()) {
        if (await aguardar(() => paginaDaTurma(grupo), 20000)) { grupo.reaberturas = 0; return "ok"; }
        return await reabrirPelaListagem(job, grupo);
      }
      location.href = lista;
      return "navegando";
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
    const link = linha.querySelector("#btn-visualizar, button[title=Visualizar]") || q("a[href*='/turma/']", linha)[0] || q("button, a", linha)[0];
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
    const aba = await aguardar(() => q("a#registro-aula-2025, a[id^='registro-aula'], ul.nav-tabs a.nav-link").find((a) => visivel(a) && /^registro de aula$/.test(norm(a.textContent))), 8000);
    if (aba) aba.click(); else { location.href = `${URL_LISTAGEM}/turma/${id}/registro-aula`; return "navegando"; }
    if (!(await aguardar(naListaDeRegistros, 10000))) return "nao-abriu";
    if (await aguardar(() => paginaDaTurma(grupo), 20000)) { grupo.reaberturas = 0; return "ok"; }
    return await reabrirPelaListagem(job, grupo);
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

  // ---------- Aulas já registradas (lista da aba Registro de Aula) ----------
  // Lê as datas da primeira coluna "Data" de todas as páginas da tabela. Sem tabela: nenhuma.
  async function lerJaRegistradas(soPrimeiraPagina) {
    const tabela = () => q("table").filter((t) => visivel(t) && !t.closest("#" + ID_PAINEL)).find((t) => q("thead th", t).some((th) => /^data/.test(norm(th.textContent))));
    const t0 = await aguardar(tabela, 8000);
    if (!t0) return [];
    await aguardar(() => q("tbody tr td", tabela() || t0).length, 5000);
    const datas = new Set();
    const ler = () => {
      const t = tabela();
      if (!t) return "";
      const iData = q("thead th", t).findIndex((th) => /^data/.test(norm(th.textContent)));
      q("tbody tr", t).forEach((tr) => {
        const td = q("td", tr)[iData];
        const m = td && norm(td.textContent).match(/(\d{2})\/(\d{2})\/(\d{4})/);
        if (m) datas.add(`${m[3]}-${m[2]}-${m[1]}`);
      });
      return q("tbody tr", t).map((tr) => tr.textContent.trim()).join("¦");
    };
    let antes = ler();
    for (let p = 0; p < (soPrimeiraPagina ? 0 : 60); p++) {
      const prox = q("li.pagination-next:not(.disabled) a, .pagination-next:not(.disabled) a, .ui-paginator-next:not(.ui-state-disabled), .p-paginator-next:not(.p-disabled)")
        .find((a) => visivel(a) && !a.closest("#" + ID_PAINEL));
      if (!prox) break;
      prox.click();
      const mudou = await aguardar(() => { const s = ler(); return s && s !== antes ? s : null; }, 8000);
      if (!mudou) break;
      antes = mudou;
    }
    return [...datas];
  }

  // ---------- Formulário ----------
  const MESES = ["janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  const MESES_EN = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
  const confereData = (input, iso) => {
    const [a, m, d] = iso.split("-");
    return [`${d}/${m}/${a}`, `${d}/${m}/${a.slice(2)}`, iso].some((f) => (input.value || "").replace(/\s/g, "").includes(f));
  };

  // Escolhe o dia num calendário PrimeNG (p-calendar). cal = painel já aberto (popup ou embutido).
  async function clicarDia(cal, iso) {
    const [ano, mes, dia] = iso.split("-").map(Number);
    const lerMesAno = () => {
      const eMes = cal.querySelector(".ui-datepicker-month, .p-datepicker-month");
      const eAno = cal.querySelector(".ui-datepicker-year, .p-datepicker-year");
      if (!eMes || !eAno) return null;
      let m;
      if (eMes.tagName === "SELECT") m = eMes.selectedIndex + 1;
      else { const t = norm(eMes.textContent); m = Math.max(MESES.indexOf(t), MESES_EN.indexOf(t), t ? MESES.findIndex((x) => x.startsWith(t.slice(0, 3))) : -1) + 1; }
      const a = eAno.tagName === "SELECT" ? parseInt(eAno.value, 10) : parseInt(eAno.textContent, 10);
      return m && a > 1900 && a < 2100 ? { m, a, eMes, eAno } : null;
    };
    const naLista = (sel, valor) => {
      const op = [...sel.options].find((o) => o.value === String(valor) || norm(o.textContent) === String(valor));
      if (!op) return false;
      sel.value = op.value; sel.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    };
    let anterior = "", repetidas = 0;
    for (let i = 0; i < 40; i++) {
      const atual = lerMesAno();
      if (!atual) break;
      if (atual.a !== ano && atual.eAno.tagName === "SELECT" && naLista(atual.eAno, ano)) { await esperar(200); continue; }
      if (atual.m !== mes && atual.eMes.tagName === "SELECT" && naLista(atual.eMes, mes - 1)) { await esperar(200); continue; }
      const diff = (ano - atual.a) * 12 + (mes - atual.m);
      if (diff === 0) break;
      const chave = atual.m + "/" + atual.a;
      repetidas = chave === anterior ? repetidas + 1 : 0;
      anterior = chave;
      if (repetidas >= 3) break;
      const nav = cal.querySelector(diff > 0 ? ".ui-datepicker-next, .p-datepicker-next" : ".ui-datepicker-prev, .p-datepicker-prev");
      if (!nav) break;
      nav.click();
      await esperar(250);
    }
    const conferido = lerMesAno();
    if (!conferido || conferido.m !== mes || conferido.a !== ano) return "Não consegui chegar ao mês certo no calendário.";
    const celula = q("td", cal).find((td) => !/other-month|ui-datepicker-other|p-datepicker-other/.test(td.className) && norm(td.textContent) === String(dia));
    const alvo = celula && celula.querySelector("a, span");
    if (!alvo || /ui-state-disabled|p-disabled/.test(alvo.className + " " + celula.className)) return "O dia está bloqueado no calendário do SIAGE.";
    alvo.click();
    await esperar(400);
    return "";
  }

  // Abre o calendário de um campo de data e escolhe o dia; confere o que ficou no campo
  async function escolherDataNoCampo(bloco, iso) {
    const input = bloco.querySelector("p-calendar input, input");
    if (!input) return "Não encontrei o campo Data.";
    if (confereData(input, iso)) return "";
    if (input.disabled) return "O campo Data está bloqueado.";
    const painelAberto = () => q(".ui-datepicker, .p-datepicker").find((c) => visivel(c) && !c.classList.contains("ui-datepicker-inline"));
    input.focus(); input.click();
    let cal = await aguardar(painelAberto, 2000);
    if (!cal) {
      const gatilho = bloco.querySelector(".ui-datepicker-trigger, .p-datepicker-trigger, button");
      if (gatilho && !gatilho.disabled) gatilho.click();
      cal = await aguardar(painelAberto, 3000);
    }
    if (!cal) {
      const [a, m, d] = iso.split("-");
      digitar(input, `${d}/${m}/${a}`);
      await esperar(400);
      return confereData(input, iso) ? "" : "Não consegui abrir o calendário da Data.";
    }
    let erro = await clicarDia(cal, iso);
    if (visivel(cal)) document.body.click();
    // 1.5.5: não chegou ao mês certo: fecha e abre o calendário de novo, algumas vezes
    for (let t = 0; erro && /mes certo/.test(norm(erro)) && t < 3; t++) {
      await esperar(800);
      input.focus(); input.click();
      const cal2 = await aguardar(painelAberto, 3000);
      if (!cal2) break;
      erro = await clicarDia(cal2, iso);
      if (visivel(cal2)) document.body.click();
    }
    if (erro) return erro;
    return confereData(input, iso) ? "" : `O campo Data ficou com "${input.value}".`;
  }

  // Telas de "carregando" do SIAGE (aparecem antes da janela de data e antes do calendário do mês): não contam como janela nem aviso
  const CARREGANDO = /carregando|aguarde|processando|loading/;
  const ehCarregando = (j) => j.matches(".swal2-popup.swal2-loading, .swal2-loading") || !!j.querySelector(".swal2-loading, .swal2-loader:not([style*='none'])")
    || (CARREGANDO.test(norm(j.textContent)) && norm(j.textContent).length < 60) || (!j.querySelector("label, button, input, select, .calendario-dia") && j.matches(".swal2-popup"));
  // Janela aberta pelo botão "Registrar Aula" (escolha da data antes do formulário)
  const janelaAberta = () => q(".modal.show .modal-content, .ui-dialog, .p-dialog, .swal2-popup, [role=dialog], mat-dialog-container")
    .filter((j) => visivel(j) && !j.closest("#" + ID_PAINEL) && !ehCarregando(j)).at(-1)
    || (() => { // sem classe conhecida: sobe a partir do título da janela
      const t = q("h1, h2, h3, h4, h5, h6, .modal-title, strong, span").find((e) => visivel(e) && /selecione um mes e uma data/.test(norm(e.textContent)) && e.textContent.length < 80);
      let c = t;
      while (c && c.parentElement && !(q("select, p-dropdown, .ui-dropdown", c).length && c.textContent.match(/\b\d{2}\b/))) c = c.parentElement;
      return c && c !== document.body ? c : null;
    })();

  // Janela "Selecione um mês e uma data para o registro de aula": lista Mês + grade de dias (01, 02…).
  // Escolhe o mês na lista e clica no dia; o SIAGE então abre o formulário com a data travada.
  async function escolherMes(janela, mes) {
    const nome = MESES[mes - 1];
    const NOMES_PT = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
    const bate = (t) => { t = norm(t); return !!t && (t === nome || t.startsWith(nome) || new RegExp("\\b" + nome + "\\b").test(t)); };
    const acharBloco = (j) => j && (q("app-field, .form-group, app-autocomplete, app-dropdown", j).find((b) => /^mes\b/.test(norm((b.querySelector("label") || {}).textContent)))
      || q("label", j).filter((l) => /^mes\b/.test(norm(l.textContent))).map((l) => l.parentElement).find((b) => b && b.querySelector("select, input, .ui-dropdown, .p-dropdown"))
      || q("select, p-dropdown, .ui-dropdown, .p-dropdown, p-autocomplete, .ui-autocomplete", j)[0]?.closest("app-field, .form-group, div"));
    // a janela abre com animação e o SIAGE só monta o campo Mês depois de carregar os dados: espera aparecer
    const bloco = await aguardar(() => { const j = janelaAberta() || janela; const b = acharBloco(j); if (b) janela = j; return b && visivel(b) ? b : null; }, 20000);
    if (!bloco) return "a janela abriu, mas o campo Mês não apareceu";
    await esperar(500);
    // valor mostrado: lista nativa, rótulo do p-dropdown ou texto do campo (ignora os inputs escondidos do PrimeNG)
    const atual = () => {
      const sel = bloco.querySelector("select");
      if (sel) return sel.options[sel.selectedIndex]?.textContent || "";
      const rot = bloco.querySelector(".ui-dropdown-label, .p-dropdown-label");
      if (rot) return rot.value || rot.textContent;
      const inp = q("input", bloco).find((i) => visivel(i) && !i.closest(".ui-helper-hidden-accessible, .p-hidden-accessible"));
      return inp ? inp.value : "";
    };
    if (bate(atual())) return "";
    const sel = bloco.querySelector("select");
    if (sel) {
      const op = [...sel.options].find((o) => bate(o.textContent));
      if (!op) return `a lista de meses não tem ${nome}`;
      sel.value = op.value;
      sel.dispatchEvent(new Event("input", { bubbles: true }));
      sel.dispatchEvent(new Event("change", { bubbles: true }));
      await esperar(800);
      return bate(atual()) ? "" : "a lista de meses não aceitou a escolha";
    }
    const itens = () => q("li, .ui-autocomplete-list-item, .p-autocomplete-item, .ui-dropdown-item, .p-dropdown-item")
      .filter((e) => visivel(e) && !e.closest("#" + ID_PAINEL) && !e.closest(".pagination, ngx-pagination, nav"));
    const itemDoMes = () => itens().find((e) => bate(e.textContent));
    const seta = [".ui-autocomplete-dropdown", ".p-autocomplete-dropdown", ".ui-dropdown-trigger", ".p-dropdown-trigger", ".ui-dropdown", ".p-dropdown", "button"]
      .map((s) => bloco.querySelector(s)).find((e) => e && visivel(e));
    const inp = q("input", bloco).find((i) => visivel(i) && !i.disabled && !i.readOnly && !i.closest(".ui-helper-hidden-accessible, .p-hidden-accessible"));
    const clicar = (el) => {
      for (const t of ["pointerdown", "mousedown", "pointerup", "mouseup"]) el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window }));
      el.click();
    };
    // Tenta algumas vezes: 1º pela setinha (o SIAGE usa autocomplete com botão), 2º digitando o nome do mês
    for (let tentativa = 0; tentativa < 3; tentativa++) {
      let item = null;
      if (seta) {
        if (inp) { inp.focus(); inp.dispatchEvent(new FocusEvent("focus")); }
        clicar(seta);
        item = await aguardar(itemDoMes, 3000);
      }
      if (!item && inp) {
        inp.focus(); inp.dispatchEvent(new FocusEvent("focus"));
        digitar(inp, NOMES_PT[mes - 1].slice(0, 3));
        inp.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "a" }));
        inp.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: "a" }));
        item = await aguardar(itemDoMes, 5000);
      }
      if (item) {
        clicar(item);
        await esperar(800);
        if (bate(atual()) || q(".text-capitalize, .font-weight-bold", janela).some((e) => !e.closest("app-field") && bate(e.textContent))) return "";
      }
      await esperar(1000);
    }
    const vistos = itens().map((e) => e.textContent.trim()).filter(Boolean).slice(0, 6);
    return `${seta ? "abri a lista" : "não achei a setinha da lista"}; ${vistos.length ? `opções vistas: ${vistos.join(", ")}` : "nenhuma opção apareceu"}; campo mostra "${atual().trim()}"`;
  }

  // Quadradinhos de dia: elementos visíveis só com "01".."31", fora da lista de meses e das legendas
  const celulasDeDia = (janela) => q("*", janela).filter((e) => visivel(e) && /^\d{1,2}$/.test(e.textContent.trim())
    && ![...e.children].some((f) => f.textContent.trim() === e.textContent.trim()) && !e.closest("select, option, ul, label"));

  // Algum "carregando" visível na página (tela do SIAGE entre o mês e o calendário)
  const carregandoNaTela = () => q("ngx-loading .backdrop, ngx-loading [class*='sk-'], ngx-loading .spinner, .swal2-loading, .spinner-border, .spinner-grow, .ngx-spinner-overlay, .loader")
    .some((e) => visivel(e) && !e.closest("#" + ID_PAINEL))
    || q(".swal2-popup, .modal-content, h1, h2, h3, h4, h5, h6, p, span").some((e) => visivel(e) && !e.closest("#" + ID_PAINEL) && /^(carregando|aguarde)/.test(norm(e.textContent)) && e.textContent.length < 40);
  const clicarComMouse = (el) => {
    for (const t of ["pointerdown", "mousedown", "pointerup", "mouseup"]) el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window }));
    el.click();
  };

  async function escolherDataNaJanela(janela, aula) {
    const [, mes, dia] = aula.data.split("-").map(Number);
    const falhaMes = await escolherMes(janela, mes);
    if (falhaMes) return `Não consegui escolher o mês ${MESES[mes - 1]} na janela de data (${falhaMes}).`;
    const acharCel = () => {
      const j = janelaAberta() || janela;
      return q(".calendario-dia", j).filter(visivel).find((e) => +e.textContent.trim() === dia)
        || celulasDeDia(j).find((e) => +e.textContent.trim() === dia);
    };
    // O SIAGE redesenha o calendário quando terminam de chegar os dados do mês (carregamento):
    // só clica quando não há carregamento e o quadradinho do dia ficou o mesmo por 1,5 s
    let cel = null, desde = Date.now();
    const limite = Date.now() + 30000;
    while (Date.now() < limite) {
      const c = acharCel();
      if (!c || c !== cel || carregandoNaTela()) { cel = c; desde = Date.now(); }
      else if (Date.now() - desde >= 1500) break;
      await esperar(250);
    }
    if (!cel) return `Não achei o dia ${dia} na janela de data.`;
    for (let tentativa = 0; tentativa < 3; tentativa++) {
      cel = acharCel() || cel;
      if (cel.classList.contains("registrado")) return "REPETIDA";
      if (cel.classList.contains("nao-ha-aulas")) return `o SIAGE não deixa registrar ${dataBR(aula.data)}: pelo quadro de horários do SIAGE não há aula deste componente nesse dia`;
      cel.scrollIntoView({ block: "center" });
      clicarComMouse(cel);
      // o clique vale se o SIAGE começou a abrir o formulário (carregando, troca de página ou aviso) ou marcou o dia
      const reagiu = await aguardar(() => noFormulario() || avisoNaTela() || carregandoNaTela() || !janelaAberta()
        || (acharCel() && acharCel().classList.contains("calendario-dia-selected") ? "marcado" : null), 6000);
      if (reagiu && !noFormulario() && janelaAberta()) {
        // Dia marcado: o SIAGE mostra o botão "Registrar" ao lado do Fechar; clica nele
        const botaoSeguir = () => {
          const bs = q("button, a.btn", janelaAberta() || janela).filter((b) => visivel(b) && !b.disabled && !b.closest("app-field, p-autocomplete, .calendario-dias"));
          return bs.find((b) => /^registrar\b/.test(norm(b.textContent)))
            || bs.find((b) => /confirm|avanc|continu|selecion|proximo/.test(norm(b.textContent)));
        };
        const b = await aguardar(botaoSeguir, 8000);
        if (!b) { if (reagiu === "marcado") return `marquei o dia ${dataBR(aula.data)}, mas não achei o botão Registrar na janela`; return ""; }
        clicarComMouse(b);
        return "";
      }
      if (reagiu) return "";
      await esperar(1000);
    }
    return `cliquei no dia ${dataBR(aula.data)} e o SIAGE não abriu o registro (feriado ou dia bloqueado?)`;
  }

  // Lista → "Registrar Aula" → (janela da data) → formulário com a data certa
  // 1.5.5: se a janela da data não chegou ao mês certo, fecha e abre de novo (Registrar Aula), algumas vezes
  async function irParaFormulario(grupo, aula) {
    let erro = await abrirFormulario(grupo, aula);
    for (let t = 0; erro && /nao consegui (escolher o mes|chegar ao mes)/.test(norm(erro)) && t < 3; t++) {
      await esperar(1500);
      if (!naListaDeRegistros()) { await voltarParaLista(grupo); if (!naListaDeRegistros()) break; }
      erro = await abrirFormulario(grupo, aula);
    }
    return erro;
  }
  async function abrirFormulario(grupo, aula) {
    if (noFormulario()) {
      const bloco = campo(/^data/);
      const input = bloco && bloco.querySelector("input");
      if (input && confereData(input, aula.data)) return "";
      await voltarParaLista(grupo);
      if (!naListaDeRegistros()) return "não voltou para a lista de registros";
    }
    if (!naListaDeRegistros()) await aguardar(naListaDeRegistros, 8000);
    const botao = await aguardar(() => botaoComTexto(/^registrar aula/), 10000);
    if (!botao) return "não achei o botão Registrar Aula";
    botao.click();
    const onde = await aguardar(() => (noFormulario() ? "form" : janelaAberta() ? "janela" : null), 30000);
    if (!onde) return "o botão Registrar Aula não abriu nada";
    if (onde === "janela") {
      const erro = await escolherDataNaJanela(janelaAberta(), aula);
      if (erro === "REPETIDA") { const j = janelaAberta(); const f = j && q("button", j).find((b) => visivel(b) && /^fechar/.test(norm(b.textContent))); if (f) f.click(); return "REPETIDA"; }
      if (erro) { const j = janelaAberta(); const fechar = (j && q("button", j).find((b) => visivel(b) && /^fechar/.test(norm(b.textContent)))) || q(".modal.show .close, .modal.show .closeIcon, .ui-dialog-titlebar-close, .p-dialog-header-close, .swal2-close").find(visivel); if (fechar) fechar.click(); return erro; }
      const veio = await aguardar(() => noFormulario() || (avisoNaTela() ? "aviso" : null), 30000);
      if (!veio && janelaAberta()) {
        const fechar = q("button", janelaAberta()).find((b) => visivel(b) && /^fechar/.test(norm(b.textContent))) || q(".modal.show .close").find(visivel);
        if (fechar) fechar.click();
        return `o SIAGE não abriu o registro do dia ${dataBR(aula.data)} (feriado ou dia bloqueado?)`;
      }
      if (veio === "aviso") {
        const aviso = avisoNaTela();
        return tipoDoAviso(aviso) === "repetida" ? "REPETIDA" : "o SIAGE respondeu: " + aviso;
      }
      if (!veio) return "não abriu o formulário depois de escolher a data";
    }
    await aguardar(() => campo(/^modo de aula/), 8000);
    const bloco = campo(/^data/);
    if (!bloco) return "não achei o campo Data no formulário";
    const input = bloco.querySelector("input");
    // Formulário com a data travada: precisa ser a data pedida
    await aguardar(() => input && input.value, 4000);
    if (input && confereData(input, aula.data)) return "";
    if (input && !input.disabled) return await escolherDataNoCampo(bloco, aula.data);
    return `o formulário abriu com a data "${input ? input.value : ""}" em vez de ${dataBR(aula.data)}`;
  }

  async function escolherPeriodo(n, bloco = campo(/^periodo/)) {
    if (!bloco || !n) return true;
    const input = bloco.querySelector("input");
    const jaTem = () => input && new RegExp(`^${n}\\D`).test(norm(input.value));
    if (jaTem()) return true;
    if (input && input.disabled) return true; // vem preenchido pelo SIAGE
    const itemSel = "li.ui-autocomplete-list-item, li.p-autocomplete-item, li.ui-dropdown-item, li.p-dropdown-item";
    const casa = (li) => new RegExp(`^${n}\\s*(º|°|o)?\\s*(periodo|bimestre)`).test(norm(li.textContent));
    const dd = bloco.querySelector(".ui-autocomplete-dropdown, .p-autocomplete-dropdown, .ui-dropdown, .p-dropdown");
    if (dd) dd.click(); else if (input) { input.focus(); input.click(); }
    let item = await aguardar(() => q(itemSel).filter(visivel).find(casa), 3000);
    if (!item && input) {
      digitar(input, String(n));
      item = await aguardar(() => q(itemSel).filter(visivel).find(casa), 4000);
    }
    if (item) { item.click(); await esperar(500); }
    return jaTem();
  }

  async function marcarOpcao(id) {
    const input = document.getElementById(id);
    if (!input) return false;
    if (!input.checked) {
      const rotulo = input.closest("label") || document.querySelector(`label[for="${id}"]`);
      input.click();
      await esperar(200);
      if (!input.checked && rotulo) { rotulo.click(); await esperar(200); }
    }
    return input.checked;
  }

  async function escolherMetodologia(nome) {
    const bloco = campo(/^metodologia/) || document.getElementById("fieldMetodologia");
    const caixa = document.querySelector("app-list-box[name=metodologiaData]");
    const chips = () => caixa ? q(".chip, .div-chip > *", caixa).map((c) => norm(c.textContent)) : [];
    const temChip = () => caixa && (chips().some((c) => c === norm(nome) || c.startsWith(norm(nome))) || norm(caixa.textContent).includes(norm(nome)));
    if (temChip()) return true;
    const input = bloco && q("p-autocomplete input, input", bloco).find((i) => visivel(i));
    if (!input) return false;
    const itemSel = "li.ui-autocomplete-list-item, li.p-autocomplete-item";
    const casa = (li) => norm(li.textContent) === norm(nome);
    const aberto = () => q(itemSel).some(visivel);
    const dd = bloco.querySelector(".ui-autocomplete-dropdown, .p-autocomplete-dropdown");
    // a lista da escolha anterior precisa fechar antes de abrir de novo (a setinha abre/fecha)
    await aguardar(() => !aberto(), 2000);
    await esperar(400);
    for (let tentativa = 0; tentativa < 3 && !temChip(); tentativa++) {
      let item = null;
      if (dd) {
        if (!aberto()) { input.focus(); clicarComMouse(dd); }
        item = await aguardar(() => q(itemSel).filter(visivel).find(casa), 3000);
      }
      if (!item) {
        // digita o nome: o SIAGE filtra a lista (espera ~1 s depois de digitar)
        input.focus();
        digitar(input, nome);
        input.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: "a" }));
        item = await aguardar(() => q(itemSel).filter(visivel).find(casa), 5000);
      }
      if (item) {
        item.scrollIntoView({ block: "nearest" });
        clicarComMouse(item);
        await aguardar(temChip, 2500);
        if (!temChip()) {
          // alguns formulários pedem um botão "+"/"Adicionar" ao lado para virar etiqueta
          const mais = bloco.parentElement && q("button", bloco.closest(".row") || bloco.parentElement).find((b) => visivel(b) && /adicionar|incluir|^\+$/.test(norm(b.textContent || b.title)));
          if (mais) { mais.click(); await esperar(400); }
        }
      }
      if (!temChip()) { if (aberto() && dd) clicarComMouse(dd); await esperar(800); }
    }
    return temChip() || !caixa; // sem a caixa de etiquetas, confia no clique
  }

  async function preencher(aula) {
    await esperar(300);
    if (!(await escolherPeriodo(aula.periodo))) return { aviso: `Não consegui escolher o ${aula.periodo}º Período.` };
    const avaliacao = aula.metodologias.some((m) => norm(m) === "avaliacao");
    if (!(await marcarOpcao(avaliacao ? "option-AVALIACAO" : "option-AULA"))) return { aviso: "Não consegui marcar o Modo de Aula." };
    if (!(await marcarOpcao("option-AVULSO"))) return { aviso: "Não consegui marcar o Tipo de Aula (Avulso)." };
    const objetos = await aguardar(() => q("#textarea-objetosConhecimento, textarea[formcontrolname=objetosConhecimento]").find(visivel), 6000);
    if (!objetos) return { aviso: "Não apareceu o campo Objetos de Conhecimento." };
    digitar(objetos, aula.objetos);
    // se uma metodologia não entra mas outra já entrou, segue com as que entraram (o SIAGE exige pelo menos uma)
    const entraram = [];
    for (const m of aula.metodologias) {
      if (await escolherMetodologia(m)) entraram.push(m);
    }
    if (!entraram.length) return { aviso: `Não consegui escolher a metodologia "${aula.metodologias.join("; ")}".` };
    if (aula.observacoes) {
      const obs = q("#observacoes, textarea[formcontrolname=observacoes]").find(visivel);
      if (obs) digitar(obs, aula.observacoes);
    }
    await esperar(300);
    if (norm(objetos.value) !== norm(aula.objetos)) return { aviso: "O texto de Objetos de Conhecimento não ficou no campo." };
    const salvar = await aguardar(() => { const b = document.getElementById("btn-submit") || botaoComTexto(/^salvar/); return b && visivel(b) && !b.disabled ? b : null; }, 5000);
    if (!salvar) return { aviso: "O botão Salvar está desativado; confira os campos." };
    salvar.click();
    return { salvou: true };
  }

  // ---------- Resposta do SIAGE ----------
  function avisoNaTela() {
    return q(".swal2-popup .swal2-title, .swal2-popup .swal2-html-container, .toast-message, .toast-body, .ui-toast-detail, .ui-toast-summary, .p-toast-detail")
      .filter(visivel).map((e) => e.textContent.trim()).filter((t) => t && !CARREGANDO.test(norm(t))).join(" ").slice(0, 160);
  }
  function tipoDoAviso(texto) {
    const t = norm(texto);
    if (/ja exist|ja registr|ja possui|ja foi|duplic/.test(t)) return "repetida";
    if ((/senha/.test(t) && /incorret|invalid|errad|nao confere|nao corresponde/.test(t)) || /credenc/.test(t)) return "senha";
    if (/sucesso|salv[oa] com|registrad[oa] com|realizad[oa] com|cadastrad[oa] com/.test(t)) return "sucesso";
    if (/deseja|tem certeza|confirma/.test(t) && q(".swal2-cancel").some(visivel)) return "pergunta";
    return "falha";
  }
  const fecharAviso = () => { const b = q(".swal2-confirm, .swal2-close").find(visivel); if (b) b.click(); };
  const ESPERA_MAXIMA = 180000;

  async function confirmarSalvamento(senha) {
    const saiu = () => naListaDeRegistros();
    const primeiro = await aguardar(() => saiu() ? "lista" : q("input[type=password]").find(visivel) || (avisoNaTela() ? "aviso" : false), 8000);
    if (primeiro && primeiro.tagName) {
      if (!senha) return { ok: false, msg: "o SIAGE pediu a senha; digite-a na extensão", parar: true };
      digitar(primeiro, senha);
      await esperar(300);
      let caixa = primeiro.closest(".modal-content, .modal, .ui-dialog, .p-dialog, .swal2-popup, [role=dialog]") || primeiro.parentElement;
      for (let k = 0; k < 6 && caixa.parentElement && !q("button", caixa).length; k++) caixa = caixa.parentElement;
      const ok = q("button, .swal2-confirm", caixa).filter((b) => visivel(b) && !b.disabled).find((b) => /^(confirmar|salvar|ok|enviar|assinar|registrar|continuar|sim)/.test(norm(b.textContent)));
      if (ok) ok.click(); else primeiro.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Enter", keyCode: 13 }));
      await esperar(1000);
    }
    const fim = Date.now() + ESPERA_MAXIMA;
    while (Date.now() < fim) {
      const aviso = avisoNaTela();
      if (aviso) {
        const tipo = tipoDoAviso(aviso);
        if (tipo === "senha") return { ok: false, msg: "senha não aceita: " + aviso, parar: true };
        if (tipo === "pergunta") { q(".swal2-confirm").find(visivel).click(); await esperar(1000); continue; }
        fecharAviso();
        await esperar(800);
        if (tipo === "sucesso") { await aguardar(saiu, 10000); return { ok: true }; }
        if (tipo === "repetida") return { ok: false, repetida: true, msg: aviso };
        return { ok: false, travou: true, msg: "o SIAGE respondeu: " + aviso };
      }
      if (saiu()) return { ok: true };
      await esperar(400);
    }
    return { ok: false, travou: true, msg: "o SIAGE não respondeu" };
  }

  async function voltarParaLista(grupo) {
    if (naListaDeRegistros()) return true;
    const cancelar = document.getElementById("btn-cancel") || botaoComTexto(/^(cancelar|voltar)/);
    if (cancelar) cancelar.click(); else history.back();
    await esperar(800);
    const confirmar = q(".swal2-confirm, .modal.show .btn-primary").find(visivel);
    if (confirmar && !naListaDeRegistros()) confirmar.click();
    if (await aguardar(naListaDeRegistros, 8000)) return true;
    location.href = `${URL_LISTAGEM}/turma/${grupo.turmaId}/registro-aula`;
    return false;
  }

  // ---------- Laço principal ----------
  let trabalhando = false, pedido = false;
  async function trabalhar() {
    if (trabalhando) { pedido = true; return; }
    trabalhando = true;
    try {
      let job = await lerJob();
      const trabalhou = !!(job && job.status === "rodando");
      const criado = job && job.criado;
      const mesmo = (j) => !!j && j.criado === criado;
      while (mesmo(job) && job.status === "rodando") {
        const gi = job.grupos.findIndex((g) => g.aulas.some((a) => a.estado === "pendente"));
        if (gi < 0) { job.status = "concluido"; job.fim = Date.now(); await gravarJob(job); break; }
        const grupo = job.grupos[gi];
        const nome = `${grupo.turma} · ${grupo.componente}`;
        const completa = !!job.conferirTudo || !(await lerConferidos())[chaveMemoria(grupo)];

        // 1.5.5: já registrada até a última aula pendente numa vez anterior: não precisa abrir a turma
        if (!completa && !("jaNoSiage" in grupo)) {
          const lembrada = (await lerMemoria())[chaveMemoria(grupo)];
          // disciplina semestral: aula do outro semestre não conta, a não ser que já tenha registro lá (ano todo)
          const f1 = job.fimSemestre1, sem = grupo.semestre && f1 ? grupo.semestre : 0;
          const anoTodo = sem && lembrada && (sem === 1 ? lembrada > f1 : lembrada <= f1);
          const conta = (a) => !sem || anoTodo || (sem === 1 ? a.data <= f1 : a.data > f1);
          if (lembrada && !grupo.aulas.some((a) => a.estado === "pendente" && a.data > lembrada && conta(a))) {
            grupo.ultimoNoSiage = lembrada;
            grupo.daMemoria = true;
            grupo.jaNoSiage = grupo.aulas.filter((a) => a.estado === "pendente").length;
            grupo.aulas = grupo.aulas.filter((a) => a.estado !== "pendente");
            await gravarJob(job);
            continue;
          }
        }

        // 2.0.2 (aplicativo): turma·componente achada no JSON do SIAGE = não precisa abrir a página
        let ids = null;
        if (!grupo.semJson && temJson()) {
          try { ids = await idsDoGrupo(grupo); } catch (e) { ids = null; }
          if (!ids) { grupo.semJson = true; await gravarJob(job); }
        }
        // 27/10 (professor): as datas já lançadas são lidas sempre na tela "Registro de Aula" da turma; depois disso o JSON grava
        const r = ids && "jaNoSiage" in grupo ? "ok" : (desenharPainel(job, `Abrindo ${nome}…`), await abrirTurma(job, gi));
        if (r === "navegando") return; // a página recarrega e o trabalho continua sozinho
        if (r !== "ok") {
          const motivo = { "nao-achou": "turma não encontrada na listagem do SIAGE", "nao-abriu": "não consegui abrir a turma", errada: "a página aberta não é dessa turma/componente" }[r] || r;
          grupo.aulas.forEach((a) => { if (a.estado === "pendente") { a.estado = "erro"; a.msg = motivo; } });
          await gravarJob(job);
          continue;
        }

        // Semestral: 1º semestre só até o fim de julho; 2º semestre só depois.
        // Vale o SIAGE: se a turma já tem registro no outro semestre, registra o ano todo.
        if (grupo.semestre && job.fimSemestre1 && !grupo.semestreFiltrado && "jaNoSiage" in grupo) {
          const u = grupo.ultimoNoSiage;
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

        // Começa depois do último registro que já está no SIAGE (e pula as datas já registradas)
        if (!("jaNoSiage" in grupo)) {
          if (!naListaDeRegistros()) { await voltarParaLista(grupo); if (!naListaDeRegistros()) return; }
          desenharPainel(job, completa ? `${nome}: conferindo todos os registros de aula…` : `${nome}: lendo o último registro de aula…`);
          // A tabela vem da data mais nova para a mais antiga: basta a 1ª página para achar a última aula lançada
          // "Conferir tudo": passa por todas as páginas e preenche também as aulas que faltam antes da última
          const ja = new Set(await lerJaRegistradas(!completa));
          job = await lerJob();
          if (!mesmo(job)) break;
          const g2 = job.grupos[gi];
          const antes = g2.aulas.length;
          const ultimo = [...ja].sort().pop() || "";
          g2.aulas = g2.aulas.filter((a) => a.estado !== "pendente" || !ja.has(a.data));
          g2.jaNoSiage = antes - g2.aulas.length;
          const antesDoUltimo = g2.aulas.filter((a) => a.estado === "pendente" && a.data < ultimo).length;
          if (!completa) g2.aulas = g2.aulas.filter((a) => a.estado !== "pendente" || a.data > ultimo);
          g2.ultimoNoSiage = ultimo;
          await lembrar(g2, ultimo);
          g2.antesDoUltimo = completa ? 0 : antesDoUltimo;
          if (completa) await marcarConferido(g2);
          await gravarJob(job);
          continue;
        }

        const ai = grupo.aulas.findIndex((a) => a.estado === "pendente");
        const aula = grupo.aulas[ai];
        desenharPainel(job, `${nome}: ${dataBR(aula.data)} · ${aula.periodo}º período`);
        if (ids) {
          let c = null;
          try { c = await gravarPeloJson(ids, aula); } catch (e) { c = null; }
          job = await lerJob();
          if (!mesmo(job)) break;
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
          if (c.repetida) { aj.estado = "ok"; aj.msg = "já estava registrada"; }
          if (c.parar) job.status = "parado";
          if (aj.estado === "ok") { aj.json = true; await lembrar(job.grupos[gi], aj.data); }
          await gravarJob(job);
          continue;
        }
        let res;
        try {
          const erro = await irParaFormulario(grupo, aula);
          res = erro === "REPETIDA" ? { repetida: true } : erro ? { aviso: erro } : await preencher(aula);
        } catch (e) { res = { aviso: "erro: " + e.message }; }

        job = await lerJob();
        if (!mesmo(job)) break;
        const a2 = job.grupos[gi].aulas[ai];
        if (res.repetida) {
          a2.estado = "ok"; a2.msg = "já estava registrada";
          await lembrar(job.grupos[gi], a2.data);
          fecharAviso();
          await gravarJob(job);
          await voltarParaLista(grupo);
          continue;
        }
        if (!res.salvou) {
          a2.estado = "erro"; a2.msg = res.aviso || "não salva";
          await gravarJob(job);
          await voltarParaLista(grupo);
          continue;
        }
        const c = await confirmarSalvamento(await lerSenha());
        job = await lerJob();
        if (!mesmo(job)) break;
        const a3 = job.grupos[gi].aulas[ai];
        a3.estado = c.ok ? "ok" : "erro";
        a3.msg = c.msg || "";
        if (c.repetida) { a3.estado = "ok"; a3.msg = "já estava registrada"; }
        if (c.parar) job.status = "parado";
        if (c.travou) {
          // Faz o que o professor faria: recarrega e repete a aula (o professor pode clicar em Parar)
          job.travamentos = (job.travamentos || 0) + 1;
          a3.estado = "pendente"; a3.msg = ""; a3.tentativas = (a3.tentativas || 0) + 1;
          await gravarJob(job);
          const pausa = Math.min(60, 5 * job.travamentos);
          desenharPainel(job, `${c.msg} (tentativa ${job.travamentos}). Recarregando em ${pausa}s para repetir a aula…`);
          await esperar(pausa * 1000);
          const j3 = await lerJob();
          if (!mesmo(j3) || j3.status !== "rodando") return;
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
        if (!c.ok && !c.parar) await voltarParaLista(grupo);
        await esperar(800);
      }
      if (mesmo(job) && trabalhou) {
        desenharPainel(job, job.status === "concluido" ? "Todas as aulas foram processadas. Confira no SIAGE." : "");
        if (job.status !== "rodando") { try { await chrome.storage.session.remove("senha"); } catch (e) {} }
      }
    } finally {
      trabalhando = false;
      if (pedido) { pedido = false; setTimeout(trabalhar, 300); }
    }
  }

  chrome.runtime.onMessage.addListener((msg, _s, responder) => {
    if (msg && msg.tipo === "ping") responder({ ok: true });
    if (msg && msg.tipo === "iniciar") { trabalhar(); responder({ ok: true }); }
  });
  setTimeout(trabalhar, 1500);
})();
