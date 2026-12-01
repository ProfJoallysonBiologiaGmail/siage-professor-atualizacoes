// Gera a lista de aulas do professor a partir do horário da escola (PDFs do PROFTECH,
// um por dia da semana), do calendário letivo (calendario.js) e das turmas do SIAGE.
// Não usa IA: lê a grade pela posição dos textos e casa os nomes por regras simples.
(function (raiz) {
  const tirarAcento = (s) => (s || "").toString().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const norm = (s) => tirarAcento(s).replace(/\s+/g, " ").trim().toLowerCase();
  const DIAS = ["domingo", "segunda", "terca", "quarta", "quinta", "sexta", "sabado"];
  const PEQUENAS = new Set(["e", "de", "da", "do", "das", "dos", "a", "o"]);
  const ROMANOS = /^(i|ii|iii|iv|v|vi)$/;

  // ---------- Leitura de um PDF de horário ----------
  async function lerPdf(pdfjsLib, dados) {
    const doc = await pdfjsLib.getDocument({ data: dados, isEvalSupported: false }).promise;
    const dias = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const tc = await (await doc.getPage(p)).getTextContent();
      const itens = tc.items.filter((i) => i.str.trim()).map((i) => ({
        s: i.str.trim(), x: i.transform[4] + (i.width || 0) / 2, xi: i.transform[4], y: i.transform[5], h: Math.round(i.height || 0),
      }));
      const lido = lerPagina(itens);
      if (lido) dias.push(lido);
    }
    return dias;
  }

  function lerPagina(itens) {
    // Dia da página: o nome do dia que aparece duas vezes (abas + título)
    const cont = {};
    itens.forEach((i) => { const m = norm(i.s).match(/^(segunda|terca|quarta|quinta|sexta|sabado)(-feira)?$/); if (m) cont[m[1]] = (cont[m[1]] || 0) + 1; });
    const dia = Object.keys(cont).sort((a, b) => cont[b] - cont[a])[0];
    const colunas = itens.filter((i) => /^\d\s*[ªº°]\s*s[ée]rie\s+[a-z]{1,2}$/i.test(i.s));
    if (!dia || colunas.length < 1) return null;
    const topo = Math.min(...colunas.map((c) => c.y));
    const xMin = Math.min(...colunas.map((c) => c.xi));
    const linhas = itens.filter((i) => /^\d{1,2}$/.test(i.s) && i.xi < xMin - 10 && i.y < topo).sort((a, b) => b.y - a.y);
    if (!linhas.length) return null;
    const passoX = colunas.length > 1 ? Math.min(...colunas.slice(1).map((c, k) => Math.abs(c.x - colunas[k].x)).filter((d) => d > 5)) : 80;
    // textos dentro da grade
    const celulas = new Map();
    for (const i of itens) {
      if (i.y >= topo - 5 || i.xi < xMin - 10 || /^\d{1,2}:\d{2}/.test(i.s)) continue;
      const lin = linhas.filter((l) => i.y > l.y - 32 && i.y <= l.y + 12).sort((a, b) => Math.abs(a.y - i.y) - Math.abs(b.y - i.y))[0];
      if (!lin) continue;
      const col = colunas.reduce((a, c) => (Math.abs(c.x - i.x) < Math.abs(a.x - i.x) ? c : a));
      if (Math.abs(col.x - i.x) > passoX * 0.7) continue;
      const k = lin.s + "|" + col.s;
      if (!celulas.has(k)) celulas.set(k, { tempo: +lin.s, turma: turmaCurta(col.s), itens: [] });
      celulas.get(k).itens.push(i);
    }
    // Nome do professor usa letra maior que a do componente
    const alturas = [...celulas.values()].flatMap((c) => c.itens.map((i) => i.h));
    const corte = (Math.max(...alturas) + Math.min(...alturas)) / 2;
    const out = [];
    for (const c of celulas.values()) {
      c.itens.sort((a, b) => b.y - a.y || a.xi - b.xi);
      const nome = c.itens.filter((i) => i.h > corte || Math.max(...alturas) === Math.min(...alturas) && i === c.itens[0]).map((i) => i.s).join(" ").trim();
      const comp = c.itens.filter((i) => !(i.h > corte)).map((i) => i.s).join(" ").replace(/\s+/g, " ").trim();
      if (!nome) continue;
      out.push({ tempo: c.tempo, turma: c.turma, professor: nome, nomes: nome.split(/\s+e\s+/i).map((n) => n.trim()).filter(Boolean), componente: comp });
    }
    return { dia, semana: DIAS.indexOf(dia), aulas: out };
  }

  function turmaCurta(t) {
    const m = tirarAcento(t).toUpperCase().match(/(\d)\s*[ªº°AO]?\s*SERIE\s*-?\s*([A-Z]{1,2})\b/);
    return m ? `${m[1]}ª SÉRIE ${m[2]}` : t.trim();
  }

  // ---------- Nome do professor ----------
  // Deixa parecidos nomes escritos de jeitos diferentes (Joallyson / Joalisson)
  const fonetica = (s) => norm(s).replace(/[^a-z ]/g, "").replace(/y/g, "i").replace(/ph/g, "f").replace(/th/g, "t").replace(/w/g, "v").replace(/k/g, "c").replace(/(.)\1+/g, "$1");
  function distancia(a, b) {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length];
  }
  // Nota de 0 a 1: quanto o nome curto do horário combina com o nome completo do SIAGE
  function notaDoNome(nomeHorario, nomeSiage) {
    const doSiage = norm(nomeSiage).split(" ").filter((p) => p && !PEQUENAS.has(p));
    const partes = norm(nomeHorario).replace(/\./g, ". ").split(" ").filter((p) => p && !PEQUENAS.has(p));
    if (!partes.length || !doSiage.length) return 0;
    let nota = 0, pos = 0;
    for (const p of partes) {
      let achou = -1, valor = 0;
      for (let k = pos; k < doSiage.length; k++) {
        const s = doSiage[k];
        if (/^[a-z]\.$/.test(p)) { if (s[0] === p[0]) { achou = k; valor = 0.5; break; } continue; }
        const a = fonetica(p), b = fonetica(s);
        if (a === b) { achou = k; valor = 1; break; }
        if (a.length >= 4 && distancia(a, b) <= 1) { achou = k; valor = 0.8; break; }
      }
      if (achou < 0) return 0; // uma parte do nome do horário não existe no nome do SIAGE
      // primeiro nome do SIAGE vale mais (o horário quase sempre começa por ele)
      nota += valor * (achou === 0 ? 1.2 : 1);
      pos = achou + 1;
    }
    return nota;
  }
  function candidatosProfessor(nomesHorario, nomeSiage) {
    return nomesHorario.map((n) => ({ nome: n, nota: notaDoNome(n, nomeSiage) }))
      .filter((c) => c.nota > 0).sort((a, b) => b.nota - a.nota || a.nome.localeCompare(b.nome));
  }

  // ---------- Componentes: nome do horário → nome do SIAGE ----------
  const sigla = (s) => norm(s).split(" ").filter((p) => p && !PEQUENAS.has(p)).map((p) => (ROMANOS.test(p) ? " " + p : p[0])).join("").trim();
  function mesmoComponente(h, s) {
    const a = norm(h).replace(/\./g, ""), b = norm(s);
    if (!a || !b) return 0;
    if (a === b) return 3;
    // "Práticas Integradoras I" e "... II" são componentes diferentes
    const romano = (x) => x.split(" ").filter((p) => ROMANOS.test(p)).join(" ");
    if (romano(a) !== romano(b) && a.split(" ").length > 1) return 0;
    if (a.replace(/\s/g, "") === sigla(s).replace(/\s/g, "")) return 2; // ISC = Inovação Social e Científica
    const pa = a.split(" "), pb = b.split(" ").filter((p) => !PEQUENAS.has(p));
    if (pa.length <= pb.length && pa.every((p, k) => pb[k] && pb[k].startsWith(p))) return 2; // Educação F. = Educação Física
    if (a.length > 5 && distancia(a, b) <= 2) return 1;
    return 0;
  }
  // turmasSiage: [{turma: "3ª SÉRIE L", componente, semestre: 0|1|2}]
  function casarComponentes(chaves, turmasSiage, salvos) {
    const usados = new Set();
    // primeiro os nomes idênticos, para não serem "roubados" por um parecido
    turmasSiage.forEach((s, i) => { if (chaves.some((k) => k.turma === s.turma && norm(k.componente) === norm(s.componente))) usados.add(i); });
    const res = chaves.map((k) => {
      const chave = k.turma + "|" + k.componente;
      if (salvos && chave in salvos) return { ...k, chave, alvo: salvos[chave], como: "escolha" };
      let melhor = -1, nota = 0;
      turmasSiage.forEach((s, i) => {
        if (s.turma !== k.turma || usados.has(i) && norm(s.componente) !== norm(k.componente)) return;
        const n = mesmoComponente(k.componente, s.componente);
        if (n > nota) { nota = n; melhor = i; }
      });
      if (melhor >= 0) { usados.add(melhor); return { ...k, chave, alvo: melhor, como: nota === 3 ? "igual" : "parecido" }; }
      return { ...k, chave, alvo: null, como: null };
    });
    // Sem par na mesma turma: procura o mesmo componente em outra turma que sobrou no SIAGE
    for (const r of res) {
      if (r.alvo !== null) continue;
      // Disciplina semestral do SIAGE só casa com aulas do horário no mesmo semestre
      // (ex.: PI II da 3ª K é do 1º semestre; a PI II que o horário do 2º semestre põe na 1ª A não é ela)
      const noSemestre = (s) => !s.semestre || !r.semestres || r.semestres.includes(s.semestre);
      const opcoes = turmasSiage.map((s, i) => ({ i, n: usados.has(i) || !noSemestre(s) ? 0 : mesmoComponente(r.componente, s.componente) })).filter((o) => o.n >= 2);
      if (opcoes.length === 1) { r.alvo = opcoes[0].i; r.como = "outra-turma"; usados.add(opcoes[0].i); }
      else r.como = "nao-achou";
    }
    return res;
  }

  // ---------- Gerar a lista ----------
  // aulasSemana: [{semana, tempo, turma, componente, de?, ate?}] (de/ate: período em que o horário vale);
  // mapa: chave → índice em turmasSiage (ou -1 = ignorar)
  function gerarAulas(calendario, aulasSemana, mapa, turmasSiage) {
    const porData = new Map();
    for (const [data, bim] of calendario.letivos) {
      const semana = new Date(data + "T12:00:00").getDay();
      for (const a of aulasSemana) {
        if (a.semana !== semana) continue;
        if (a.de && data < a.de || a.ate && data > a.ate) continue; // horário de outro semestre
        const alvo = mapa[a.turma + "|" + a.componente];
        if (alvo == null || alvo < 0) continue;
        const s = turmasSiage[alvo];
        // disciplina semestral: o motor decide pelo que já está lançado no SIAGE (6.0.4)
        const k = data + "|" + alvo;
        if (!porData.has(k)) porData.set(k, { data, bimestre: bim, turma: s.turma, componente: s.componente, tempos: [] });
        const r = porData.get(k);
        if (!r.tempos.includes(a.tempo)) r.tempos.push(a.tempo);
      }
    }
    return [...porData.values()].map((r) => ({ ...r, tempos: r.tempos.sort((x, y) => x - y) }))
      .sort((a, b) => a.turma.localeCompare(b.turma) || a.componente.localeCompare(b.componente) || a.data.localeCompare(b.data));
  }

  const api = { lerPdf, lerPagina, turmaCurta, notaDoNome, candidatosProfessor, mesmoComponente, casarComponentes, gerarAulas, norm, DIAS };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else raiz.Horario = api;
})(typeof self !== "undefined" ? self : this);
