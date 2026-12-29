// Motor da extensão de notas: roda dentro do SIAGE (professor.see.pb.gov.br).
// O trabalho fica salvo em chrome.storage, então continua mesmo se a página recarregar.
(() => {
  if (window.__siageNotasRunner) return;
  window.__siageNotasRunner = true;

  const norm = (s) => (s || "").toString().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
  const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
  const visivel = (el) => !!el && !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
  const q = (sel, raiz = document) => [...raiz.querySelectorAll(sel)];
  async function aguardar(fn, ms = 8000) {
    const fim = Date.now() + ms;
    while (Date.now() < fim) { const r = fn(); if (r) return r; await esperar(150); }
    return null;
  }
  const ID_PAINEL = "siage-notas-painel";

  const URL_LISTAGEM = location.origin + "/diario/minhas-turmas/listagem-turmas";
  const lerJob = async () => (await chrome.storage.local.get("job")).job;
  const gravarJob = (job) => chrome.storage.local.set({ job });
  async function lerSenha() {
    try { return (await chrome.storage.session.get("senha")).senha || ""; } catch (e) { return ""; }
  }

  // "2ª SÉRIE H" -> reconhece "2ª SÉRIE H", "2a serie h", "2º Série - H"...
  function reTurma(turma) {
    const m = norm(turma).match(/(\d+)\s*[ªaº°o]?\s*serie\s*-?\s*([a-z])\b/);
    if (!m) return new RegExp(norm(turma).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    return new RegExp(`(^|[^0-9])${m[1]}\\s*[ªaº°o]?\\s*serie\\s*-?\\s*${m[2]}([^a-z]|$)`);
  }
  const APELIDOS = { isc: "Inovação Social e Científica" };
  const nomeComponente = (c) => APELIDOS[norm(c)] || c;
  // "Práticas Integradoras I" não pode casar com "Práticas Integradoras II"
  const reComp = (comp) => new RegExp(`(^|[^a-z])${norm(comp).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z]|$)`);

  // ---------- Onde estamos ----------
  // Lista "Avaliações" da turma (tabela com 1º..4º Bimestre e o lápis "registrar")
  const naListaAvaliacoes = () => /\/turma\/[^/]+\/novo-registro-avaliacoes\/?$/.test(location.pathname) && !!document.querySelector("table#table tbody tr");
  // Tela "Registro de Avaliação e Notas" (caixinhas de nota de cada aluno)
  const naTelaNotas = () => !!document.querySelector("input[formcontrolname=notaUnidade1]");

  // Confere no cabeçalho (só aparece na lista de avaliações) se é a turma/componente certos
  function paginaDaTurma(grupo) {
    const h4 = q("h4").map((e) => norm(e.innerText || e.textContent)).join(" | ");
    const comp = q("strong").filter((s) => /componente curricular/.test(norm(s.textContent)))
      .map((s) => norm(s.parentElement.innerText || s.parentElement.textContent)).join(" | ");
    return reTurma(grupo.turma).test(h4) && reComp(nomeComponente(grupo.componente)).test(comp);
  }

  // ---------- Painel ----------
  let painel;
  function desenharPainel(job, atual) {
    if (!painel || !document.body.contains(painel)) {
      painel = document.createElement("div");
      painel.id = ID_PAINEL;
      painel.style.cssText = "position:fixed;left:16px;bottom:16px;z-index:2147483647;width:360px;max-height:60vh;overflow:auto;background:#fff;color:#1f2937;border:1px solid #d1d5db;border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,.2);font:13px system-ui,sans-serif;padding:12px";
      document.body.appendChild(painel);
    }
    const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
    const rodando = job.status === "rodando";
    // Situação de cada turma: finalizada (verde), em andamento (azul), com erro (vermelho), sem avaliação ou na fila (cinza)
    const atualGi = rodando ? job.grupos.findIndex((g) => g.estado === "pendente") : -1;
    const lendo = job.modo === "comparar" || job.modo === "montar";
    const ESTILO = {
      ok: { fundo: "#f0fdf4", borda: "#16a34a", cor: "#15803d", selo: "✔ Finalizada" },
      agora: { fundo: "#eff6ff", borda: "#2563eb", cor: "#1d4ed8", selo: lendo ? "● Lendo" : "● Lançando" },
      erro: { fundo: "#fef2f2", borda: "#dc2626", cor: "#b91c1c", selo: "✖ Com erro" },
      fora: { fundo: "#f9fafb", borda: "#9ca3af", cor: "#4b5563", selo: "– Sem avaliação" },
      fila: { fundo: "#fff", borda: "#d1d5db", cor: "#374151", selo: "Na fila" },
      parcial: { fundo: "#fff7ed", borda: "#ea580c", cor: "#c2410c", selo: "⚠ SÓ SALVO PARCIALMENTE", forte: true },
      bloqueado: { fundo: "#fef2f2", borda: "#dc2626", cor: "#b91c1c", selo: "✖ NADA SALVO", forte: true },
    };
    const sits = job.grupos.map((g, i) => g.estado === "pendente" ? (i === atualGi ? "agora" : "fila") : g.estado === "ok" && g.parcialAuto ? "parcial" : g.estado === "erro" && g.bloqueado ? "bloqueado" : ESTILO[g.estado] ? g.estado : "fila");
    const nFim = sits.filter((x) => x === "ok" || x === "fora" || x === "parcial").length;
    const nErro = sits.filter((x) => x === "erro" || x === "bloqueado").length;
    const nParcial = sits.filter((x) => x === "parcial").length;
    const total = job.grupos.length;
    const pct = total ? Math.round(((nFim + nErro) / total) * 100) : 0;
    const linhas = job.grupos.map((g, i) => {
      const e = ESTILO[sits[i]];
      const notas = g.alunos.reduce((n, a) => n + Object.values(a.notas || {}).filter((v) => v !== null).length, 0);
      // Contagem do cartão: notas lançadas (lançar) ou alunos lidos (comparar/montar)
      const conta = lendo
        ? (g.siage ? `<b style="color:#15803d">${g.siage.length}</b> aluno(s) lidos` : g.novo ? "" : `${(g.todos || g.alunos).length} aluno(s) na planilha`)
        : `<b style="color:#15803d">${g.rel ? g.rel.digitadas : g.estado === "ok" ? notas : 0}✔</b> de ${notas} nota(s)`;
      const selo = e.forte ? `<span style="float:right;font-size:11px;font-weight:700;color:#fff;background:${e.borda};border-radius:4px;padding:1px 5px">${e.selo}</span>`
        : `<span style="float:right;font-size:11px;font-weight:600;color:${e.cor};${sits[i] === "fila" ? "font-weight:400;color:#9ca3af;" : ""}">${e.selo}</span>`;
      return `<div style="margin-top:4px;padding:5px 7px;border-radius:6px;background:${e.fundo};${e.forte ? `border:2px solid ${e.borda}` : `border-left:3px solid ${e.borda}`}">${selo}<b style="color:${e.cor}">${esc(g.turma)} · ${esc(g.componente)}</b>${conta ? ": " + conta : ""}` +
        `<br><small style="color:#6b7280">${g.bimestre}º bimestre${lendo ? "" : ` · ${g.alunos.length} aluno(s) com nota`}</small>` +
        (g.msg && !/^\d+ nota\(s\) lançadas$/.test(g.msg) ? `<div style="font-size:12px;color:${e.forte ? e.cor : g.estado === "erro" ? "#b91c1c" : "#4b5563"};${e.forte ? "font-weight:600;" : ""}">${esc(g.msg)}</div>` : "") +
        (g.comparacao && !g.novo && g.comparacao.soSiage.length ? `<div style="font-size:12px;color:#92400e">No SIAGE e não na planilha: ${g.comparacao.soSiage.map(esc).join(", ")}</div>` : "") +
        (g.comparacao && g.comparacao.soPlanilha.length ? `<div style="font-size:12px;color:#b91c1c">Na planilha e não no SIAGE: ${g.comparacao.soPlanilha.map((a) => esc(a.nome) + (a.parecido ? ` (no SIAGE: ${esc(a.parecido)}?)` : "")).join(", ")}</div>` : "") +
        "</div>";
    }).join("");
    const contagem = total ? `<div style="font-size:12px;color:#15803d;font-weight:600;margin:6px 0 3px">Turmas finalizadas: ${nFim} de ${total}${nParcial ? `<span style="color:#c2410c"> · ${nParcial} só salva${nParcial === 1 ? "" : "s"} parcialmente</span>` : ""}${nErro ? `<span style="color:#b91c1c"> · ${nErro} com erro</span>` : ""}</div>
      <div style="height:6px;background:#e5e7eb;border-radius:3px;overflow:hidden;margin-bottom:4px"><div style="height:100%;width:${pct}%;background:#16a34a"></div></div>` : "";
    painel.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
      <b>${rodando ? ({ comparar: "Comparando alunos", montar: "Montando a planilha" }[job.modo] || "Lançando notas") : job.status === "concluido" ? "Concluído" : "Parado"}</b>
      <button type="button" id="siage-notas-botao" style="border:1px solid ${rodando ? "#b91c1c" : "#6b7280"};color:${rodando ? "#b91c1c" : "#374151"};background:#fff;border-radius:6px;padding:2px 8px;cursor:pointer">${rodando ? "Parar" : "Fechar"}</button></div>
      <div style="color:#1d4ed8;margin-bottom:6px">${esc(atual || "")}</div>${contagem}${linhas}`;
    painel.querySelector("#siage-notas-botao").onclick = async () => {
      if (rodando) { const j = await lerJob(); if (!j) { painel.remove(); return; } j.status = "parado"; await gravarJob(j); desenharPainel(j, "Parando depois da turma atual…"); }
      else painel.remove();
    };
  }

  // ---------- Abrir a turma (aba Registro de Avaliações) ----------
  async function acharNaListagem(grupo) {
    const rt = reTurma(grupo.turma);
    const chave = "siageNotasBusca:" + norm(grupo.turma) + "|" + norm(grupo.componente);
    // Espera a tabela de turmas carregar de verdade (linhas com a turma "Nª SÉRIE X"), não só o esqueleto da página
    const linhasDeTurma = () => q("tbody tr").filter((tr) => visivel(tr) && !tr.closest("#" + ID_PAINEL) && q("td", tr).some((td) => /\d\s*[ªaº°o]?\s*serie/.test(norm(td.textContent))));
    await aguardar(() => linhasDeTurma().length, 20000);
    await esperar(500);
    let paginas = +(sessionStorage.getItem(chave) || 0);
    if (!paginas) {
      const primeira = q(".ngx-pagination li a, .pagination li a, pagination-controls a").find((a) => norm(a.textContent).replace(/page/g, "").trim() === "1");
      sessionStorage.setItem(chave, "1");
      paginas = 1;
      if (primeira && !primeira.closest("li.current")) { primeira.click(); await esperar(1500); }
    }
    for (; paginas < 30; paginas++) {
      await aguardar(() => linhasDeTurma().length, 8000);
      const candidatos = q("tbody tr").filter((tr) => visivel(tr) && !tr.closest("#" + ID_PAINEL)).filter((tr) => {
        const celulas = q("td", tr).map((td) => norm(td.innerText || td.textContent));
        return celulas.some((c) => rt.test(c)) && celulas.some((c) => c === norm(nomeComponente(grupo.componente)));
      });
      if (candidatos.length) { sessionStorage.removeItem(chave); return candidatos[0]; }
      const proxima = q("li.pagination-next:not(.disabled) a, .pagination-next:not(.disabled) a, a[aria-label*='Next'], a[aria-label*='Próxima']").find(visivel);
      if (!proxima) { sessionStorage.removeItem(chave); return null; }
      sessionStorage.setItem(chave, String(paginas + 1));
      const antes = document.body.innerText.length;
      proxima.click();
      await aguardar(() => document.body.innerText.length !== antes, 4000);
      await esperar(800);
    }
    return null;
  }

  // ---------- Montar planilha: lê todas as turmas da Listagem de Turmas ----------
  function turmaCurta(texto) {
    const m = String(texto || "").toUpperCase().match(/(\d+)\s*[ªAº°O]?\s*S[ÉE]RIE\s*-?\s*([A-Z])\b/);
    return m ? `${m[1]}ª SÉRIE ${m[2]}` : String(texto || "").trim();
  }
  // Nome do professor na Listagem de Turmas: o título do quadro acima da tabela (só letras, para o nome do arquivo)
  function lerProfessor() {
    const limpar = (t) => (t || "").replace(/[\d.\/\\:*?"<>|_()\[\]-]+/g, " ").replace(/\s+/g, " ").trim();
    const pareceNome = (t) => t.split(" ").length >= 2 && t.length <= 60 && !/turma|frequ|avalia|registro|diario|listagem|inicio|sair|menu|escola/.test(norm(t));
    // Quadro do professor acima da tabela: <h4> com o nome, seguido de CPF / Matrícula / E-mail
    for (const h of q("app-listagem-escolas h4, .card-body h4, h4.font-weight-bold").filter(visivel)) {
      const t = limpar(h.innerText || h.textContent);
      if (pareceNome(t)) return t;
    }
    const abas = q("[role=tab], .nav-tabs .nav-link, .nav-tabs li, .p-tabview-nav li, .ui-tabview-nav li, .mat-tab-label, .mat-mdc-tab")
      .filter((el) => !el.closest("#" + ID_PAINEL) && visivel(el));
    const primeira = abas.length ? limpar(abas[0].innerText || abas[0].textContent) : "";
    if (pareceNome(primeira)) return primeira;
    for (const el of q("[class*='user-name'], [class*='username'], [class*='nome-usuario'], [class*='usuario'], [class*='profile'] span").filter(visivel)) {
      const t = limpar(el.innerText || el.textContent);
      if (pareceNome(t)) return t;
    }
    return "";
  }

  async function listarTurmas(job) {
    const doJson = await turmasPeloJson();
    if (doJson) { if (!doJson.professor && /\/listagem-turmas\/?$/.test(location.pathname)) doJson.professor = lerProfessor(); return doJson; }
    if (!/\/listagem-turmas\/?$/.test(location.pathname)) { location.href = URL_LISTAGEM; return "navegando"; }
    desenharPainel(job, "Lendo a Listagem de Turmas…");
    await aguardar(() => q("tbody tr").some(visivel), 15000);
    const primeira = q(".ngx-pagination li a, .pagination li a, pagination-controls a").find((a) => norm(a.textContent).replace(/page/g, "").trim() === "1");
    if (primeira && !primeira.closest("li.current")) { primeira.click(); await esperar(1500); }
    const achadas = [];
    achadas.professor = lerProfessor();
    for (let pag = 0; pag < 40; pag++) {
      await aguardar(() => q("tbody tr").some(visivel), 8000);
      const tabela = q("table").find((t) => !t.closest("#" + ID_PAINEL) && q("th", t).some((th) => /^turma$/.test(norm(th.textContent))));
      if (!tabela) break;
      const ths = q("thead th", tabela).map((th) => norm(th.textContent));
      const iTurma = ths.findIndex((t) => t === "turma"), iComp = ths.findIndex((t) => /componente/.test(t));
      for (const tr of q("tbody tr", tabela).filter(visivel)) {
        const tds = q("td", tr).map((td) => (td.innerText || td.textContent || "").replace(/\s+/g, " ").trim());
        const turma = turmaCurta(tds[iTurma]), componente = tds[iComp] || "";
        if (turma && componente) achadas.push({ turma, componente });
      }
      const proxima = q("li.pagination-next:not(.disabled) a, .pagination-next:not(.disabled) a, a[aria-label*='Next'], a[aria-label*='Próxima']").find(visivel);
      if (!proxima) break;
      const antes = q("tbody tr", tabela).map((tr) => tr.textContent).join("|");
      proxima.click();
      await aguardar(() => q("tbody tr", tabela).map((tr) => tr.textContent).join("|") !== antes, 6000);
      await esperar(600);
    }
    return achadas;
  }

  async function abrirTurma(job, gi) {
    const grupo = job.grupos[gi];
    if (grupo.editarUrl && location.href === grupo.editarUrl) return "ok";
    if (naListaAvaliacoes() && paginaDaTurma(grupo)) { grupo.reaberturas = 0; return "ok"; } // abriu certo: zera as novas tentativas
    const chaveAbrindo = "siageNotasAbrindo:" + norm(grupo.turma) + "|" + norm(grupo.componente);
    const idNaUrl = (location.pathname.match(/\/turma\/([0-9a-f-]{8,})/i) || [])[1];
    if (idNaUrl && !grupo.turmaId && sessionStorage.getItem(chaveAbrindo)) {
      // Voltou de um clique em "Visualizar" que recarregou a página
      grupo.turmaId = idNaUrl;
      sessionStorage.removeItem(chaveAbrindo);
      await gravarJob(job);
    }
    if (grupo.turmaId) {
      const alvo = `${URL_LISTAGEM}/turma/${grupo.turmaId}/novo-registro-avaliacoes`;
      if (location.href !== alvo) { location.href = alvo; return "navegando"; }
      await aguardar(() => naListaAvaliacoes() && paginaDaTurma(grupo), 15000);
      return paginaDaTurma(grupo) ? "ok" : await reabrirPelaListagem(job, grupo);
    }
    if (!/\/listagem-turmas\/?$/.test(location.pathname)) { location.href = URL_LISTAGEM; return "navegando"; }
    const linha = await acharNaListagem(grupo);
    if (!linha) return "nao-achou";
    const link = linha.querySelector("#btn-visualizar, button[title=Visualizar]") || q("a[href*='/turma/']", linha)[0] || q("button, a", linha)[0] || linha;
    sessionStorage.setItem(chaveAbrindo, "1");
    link.click();
    const id = await aguardar(() => (location.pathname.match(/\/turma\/([0-9a-f-]{8,})/i) || [])[1], 10000);
    if (!id) return "nao-abriu";
    grupo.turmaId = id;
    sessionStorage.removeItem(chaveAbrindo);
    await gravarJob(job);
    const aba = await aguardar(() => q("a#novo-registro-avaliacoes, a.nav-link").find((a) => visivel(a) && /registro de avaliac/.test(norm(a.textContent))), 8000);
    if (aba) aba.click(); else { location.href = `${URL_LISTAGEM}/turma/${id}/novo-registro-avaliacoes`; return "navegando"; }
    await aguardar(() => naListaAvaliacoes() && paginaDaTurma(grupo), 15000);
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

  // ---------- Leitura rápida pelo JSON do SIAGE (só dentro do aplicativo SIAGE Professor) ----------
  // O aplicativo entrega a identificação que a própria página do SIAGE usa (window.__ponte.api). No Chrome não existe:
  // aí tudo continua como antes, abrindo página por página. Só LÊ; nada é enviado ao SIAGE por aqui.
  const API_SIAGE = "https://api.esaber-professor.see.pb.gov.br/api/";
  let apiId = null, chavesAlunos = null;
  async function identificacaoApi() {
    const P = window.__ponte;
    if (!P || typeof P.api !== "function") return null;
    for (let i = 0; i < 20; i++) {
      const a = await P.api().catch(() => null);
      if (a && a.autorizacao && a.ano && a.matricula) return (apiId = a);
      await esperar(500);
    }
    return null;
  }
  async function getApi(caminho) {
    try { const r = await fetch(API_SIAGE + caminho, { headers: { Authorization: apiId.autorizacao } }); return r.ok ? await r.json() : null; } catch (e) { return null; }
  }
  const listaJson = (b) => Array.isArray(b) ? b : b && typeof b === "object" ? (Array.isArray(b.data) ? b.data : b.data && typeof b.data === "object" ? listaJson(b.data) : b.items || b.itens || b.content || []) : [];
  const nomeDe = (v) => (v && typeof v === "object" ? v.nome || v.descricao || "" : v || "");
  // Turmas: data.turmas = { pageCount, data: [{ formacaoTurmaId, nomeTurma, componenteCurricular, componenteCurricularLocalId, … }] }
  async function turmasPeloJson() {
    if (!(await identificacaoApi())) return null;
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
    const achadas = itens.map((it) => ({ turma: turmaCurta(it.nomeTurma || it.turma), componente: String(nomeDe(it.componenteCurricular)).trim(), tId: it.formacaoTurmaId, cId: it.componenteCurricularLocalId }))
      .filter((a) => a.turma && a.componente && a.tId && a.cId);
    if (!achadas.length) return null;
    const prof = b1.data.professor;
    achadas.professor = String(nomeDe(prof) || "").replace(/[\d.\/\\:*?"<>|_()\[\]-]+/g, " ").replace(/\s+/g, " ").trim();
    achadas.json = true;
    return achadas;
  }
  function listaFunda(b) {
    const fila = [b];
    for (let n = 0; fila.length && n < 200; n++) {
      const o = fila.shift();
      if (Array.isArray(o)) { if (o.length && o[0] && typeof o[0] === "object" && !Array.isArray(o[0])) return o; o.forEach((x) => x && typeof x === "object" && fila.push(x)); }
      else if (o && typeof o === "object") Object.values(o).forEach((v) => v && typeof v === "object" && fila.push(v));
    }
    return [];
  }
  // Alunos de uma turma e se o bimestre tem avaliação. null = não deu, usa a página.
  async function alunosPeloJson(job, grupo) {
    if (!grupo.tId || !grupo.cId || !(apiId || (await identificacaoApi()))) return null;
    const av = await getApi(`registroavaliacao?ProfissionalMatriculaId=${apiId.matricula}&FormacaoTurmaId=${grupo.tId}&componenteCurricularId=${grupo.cId}`);
    const dado = av && av.data && av.data.dado;
    if (!Array.isArray(dado)) return null;
    const doBim = dado.find((x) => /somativa/.test(norm(x.tipo)) && parseInt(String(x.periodo || ""), 10) === Number(grupo.bimestre));
    let bimestres = null;
    if (job.unica) {
      // Planilha única: todos os bimestres que têm avaliação somativa (semestral: só 1º-2º ou 3º-4º)
      bimestres = [...new Set(dado.filter((x) => /somativa/.test(norm(x.tipo)) && !/nao se aplica|sem avaliac|inexistent|nao possui/.test(norm(x.situacao)))
        .map((x) => parseInt(String(x.periodo || ""), 10)).filter((n) => n >= 1 && n <= 4))].sort();
      if (!bimestres.length) return { semAvaliacao: true };
    } else if (job.modo === "montar" && (!doBim || /nao se aplica|sem avaliac|inexistent|nao possui/.test(norm(doBim.situacao)))) return { semAvaliacao: true };
    const b = await getApi(`formacao-turma-aluno/professor/turmas/${grupo.tId}/alunos?componenteCurricularId=${grupo.cId}&profissionalMatriculaId=${apiId.matricula}`);
    const itens = listaFunda(b); // 21/10: a lista não vem em data/items
    if (!chavesAlunos && itens[0]) chavesAlunos = Object.keys(itens[0]).slice(0, 40); // fica no trabalho, para conferir o formato (sem nomes)
    const nomeAluno = (it) => {
      for (const k of ["nome", "nomeAluno", "nomeEstudante", "alunoNome", "estudanteNome", "nomeCompleto"]) if (typeof it[k] === "string" && it[k].trim()) return it[k];
      for (const k of ["aluno", "estudante", "pessoa"]) if (it[k] && typeof it[k] === "object" && typeof it[k].nome === "string") return it[k].nome;
      const k = Object.keys(it).find((c) => /nome/i.test(c) && typeof it[c] === "string" && !/escola|turma|componente|mae|pai|social/i.test(c));
      return k ? it[k] : "";
    };
    const nomes = itens.map(nomeAluno).map((t) => String(t).replace(/\s+/g, " ").trim()).filter(Boolean);
    if (!nomes.length) return null;
    return { bimestres, comparacao: window.Planilha.compararAlunos(nomes, grupo.todos || grupo.alunos.map((a) => a.nome)), totalSiage: nomes.length, siage: nomes };
  }

  // ---------- Lançar notas pelo JSON (só dentro do aplicativo) ----------
  // Lê a avaliação do bimestre e as notas que já estão no SIAGE, junta com as da planilha e envia a turma inteira
  // (PUT registroavaliacao, como o botão "Lançar notas" faz). Depois lê de volta para conferir.
  // Corrigir lançadas, salvar parcialmente e recuperação global continuam pela página.
  let turmasCache = null;
  async function idsNotas(grupo) {
    if (!turmasCache) turmasCache = await turmasPeloJson().catch(() => null);
    if (!turmasCache) return null;
    const comp = reComp(nomeComponente(grupo.componente));
    let achou = turmasCache.filter((a) => reTurma(grupo.turma).test(norm(a.turma)) && comp.test(norm(a.componente)));
    if (achou.length > 1) achou = achou.filter((a) => norm(a.componente) === norm(nomeComponente(grupo.componente)));
    const ids = [...new Set(achou.map((a) => a.tId + "|" + a.cId))];
    return ids.length === 1 ? achou[0] : null;
  }
  async function pedirApi(caminho, metodo, corpo) {
    try {
      const r = await fetch(API_SIAGE + caminho, { method: metodo, headers: { Authorization: apiId.autorizacao, "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
      let b = null; try { b = await r.json(); } catch (e) {}
      return { s: r.status, b };
    } catch (e) { return { s: 0, b: null }; }
  }
  const textoDoSiage = (b) => { const m = b && (b.message || b.mensagem || b.erro || b.error || (Array.isArray(b.errors) && b.errors.join(" ")) || (b.data && typeof b.data === "string" && b.data)); return m ? String(m).slice(0, 160) : ""; };
  const CAMPOS = ["notaUnidade1", "notaUnidade2", "notaUnidade3", "notaRecuperacaoReposicaoUnidade1", "notaRecuperacaoReposicaoUnidade2", "notaRecuperacaoReposicaoUnidade3", "notaRecuperacaoGlobal"];
  const campoJson = (fc) => (fc === "notaGlobal" ? "notaRecuperacaoGlobal" : fc);
  const comNotas = (o, nivel = 0) => { if (!o || typeof o !== "object" || nivel > 3) return null; if ("notaUnidade1" in o) return o; for (const v of Object.values(o)) { const r = comNotas(v, nivel + 1); if (r) return r; } return null; };
  const nomeDoItem = (it) => {
    for (const k of ["nome", "nomeAluno", "nomeEstudante", "alunoNome", "estudanteNome", "nomeCompleto"]) if (typeof it[k] === "string" && it[k].trim()) return it[k];
    for (const k of ["aluno", "estudante", "pessoa", "formacaoTurmaAluno"]) if (it[k] && typeof it[k] === "object") { const n = nomeDoItem(it[k]); if (n) return n; }
    const k = Object.keys(it).find((c) => /nome/i.test(c) && typeof it[c] === "string" && !/escola|turma|componente|mae|pai|social/i.test(c));
    return k ? it[k] : "";
  };
  const idAlunoDoItem = (it) => it.formacaoTurmaAlunoId || (it.formacaoTurmaAluno && it.formacaoTurmaAluno.id) || "";
  const umaCasa = (n) => (n === null || n === undefined || n === "" || isNaN(Number(n)) ? null : Number(n).toFixed(1));
  // Média como a tela mostra: cada unidade vale a maior entre a nota e a recuperação/reposição
  function media(n) {
    const u = [1, 2, 3].map((i) => { const a = n["notaUnidade" + i], r = n["notaRecuperacaoReposicaoUnidade" + i]; const v = [a, r].filter((x) => x !== null).map(Number); return v.length ? Math.max(...v) : null; });
    const tem = u.filter((x) => x !== null); // visto em 21/10: só a 1ª unidade 9,0 → média 9,0 (média das unidades preenchidas)
    if (!tem.length) return null;
    return (Math.round((tem.reduce((a, b) => a + b, 0) / tem.length) * 10) / 10).toFixed(1);
  }
  // Devolve o mesmo formato de lancarTurma, ou { pagina, msg } quando a turma deve ir pela página
  async function lancarPeloJson(job, grupo) {
    // 09/12 (professor): voltar a preencher pela tela, nota a nota, em todas as turmas (sem envio pelo JSON)
    return { pagina: true };
    if (job.parcial || job.teste) return { pagina: true };
    if (grupo.alunos.some((a) => a.notas && a.notas.notaGlobal !== undefined && a.notas.notaGlobal !== null)) return { pagina: true, msg: "recuperação global" };
    const ids = await idsNotas(grupo);
    if (!ids) return { pagina: true, msg: "turma não achada no JSON" };
    const av = await getApi(`registroavaliacao?ProfissionalMatriculaId=${apiId.matricula}&FormacaoTurmaId=${ids.tId}&componenteCurricularId=${ids.cId}`);
    const dado = av && av.data && av.data.dado;
    if (!Array.isArray(dado)) return { pagina: true, msg: "avaliações não lidas" };
    const doBim = dado.find((x) => /somativa/.test(norm(x.tipo)) && parseInt(String(x.periodo || ""), 10) === Number(grupo.bimestre));
    if (!doBim) return { erro: `não achei o ${grupo.bimestre}º Bimestre na lista de avaliações` };
    // 28/10: no aplicativo "Corrigir notas já lançadas" fica sempre ligado: turma já lançada é corrigida pela página
    if (/lancad/.test(norm(doBim.situacao)) && !/pendente|nao lanc/.test(norm(doBim.situacao))) return job.editarLancadas ? { pagina: true, msg: "já lançada: corrigida pela página" } : { jaLancada: true };
    // 02/12: o SIAGE só deixa "Lançar notas" quando os bimestres anteriores estão lançados; senão vai pela página (Salvar Parcialmente)
    const anteriorAberto = dado.some((x) => /somativa/.test(norm(x.tipo)) && parseInt(String(x.periodo || ""), 10) < Number(grupo.bimestre) && !(/lancad/.test(norm(x.situacao)) && !/pendente|nao lanc/.test(norm(x.situacao))));
    if (anteriorAberto) return { pagina: true, msg: "bimestres anteriores ainda sem lançar" };
    if (!job.jsonAvaliacaoChaves) job.jsonAvaliacaoChaves = Object.keys(doBim).slice(0, 40);
    // 21/10: o "id" da linha não é o da avaliação (PUT com ele deu 400); o da tela /registrar/<id> é outro campo
    const chaveAv = Object.keys(doBim).find((k) => /^(registroAvaliacaoId|idRegistroAvaliacao|registroAvaliacao)$/i.test(k) && typeof doBim[k] === "string");
    const avId = chaveAv ? doBim[chaveAv] : doBim.id;
    if (!avId) return { pagina: true, msg: "avaliação sem código" };
    const periodo = `PERIODO_${grupo.bimestre}`;
    const lidas = await getApi(`registroavaliacao/aluno/notas?registroAvaliacaoId=${avId}&periodo=${periodo}`);
    const itens = listaJson(lidas);
    if (itens[0] && !job.jsonNotasChaves) job.jsonNotasChaves = Object.keys(itens[0]).slice(0, 40);
    let alunos = itens.map((it) => ({ id: idAlunoDoItem(it), nome: String(nomeDoItem(it)).replace(/\s+/g, " ").trim(), notas: comNotas(it), it }));
    if (!alunos.length || alunos.some((a) => !a.id)) return { pagina: true, msg: "formato das notas desconhecido" };
    if (alunos.some((a) => !a.nome)) {
      // nomes pela lista de alunos da turma
      const b = await getApi(`formacao-turma-aluno/professor/turmas/${ids.tId}/alunos?componenteCurricularId=${ids.cId}&profissionalMatriculaId=${apiId.matricula}`);
      const mapa = new Map(listaFunda(b).map((x) => [x.formacaoTurmaAlunoId || x.id, String(nomeDoItem(x)).replace(/\s+/g, " ").trim()]));
      alunos.forEach((a) => { if (!a.nome) a.nome = mapa.get(a.id) || ""; });
      if (alunos.some((a) => !a.nome)) return { pagina: true, msg: "nomes dos alunos não lidos" };
    }
    // Mesmas regras de nome da página: quase igual lança no aluno do SIAGE; parecido demais bloqueia a turma; sem parecido é pulado
    const porNome = new Map(alunos.map((a) => [norm(a.nome), a]));
    const comp = window.Planilha.compararAlunos(alunos.map((a) => a.nome), grupo.todos || grupo.alunos.map((a) => a.nome));
    const alvos = comp.soPlanilha.filter((a) => a.certo).map((a) => norm(a.parecido));
    comp.soPlanilha.forEach((a) => { if (a.certo && alvos.filter((x) => x === norm(a.parecido)).length === 1) porNome.set(norm(a.nome), porNome.get(norm(a.parecido))); });
    const corrigidos = comp.soPlanilha.filter((a) => a.certo && porNome.get(norm(a.nome)) && grupo.alunos.some((x) => norm(x.nome) === norm(a.nome))).map((a) => `${a.nome} → ${a.parecido}`);
    const faltando = grupo.alunos.filter((a) => !porNome.get(norm(a.nome))).map((a) => a.nome);
    const parecidos = faltando.map((n) => comp.soPlanilha.find((a) => window.Planilha.norm(a.nome) === window.Planilha.norm(n))).filter((a) => a && a.parecido);
    const pulados = faltando.filter((n) => !parecidos.some((a) => a.nome === n));
    if (parecidos.length) return { erro: `nome(s) parecido(s), mas não o bastante para lançar sozinho: ${parecidos.map((a) => `${a.nome} (no SIAGE: ${a.parecido}?)`).join(", ")}. Nada foi salvo nesta turma.`,
      detalhes: parecidos.map((a) => ({ aluno: a.nome, problema: `nome parecido com "${a.parecido}" no SIAGE, mas não o bastante para lançar` })) };
    // Notas de cada aluno: as que já estão no SIAGE + as da planilha
    const final = new Map(alunos.map((a) => [a.id, Object.fromEntries(CAMPOS.map((c) => [c, a.notas ? umaCasa(a.notas[c]) : null]))]));
    const comNota = new Set(), mexidos = new Set();
    let digitadas = 0, apagadas = 0;
    for (const al of grupo.alunos) {
      const s = porNome.get(norm(al.nome));
      if (!s) continue;
      for (const [fc, nota] of Object.entries(al.notas || {})) {
        const f = final.get(s.id), c = campoJson(fc);
        if (nota === null) {
          // 09/12: em branco na planilha = em branco no SIAGE
          if (f[c] !== null) { f[c] = null; apagadas++; mexidos.add(s.id); }
          continue;
        }
        f[c] = umaCasa(nota); digitadas++; comNota.add(s.id); mexidos.add(s.id);
      }
    }
    const notas = alunos.map((a) => {
      const n = final.get(a.id);
      const notaId = a.notas && a.notas !== a.it ? a.notas.id || null : a.it.id && a.it.id !== a.id ? a.it.id : null;
      return { id: notaId, formacaoTurmaAlunoId: a.id, ...n, notaMedia: media(n) };
    });
    const senha = await lerSenha();
    if (!senha) return { erro: "o SIAGE pediu a senha; digite-a na extensão", parar: true };
    const v = await pedirApi("usuario/validar-senha", "POST", { password: senha });
    if (v.s !== 200) return { pagina: true, msg: `validar senha (${v.s}) ${textoDoSiage(v.b)}` };
    // Mesmo corpo que a tela manda ao clicar em "Lançar notas" (visto em 21/10)
    const r = await pedirApi("registroavaliacao", "PUT", { id: avId, notas, metodologias: [], atitudes: [], isRegistrarNota: true,
      isPeriodo4: Number(grupo.bimestre) === 4, profissionalMatriculaId: apiId.matricula, recalcularMedia: true });
    if (!(r.s === 200 || r.s === 201 || r.s === 204)) return { pagina: true, msg: `notas (${r.s}) ${textoDoSiage(r.b)}` };
    // Confere lendo de volta
    const volta = listaJson(await getApi(`registroavaliacao/aluno/notas?registroAvaliacaoId=${avId}&periodo=${periodo}`));
    const errados = [];
    for (const it of volta) {
      const id = idAlunoDoItem(it), n = comNotas(it), f = final.get(id);
      if (!n || !f || !mexidos.has(id)) continue;
      if (CAMPOS.some((c) => (f[c] !== null ? Number(n[c]) !== Number(f[c]) : umaCasa(n[c]) !== null))) errados.push(alunos.find((a) => a.id === id).nome);
    }
    if (errados.length) return { erro: `o SIAGE respondeu ok, mas as notas não ficaram iguais para: ${errados.join(", ")}`, detalhes: errados.map((n) => ({ aluno: n, problema: "nota não conferiu depois do envio" })) };
    const semNota = alunos.filter((a) => !comNota.has(a.id)).map((a) => a.nome);
    return { ok: true, json: true, digitadas, apagadas, pulados, corrigidos, semNota };
  }

  // Turmas já lançadas em vezes anteriores (por ano + bimestre + turma + componente): não precisam ser abertas de novo.
  // "Conferir todas as turmas no SIAGE" (job.conferirTudo) abre todas mesmo assim.
  const chaveMemoria = (g) => `${new Date().getFullYear()}|${g.bimestre}|${norm(g.turma)}|${norm(nomeComponente(g.componente))}`;
  const lerMemoria = async () => (await chrome.storage.local.get("notasLancadas")).notasLancadas || {};
  async function lembrar(g) {
    const m = await lerMemoria();
    m[chaveMemoria(g)] = Date.now();
    await chrome.storage.local.set({ notasLancadas: m });
  }

  // Linha "Somativas e Recuperações/Reposições · Nº Bimestre" da lista de avaliações
  function linhaDoBimestre(bimestre) {
    const re = new RegExp(`^${bimestre}\\s*[ºo°]?\\s*(bimestre|periodo)`);
    return q("table#table tbody tr").map((tr) => {
      const c = q("td", tr).map((td) => norm(td.innerText || td.textContent));
      return { tr, tipo: c[0] || "", periodo: c[1] || "", situacao: c[2] || "" };
    }).find((l) => /somativa/.test(l.tipo) && re.test(l.periodo));
  }

  // ---------- Digitar as notas ----------
  const setarValor = (input, v) => {
    input.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, v);
    for (const t of ["input", "keyup", "change"]) input.dispatchEvent(new Event(t, { bubbles: true }));
    input.dispatchEvent(new Event("blur", { bubbles: true }));
    input.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  };
  const numero = (s) => { const n = Number(String(s || "").trim().replace(",", ".")); return String(s || "").trim() === "" || isNaN(n) ? null : n; };

  async function digitarNota(input, nota) {
    // O SIAGE pode querer vírgula ou ponto: tenta "7,5", depois "7.5", e confere o que ficou na caixinha
    const um = nota.toFixed(1); // uma casa decimal: 9,0 · 8,7
    const formas = [um.replace(".", ","), um, String(nota)];
    for (const f of formas) {
      setarValor(input, f);
      await esperar(120);
      const ficou = numero(input.value);
      if (ficou !== null && Math.abs(ficou - nota) < 0.001) return true;
    }
    return false;
  }

  async function preencher(grupo) {
    const linhas = q("tbody tr").filter((tr) => tr.querySelector("input[formcontrolname=notaUnidade1]"));
    const porNome = new Map(linhas.map((tr) => [norm(tr.querySelector("td").innerText || tr.querySelector("td").textContent), tr]));
    // Nome quase igual ao do SIAGE (diferença de 1-2 letras ou faltando um sobrenome): lança no aluno do SIAGE mesmo assim
    const nomesSiage = linhas.map((tr) => (tr.querySelector("td").innerText || tr.querySelector("td").textContent).trim());
    const comp = window.Planilha.compararAlunos(nomesSiage, grupo.todos || grupo.alunos.map((a) => a.nome));
    const alvos = comp.soPlanilha.filter((a) => a.certo).map((a) => norm(a.parecido));
    comp.soPlanilha.forEach((a) => {
      if (a.certo && alvos.filter((x) => x === norm(a.parecido)).length === 1) porNome.set(norm(a.nome), porNome.get(norm(a.parecido)));
    });
    const corrigidos = comp.soPlanilha.filter((a) => a.certo && porNome.get(norm(a.nome)) && grupo.alunos.some((x) => norm(x.nome) === norm(a.nome)))
      .map((a) => `${a.nome} → ${a.parecido}`);
    const faltando = [], falhas = [], falhasDet = [];
    const comNota = new Set(); // linhas do SIAGE que receberam pelo menos uma nota
    let digitadas = 0, apagadas = 0;
    for (const aluno of grupo.alunos) {
      const tr = porNome.get(norm(aluno.nome));
      if (!tr) { faltando.push(aluno.nome); continue; }
      for (const [fc, nota] of Object.entries(aluno.notas)) {
        const input = tr.querySelector(`input[formcontrolname=${fc}]`);
        if (nota === null) {
          // 09/12 (professor): em branco na planilha = em branco no SIAGE; apaga a nota que estiver na caixinha
          if (!input || String(input.value || "").trim() === "") continue;
          if (input.disabled || input.readOnly) { falhas.push(`${aluno.nome}: campo bloqueado (não deu para apagar)`); falhasDet.push({ aluno: aluno.nome, problema: "campo de nota bloqueado no SIAGE: não deu para apagar" }); continue; }
          setarValor(input, "");
          await esperar(120);
          if (String(input.value || "").trim() === "") apagadas++;
          else { falhas.push(`${aluno.nome}: o SIAGE não deixou apagar a nota ${input.value}`); falhasDet.push({ aluno: aluno.nome, problema: `o SIAGE não deixou apagar a nota ${input.value}` }); }
          continue;
        }
        if (!input || input.disabled || input.readOnly) { falhas.push(`${aluno.nome}: campo bloqueado`); falhasDet.push({ aluno: aluno.nome, problema: "campo de nota bloqueado no SIAGE" }); continue; }
        if (await digitarNota(input, nota)) { digitadas++; comNota.add(tr); }
        else {
          falhas.push(`${aluno.nome}: o SIAGE não aceitou ${String(nota).replace(".", ",")} (ficou "${input.value}")`);
          falhasDet.push({ aluno: aluno.nome, problema: `o SIAGE não aceitou a nota ${String(nota).replace(".", ",")}` });
        }
      }
    }
    const semNota = linhas.filter((tr) => !comNota.has(tr)).map((tr) => (tr.querySelector("td").innerText || tr.querySelector("td").textContent).trim());
    return { faltando, falhas, falhasDet, digitadas, apagadas, corrigidos, semNota, totalSiage: linhas.length };
  }

  // ---------- Depois de clicar em Lançar/Salvar ----------
  function avisoNaTela() {
    return q(".swal2-popup .swal2-title, .swal2-popup .swal2-html-container, .swal2-popup .swal2-content, .toast-message, .toast-body, .ui-toast-detail, .ui-toast-summary, .p-toast-detail")
      .filter(visivel).map((e) => e.textContent.trim()).filter(Boolean).join(" ").slice(0, 200);
  }
  function tipoDoAviso(texto) {
    const t = norm(texto);
    if ((/senha/.test(t) && /incorret|invalid|errad|nao confere|nao corresponde/.test(t)) || /credenc/.test(t)) return "senha";
    if (/deseja|tem certeza|confirma|atencao|apos o lancamento|nao sera possivel/.test(t) && q(".swal2-confirm, .swal2-cancel").some(visivel) && !/sucesso/.test(t)) return "pergunta";
    if (/sucesso|salv[oa]s? com|lancad[oa]s? com|realizad[oa] com|registrad[oa]s? com/.test(t)) return "sucesso";
    return "falha";
  }
  const fecharAviso = () => { const b = q(".swal2-confirm, .swal2-close").find(visivel); if (b) b.click(); };
  const ESPERA_MAXIMA = 180000; // o SIAGE pode passar minutos carregando

  async function confirmarEnvio(senha, parcial) {
    let senhaUsada = false;
    const fim = Date.now() + ESPERA_MAXIMA;
    while (Date.now() < fim) {
      if (!parcial && naListaAvaliacoes()) return { ok: true };
      const campoSenha = q("input[type=password]").find(visivel);
      if (campoSenha && !senhaUsada) {
        if (!senha) return { ok: false, msg: "o SIAGE pediu a senha; digite-a na extensão e clique em Continuar", parar: true };
        setarValor(campoSenha, senha);
        senhaUsada = true;
        await esperar(300);
        let caixa = campoSenha.closest(".modal-content, .modal, .ui-dialog, .p-dialog, .swal2-popup, [role=dialog], mat-dialog-container") || campoSenha.parentElement;
        const ok = q("button, input[type=submit], .swal2-confirm", caixa).filter((b) => visivel(b) && !b.disabled)
          .find((b) => /^(confirmar|salvar|ok|enviar|assinar|lancar|continuar|sim)/.test(norm(b.textContent || b.value)));
        if (ok) ok.click(); else campoSenha.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Enter", keyCode: 13 }));
        await esperar(1000);
        continue;
      }
      const aviso = avisoNaTela();
      if (aviso) {
        const tipo = tipoDoAviso(aviso);
        if (tipo === "senha") return { ok: false, msg: "senha não aceita: " + aviso, parar: true };
        if (tipo === "pergunta") { q(".swal2-confirm").find(visivel).click(); await esperar(1000); continue; }
        fecharAviso();
        // "Operação realizada com sucesso": já pode ir para a próxima turma (ela é aberta pelo endereço)
        if (tipo === "sucesso") return { ok: true };
        await esperar(800);
        // Falha de conexão/servidor: vale repetir. Qualquer outro aviso (ex.: falta preencher notas): para nesta turma.
        const repetir = /falha na operacao|an error occurred|sending the request|erro interno|tente novamente|indisponi|timeout|tempo esgotado|servidor/.test(norm(aviso));
        return { ok: false, travou: repetir, msg: "o SIAGE respondeu: " + aviso };
      }
      // Erro de validação embaixo das caixinhas, sem janela
      const validacao = q(".invalid-feedback, .text-danger, .ui-message-error, .p-error").filter(visivel).map((e) => e.textContent.trim()).filter(Boolean);
      if (validacao.length && Date.now() > fim - ESPERA_MAXIMA + 5000) return { ok: false, msg: "o SIAGE não aceitou: " + validacao.slice(0, 3).join("; ") };
      await esperar(400);
    }
    return { ok: false, travou: true, msg: "o SIAGE não respondeu" };
  }

  // ---------- Só comparar os alunos (não digita nada) ----------
  function nomesNaTela() {
    const daTelaDeNotas = q("tbody tr").filter((tr) => tr.querySelector("input[formcontrolname=notaUnidade1]"));
    const linhas = daTelaDeNotas.length ? daTelaDeNotas : q("table:not(#table) tbody tr").filter((tr) => !tr.closest("#" + ID_PAINEL));
    // Tira a linha de aviso da tabela vazia ("Nenhum registro encontrado.", "Carregando…"): com internet lenta ela aparece antes dos alunos
    return linhas.filter((tr) => !tr.querySelector("td[colspan]"))
      .map((tr) => (tr.querySelector("td") || {}).textContent || "").map((t) => t.trim())
      .filter((t) => t && !/^(nenhum|carregando|aguarde|sem registro|nao ha|nao foram)/.test(norm(t)));
  }
  // Espera a lista de alunos parar de crescer (internet lenta: os nomes chegam aos poucos)
  async function listaEstavel() {
    let antes = -1, iguais = 0;
    const fim = Date.now() + 20000;
    while (Date.now() < fim && iguais < 4) {
      await esperar(500);
      const n = nomesNaTela().length;
      iguais = n === antes ? iguais + 1 : 0;
      antes = n;
    }
    return nomesNaTela();
  }
  async function compararTurma(grupo, linha, lapis) {
    // Bimestre aberto: lápis "registrar". Já lançado: lupa "Visualizar" (só olha, não desbloqueia nada)
    const botao = lapis || linha.tr.querySelector("#btn-detalhar, button[title=Visualizar]");
    if (!botao) return { erro: `não consegui abrir a lista de alunos do ${grupo.bimestre}º Bimestre (SIAGE: "${linha.situacao}")` };
    botao.click();
    if (!(await aguardar(() => !naListaAvaliacoes() && nomesNaTela().length, 60000))) {
      // Depois de 3 tentativas sem nenhum aluno, desiste desta turma em vez de pôr a turma vazia na planilha
      if ((grupo.tentativas || 0) >= 3) return { erro: "o SIAGE não mostrou nenhum aluno nesta turma (tentei 4 vezes)" };
      return { travou: true, erro: "a lista de alunos não carregou" };
    }
    const doSiage = await listaEstavel();
    return { comparacao: window.Planilha.compararAlunos(doSiage, grupo.todos || grupo.alunos.map((a) => a.nome)), totalSiage: doSiage.length, siage: doSiage };
  }

  // ---------- Uma turma inteira ----------
  async function lancarTurma(job, gi) {
    const grupo = job.grupos[gi];
    // Voltou do recarregamento na página ".../editar/..." (turma já lançada sendo corrigida): vai direto às notas
    const jaNaEdicao = !!grupo.editarUrl && location.href === grupo.editarUrl;
    if (!jaNaEdicao) {
    // 1) Lápis "registrar" do bimestre
    await aguardar(() => linhaDoBimestre(grupo.bimestre), 10000);
    let linha = linhaDoBimestre(grupo.bimestre);
    // Montar planilha: componente sem avaliação neste bimestre (ex.: semestral já encerrado) não entra na planilha
    let semAvaliacao = !linha || /nao se aplica|sem avaliac|inexistent|nao possui/.test(linha.situacao);
    if (job.unica) {
      // Planilha única: guarda todos os bimestres com avaliação; a lista de alunos sai de qualquer um deles
      const bims = [1, 2, 3, 4].filter((b) => { const l = linhaDoBimestre(b); return l && !/nao se aplica|sem avaliac|inexistent|nao possui/.test(l.situacao); });
      if (!bims.length) return { semAvaliacao: true };
      grupo.bimestres = bims;
      if (semAvaliacao) { linha = linhaDoBimestre(bims[0]); semAvaliacao = false; }
    }
    if (job.modo === "montar" && semAvaliacao) return { semAvaliacao: true };
    if (!linha) return { erro: `não achei o ${grupo.bimestre}º Bimestre na lista de avaliações` };
    // 02/12: bimestre já salvo antes aparece com o lápis "editar" (#btn-editar) no lugar do "registrar"
    const lapisEditar = linha.tr.querySelector("#btn-editar, button[title=editar], button[title=Editar]");
    const lancadaSit = /lancad/.test(linha.situacao) && !/pendente|nao lanc/.test(linha.situacao);
    const lapis = linha.tr.querySelector("#btn-registrar, button[title=registrar], button[title=Registrar]") ||
      (lapisEditar && (!lancadaSit || job.editarLancadas) && job.modo !== "comparar" && job.modo !== "montar" ? lapisEditar : null);
    if (job.modo === "montar" && !lapis && !linha.tr.querySelector("#btn-detalhar, button[title=Visualizar]")) {
      // O bimestre tem avaliação mas ainda sem botão: a lista de alunos é a mesma, então lê de outro bimestre
      const outra = q("table#table tbody tr").find((tr) => tr.querySelector("#btn-registrar, #btn-detalhar, button[title=registrar], button[title=Registrar], button[title=Visualizar]"));
      if (outra) return await compararTurma(grupo, { tr: outra, situacao: linha.situacao }, outra.querySelector("#btn-registrar, button[title=registrar], button[title=Registrar]"));
      return { erro: "não achei nenhum bimestre aberto para ler a lista de alunos" };
    }
    if (job.modo === "comparar" || job.modo === "montar") return await compararTurma(grupo, linha, lapis);
    const lupa = linha.tr.querySelector("#btn-detalhar, button[title=Visualizar]");
    if (!lapis && job.editarLancadas && lupa) {
      // Notas já lançadas: a lupa abre ".../visualizar/...". Trocando "visualizar" por "editar" no endereço, as notas ficam editáveis.
      lupa.click();
      const url = await aguardar(() => /\/visualizar\//.test(location.pathname) && location.href, 20000);
      if (!url) return { travou: true, erro: "a tela das notas lançadas (lupa) não abriu" };
      const editar = url.replace("/visualizar/", "/editar/");
      history.pushState(null, "", editar);
      window.dispatchEvent(new PopStateEvent("popstate", { state: null })); // o SIAGE troca de tela sem recarregar
      if (!(await aguardar(() => naTelaNotas() && !document.querySelector("input[formcontrolname=notaUnidade1]").disabled, 8000))) {
        grupo.editarUrl = editar;
        await gravarJob(job);
        location.href = editar; // não trocou sozinho: abre o endereço "editar" de verdade e continua depois de carregar
        return { navegando: true };
      }
    } else {
    if (!lapis) {
      if (/lancad/.test(linha.situacao)) return { jaLancada: true };
      return { erro: `o ${grupo.bimestre}º Bimestre não está aberto para lançar (SIAGE: "${linha.situacao}")` };
    }
    lapis.click();
    }
    }
    if (!(await aguardar(naTelaNotas, 20000))) return { travou: true, erro: "a tela de notas não abriu" };
    const editando = /\/editar\//.test(location.pathname);
    if (jaNaEdicao) { delete grupo.editarUrl; await gravarJob(job); }
    await esperar(1500); // espera a lista de alunos terminar de carregar
    const textoPeriodo = q("strong").filter((s) => /^periodo/.test(norm(s.textContent))).map((s) => norm(s.parentElement.textContent)).join(" ");
    if (textoPeriodo && !new RegExp(`${grupo.bimestre}\\s*[ºo°]?\\s*periodo`).test(textoPeriodo)) return { erro: `a tela aberta é de outro período (${textoPeriodo})` };

    // 2) Digita as notas
    const r = await preencher(grupo);
    const problemas = [];
    // Aluno que não está no SIAGE: se o nome parece com o de alguém da turma, é erro de digitação e bloqueia a turma;
    // se não parece com ninguém (saiu da turma), só ele é pulado e aparece no aviso.
    let pulados = [], parecidos = [];
    if (r.faltando.length) {
      const comp = window.Planilha.compararAlunos(nomesNaTela(), grupo.todos || grupo.alunos.map((a) => a.nome));
      parecidos = r.faltando.map((n) => comp.soPlanilha.find((a) => window.Planilha.norm(a.nome) === window.Planilha.norm(n))).filter((a) => a && a.parecido);
      pulados = r.faltando.filter((n) => !parecidos.some((a) => a.nome === n));
      if (parecidos.length) problemas.push(`nome(s) parecido(s), mas não o bastante para lançar sozinho: ${parecidos.map((a) => `${a.nome} (no SIAGE: ${a.parecido}?)`).join(", ")}`);
    }
    if (r.falhas.length) problemas.push(r.falhas.join("; "));
    if (job.teste) return { teste: true, digitadas: r.digitadas, apagadas: r.apagadas, problemas: [...problemas,
      ...(pulados.length ? [`fora do SIAGE (seria pulado): ${pulados.join(", ")}`] : []),
      ...(r.corrigidos.length ? [`nome quase igual, lançaria no do SIAGE: ${r.corrigidos.join("; ")}`] : [])] };
    if (problemas.length) return { erro: problemas.join(" · ") + ". Nada foi salvo nesta turma.", detalhes: [
      ...parecidos.map((a) => ({ aluno: a.nome, problema: `nome parecido com "${a.parecido}" no SIAGE, mas não o bastante para lançar` })),
      ...r.falhasDet] };

    // 3) Lançar notas (ou Salvar Parcialmente)
    const botao = job.parcial
      ? document.querySelector("#btn-salvar-parcialmente") || q("button").find((b) => /salvar parcialmente/.test(norm(b.textContent)))
      : document.querySelector("#btn-save") || q("button").find((b) => /^lancar notas/.test(norm(b.textContent))) ||
        (editando ? q("button").find((b) => visivel(b) && !b.closest("#" + ID_PAINEL) && /^(salvar|atualizar|editar|confirmar)( notas)?$/.test(norm(b.textContent))) : null);
    const desativado = (b) => !b || b.disabled || b.classList.contains("disabled") || b.getAttribute("aria-disabled") === "true";
    let parcialAuto = false, usar = botao;
    if (!job.parcial && desativado(botao)) {
      // 02/12 (professor): "Lançar notas e Gerar Status" desativado = faltam notas lançadas nos bimestres anteriores.
      // Se a tela tem "Salvar Parcialmente", salva assim e avisa bem visível; se não tem (já salvo antes), não dá para salvar.
      const parcialBtn = document.querySelector("#btn-salvar-parcialmente") || q("button").find((b) => /salvar parcialmente/.test(norm(b.textContent)));
      if (desativado(parcialBtn)) return { bloqueado: true, erro: "NADA foi salvo: o SIAGE só deixa lançar depois que as notas dos bimestres anteriores forem lançadas (e esta tela não tem \"Salvar Parcialmente\")" };
      usar = parcialBtn; parcialAuto = true;
    }
    if (desativado(usar)) return { erro: `o botão "${job.parcial ? "Salvar Parcialmente" : "Lançar notas"}" está desativado` };
    usar.click();
    await esperar(800);
    const c = await confirmarEnvio(await lerSenha(), job.parcial || parcialAuto);
    if (c.ok) return { ok: true, parcialAuto, editado: editando, digitadas: r.digitadas, apagadas: r.apagadas, pulados, corrigidos: r.corrigidos, semNota: r.semNota };
    return { erro: c.msg, travou: c.travou, parar: c.parar };
  }

  // ---------- 02/12: aviso grande quando o SIAGE não deixou lançar (bimestres anteriores sem notas lançadas) ----------
  function avisoBimestresAnteriores(job) {
    const parciais = job.grupos.filter((g) => g.estado === "ok" && g.parcialAuto);
    const nada = job.grupos.filter((g) => g.estado === "erro" && g.bloqueado);
    if (!parciais.length && !nada.length || document.getElementById("siage-notas-aviso-parcial")) return;
    const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;");
    const lista = (gs, cor, fundo, borda) => `<div style="background:${fundo};border:1px solid ${borda};border-radius:8px;padding:8px 12px;margin:10px 0;font-size:15px;font-weight:700;color:${cor}">` +
      gs.map((g) => `• ${esc(g.turma)} · ${esc(g.componente)} · ${g.bimestre}º bimestre`).join("<br>") + "</div>";
    const vermelho = !!nada.length;
    const cor = vermelho ? "#b91c1c" : "#c2410c", forte = vermelho ? "#dc2626" : "#ea580c";
    const fundo = document.createElement("div");
    fundo.id = "siage-notas-aviso-parcial";
    fundo.style.cssText = "position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;font:15px system-ui,sans-serif;color:#1f2937";
    fundo.innerHTML = `<div style="width:min(540px,92vw);max-height:90vh;overflow:auto;background:#fff;border-radius:14px;border-top:10px solid ${forte};box-shadow:0 20px 50px rgba(0,0,0,.4);padding:22px 26px">
      <div style="font-size:42px;text-align:center">⚠️</div>
      <div style="font-size:21px;font-weight:800;color:${cor};text-align:center;margin:4px 0 12px">${vermelho ? "Atenção: notas NÃO salvas" : "Atenção: notas só salvas parcialmente"}</div>
      ${nada.length ? `<div style="line-height:1.45"><b style="color:#b91c1c">Nada foi salvo</b> nestas turmas:</div>${lista(nada, "#991b1b", "#fef2f2", "#fca5a5")}` : ""}
      ${parciais.length ? `<div style="line-height:1.45">As notas destas turmas foram <b>só salvas parcialmente</b>. Elas <b style="color:#c2410c">NÃO foram lançadas</b>:</div>${lista(parciais, "#9a3412", "#fff7ed", "#fdba74")}` : ""}
      <div style="line-height:1.45">O SIAGE só deixa lançar depois que as notas dos <b>bimestres anteriores</b> forem lançadas.<br><br><b>O que fazer:</b> lance as notas dos bimestres anteriores e depois lance <b>de novo</b> o bimestre destas turmas.</div>
      <div style="text-align:center;margin-top:16px"><button type="button" style="font-size:16px;font-weight:700;background:${forte};color:#fff;border:0;border-radius:999px;padding:10px 36px;cursor:pointer">Entendi</button></div></div>`;
    fundo.querySelector("button").onclick = () => fundo.remove();
    document.body.appendChild(fundo);
  }

  // ---------- Laço principal ----------
  let trabalhando = false;
  let jsonResultado = null;
  async function trabalhar() {
    if (trabalhando) return;
    trabalhando = true;
    try {
      let job = await lerJob();
      const trabalhou = !!(job && job.status === "rodando");
      if (job && job.status === "rodando" && job.modo === "montar" && !job.listado) {
        const achadas = await listarTurmas(job);
        if (achadas === "navegando") return;
        job = await lerJob();
        if (!job) { if (painel) painel.remove(); return; } // descartado no popup
        const chave = (t, c) => norm(t) + "|" + norm(nomeComponente(c));
        const ja = new Set(job.grupos.map((g) => chave(g.turma, g.componente)));
        // Planilha de outro modelo escolhida: só entram as turmas/componentes que aparecem nela
        // (turma citada sem componente, ex. "2º Ano H": entra o componente que mais aparece nessas turmas; outro componente só se a planilha citar o nome)
        let usar = achadas;
        if (job.referencia) {
          const P = window.Planilha;
          const citado = (a) => P.combinaReferencia({ turmas: [], textos: job.referencia.textos }, a.turma, a.componente);
          const daTurma = achadas.filter((a) => !citado(a) && P.combinaReferencia({ turmas: job.referencia.turmas, textos: [] }, a.turma, a.componente));
          const conta = {};
          daTurma.forEach((a) => (conta[norm(a.componente)] = (conta[norm(a.componente)] || 0) + 1));
          const principal = Object.entries(conta).sort((x, y) => y[1] - x[1])[0]?.[0];
          usar = achadas.filter((a) => citado(a) || (daTurma.includes(a) && norm(a.componente) === principal));
        }
        if (job.referencia && achadas.length && !usar.length) job.erroListagem = "Nenhuma turma do SIAGE combina com as turmas da planilha escolhida.";
        for (const a of usar) {
          if (ja.has(chave(a.turma, a.componente))) continue;
          ja.add(chave(a.turma, a.componente));
          job.grupos.push({ turma: a.turma, componente: a.componente, bimestre: job.bimestreMontar, estado: "pendente", alunos: [], todos: [], novo: true, tId: a.tId, cId: a.cId });
        }
        // Grupos que já vieram da planilha também ganham os códigos do SIAGE (para ler os alunos pelo JSON)
        for (const g of job.grupos) if (!g.tId) { const a = achadas.find((x) => chave(x.turma, x.componente) === chave(g.turma, g.componente)); if (a) { g.tId = a.tId; g.cId = a.cId; } }
        job.listado = true; if (achadas.professor) job.professor = achadas.professor;
        job.turmasNoSiage = achadas.length;
        if (!achadas.length) job.erroListagem = "Não consegui ler nenhuma turma na Listagem de Turmas.";
        if (job.erroListagem) job.status = "parado";
        await gravarJob(job);
        if (job.erroListagem) { desenharPainel(job, job.erroListagem); return; }
      }
      while (job && job.status === "rodando") {
        const gi = job.grupos.findIndex((g) => g.estado === "pendente");
        if (gi < 0) { job.status = "concluido"; await gravarJob(job); break; }
        const grupo = job.grupos[gi];
        const nome = `${grupo.turma} · ${grupo.componente} · ${grupo.bimestre}º Bim`;

        // Já lançada numa vez anterior: não precisa abrir (a não ser em "Conferir todas" ou "Corrigir turmas já lançadas")
        if ((job.modo || "lancar") === "lancar" && !job.conferirTudo && !job.editarLancadas && !job.teste && (await lerMemoria())[chaveMemoria(grupo)]) {
          grupo.estado = "ok";
          grupo.pulada = true;
          grupo.msg = "já lançada numa vez anterior (não foi aberta)";
          grupo.rel = { digitadas: 0, semNota: [], erros: [] };
          await gravarJob(job);
          continue;
        }

        // Montar/comparar dentro do aplicativo: alunos pelo JSON, sem abrir a turma (se não der, abre como antes)
        if ((job.modo === "montar" || job.modo === "comparar") && grupo.tId && !grupo.semJson) {
          desenharPainel(job, `${nome}: lendo os alunos…`);
          let rj = null;
          try { rj = await alunosPeloJson(job, grupo); } catch (e) { rj = null; }
          job = (await lerJob()) || job;
          if (chavesAlunos && !job.jsonAlunosChaves) job.jsonAlunosChaves = chavesAlunos;
          const gj = job.grupos[gi];
          if (job.status !== "rodando") break;
          if (rj && rj.semAvaliacao) { gj.estado = "fora"; gj.msg = `sem avaliação do ${gj.bimestre}º Bimestre no SIAGE: fica fora da planilha`; await gravarJob(job); continue; }
          if (rj && rj.comparacao) {
            const c = rj.comparacao;
            gj.estado = "ok"; gj.comparacao = c; gj.siage = rj.siage; if (rj.bimestres) gj.bimestres = rj.bimestres;
            gj.msg = gj.novo ? `${rj.siage.length} aluno(s) lidos do SIAGE (aba nova)` : !c.soSiage.length && !c.soPlanilha.length ? `Tudo igual: ${c.iguais} aluno(s)` : `${c.iguais} iguais`;
            await gravarJob(job); continue;
          }
          gj.semJson = true; await gravarJob(job);
        }
        // Lançar dentro do aplicativo: pelo JSON, sem abrir a turma (se não der, abre como antes)
        if ((job.modo || "lancar") === "lancar" && !grupo.semJson && window.__ponte && typeof window.__ponte.api === "function" && (apiId || (await identificacaoApi()))) {
          desenharPainel(job, `${nome}: lançando as notas…`);
          let rj = null;
          try { rj = await lancarPeloJson(job, grupo); } catch (e) { rj = { pagina: true, msg: "erro: " + e.message }; }
          const jn = job.jsonNotasChaves;
          job = await lerJob();
          if (!job) { if (painel) painel.remove(); return; }
          if (jn && !job.jsonNotasChaves) job.jsonNotasChaves = jn;
          if (rj.pagina) {
            job.grupos[gi].semJson = true;
            if (rj.msg) (job.jsonErros = job.jsonErros || []).push(`${nome}: ${rj.msg}`.slice(0, 300));
            await gravarJob(job);
            continue;
          }
          jsonResultado = rj;
        }
        let r = jsonResultado;
        jsonResultado = null;
        if (!r) {
        desenharPainel(job, `Abrindo ${nome}…`);
        const a = await abrirTurma(job, gi);
        if (a === "navegando") return; // a página vai recarregar e o trabalho continua sozinho
        if (a === "nao-achou" && (grupo.buscas || 0) < 2) {
          // Antes de desistir, recarrega a Listagem de Turmas e procura de novo (a página pode ter carregado pela metade)
          grupo.buscas = (grupo.buscas || 0) + 1;
          await gravarJob(job);
          if (/\/listagem-turmas\/?$/.test(location.pathname)) location.reload(); else location.href = URL_LISTAGEM;
          return;
        }
        if (a !== "ok") {
          grupo.estado = "erro";
          grupo.msg = { "nao-achou": "turma não encontrada na Listagem de Turmas", "nao-abriu": "não consegui abrir a turma", errada: "a página aberta não é dessa turma/componente" }[a] || a;
          await gravarJob(job);
          continue;
        }

        desenharPainel(job, `${nome}: ${job.modo === "lancar" || !job.modo ? "digitando as notas" : "lendo os alunos"}…`);
        try { r = await lancarTurma(job, gi); } catch (e) { r = { erro: "erro: " + e.message }; }
        if (r && r.navegando) return; // abrindo o endereço "editar": continua depois que a página carregar
        }

        job = await lerJob(); // pode ter sido parado pelo botão
        if (!job) { if (painel) painel.remove(); return; } // trabalho descartado no popup enquanto rodava
        const g = job.grupos[gi];
        if (r.teste) {
          g.estado = r.problemas.length ? "erro" : "ok";
          g.msg = `Teste: ${r.digitadas} nota(s) digitada(s)${r.apagadas ? `, ${r.apagadas} apagada(s)` : ""}, nada salvo.` + (r.problemas.length ? " " + r.problemas.join(" · ") : "");
          job.status = "parado";
          await gravarJob(job);
          desenharPainel(job, "Modo teste: confira as notas na tela e clique em Cancelar.");
          return;
        }
        if (r.semAvaliacao) {
          g.estado = "fora";
          g.msg = `sem avaliação do ${g.bimestre}º Bimestre no SIAGE: fica fora da planilha`;
          await gravarJob(job);
          continue;
        }
        if (r.comparacao) {
          const c = r.comparacao;
          g.estado = "ok";
          g.comparacao = c;
          g.siage = r.siage;
          if (grupo.bimestres) g.bimestres = grupo.bimestres;
          g.msg = g.novo ? `${r.siage.length} aluno(s) lidos do SIAGE (aba nova)` : !c.soSiage.length && !c.soPlanilha.length ? `Tudo igual: ${c.iguais} aluno(s)` : `${c.iguais} iguais`;
          await gravarJob(job);
          continue;
        }
        if (r.jaLancada) {
          g.estado = g.tentativas ? "ok" : "erro";
          g.msg = g.tentativas ? "notas lançadas (gravadas numa tentativa anterior)" : "as notas deste bimestre já estavam lançadas; para mudar, marque \"Corrigir turmas já lançadas\" e rode de novo";
          await lembrar(g);
        } else if (r.ok) {
          g.estado = "ok";
          g.parcialAuto = !!r.parcialAuto;
          g.rel = { digitadas: r.digitadas, semNota: r.semNota || [], erros: (r.pulados || []).map((n) => ({ aluno: n, problema: "não está na turma no SIAGE: nota não lançada" })) };
          g.msg = `${r.digitadas} nota(s) ${r.json ? "lançadas pelo JSON" : r.parcialAuto ? "só salvas parcialmente, NÃO lançadas: o SIAGE só libera o lançamento depois dos bimestres anteriores" : r.editado ? "corrigidas (turma já lançada, pelo modo editar)" : job.parcial ? "salvas parcialmente" : "lançadas"}` + (r.apagadas ? `. ${r.apagadas} nota(s) apagada(s) (em branco na planilha)` : "") + (r.pulados && r.pulados.length ? `. Não estão no SIAGE e ficaram de fora: ${r.pulados.join(", ")}` : "") +
            (r.corrigidos && r.corrigidos.length ? `. Lançadas pelo nome do SIAGE: ${r.corrigidos.join("; ")}` : "");
          job.travamentos = 0;
          if (!job.parcial && !r.parcialAuto) await lembrar(g); // salvar parcialmente não conta como lançada
        } else if (r.travou) {
          // Faz o que o professor faria: recarrega e repete a turma (sem limite; o professor pode clicar em Parar)
          job.travamentos = (job.travamentos || 0) + 1;
          g.tentativas = (g.tentativas || 0) + 1;
          g.msg = `${r.erro} (tentativa ${g.tentativas})`;
          await gravarJob(job);
          const pausa = Math.min(60, 5 * job.travamentos);
          desenharPainel(job, `${r.erro}. Recarregando em ${pausa}s para repetir a turma…`);
          await esperar(pausa * 1000);
          const j3 = await lerJob();
          if (!j3 || j3.status !== "rodando") return;
          // Recarregar a página da turma faz o SIAGE perder o componente (abre o outro da mesma turma):
          // volta para a listagem e abre a turma pelo "Visualizar", como o professor faria
          delete j3.grupos[gi].turmaId;
          j3.grupos[gi].reaberturas = 0;
          await gravarJob(j3);
          location.href = URL_LISTAGEM;
          return;
        } else {
          g.estado = "erro";
          g.bloqueado = !!r.bloqueado;
          g.msg = r.erro;
          g.rel = { digitadas: 0, semNota: [], erros: r.detalhes && r.detalhes.length ? r.detalhes : [{ aluno: "(turma inteira)", problema: r.erro }] };
          if (r.parar) { g.estado = "pendente"; job.status = "parado"; }
        }
        await gravarJob(job);
        // Sai da tela de notas sem salvar nada pendente
        if (naTelaNotas() && g.estado === "erro") {
          location.href = `${URL_LISTAGEM}/turma/${g.turmaId}/novo-registro-avaliacoes`;
          return;
        }
        await esperar(800);
      }
      if (job && trabalhou) {
        desenharPainel(job, job.status === "concluido" ? (job.modo === "montar" ? "Pronto! Abra o popup da extensão e clique em \"Baixar planilha montada\"." : job.modo === "comparar" ? "Comparação pronta. O relatório em planilha pode ser baixado no popup da extensão." : "Todas as turmas foram processadas. Confira no SIAGE.") : "");
        if (job.status !== "rodando") { try { await chrome.storage.session.remove("senha"); } catch (e) {} }
        if (job.status === "concluido") avisoBimestresAnteriores(job);
      }
    } finally {
      trabalhando = false;
    }
  }

  chrome.runtime.onMessage.addListener((msg, _s, responder) => {
    if (msg && msg.tipo === "ping-notas") responder({ ok: true });
    if (msg && msg.tipo === "iniciar-notas") { trabalhar(); responder({ ok: true }); }
  });
  // Retoma sozinho depois de uma navegação/recarga
  setTimeout(trabalhar, 1500);
})();
