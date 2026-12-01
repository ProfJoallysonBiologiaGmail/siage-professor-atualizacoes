// Botões de data (Início / Fim): o botão inteiro abre o calendário e mostra a data no meio.
(() => {
  const br = (v) => (v ? v.split("-").reverse().join("/") : "");
  const pares = [["de", "deBotao", "deTexto", "Desde o começo"], ["ate", "ateBotao", "ateTexto", "Sem limite"]];
  const mostrar = () => pares.forEach(([inp, , txt, vazio]) => { $(txt).textContent = br($(inp).value) || vazio; });
  for (const [inp, bot] of pares) {
    $(bot).addEventListener("click", () => {
      const i = $(inp);
      try { i.showPicker(); } catch { i.focus(); i.click(); }
    });
    $(inp).addEventListener("change", mostrar);
    $(inp).addEventListener("input", mostrar);
  }
  // popup.js preenche as datas ao abrir (sem disparar "change"); acompanha esses valores
  let antes = "";
  setInterval(() => { const agora = $("de").value + "|" + $("ate").value; if (agora !== antes) { antes = agora; mostrar(); } }, 250);
  mostrar();
})();
