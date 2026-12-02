// Começo comum das telas: confere a autorização da pessoa antes de mostrar o conteúdo.
var RC = (typeof RC !== 'undefined' && RC) || {};
RC.PU = RC.PU || {};

RC.PU.t = TrelloPowerUp.iframe({ appKey: CONFIG.appKey, appName: CONFIG.appName });

RC.PU.ajustarAltura = function () {
  try { RC.PU.t.sizeTo(document.body); } catch (e) { /* modal não precisa */ }
};

RC.PU.iniciarTela = async function (el, mostrar) {
  var t = RC.PU.t;
  try {
    if (await RC.PU.prepararApi(t)) { await mostrar(); RC.PU.ajustarAltura(); return; }
  } catch (e) { /* segue para o pedido de autorização */ }
  el.innerHTML = '<p>Na primeira vez, o Trello pede para você autorizar o Power-Up a mexer nos cartões em seu nome.</p>' +
    '<div class="botoes"><button class="principal" id="autorizar">Autorizar</button></div><div id="msgAut"></div>';
  RC.PU.ajustarAltura();
  document.getElementById('autorizar').onclick = async function () {
    try {
      await RC.PU.autorizar(t);
      if (await RC.PU.prepararApi(t)) { el.innerHTML = ''; await mostrar(); RC.PU.ajustarAltura(); }
    } catch (e) {
      document.getElementById('msgAut').innerHTML = '<div class="aviso erro">A autorização não foi concluída. Tente de novo.</div>';
      RC.PU.ajustarAltura();
    }
  };
};
