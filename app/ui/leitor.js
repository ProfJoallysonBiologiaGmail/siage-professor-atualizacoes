// Tela de início: lê no SIAGE o que já está registrado (notas, frequência e registro de aula) de cada turma.
// Usa uma segunda página do SIAGE, escondida, para não atrapalhar a tela do SIAGE nem as ferramentas.
let leitorWv = null, lendo = false, pedirDeNovo = false;
const LEITURA = "leituraSiage";
const contaAtual = () => localStorage.getItem("escolhaSiage") || "";
const esperarMs = (ms) => new Promise((r) => setTimeout(r, ms));
const lerJson = (k, padrao) => { try { return JSON.parse(localStorage.getItem(k) || "") || padrao; } catch (e) { return padrao; } };
// Só a lista das turmas (turma, componente, semestre) vem do SIAGE; as datas vêm dos registros feitos pelo aplicativo
const leituraGuardada = () => { const l = lerJson(LEITURA, null); return l && l.ano === new Date().getFullYear() && (l.conta || "") === contaAtual() && Array.isArray(l.lista) && l.lista.length ? l : null; };
const urlListagem = () => estado.siageUrl + "diario/minhas-turmas/listagem-turmas";

// ---------- Scripts que rodam dentro da página do SIAGE ----------
const AJUDA = `
  const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
  const vis = (e) => !!(e && (e.offsetWidth || e.offsetHeight || e.getClientRects().length));
  const norm = (t) => (t || "").normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").replace(/\\s+/g, " ").trim().toLowerCase();
  const q = (sel, raiz) => [...(raiz || document).querySelectorAll(sel)];
  const aguardar = async (f, ms) => { for (let t = 0; t < ms; t += 250) { const r = f(); if (r) return r; await esperar(250); } return null; };
  const iso = (t) => { const m = (t || "").match(/(\\d{2})\\/(\\d{2})\\/(\\d{4})/); return m ? m[3] + "-" + m[2] + "-" + m[1] : ""; };
`;
// Listagem de turmas: lê as linhas de todas as páginas (turma, componente, semestral)
const LER_LISTAGEM = `(async () => {${AJUDA}
  const linhas = () => q("tbody tr").filter((tr) => vis(tr) && q("td", tr).length >= 4 && tr.querySelector("#btn-visualizar, button[title=Visualizar]"));
  if (!(await aguardar(() => linhas().length, 20000))) return { erro: "sem turmas" };
  const ths = q("thead th", linhas()[0].closest("table")).map((th) => norm(th.textContent));
  const col = (re) => ths.findIndex((t) => re.test(t));
  const iT = col(/^turma/), iC = col(/componente/), iS = col(/semestral/), iSem = col(/^semestre/);
  const assinatura = () => linhas().map((tr) => tr.textContent).join("|");
  const atual = () => { const li = q(".ngx-pagination li.current")[0]; const n = li ? parseInt(li.textContent.replace(/\\D+/g, " ").trim().split(" ").pop(), 10) : 1; return n || 1; };
  const turmas = [];
  for (let p = 0; p < 40; p++) {
    const pagina = atual();
    linhas().forEach((tr, i) => {
      const c = q("td", tr).map((td) => (td.innerText || td.textContent).replace(/\\s+/g, " ").trim());
      const semestral = iS >= 0 && /^sim/i.test(c[iS] || "");
      turmas.push({ turma: c[iT] || "", componente: c[iC] || "", semestre: semestral ? (/2/.test(c[iSem] || "") ? 2 : 1) : 0, pagina, linha: i });
    });
    const prox = q("li.pagination-next:not(.disabled) a").find(vis);
    if (!prox) break;
    const antes = assinatura();
    prox.click();
    if (!(await aguardar(() => linhas().length && assinatura() !== antes, 20000))) break;
    await esperar(400);
  }
  return { turmas };
})()`;
// Listagem: vai até a página da turma e clica em "Visualizar"
const ABRIR_TURMA = (t) => `(async () => {${AJUDA}
  const alvo = ${JSON.stringify(t)};
  const linhas = () => q("tbody tr").filter((tr) => vis(tr) && q("td", tr).length >= 4 && tr.querySelector("#btn-visualizar, button[title=Visualizar]"));
  // "Falha na operação." do SIAGE: fecha o aviso; a leitura recarrega a listagem e tenta de novo
  const falha = () => q(".swal2-popup").find((e) => vis(e) && /falha na opera/i.test(e.innerText));
  if (!(await aguardar(() => linhas().length || falha(), 20000)) || falha()) { const b = q(".swal2-confirm")[0]; if (b) b.click(); return false; }
  const achar = () => linhas().find((tr) => { const c = q("td", tr).map((td) => norm(td.innerText || td.textContent)); return c.includes(norm(alvo.turma)) && c.includes(norm(alvo.componente)); });
  // O SIAGE volta para a listagem na última página aberta: primeiro volta para a página 1
  const virar = async (sel) => {
    const a = q(sel).find(vis);
    if (!a) return false;
    const antes = linhas().map((tr) => tr.textContent).join("|");
    a.click();
    if (!(await aguardar(() => linhas().length && linhas().map((tr) => tr.textContent).join("|") !== antes, 20000))) return false;
    await esperar(300);
    return true;
  };
  for (let p = 0; p < 40 && !achar(); p++) if (!(await virar("li.pagination-previous:not(.disabled) a"))) break;
  for (let p = 0; p < 40 && !achar(); p++) {
    const prox = q("li.pagination-next:not(.disabled) a").find(vis);
    if (!prox) break;
    const antes = linhas().map((tr) => tr.textContent).join("|");
    prox.click();
    if (!(await aguardar(() => linhas().length && linhas().map((tr) => tr.textContent).join("|") !== antes, 20000))) break;
    await esperar(300);
  }
  const tr = achar();
  if (!tr) return false;
  tr.querySelector("#btn-visualizar, button[title=Visualizar]").click();
  return true;
})()`;
// Aba Frequência ou Registro de Aula: a data mais recente da tabela (Data | Período | ...)
const LER_DATAS = `(async () => {${AJUDA}
  const tabela = () => q("table").filter(vis).find((t) => norm((q("thead th", t)[0] || {}).textContent) === "data");
  const r = await aguardar(() => {
    const t = tabela();
    if (!t) return null;
    const tds = q("tbody tr", t).map((tr) => (q("td", tr)[0] || {}).textContent || "");
    const datas = tds.map(iso).filter(Boolean);
    if (datas.length) return { ultima: datas.sort().pop() };
    if (/nenhum registro/i.test(norm(t.textContent))) return { ultima: "" };
    return null;
  }, 20000);
  return r || { erro: "a lista não carregou" };
})()`;
// Aba Avaliações: bimestres das somativas e se as notas já foram lançadas
const LER_NOTAS = `(async () => {${AJUDA}
  const linhas = () => q("table#table tbody tr").map((tr) => q("td", tr).map((td) => norm(td.innerText || td.textContent))).filter((c) => /somativa/.test(c[0] || ""));
  if (!(await aguardar(() => linhas().length, 20000))) return { erro: "a lista de avaliações não carregou" };
  return { bimestres: linhas().map((c) => ({ bim: parseInt(c[1], 10) || 0, lancado: /lancad/.test(c[2] || "") && !/pendente/.test(c[2] || "") })).filter((b) => b.bim) };
})()`;

// ---------- Controle da página escondida ----------
function criarLeitor(url) {
  leitorWv = document.createElement("webview");
  leitorWv.id = "leitor";
  leitorWv.setAttribute("partition", "persist:siage");
  leitorWv.setAttribute("src", url);
  document.body.appendChild(leitorWv);
  return new Promise((r) => leitorWv.addEventListener("dom-ready", r, { once: true }));
}
async function abrir(url) {
  if (!leitorWv) { await criarLeitor(url); }
  else {
    const fim = new Promise((r) => { leitorWv.addEventListener("did-stop-loading", r, { once: true }); setTimeout(r, 30000); });
    leitorWv.loadURL(url).catch(() => {});
    await fim;
  }
  return pronto();
}
// Espera a página assentar. Se o SIAGE pedir ano/matrícula, escolhe como na tela principal.
async function pronto() {
  for (let t = 0; t < 60; t++) {
    await esperarMs(500);
    let s;
    try { s = await leitorWv.executeJavaScript(DETECTA); } catch (e) { continue; }
    if (!s.logado) anotar("leitor", s);
    if (s.carregando) continue;
    if (s.pw || s.cpfSo) return "login";
    if (s.escolha) {
      let lembrado = [];
      try { lembrado = JSON.parse(localStorage.getItem("escolhaSiage") || "[]"); } catch (e) {}
      const r = await leitorWv.executeJavaScript(ESCOLHE_ANO_MATRICULA(lembrado)).catch(() => ({}));
      app.log("leitor escolheu: " + JSON.stringify(r));
      if (!r || !r.feito) return "escolha";
      await esperarMs(3000);
      return "escolheu";
    }
    if (s.logado) return "ok";
  }
  return "demorou";
}
const rodar = (code) => leitorWv.executeJavaScript(code).catch((e) => ({ erro: String(e && e.message || e) }));
const ferramentaRodando = async () => {
  for (const id of Object.keys(FERRAMENTAS)) { const h = await app.painelSiage(id).catch(() => ""); if (h && />\s*Parar\s*</.test(h)) return true; }
  return false;
};

// ---------- A leitura (só a lista das turmas) ----------
// 20/10 (professor): no PRIMEIRO acesso desta conta, uma janela confere no SIAGE o que já foi registrado
// (frequência, registro de aula e notas). Depois disso os cartões seguem só os registros feitos pelo aplicativo.
function lerSiageSePreciso() {
  if (fase !== "ok" || lendo || conferindo) return;
  if (!conferidoCompleto() && !adiada) conferirSiage(["presenca", "registro", "notas"]);
  else if (!leituraGuardada()) lerSiage();
}
async function lerSiage() {
  if (fase !== "ok") return;
  if (lendo) return;
  if (await ferramentaRodando()) { setTimeout(lerSiageSePreciso, 60000); return; } // não mexe no SIAGE enquanto uma ferramenta trabalha
  lendo = true;
  try {
    progresso("Aguarde enquanto fazemos a leitura de suas turmas…");
    let p = await abrir(urlListagem());
    if (p === "escolheu") p = await abrir(urlListagem());
    if (p !== "ok") { app.log("leitura parou: " + p); return; }
    const r = await rodar(LER_LISTAGEM);
    if (!r || !r.turmas || !r.turmas.length) { app.log("leitura: listagem " + JSON.stringify(r)); return; }
    const lista = r.turmas.map((t) => ({ turma: t.turma, componente: t.componente, semestre: t.semestre }));
    localStorage.setItem(LEITURA, JSON.stringify({ ano: new Date().getFullYear(), conta: contaAtual(), em: Date.now(), lista }));
    app.log(`leitura: ${lista.length} turmas na lista`);
  } catch (e) {
    app.log("leitura falhou: " + (e && e.message));
  } finally {
    lendo = false; textoProgresso = "";
    if (leitorWv) { leitorWv.remove(); leitorWv = null; }
    mostrarLeitura();
  }
}

// ---------- Frequência e registro de aula pelo JSON do SIAGE (leitura rápida, só lê) ----------
// Pede ao servidor do SIAGE, com a identificação que a própria página dele usa, a lista das turmas e as
// frequências / registros de aula de cada uma, sem abrir página por página. O que não vier certo é conferido do jeito antigo.
const LER_DATAS_API = (api, alvo, tipos) => `(async () => {
  const api = ${JSON.stringify(api)}, alvo = ${JSON.stringify(alvo)}, tipos = ${JSON.stringify(tipos)};
  const ROTA = { presenca: "DiarioClasseFrequencia/listagem-frequencia?", registro: "diarioCurriculoRegistroDeAula?" };
  const API = "https://api.esaber-professor.see.pb.gov.br/api/";
  const H = { Authorization: api.autorizacao };
  const norm = (t) => String(t || "").normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").replace(/\\s*-\\s.*$/, "").replace(/\\s+/g, " ").trim().toLowerCase();
  const get = async (u) => { try { const r = await fetch(API + u, { headers: H }); let b = null; try { b = await r.json(); } catch (e) {} return { s: r.status, b }; } catch (e) { return { s: 0, b: null }; } };
  const lista = (b) => Array.isArray(b) ? b : b && typeof b === "object" ? (Array.isArray(b.data) ? b.data : b.data && typeof b.data === "object" ? lista(b.data) : (b.items || b.itens || b.content || b.result || b.resultado || b.registros || b.lista || [])) : [];
  const chaves = (o) => o && typeof o === "object" ? Object.keys(Array.isArray(o) ? (o[0] || {}) : o).slice(0, 40) : [];
  const RE = {
    tId: /^(formacaoTurmaId|turmaId|idFormacaoTurma|idTurma)$/i,
    cId: /^(componenteCurricularId|curriculoComponenteCurricularId|idComponenteCurricular|componenteId|idComponente)$/i,
    tNome: /^(nomeTurma|turmaNome|descricaoTurma|turmaDescricao|nomeFormacaoTurma|turma)$/i,
    cNome: /^(nomeComponente|nomeComponenteCurricular|componenteCurricularNome|componenteNome|descricaoComponente|componenteCurricular|componente|disciplina|nomeDisciplina)$/i,
  };
  const pega = (o, re) => { for (const [k, v] of Object.entries(o)) if (re.test(k) && (typeof v === "string" || typeof v === "number")) return String(v); return ""; };
  // Percorre a resposta e junta cada turma·componente (o componente pode vir dentro da turma)
  const achados = [];
  const andar = (o, ctx, nivel) => {
    if (!o || typeof o !== "object" || nivel > 6) return;
    if (Array.isArray(o)) { o.forEach((x) => andar(x, ctx, nivel + 1)); return; }
    const c = { tId: pega(o, RE.tId) || ctx.tId, tNome: pega(o, RE.tNome) || ctx.tNome, cId: pega(o, RE.cId) || "", cNome: pega(o, RE.cNome) || "" };
    if (!pega(o, RE.tNome) && pega(o, RE.tId) && !c.cId) c.tNome = o.nome || o.descricao || c.tNome;
    if (c.tId && c.cId && c.tNome && (c.cNome || o.nome || o.descricao)) achados.push({ ...c, cNome: c.cNome || o.nome || o.descricao });
    for (const v of Object.values(o)) if (v && typeof v === "object") andar(v, { tId: c.tId, tNome: c.tNome }, nivel + 1);
  };
  const out = { mapa: { presenca: {}, registro: {}, notas: {} }, ok: { presenca: [], registro: [], notas: [] }, diag: {} };
  if (!api.autorizacao || !api.ano || !api.matricula) { out.diag.falta = "identificação"; return out; }
  // A lista vem em páginas: data.turmas = { currentPage, pageCount, total, numPerPage, data: [...] } (visto em 20/10)
  const URL_T = "formacao-turma-aluno/curriculo-professor/turmas?anoLetivoId=" + api.ano + "&profissionalMatriculaId=" + api.matricula + "&numPerPage=100";
  const doPedido = (b) => { const t = b && b.data && b.data.turmas !== undefined ? b.data.turmas : b; return Array.isArray(t) ? { itens: t, paginas: 1 } : { itens: lista(t), paginas: Number((t && (t.pageCount || t.totalPages)) || 1), total: t && t.total }; };
  const r = await get(URL_T + "&page=1");
  const p1 = doPedido(r.b);
  let turmas = p1.itens.slice(), vistos = new Set(turmas.map((x) => JSON.stringify(x)));
  for (let pg = 2; pg <= Math.min(p1.paginas, 20); pg++) {
    let novos = doPedido((await get(URL_T + "&page=" + pg)).b).itens.filter((x) => !vistos.has(JSON.stringify(x)));
    if (!novos.length) novos = doPedido((await get(URL_T + "&currentPage=" + pg)).b).itens.filter((x) => !vistos.has(JSON.stringify(x)));
    if (!novos.length) break;
    novos.forEach((x) => vistos.add(JSON.stringify(x))); turmas = turmas.concat(novos);
  }
  out.diag.turmas = { s: r.s, n: turmas.length, total: p1.total, paginas: p1.paginas, chaves: chaves(turmas) };
  if (Array.isArray(turmas) && turmas[0]) out.diag.turmas.dentro = Object.entries(turmas[0]).filter(([, v]) => v && typeof v === "object").map(([k, v]) => k + ":" + chaves(v).join("/"));
  andar(turmas, { tId: "", tNome: "" }, 0);
  out.diag.achados = achados.length;
  // Formato visto em 20/10: cada item é uma turma·componente com formacaoTurmaId, turma/nomeTurma, componenteCurricular e
  // vários ids. Descobre qual id é o componenteCurricularId testando na primeira turma que tem frequência.
  if (!achados.length && Array.isArray(turmas) && turmas.length && turmas[0].formacaoTurmaId) {
    const nomeDe = (v) => (v && typeof v === "object" ? v.nome || v.descricao || "" : v || "");
    const CANDIDATOS = ["id", "componenteCurricularId", "curriculoComponenteCurricularId", "componenteCurricularLocalId", "matrizCurricularTabComponenteCurricularLocalId"];
    let chaveC = "";
    for (const it of turmas.slice(0, 4)) {
      for (const k of CANDIDATOS) {
        if (!it[k] || typeof it[k] !== "string") continue;
        const f = await get("DiarioClasseFrequencia/listagem-frequencia?formacaoTurmaId=" + it.formacaoTurmaId + "&anoLetivoId=" + api.ano + "&componenteCurricularId=" + it[k]);
        if (f.s === 200 && lista(f.b).length) { chaveC = k; break; }
      }
      if (chaveC) break;
    }
    out.diag.chaveComponente = chaveC || "nenhuma";
    out.diag.exemplo = { turma: turmas[0].turma, nomeTurma: turmas[0].nomeTurma, componente: nomeDe(turmas[0].componenteCurricular) };
    if (chaveC) for (const it of turmas) for (const tNome of [it.nomeTurma, it.turma]) if (tNome) achados.push({ tId: it.formacaoTurmaId, tNome: String(tNome), cId: it[chaveC], cNome: String(nomeDe(it.componenteCurricular)) });
  }
  const hoje = new Date().toISOString().slice(0, 10), ano = hoje.slice(0, 4);
  // Data da aula: só campos "data…" que não sejam de cadastro/alteração
  const datasAula = (o, nivel = 0, acc = []) => {
    if (!o || typeof o !== "object" || nivel > 6) return acc;
    for (const [k, v] of Object.entries(o)) {
      if (typeof v === "string" && /^data/i.test(k) && !/cadastr|cria|alter|atualiz|inclus|exclus|modific/i.test(k)) { const m = v.match(/^(\\d{4})-(\\d{2})-(\\d{2})/) || v.match(/^(\\d{2})\\/(\\d{2})\\/(\\d{4})/); if (m) acc.push(m[1].length === 4 ? m[1] + "-" + m[2] + "-" + m[3] : m[3] + "-" + m[2] + "-" + m[1]); }
      else if (v && typeof v === "object") datasAula(v, nivel + 1, acc);
    }
    return acc;
  };
  // Todas as turmas ao mesmo tempo (20/10: uma por vez levou 41 s)
  await Promise.all(alvo.map(async (t) => {
    const a = achados.find((x) => norm(x.tNome) === norm(t.turma) && norm(x.cNome) === norm(t.componente))
      || achados.find((x) => (norm(t.turma).startsWith(norm(x.tNome)) || norm(x.tNome).startsWith(norm(t.turma))) && norm(x.cNome) === norm(t.componente));
    if (!a) return;
    const q = "formacaoTurmaId=" + a.tId + "&anoLetivoId=" + api.ano + "&componenteCurricularId=" + a.cId;
    // Notas: por enquanto só anota no diário como a resposta vem (para trocar a leitura turma por turma depois)
    // Notas (formato visto em 20/10): data.dado = [{ tipo: "Somativas e Recuperações/Reposições", situacao: "Notas Lançadas", periodo: "1º Período" }, …]
    if (tipos.includes("notas")) {
      const n = await get("registroavaliacao?ProfissionalMatriculaId=" + api.matricula + "&FormacaoTurmaId=" + a.tId + "&componenteCurricularId=" + a.cId);
      const dado = n.b && n.b.data && n.b.data.dado;
      if (n.s === 200 && Array.isArray(dado)) {
        const bims = dado.filter((x) => /somativa/i.test(x.tipo || "") && /lan[cç]ad/i.test(x.situacao || "") && !/pendente|n[aã]o lan/i.test(x.situacao || "")).map((x) => parseInt(String(x.periodo || ""), 10) || 0);
        const bim = Math.max(0, ...bims);
        out.ok.notas.push(t.turma + "|" + t.componente);
        if (bim) out.mapa.notas[t.turma + "|" + t.componente] = bim;
      } else if (!out.diag.notas) out.diag.notas = { s: n.s, chaves: chaves(n.b), dados: chaves(n.b && n.b.data) };
    }
    await Promise.all(tipos.filter((x) => ROTA[x]).map(async (tipo) => {
      const f = await get(ROTA[tipo] + q);
      if (!out.diag[tipo]) out.diag[tipo] = { s: f.s, chaves: chaves(f.b), item: chaves(lista(f.b)), dados: chaves(f.b && f.b.data), dentro: f.b && f.b.data && typeof f.b.data === "object" && !Array.isArray(f.b.data) ? Object.entries(f.b.data).filter(([, v]) => v && typeof v === "object").map(([k, v]) => k + ":" + chaves(v).join("/")) : [] };
      if (f.s !== 200 || !f.b) return;
      let datas = datasAula(lista(f.b).length ? lista(f.b) : f.b);
      // Se vier em páginas, lê as outras também
      const d = f.b.data && !Array.isArray(f.b.data) ? f.b.data : f.b;
      const paginas = Number(d.totalPages || d.totalPaginas || d.quantidadePaginas || d.pageCount || 1);
      const outras = await Promise.all(Array.from({ length: Math.max(0, Math.min(paginas, 30) - 1) }, (_, i) => get(ROTA[tipo] + q + "&page=" + (i + 2))));
      for (const g of outras) if (g.s === 200) datas = datas.concat(datasAula(lista(g.b)));
      datas = datas.filter((x) => x.startsWith(ano) && x <= hoje).sort();
      if (!datas.length && lista(f.b).length) return; // veio algo, mas sem data reconhecível: confere do jeito antigo
      out.ok[tipo].push(t.turma + "|" + t.componente);
      if (datas.length) out.mapa[tipo][t.turma + "|" + t.componente] = datas.pop();
    }));
  }));
  return out;
})()`;
async function conferirDatasApi(turmas, tipos) {
  let api = await app.apiSiage().catch(() => null);
  for (let i = 0; i < 20 && !(api && api.autorizacao && api.ano && api.matricula); i++) { await esperarMs(500); api = await app.apiSiage().catch(() => null); }
  if (!api || !api.autorizacao) { app.log("leitura pelo JSON: sem identificação, uso o jeito antigo"); return null; }
  const t0 = Date.now();
  const r = await rodar(LER_DATAS_API(api, turmas.map((t) => ({ turma: t.turma, componente: t.componente })), tipos));
  app.log(`leitura pelo JSON: frequência ${r && r.ok ? r.ok.presenca.length : 0}, aulas ${r && r.ok ? r.ok.registro.length : 0}, notas ${r && r.ok ? r.ok.notas.length : 0} de ${turmas.length} turmas em ${((Date.now() - t0) / 1000).toFixed(1)} s · ${JSON.stringify((r && r.diag) || r).slice(0, 1500)}`);
  return r && r.ok ? r : null;
}

// ---------- Conferência no SIAGE (janela do primeiro acesso) ----------
const CONFERIDO = "conferidoSiage";
const conferido = () => { const c = lerJson(CONFERIDO, null); return c && c.ano === new Date().getFullYear() && (c.conta || "") === contaAtual() ? c : null; };
// completo = 5: conferências feitas antes das notas pelo JSON (1.1.11) rodam mais uma vez
const conferidoCompleto = () => { const c = conferido(); return !!(c && c.completo === 5); };
let conferindo = false, pararConferencia = false, adiada = false; // adiada: o professor parou; volta no próximo acesso
const etapa = { n: 0, turma: 0, total: 0 }; // 1 turmas, 2 frequência e aulas pelo JSON, 3 turma por turma
async function conferirSiage(tipos) {
  if (fase !== "ok" || lendo || conferindo) return;
  if (await ferramentaRodando()) { setTimeout(lerSiageSePreciso, 60000); return; }
  conferindo = true; pararConferencia = false;
  Object.assign(etapa, { n: 1, turma: 0, total: 0 });
  mostrarLeitura();
  const c = conferido() || { ano: new Date().getFullYear(), conta: contaAtual(), presenca: {}, registro: {}, notas: {} };
  let completo = false;
  try {
    progresso("Conferindo seus registros no SIAGE…");
    let p = await abrir(urlListagem());
    if (p === "escolheu") p = await abrir(urlListagem());
    if (p !== "ok") { app.log("conferência parou: " + p); return; }
    const r = await rodar(LER_LISTAGEM);
    if (!r || !r.turmas || !r.turmas.length) { app.log("conferência: listagem " + JSON.stringify(r)); return; }
    localStorage.setItem(LEITURA, JSON.stringify({ ano: new Date().getFullYear(), conta: contaAtual(), em: Date.now(),
      lista: r.turmas.map((t) => ({ turma: t.turma, componente: t.componente, semestre: t.semestre })) }));
    // Frequência e registro de aula: primeiro pelo JSON do SIAGE (segundos)
    etapa.n = 2; mostrarLeitura();
    const pelaApi = { presenca: new Set(), registro: new Set(), notas: new Set() };
    const tiposApi = tipos.filter((x) => x in pelaApi);
    if (tiposApi.length) {
      const f = await conferirDatasApi(r.turmas, tiposApi);
      if (f) for (const tipo of tiposApi) {
        pelaApi[tipo] = new Set(f.ok[tipo]);
        for (const [k, v] of Object.entries(f.mapa[tipo])) { const [turma, componente] = k.split("|"); c[tipo][chaveR({ turma, componente })] = v; }
      }
      c.em = Date.now();
      localStorage.setItem(CONFERIDO, JSON.stringify(c));
    }
    // Só o que não veio pelo JSON: turma por turma (a etapa 3 só aparece quando precisa)
    const faltam = r.turmas.filter((t) => tipos.some((x) => !(pelaApi[x] && pelaApi[x].has(t.turma + "|" + t.componente))));
    if (faltam.length) { etapa.n = 3; etapa.total = faltam.length; mostrarLeitura(); }
    let interrompida = false;
    for (const [i, t] of faltam.entries()) {
      etapa.turma = i + 1; mostrarLeitura();
      const precisa = tipos.filter((x) => !(pelaApi[x] && pelaApi[x].has(t.turma + "|" + t.componente)));
      if (pararConferencia) { app.log("conferência: parada pelo professor"); interrompida = true; break; }
      if (await ferramentaRodando()) { app.log("conferência: parei porque uma ferramenta começou a registrar"); interrompida = true; break; }
      if (!/\/listagem-turmas\/?$/.test(new URL(leitorWv.getURL()).pathname) && (await abrir(urlListagem())) !== "ok") continue;
      let achou = await rodar(ABRIR_TURMA(t));
      if (!achou) { await esperarMs(2000); if ((await abrir(urlListagem())) === "ok") achou = await rodar(ABRIR_TURMA(t)); }
      if (!achou) { app.log("conferência: não achei " + t.turma + " | " + t.componente); continue; }
      let id = "";
      for (let k = 0; k < 60 && !id; k++) { const m = leitorWv.getURL().match(/\/turma\/([0-9a-f-]{8,})/i); if (m) id = m[1]; else await esperarMs(250); }
      if (!id) { await abrir(urlListagem()); continue; }
      await esperarMs(1500);
      const base = `${urlListagem()}/turma/${id}/`, k = chaveR(t);
      if (precisa.includes("presenca") && (await abrir(base + "frequencia")) === "ok") { const f = await rodar(LER_DATAS); if (f && f.ultima) c.presenca[k] = f.ultima; }
      if (precisa.includes("registro") && (await abrir(base + "registro-aula")) === "ok") { const g = await rodar(LER_DATAS); if (g && g.ultima) c.registro[k] = g.ultima; }
      if (precisa.includes("notas") && (await abrir(base + "novo-registro-avaliacoes")) === "ok") {
        const n = await rodar(LER_NOTAS);
        const bim = n && n.bimestres ? Math.max(0, ...n.bimestres.filter((b) => b.lancado).map((b) => b.bim)) : 0;
        if (bim) c.notas[k] = bim;
      }
      c.em = Date.now();
      localStorage.setItem(CONFERIDO, JSON.stringify(c));
      mostrarLeitura();
      await abrir(urlListagem());
    }
    completo = !interrompida && !pararConferencia;
  } catch (e) {
    app.log("conferência falhou: " + (e && e.message));
  } finally {
    // Só marca como feita quando chegou ao fim; se parou, a janela volta no próximo acesso
    if (completo) { c.completo = 5; c.em = Date.now(); localStorage.setItem(CONFERIDO, JSON.stringify(c)); app.log("conferência do primeiro acesso: concluída"); }
    if (pararConferencia) adiada = true;
    conferindo = false; textoProgresso = ""; etapa.n = 0;
    if (leitorWv) { leitorWv.remove(); leitorWv = null; }
    mostrarLeitura();
  }
}

// ---------- Mostrar nos cartões (com os registros feitos pelo aplicativo) ----------
let textoProgresso = "";
let resumoAtual = {};
function progresso(txt) { textoProgresso = txt; mostrarLeitura(); }
const curta = (turma) => turma.replace(/\s*-\s*.*$/, "").replace(/ SÉRIE/i, "");
const hojeIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
// Mesma chave que o main.js usa para guardar os registros
const normR = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s*-\s.*$/, "").replace(/\s+/g, " ").trim().toLowerCase();
const chaveR = (t) => normR(t.turma) + "|" + normR(t.componente);
// Disciplina semestral fora do seu semestre não entra no "mais atrasada" (1º semestre termina em 23/07)
const ativa = (t) => !t.semestre || (t.semestre === 1 ? hojeIso() <= `${new Date().getFullYear()}-07-23` : hojeIso() >= `${new Date().getFullYear()}-07-24`);
const SEM_DADOS = { valor: "Nenhum dado disponível", det: "Aparece aqui depois do primeiro registro feito pelo aplicativo" };
// Registros do aplicativo + o que foi conferido no SIAGE: vale o mais novo
function mapaDe(id) {
  const mapa = { ...((resumoAtual[id] && resumoAtual[id].turmas) || {}) };
  const c = conferido();
  for (const [k, v] of Object.entries((c && c[id]) || {})) if (!mapa[k] || v > mapa[k]) mapa[k] = v;
  return mapa;
}
// 20/10 (professor): embaixo do cartão aparece só a data do último registro
function resumoDatas(lista, id) {
  const mapa = mapaDe(id);
  if (!Object.keys(mapa).length) return SEM_DADOS;
  return { valor: data(Object.values(mapa).sort().pop()), det: "" };
}
function resumoNotas(lista) {
  const mapa = mapaDe("notas");
  if (!Object.keys(mapa).length) return SEM_DADOS;
  const maior = Math.max(...Object.values(mapa).map(Number));
  const feitas = Object.values(mapa).filter((b) => Number(b) === maior).length;
  const faltam = lista.filter((t) => Number(mapa[chaveR(t)] || 0) < maior);
  return {
    valor: `${maior}º bimestre`,
    det: lista.length ? `${feitas} de ${lista.length} turmas lançadas` : `${feitas} turmas lançadas`,
    // a lista das que faltam aparece só ao passar o mouse
    dica: faltam.length ? "Faltam: " + faltam.map((t) => curta(t.turma) + " " + t.componente).join(", ") : "",
  };
}
function mostrarLeitura() {
  const l = leituraGuardada(), lista = l ? l.lista : [];
  const pôr = (el, r) => {
    $("info" + el).textContent = r.valor;
    $("det" + el).textContent = r.det;
    $("det" + el).title = r.dica || "";
    $("info" + el).parentElement.classList.toggle("tem", r !== SEM_DADOS);
  };
  pôr("Notas", resumoNotas(lista));
  pôr("Presenca", resumoDatas(lista, "presenca"));
  pôr("Registro", resumoDatas(lista, "registro"));
  for (const el of ["Notas", "Presenca", "Registro"]) $("info" + el).parentElement.classList.remove("lendo");
  const c = conferido();
  if (textoProgresso) $("leituraTxt").textContent = textoProgresso;
  else if (fase !== "ok" && !l) $("leituraTxt").textContent = "Os registros aparecem aqui depois que o aplicativo entrar no SIAGE.";
  else if (c && c.em) {
    const d = new Date(c.em), hoje = new Date().toDateString() === d.toDateString();
    $("leituraTxt").textContent = `Registros do aplicativo · conferido no SIAGE ${hoje ? "hoje" : "em " + d.toLocaleDateString("pt-BR")} às ${d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}.`;
  } else $("leituraTxt").textContent = "Dados dos registros feitos pelo aplicativo.";
  carregando.mostrar();
}

// ---------- Janela "Conferindo seus registros no SIAGE" (só no primeiro acesso desta conta) ----------
const carregando = {
  abrir() {}, fechar() {}, // a janela antiga de "Preparando" não existe mais
  mostrar() {
    const caixa = $("caixaCarregando");
    // Some quando há algo para o professor fazer: tela de login, aviso do SIAGE ou outra tela aberta
    const ver = conferindo && tela === "inicio" && $("telaLogin").hidden && $("avisoLogin").hidden && $("caixaSair").hidden;
    caixa.hidden = !ver;
    if (!ver) return;
    const passo = (n, estado, extra) => { $("passo" + n).className = estado; $("passo" + n + "x").textContent = extra || ""; };
    passo(1, etapa.n > 1 ? "feito" : "agora");
    passo(2, etapa.n > 2 ? "feito" : etapa.n === 2 ? "agora" : "");
    $("passo3").hidden = etapa.n !== 3;
    passo(3, etapa.n === 3 ? "agora" : "", etapa.n === 3 && etapa.total ? `turma ${etapa.turma} de ${etapa.total}` : "");
    $("barraCar").style.width = (etapa.n === 1 ? 8 : etapa.n === 2 ? 20 : 20 + Math.round((80 * etapa.turma) / (etapa.total || 1))) + "%";
    $("carFechar").textContent = pararConferencia ? "Parando…" : "Parar e conferir depois";
  },
};
$("carFechar").onclick = () => { pararConferencia = true; carregando.mostrar(); };
setInterval(() => carregando.mostrar(), 500);
// Enquanto lê, confere a cada 2 segundos: se uma ferramenta começou a registrar, a página escondida para na hora
setInterval(async () => {
  if ((lendo || conferindo) && leitorWv && (await ferramentaRodando())) { try { leitorWv.stop(); leitorWv.loadURL("about:blank"); } catch (e) {} }
}, 2000);

