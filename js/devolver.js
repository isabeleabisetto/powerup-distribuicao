// Tela "Devolver para redistribuição" (botão do cartão, só para o estagiário, no próprio processo).
(function () {
  var t = RC.PU.t, el = document.getElementById('conteudo'), esc = RC.PU.esc;
  var ctx = null, boardId = null, num = null;

  function aviso(tipo, html) { return '<div class="aviso ' + tipo + '">' + html + '</div>'; }
  function ligarFechar() { var b = document.getElementById('fechar'); if (b) b.onclick = function () { t.closePopup(); }; }
  function recusar(msg) {
    el.innerHTML = aviso('erro', esc(msg)) + '<div class="botoes"><button id="fechar">Fechar</button></div>';
    ligarFechar(); RC.PU.ajustarAltura();
  }

  async function carregar() {
    var card = await t.card('id', 'name');
    var board = await t.board('id');
    var membro = await t.member('id', 'fullName', 'username');
    boardId = board.id;
    var eu = RC.PU.pessoaDoMembro(membro);
    num = RC.PU.numDe(card.name);
    var dono = RC.pessoaDaEquipe(RC.donoDoTitulo(card.name), RC.PU.equipe());
    if (!RC.PU.ehEstagiario(eu) || dono !== eu) return recusar('A devolução é só do estagiário, nos próprios processos.');
    if (!RC.NUM_RE.test(num)) return recusar('O título do cartão não tem número de processo.');
    ctx = await RC.PU.contexto(boardId);
    if (!ctx.resumo) return recusar('Não há nenhum cartão "RESUMO DO DIA" no quadro.');
    el.innerHTML = '<p>Devolver o processo <span class="processo">' + esc(num) + '</span> para redistribuição?</p>' +
      '<p class="suave">Vai para o próximo da vez, sem compensação.</p>' +
      '<div class="botoes"><button class="principal" id="confirmar">Devolver</button><button id="fechar">Cancelar</button></div>';
    document.getElementById('confirmar').onclick = confirmar;
    ligarFechar();
  }

  async function confirmar() {
    el.innerHTML = '<p>Devolvendo… Aguarde o botão "Fechar".</p>';
    RC.PU.ajustarAltura();
    try {
      RC.ORIGEM = 'pelo Power-Up';
      await RC.trello('POST', '/cards/' + ctx.resumo.id + '/actions/comments', { text: RC.PU.comandoDevolucao(num) });
      await RC.distribuirPelaRegra(RC.PU.cfg(boardId), function () {}, { somente: ['devolucao'] });
      var a = await RC.trello('GET', '/cards/' + ctx.resumo.id + '/actions', { filter: 'commentCard', limit: 30 });
      var r = a.find(function (x) { return (x.data.text || '').indexOf('Devolução ' + num) >= 0; });
      var feita = r && !/não feita/i.test(r.data.text);
      el.innerHTML = (feita ? aviso('ok', 'Processo devolvido.') : aviso(r ? 'erro' : 'atencao', r ? 'A devolução não foi feita.' : 'O pedido foi registrado no RESUMO, mas não vi a resposta.')) +
        (r ? '<pre>' + esc(r.data.text) + '</pre>' : '') + '<div class="botoes"><button class="principal" id="fechar">Fechar</button></div>';
    } catch (e) {
      el.innerHTML = aviso('erro', 'Algo deu errado: ' + esc(e.message)) + '<div class="botoes"><button id="fechar">Fechar</button></div>';
    }
    ligarFechar();
    RC.PU.ajustarAltura();
  }

  RC.PU.iniciarTela(el, carregar);
})();
