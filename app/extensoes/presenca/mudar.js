// 6.3.0 (professor 10/12): "Mudar frequência de um aluno" em aulas JÁ LANÇADAS no SIAGE.
// Só no aplicativo: o motor (runner.js) lê e grava pelo JSON do SIAGE, como o botão "Atualizar" da página.
// Duas formas: pela % de frequência desejada (troca aulas espalhadas até chegar nela) ou pelos dias (marca
// presença ou falta nas aulas escolhidas). Nada é gravado antes do professor confirmar; só o aluno escolhido muda.
(() => {
  const M = (id) => document.getElementById(id);
  const sem = (s) => (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const br = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
  const DIA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
  const semana = (iso) => DIA[new Date(iso + "T12:00:00").getDay()];
  const pctTxt = (x) => String(Math.round(x * 10) / 10).replace(".", ",") + "%";
  const hojeIso = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  // 6.3.1: andamento da leitura (o motor grava mfAndamento a cada página/aula lida)
  let lendo = false;
  chrome.storage.onChanged.addListener((mud, area) => {
    const a = area === "local" && mud.mfAndamento && mud.mfAndamento.newValue;
    if (!lendo || !a) return;
    aviso(a.fase === "lista" ? (a.total ? `Lendo a lista de aulas: página ${a.feitas} de ${a.total}…` : "Lendo a lista de aulas…")
      : `Lendo aula ${a.feitas} de ${a.total}…`, "info");
  });
  let turmas = [], alunos = [], situacao = null, plano = null, modo = "pct", marcar = false, ocupado = false;

  async function pedir(msg) {
    const aba = await abaDoSiage();
    if (!aba) throw new Error("Abra o SIAGE e tente de novo.");
    try { await chrome.tabs.sendMessage(aba.id, { tipo: "ping" }); }
    catch (e) { await chrome.scripting.executeScript({ target: { tabId: aba.id }, files: ["runner.js"] }); await new Promise((r) => setTimeout(r, 300)); }
    let r;
    try { r = await chrome.tabs.sendMessage(aba.id, msg); }
    catch (e) { r = { erro: "O SIAGE não respondeu (" + e.message + "). Tente de novo." }; }
    if (!r) r = { erro: "O SIAGE não respondeu. Tente de novo." };
    if (r.erro) {
      chrome.storage.local.set({ mfDiag: { quando: new Date().toISOString(), pedido: msg.tipo, erro: r.erro, formato: r.formato || "" } });
      throw new Error(r.erro);
    }
    return r;
  }
  function aviso(txt, cls) { const el = M("mMsg"); el.className = cls || ""; el.textContent = txt || ""; el.hidden = !txt; }
  const grupo = () => turmas[+M("mTurma").value];
  const alunoEscolhido = () => alunos.find((a) => a.id === M("mAluno").value);

  function telaCampos() { M("mCampos").hidden = false; M("mRes").hidden = true; M("mFim").hidden = true; }

  M("mudar").addEventListener("click", async () => {
    if (ocupado) return;
    M("mCaixa").hidden = false;
    telaCampos();
    if (turmas.length) return;
    M("mCampos").hidden = true;
    aviso("Lendo suas turmas no SIAGE…", "info");
    try {
      turmas = (await pedir({ tipo: "mf-turmas" })).turmas;
      const sel = M("mTurma");
      sel.innerHTML = "";
      turmas.forEach((t, i) => { const o = document.createElement("option"); o.value = i; o.textContent = `${t.turma} · ${t.componente}`; sel.append(o); });
      if (!M("mDe").value) M("mDe").value = hojeIso().slice(0, 4) + "-01-01";
      if (!M("mAte").value) M("mAte").value = hojeIso();
      aviso("");
      M("mCampos").hidden = false;
      await lerAlunos();
    } catch (e) { aviso(e.message, "erro"); }
  });

  async function lerAlunos() {
    alunos = [];
    M("mAluno").innerHTML = "";
    const g = grupo();
    if (!g) return;
    M("mBusca").value = "";
    aviso("Lendo os alunos da turma…", "info");
    try { alunos = (await pedir({ tipo: "mf-alunos", ids: g.ids, data: hojeIso() })).alunos; aviso(""); }
    catch (e) { aviso(e.message, "erro"); }
    filtrar();
  }
  function filtrar() {
    const sel = M("mAluno"), antes = sel.value;
    const busca = sem(M("mBusca").value).trim().split(/\s+/).filter(Boolean);
    sel.innerHTML = "";
    alunos.filter((a) => busca.every((p) => sem(a.nome).includes(p))).forEach((a) => {
      const o = document.createElement("option"); o.value = a.id; o.textContent = a.nome; sel.append(o);
    });
    M("mNada").hidden = !(alunos.length && busca.length && !sel.options.length);
    if ([...sel.options].some((o) => o.value === antes)) sel.value = antes;
  }
  M("mTurma").addEventListener("change", lerAlunos);
  M("mBusca").addEventListener("input", filtrar);

  function escolherModo(m) {
    modo = m;
    M("mModoPct").classList.toggle("on", m === "pct");
    M("mModoDias").classList.toggle("on", m === "dias");
    M("mBlocoPct").hidden = m !== "pct";
    M("mBlocoDias").hidden = m !== "dias";
  }
  function escolherMarca(falta) {
    marcar = !falta; // marcar = presença?
    M("mPres").classList.toggle("on", !falta);
    M("mFalta").classList.toggle("on", falta);
  }
  M("mModoPct").addEventListener("click", () => escolherModo("pct"));
  M("mModoDias").addEventListener("click", () => escolherModo("dias"));
  M("mPres").addEventListener("click", () => escolherMarca(false));
  M("mFalta").addEventListener("click", () => escolherMarca(true));
  escolherModo("pct"); escolherMarca(true);

  // Escolhe k tempos espalhados por igual entre os dias (dias inteiros primeiro), como nas faltas da 6.0.0
  function espalhar(dias, k) {
    const total = dias.reduce((s, d) => s + d.tempos.length, 0);
    const esc = new Map();
    let feitos = 0, acc = 0;
    dias.forEach((d, i) => {
      const n = d.tempos.length; acc += n;
      if (k * acc / total - feitos >= n / 2 && feitos + n <= k) { esc.set(i, [...d.tempos]); feitos += n; }
    });
    let resto = k - feitos;
    const livres = dias.map((_, i) => i).filter((i) => !esc.has(i));
    const meio = livres[Math.floor(livres.length / 2)];
    livres.sort((x, y) => Math.abs(x - meio) - Math.abs(y - meio));
    for (const i of livres) { if (resto <= 0) break; const t = dias[i].tempos.slice(0, resto); esc.set(i, t); resto -= t.length; }
    return [...esc].map(([i, tempos]) => ({ id: dias[i].id, tempos }));
  }

  function contar(aulas) {
    const total = aulas.reduce((s, a) => s + a.tempos.length, 0);
    const faltas = aulas.reduce((s, a) => s + a.tempos.filter((t) => !t.presenca).length, 0);
    return { total, faltas, pct: total ? (total - faltas) * 100 / total : 100 };
  }

  M("mVer").addEventListener("click", async () => {
    const g = grupo(), al = alunoEscolhido();
    const de = M("mDe").value, ate = M("mAte").value;
    if (!g || !al) return aviso("Escolha a turma e o aluno.", "erro");
    if (!de || !ate || de > ate) return aviso("Confira as datas (de / até).", "erro");
    let pct = null;
    if (modo === "pct") {
      pct = parseFloat(String(M("mPct").value).replace(",", "."));
      if (!Number.isFinite(pct) || pct < 0 || pct > 100) return aviso("Digite a frequência desejada (0 a 100%).", "erro");
    }
    M("mVer").disabled = true;
    aviso("Lendo as aulas lançadas no SIAGE…", "info");
    lendo = true;
    try {
      situacao = (await pedir({ tipo: "mf-situacao", ids: g.ids, aluno: al.id, de, ate })).aulas;
      aviso("");
      montarPlano(pct);
    } catch (e) { aviso(e.message, "erro"); }
    lendo = false;
    M("mVer").disabled = false;
  });

  // plano = [{ id, data, tempos:[{t, antes, depois, escolhido}] }]
  function montarPlano(pct) {
    const c = contar(situacao);
    plano = situacao.map((a) => ({ id: a.id, data: a.data, tempos: a.tempos.map((x) => ({ t: x.t, antes: x.presenca, depois: x.presenca, escolhido: false })) }));
    if (modo === "pct") {
      const alvo = Math.round(c.total * (100 - pct) / 100);
      const k = Math.abs(alvo - c.faltas);
      if (k) {
        const virarFalta = alvo > c.faltas;
        const dias = plano.map((a) => ({ id: a.id, tempos: a.tempos.filter((x) => x.antes === virarFalta).map((x) => x.t) })).filter((d) => d.tempos.length);
        for (const e of espalhar(dias, k)) {
          const a = plano.find((p) => p.id === e.id);
          a.tempos.forEach((x) => { if (e.tempos.includes(x.t)) x.depois = !virarFalta; });
        }
      }
    } else {
      plano.forEach((a) => a.tempos.forEach((x) => { x.escolhido = x.antes !== marcar; x.depois = x.escolhido ? marcar : x.antes; }));
    }
    desenharPlano(c);
  }

  function desenharPlano(c) {
    const al = alunoEscolhido(), g = grupo();
    const muda = plano.filter((a) => a.tempos.some((x) => x.depois !== x.antes));
    const n = plano.reduce((s, a) => s + a.tempos.filter((x) => x.depois !== x.antes).length, 0);
    const depois = contar(plano.map((a) => ({ tempos: a.tempos.map((x) => ({ presenca: x.depois })) })));
    const paraF = plano.reduce((s, a) => s + a.tempos.filter((x) => x.antes && !x.depois).length, 0);
    const paraP = n - paraF;
    M("mCampos").hidden = true; M("mFim").hidden = true; M("mRes").hidden = false;
    const r = M("mResumo");
    r.innerHTML = "";
    const h = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
    r.append(h("div", "al", al.nome));
    r.append(h("div", "", `${g.turma} · ${g.componente} · ${br(M("mDe").value)} a ${br(M("mAte").value)}`));
    if (!plano.length) { r.append(h("div", "r", "Nenhuma aula lançada para este aluno nesse período.")); M("mConf").disabled = true; return; }
    const lin = h("div", "");
    lin.innerHTML = `<b>${c.total} tempo(s) lançado(s)</b> em ${plano.length} dia(s). Hoje: <b>${c.faltas} falta(s)</b> · frequência <b>${pctTxt(c.pct)}</b>`;
    r.append(lin);
    const lin2 = h("div", "");
    lin2.innerHTML = n ? `Vai mudar: ${paraF ? `<b class="r">${paraF} vira(m) falta</b>` : ""}${paraF && paraP ? ", " : ""}${paraP ? `<b class="g">${paraP} vira(m) presença</b>` : ""} → frequência <b>${pctTxt(depois.pct)}</b>`
      : `<b>Nada a mudar</b>: o aluno já está assim.`;
    r.append(lin2);
    const tab = h("table", "au");
    const linhas = modo === "dias" ? plano : muda;
    for (const a of linhas) {
      const tr = h("tr");
      const td0 = h("td");
      if (modo === "dias") {
        const cb = h("input"); cb.type = "checkbox";
        const pode = a.tempos.some((x) => x.antes !== marcar);
        cb.checked = a.tempos.some((x) => x.escolhido); cb.disabled = !pode;
        cb.onchange = () => { a.tempos.forEach((x) => { x.escolhido = cb.checked && x.antes !== marcar; x.depois = x.escolhido ? marcar : x.antes; }); desenharPlano(c); };
        td0.append(cb);
      }
      tr.append(td0, h("td", "", `${br(a.data)} ${semana(a.data)}`), h("td", "", a.tempos.map((x) => x.t + "º").join(" e ") + " tempo"));
      const td = h("td");
      const sel = (p) => h("span", "b " + (p ? "p" : "f"), p ? "P" : "F");
      if (a.tempos.some((x) => x.depois !== x.antes)) a.tempos.forEach((x, i) => { if (i) td.append("  "); if (a.tempos.length > 1) td.append(h("small", "", x.t + "º ")); td.append(sel(x.antes)); if (x.depois !== x.antes) { td.append(" → "); td.append(sel(x.depois)); } });
      else td.append(h("span", "b x", a.tempos.every((x) => x.antes) ? "presente" : a.tempos.every((x) => !x.antes) ? "falta" : a.tempos.map((x) => (x.antes ? "P" : "F")).join(" ")));
      tr.append(td);
      tab.append(tr);
    }
    r.append(tab);
    M("mConf").disabled = !n;
    M("mConf").textContent = n ? `Confirmar ${n} mudança(s)` : "Nada a mudar";
    M("mConf").style.background = n && !paraF ? "#15803d" : "";
  }

  M("mVoltar").addEventListener("click", telaCampos);
  M("mNovo").addEventListener("click", telaCampos);

  M("mConf").addEventListener("click", async () => {
    const g = grupo(), al = alunoEscolhido();
    const fila = plano.filter((a) => a.tempos.some((x) => x.depois !== x.antes));
    if (!fila.length || ocupado) return;
    if ($("senha").value) await chrome.storage.session.set({ senha: $("senha").value });
    ocupado = true;
    M("mConf").disabled = true; M("mVoltar").disabled = true;
    const erros = [];
    let ok = 0;
    for (let i = 0; i < fila.length; i++) {
      const a = fila[i];
      M("mConf").textContent = `Gravando ${i + 1} de ${fila.length}…`;
      const novo = {};
      a.tempos.forEach((x) => { if (x.depois !== x.antes) novo[x.t] = x.depois; });
      let r;
      try { r = await pedir({ tipo: "mf-gravar", ids: g.ids, aula: a.id, aluno: al.id, novo }); }
      catch (e) { r = { ok: false, msg: e.message }; }
      if (r.ok) { ok++; a.tempos.forEach((x) => { x.antes = x.depois; }); }
      else { erros.push(`${br(a.data)}: ${r.msg}`); a.tempos.forEach((x) => { x.depois = x.antes; }); if (r.parar) break; }
    }
    ocupado = false;
    M("mVoltar").disabled = false;
    const c = contar(plano.map((a) => ({ tempos: a.tempos.map((x) => ({ presenca: x.antes })) })));
    situacao = plano.map((a) => ({ id: a.id, data: a.data, tempos: a.tempos.map((x) => ({ t: x.t, presenca: x.antes })) }));
    M("mRes").hidden = true; M("mFim").hidden = false;
    M("mFimTit").textContent = erros.length ? `${ok} de ${fila.length} aula(s) alterada(s) no SIAGE.` : `Pronto! ${ok} aula(s) alterada(s) no SIAGE.`;
    M("mFimCk").className = "ck" + (erros.length ? " er" : "");
    M("mFimCk").textContent = erros.length ? "!" : "✔";
    M("mFimTxt").textContent = `Frequência de ${al.nome.split(" ")[0]} no período: ${pctTxt(c.pct)}` + (erros.length ? `\nNão gravadas: ${erros.join("; ")}` : "");
  });
})();
