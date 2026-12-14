// Quando a extensão não consegue decidir sozinha qual disciplina do horário da escola é a disciplina do SIAGE,
// ela pergunta ao professor ANTES de registrar qualquer coisa (pedido do professor, 02/12).
// A resposta fica guardada e não é perguntada de novo. No aplicativo, fica guardada no aplicativo e vale
// para a frequência e para o registro de aulas; no Chrome, fica guardada em cada extensão.
const Correspondencias = (() => {
  const CHAVE = "__correspondencias";
  const noApp = () => typeof window.__horarios === "object" && window.__horarios && typeof window.__horarios.ler === "function";
  async function ler() {
    if (noApp()) { try { return ((await window.__horarios.ler()) || {})[CHAVE] || {}; } catch (e) { /* usa a do Chrome */ } }
    const { correspondencias } = await chrome.storage.local.get("correspondencias");
    return correspondencias || {};
  }
  async function salvar(novas) {
    if (noApp()) {
      try {
        const tudo = (await window.__horarios.ler()) || {};
        tudo[CHAVE] = { ...(tudo[CHAVE] || {}), ...novas };
        await window.__horarios.salvar(tudo);
        return;
      } catch (e) { /* guarda no Chrome */ }
    }
    const { correspondencias } = await chrome.storage.local.get("correspondencias");
    await chrome.storage.local.set({ correspondencias: { ...(correspondencias || {}), ...novas } });
  }
  async function esquecer() {
    if (noApp()) { try { const tudo = (await window.__horarios.ler()) || {}; delete tudo[CHAVE]; await window.__horarios.salvar(tudo); } catch (e) { /* nada */ } }
    await chrome.storage.local.remove("correspondencias");
  }

  const MOTIVO = {
    parecida: "O nome no horário é parecido, mas não tenho certeza.",
    "nenhuma-parecida": "Não achei no horário desta turma uma disciplina com nome parecido.",
    duas: "Duas disciplinas do horário desta turma têm nomes parecidos.",
    professores: "No horário, esta disciplina tem aulas de professores diferentes nesta turma.",
    "duas-no-siage": "Duas disciplinas do seu SIAGE parecem com a mesma disciplina do horário.",
    "outra-turma": "No horário, esta disciplina desta turma está com outro professor, e o seu nome aparece com ela em outra turma.",
  };
  const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  const rotulo = (o) => o.turma ? `${o.componente} da ${o.turma}, onde o horário põe seu nome (aulas de ${o.nomes})`
    : o.componente + (o.aqui ? " desta turma" : "") + (o.nomes ? ` (aulas de ${o.nomes})` : "");

  // perguntas: [{chave, turma, componente, semestre, motivo, opcoes: [{componente, nomes?}]}]
  // Devolve as respostas ({chave: {componente, nomes?} | {nenhuma: true}}) ou null se o professor deixar para depois.
  function perguntar(perguntas) {
    return new Promise((pronto) => {
      const fundo = document.createElement("div");
      fundo.id = "corrFundo";
      fundo.innerHTML = `<style>
#corrFundo{position:fixed;inset:0;background:rgba(15,23,32,.45);z-index:99999;display:flex;align-items:flex-start;justify-content:center;overflow:auto;padding:10px;font-family:Inter,"Segoe UI",Arial,sans-serif}
#corrFundo .jan{background:#fff;border-radius:14px;width:100%;max-width:560px;box-shadow:0 10px 30px rgba(0,0,0,.25);overflow:hidden}
#corrFundo .top{background:#0f6e7e;color:#fff;padding:12px 16px;font-size:16px;font-weight:700}
#corrFundo .top small{display:block;font-weight:400;font-size:12.5px;opacity:.92;margin-top:3px}
#corrFundo .corpo{padding:12px 14px}
#corrFundo .card{border:1px solid #e3e7eb;border-left:5px solid #f0a020;border-radius:10px;padding:10px 12px;margin-bottom:10px}
#corrFundo .card.ok{border-left-color:#1f9d55;background:#f0faf3}
#corrFundo .card b{font-size:14px}#corrFundo .card small{display:block;color:#6b7280;font-size:12px;margin:3px 0 7px}
#corrFundo .op{display:flex;gap:7px;align-items:flex-start;padding:6px 8px;border:1px solid #e3e7eb;border-radius:8px;margin-top:5px;font-size:13px;cursor:pointer;background:#fff}
#corrFundo .op input{margin-top:2px;accent-color:#0f6e7e}
#corrFundo .rod{display:flex;justify-content:flex-end;gap:8px;padding:10px 14px;border-top:1px solid #eef0f2;flex-wrap:wrap}
#corrFundo button{border-radius:999px;padding:8px 14px;font-weight:700;font-size:13px;cursor:pointer}
#corrFundo .bt{background:#0f6e7e;color:#fff;border:0}#corrFundo .bt:disabled{opacity:.45;cursor:default}
#corrFundo .bt2{background:#fff;color:#0f6e7e;border:2px solid #0f6e7e}
</style><div class="jan"><div class="top">Confira as disciplinas<small>Antes de registrar, preciso saber qual disciplina do horário da escola é cada uma destas do seu SIAGE. Nada foi registrado ainda.</small></div>
<div class="corpo">${perguntas.map((p, k) => `<div class="card" data-k="${k}"><b>${esc(p.turma)} · ${esc(p.componente)}</b>${p.semestre ? ` <span style="font-size:12px;color:#6b7280">(${p.semestre}º semestre)</span>` : ""}
<small>${esc(MOTIVO[p.motivo] || "")} Qual é a certa?</small>
${[...p.opcoes.map((o, j) => [String(j), rotulo(o)]), ["nenhuma", "Não tem aula desta disciplina no horário"]].map(([v, t]) =>
  `<label class="op"><input type="radio" name="corr${k}" value="${v}"> <span>${esc(t)}</span></label>`).join("")}</div>`).join("")}
<div style="font-size:12px;color:#6b7280">Sua resposta fica guardada: não pergunto de novo.</div></div>
<div class="rod"><button class="bt2" id="corrDepois">Agora não</button><button class="bt" id="corrOk" disabled>Salvar e continuar</button></div></div>`;
      document.body.appendChild(fundo);
      const cards = [...fundo.querySelectorAll(".card")];
      const ok = fundo.querySelector("#corrOk");
      const valor = (c) => { const r = c.querySelector("input:checked"); return r ? r.value : ""; };
      const conferir = () => {
        cards.forEach((c) => c.classList.toggle("ok", !!valor(c)));
        ok.disabled = cards.some((c) => !valor(c));
      };
      fundo.querySelectorAll("input[type=radio]").forEach((r) => r.addEventListener("change", conferir));
      fundo.querySelector("#corrDepois").addEventListener("click", () => { fundo.remove(); pronto(null); });
      ok.addEventListener("click", async () => {
        const respostas = {};
        cards.forEach((c) => {
          const p = perguntas[+c.dataset.k], v = valor(c);
          respostas[p.chave] = v === "nenhuma" ? { nenhuma: true } : { ...p.opcoes[+v] };
        });
        await salvar(respostas);
        fundo.remove();
        pronto(respostas);
      });
    });
  }
  return { ler, salvar, esquecer, perguntar };
})();
