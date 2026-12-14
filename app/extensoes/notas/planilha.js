// Lê a planilha de notas e monta um grupo por turma + componente + bimestre.
// Usado pelo popup (e pode ser testado fora do Chrome).
(function (raiz) {
  const norm = (s) => (s ?? "").toString().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toLowerCase();

  // Campos da tela "Registro de Avaliação e Notas" do SIAGE (atributo formcontrolname de cada caixinha)
  const CAMPOS = [
    { fc: "notaUnidade1", rotulo: "Nota 1ª Unid" },
    { fc: "notaRecuperacaoReposicaoUnidade1", rotulo: "Rec 1ª Unid" },
    { fc: "notaUnidade2", rotulo: "Nota 2ª Unid" },
    { fc: "notaRecuperacaoReposicaoUnidade2", rotulo: "Rec 2ª Unid" },
    { fc: "notaUnidade3", rotulo: "Nota 3ª Unid" },
    { fc: "notaRecuperacaoReposicaoUnidade3", rotulo: "Rec 3ª Unid" },
    { fc: "notaGlobal", rotulo: "Rec Global" },
  ];

  // Descobre o que é cada coluna pelo cabeçalho
  function lerCabecalho(cab) {
    const col = { notas: {} };
    cab.forEach((bruto, i) => {
      const h = norm(bruto);
      if (!h) return;
      if (/^turma/.test(h)) col.turma = i;
      else if (/^(componente|disciplina)/.test(h)) col.componente = i;
      else if (/^(bimestre|periodo)/.test(h)) col.bimestre = i;
      else if (/^(aluno|estudante|nome)/.test(h) && h.length <= 25) col.aluno = i;
      else if (/media/.test(h)) return; // a média o SIAGE calcula sozinho
      else if (/global/.test(h)) col.notas.notaGlobal = i;
      else {
        // Só é coluna de nota se o nome tiver "nota", "rec" ou "rep" (ex.: "Prova 1" e "Nº de vistos" ficam de fora)
        const d = (h.match(/[1-3]/) || [])[0];
        if (!d || !/nota|rec|rep/.test(h)) return;
        if (/rec|rep/.test(h)) col.notas["notaRecuperacaoReposicaoUnidade" + d] = i;
        else col.notas["notaUnidade" + d] = i;
      }
    });
    return col;
  }

  const SEM_VALOR = "\u0000formula-sem-valor";
  // Notas de verdade (sem contar os campos em branco, que só apagam)
  const contarNotas = (a) => Object.values((a && a.notas) || {}).filter((v) => v !== null).length;
  const contarApagar = (a) => Object.values((a && a.notas) || {}).filter((v) => v === null).length;
  // "7,5" / "7.5" / 7.5 -> 7.5 ; vazio -> null ; inválido -> NaN
  function lerNota(v) {
    const s = String(v ?? "").trim().replace(",", ".");
    if (!s) return null;
    const n = Number(s);
    return isNaN(n) || n < 0 || n > 10 ? NaN : Math.round(n * 10) / 10; // uma casa decimal (9,0 · 8,7)
  }
  const lerBimestre = (v) => { const d = (norm(v).match(/[1-4]/) || [])[0]; return d ? +d : null; };

  // Título curto de coluna ("Aluno", "Aluno (a)", "Nome do estudante"), não uma frase de instrução
  const acharCabecalho = (linhas) => linhas.slice(0, 20).findIndex((l) => (l || []).some((c) => /^(aluno|estudante|nome)/.test(norm(c)) && norm(c).length <= 25));

  // Planilha com uma aba por turma: Turma, Componente e Bimestre ficam no topo da aba ("Turma:" e o valor ao lado).
  // Se não houver "Turma:", usa o nome da aba quando ele for uma turma (ex.: "3ª SÉRIE P").
  function lerTopo(linhas, iCab, nomeAba) {
    const meta = {};
    for (const l of linhas.slice(0, iCab)) {
      (l || []).forEach((c, i) => {
        const h = norm(c).replace(/:$/, "").trim();
        const valor = () => (l.slice(i + 1).find((v) => String(v ?? "").trim()) ?? "").toString().trim();
        if (h === "turma" && !meta.turma) meta.turma = valor();
        else if (/^componente( curricular)?$/.test(h) && !meta.componente) meta.componente = valor();
        else if (h === "bimestre" && !meta.bimestre) { const v = valor(); if (!/^←/.test(v)) meta.bimestre = lerBimestre(v); } // "← vem da aba 2ª SÉRIE H" não é o bimestre
      });
    }
    if (!meta.turma && nomeAba && /\d\s*[ªaº°o]?\s*serie\s*-?\s*[a-z]\b/.test(norm(nomeAba))) meta.turma = nomeAba.trim();
    return meta;
  }

  function montarGrupos(linhas, bimestreEscolhido, nomeAba) {
    const erros = [];
    const iCab = acharCabecalho(linhas);
    if (iCab < 0) return { grupos: [], erros: ["Não achei o cabeçalho: precisa ter uma coluna Aluno (ou Estudante)."], semCabecalho: true };
    const col = lerCabecalho(linhas[iCab]);
    const meta = lerTopo(linhas, iCab, nomeAba);
    if (col.turma === undefined && !meta.turma) erros.push("Falta a turma (coluna Turma, ou \"Turma:\" no topo da aba).");
    if (col.componente === undefined && !meta.componente) erros.push("Falta o componente (coluna Componente, ou \"Componente:\" no topo da aba).");
    if (col.bimestre === undefined && !meta.bimestre && bimestreEscolhido === "planilha") erros.push("Falta o bimestre: ponha \"Bimestre:\" e o número no topo da aba (ex.: Bimestre: 3).");
    if (!Object.keys(col.notas).length) erros.push("Não achei nenhuma coluna de nota (ex.: Nota 1ª Unid).");
    if (erros.length) return { grupos: [], erros };

    const grupos = new Map();
    let turma = meta.turma || "", componente = meta.componente || "", bimestreAnterior = meta.bimestre || null; // célula vazia repete a linha de cima
    for (let i = iCab + 1; i < linhas.length; i++) {
      const l = linhas[i] || [];
      if (!l.some((c) => String(c ?? "").trim())) continue;
      turma = String(l[col.turma] ?? "").trim() || turma;
      componente = String(l[col.componente] ?? "").trim() || componente;
      let bimestre = bimestreEscolhido !== "planilha" ? +bimestreEscolhido : lerBimestre(l[col.bimestre]) || bimestreAnterior;
      bimestreAnterior = bimestre;
      const nome = String(l[col.aluno] ?? "").trim();
      if (!nome || !/[a-z]/i.test(nome)) continue; // vazio, número ou conta (ex.: total de reprovados)
      if (!turma || !componente || !bimestre) { erros.push(`Linha ${i + 1}: falta turma, componente ou bimestre`); continue; }
      const chave = norm(turma) + "|" + norm(componente) + "|" + bimestre;
      if (!grupos.has(chave)) grupos.set(chave, { turma, componente, bimestre, turmaId: null, estado: "pendente", msg: "", alunos: [], todos: [] });
      const g = grupos.get(chave);
      if (g.todos.some((n) => norm(n) === norm(nome))) { erros.push(`Linha ${i + 1}: ${nome} aparece duas vezes em ${turma}`); continue; }
      g.todos.push(nome); // lista completa, para comparar com o SIAGE
      const notas = {};
      for (const [fc, ci] of Object.entries(col.notas)) {
        if (l[ci] === SEM_VALOR) continue; // fórmula sem valor calculado: não sabemos a nota, não mexe no SIAGE
        const n = lerNota(l[ci]);
        // 09/12 (professor): célula em branco = campo em branco no SIAGE (apaga a nota que estiver lá)
        if (n === null) { notas[fc] = null; continue; }
        if (isNaN(n)) { erros.push(`Linha ${i + 1} (${nome}): nota "${l[ci]}" inválida (use de 0 a 10)`); continue; }
        notas[fc] = n;
      }
      if (!Object.keys(notas).length) continue;
      g.alunos.push({ nome, notas });
    }
    return { grupos: [...grupos.values()], erros };
  }

  // Compara os nomes do SIAGE com os da planilha; sugere o nome mais parecido para erro de digitação
  function distancia(a, b) {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++)
      for (let j = 1; j <= b.length; j++)
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length];
  }
  // Devolve o nome mais parecido e se a semelhança é alta (pode corrigir sozinho) ou duvidosa (só avisar)
  function parecidoComCerteza(nome, opcoes) {
    const n = norm(nome), pal = n.split(" ");
    let melhor = null, nota = Infinity;
    for (const o of opcoes) {
      const m = norm(o), pm = m.split(" ");
      const dist = distancia(n, m);
      // mesmo primeiro nome e um nome contém todas as palavras do outro (ex.: faltou um sobrenome)
      const contido = pal[0] === pm[0] && (pal.every((p) => pm.includes(p)) || pm.every((p) => pal.includes(p)));
      const valor = contido ? 0.5 : dist <= Math.max(2, Math.round(Math.max(n.length, m.length) * 0.15)) ? dist : Infinity;
      if (valor < nota) { nota = valor; melhor = o; }
    }
    return { nome: melhor, certo: nota <= 2 };
  }
  function compararAlunos(doSiage, daPlanilha) {
    const s = new Set(doSiage.map(norm)), p = new Set(daPlanilha.map(norm));
    const soSiage = doSiage.filter((n) => !p.has(norm(n)));
    const soPlanilha = daPlanilha.filter((n) => !s.has(norm(n))).map((nome) => {
      const p = parecidoComCerteza(nome, soSiage);
      return { nome, parecido: p.nome, certo: !!p.nome && p.certo };
    });
    return { soSiage, soPlanilha, iguais: doSiage.length - soSiage.length };
  }

  // Cópia atualizada de uma aba da planilha do professor, a partir da comparação com o SIAGE.
  // Nunca apaga linha: corrige a grafia quando a semelhança é alta e acrescenta no fim de cada turma quem falta.
  // Marca tudo numa coluna nova "Atualização SIAGE". `jaAcrescentados` evita repetir a turma em outra aba.
  // ---------- Planilha de outro modelo usada só como referência das turmas ----------
  // Ex.: abas com "2º Ano H" no topo, ou "ISC" / "Práticas Integradoras 1" no lugar da turma.
  const RE_TURMA_REF = /(\d)\s*[ºª°o]?\s*(?:ano|s[ée]rie)\s*-?\s*([a-z])\b/i;
  const ROMANOS = { 1: "i", 2: "ii", 3: "iii", 4: "iv", 5: "v" };
  const SIGLAS = { isc: "inovacao social e cientifica" };
  function normComp(c) {
    let n = norm(c).replace(/\s+(\d)$/, (m, d) => " " + (ROMANOS[d] || d));
    return SIGLAS[n] || n;
  }
  function referenciaDeAbas(abas) {
    const turmas = new Map(), textos = new Map();
    for (const aba of abas) {
      const linhas = aba.linhas || [];
      // só o que está acima do cabeçalho (linha com Nº / Aluno)
      const fim = linhas.findIndex((l) => (l || []).some((c) => /^(n|no|nº|n°|aluno|estudante|nome)\b/.test(norm(c)) && norm(c).length <= 25));
      if (fim < 0) continue; // aba sem lista de alunos (ex.: recuperações)
      const celulas = linhas.slice(0, fim).flat().map((c) => String(c ?? "").trim()).filter(Boolean);
      for (const t of celulas) {
        const m = t.match(RE_TURMA_REF);
        if (m) { const k = m[1] + m[2].toUpperCase(); turmas.set(k, { serie: +m[1], letra: m[2].toUpperCase(), rotulo: t }); continue; }
        const n = norm(t);
        if (t.length < 3 || t.length > 40 || /\d{4}|\d{1,2}[-/]\d{1,2}|bimestre|letivo|ensino|ecit|escola|^\d+([.,]\d+)?$/.test(n)) continue;
        textos.set(normComp(t), { original: t, celula: true });
      }
      if (aba.nome && aba.nome.length > 2 && !textos.has(normComp(aba.nome))) textos.set(normComp(aba.nome), { original: aba.nome, celula: false });
    }
    return { turmas: [...turmas.values()], textos: [...textos.entries()].map(([n, t]) => ({ n, ...t })) };
  }
  // Entra na planilha nova? turma/componente como aparecem na Listagem de Turmas do SIAGE
  function combinaReferencia(ref, turma, componente) {
    const c = normComp(componente);
    if (ref.textos.some((t) => t.n === c)) return true; // componente citado (ex.: ISC)
    const m = String(turma).match(/(\d)\s*[ªaº°o]?\s*s[ée]rie\s*-?\s*([a-z])\b/i);
    return !!m && ref.turmas.some((t) => t.serie === +m[1] && t.letra === m[2].toUpperCase());
  }

  const caixaAlta = (s) => String(s ?? "").toLocaleUpperCase("pt-BR");
  function atualizarAba(linhas, grupos, bimestreEscolhido, jaAcrescentados, nomeAba) {
    const resumo = { corrigidos: 0, acrescentados: 0, verificar: 0 };
    let inseridas = 0;
    const iCab = acharCabecalho(linhas);
    if (iCab < 0) return { linhas, resumo, inseridas };
    const col = lerCabecalho(linhas[iCab]);
    const meta = lerTopo(linhas, iCab, nomeAba);
    if (col.aluno === undefined || (col.turma === undefined && !meta.turma) || (col.componente === undefined && !meta.componente)) return { linhas, resumo, inseridas };
    const largura = Math.max(...linhas.map((l) => (l || []).length));
    const cab = [...linhas[iCab]];
    let iStatus = cab.findIndex((c) => /atualizacao siage/.test(norm(c)));
    if (iStatus < 0) { iStatus = largura; cab[iStatus] = "Atualização SIAGE"; }
    const porChave = new Map(grupos.filter((g) => g.comparacao).map((g) => [norm(g.turma) + "|" + norm(g.componente) + "|" + g.bimestre, g]));

    const saida = linhas.slice(0, iCab).map((l) => [...(l || [])]);
    saida.push(cab);
    const ultimaDoGrupo = new Map(); // chave -> posição em `saida` da última linha da turma
    let turma = meta.turma || "", componente = meta.componente || "", bimAnt = meta.bimestre || null;
    for (let i = iCab + 1; i < linhas.length; i++) {
      const l = [...(linhas[i] || [])];
      if (l.some((c) => String(c ?? "").trim())) {
        turma = String(l[col.turma] ?? "").trim() || turma;
        componente = String(l[col.componente] ?? "").trim() || componente;
        const bim = bimestreEscolhido !== "planilha" ? +bimestreEscolhido : lerBimestre(l[col.bimestre]) || bimAnt;
        bimAnt = bim;
        const chave = norm(turma) + "|" + norm(componente) + "|" + bim;
        const g = porChave.get(chave);
        const nome = String(l[col.aluno] ?? "").trim();
        if (/[a-z]/i.test(nome) && nome !== caixaAlta(nome)) l[col.aluno] = caixaAlta(nome); // nomes sempre em CAIXA ALTA
        if (g && nome) {
          const dif = g.comparacao.soPlanilha.find((a) => norm(a.nome) === norm(nome));
          if (dif && dif.certo) { l[col.aluno] = caixaAlta(dif.parecido); l[iStatus] = `NOME CORRIGIDO (era: ${nome})`; resumo.corrigidos++; }
          else if (dif && dif.parecido) { l[iStatus] = `VERIFICAR: no SIAGE talvez seja "${dif.parecido}"`; resumo.verificar++; }
          else if (dif) { l[iStatus] = "NÃO ESTÁ NO SIAGE"; resumo.verificar++; }
        }
        if (g && /[a-z]/i.test(nome)) ultimaDoGrupo.set(chave, saida.length);
      }
      saida.push(l);
    }
    // Acrescenta os alunos que faltam, de baixo para cima para não bagunçar as posições
    const ordem = [...ultimaDoGrupo.entries()].sort((a, b) => b[1] - a[1]);
    for (const [chave, pos] of ordem) {
      if (jaAcrescentados.has(chave)) continue;
      jaAcrescentados.add(chave);
      const g = porChave.get(chave);
      const usados = new Set(g.comparacao.soPlanilha.filter((a) => a.parecido).map((a) => norm(a.parecido)));
      const faltam = g.comparacao.soSiage.filter((n) => !usados.has(norm(n)));
      const novas = faltam.map((nome) => {
        const l = [];
        if (col.turma !== undefined) l[col.turma] = g.turma;
        if (col.componente !== undefined) l[col.componente] = g.componente;
        if (col.bimestre !== undefined) l[col.bimestre] = g.bimestre;
        l[col.aluno] = caixaAlta(nome); l[iStatus] = "ACRESCENTADO DO SIAGE";
        return l;
      });
      resumo.acrescentados += novas.length;
      // Primeiro usa as linhas vagas logo abaixo da turma (com Nº/fórmulas, mas sem nome), assim nada sai do lugar
      let k = pos + 1;
      while (novas.length && k < saida.length) {
        const l = saida[k];
        if (String(l[col.aluno] ?? "").trim()) break;
        if (!l.some((c) => String(c ?? "").trim())) break;
        novas.shift().forEach((v, c) => { if (v !== undefined) l[c] = v; });
        k++;
      }
      inseridas += novas.length;
      saida.splice(k, 0, ...novas);
    }
    return { linhas: saida.map((l) => Array.from({ length: Math.max(l.length, 0) }, (_, k) => l[k] ?? "")), resumo, inseridas };
  }

  // Várias abas (ex.: uma por turma): lê cada uma e junta as turmas
  function montarDeAbas(abas, bimestreEscolhido) {
    const grupos = new Map(), erros = [];
    let lidas = 0;
    for (const aba of abas) {
      const r = montarGrupos(aba.linhas, bimestreEscolhido, aba.nome);
      if (r.semCabecalho) continue; // aba sem lista de alunos (ex.: instruções)
      lidas++;
      erros.push(...r.erros.map((e) => (abas.length > 1 ? `Aba "${aba.nome}": ` : "") + e));
      for (const g of r.grupos) {
        const chave = norm(g.turma) + "|" + norm(g.componente) + "|" + g.bimestre;
        if (!grupos.has(chave)) { grupos.set(chave, g); continue; }
        const j = grupos.get(chave);
        g.todos.forEach((n) => { if (!j.todos.some((x) => norm(x) === norm(n))) j.todos.push(n); });
        g.alunos.forEach((a) => { if (!j.alunos.some((x) => norm(x.nome) === norm(a.nome))) j.alunos.push(a); });
      }
    }
    if (!lidas) erros.push("Não achei o cabeçalho: precisa ter uma coluna Aluno (ou Estudante).");
    return { grupos: [...grupos.values()], erros };
  }

  // Fórmula que só aponta para outra célula (ex.: ='2ª H'!C4): usa o valor da célula apontada,
  // porque o valor guardado no arquivo pode estar desatualizado se a planilha não foi recalculada.
  function resolverReferencias(wb) {
    const ref = /^'?((?:[^'!]|'')+)'?!\$?([A-Z]{1,3})\$?(\d+)$/;
    const valor = (nomeAba, cel, prof) => {
      const c = (wb.Sheets[nomeAba] || {})[cel];
      if (!c) return undefined;
      const m = prof < 10 && c.f && String(c.f).replace(/^=/, "").match(ref);
      if (m) {
        const v = valor(m[1].replace(/''/g, "'"), m[2] + m[3], prof + 1);
        if (v !== undefined) return v;
      }
      return c;
    };
    for (const nome of wb.SheetNames) {
      const ws = wb.Sheets[nome];
      for (const cel of Object.keys(ws)) {
        if (cel[0] === "!" || !ws[cel] || !ws[cel].f) continue;
        const alvo = valor(nome, cel, 0);
        if (alvo && alvo !== ws[cel]) { ws[cel].t = alvo.t; ws[cel].v = alvo.v; delete ws[cel].w; }
      }
    }
    return wb;
  }

  // Célula "Bimestre:" vazia (fórmula que copia da primeira aba, salva sem o valor): usa o bimestre da primeira aba do arquivo
  function completarBimestre(abas) {
    const celula = (linhas) => { for (const l of linhas.slice(0, 20)) { const i = (l || []).findIndex((c) => norm(c).replace(/:$/, "").trim() === "bimestre"); if (i >= 0) return { l, i: i + 1 }; } return null; };
    let base = null;
    for (const a of abas) { const c = celula(a.linhas); if (c && lerBimestre(c.l[c.i])) { base = c.l[c.i]; break; } }
    if (base !== null) for (const a of abas) { const c = celula(a.linhas); if (c && !String(c.l[c.i] ?? "").trim()) c.l[c.i] = base; }
    return abas;
  }
  raiz.Planilha = { SEM_VALOR, contarNotas, contarApagar, completarBimestre, CAMPOS, montarGrupos, montarDeAbas, lerNota, norm, compararAlunos, atualizarAba, caixaAlta, resolverReferencias, referenciaDeAbas, combinaReferencia };
  if (typeof module !== "undefined") module.exports = raiz.Planilha;
})(typeof window !== "undefined" ? window : globalThis);
