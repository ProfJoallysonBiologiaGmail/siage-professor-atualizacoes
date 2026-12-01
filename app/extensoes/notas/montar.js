// Monta (ou completa) a planilha de notas a partir das turmas lidas do SIAGE.
// Com a planilha do professor: corrige/acrescenta alunos nas abas que já existem e cria uma aba para cada turma nova,
// copiando uma aba que já existe (mesmas cores, fórmulas e larguras). Sem planilha: usa o modelo da extensão.
(function (raiz) {
  const { norm } = raiz.Planilha;
  const F = raiz.Formato;

  // Onde ficam cabeçalho, colunas e "Turma:/Componente:/Bimestre:" numa aba (posições absolutas, a partir de 0)
  function analisarAba(ws) {
    if (!ws || !ws["!ref"]) return null;
    const ini = XLSX.utils.decode_range(ws["!ref"]).s;
    const linhas = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: "" });
    const iCab = linhas.findIndex((l) => l.some((c) => /^(aluno|estudante|nome)/.test(norm(c)) && norm(c).length <= 25));
    if (iCab < 0) return null;
    const cab = linhas[iCab].map(norm);
    const colNome = cab.findIndex((c) => /^(aluno|estudante|nome)/.test(c) && c.length <= 25);
    const colNum = cab.findIndex((c) => /^(n|no|nº|n°|num|numero)\.?$/.test(c));
    let ultimaCol = cab.length - 1;
    while (ultimaCol > 0 && !cab[ultimaCol]) ultimaCol--;
    // primeira coluna vazia depois do cabeçalho separa a tabela de um resumo ao lado
    const vazia = cab.findIndex((c, i) => i > colNome && !c);
    if (vazia > 0 && vazia < ultimaCol) ultimaCol = vazia - 1;
    let fim = iCab;
    for (let i = iCab + 1; i < linhas.length; i++) {
      const l = linhas[i] || [];
      if ((colNum >= 0 && typeof l[colNum] === "number") || String(l[colNome] ?? "").trim()) fim = i;
    }
    const topo = {};
    for (let i = 0; i < iCab; i++) (linhas[i] || []).forEach((c, j) => {
      const n = norm(c).replace(/:$/, "");
      const k = n === "turma" ? "turma" : /^componente( curricular)?$/.test(n) ? "componente" : n === "bimestre" ? "bimestre" : null;
      if (k && !topo[k]) topo[k] = { r: i + ini.r, c: j + 1 + ini.c, linha: linhas[i] };
    });
    if (!topo.turma || !topo.componente) return null;
    const turma = String((linhas[topo.turma.r - ini.r] || []).slice(topo.turma.c - ini.c).find((v) => String(v).trim()) || "").trim();
    const componente = String((linhas[topo.componente.r - ini.r] || []).slice(topo.componente.c - ini.c).find((v) => String(v).trim()) || "").trim();
    return { cab: iCab + ini.r, colNome: colNome + ini.c, colNum: colNum >= 0 ? colNum + ini.c : -1, ultimaCol: ultimaCol + ini.c, fim: fim + ini.r, topo, turma, componente, ini };
  }

  const ROMANO = /^(i|ii|iii|iv|v|vi)$/;
  function sigla(comp) {
    const p = norm(comp).split(" ").filter(Boolean);
    const rom = p.filter((w) => ROMANO.test(w)).map((w) => w.toUpperCase());
    const ini = p.filter((w) => !ROMANO.test(w) && w.length > 2).map((w) => w[0].toUpperCase()).join("");
    return [ini, ...rom].join(" ");
  }
  function nomeDeAba(turma, comp, principal, usados) {
    let base = (norm(comp) === principal ? turma : `${turma} - ${sigla(comp)}`).replace(/[\[\]:*?/\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 31) || "Turma";
    let nome = base, k = 2;
    while (usados.has(norm(nome))) nome = `${base.slice(0, 27)} (${k++})`;
    usados.add(norm(nome));
    return nome;
  }
  const citarAba = (nome) => `'${nome.replace(/'/g, "''")}'`;

  // job: trabalho terminado no modo "montar"; arquivo: bytes da planilha do professor (ou null); modelo: bytes do modelo da extensão
  function montarPlanilha(job, arquivo, modelo) {
    const base = arquivo || modelo;
    const wb = raiz.Planilha.resolverReferencias(XLSX.read(base, { type: "array" }));
    const ctx = F.abrir(base);
    const resumo = { corrigidos: 0, acrescentados: 0, verificar: 0, abasNovas: [], semEspaco: [], abasTiradas: [] };

    // 1) Abas que já existem: mesmos nomes corrigidos/alunos que faltavam (só nas linhas vagas, para não mexer em nada)
    const abasTurma = [];
    const bimTodas = +(job.bimestreMontar || (job.grupos.find((g) => g.bimestre) || {}).bimestre) || null;
    if (arquivo) {
      const ja = new Set();
      for (const nomeAba of wb.SheetNames) {
        const ws = wb.Sheets[nomeAba];
        const info = analisarAba(ws);
        // Aba de turma que o SIAGE diz não ter avaliação neste bimestre: sai da planilha baixada
        if (info && job.grupos.some((g) => g.estado === "fora" && !g.novo && norm(g.turma) === norm(info.turma) && norm(g.componente) === norm(info.componente))) {
          F.removerAba(ctx, nomeAba);
          resumo.abasTiradas.push(nomeAba);
          continue;
        }
        if (info) abasTurma.push({ nome: nomeAba, info });
        const linhas = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: "" });
        const r = raiz.Planilha.atualizarAba(linhas, job.grupos, "planilha", ja, nomeAba);
        if (r.inseridas || r.linhas.length !== linhas.length) { resumo.semEspaco.push(nomeAba); continue; }
        Object.keys(resumo).forEach((k) => typeof resumo[k] === "number" && (resumo[k] += r.resumo[k]));
        const ini = ws["!ref"] ? XLSX.utils.decode_range(ws["!ref"]).s : { r: 0, c: 0 };
        const edicoes = [];
        r.linhas.forEach((l, i) => l.forEach((v, c) => { if (v !== ((linhas[i] || [])[c] ?? "")) edicoes.push({ r: i + ini.r, c: c + ini.c, v }); }));
        if (edicoes.length) F.gravarArq(ctx, ctx.abas[nomeAba], F.editarAba(F.lerArq(ctx, ctx.abas[nomeAba]), edicoes));
      }
      // O número do bimestre fica digitado em todas as abas (sem fórmula que copia da primeira aba)
      if (bimTodas) for (const a of abasTurma) {
        const b = a.info.topo.bimestre;
        if (!b) continue;
        const ed = [{ r: b.r, c: b.c, v: bimTodas }];
        (b.linha || []).forEach((v, j) => { if (/^←/.test(String(v))) ed.push({ r: b.r, c: j + a.info.ini.c, v: "← bimestre desta aba" }); });
        F.gravarArq(ctx, ctx.abas[a.nome], F.editarAba(F.lerArq(ctx, ctx.abas[a.nome]), ed));
      }
    }

    // 2) Turmas do SIAGE que ainda não têm aba
    const novos = job.grupos.filter((g) => g.novo && g.estado === "ok" && g.siage && g.siage.length)
      .sort((a, b) => (a.turma + a.componente).localeCompare(b.turma + b.componente, "pt-BR", { numeric: true }));
    const contagem = {};
    job.grupos.forEach((g) => { contagem[norm(g.componente)] = (contagem[norm(g.componente)] || 0) + 1; });
    const principal = Object.entries(contagem).sort((a, b) => b[1] - a[1])[0]?.[0];
    const usados = new Set(wb.SheetNames.map(norm));
    let primeira = abasTurma[0]; // a aba de onde as outras copiam o bimestre
    let modeloLivre = null;
    if (!arquivo) {
      const nomeModelo = wb.SheetNames.find((n) => analisarAba(wb.Sheets[n]));
      modeloLivre = { nome: nomeModelo, info: analisarAba(wb.Sheets[nomeModelo]), xml: F.lerArq(ctx, ctx.abas[nomeModelo]) };
      usados.delete(norm(nomeModelo));
    }
    let depoisDe = abasTurma.length ? abasTurma[abasTurma.length - 1].nome : null;
    for (const g of novos) {
      // Aba usada como molde: a do mesmo componente, senão a primeira turma da planilha, senão o modelo
      const molde = modeloLivre || abasTurma.find((a) => norm(a.info.componente) === norm(g.componente)) || abasTurma[0];
      const xmlMolde = modeloLivre ? modeloLivre.xml : F.lerArq(ctx, ctx.abas[molde.nome]);
      const info = molde.info;
      const nome = nomeDeAba(g.turma, g.componente, principal, usados);
      const celulas = [
        { r: info.topo.turma.r, c: info.topo.turma.c, v: g.turma },
        { r: info.topo.componente.r, c: info.topo.componente.c, v: g.componente },
      ];
      if (info.topo.bimestre) {
        const b = info.topo.bimestre;
        // Número do bimestre digitado em todas as abas (o professor pediu: nada de fórmula copiando da primeira aba)
        celulas.push({ r: b.r, c: b.c, v: +g.bimestre || bimTodas });
        (b.linha || []).forEach((v, j) => {
          if (/^←/.test(String(v))) celulas.push({ r: b.r, c: j + info.ini.c, v: "← bimestre desta aba" });
        });
      }
      const xml = F.clonarAba(xmlMolde, { cab: info.cab, fim: info.fim, ultimaCol: info.ultimaCol, colNum: info.colNum, colNome: info.colNome, alunos: g.siage.map(raiz.Planilha.caixaAlta), extra: 5, celulas });
      if (modeloLivre && !modeloLivre.usado) {
        // A primeira turma ocupa a própria aba do modelo
        F.gravarArq(ctx, ctx.abas[modeloLivre.nome], xml);
        F.renomearAba(ctx, modeloLivre.nome, nome);
        modeloLivre.usado = true;
        modeloLivre = { ...modeloLivre }; // continua servindo de molde para as próximas (xml original guardado)
      } else {
        F.adicionarAba(ctx, nome, xml, depoisDe);
      }
      depoisDe = nome;
      if (!primeira) primeira = { nome, info };
      resumo.abasNovas.push(`${nome} (${g.siage.length} alunos)`);
    }
    F.recalcularAoAbrir(ctx);
    F.selecionarPrimeiraAba(ctx);
    return { bytes: F.salvar(ctx), resumo };
  }

  raiz.Montar = { montarPlanilha, analisarAba, nomeDeAba, sigla };
})(typeof window !== "undefined" ? window : globalThis);
