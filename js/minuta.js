// Tela "Saneador rodado" (abre pelo botão do cartão de saneador).
(function () {
  var t = RC.PU.t, el = document.getElementById('conteudo'), esc = RC.PU.esc;

  function aviso(tipo, html) { return '<div class="aviso ' + tipo + '">' + html + '</div>'; }
  function ligarFechar() { var b = document.getElementById('fechar'); if (b) b.onclick = function () { t.closePopup(); }; }
  var FECHAR = '<div class="botoes"><button id="fechar">Fechar</button></div>';

  async function carregar() {
    var card = await t.card('id', 'name');
    var board = await t.board('id');
    var eu = RC.PU.pessoaDoMembro(await t.member('id', 'fullName', 'username'));
    var erro = null, item = null;
    if (!RC.PU.podeMarcarMinuta(eu)) erro = 'Este botão é de quem distribui e de quem roda os saneadores (' + RC.PU.responsavelSaneadores() + ').';
    else {
      var p = await RC.prepararMinutas(RC.PU.cfg(board.id));
      item = p.marcaveis.find(function (c) { return c.id === card.id; });
      if (!item) erro = 'Este cartão não está aguardando a minuta (precisa estar em "' + RC.LISTA_SANEADORES + '", sem responsável).';
    }
    if (erro) { el.innerHTML = aviso('erro', esc(erro)) + FECHAR; ligarFechar(); RC.PU.ajustarAltura(); return; }
    el.innerHTML = '<p>Processo <span class="processo">' + esc(item.num) + '</span></p><p class="suave">Passa para "' + esc(RC.ETIQUETA_CONFERENCIA) + '" e é avisado no RESUMO DO DIA.</p>' +
      '<div class="botoes"><button class="principal" id="confirmar">Saneador rodado</button><button id="fechar">Cancelar</button></div>';
    document.getElementById('confirmar').onclick = async function () {
      el.innerHTML = '<p>Marcando…</p>';
      try {
        var r = await RC.marcarMinutaPronta(RC.PU.cfg(board.id), [item.id], eu);
        el.innerHTML = (r.erro ? aviso('erro', esc(r.erro)) : aviso('ok', 'Pronto para conferir.') + '<pre>' + esc(r.texto) + '</pre>') + FECHAR;
      } catch (e) { el.innerHTML = aviso('erro', 'Algo deu errado: ' + esc(e.message)) + FECHAR; }
      ligarFechar(); RC.PU.ajustarAltura();
    };
    ligarFechar();
    RC.PU.ajustarAltura();
  }

  RC.PU.iniciarTela(el, carregar);
})();
