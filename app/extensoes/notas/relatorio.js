// Relatório do lançamento de notas (.xlsx com as mesmas cores da planilha de notas).
// O SheetJS mini não grava estilos, então o arquivo é montado à mão: styles.xml próprio + uma aba escrita em XML.
(function (raiz) {
  const enc = new TextEncoder();
  const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const col = (c) => XLSX.utils.encode_col(c);
  const alta = (s) => String(s ?? "").toLocaleUpperCase("pt-BR");

  // Índices de estilo (cellXfs) definidos em ESTILOS
  const E = { normal: 0, titulo: 1, secao: 2, cab: 3, cel: 4, celCentro: 5, rotulo: 6, numero: 7, erro: 8, ok: 9, aviso: 10, turma: 11, sub: 12, numeroVerde: 13, numeroVermelho: 14 };
  const ESTILOS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="9">
<font><sz val="11"/><name val="Calibri"/></font>
<font><b/><sz val="14"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
<font><b/><sz val="12"/><color rgb="FF1E3A8A"/><name val="Calibri"/></font>
<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
<font><b/><sz val="11"/><color rgb="FF334155"/><name val="Calibri"/></font>
<font><b/><sz val="12"/><color rgb="FF111827"/><name val="Calibri"/></font>
<font><b/><sz val="11"/><color rgb="FFB91C1C"/><name val="Calibri"/></font>
<font><b/><sz val="11"/><color rgb="FF15803D"/><name val="Calibri"/></font>
<font><i/><sz val="10"/><color rgb="FF64748B"/><name val="Calibri"/></font>
</fonts>
<fills count="6">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF1E3A8A"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF2563EB"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFDBEAFE"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFFEF3C7"/></patternFill></fill>
</fills>
<borders count="2">
<border><left/><right/><top/><bottom/><diagonal/></border>
<border><left style="thin"><color rgb="FFCBD5E1"/></left><right style="thin"><color rgb="FFCBD5E1"/></right><top style="thin"><color rgb="FFCBD5E1"/></top><bottom style="thin"><color rgb="FFCBD5E1"/></bottom><diagonal/></border>
</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="15">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="3" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="right"/></xf>
<xf numFmtId="0" fontId="5" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>
<xf numFmtId="0" fontId="6" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="7" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="5" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="4" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf numFmtId="0" fontId="8" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="7" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>
<xf numFmtId="0" fontId="6" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

  // job: trabalho de lançamento terminado. Devolve os bytes do .xlsx
  function relatorioLancamento(job, agora = new Date()) {
    const linhas = []; // cada linha: [{v, s}] por coluna
    const mescla = [];
    let r = 0;
    const add = (cels, alturaLinha) => { linhas.push({ cels, ht: alturaLinha }); return r++; };
    const vazia = () => add([]);
    const NC = 5; // colunas A..E

    const grupos = job.grupos;
    const lancadas = grupos.filter((g) => g.estado === "ok" && g.rel);
    const comErro = grupos.filter((g) => g.estado === "erro");
    const naoFeitas = grupos.filter((g) => g.estado === "pendente");
    const totalNotas = lancadas.reduce((n, g) => n + (g.rel.digitadas || 0), 0);
    const erros = grupos.flatMap((g) => (g.rel && g.rel.erros ? g.rel.erros.map((e) => ({ g, ...e })) : []));
    const semNota = grupos.filter((g) => g.rel && g.rel.semNota && g.rel.semNota.length);
    const totalSemNota = semNota.reduce((n, g) => n + g.rel.semNota.length, 0);
    const bims = [...new Set(grupos.map((g) => g.bimestre + "º"))].join(", ");
    const quando = agora.toLocaleDateString("pt-BR") + " " + agora.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

    // Título
    mescla.push(`A1:${col(NC - 1)}1`);
    add([{ v: `Relatório do lançamento de notas · ${bims} Bimestre`, s: E.titulo }], 28);
    add([{ v: `Gerado em ${quando}${job.parcial ? " · só Salvar Parcialmente" : ""}`, s: E.sub }]);
    vazia();

    // Resumo
    add([{ v: "Resumo", s: E.secao }]);
    const resumo = [
      ["Notas lançadas no SIAGE:", totalNotas, E.numeroVerde],
      ["Turmas com notas registradas:", `${lancadas.length} de ${grupos.length}`, E.numeroVerde],
      ["Turmas com erro (nada salvo):", comErro.length, comErro.length ? E.numeroVermelho : E.numero],
      ...(grupos.some((g) => g.estado === "ok" && g.parcialAuto) ? [["Turmas só salvas parcialmente (lançar de novo depois dos bimestres anteriores):", grupos.filter((g) => g.estado === "ok" && g.parcialAuto).length, E.numeroVermelho]] : []),
      ["Alunos com erro no preenchimento:", erros.length, erros.length ? E.numeroVermelho : E.numero],
      ["Alunos sem nota digitada:", totalSemNota, E.numero],
    ];
    if (naoFeitas.length) resumo.push(["Turmas não processadas:", naoFeitas.length, E.numeroVermelho]);
    for (const [rot, v, s] of resumo) { add([{ v: rot, s: E.rotulo }, { v: "", s: E.rotulo }, { v, s }]); mescla.push(`A${r}:B${r}`); }
    vazia();

    // Turmas
    add([{ v: "Turmas", s: E.secao }]);
    add(["Turma", "Componente", "Situação", "Notas lançadas", "Observação"].map((v) => ({ v, s: E.cab })), 20);
    for (const g of grupos) {
      const situacao = g.estado === "ok" && g.parcialAuto ? "SÓ SALVA PARCIALMENTE (não lançada)" : g.estado === "erro" && g.bloqueado ? "NADA SALVO (bimestres anteriores)" : g.estado === "ok" ? (g.rel ? "Lançada" : "Já estava lançada") : g.estado === "erro" ? "Erro" : "Não processada";
      const obs = g.estado === "ok" && g.rel ? [g.rel.erros.length ? `${g.rel.erros.length} aluno(s) com erro` : "", g.rel.semNota.length ? `${g.rel.semNota.length} sem nota` : ""].filter(Boolean).join(" · ") : g.estado === "erro" ? (g.msg || "") : "";
      add([
        { v: g.turma, s: E.cel }, { v: g.componente, s: E.cel },
        { v: situacao, s: g.estado === "ok" ? E.ok : g.estado === "erro" ? E.erro : E.aviso },
        { v: g.rel ? g.rel.digitadas : 0, s: E.celCentro }, { v: obs, s: E.cel },
      ]);
    }
    vazia();

    // Alunos com erro
    add([{ v: "Alunos com erro no preenchimento", s: E.secao }]);
    if (!erros.length) add([{ v: "Nenhum erro.", s: E.sub }]);
    else {
      add(["Turma", "Componente", "Aluno", "Problema"].map((v) => ({ v, s: E.cab })), 20);
      mescla.push(`D${r}:E${r}`);
      for (const e of erros) {
        add([{ v: e.g.turma, s: E.cel }, { v: e.g.componente, s: E.cel }, { v: alta(e.aluno), s: E.cel }, { v: e.problema, s: E.erro }, { v: "", s: E.erro }]);
        mescla.push(`D${r}:E${r}`);
      }
    }
    vazia();

    // Alunos sem nota digitada, agrupados por turma
    add([{ v: "Alunos sem nota digitada", s: E.secao }]);
    if (!semNota.length) add([{ v: "Todos os alunos das turmas lançadas receberam nota.", s: E.sub }]);
    for (const g of semNota) {
      add([{ v: `${g.turma} · ${g.componente}`, s: E.turma }, { v: "", s: E.turma }, { v: `${g.rel.semNota.length} aluno(s)`, s: E.turma }]);
      mescla.push(`A${r}:B${r}`);
      g.rel.semNota.forEach((n, i) => add([{ v: i + 1, s: E.celCentro }, { v: alta(n), s: E.cel }, { v: "", s: E.cel }]) && mescla.push(`B${r}:C${r}`));
    }

    // Larguras pelo conteúdo
    // (rótulos do resumo, títulos e textos longos que quebram linha não alargam a coluna)
    const larg = [14, 16, 18, 14, 34];
    linhas.forEach((l) => l.cels.forEach((c, j) => {
      if (!c || [E.titulo, E.secao, E.sub, E.turma, E.rotulo, E.erro].includes(c.s) || j >= 3) return;
      larg[j] = Math.min(45, Math.max(larg[j], String(c.v ?? "").length + 2));
    }));

    // Os rótulos do resumo ocupam A:B juntas: as duas precisam caber o rótulo mais longo (negrito ocupa mais)
    const maiorRotulo = Math.max(...resumo.map((x) => x[0].length));
    const falta = Math.ceil(maiorRotulo * 1.15) + 2 - (larg[0] + larg[1]);
    if (falta > 0) { larg[0] += Math.ceil(falta / 2); larg[1] += Math.floor(falta / 2); }

    const linhasXml = linhas.map((l, i) => {
      const cels = l.cels.map((c, j) => {
        if (c === undefined || c === null) return "";
        const ref = col(j) + (i + 1);
        if (typeof c.v === "number") return `<c r="${ref}" s="${c.s}"><v>${c.v}</v></c>`;
        return `<c r="${ref}" s="${c.s}" t="inlineStr"><is><t xml:space="preserve">${esc(c.v)}</t></is></c>`;
      }).join("");
      return `<row r="${i + 1}"${l.ht ? ` ht="${l.ht}" customHeight="1"` : ""}>${cels}</row>`;
    }).join("");
    const aba = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
<sheetViews><sheetView workbookViewId="0" showGridLines="0" tabSelected="1"/></sheetViews>
<sheetFormatPr defaultRowHeight="15"/>
<cols>${larg.map((w, j) => `<col min="${j + 1}" max="${j + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>
<sheetData>${linhasXml}</sheetData>
<mergeCells count="${mescla.length}">${mescla.map((m) => `<mergeCell ref="${m}"/>`).join("")}</mergeCells>
<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>
<pageSetup orientation="portrait" fitToWidth="1" fitToHeight="0"/>
</worksheet>`;

    // Esqueleto de .xlsx feito pelo SheetJS; troco a aba e os estilos
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[""]]), "Relatório");
    const ctx = raiz.Formato.abrir(new Uint8Array(XLSX.write(wb, { bookType: "xlsx", type: "array" })));
    raiz.Formato.gravarArq(ctx, ctx.abas["Relatório"], aba);
    raiz.Formato.gravarArq(ctx, "/xl/styles.xml", ESTILOS);
    return raiz.Formato.salvar(ctx);
  }

  raiz.Relatorio = { relatorioLancamento };
})(typeof window !== "undefined" ? window : globalThis);
