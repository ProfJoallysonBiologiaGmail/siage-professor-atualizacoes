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


  // ---------- Aulas pela turma + disciplina (pedido do professor, 02/12) ----------
  // Não procura mais o nome do professor no horário: para cada turma·disciplina do SIAGE, pega as aulas
  // dessa mesma disciplina nessa mesma turma, seja qual for o professor que o horário mostra. Assim, quando
  // uma turma muda de professor, a extensão continua achando as aulas sem precisar de versão nova.
  // O nome do SIAGE só desempata quando a mesma disciplina tem aulas de professores diferentes na turma.
  const limpo = (s) => norm(s).replace(/[.,;:\-–—\/()]/g, " ").replace(/\s+/g, " ").trim();
  const palavras = (s) => limpo(s).split(" ").filter((p) => p && !PEQUENAS.has(p));
  // Nota de 0 a 1: quanto o nome da disciplina no horário parece com o nome no SIAGE
  function parecido(h, s) {
    const a = limpo(h), b = limpo(s);
    if (!a || !b) return 0;
    if (a === b) return 1;
    const romano = (x) => x.split(" ").filter((p) => ROMANOS.test(p)).join(" ");
    const ra = romano(a), rb = romano(b);
    if (ra && rb && ra !== rb) return 0; // Práticas Integradoras I ≠ Práticas Integradoras II
    // "Banco de Dados" e "Banco de Dados I": parece, mas não dá para ter certeza
    const teto = ra !== rb ? 0.7 : 1;
    return Math.min(teto, parecidoSemRomano(h, s, a, b));
  }
  function parecidoSemRomano(h, s, a, b) {
    const pa = palavras(h), pb = palavras(s);
    if (pa.join("") === pb.join("")) return 1;
    const siglaDe = (ps) => ps.map((p) => (ROMANOS.test(p) ? p : p[0])).join("");
    if (pa.length === 1 && pa[0] === siglaDe(pb) || pb.length === 1 && pb[0] === siglaDe(pa)) return 0.9; // ISC
    // abreviação: "Prát. Integ. II" = "Práticas Integradoras II", "Ed. Física" = "Educação Física"
    const abrevia = (x, y) => x.length === y.length && x.every((p, k) => y[k].startsWith(p));
    if (abrevia(pa, pb) || abrevia(pb, pa)) return 0.9;
    // palavras em comum (escritas iguais ou quase iguais)
    const igual = (x, y) => x === y || (x.length >= 5 && y.length >= 5 && distancia(x, y) <= 1);
    // um nome inteiro dentro do outro: "Hematologia" e "Hematologia Clínica"; se sobra muito, fica a dúvida
    const [curto, longo] = pa.length <= pb.length ? [pa, pb] : [pb, pa];
    if (curto.every((x) => longo.some((y) => igual(x, y)))) return curto.length * 2 >= longo.length ? 0.8 : 0.7;
    const comuns = pa.filter((x) => pb.some((y) => igual(x, y))).length;
    const dice = (2 * comuns) / (pa.length + pb.length);
    const letras = 1 - distancia(a, b) / Math.max(a.length, b.length);
    return Math.max(dice * 0.95, letras);
  }
  const SEGURO = 0.75, FOLGA = 0.15;

  // dias: horário (HORARIO_GERAL.dias); turmasSiage: [{turma, componente, semestre}];
  // nomeSiage: nome do professor no SIAGE (só para desempate); salvos: respostas que o professor já deu
  // ({"turma|componente do SIAGE": {componente, nomes?} ou {nenhuma: true}}).
  // Devolve as aulas já com a turma e a disciplina do SIAGE, o mapa para gerarAulas e as perguntas que faltam.
  function aulasPelasDisciplinas(dias, turmasSiage, nomeSiage, salvos) {
    salvos = salvos || {};
    const todosNomes = [...new Set(dias.flatMap((d) => d.aulas.flatMap((a) => a.nomes || [])))];
    const cand = nomeSiage ? candidatosProfessor(todosNomes, nomeSiage) : [];
    const meu = cand.length && (cand.length === 1 || cand[1].nota < cand[0].nota) ? cand[0].nome : "";
    const grupo = (a) => (a.nomes || []).join(" e ");
    const doHorario = (turma) => dias.flatMap((d) => d.aulas.filter((a) => a.turma === turma)
      .map((a) => ({ semana: d.semana, tempo: a.tempo, componente: a.componente, nomes: a.nomes || [], grupo: grupo(a), de: d.de, ate: d.ate })));
    const periodo = (a) => (a.de || "") + "~" + (a.ate || "");
    const aulas = [], mapa = {}, casados = [], perguntas = [];
    // disciplinas em que o horário mostra o seu nome numa turma que não tem essa disciplina no seu SIAGE
    function meusEmOutraTurma(s, comp) {
      const out = new Map();
      for (const d of dias) for (const a of d.aulas) {
        if (a.turma === s.turma || !(a.nomes || []).includes(meu)) continue;
        if (s.semestre && !semestresDe([{ de: d.de, ate: d.ate }]).includes(s.semestre)) continue; // outro semestre
        if (parecido(a.componente, comp) < SEGURO && parecido(a.componente, s.componente) < SEGURO) continue;
        if (turmasSiage.some((t) => t.turma === a.turma && parecido(a.componente, t.componente) >= SEGURO)) continue;
        out.set(a.turma + "|" + a.componente, { componente: a.componente, turma: a.turma, nomes: grupo(a) });
      }
      return [...out.values()];
    }
    turmasSiage.forEach((s, i) => {
      const chave = s.turma + "|" + s.componente;
      const daTurma = doHorario(s.turma);
      const nomesComp = [...new Set(daTurma.map((a) => a.componente))];
      const notas = nomesComp.map((c) => ({ c, n: parecido(c, s.componente) })).sort((x, y) => y.n - x.n);
      // opções para perguntar: disciplinas da turma, as mais parecidas primeiro; com professores diferentes
      // na mesma época, uma opção para cada professor
      const opcoes = [];
      for (const { c } of notas) {
        const doComp = daTurma.filter((a) => a.componente === c);
        const grupos = [...new Set(doComp.map((a) => a.grupo))];
        const dividida = grupos.length > 1 && [...new Set(doComp.map(periodo))].some((p) => new Set(doComp.filter((a) => periodo(a) === p).map((a) => a.grupo)).size > 1);
        if (dividida) grupos.forEach((g) => opcoes.push({ componente: c, nomes: g }));
        else opcoes.push({ componente: c });
      }
      const usar = (escolhidas, como) => {
        mapa[chave] = i;
        escolhidas.forEach((a) => aulas.push({ semana: a.semana, tempo: a.tempo, turma: s.turma, componente: s.componente, de: a.de, ate: a.ate }));
        casados.push({ chave, alvo: i, turma: s.turma, componente: s.componente, como, doHorario: [...new Set(escolhidas.map((a) => a.componente))].join(", "), semestres: semestresDe(escolhidas) });
      };
      const perguntar = (motivo) => perguntas.push({ chave, i, turma: s.turma, componente: s.componente, semestre: s.semestre, motivo, opcoes: opcoes.slice(0, 8) });
      // 1. resposta já dada pelo professor
      const r = salvos[chave];
      if (r && r.nenhuma) { casados.push({ chave, alvo: null, turma: s.turma, componente: s.componente, como: "nenhuma" }); return; }
      if (r && r.componente) {
        const escolhidas = doHorario(r.turma || s.turma).filter((a) => a.componente === r.componente && (!r.nomes || a.grupo === r.nomes));
        if (escolhidas.length) return usar(escolhidas, "escolha");
        // a resposta guardada não existe mais no horário: pergunta de novo
      }
      // 2. disciplina mais parecida da turma, se não houver dúvida
      const [m1, m2] = notas;
      if (!m1) return casados.push({ chave, alvo: null, turma: s.turma, componente: s.componente, como: "nao-achou" });
      if (m1.n < SEGURO) return perguntar(m1.n >= 0.5 ? "parecida" : "nenhuma-parecida");
      if (m2 && m2.n > m1.n - FOLGA) return perguntar("duas");
      let escolhidas = daTurma.filter((a) => a.componente === m1.c);
      // mesma disciplina com professores diferentes ao mesmo tempo (ex.: PPI): o nome do SIAGE desempata
      const porPeriodo = new Map();
      escolhidas.forEach((a) => { const p = periodo(a); if (!porPeriodo.has(p)) porPeriodo.set(p, []); porPeriodo.get(p).push(a); });
      const dividida = [...porPeriodo.values()].some((l) => new Set(l.map((a) => a.grupo)).size > 1);
      if (dividida) {
        const minhas = meu ? escolhidas.filter((a) => a.nomes.includes(meu)) : [];
        if (!minhas.length) return perguntar("professores");
        escolhidas = minhas;
      }
      // 02/12 (professor): disciplina que está no SIAGE usa o horário dessa disciplina nessa turma,
      // seja qual for o professor que o horário mostra. Não pergunta.
      usar(escolhidas, m1.n === 1 ? "igual" : "parecido");
    });
    // a mesma disciplina do horário não pode valer para duas disciplinas do SIAGE na mesma turma
    const vistos = new Map();
    for (const c of casados) {
      if (c.alvo == null || c.como === "escolha") continue;
      const k = c.turma + "|" + c.doHorario;
      if (!vistos.has(k)) { vistos.set(k, c); continue; }
      // a que tem o nome igual fica; a outra vira pergunta
      const outro = vistos.get(k), par = [outro, c];
      const iguais = par.filter((x) => x.como === "igual");
      (iguais.length === 1 ? par.filter((x) => x.como !== "igual") : par).forEach((x) => { x.como = "duas-no-siage"; });
      if (iguais.length === 1) vistos.set(k, iguais[0]);
    }
    for (const c of casados.filter((x) => x.como === "duas-no-siage")) {
      delete mapa[c.chave];
      for (let k = aulas.length - 1; k >= 0; k--) if (aulas[k].turma === c.turma && aulas[k].componente === c.componente) aulas.splice(k, 1);
      const s = turmasSiage[c.alvo];
      const daTurma = doHorario(s.turma);
      const opcoes = [...new Set(daTurma.map((a) => a.componente))].sort((x, y) => parecido(y, s.componente) - parecido(x, s.componente)).map((x) => ({ componente: x }));
      perguntas.push({ chave: c.chave, i: c.alvo, turma: s.turma, componente: s.componente, semestre: s.semestre, motivo: "duas-no-siage", opcoes });
      c.alvo = null; c.como = "pergunta";
    }
    return { aulas, mapa, casados: casados.filter((c) => c.alvo != null), semNada: casados.filter((c) => c.como === "nao-achou" || c.como === "nenhuma"), perguntas, professor: meu };
  }
  // Em que semestre(s) estão estas aulas (1º até 23/07, 2º a partir de 24/07)
  function semestresDe(aulas, fim1) {
    fim1 = fim1 || "2026-07-23";
    const out = new Set();
    for (const a of aulas) (a.ate && a.ate <= fim1 ? [1] : a.de && a.de > fim1 ? [2] : [1, 2]).forEach((n) => out.add(n));
    return [...out].sort();
  }


  // Monta as aulas do ano para as turmas do SIAGE (frequência e registro de aulas usam a mesma regra).
  // siage: {professor, turmas}; salvos: respostas guardadas. Se sobrar pergunta, quem chama pergunta ao
  // professor e chama de novo, sem registrar nada antes.
  function montarPelasDisciplinas(dias, calendario, siage, salvos) {
    const fim1 = calendario.fimDoPrimeiroSemestre;
    const inicio2 = (calendario.bimestres.find((b) => b.ini > fim1) || {}).ini;
    const r = aulasPelasDisciplinas(dias, siage.turmas, siage.professor || "", salvos);
    const trocas = [];
    for (const c of r.casados) {
      if (c.como === "parecido") trocas.push(`${c.turma} · ${c.componente}: no horário se chama "${c.doHorario}"`);
      if (c.como === "escolha") trocas.push(`${c.turma} · ${c.componente}: no horário é "${c.doHorario}" (escolha sua)`);
    }
    // Vale o SIAGE (6.0.4): Práticas Integradoras que está no SIAGE, mas sem aula no horário num semestre,
    // segue o padrão da escola: quarta-feira, PI I na 4ª e 5ª aula, PI II na 8ª e 9ª aula
    const PADRAO = [{ re: /praticas integradoras ii\b/, tempos: [8, 9], nome: "8ª e 9ª" }, { re: /praticas integradoras i\b/, tempos: [4, 5], nome: "4ª e 5ª" }];
    const QUARTA = 3;
    siage.turmas.forEach((s, i) => {
      const p = PADRAO.find((x) => x.re.test(norm(s.componente)));
      if (!p) return;
      const r0 = salvos && salvos[s.turma + "|" + s.componente];
      if (r0 && r0.nenhuma) return; // o professor disse que não tem no horário: segue a escolha dele
      const cobertos = new Set(r.casados.filter((c) => c.alvo === i).flatMap((c) => c.semestres || []));
      const faltam = [1, 2].filter((n) => !cobertos.has(n));
      if (!faltam.length || r.perguntas.some((q) => q.i === i)) return;
      r.mapa[s.turma + "|" + s.componente] = i;
      for (const n of faltam) for (const tempo of p.tempos)
        r.aulas.push({ semana: QUARTA, tempo, turma: s.turma, componente: s.componente, de: n === 2 ? inicio2 : undefined, ate: n === 1 ? fim1 : undefined });
      trocas.push(`${s.turma} · ${s.componente}: sem aula no horário no ${faltam.join("º e ")}º semestre; usei o padrão (quarta, ${p.nome} aula)`);
    });
    return { doProf: r.aulas, mapa: r.mapa, casados: r.casados, perguntas: r.perguntas, trocas, fim1, inicio2 };
  }
  // Disciplinas do SIAGE que ficaram sem aula nenhuma
  const semAula = (turmas, mapa) => { const usados = new Set(Object.values(mapa)); return turmas.filter((_, i) => !usados.has(i)); };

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

  const api = { montarPelasDisciplinas, semAula, parecido, aulasPelasDisciplinas, semestresDe, lerPdf, lerPagina, turmaCurta, notaDoNome, candidatosProfessor, mesmoComponente, casarComponentes, gerarAulas, norm, DIAS };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else raiz.Horario = api;
})(typeof self !== "undefined" ? self : this);
