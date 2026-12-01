// Tela de uma extensão (popup.html) dentro do aplicativo: cria o chrome.* que ela usa no Chrome
// e preenche a senha com a do login do aplicativo.
const { ipcRenderer } = require("electron");
const id = location.hostname;
const pedir = (api, op, a) => ipcRenderer.invoke("chrome", id, api, op, a);
const comCb = (p, cb) => { if (typeof cb === "function") { p.then((r) => cb(r)).catch(() => cb(undefined)); return; } return p; };
const mudancas = [], ouvintes = [];
const area = (a) => ({
  get: (k, cb) => typeof k === "function" ? comCb(pedir("storage", "get", { area: a, arg: null }), k) : comCb(pedir("storage", "get", { area: a, arg: k === undefined ? null : k }), cb),
  set: (o, cb) => comCb(pedir("storage", "set", { area: a, arg: o }), cb),
  remove: (k, cb) => comCb(pedir("storage", "remove", { area: a, arg: k }), cb),
  clear: (cb) => comCb(pedir("storage", "clear", { area: a }), cb),
  setAccessLevel: async () => {},
});
const portaVazia = () => ({ name: "", onMessage: { addListener() {} }, onDisconnect: { addListener() {} }, postMessage() {}, disconnect() {} });
const chromeApp = {
  runtime: {
    id,
    getURL: (p) => `ext://${id}/` + String(p).replace(/^\//, ""),
    getManifest: () => ({}),
    connect: () => portaVazia(),
    sendMessage: (m, cb) => comCb(Promise.resolve(undefined), cb),
    onMessage: { addListener: (f) => ouvintes.push(f), removeListener() {} },
  },
  storage: {
    local: area("local"), session: area("session"),
    onChanged: { addListener: (f) => mudancas.push(f), removeListener: (f) => { const i = mudancas.indexOf(f); if (i >= 0) mudancas.splice(i, 1); } },
  },
  tabs: {
    query: (q, cb) => comCb(pedir("tabs", "query", {}), cb),
    get: (t, cb) => comCb(pedir("tabs", "get", {}), cb),
    update: (t, props, cb) => comCb(pedir("tabs", "update", { props: typeof t === "object" ? t : props }), typeof t === "object" ? props : cb),
    sendMessage: (t, msg, o, cb) => comCb(pedir("tabs", "sendMessage", { msg }), typeof o === "function" ? o : cb),
  },
  scripting: {
    executeScript: (d, cb) => comCb(pedir("scripting", "executeScript", {
      files: d.files, func: d.func ? d.func.toString() : undefined, args: d.args,
    }), cb),
  },
  windows: { getCurrent: (o, cb) => comCb(Promise.resolve({ id: 1, focused: true }), typeof o === "function" ? o : cb) },
};
ipcRenderer.on("storage-mudou", (_e, mud, a) => mudancas.forEach((f) => { try { f(mud, a); } catch (e) {} }));
window.__entregar = (msg) => new Promise((res) => {
  let esperar = false, feito = false;
  const responder = (r) => { if (!feito) { feito = true; res(r); } };
  for (const f of ouvintes) if (f(msg, {}, responder) === true) esperar = true;
  if (!esperar && !feito) res(undefined);
});
try { window.chrome = chromeApp; } catch (e) {}
if (window.chrome !== chromeApp) Object.defineProperty(window, "chrome", { value: chromeApp, configurable: true, writable: true });

// Senha: vem do login do aplicativo; o campo fica escondido
window.addEventListener("DOMContentLoaded", () => {
  const campo = document.getElementById("senha");
  if (campo) {
    campo.value = ipcRenderer.sendSync("ext-senha") || "";
    const bloco = campo.closest(".bloco") || campo.parentElement;
    if (bloco) bloco.style.display = "none";
  }
  const css = document.createElement("link");
  css.rel = "stylesheet";
  css.href = "ext://" + id + "/__app.css";
  document.head.appendChild(css);
  document.documentElement.classList.add("no-app");
});

// ---------- Registrar aulas: o planejamento anual fica guardado no aplicativo ----------
if (id === "registro") window.addEventListener("DOMContentLoaded", async () => {
  // No aplicativo o arquivo vai para onde o professor escolheu na janela "Salvar como"
  for (const li of document.querySelectorAll("li")) if (li.textContent.trim() === "A planilha foi baixada (veja em Downloads).") li.textContent = "A planilha foi salva no local que você escolheu.";
  const $ = (x) => document.getElementById(x);
  const arquivo = $("arquivo"), gerar = $("gerar"), iniciar = $("iniciar");
  if (!arquivo || !gerar || !iniciar) return;
  const el = (tag, cls, txt) => { const d = document.createElement(tag); if (cls) d.className = cls; if (txt != null) d.textContent = txt; return d; };
  const data = (t) => new Date(t).toLocaleDateString("pt-BR");
  const passo1 = gerar.closest(".bloco"), passo2 = arquivo.closest(".bloco");
  const escolha = passo2.querySelector(".escolha"), nomeArq = $("nomeArquivo");
  const titulo2 = passo2.querySelector(".passo");
  if (titulo2) titulo2.lastChild.textContent = "Planejamento do ano";
  const texto2 = passo2.querySelector("small"); if (texto2) texto2.style.display = "none";

  // Passo 1 recolhido quando já há planejamento
  const resumo1 = el("div", "appPasso1");
  passo1.parentNode.insertBefore(resumo1, passo1);
  // Cartão do planejamento (dentro do passo 2)
  const cartao = el("div", "appPlano");
  passo2.insertBefore(cartao, escolha);
  const aviso = el("p", "appNota", "A planilha fica salva no aplicativo. Você só anexa uma vez no ano.");
  passo2.appendChild(aviso);
  const notaBotao = el("p", "appNota appCentro", "O botão libera depois que você anexar o planejamento.");
  iniciar.insertAdjacentElement("afterend", notaBotao);

  let estado = await ipcRenderer.invoke("plan-ler");
  let automatico = false, aberto1 = false;

  function desenhar() {
    const p = estado.plano, g = estado.gerada;
    cartao.textContent = "";
    if (p) {
      const linha = el("div", "appPlanoLinha");
      linha.append(el("div", "appXlsx", "XLSX"));
      const info = el("div", "appPlanoInfo");
      info.append(el("span", "appSelo ok", "✔ Planejamento registrado"), el("b", null, p.nome), el("small", null, "Salvo no aplicativo em " + data(p.salvo)));
      linha.append(info);
      const botoes = el("div", "appBotoes");
      const trocar = el("button", "appTrocar", "⇄ Trocar planejamento");
      trocar.onclick = () => arquivo.click();
      const abrir = el("button", "appAbrir", "Abrir planilha");
      abrir.onclick = () => ipcRenderer.invoke("plan-abrir");
      botoes.append(trocar, abrir);
      // Remover: pede confirmação ali mesmo (window.confirm trava os campos no Electron)
      const remover = el("button", "appRemover", "🗑 Remover planilha");
      remover.onclick = () => {
        const conf = el("div", "appConfirma");
        conf.append(el("span", null, "Remover o planejamento salvo no aplicativo?"));
        const sim = el("button", "appRemover", "Sim, remover"), nao = el("button", "appAbrir", "Cancelar");
        nao.onclick = () => conf.replaceWith(remover);
        sim.onclick = async () => {
          await ipcRenderer.invoke("plan-remover");
          estado.plano = null;
          automatico = true;
          arquivo.files = new DataTransfer().files;
          arquivo.dispatchEvent(new Event("change"));
          nomeArq.textContent = "nenhuma escolhida";
          const previa = $("previa"); if (previa) previa.textContent = "";
          desenhar();
        };
        const b = el("div", "appBotoes"); b.append(sim, nao);
        conf.append(b);
        remover.replaceWith(conf);
      };
      cartao.append(linha, botoes, remover);
    } else {
      cartao.append(el("span", "appSelo", "Nenhum planejamento registrado"));
    }
    escolha.style.display = p ? "none" : "";
    nomeArq.style.display = p ? "none" : "";
    aviso.style.display = p ? "none" : "";
    // Passo 1: recolhido se já existe planejamento
    resumo1.textContent = "";
    if (p) {
      resumo1.append(el("span", "appCheck", "✓"));
      const t = el("div", "appPasso1Txt");
      t.append(el("b", null, "Planilha das minhas aulas"));
      const det = g ? ["Gerada em " + data(g.em)].concat(g.turmas ? [g.turmas + " turmas"] : [], g.aulas ? [g.aulas + " aulas"] : []).join(" · ") : "Seu planejamento já está registrado";
      t.append(el("small", null, det));
      const nova = el("button", "appNova", "Gerar nova planilha");
      nova.onclick = () => { aberto1 = true; desenhar(); };
      resumo1.append(t, nova);
    }
    const mostrar1 = !p || aberto1;
    passo1.style.display = mostrar1 ? "" : "none";
    resumo1.style.display = mostrar1 ? "none" : "";
    atualizarBotao();
  }
  function atualizarBotao() {
    const tem = arquivo.files && arquivo.files.length > 0;
    iniciar.disabled = !tem;
    notaBotao.style.display = tem ? "none" : "";
  }

  // Quando o professor escolhe (ou arrasta) uma planilha: se tiver aulas com conteúdo, guarda no aplicativo
  arquivo.addEventListener("change", () => {
    atualizarBotao();
    if (automatico) { automatico = false; return; }
    const f = arquivo.files[0];
    if (!f) return;
    setTimeout(async () => {
      const previa = $("previa");
      const primeiro = previa && previa.firstElementChild;
      const valida = primeiro && primeiro.classList.contains("ok") && !previa.querySelector(".erro");
      if (!valida) return; // planilha vazia ou com problemas: não troca o planejamento guardado
      const salvo = await ipcRenderer.invoke("plan-salvar", f.name, new Uint8Array(await f.arrayBuffer()));
      if (salvo) { estado.plano = { ...salvo, dados: null }; desenhar(); }
    }, 1200);
  });

  desenhar();
  // Já tem planejamento guardado: entra sozinho no lugar do "Escolher planilha"
  if (estado.plano && estado.plano.dados) {
    const f = new File([estado.plano.dados], estado.plano.nome, { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    const dt = new DataTransfer(); dt.items.add(f);
    automatico = true;
    arquivo.files = dt.files;
    arquivo.dispatchEvent(new Event("change"));
  }
});

// ---------- Notas: botão "Remover planilha" no lugar do "×", só com planilha anexada ----------
if (id === "notas") window.addEventListener("DOMContentLoaded", () => {
  const tirar = document.getElementById("tirarPlanilha");
  if (!tirar) return;
  const remover = document.createElement("button");
  remover.className = "appRemover appRemoverNotas";
  remover.textContent = "🗑 Remover planilha";
  remover.onclick = () => tirar.click();
  tirar.parentElement.after(remover);
  const ajustar = () => { remover.style.display = tirar.style.display === "none" ? "none" : ""; };
  tirar.classList.add("appEscondido");
  new MutationObserver(ajustar).observe(tirar, { attributes: true, attributeFilter: ["style"] });
  ajustar();
});

// Na caixa de trabalho de uma linha, "Ver andamento" não faz sentido no aplicativo: o andamento já fica
// na coluna ao lado (professor, 19/10). Esconde o botão só nesse caso, nas três ferramentas.
window.addEventListener("DOMContentLoaded", () => {
  const caixa = document.getElementById("trabalho");
  if (!caixa) return;
  const ajustar = () => { for (const b of caixa.querySelectorAll("button")) if (/^\s*Ver andamento\s*$/.test(b.textContent)) b.style.display = "none"; else if (b.style.display === "none" && !b.hidden) b.style.display = ""; };
  new MutationObserver(ajustar).observe(caixa, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["hidden"] });
  ajustar();
});

// 28/10 (professor): sem o link "Conferir todas as turmas no SIAGE" no registro de aulas. A conferência completa
// acontece sozinha na 1ª vez de cada turma (patches/registro-runner.diff).
if (id === "registro") window.addEventListener("DOMContentLoaded", () => {
  const l = document.getElementById("conferirTudo");
  if (l) l.remove();
});

// 28/10 (professor): nas notas não há "Só salvar parcialmente" nem "Corrigir notas já lançadas". No aplicativo as notas
// são sempre lançadas de forma definitiva e, se a turma já tiver notas lançadas, elas são corrigidas.
if (id === "notas") window.addEventListener("DOMContentLoaded", () => {
  const fixar = () => {
    const p = document.getElementById("parcial"), e = document.getElementById("editarLancadas");
    if (p) { p.checked = false; const l = p.closest("label"); if (l) l.style.display = "none"; }
    if (e) { e.checked = true; const l = e.closest("label"); if (l) l.style.display = "none"; }
  };
  fixar();
  setTimeout(fixar, 300); setTimeout(fixar, 1500); // depois que a extensão lê as escolhas guardadas
  window.addEventListener("click", fixar, true); // antes de qualquer botão começar o trabalho
});

// ---------- 05/11 (professor): disciplina do SIAGE que não está no horário da escola ----------
// A frequência e o registro de aulas montam as aulas pelo horário. Quando o SIAGE tem uma disciplina que o horário não tem,
// o aplicativo avisa e o professor escolhe os dias e tempos dela (ou "Não registrar"). A escolha fica guardada no aplicativo,
// vale para as duas ferramentas e só se pergunta de novo quando aparece outra disciplina nova.
const DIAS_H = ["Seg", "Ter", "Qua", "Qui", "Sex"];
const descreverH = (h) => h.slots.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([d, t]) => `${DIAS_H[d - 1]} ${t}º`).join(" · ") + (h.semestre ? ` · ${h.semestre}º semestre` : " · ano todo");
window.__horarios = { ler: () => ipcRenderer.invoke("horarios", "ler"), salvar: (o) => ipcRenderer.invoke("horarios", "salvar", o) };
window.__horariosNoApp = async (ctx) => {
  const { turmas, mapa, casados, doProf, fim1, inicio2, linhas } = ctx;
  const usados = new Set([...Object.values(mapa), ...casados.filter((c) => c.alvo != null).map((c) => c.alvo)]);
  const faltam = turmas.map((s, i) => ({ s, i, chave: s.turma + "|" + s.componente })).filter((x) => !usados.has(x.i));
  if (!faltam.length) return;
  const salvos = await window.__horarios.ler().catch(() => ({}));
  if (faltam.some((x) => !salvos[x.chave])) {
    Object.assign(salvos, await caixaHorarios(faltam, salvos, doProf, fim1));
    await window.__horarios.salvar(salvos).catch(() => {});
  }
  for (const x of faltam) {
    const h = salvos[x.chave];
    if (!h) continue; // sem escolha: fica de fora desta vez, com o aviso de sempre
    if (h.nao) { mapa["__nao|" + x.chave] = x.i; linhas.push(`${x.s.turma} · ${x.s.componente}: não registrar (escolha sua)`); continue; }
    mapa[x.chave] = x.i;
    for (const [semana, tempo] of h.slots)
      doProf.push({ semana, tempo, turma: x.s.turma, componente: x.s.componente, de: h.semestre === 2 ? inicio2 : undefined, ate: h.semestre === 1 ? fim1 : undefined });
    linhas.push(`${x.s.turma} · ${x.s.componente}: horário escolhido por você (${descreverH(h)})`);
  }
};

function caixaHorarios(faltam, salvos, doProf, fim1) {
  return new Promise((pronto) => {
    const escolhas = {};
    const atual = (x) => escolhas[x.chave] || salvos[x.chave];
    const fundo = document.createElement("div");
    fundo.id = "appHorarios";
    fundo.innerHTML = `<style>
#appHorarios{position:fixed;inset:0;background:rgba(15,23,32,.45);z-index:99999;display:flex;align-items:flex-start;justify-content:center;overflow:auto;padding:14px;font-family:Inter,"Segoe UI",Arial,sans-serif}
#appHorarios .jan{background:#fff;border-radius:14px;width:100%;max-width:640px;box-shadow:0 10px 30px rgba(0,0,0,.25);overflow:hidden}
#appHorarios .top{background:#0f6e7e;color:#fff;padding:14px 18px;font-size:17px;font-weight:700}
#appHorarios .top small{display:block;font-weight:400;font-size:13px;opacity:.9;margin-top:3px}
#appHorarios .corpo{padding:16px 18px}
#appHorarios .aviso{background:#fff7e6;border-left:5px solid #f0a020;border-radius:10px;padding:10px 12px;font-size:14px;margin-bottom:12px}
#appHorarios .card{border:1px solid #e3e7eb;border-left:5px solid #f0a020;border-radius:10px;padding:10px 12px;margin-bottom:10px;display:flex;align-items:center;justify-content:space-between;gap:10px}
#appHorarios .card.ok{border-left-color:#1f9d55;background:#f0faf3}#appHorarios .card.nao{border-left-color:#9aa3ad}
#appHorarios .card b{font-size:15px}#appHorarios .card small{display:block;color:#6b7280;font-size:12px;margin-top:3px}
#appHorarios button.bt{background:#0f6e7e;color:#fff;border-radius:999px;padding:8px 14px;font-weight:700;font-size:13px;border:0;cursor:pointer;white-space:nowrap}
#appHorarios button.bt2{background:#fff;color:#0f6e7e;border:2px solid #0f6e7e;border-radius:999px;padding:6px 14px;font-weight:700;font-size:13px;cursor:pointer}
#appHorarios a.lk{color:#6b7280;font-size:12px;text-decoration:underline;cursor:pointer;margin-left:8px;white-space:nowrap}
#appHorarios .rod{display:flex;justify-content:flex-end;gap:10px;padding:12px 18px;border-top:1px solid #eef0f2}
#appHorarios table{table-layout:fixed;border-collapse:separate;border-spacing:4px;width:100%}#appHorarios th{font-size:12px;color:#4b5563}
#appHorarios td{height:34px;border-radius:7px;background:#f3f5f7;border:1px solid #e3e7eb;text-align:center;font-size:10px;color:#8a939d;cursor:pointer;overflow:hidden}
#appHorarios td.t{background:none;border:0;color:#4b5563;font-weight:700;cursor:default;font-size:12px}
#appHorarios td.oc{background:#e8ebef}#appHorarios td.sel{background:#0f6e7e;color:#fff;font-weight:700;border-color:#0f6e7e}
#appHorarios .sem{display:flex;gap:8px;margin:6px 0 12px;flex-wrap:wrap}#appHorarios .sem span{padding:6px 12px;border-radius:999px;border:1px solid #cfd6dc;font-size:13px;cursor:pointer}
#appHorarios .sem span.on{background:#e6f4f6;border-color:#0f6e7e;color:#0f6e7e;font-weight:700}
</style><div class="jan"></div>`;
    const jan = fundo.querySelector(".jan");
    document.body.appendChild(fundo);
    const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;");
    const fechar = () => { fundo.remove(); pronto(escolhas); };

    function lista() {
      const novas = faltam.filter((x) => !atual(x)).length;
      jan.innerHTML = `<div class="top">Disciplinas fora do horário<small>Lendo suas turmas no SIAGE…</small></div><div class="corpo">
        <div class="aviso">⚠ <b>${faltam.length === 1 ? "1 disciplina do seu SIAGE não está" : faltam.length + " disciplinas do seu SIAGE não estão"} no seu horário.</b><br>Para registrar, escolha os dias e tempos de cada uma. As outras turmas já podem começar.</div>
        ${faltam.map((x, k) => { const h = atual(x);
          const sit = !h ? `No SIAGE, mas não no horário${x.s.semestre ? ` · ${x.s.semestre}º semestre` : ""}` : h.nao ? "Não registrar (escolha sua)" : "✔ Horário escolhido: " + descreverH(h);
          return `<div class="card ${!h ? "" : h.nao ? "nao" : "ok"}"><div><b>${esc(x.s.turma)} · ${esc(x.s.componente)}</b><small>${esc(sit)}</small></div><div>
            ${!h || h.nao ? `<button class="bt" data-esc="${k}">Escolher horário</button>` : `<a class="lk" data-esc="${k}">Alterar</a>`}${!h ? `<a class="lk" data-nao="${k}">Não registrar</a>` : ""}</div></div>`; }).join("")}
        </div><div class="rod"><button class="bt" id="appHorOk">${novas ? "Começar com as outras turmas" : "Começar"}</button></div>`;
      jan.querySelectorAll("[data-esc]").forEach((b) => b.addEventListener("click", () => grade(faltam[b.dataset.esc])));
      jan.querySelectorAll("[data-nao]").forEach((b) => b.addEventListener("click", () => { escolhas[faltam[b.dataset.nao].chave] = { nao: true }; lista(); }));
      jan.querySelector("#appHorOk").addEventListener("click", fechar);
    }

    function grade(x) {
      const h0 = atual(x);
      let sem = h0 && !h0.nao ? h0.semestre : x.s.semestre || 0;
      const sel = new Set(h0 && !h0.nao ? h0.slots.map(([d, t]) => d + "-" + t) : []);
      const semDe = (a) => (a.ate && a.ate <= fim1 ? [1] : a.de && a.de > fim1 ? [2] : [1, 2]);
      const curto = (a) => `${String(a.turma).replace(/\s*S[ÉE]RIE\s*/i, " ").trim()} ${String(a.componente).split(/\s+/)[0].slice(0, 4)}`;
      function desenhar() {
        const oc = {};
        for (const a of doProf) if (a.semana >= 1 && a.semana <= 5 && (!sem || semDe(a).includes(sem)) && !(a.turma === x.s.turma && a.componente === x.s.componente)) oc[a.semana + "-" + a.tempo] = curto(a);
        let linhas = "";
        for (let t = 1; t <= 9; t++) {
          linhas += `<tr><td class="t">${t}º</td>`;
          for (let d = 1; d <= 5; d++) { const k = d + "-" + t; linhas += sel.has(k) ? `<td class="sel" data-k="${k}">✔</td>` : `<td class="${oc[k] ? "oc" : ""}" data-k="${k}">${esc(oc[k] || "")}</td>`; }
          linhas += "</tr>";
        }
        const esc2 = [...sel].map((k) => k.split("-").map(Number));
        jan.innerHTML = `<div class="top">Horário de ${esc(x.s.turma)} · ${esc(x.s.componente)}<small>Clique nos tempos em que o senhor dá esta aula</small></div><div class="corpo">
          <div style="font-size:13px;font-weight:700">Vale para</div><div class="sem">${[[1, "1º semestre"], [2, "2º semestre"], [0, "Ano todo"]].map(([n, r]) => `<span data-s="${n}" class="${sem === n ? "on" : ""}">${r}</span>`).join("")}</div>
          <table><col style="width:34px"><tr><th></th>${DIAS_H.map((d) => `<th>${d}</th>`).join("")}</tr>${linhas}</table>
          <p style="font-size:13px;margin:10px 0 0">${esc2.length ? `Escolhido: <b>${esc(descreverH({ slots: esc2, semestre: sem }))}</b> (${esc2.length} aula${esc2.length > 1 ? "s" : ""} por semana).` : "Nenhum tempo escolhido."} Os tempos em cinza já têm outra aula sua.</p>
          </div><div class="rod"><button class="bt2" id="appHorVoltar">Cancelar</button><button class="bt" id="appHorSalvar" ${esc2.length ? "" : "disabled style='opacity:.5'"}>Salvar horário</button></div>`;
        jan.querySelectorAll("td[data-k]").forEach((td) => td.addEventListener("click", () => { const k = td.dataset.k; sel.has(k) ? sel.delete(k) : sel.add(k); desenhar(); }));
        jan.querySelectorAll("[data-s]").forEach((s) => s.addEventListener("click", () => { sem = Number(s.dataset.s); desenhar(); }));
        jan.querySelector("#appHorVoltar").addEventListener("click", lista);
        jan.querySelector("#appHorSalvar").addEventListener("click", () => { if (!sel.size) return; escolhas[x.chave] = { semestre: sem, slots: esc2 }; lista(); });
      }
      desenhar();
    }
    lista();
  });
}
