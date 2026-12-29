// 6.3.2 (professor 29/12): um campo só para o aluno. O professor digita parte do nome e escolhe na lista
// que abre logo embaixo (autocompletar); sem digitar, a seta ▾ ou um clique mostram todos, como uma lista comum. O <select> antigo continua existindo, escondido, e guarda o aluno escolhido; as
// funções de filtro de faltas.js e mudar.js continuam enchendo esse select como antes.
(() => {
  function campoAluno(idCampo, idSelect) {
    const campo = document.getElementById(idCampo), sel = document.getElementById(idSelect);
    if (!campo || !sel) return;
    sel.hidden = true;
    sel.style.display = "none";
    campo.placeholder = "Digite o nome ou clique para ver a lista";
    const caixa = document.createElement("div");
    caixa.className = "campoAluno";
    campo.parentNode.insertBefore(caixa, campo);
    caixa.append(campo);
    const lista = document.createElement("div");
    lista.className = "listaAluno";
    lista.hidden = true;
    caixa.append(lista);
    // Seta ▾: sem digitar nada, funciona como uma lista comum com todos os alunos da turma
    campo.type = "text";
    const seta = document.createElement("button");
    seta.type = "button";
    seta.className = "setaAluno";
    seta.title = "Ver todos os alunos";
    seta.textContent = "▾";
    caixa.append(seta);
    seta.addEventListener("mousedown", (ev) => {
      ev.preventDefault();
      if (!lista.hidden) { lista.hidden = true; return; }
      if (campo.value) { campo.value = ""; campo.dispatchEvent(new Event("input", { bubbles: true })); }
      campo.focus();
      desenhar();
    });
    let marcado = -1;

    const opcoes = () => [...sel.options];
    // O aluno só vale quando o texto do campo é exatamente um nome da lista (escolhido ou digitado inteiro)
    function conferir() {
      const igual = opcoes().find((o) => o.textContent === campo.value);
      if (igual) sel.value = igual.value; else sel.selectedIndex = -1;
      campo.classList.toggle("ok", !!igual);
    }
    function desenhar() {
      lista.innerHTML = "";
      marcado = -1;
      const ops = opcoes();
      ops.forEach((o, i) => {
        const d = document.createElement("div");
        d.className = "it" + (o.value === sel.value ? " sel" : "");
        d.textContent = o.textContent;
        d.addEventListener("mousedown", (ev) => { ev.preventDefault(); escolher(i); });
        lista.append(d);
      });
      lista.hidden = !(document.activeElement === campo && ops.length && !(ops.length === 1 && campo.value === ops[0].textContent));
    }
    function escolher(i) {
      const o = opcoes()[i];
      if (!o) return;
      campo.value = o.textContent;
      sel.value = o.value;
      campo.classList.add("ok");
      lista.hidden = true;
      sel.dispatchEvent(new Event("change", { bubbles: true }));
    }
    function marcar(i) {
      const its = [...lista.children];
      if (!its.length) return;
      marcado = (i + its.length) % its.length;
      its.forEach((d, k) => d.classList.toggle("mk", k === marcado));
      its[marcado].scrollIntoView({ block: "nearest" });
    }

    // faltas.js / mudar.js refazem as opções a cada letra; depois disso, conferimos e redesenhamos
    new MutationObserver(() => { conferir(); desenhar(); }).observe(sel, { childList: true });
    campo.addEventListener("input", () => queueMicrotask(() => { conferir(); desenhar(); }));
    campo.addEventListener("focus", () => { conferir(); desenhar(); });
    campo.addEventListener("click", () => { if (lista.hidden) desenhar(); });
    campo.addEventListener("blur", () => setTimeout(() => { lista.hidden = true; }, 120));
    campo.addEventListener("keydown", (ev) => {
      if (ev.key === "ArrowDown") { ev.preventDefault(); if (lista.hidden) desenhar(); lista.hidden = !lista.children.length; marcar(marcado + 1); }
      else if (ev.key === "ArrowUp") { ev.preventDefault(); marcar(marcado - 1); }
      else if (ev.key === "Enter") {
        if (!lista.hidden && lista.children.length) { ev.preventDefault(); escolher(marcado >= 0 ? marcado : 0); }
      } else if (ev.key === "Escape") lista.hidden = true;
    });
    conferir();
  }
  campoAluno("fBusca", "fAluno");
  campoAluno("mBusca", "mAluno");
})();
