// Edita células direto no .xlsx original (XML dentro do zip), sem passar pelo SheetJS na escrita.
// Assim a planilha atualizada mantém cores, bordas, larguras, fórmulas e validações do arquivo do professor.
(function (raiz) {
  const XLSX = raiz.XLSX || (typeof require !== "undefined" ? require("./xlsx.mini.min.js") : null);
  const dec = new TextDecoder("utf-8"), enc = new TextEncoder();
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const desesc = (s) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  const colNum = (letras) => [...letras].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  const ref = (r, c) => XLSX.utils.encode_cell({ r, c });

  function caminhoDasAbas(cfb) {
    const ler = (p) => { const f = XLSX.CFB.find(cfb, p); return f ? dec.decode(f.content) : ""; };
    const wbXml = ler("/xl/workbook.xml"), rels = ler("/xl/_rels/workbook.xml.rels");
    const alvo = {};
    for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
      const id = (m[0].match(/\bId="([^"]+)"/) || [])[1], t = (m[0].match(/\bTarget="([^"]+)"/) || [])[1];
      if (id && t) alvo[id] = t.startsWith("/") ? t : "/xl/" + t.replace(/^\.\//, "");
    }
    const abas = {};
    for (const m of wbXml.matchAll(/<sheet\b[^>]*>/g)) {
      const nome = (m[0].match(/\bname="([^"]*)"/) || [])[1], id = (m[0].match(/\br:id="([^"]+)"/) || m[0].match(/\b\w+:id="([^"]+)"/) || [])[1];
      if (nome !== undefined && alvo[id]) abas[desesc(nome)] = alvo[id];
    }
    return abas;
  }

  // 09/12: células com fórmula salva SEM o valor calculado (o SheetJS some com elas e pareceriam vazias).
  // Devolve { nomeDaAba: ["B8", ...] } para a extensão não apagar no SIAGE uma nota que só não foi recalculada.
  function formulasSemValor(bytes) {
    const saida = {};
    try {
      const cfb = XLSX.CFB.read(bytes, { type: "array" });
      for (const [nome, caminho] of Object.entries(caminhoDasAbas(cfb))) {
        const f = XLSX.CFB.find(cfb, caminho);
        if (!f) continue;
        const xml = dec.decode(f.content), refs = [];
        for (const m of xml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
          const corpo = m[2] || "";
          if (!/<f[\s>\/]/.test(corpo)) continue;
          const v = corpo.match(/<v>([\s\S]*?)<\/v>/);
          if (v && v[1] !== "") continue;
          if (/\bt="str"/.test(m[1]) && v) continue; // fórmula que devolve texto vazio de propósito
          const r = (m[1].match(/\br="([A-Z]+\d+)"/) || [])[1];
          if (r) refs.push(r);
        }
        if (refs.length) saida[nome] = refs;
      }
    } catch (e) {}
    return saida;
  }

  function celulaXml(r, c, v, estilo) {
    const s = estilo ? ` s="${estilo}"` : "";
    if (v === "" || v === null || v === undefined) return `<c r="${ref(r, c)}"${s}/>`;
    if (typeof v === "number") return `<c r="${ref(r, c)}"${s}><v>${v}</v></c>`;
    if (typeof v === "object" && v.f) return `<c r="${ref(r, c)}"${s}><f>${esc(v.f)}</f></c>`;
    return `<c r="${ref(r, c)}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
  }

  function editarAba(xml, edicoes) {
    // edicoes: [{ r, c, v }] com r/c a partir de 0
    const porLinha = new Map();
    edicoes.forEach((e) => { if (!porLinha.has(e.r)) porLinha.set(e.r, []); porLinha.get(e.r).push(e); });
    if (/<sheetData\s*\/>/.test(xml)) xml = xml.replace(/<sheetData\s*\/>/, "<sheetData></sheetData>");
    for (const [r, lista] of porLinha) {
      const num = r + 1;
      const reLinha = new RegExp(`<row\\b[^>]*\\br="${num}"[^>]*?(\\/>|>[\\s\\S]*?<\\/row>)`);
      let m = xml.match(reLinha);
      if (!m) {
        // Linha não existe: cria na posição certa dentro de <sheetData>
        const nova = `<row r="${num}"></row>`;
        const ini = xml.indexOf("<sheetData>") + "<sheetData>".length, fim = xml.indexOf("</sheetData>");
        let pos = fim;
        for (const lm of xml.slice(ini, fim).matchAll(/<row\b[^>]*\br="(\d+)"/g)) if (+lm[1] > num) { pos = ini + lm.index; break; }
        xml = xml.slice(0, pos) + nova + xml.slice(pos);
        m = xml.match(reLinha);
      }
      let linha = m[0];
      if (linha.endsWith("/>")) linha = linha.slice(0, -2) + "></row>";
      const abre = linha.match(/^<row\b[^>]*>/)[0];
      let corpo = linha.slice(abre.length, -"</row>".length);
      const estiloLinha = (abre.match(/\bs="(\d+)"/) || [])[1];
      for (const { c, v } of lista) {
        const reCel = new RegExp(`<c\\b[^>]*\\br="${ref(r, c)}"[^>]*?(\\/>|>[\\s\\S]*?<\\/c>)`);
        const atual = corpo.match(reCel);
        if (atual) {
          const estilo = (atual[0].match(/^<c\b[^>]*\bs="(\d+)"/) || [])[1];
          corpo = corpo.replace(atual[0], celulaXml(r, c, v, estilo));
        } else {
          let pos = corpo.length;
          for (const cm of corpo.matchAll(/<c\b[^>]*\br="([A-Z]+)\d+"/g)) if (colNum(cm[1]) > c) { pos = cm.index; break; }
          corpo = corpo.slice(0, pos) + celulaXml(r, c, v, estiloLinha) + corpo.slice(pos);
        }
      }
      xml = xml.replace(m[0], abre + corpo + "</row>");
    }
    return xml;
  }

  // edicoesPorAba: { "Nome da aba": [{ r, c, v }] } → bytes do novo .xlsx
  function editarXlsx(bytes, edicoesPorAba) {
    const cfb = XLSX.CFB.read(bytes, { type: "array" });
    const abas = caminhoDasAbas(cfb);
    for (const [nome, edicoes] of Object.entries(edicoesPorAba)) {
      if (!edicoes.length) continue;
      const caminho = abas[nome];
      const arq = caminho && XLSX.CFB.find(cfb, caminho);
      if (!arq) throw new Error(`Não achei a aba "${nome}" dentro do arquivo.`);
      arq.content = enc.encode(editarAba(dec.decode(arq.content), edicoes));
      arq.size = arq.content.length;
    }
    return XLSX.CFB.write(cfb, { fileType: "zip", type: "array" });
  }


  // ---------- Criar abas novas copiando uma aba-modelo ----------
  // Desloca as referências de uma fórmula (A1, $A1, A$1) em dLin linhas / dCol colunas. Referências de outra aba (X!A1) ficam como estão.
  function deslocar(f, dLin, dCol) {
    let fora = false;
    return f.split('"').map((parte, i) => {
      if (i % 2) return parte; // texto entre aspas
      return parte.replace(/(^|[^A-Za-z_$\d!'.])(\$?)([A-Z]{1,3})(\$?)(\d+)(?![\d(A-Za-z_!])/g, (m, pre, dc, col, dl, lin) => {
        const c = dc ? col : XLSX.utils.encode_col(Math.max(0, XLSX.utils.decode_col(col) + dCol));
        const l = dl ? lin : String(Math.max(1, +lin + dLin));
        return `${pre}${dc}${c}${dl}${l}`;
      });
    }).join('"');
  }
  const RE_CEL = /<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g;
  const posCel = (cel) => XLSX.utils.decode_cell((cel.match(/\br="([A-Z]+\d+)"/) || [])[1] || "A1");

  // Troca fórmulas compartilhadas (Excel) por fórmulas normais, para poder copiar/apagar linhas sem quebrar nada
  function semFormulasCompartilhadas(xml) {
    const mestres = {};
    xml.replace(RE_CEL, (cel) => {
      const m = cel.match(/<f\b([^>]*)>([\s\S]*?)<\/f>/);
      if (m && /t="shared"/.test(m[1]) && /\bref="/.test(m[1])) mestres[(m[1].match(/\bsi="(\d+)"/) || [])[1]] = { f: desesc(m[2]), pos: posCel(cel) };
      return cel;
    });
    return xml.replace(RE_CEL, (cel) => {
      const m = cel.match(/<f\b([^>]*?)(?:\/>|>([\s\S]*?)<\/f>)/);
      if (!m || !/t="shared"/.test(m[1])) return cel;
      const mestre = mestres[(m[1].match(/\bsi="(\d+)"/) || [])[1]];
      if (!mestre) return cel;
      const p = posCel(cel);
      const f = deslocar(mestre.f, p.r - mestre.pos.r, p.c - mestre.pos.c);
      return cel.replace(m[0], `<f>${esc(f)}</f>`);
    });
  }

  // xml: aba-modelo. op: { cab (linha do cabeçalho, 0-based), fim (última linha de aluno do modelo, 0-based), ultimaCol, colNum, colNome, alunos[], extra, celulas: [{r,c,v}] }
  function clonarAba(xml, op) {
    xml = semFormulasCompartilhadas(xml)
      .replace(/<(drawing|legacyDrawing|legacyDrawingHF|tableParts|hyperlinks|picture|oleObjects|controls)\b[\s\S]*?(<\/\1>|\/>)/g, "")
      .replace(/\s*\btabSelected="(1|true)"/g, "");
    const ini = xml.indexOf("<sheetData>") + "<sheetData>".length, fimDados = xml.indexOf("</sheetData>");
    if (ini < "<sheetData>".length || fimDados < 0) throw new Error("aba-modelo sem dados");
    const linhas = [...xml.slice(ini, fimDados).matchAll(/<row\b[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g)].map((m) => ({ xml: m[0], r: +(m[0].match(/\br="(\d+)"/) || [])[1] - 1 }));
    const total = op.alunos.length + op.extra;
    const ultima = op.cab + total;
    // Linha de aluno limpa: mantém estilo e fórmulas, apaga os valores (só dentro das colunas da tabela)
    const limpar = (lx) => lx.replace(RE_CEL, (cel) => {
      const p = posCel(cel);
      if (p.c > op.ultimaCol) return cel;
      const s = (cel.match(/^<c\b[^>]*\bs="(\d+)"/) || [])[1];
      const f = cel.match(/<f\b[^>]*>[\s\S]*?<\/f>/);
      return `<c r="${ref(p.r, p.c)}"${s ? ` s="${s}"` : ""}` + (f ? `>${f[0]}</c>` : "/>");
    });
    const foraDaTabela = (lx) => (lx.match(RE_CEL) || []).filter((c) => posCel(c).c > op.ultimaCol);
    const dados = linhas.filter((l) => l.r > op.cab && l.r <= op.fim);
    const saida = new Map();
    for (const l of linhas) {
      if (l.r <= op.cab) saida.set(l.r, l.xml);
      else if (l.r <= ultima && l.r <= op.fim) saida.set(l.r, limpar(l.xml));
      else if (l.r <= ultima) saida.set(l.r, limpar(l.xml)); // linha abaixo da tabela do modelo que agora vira linha de aluno
      else {
        // Linha que sobrou: só fica o que estiver fora da tabela (ex.: o resumo ao lado)
        const fora = foraDaTabela(l.xml);
        if (fora.length) saida.set(l.r, l.xml.replace(/^(<row\b[^>]*?)\/>$/, "$1></row>").replace(/>[\s\S]*<\/row>$/, ">" + fora.join("") + "</row>"));
      }
    }
    // Faltam linhas: copia uma linha de aluno do modelo (mesma cor das linhas alternadas), deslocando as fórmulas
    for (let r = op.cab + 1; r <= ultima && dados.length; r++) {
      if (r <= op.fim && saida.has(r)) continue;
      const base = [...dados].reverse().find((l) => l.r % 2 === r % 2) || dados[dados.length - 1];
      const d = r - base.r;
      const fora = saida.has(r) ? foraDaTabela(saida.get(r)) : [];
      let nova = limpar(base.xml).replace(/^<row\b[^>]*?(\/?)>/, (a) => a.replace(/\br="\d+"/, `r="${r + 1}"`))
        .replace(RE_CEL, (cel) => {
          const p = posCel(cel);
          if (p.c > op.ultimaCol) return "";
          return cel.replace(/\br="[A-Z]+\d+"/, `r="${ref(r, p.c)}"`).replace(/<f\b([^>]*?)>([\s\S]*?)<\/f>/, (m, at, f) => `<f${at}>${esc(deslocar(desesc(f), d, 0))}</f>`);
        });
      if (fora.length) nova = nova.replace("</row>", fora.join("") + "</row>");
      saida.set(r, nova);
    }
    const corpo = [...saida.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1]).join("");
    xml = xml.slice(0, ini) + corpo + xml.slice(fimDados);
    xml = xml.replace(/<dimension\b[^>]*\/>/, "");
    // Fórmulas sem o resultado antigo (era da turma copiada): o Excel/Sheets recalcula ao abrir
    xml = xml.replace(RE_CEL, (c) => (/<f\b/.test(c) ? c.replace(/<v>[\s\S]*?<\/v>|<v\/>/, "") : c));
    // Intervalos que iam até a última linha do modelo (resumo, validação, cores) passam a ir até a última linha nova
    if (op.fim !== ultima) xml = xml.replace(new RegExp(`(:\\$?[A-Z]{1,3}\\$?)${op.fim + 1}(?!\\d)`, "g"), `$1${ultima + 1}`);
    const cel = [...(op.celulas || [])];
    for (let k = 0; k < total; k++) {
      if (op.colNum !== undefined && op.colNum >= 0) cel.push({ r: op.cab + 1 + k, c: op.colNum, v: k + 1 });
      if (k < op.alunos.length) cel.push({ r: op.cab + 1 + k, c: op.colNome, v: op.alunos[k] });
    }
    return editarAba(xml, cel);
  }

  // ---------- Mexer na estrutura do arquivo ----------
  function abrir(bytes) {
    const cfb = XLSX.CFB.read(bytes, { type: "array" });
    return { cfb, abas: caminhoDasAbas(cfb) };
  }
  const lerArq = (ctx, p) => { const f = XLSX.CFB.find(ctx.cfb, p); return f ? dec.decode(f.content) : null; };
  function gravarArq(ctx, p, texto) {
    const f = XLSX.CFB.find(ctx.cfb, p);
    if (f) { f.content = enc.encode(texto); f.size = f.content.length; }
    else XLSX.CFB.utils.cfb_add(ctx.cfb, p, enc.encode(texto));
  }
  function adicionarAba(ctx, nome, xml, depoisDe) {
    let n = 1;
    while (XLSX.CFB.find(ctx.cfb, `/xl/worksheets/sheet${n}.xml`)) n++;
    const caminho = `/xl/worksheets/sheet${n}.xml`;
    gravarArq(ctx, caminho, xml);
    let ct = lerArq(ctx, "/[Content_Types].xml");
    ct = ct.replace("</Types>", `<Override PartName="${caminho}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`);
    gravarArq(ctx, "/[Content_Types].xml", ct);
    let rels = lerArq(ctx, "/xl/_rels/workbook.xml.rels");
    let rid = 1; while (new RegExp(`Id="rId${rid}"`).test(rels)) rid++;
    rels = rels.replace("</Relationships>", `<Relationship Id="rId${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${n}.xml"/></Relationships>`);
    gravarArq(ctx, "/xl/_rels/workbook.xml.rels", rels);
    let wb = lerArq(ctx, "/xl/workbook.xml");
    const ids = [...wb.matchAll(/<sheet\b[^>]*\bsheetId="(\d+)"/g)].map((m) => +m[1]);
    const pref = (wb.match(/<sheet\b[^>]*\s(\w+):id="/) || [])[1] || "r";
    const novaFolha = `<sheet name="${esc(nome)}" sheetId="${Math.max(0, ...ids) + 1}" ${pref}:id="rId${rid}"/>`;
    const anterior = depoisDe ? [...wb.matchAll(/<sheet\b[^>]*?\/>/g)].find((m) => (m[0].match(/\bname="([^"]*)"/) || [])[1] === esc(depoisDe)) : null;
    if (anterior) {
      const pos = anterior.index + anterior[0].length;
      wb = wb.slice(0, pos) + novaFolha + wb.slice(pos);
      // nomes definidos que apontam para abas por posição (localSheetId) mudariam de aba: avança os que ficam depois
      const idx = [...wb.slice(0, pos).matchAll(/<sheet\b/g)].length; // posição da nova aba
      wb = wb.replace(/\blocalSheetId="(\d+)"/g, (m, n) => `localSheetId="${+n >= idx ? +n + 1 : n}"`);
    } else wb = wb.replace("</sheets>", novaFolha + "</sheets>");
    gravarArq(ctx, "/xl/workbook.xml", wb);
    ctx.abas[nome] = caminho;
  }
  // A cadeia de cálculo (calcChain.xml) aponta para células que mudaram: sai do arquivo e o Excel refaz ao abrir.
  // (Não pode ficar vazia: o Excel acusa "problema no conteúdo" com um calcChain sem células.)
  function tirarCadeiaDeCalculo(ctx) {
    if (!XLSX.CFB.find(ctx.cfb, "/xl/calcChain.xml")) return;
    XLSX.CFB.utils.cfb_del(ctx.cfb, "/xl/calcChain.xml");
    gravarArq(ctx, "/xl/_rels/workbook.xml.rels", lerArq(ctx, "/xl/_rels/workbook.xml.rels").replace(/<Relationship\b[^>]*calcChain[^>]*\/>/g, ""));
    gravarArq(ctx, "/[Content_Types].xml", lerArq(ctx, "/[Content_Types].xml").replace(/<Override\b[^>]*calcChain[^>]*\/>/g, ""));
  }
  function removerAba(ctx, nome) {
    let wb = lerArq(ctx, "/xl/workbook.xml");
    const folhas = [...wb.matchAll(/<sheet\b[^>]*?\/>/g)];
    const idx = folhas.findIndex((m) => (m[0].match(/\bname="([^"]*)"/) || [])[1] === esc(nome));
    if (idx < 0) return;
    const rid = (folhas[idx][0].match(/:id="([^"]*)"/) || [])[1];
    wb = wb.replace(folhas[idx][0], "");
    // nomes definidos só desta aba saem; os das abas seguintes mudam de posição
    wb = wb.replace(/<definedName\b[^>]*\blocalSheetId="(\d+)"[^>]*>[\s\S]*?<\/definedName>/g, (m, n) => (+n === idx ? "" : +n > idx ? m.replace(/localSheetId="\d+"/, `localSheetId="${+n - 1}"`) : m));
    wb = wb.replace(/<definedNames>\s*<\/definedNames>/, "");
    gravarArq(ctx, "/xl/workbook.xml", wb);
    let rels = lerArq(ctx, "/xl/_rels/workbook.xml.rels");
    rels = rels.replace(new RegExp(`<Relationship\\b[^>]*\\bId="${rid}"[^>]*\\/>`), "");
    gravarArq(ctx, "/xl/_rels/workbook.xml.rels", rels);
    const caminho = ctx.abas[nome];
    let ct = lerArq(ctx, "/[Content_Types].xml");
    ct = ct.replace(new RegExp(`<Override\\b[^>]*PartName="${caminho.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"[^>]*\\/>`), "");
    gravarArq(ctx, "/[Content_Types].xml", ct);
    XLSX.CFB.utils.cfb_del(ctx.cfb, caminho);
    tirarCadeiaDeCalculo(ctx);
    // docProps/app.xml lista os nomes das abas: tira o desta aba e acerta as contagens
    let app = lerArq(ctx, "/docProps/app.xml");
    if (app && app.includes(`<vt:lpstr>${esc(nome)}</vt:lpstr>`)) {
      app = app.replace(/(<TitlesOfParts>[\s\S]*?)<vt:lpstr>([^<]*)<\/vt:lpstr>([\s\S]*?<\/TitlesOfParts>)/, (m) => m.replace(`<vt:lpstr>${esc(nome)}</vt:lpstr>`, "").replace(/size="(\d+)"/, (x, n) => `size="${+n - 1}"`));
      app = app.replace(/(<HeadingPairs>[\s\S]*?<vt:i4>)(\d+)(<\/vt:i4>)/, (m, a, n, b) => a + Math.max(0, +n - 1) + b);
      gravarArq(ctx, "/docProps/app.xml", app);
    }
    delete ctx.abas[nome];
  }
  function renomearAba(ctx, antigo, novo) {
    let wb = lerArq(ctx, "/xl/workbook.xml");
    wb = wb.replace(new RegExp(`(<sheet\\b[^>]*\\bname=")${esc(antigo).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`), `$1${esc(novo)}"`);
    gravarArq(ctx, "/xl/workbook.xml", wb);
    ctx.abas[novo] = ctx.abas[antigo]; delete ctx.abas[antigo];
  }
  function recalcularAoAbrir(ctx) {
    let wb = lerArq(ctx, "/xl/workbook.xml");
    if (/<calcPr\b/.test(wb)) wb = wb.replace(/<calcPr\b([^>]*?)\s*\/?>/, (m, a) => `<calcPr${a.replace(/\s*fullCalcOnLoad="[^"]*"/, "")} fullCalcOnLoad="1"/>`);
    else wb = wb.replace("</workbook>", '<calcPr fullCalcOnLoad="1"/></workbook>');
    gravarArq(ctx, "/xl/workbook.xml", wb);
    // a cadeia de cálculo antiga pode apontar para células que mudaram
    tirarCadeiaDeCalculo(ctx);
  }
  // Só a primeira aba fica selecionada ao abrir (várias selecionadas = abas "agrupadas" no Excel)
  function selecionarPrimeiraAba(ctx) {
    const wb = lerArq(ctx, "/xl/workbook.xml");
    const primeira = (wb.match(/<sheet\b[^>]*\bname="([^"]*)"/) || [])[1];
    for (const [nome, caminho] of Object.entries(ctx.abas)) {
      let xml = lerArq(ctx, caminho);
      if (!xml) continue;
      xml = xml.replace(/\s*\btabSelected="[^"]*"/g, "");
      if (esc(nome) === primeira || nome === primeira) xml = xml.replace(/<sheetView\b/, '<sheetView tabSelected="1"');
      gravarArq(ctx, caminho, xml);
    }
    gravarArq(ctx, "/xl/workbook.xml", wb.replace(/\bactiveTab="\d+"/, 'activeTab="0"').replace(/\bfirstSheet="\d+"/, 'firstSheet="0"'));
  }
  const salvar = (ctx) => XLSX.CFB.write(ctx.cfb, { fileType: "zip", type: "array" });

  raiz.Formato = { formulasSemValor, editarXlsx, editarAba, clonarAba, deslocar, abrir, lerArq, gravarArq, adicionarAba, renomearAba, removerAba, recalcularAoAbrir, selecionarPrimeiraAba, salvar };

  if (typeof module !== "undefined") module.exports = raiz.Formato;
})(typeof window !== "undefined" ? window : globalThis);
