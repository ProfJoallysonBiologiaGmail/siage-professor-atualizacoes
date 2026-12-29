// Planilha única de notas (29/12/2026): uma aba por turma com os 4 bimestres + prova final, tela INICIO com cartões
// e botões arredondados (macros). Montada do zero a partir das turmas e alunos lidos do SIAGE do professor.
// Também "atualiza" uma planilha única antiga: monta de novo pelo SIAGE e copia tudo o que foi digitado nela.
(function (raiz) {
  const CAMPOS = ["Nota 1ª Unid", "Rec 1ª Unid", "Nota 2ª Unid", "Rec 2ª Unid", "Nota 3ª Unid", "Rec 3ª Unid", "Rec Global"];
  const NFIN = ["Média anual", "Precisa na final", "Prova Final", "Média final", "Situação"];
  // 29/12 (professor): notas do bimestre logo depois dos nomes e as médias à direita
  const ini = (b) => 3 + (b - 1) * 11; // 1º C, 2º N, 3º Y, 4º AJ, final AU
  const FIN = ini(5), MED0 = FIN + 6, H0 = MED0 + 7, LIN1 = 8, EXTRA = 5; // médias BA..BE, área escondida BH
  // planilhas feitas antes da troca tinham o 1º bimestre em I (base 9); a área escondida continua em BH
  const iniDe = (base, b) => base + (b - 1) * 11;
  const ESC = "1F2328", CLARO = "F3F1EC", LAR = "C2410C", LARC = "FFF4E5", CREME = "FAF9F6", LINHA = "E6E2D9", MUDO = "6B665C", VERM = "B91C1C", VERDE = "15803D";
  const L = (n) => { let s = ""; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
  const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const norm = (s) => String(s == null ? "" : s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

  // ---------- estilos ----------
  function Estilos() {
    const fontes = ['<font><sz val="11"/><color theme="1"/><name val="Calibri"/><family val="2"/><scheme val="minor"/></font>'], fundos = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
    const bordas = ["<border><left/><right/><top/><bottom/><diagonal/></border>"], formatos = [], xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'], dxfs = [];
    const idx = (lista, x) => { let i = lista.indexOf(x); if (i < 0) { lista.push(x); i = lista.length - 1; } return i; };
    const fonte = (f = {}) => `<font>${f.b ? "<b/>" : ""}${f.i ? "<i/>" : ""}<sz val="${f.sz || 11}"/><color rgb="FF${f.cor || ESC}"/><name val="${f.nome || "Segoe UI"}"/></font>`;
    const fundo = (c) => (c ? `<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/><bgColor indexed="64"/></patternFill></fill>` : fundos[0]);
    const lado = (n, x) => (x ? `<${n} style="${x[0]}"><color rgb="FF${x[1]}"/></${n}>` : `<${n}/>`);
    const borda = (b) => (b ? `<border>${lado("left", b.l)}${lado("right", b.r)}${lado("top", b.t)}${lado("bottom", b.b)}<diagonal/></border>` : bordas[0]);
    this.s = (o = {}) => {
      const fi = idx(fontes, fonte(o.f)), fl = idx(fundos, fundo(o.bg)), bo = idx(bordas, borda(o.borda));
      let nf = 0;
      if (o.fmt === "@") nf = 49; else if (o.fmt === "0") nf = 1; else if (o.fmt) nf = 164 + idx(formatos, o.fmt);
      const a = o.al || {};
      const al = `<alignment${a.h ? ` horizontal="${a.h}"` : ""}${a.v ? ` vertical="${a.v}"` : ""}${a.wrap ? ' wrapText="1"' : ""}${a.ind ? ` indent="${a.ind}"` : ""}${a.rot ? ` textRotation="${a.rot}"` : ""}/>`;
      return idx(xfs, `<xf numFmtId="${nf}" fontId="${fi}" fillId="${fl}" borderId="${bo}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">${al}</xf>`);
    };
    this.dxf = (o) => idx(dxfs, `<dxf>${o.f ? `<font>${o.f.b ? "<b/>" : ""}<color rgb="FF${o.f.cor}"/></font>` : ""}${o.bg ? `<fill><patternFill patternType="solid"><fgColor rgb="FF${o.bg}"/><bgColor rgb="FF${o.bg}"/></patternFill></fill>` : ""}</dxf>`);
    this.xml = () => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      (formatos.length ? `<numFmts count="${formatos.length}">${formatos.map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${esc(f)}"/>`).join("")}</numFmts>` : "") +
      `<fonts count="${fontes.length}">${fontes.join("")}</fonts><fills count="${fundos.length}">${fundos.join("")}</fills><borders count="${bordas.length}">${bordas.join("")}</borders>` +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      `<cellXfs count="${xfs.length}">${xfs.join("")}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>` +
      `<dxfs count="${dxfs.length}">${dxfs.join("")}</dxfs></styleSheet>`;
  }

  // ---------- uma aba ----------
  function Aba(nome) {
    this.nome = nome; this.cel = new Map(); this.merges = []; this.cols = {}; this.alturas = {}; this.cf = []; this.dv = [];
    this.set = (r, c, v, s) => { const k = r * 20000 + c; const o = this.cel.get(k) || { r, c }; if (v !== undefined) o.v = v; if (s !== undefined) o.s = s; this.cel.set(k, o); return o; };
    this.merge = (r1, c1, r2, c2) => this.merges.push(`${L(c1)}${r1}:${L(c2)}${r2}`);
    this.largura = (c, w, extra = {}) => { this.cols[c] = Object.assign(this.cols[c] || {}, { w }, extra); };
    this.xml = (op) => {
      const linhas = {};
      for (const o of this.cel.values()) (linhas[o.r] = linhas[o.r] || []).push(o);
      const nums = Object.keys(linhas).map(Number).concat(Object.keys(this.alturas).map(Number));
      const rs = [...new Set(nums)].sort((a, b) => a - b);
      const sd = rs.map((r) => {
        const cs = (linhas[r] || []).sort((a, b) => a.c - b.c).map((o) => {
          const ref = `${L(o.c)}${r}`, s = o.s ? ` s="${o.s}"` : "";
          if (o.v === undefined || o.v === null || o.v === "") return `<c r="${ref}"${s}/>`;
          if (typeof o.v === "number") return `<c r="${ref}"${s}><v>${o.v}</v></c>`;
          if (String(o.v)[0] === "=") return `<c r="${ref}"${s}><f>${esc(String(o.v).slice(1))}</f></c>`;
          return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(o.v)}</t></is></c>`;
        }).join("");
        const h = this.alturas[r];
        return `<row r="${r}"${h ? ` ht="${h}" customHeight="1"` : ""}${op.linhasOcultas && op.linhasOcultas.has(r) ? ' hidden="1"' : ""}>${cs}</row>`;
      }).join("");
      const ks = Object.keys(this.cols).map(Number).sort((a, b) => a - b);
      const cols = ks.map((c) => { const o = this.cols[c]; return `<col min="${c}" max="${o.max || c}" width="${o.w}" customWidth="1"${o.hidden ? ' hidden="1"' : ""}/>`; }).join("");
      const pane = op.congelar ? `<pane xSplit="${op.congelar[1] - 1}" ySplit="${op.congelar[0] - 1}" topLeftCell="${L(op.congelar[1])}${op.congelar[0]}" activePane="bottomRight" state="frozen"/><selection pane="topRight"/><selection pane="bottomLeft"/><selection pane="bottomRight" activeCell="${L(op.congelar[1])}${op.congelar[0]}" sqref="${L(op.congelar[1])}${op.congelar[0]}"/>` : "";
      const cf = this.cf.map((x, i) => `<conditionalFormatting sqref="${x.ref}"><cfRule type="expression" dxfId="${x.dxf}" priority="${i + 1}"><formula>${esc(x.f)}</formula></cfRule></conditionalFormatting>`).join("");
      const dv = this.dv.length ? `<dataValidations count="${this.dv.length}">${this.dv.map((d) => `<dataValidation type="decimal" operator="between" allowBlank="1" showErrorMessage="1" errorTitle="Nota" error="Digite uma nota de 0 a 10." sqref="${d}"><formula1>0</formula1><formula2>10</formula2></dataValidation>`).join("")}</dataValidations>` : "";
      return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        `<sheetPr><tabColor rgb="FF${op.aba || LAR}"/></sheetPr>` +
        `<sheetViews><sheetView showGridLines="0"${op.semCabecalhos ? ' showRowColHeaders="0"' : ""}${op.selecionada ? ' tabSelected="1"' : ""} workbookViewId="0">${pane}</sheetView></sheetViews>` +
        '<sheetFormatPr defaultRowHeight="15" zeroHeight="1"/>' + (cols ? `<cols>${cols}</cols>` : "") + `<sheetData>${sd}</sheetData>` +
        (this.merges.length ? `<mergeCells count="${this.merges.length}">${this.merges.map((m) => `<mergeCell ref="${m}"/>`).join("")}</mergeCells>` : "") +
        cf + dv + '<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><drawing r:id="rIdDr"/></worksheet>';
    };
  }

  // ---------- fórmulas ----------
  function media(r, c0) {
    const [d, e, f, g, h, i, j] = [0, 1, 2, 3, 4, 5, 6].map((k) => `${L(c0 + k)}${r}`);
    const n = `((COUNT(${d},${e})>0)+(COUNT(${f},${g})>0)+(COUNT(${h},${i})>0))`;
    return `=IF(COUNT(${d}:${j})=0,"",ROUND(MAX(N(${j}),IF(${n}=0,0,(IF(COUNT(${d},${e}),MAX(${d},${e}),0)+IF(COUNT(${f},${g}),MAX(${f},${g}),0)+IF(COUNT(${h},${i}),MAX(${h},${i}),0))/${n})),1))`;
  }
  const vistos = (r, c0) => `=IF(OR(${L(c0)}${r}="",N($${L(c0 + 3)}$4)<=0),"",MIN(10,ROUND(${L(c0)}${r}/$${L(c0 + 3)}$4*10,1)))`;

  // ---------- aba da turma ----------
  function abaTurma(E, t, sel) {
    const ws = new Aba(t.aba), tem = t.bimestres, nomes = t.alunos, ult = LIN1 + nomes.length + EXTRA - 1;
    const bd = { l: ["thin", LINHA], r: ["thin", LINHA], t: ["thin", LINHA], b: ["thin", LINHA] };
    const cel = (r, c, v, o = {}) => ws.set(r, c, v, E.s({ fmt: o.fmt || "0.0", f: { b: o.b, cor: o.cor }, bg: o.bg, borda: bd, al: { h: o.h || "center", v: "center", ind: o.ind } }));
    for (let r = 2; r <= 6; r++) for (let c = 1; c <= MED0 + 5; c++) ws.set(r, c, undefined, E.s({ bg: CREME }));
    for (let c = 1; c <= MED0 + 4; c++) ws.set(1, c, undefined, E.s({ bg: ESC }));
    ws.merge(1, 1, 1, 2); ws.set(1, 1, `${t.turma}  ·  ${t.componente}`, E.s({ bg: ESC, f: { nome: "Georgia", sz: 18, b: 1, cor: "FFFFFF" }, al: { v: "center", ind: 1 } })); ws.alturas[1] = 34;
    ws.merge(2, 1, 2, 2); ws.set(2, 1, `=HYPERLINK("#'INICIO'!A1","◀  INÍCIO")`, E.s({ bg: CREME, f: { b: 1, cor: LAR }, al: { v: "center", ind: 1 } }));
    ws.merge(5, MED0, 5, MED0 + 4); ws.set(5, MED0, "Para mudar o bimestre, clique nos botões", E.s({ bg: CREME, f: { i: 1, sz: 9, cor: MUDO }, al: { h: "center", v: "center" } }));
    ws.merge(6, MED0, 6, MED0 + 4); ws.set(6, MED0, "MÉDIAS", E.s({ bg: CREME, f: { b: 1, sz: 10, cor: "595959" }, al: { h: "center", v: "bottom" } }));
    for (let c = MED0; c <= MED0 + 4; c++) ws.largura(c, 9);
    ws.largura(MED0 + 5, 2); ws.largura(1, 4.5); ws.largura(2, 46);
    ws.set(7, 1, "Nº", E.s({ bg: ESC, f: { b: 1, cor: "FFFFFF" }, al: { h: "center", v: "center" } }));
    ws.set(7, 2, "Aluno", E.s({ bg: ESC, f: { b: 1, cor: "FFFFFF" }, al: { h: "center", v: "center" } }));
    [2, 3, 4, 5, 6].forEach((r) => (ws.alturas[r] = 17)); ws.alturas[7] = 28;
    // área escondida lida pela ferramenta Notas
    [["Turma:", t.turma], ["Componente:", t.componente], ["Bimestre:", '=SUBSTITUTE(INICIO!$Z$1,"  ▼","")']].forEach(([a, b], i) => { ws.set(2 + i, H0, a); ws.set(2 + i, H0 + 1, b); });
    CAMPOS.concat(["Média"]).forEach((h, k) => ws.set(7, H0 + 1 + k, h));
    ws.largura(H0, 13, { max: H0 + 9, hidden: true });
    ws.largura(H0 + 10, 13, { max: 16384, hidden: true });
    // blocos
    for (let b = 1; b <= 5; b++) {
      const c0 = ini(b), heads = b < 5 ? ["Nº de vistos", ...CAMPOS, "Média"] : NFIN, cor = b < 5 ? [ESC, CLARO] : [LAR, LARC];
      const last = b < 5 && b === tem[tem.length - 1] && tem.length > 1, larg = heads.length + (last ? 1 : 0);
      ws.merge(5, c0, 5, c0 + larg - 1);
      const nome = b === 5 ? "PROVA FINAL" : tem.includes(b) ? `${b}º BIMESTRE` : `${b}º BIMESTRE · não tem nesta turma`;
      for (let k = 0; k < larg; k++) ws.set(5, c0 + k, k ? undefined : nome, E.s({ bg: cor[0], f: { b: 1, sz: 12, cor: "FFFFFF" }, al: { h: "center", v: "center" } }));
      const hs = heads.concat(last ? ["Para aprovar precisa de"] : []);
      hs.forEach((h, k) => {
        ws.merge(6, c0 + k, 7, c0 + k);
        const forte = last && k === hs.length - 1;
        const s = E.s({ bg: forte ? cor[0] : cor[1], f: { b: 1, cor: forte ? "FFFFFF" : cor[0] }, borda: bd, al: { h: "center", v: "center", wrap: 1 } });
        ws.set(6, c0 + k, h, s); ws.set(7, c0 + k, undefined, s);
        ws.largura(c0 + k, b < 5 ? 8.5 : 16);
      });
      if (b < 5) ws.largura(c0 + 9, 11); // todos os blocos com a mesma largura: as médias não saem do lugar ao trocar de bimestre
      if (b < 5) {
        ws.merge(4, c0, 4, c0 + 2);
        ws.set(4, c0, "Total de vistos:", E.s({ bg: CREME, f: { b: 1, cor: ESC }, al: { h: "right", v: "center" } }));
        ws.set(4, c0 + 3, (t.totais || {})[b], E.s({ bg: CLARO, borda: bd, al: { h: "center", v: "center" } }));
      }
      ws.largura(b < 5 ? c0 + 10 : c0 + 5, 2);
    }
    ws.largura(FIN + 4, 22.9);
    // linhas
    const ant = (r) => tem.slice(0, -1).map((b) => `${L(ini(b) + 8)}${r}`);
    const nb = tem.length, ub = tem[tem.length - 1];
    for (let i = 0; i < nomes.length + EXTRA; i++) {
      const r = LIN1 + i, a = nomes[i], zebra = i % 2 ? CREME : null; ws.alturas[r] = 18;
      cel(r, 1, i + 1, { fmt: "0", bg: zebra });
      cel(r, 2, a ? a.nome : null, { fmt: "@", bg: zebra, h: "left", ind: 1 });
      const v = (a && a.valores) || {};
      for (let b = 1; b <= 4; b++) {
        const c0 = ini(b), vb = v[b] || {};
        cel(r, c0, vb.vistos != null ? vb.vistos : null, { fmt: "0", bg: zebra });
        for (let k = 0; k < 7; k++) {
          let val = vb[k] != null ? vb[k] : null;
          if (k === (vb.fv != null ? vb.fv : 0) && val == null && a) val = vistos(r, c0);
          cel(r, c0 + 1 + k, val, { bg: zebra });
        }
        cel(r, c0 + 8, media(r, c0 + 1), { b: 1, bg: CLARO });
        if (tem.includes(b)) cel(r, MED0 - 1 + b, `=IF(${L(c0 + 8)}${r}="","",${L(c0 + 8)}${r})`, { b: 1, bg: CLARO });
        else cel(r, MED0 - 1 + b, "—", { fmt: "@", bg: CLARO, cor: "C9C3B6" });
      }
      const an = ant(r);
      if (an.length) {
        const soma = an.map((x) => `N(${x})`).join("+"), need = `ROUNDUP(ROUND(${6 * nb}-(${soma}),6),1)`;
        cel(r, ini(ub) + 9, `=IF(OR($B${r}="",COUNT(${an.join(",")})<${an.length}),"",IF(${need}<=0,"Já aprovado",IF(${need}>10,"Vai p/ final",${need})))`, { b: 1, bg: CLARO, cor: ESC });
      }
      for (let k = 0; k < 7; k++) {
        const srcs = [1, 2, 3, 4].map((b) => `${L(ini(b) + 1 + k)}${r}`).join(",");
        ws.set(r, H0 + 1 + k, `=IF($B${r}="","",IF(CHOOSE(BIM,${srcs})="","",CHOOSE(BIM,${srcs})))`);
      }
      ws.set(r, H0 + 8, `=IF($B${r}="","",CHOOSE(BIM,${[1, 2, 3, 4].map((b) => L(ini(b) + 8) + r).join(",")}))`);
      const M = tem.map((b) => `${L(ini(b) + 8)}${r}`).join(",");
      const [MA, , PF, MF, SI] = [0, 1, 2, 3, 4].map((k) => `${L(FIN + k)}${r}`);
      cel(r, FIN, `=IF(COUNT(${M})=0,"",ROUND(AVERAGE(${M}),1))`, { b: 1 });
      cel(r, FIN + 1, `=IF(OR($B${r}="",COUNT(${M})<${nb}),"",IF(${MA}>=6,"",IF(ROUNDUP(ROUND(12.5-1.5*${MA},6),1)>10,"Não alcança",ROUNDUP(ROUND(12.5-1.5*${MA},6),1))))`, { b: 1 });
      cel(r, FIN + 2, v.pf != null ? v.pf : null, { bg: LARC });
      cel(r, FIN + 3, `=IF(OR(${MA}="",${PF}=""),"",ROUND(0.6*${MA}+0.4*${PF},1))`);
      cel(r, FIN + 4, `=IF(OR($B${r}="",${MA}=""),"",IF(COUNT(${M})<${nb},"Faltam notas",IF(${MA}>=6,"Aprovado",IF(${MF}="","Vai para a final",IF(${MF}>=5,"Aprovado na final","Reprovado")))))`, { fmt: "@", b: 1 });
      cel(r, MED0 + 4, `=IF(${SI}="Aprovado",${MA},IF(${SI}="",${MA},IF(${MF}<>"",${MF},${MA})))`, { b: 1 });
    }
    // validação e cores
    for (let b = 1; b <= 4; b++) ws.dv.push(`${L(ini(b) + 1)}${LIN1}:${L(ini(b) + 7)}${ult}`);
    ws.dv.push(`${L(FIN + 2)}${LIN1}:${L(FIN + 2)}${ult}`);
    const vermelho = E.dxf({ f: { b: 1, cor: VERM } });
    for (let b = 1; b <= 4; b++) { const a = `${L(ini(b) + 1)}${LIN1}`; ws.cf.push({ ref: `${a}:${L(ini(b) + 8)}${ult}`, f: `AND(ISNUMBER(${a}),${a}<6)`, dxf: vermelho }); }
    ws.cf.push({ ref: `${L(MED0)}${LIN1}:${L(MED0 + 3)}${ult}`, f: `AND(ISNUMBER(${L(MED0)}${LIN1}),${L(MED0)}${LIN1}<6)`, dxf: vermelho });
    const S = `${L(FIN + 4)}${LIN1}`;
    ws.cf.push({ ref: `${L(MED0 + 4)}${LIN1}:${L(MED0 + 4)}${ult}`, f: `${S}="Reprovado"`, dxf: E.dxf({ f: { b: 1, cor: "FFFFFF" }, bg: VERM }) });
    ws.cf.push({ ref: `${L(MED0 + 4)}${LIN1}:${L(MED0 + 4)}${ult}`, f: `${S}="Vai para a final"`, dxf: E.dxf({ f: { b: 1, cor: "FFFFFF" }, bg: LAR }) });
    ws.cf.push({ ref: `${L(MED0 + 4)}${LIN1}:${L(MED0 + 4)}${ult}`, f: `ISNUMBER(SEARCH("Aprovado",${S}))`, dxf: E.dxf({ f: { b: 1, cor: VERDE }, bg: "E8F5EC" }) });
    ws.cf.push({ ref: `${L(FIN)}${LIN1}:${L(FIN + 3)}${ult}`, f: `AND(ISNUMBER(${L(FIN)}${LIN1}),${L(FIN)}${LIN1}<6)`, dxf: vermelho });
    ws.cf.push({ ref: `${S}:${L(FIN + 4)}${ult}`, f: `${S}="Reprovado"`, dxf: E.dxf({ f: { b: 1, cor: "FFFFFF" }, bg: VERM }) });
    ws.cf.push({ ref: `${S}:${L(FIN + 4)}${ult}`, f: `${S}="Vai para a final"`, dxf: E.dxf({ f: { b: 1, cor: "FFFFFF" }, bg: LAR }) });
    ws.cf.push({ ref: `${S}:${L(FIN + 4)}${ult}`, f: `ISNUMBER(SEARCH("Aprovado",${S}))`, dxf: E.dxf({ f: { b: 1, cor: "FFFFFF" }, bg: VERDE }) });
    // só o bimestre escolhido aparece (as macros trocam depois)
    for (let b = 1; b <= 5; b++) if (b !== sel) for (let k = ini(b); k < (b < 5 ? ini(b) + 11 : ini(b) + 6); k++) ws.largura(k, (ws.cols[k] || {}).w || 8.5, { hidden: true });
    return ws;
  }

  // ---------- INICIO ----------
  function abaInicio(E, turmas, op) {
    const ws = new Aba("INICIO");
    const ordem = turmas.filter((t) => t.bimestres.length === 4).concat(turmas.filter((t) => t.bimestres.length !== 4));
    const ultLinha = 11 + Math.ceil(Math.max(1, ordem.length) / 3) * 5 + 3;
    ws.largura(1, 3); ws.largura(2, 3);
    for (let k = 3; k <= 17; k++) ws.largura(k, 10.5);
    ws.largura(7, 3); ws.largura(12, 3); ws.largura(18, 10.5);
    ws.largura(19, 13, { max: 16384, hidden: true });
    const creme = E.s({ bg: CREME });
    for (let r = 1; r <= ultLinha; r++) for (let c = 1; c <= 18; c++) ws.set(r, c, undefined, creme);
    ws.merge(1, 3, 2, 17); ws.set(1, 3, `Notas ${op.ano}`, E.s({ bg: CREME, f: { nome: "Georgia", sz: 28, b: 1, cor: ESC }, al: { v: "bottom" } }));
    ws.merge(3, 3, 3, 17); ws.set(3, 3, op.subtitulo || "", E.s({ bg: CREME, f: { sz: 11, cor: MUDO }, al: { v: "top" } }));
    [[1, 26], [2, 26], [3, 22], [4, 30], [5, 10], [6, 24], [7, 24], [8, 18], [9, 8], [10, 8]].forEach(([r, h]) => (ws.alturas[r] = h));
    ws.set(1, 26, `${op.sel}º BIMESTRE  ▼`); ws.set(2, 26, op.sel);
    ws.merge(4, 3, 4, 17);
    for (let c = 3; c <= 17; c++) ws.set(4, c, c === 3 ? "▲   Clique em  HABILITAR CONTEÚDO  na faixa amarela lá em cima para os botões funcionarem" : undefined,
      E.s({ bg: "1D4ED8" /* azul: destaca do laranja da tela (professor, 29/12) */, f: { b: 1, sz: 12, cor: "FFFFFF" }, al: { h: "center", v: "center" } }));
    ws.merge(8, 3, 8, 17); ws.set(8, 3, "Para mudar o bimestre, clique nos botões", E.s({ bg: CREME, f: { i: 1, sz: 9, cor: MUDO }, al: { h: "center", v: "center" } }));
    const cols = [3, 8, 13];
    ordem.forEach((t, i) => {
      const r = 11 + Math.floor(i / 3) * 5, c0 = cols[i % 3], q = `'${t.aba.replace(/'/g, "''")}'`;
      const bx = (rr, cc) => ({ l: cc === c0 ? ["thin", LINHA] : null, r: cc === c0 + 3 ? ["thin", LINHA] : null, t: rr === r ? ["thick", LAR] : null, b: rr === r + 3 ? ["thin", LINHA] : null });
      for (let rr = r; rr < r + 4; rr++) for (let cc = c0; cc < c0 + 4; cc++) ws.set(rr, cc, undefined, E.s({ bg: "FFFFFF", borda: bx(rr, cc) }));
      ws.merge(r, c0, r + 1, c0 + 3);
      ws.set(r, c0, `=HYPERLINK("#${q}!B8","   ${t.aba.replace(/"/g, '""')}")`, E.s({ bg: "FFFFFF", borda: bx(r, c0), f: { nome: "Georgia", b: 1, sz: 15, cor: ESC }, al: { v: "center", ind: 1 } }));
      ws.merge(r + 2, c0, r + 2, c0 + 3);
      ws.set(r + 2, c0, "    " + t.componente, E.s({ bg: "FFFFFF", borda: bx(r + 2, c0), f: { sz: 10, cor: MUDO }, al: { v: "center", ind: 1 } }));
      const S = `${q}!${L(H0 + 8)}8:${L(H0 + 8)}300`, SI = `${q}!${L(FIN + 4)}8:${L(FIN + 4)}300`;
      const NF = `(COUNTIF(${SI},"Vai para a final")+COUNTIF(${SI},"Aprovado na final")+COUNTIF(${SI},"Reprovado"))`;
      const st = [[`=COUNTA(${q}!B8:B300)`, '0" alunos"'], [`=IF(VISTA=5,${NF}&" na final",IFERROR(ROUND(AVERAGE(${S}),1),"—"))`, '"média "0.0'],
        [`=IF(VISTA=5,COUNTIF(${SI},"Reprovado")&" reprovado(s)   ",IF(COUNT(${S})=0,"sem notas   ",COUNTIF(${S},"<6")&" abaixo de 6   "))`, "@"]];
      ws.merge(r + 3, c0 + 2, r + 3, c0 + 3);
      st.forEach(([f, fmt], k) => ws.set(r + 3, c0 + k, f, E.s({ fmt, bg: "FFFFFF", borda: bx(r + 3, c0 + k), f: { sz: 9, cor: MUDO }, al: { h: ["left", "center", "right"][k], v: "center", ind: k ? 0 : 1 } })));
      const red = E.dxf({ f: { b: 1, cor: VERM } });
      ws.cf.push({ ref: `${L(c0 + 1)}${r + 3}`, f: `AND(VISTA=5,LEFT(${L(c0 + 1)}${r + 3},1)<>"0")`, dxf: red });
      ws.cf.push({ ref: `${L(c0 + 2)}${r + 3}`, f: `AND(LEFT(${L(c0 + 2)}${r + 3},1)<>"0",LEFT(${L(c0 + 2)}${r + 3},3)<>"sem")`, dxf: red });
      [22, 22, 18, 20, 10].forEach((h, k) => (ws.alturas[r + k] = h));
      if (t.bimestres.length !== 4) ws.cf.unshift({ ref: `${L(c0)}${r}:${L(c0 + 3)}${r + 3}`, f: "AND(" + t.bimestres.map((b) => `VISTA<>${b}`).join(",") + ",VISTA<>5)", dxf: E.dxf({ f: { cor: "C9C3B6" }, bg: CLARO }) });
    });
    return ws;
  }

  // ---------- botões (formas arredondadas com macro) ----------
  const EMU_PX = 9525, EMU_PT = 12700, px = (w) => Math.floor(((256 * w + Math.floor(128 / 7)) / 256) * 7);
  function forma(i, macro, txt, de, ate, ativo, tam) {
    const [fill, line, cor] = ativo ? [LAR, LAR, "FFFFFF"] : ["FFFFFF", LINHA, ESC];
    return `<xdr:twoCellAnchor editAs="oneCell"><xdr:from><xdr:col>${de[0]}</xdr:col><xdr:colOff>${de[1]}</xdr:colOff><xdr:row>${de[2]}</xdr:row><xdr:rowOff>${de[3]}</xdr:rowOff></xdr:from><xdr:to><xdr:col>${ate[0]}</xdr:col><xdr:colOff>${ate[1]}</xdr:colOff><xdr:row>${ate[2]}</xdr:row><xdr:rowOff>${ate[3]}</xdr:rowOff></xdr:to>` +
      `<xdr:sp macro="[0]!${macro}" textlink=""><xdr:nvSpPr><xdr:cNvPr id="${i + 2}" name="Bot${i + 1}"/><xdr:cNvSpPr/></xdr:nvSpPr><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></a:xfrm><a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val 22000"/></a:avLst></a:prstGeom><a:solidFill><a:srgbClr val="${fill}"/></a:solidFill><a:ln w="12700"><a:solidFill><a:srgbClr val="${line}"/></a:solidFill></a:ln><a:effectLst><a:outerShdw blurRad="25400" dist="12700" dir="5400000" algn="t" rotWithShape="0"><a:srgbClr val="000000"><a:alpha val="18000"/></a:srgbClr></a:outerShdw></a:effectLst></xdr:spPr>` +
      `<xdr:txBody><a:bodyPr vertOverflow="clip" horzOverflow="clip" wrap="none" lIns="45720" rIns="45720" tIns="18288" bIns="18288" rtlCol="0" anchor="ctr"/><a:lstStyle/><a:p><a:pPr algn="ctr"/><a:r><a:rPr lang="pt-BR" sz="${tam}" b="1"><a:solidFill><a:srgbClr val="${cor}"/></a:solidFill><a:latin typeface="Segoe UI"/><a:cs typeface="Segoe UI"/></a:rPr><a:t>${txt}</a:t></a:r></a:p></xdr:txBody></xdr:sp><xdr:clientData/></xdr:twoCellAnchor>`;
  }
  const desenho = (f) => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' + f.join("") + "</xdr:wsDr>";
  function botoesInicio(sel) {
    const f = [];
    for (let k = 0; k < 5; k++) {
      const c1 = 2 + 3 * k, c2 = c1 + 2;
      f.push(forma(k, `BotaoBimestre${k + 1}`, k < 4 ? `${k + 1}º BIMESTRE` : "PROVA FINAL", [c1, 4 * EMU_PX, 5, 2 * EMU_PT], [c2, (px(c2 === 6 || c2 === 11 ? 3 : 10.5) - 4) * EMU_PX, 6, 22 * EMU_PT], k + 1 === sel, 1150));
    }
    return desenho(f);
  }
  function botoesTurma(sel) {
    const f = [];
    for (let k = 0; k < 5; k++) f.push(forma(k, `BotaoBimestre${k + 1}`, k < 4 ? `${k + 1}º` : "FINAL", [MED0 - 1 + k, 3 * EMU_PX, 6, 3 * EMU_PT], [MED0 - 1 + k, (px(9) - 3) * EMU_PX, 6, 25 * EMU_PT], k + 1 === sel, 950));
    return desenho(f);
  }

  // ---------- projeto VBA (macros dos botões) ----------
  function comprimir(d) {
    // MS-OVBA 2.4.1: blocos de até 4096 bytes com literais e cópias (o Excel não aceitou blocos sem compressão)
    const out = [1];
    for (let ini0 = 0; ini0 < d.length; ini0 += 4096) {
      const fim = Math.min(ini0 + 4096, d.length), corpo = [];
      let pos = ini0;
      while (pos < fim) {
        const fpos = corpo.length; corpo.push(0); let flag = 0;
        for (let b = 0; b < 8 && pos < fim; b++) {
          const dif = pos - ini0;
          const bc = Math.max(dif > 0 ? (dif - 1).toString(2).length : 0, 4), maxlen = (0xffff >> bc) + 3;
          let best = 0, boff = 0;
          for (let c = pos - 1; c >= ini0; c--) {
            let l = 0;
            while (pos + l < fim && l < maxlen && d[c + l] === d[pos + l]) l++;
            if (l > best) { best = l; boff = pos - c; }
          }
          if (best >= 3) { const tok = ((boff - 1) << (16 - bc)) | (best - 3); corpo.push(tok & 255, tok >> 8); flag |= 1 << b; pos += best; }
          else corpo.push(d[pos++]);
        }
        corpo[fpos] = flag;
      }
      const h = 0xb000 | (corpo.length + 2 - 3);
      out.push(h & 255, h >> 8, ...corpo);
    }
    return Uint8Array.from(out);
  }
  const latin1 = (s) => Uint8Array.from([...s].map((ch) => { const c = ch.charCodeAt(0); if (c > 255) throw new Error("caractere fora do cp1252 nas macros: " + ch); return c; }));
  const utf16 = (s) => { const a = []; for (const ch of s) { const c = ch.charCodeAt(0); a.push(c & 255, c >> 8); } return a; };
  function projetoVba(info, mods) {
    const rec = (id, dados) => [id & 255, id >> 8, dados.length & 255, (dados.length >> 8) & 255, 0, 0, ...dados];
    const u16 = (n) => [n & 255, n >> 8], u32 = (n) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, n >>> 24];
    let d = [...info, 0x0f, 0, ...u32(2), ...u16(mods.length), 0x13, 0, ...u32(2), 0xff, 0xff];
    for (const m of mods) {
      const a = [...latin1(m.nome)], u = utf16(m.nome);
      d = d.concat(rec(0x19, a), rec(0x47, u), rec(0x1a, a), rec(0x32, u), rec(0x1c, []), rec(0x48, []), rec(0x31, u32(0)), rec(0x1e, u32(0)), rec(0x2c, u16(0xffff)), [m.doc ? 0x22 : 0x21, 0, 0, 0, 0, 0], [0x2b, 0, 0, 0, 0, 0]);
    }
    d = d.concat([0x10, 0, 0, 0, 0, 0]);
    const CFB = XLSX.CFB, cfb = CFB.utils.cfb_new({ root: "Root Entry" });
    const proj = ['ID="{EF8AE3E7-0D1A-4DC0-8D1E-3568AF3668E8}"', ...mods.filter((m) => m.doc).map((m) => `Document=${m.nome}/&H00000000`), ...mods.filter((m) => !m.doc).map((m) => `Module=${m.nome}`),
      'Name="VBAProject"', 'HelpContextID="0"', 'VersionCompatible32="393222000"', 'CMG="6C6E74EA8C5290529052905290"', 'DPB="D8DAC0F3C1F3C1F3"', 'GC="44465C32A49FA59FA560"', "",
      "[Host Extender Info]", "&H00000001={3832D640-CF90-11CF-8E43-00A0C911005A};VBE;&H00000000", "", "[Workspace]", ...mods.map((m) => `${m.nome}=0, 0, 0, 0, C`)];
    CFB.utils.cfb_add(cfb, "/PROJECT", latin1(proj.join("\r\n") + "\r\n"));
    let wm = [];
    mods.forEach((m) => { wm = wm.concat([...latin1(m.nome)], [0], utf16(m.nome), [0, 0]); });
    CFB.utils.cfb_add(cfb, "/PROJECTwm", Uint8Array.from(wm.concat([0, 0])));
    CFB.utils.cfb_add(cfb, "/VBA/_VBA_PROJECT", Uint8Array.from([0xcc, 0x61, 0xff, 0xff, 0, 0, 0]));
    CFB.utils.cfb_add(cfb, "/VBA/dir", comprimir(Uint8Array.from(d)));
    for (const m of mods) CFB.utils.cfb_add(cfb, "/VBA/" + m.nome, comprimir(latin1(m.src.replace(/\r\n/g, "\n").replace(/\n/g, "\r\n"))));
    try { CFB.utils.cfb_del(cfb, "/\u0001Sh33tJ5"); } catch (e) {}
    return CFB.write(cfb, { type: "array", fileType: "cfb" });
  }

  // ---------- arquivo ----------
  // op: { turmas: [{ turma, componente, bimestres:[1..4], alunos:[{nome, valores}], totais }], professor, escola, ano, sel, vba: { info (bytes), siage, thisWorkbook } }
  function montar(op) {
    const E = new Estilos(), sel = op.sel || 1;
    const usados = new Set(["inicio"]);
    op.turmas.forEach((t) => {
      let base = String(t.aba || t.turma).replace(/[\[\]:*?/\\']/g, " ").replace(/\s+/g, " ").trim().slice(0, 31) || "Turma", nome = base, k = 2;
      while (usados.has(norm(nome))) nome = `${base.slice(0, 27)} (${k++})`;
      usados.add(norm(nome)); t.aba = nome;
      if (!t.bimestres || !t.bimestres.length) t.bimestres = [1, 2, 3, 4];
    });
    const subtitulo = [op.escola, op.professor].filter(Boolean).join("  ·  ");
    const abas = [abaInicio(E, op.turmas, { ano: op.ano || new Date().getFullYear(), subtitulo, sel })].concat(op.turmas.map((t) => abaTurma(E, t, sel)));
    const CFB = XLSX.CFB, z = CFB.utils.cfb_new();
    const enc = new TextEncoder(), add = (p, s) => CFB.utils.cfb_add(z, p, typeof s === "string" ? enc.encode(s) : s);
    const ct = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="bin" ContentType="application/vnd.ms-office.vbaProject"/>',
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.ms-excel.sheet.macroEnabled.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>'];
    let rels = "", folhas = "";
    abas.forEach((ws, i) => {
      const n = i + 1;
      add(`/xl/worksheets/sheet${n}.xml`, ws.xml(i === 0 ? { semCabecalhos: true, aba: ESC, selecionada: true } : { congelar: [8, 3] }));
      add(`/xl/worksheets/_rels/sheet${n}.xml.rels`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdDr" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing${n}.xml"/></Relationships>`);
      add(`/xl/drawings/drawing${n}.xml`, i === 0 ? botoesInicio(sel) : botoesTurma(sel));
      ct.push(`<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/drawings/drawing${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`);
      rels += `<Relationship Id="rId${n}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${n}.xml"/>`;
      folhas += `<sheet name="${esc(ws.nome)}" sheetId="${n}" r:id="rId${n}"/>`;
    });
    const nf = abas.length;
    rels += `<Relationship Id="rId${nf + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId${nf + 2}" Type="http://schemas.microsoft.com/office/2006/relationships/vbaProject" Target="vbaProject.bin"/>`;
    add("/[Content_Types].xml", ct.join("") + "</Types>");
    add("/_rels/.rels", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>');
    add("/docProps/core.xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>Notas</dc:title></cp:coreProperties>');
    add("/docProps/app.xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Microsoft Excel</Application></Properties>');
    add("/xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`);
    add("/xl/workbook.xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><workbookPr codeName="ThisWorkbook"/><bookViews><workbookView activeTab="0"/></bookViews>' +
      `<sheets>${folhas}</sheets><definedNames><definedName name="BIM">VALUE(LEFT(INICIO!$Z$1,1))</definedName><definedName name="VISTA">INICIO!$Z$2</definedName></definedNames><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`);
    add("/xl/styles.xml", E.xml());
    add("/xl/vbaProject.bin", projetoVba(op.vba.info, [{ nome: "ThisWorkbook", doc: true, src: op.vba.thisWorkbook }, { nome: "SIAGE", doc: false, src: op.vba.siage }]));
    try { CFB.utils.cfb_del(z, "/\u0001Sh33tJ5"); } catch (e) {}
    return CFB.write(z, { fileType: "zip", type: "array", compression: true });
  }

  // ---------- ler uma planilha única (para atualizar ou lançar) ----------
  // Devolve as turmas com o que foi digitado: { "turma|componente": { turma, componente, bimestres, totais, alunos: [{ nome, valores }] } }
  function ehUnica(wb) { return wb.SheetNames.includes("INICIO") && wb.SheetNames.some((n) => abaUnica(wb.Sheets[n])); }
  function abaUnica(ws) {
    const v = (ref) => (ws && ws[ref] ? ws[ref].v : undefined);
    return !!ws && v("B7") === "Aluno" && norm(v(`${L(H0)}2`)) === "turma:" && !!baseDe(ws);
  }
  function baseDe(ws) {
    for (const base of [3, 9]) { const x = ws[`${L(base)}5`]; if (x && /^1º bimestre/i.test(String(x.v || ""))) return base; }
    return 0;
  }
  function lerUnica(wb) {
    const saida = {};
    for (const n of wb.SheetNames) {
      const ws = wb.Sheets[n];
      if (!abaUnica(ws)) continue;
      const base = baseDe(ws), ini = (b) => iniDe(base, b), FIN = ini(5);
      const v = (r, c) => { const x = ws[`${L(c)}${r}`]; return x ? x : null; };
      const valor = (r, c) => { const x = v(r, c); return x && !x.f && typeof x.v === "number" ? x.v : null; };
      const turma = String((v(2, H0 + 1) || {}).v || "").trim(), componente = String((v(3, H0 + 1) || {}).v || "").trim();
      const bimestres = [1, 2, 3, 4].filter((b) => !/nao tem/.test(norm((v(5, ini(b)) || {}).v)));
      const t = { turma, componente, aba: n, bimestres, totais: {}, alunos: [] };
      for (let b = 1; b <= 4; b++) { const x = valor(4, ini(b) + 3); if (x != null) t.totais[b] = x; }
      for (let r = LIN1; r < LIN1 + 400; r++) {
        const nome = String((v(r, 2) || {}).v || "").trim();
        if (!nome) { if (!v(r, 1)) break; continue; }
        const valores = {};
        for (let b = 1; b <= 4; b++) {
          const o = {}; const vi = valor(r, ini(b)); if (vi != null) o.vistos = vi;
          for (let k = 0; k < 7; k++) {
            const x = valor(r, ini(b) + 1 + k); if (x != null) o[k] = x;
            const c = v(r, ini(b) + 1 + k); if (c && c.f && /\/\$[A-Z]+\$4\*10/.test(c.f)) o.fv = k; // coluna com a nota dos vistos
          }
          if (Object.keys(o).length) valores[b] = o;
        }
        const pf = valor(r, FIN + 2); if (pf != null) valores.pf = pf;
        t.alunos.push({ nome, valores });
      }
      saida[norm(turma) + "|" + norm(componente)] = t;
    }
    return saida;
  }
  // Linhas no formato de sempre (Turma:/Componente:/Bimestre: + cabeçalho Nº/Aluno/campos) para lançar um bimestre
  function linhasDoBimestre(wb, b) {
    const abas = [];
    for (const n of wb.SheetNames) {
      const ws = wb.Sheets[n];
      if (!abaUnica(ws)) continue;
      const base = baseDe(ws), ini = (b) => iniDe(base, b), FIN = ini(5);
      const v = (r, c) => { const x = ws[`${L(c)}${r}`]; return x ? x.v : ""; };
      if (/nao tem/.test(norm(v(5, ini(b))))) continue; // disciplina semestral sem este bimestre
      const linhas = [["Turma:", v(2, H0 + 1)], ["Componente:", v(3, H0 + 1)], ["Bimestre:", b], [], ["Nº", "Aluno", ...CAMPOS]];
      for (let r = LIN1; r < LIN1 + 400; r++) {
        const nome = String(v(r, 2) || "").trim();
        if (!nome) { if (v(r, 1) === "" || v(r, 1) == null) break; continue; }
        linhas.push([v(r, 1), nome, ...CAMPOS.map((_, k) => { const x = v(r, ini(b) + 1 + k); return x === undefined ? "" : x; })]);
      }
      abas.push({ nome: n, linhas });
    }
    return abas;
  }

  raiz.Unica = { montar, lerUnica, ehUnica, linhasDoBimestre, ini, FIN, H0, CAMPOS };
  if (typeof module !== "undefined") module.exports = raiz.Unica;
})(typeof window !== "undefined" ? window : globalThis);
