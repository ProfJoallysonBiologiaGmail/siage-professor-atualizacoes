// Grava a planilha de registro de aulas: uma aba "Instruções" (com o prompt para IA), uma aba por turma·componente
// (todas as datas de aula do ano, com espaço para o conteúdo) e uma aba escondida com a lista de metodologias.
// O SheetJS mini não grava estilos nem listas suspensas, então o .xlsx é montado aqui: XML + zip sem compressão.
(function (raiz) {
  const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const col = (j) => (j < 26 ? "" : String.fromCharCode(64 + Math.floor(j / 26))) + String.fromCharCode(65 + (j % 26));

  // As 16 metodologias da lista do SIAGE (tela Registro de Aula, aula avulsa)
  const METODOLOGIAS = [
    "Apresentação de trabalhos pelos estudantes", "Atividades de Práticas Integradoras", "Aula contextualizada",
    "Aula de campo", "Aula dialogada", "Aula em laboratório didático",
    "Aula em laboratório educacional de Ciências (Química, Física, Biologia e Matemática)",
    "Aula em laboratório educacional de informática", "Aula em laboratório técnico", "Aula prática", "Avaliação",
    "Evento escolar", "Momento comemorativo da turma", "Outros", "Participação em eventos", "Visita técnica",
  ];
  const CABECALHO = ["Data", "Dia", "Tempos", "Bimestre", "Calendário", "Turma", "Componente", "Objetos de Conhecimento", "Metodologia", "Observações"];
  const LARGURAS = [12, 6, 8, 9, 42, 11, 22, 62, 30, 40];
  const COL = { obj: "H", met: "I", obs: "J", ult: "J" };
  const LIMITE = 200; // o SIAGE aceita até 200 letras em Objetos de Conhecimento e em Observações

  const TABELA_CRC = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = TABELA_CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

  // Zip "stored" (sem compressão): suficiente para o Excel abrir
  function zip(arquivos) {
    const enc = new TextEncoder(), partes = [], central = [];
    let pos = 0;
    for (const [nome, texto] of arquivos) {
      const n = enc.encode(nome), d = enc.encode(texto), crc = crc32(d);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true);
      h.setUint32(14, crc, true); h.setUint32(18, d.length, true); h.setUint32(22, d.length, true); h.setUint16(26, n.length, true);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
      c.setUint32(16, crc, true); c.setUint32(20, d.length, true); c.setUint32(24, d.length, true); c.setUint16(28, n.length, true); c.setUint32(42, pos, true);
      partes.push(new Uint8Array(h.buffer), n, d);
      central.push(new Uint8Array(c.buffer), n);
      pos += 30 + n.length + d.length;
    }
    const tam = central.reduce((s, p) => s + p.length, 0);
    const fim = new DataView(new ArrayBuffer(22));
    fim.setUint32(0, 0x06054b50, true); fim.setUint16(8, arquivos.length, true); fim.setUint16(10, arquivos.length, true);
    fim.setUint32(12, tam, true); fim.setUint32(16, pos, true);
    return new Blob([...partes, ...central, new Uint8Array(fim.buffer)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  }

  // ---------- Estilos ----------
  const FONTES = [
    '<sz val="11"/><name val="Calibri"/>',                                   // 0 normal
    '<b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/>',         // 1 branco negrito
    '<b/><sz val="14"/><color rgb="FF1D4ED8"/><name val="Calibri"/>',         // 2 título azul
    '<b/><sz val="12"/><color rgb="FF1F2937"/><name val="Calibri"/>',         // 3 subtítulo
    '<b/><sz val="11"/><name val="Calibri"/>',                               // 4 rótulo
    '<b/><sz val="22"/><color rgb="FFFFFFFF"/><name val="Calibri"/>',         // 5 faixa grande
    '<sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/>',             // 6 faixa pequena
    '<b/><sz val="14"/><color rgb="FFFFFFFF"/><name val="Calibri"/>',         // 7 título de cartão
    '<b/><sz val="14"/><color rgb="FFBE185D"/><name val="Calibri"/>',         // 8 seção
    '<b/><sz val="12"/><color rgb="FFFFFFFF"/><name val="Calibri"/>',         // 9 bimestre
    '<i/><sz val="10"/><color rgb="FF6B7280"/><name val="Calibri"/>',         // 10 nota
    '<b/><sz val="11"/><color rgb="FF9A3412"/><name val="Calibri"/>',         // 11 reta final
    '<b/><sz val="11"/><color rgb="FF991B1B"/><name val="Calibri"/>',         // 12 última aula
    '<b/><sz val="11"/><color rgb="FF075985"/><name val="Calibri"/>',         // 13 início
    '<b/><sz val="20"/><color rgb="FFFFFFFF"/><name val="Calibri"/>',         // 14 OPÇÃO A/B
    '<sz val="13"/><color rgb="FFFFFFFF"/><name val="Calibri"/>',             // 15 subtítulo da opção
  ];
  const PREENCH = ["2F5597", "FFF7D6", "BE185D", "4338CA", "EEF2FF", "15803D", "DCFCE7", "0284C7", "7C3AED", "D97706", "DC2626", "F9FAFB", "FFEDD5", "FEE2E2", "E0F2FE", "FCE7F3"];
  const P = (cor) => PREENCH.indexOf(cor) + 2; // 0 e 1 são os preenchimentos padrão do Excel
  // [fonte, preenchimento, borda, texto?, alinhamento]
  const AL = { cc: '<alignment horizontal="center" vertical="center" wrapText="1"/>', topo: '<alignment vertical="top"/>', qt: '<alignment vertical="top" wrapText="1"/>', vc: '<alignment vertical="center" wrapText="1"/>' };
  const XFS = [
    [0, 0, 0, 0, ""],                          // 0 normal
    [1, P("2F5597"), 1, 1, AL.cc],             // 1 cabeçalho azul
    [0, 0, 1, 1, AL.topo],                     // 2 texto
    [0, P("FFF7D6"), 1, 1, AL.qt],             // 3 amarelo com quebra (para preencher)
    [2, 0, 0, 0, ""],                          // 4 título
    [0, 0, 0, 0, AL.qt],                       // 5 parágrafo
    [3, 0, 0, 0, AL.qt],                       // 6 subtítulo
    [0, P("FFF7D6"), 1, 1, AL.qt],             // 7 caixa amarela
    [4, 0, 0, 0, ""],                          // 8 rótulo
    [5, P("BE185D"), 0, 0, AL.cc],             // 9 faixa grande
    [6, P("BE185D"), 0, 0, AL.cc],             // 10 faixa pequena
    [7, P("4338CA"), 0, 0, AL.cc],             // 11 título opção A
    [0, P("EEF2FF"), 0, 0, AL.qt],             // 12 corpo opção A
    [7, P("15803D"), 0, 0, AL.cc],             // 13 título opção B
    [0, P("DCFCE7"), 0, 0, AL.qt],             // 14 corpo opção B
    [8, 0, 0, 0, '<alignment vertical="bottom"/>'], // 15 seção
    [9, P("0284C7"), 0, 0, AL.cc],             // 16 1º bimestre
    [9, P("7C3AED"), 0, 0, AL.cc],             // 17 2º bimestre
    [9, P("D97706"), 0, 0, AL.cc],             // 18 3º bimestre
    [9, P("DC2626"), 0, 0, AL.cc],             // 19 4º bimestre
    [0, P("F9FAFB"), 1, 0, AL.qt],             // 20 texto do prompt
    [10, 0, 0, 0, AL.qt],                      // 21 nota
    [0, P("FFEDD5"), 1, 1, AL.topo],           // 22 linha da reta final
    [11, P("FFEDD5"), 1, 1, AL.qt],            // 23 calendário: reta final
    [0, P("FEE2E2"), 1, 1, AL.topo],           // 24 linha da última aula
    [12, P("FEE2E2"), 1, 1, AL.qt],            // 25 calendário: última aula
    [0, P("E0F2FE"), 1, 1, AL.topo],           // 26 linha do início
    [13, P("E0F2FE"), 1, 1, AL.qt],            // 27 calendário: início
    [0, 0, 1, 1, AL.qt],                       // 28 calendário comum
    [0, P("FCE7F3"), 1, 0, AL.vc],             // 29 lista de abas
    [4, P("FCE7F3"), 1, 0, AL.vc],             // 30 lista de abas (nome)
    [14, P("4338CA"), 0, 0, '<alignment horizontal="center" vertical="bottom"/>'], // 31 OPÇÃO A
    [15, P("4338CA"), 0, 0, '<alignment horizontal="center" vertical="top" wrapText="1"/>'], // 32 subtítulo A
    [14, P("15803D"), 0, 0, '<alignment horizontal="center" vertical="bottom"/>'], // 33 OPÇÃO B
    [15, P("15803D"), 0, 0, '<alignment horizontal="center" vertical="top" wrapText="1"/>'], // 34 subtítulo B
  ];
  const ESTILOS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="${FONTES.length}">${FONTES.map((f) => `<font>${f}</font>`).join("")}</fonts>
<fills count="${PREENCH.length + 2}"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${PREENCH.map((c) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/></patternFill></fill>`).join("")}</fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFD1D5DB"/></left><right style="thin"><color rgb="FFD1D5DB"/></right><top style="thin"><color rgb="FFD1D5DB"/></top><bottom style="thin"><color rgb="FFD1D5DB"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="${XFS.length}">${XFS.map(([f, p, b, t, al]) => `<xf numFmtId="${t ? 49 : 0}" fontId="${f}" fillId="${p}" borderId="${b}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">${al}</xf>`).join("")}</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

  const celula = (ref, v, s) => (v === "" || v == null)
    ? `<c r="${ref}" s="${s}"/>`
    : `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;

  // Aba de uma turma: topo com Turma/Componente/quantidade de aulas (como nas planilhas de notas), depois a tabela.
  // aba.linhas: [{ v: [data, dia, tempos, bimestre, calendário, turma, componente, objetos, metodologia, observações], tipo: ""|"inicio"|"reta"|"ultima" }]
  const TOPO = 7; // linha do cabeçalho da tabela
  const ESTILO_MARCA = { inicio: [26, 27], reta: [22, 23], ultima: [24, 25] };
  function abaTurma(aba) {
    const { linhas } = aba, n = linhas.length + TOPO;
    const porBim = {};
    linhas.forEach((l) => { porBim[l.v[3]] = (porBim[l.v[3]] || 0) + 1; });
    const estilo = (j, tipo) => {
      if (j >= 7) return 3;
      const m = ESTILO_MARCA[tipo];
      if (j === 4) return m ? m[1] : 28;
      return m && j < 4 ? m[0] : 2;
    };
    const row = (l, r) => `<row r="${r}">${l.v.map((v, j) => celula(col(j) + r, v, estilo(j, l.tipo))).join("")}</row>`;
    const info = (r, rot, v) => `<row r="${r}">${celula("A" + r, rot, 8)}${celula("C" + r, v, 0)}</row>`;
    const topo = `<row r="1" ht="22" customHeight="1">${celula("A1", `${aba.turma} · ${aba.componente} · Registro de aulas ${aba.ano || ""}`.trim(), 4)}</row>`
      + info(2, "Turma:", aba.turma) + info(3, "Componente:", aba.componente)
      + info(4, "Aulas no ano:", String(linhas.length))
      + info(5, "Aulas por bimestre:", Object.entries(porBim).map(([b, q]) => `${b}: ${q}`).join(" · "));
    const cab = `<row r="${TOPO}" ht="22" customHeight="1">${CABECALHO.map((v, j) => celula(col(j) + TOPO, v, 1)).join("")}</row>`;
    const p = TOPO + 1;
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetViews><sheetView workbookViewId="0"><pane ySplit="${TOPO}" topLeftCell="A${p}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="${COL.obj}${p}" sqref="${COL.obj}${p}"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="15"/>
<cols>${LARGURAS.map((w, j) => `<col min="${j + 1}" max="${j + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>
<sheetData>${topo}${cab}${linhas.map((l, i) => row(l, i + p)).join("")}</sheetData>
<autoFilter ref="A${TOPO}:${COL.ult}${n}"/>
<mergeCells count="4"><mergeCell ref="A2:B2"/><mergeCell ref="A3:B3"/><mergeCell ref="A4:B4"/><mergeCell ref="A5:B5"/></mergeCells>
<dataValidations count="3">
<dataValidation type="list" allowBlank="1" showErrorMessage="1" errorTitle="Metodologia" error="Escolha uma metodologia da lista do SIAGE." sqref="${COL.met}${p}:${COL.met}${n}"><formula1>Listas!$A$1:$A$${METODOLOGIAS.length}</formula1></dataValidation>
<dataValidation type="textLength" operator="lessThanOrEqual" allowBlank="1" showErrorMessage="1" errorTitle="Texto longo" error="O SIAGE aceita até ${LIMITE} letras." sqref="${COL.obj}${p}:${COL.obj}${n} ${COL.obs}${p}:${COL.obs}${n}"><formula1>${LIMITE}</formula1></dataValidation>
<dataValidation type="none" allowBlank="1" showInputMessage="1" promptTitle="Conteúdo da aula" prompt="Escreva o que foi trabalhado nesta aula (até ${LIMITE} letras). Linha em branco não é registrada." sqref="${COL.obj}${p}"/>
</dataValidations>
</worksheet>`;
  }

  // Aba "Instruções", com cara de capa. info = { titulo, subtitulo, opcaoA: [passos], opcaoB: [passos], nota,
  //   bimestres: [{ n, ini, fim, dias }], fimDoAno, abas: [{ nome, componente, aulas }], prompt: [parágrafos], orientacoes }
  // Colunas: A e G margens, B C | D espaço | E F
  const LARG_CAPA = [2, 24, 24, 3, 24, 24, 2];
  const largura = (de, ate) => LARG_CAPA.slice(de, ate + 1).reduce((s, w) => s + w, 0);
  const alturaTexto = (texto, larg, pt = 15) => {
    const cabe = Math.max(10, Math.floor(larg * 1.05));
    const linhas = String(texto).split("\n").reduce((s, l) => s + Math.max(1, Math.ceil(l.length / cabe)), 0);
    return Math.ceil(linhas * pt + 8);
  };
  function abaInstrucoes(info) {
    const linhas = [], juntar = [];
    let r = 0;
    const nova = (cels, ht) => { r++; linhas.push(`<row r="${r}"${ht ? ` ht="${ht}" customHeight="1"` : ""}>${cels.map(([c, v, s]) => celula(c + r, v, s)).join("")}</row>`); return r; };
    const larga = (v, s, ht) => { const k = nova([["B", v, s], ["C", "", s], ["D", "", s], ["E", "", s], ["F", "", s]], ht); juntar.push(`B${k}:F${k}`); return k; };
    const vazia = (ht = 8) => nova([], ht);

    larga(info.titulo, 9, 44);
    larga(info.subtitulo, 10, 24);
    vazia(14);
    larga("Escolha como preencher", 15, 24);
    let k = nova([["B", "OPÇÃO A", 31], ["C", "", 31], ["E", "OPÇÃO B", 33], ["F", "", 33]], 34);
    juntar.push(`B${k}:C${k}`, `E${k}:F${k}`);
    k = nova([["B", "Preencher registros usando IA", 32], ["C", "", 32], ["E", "Preencher registros manualmente", 34], ["F", "", 34]], 26);
    juntar.push(`B${k}:C${k}`, `E${k}:F${k}`);
    const corpoA = info.opcaoA.map((t, i) => `${i + 1}. ${t}`).join("\n\n"), corpoB = info.opcaoB.map((t, i) => `${i + 1}. ${t}`).join("\n\n");
    const ht = Math.max(alturaTexto(corpoA, largura(1, 2)), alturaTexto(corpoB, largura(4, 5))) + 10;
    k = nova([["B", corpoA, 12], ["C", "", 12], ["E", corpoB, 14], ["F", "", 14]], ht);
    juntar.push(`B${k}:C${k}`, `E${k}:F${k}`);
    vazia(6);
    larga(info.nota, 21, alturaTexto(info.nota, largura(1, 5), 14));
    vazia(14);

    larga(`Calendário ${info.ano}`, 15, 24);
    const bims = info.bimestres.slice(0, 4), lugares = ["B", "C", "E", "F"];
    nova(bims.map((b, i) => [lugares[i], `${b.n}º BIMESTRE\n${b.ini} a ${b.fim}\n${b.dias} dias letivos`, 16 + i]), 58);
    vazia(6);
    larga(info.fimDoAno, 21, alturaTexto(info.fimDoAno, largura(1, 5), 14));
    vazia(14);

    larga("Suas turmas nesta planilha", 15, 24);
    for (const a of info.abas) {
      k = nova([["B", a.nome, 30], ["C", a.componente, 29], ["D", "", 29], ["E", "", 29], ["F", `${a.aulas} aulas`, 29]], 20);
      juntar.push(`C${k}:E${k}`);
    }
    vazia(14);

    larga("PROMPT PARA A IA", 15, 24);
    larga("A IA lê o prompt direto daqui. Você só precisa enviar a planilha e pedir para ela seguir o prompt.", 21, 16);
    for (const t of info.prompt) larga(t, 20, alturaTexto(t, largura(1, 5)));
    vazia(14);

    larga("Orientações do professor para a IA (opcional)", 15, 24);
    larga(info.orientacoes, 21, alturaTexto(info.orientacoes, largura(1, 5), 14));
    larga("", 7, 150);

    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
<sheetViews><sheetView workbookViewId="0" tabSelected="1" showGridLines="0"/></sheetViews>
<sheetFormatPr defaultRowHeight="15"/>
<cols>${LARG_CAPA.map((w, j) => `<col min="${j + 1}" max="${j + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>
<sheetData>${linhas.join("")}</sheetData>
<mergeCells count="${juntar.length}">${juntar.map((m) => `<mergeCell ref="${m}"/>`).join("")}</mergeCells>
<pageMargins left="0.5" right="0.5" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>
<pageSetup paperSize="9" orientation="portrait" fitToWidth="1" fitToHeight="0"/>
</worksheet>`;
  }

  function abaListas() {
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetData>${METODOLOGIAS.map((m, i) => `<row r="${i + 1}">${celula("A" + (i + 1), m, 0)}</row>`).join("")}</sheetData>
</worksheet>`;
  }

  // Nome de aba: até 31 letras, sem []:*?/\ e sem repetir
  function nomesDeAba(nomes) {
    const usados = new Set(["instruções", "listas"]);
    return nomes.map((n) => {
      let base = n.replace(/[\[\]:*?\/\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 31) || "Turma";
      let nome = base, k = 2;
      while (usados.has(nome.toLowerCase())) { nome = base.slice(0, 28) + " " + k++; }
      usados.add(nome.toLowerCase());
      return nome;
    });
  }

  // abas: [{ nome, turma, componente, ano, linhas }]; instrucoes: dados da capa (ver abaInstrucoes)
  function gerar(abas, instrucoes) {
    const nomes = nomesDeAba(abas.map((a) => a.nome));
    const folhas = [
      { nome: "Instruções", xml: abaInstrucoes(instrucoes) },
      ...abas.map((a, i) => ({ nome: nomes[i], xml: abaTurma(a) })),
      { nome: "Listas", xml: abaListas(), escondida: true },
    ];
    const tipos = folhas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("");
    const rels = folhas.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("");
    const sheets = folhas.map((f, i) => `<sheet name="${esc(f.nome)}" sheetId="${i + 1}"${f.escondida ? ' state="hidden"' : ""} r:id="rId${i + 1}"/>`).join("");
    const filtros = abas.map((a, i) => `<definedName name="_xlnm._FilterDatabase" localSheetId="${i + 1}" hidden="1">'${esc(nomes[i]).replace(/'/g, "''")}'!$A$${TOPO}:$${COL.ult}$${a.linhas.length + TOPO}</definedName>`).join("");
    return zip([
      ["[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${tipos}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
      ["_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ["xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${sheets}</sheets><definedNames>${filtros}</definedNames></workbook>`],
      ["xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}<Relationship Id="rId${folhas.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
      ["xl/styles.xml", ESTILOS],
      ...folhas.map((f, i) => [`xl/worksheets/sheet${i + 1}.xml`, f.xml]),
    ]);
  }

  function baixar(blob, nome) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = nome; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  raiz.PlanilhaRegistro = { gerar, baixar, METODOLOGIAS, CABECALHO, LIMITE, TOPO };
})(typeof window !== "undefined" ? window : globalThis);
