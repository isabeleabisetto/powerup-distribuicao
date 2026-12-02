// Tela "Reclassificar" (processo concluso no localizador errado; abre pelo botão do cartão).
(function () {
  var t = RC.PU.t, el = document.getElementById('conteudo'), esc = RC.PU.esc;
  var boardId = null, cardId = null, eu = null, q = null, sugestao = null;

  function aviso(tipo, html) { return '<div class="aviso ' + tipo + '">' + html + '</div>'; }
  function ligarFechar() { var b = document.getElementById('fechar'); if (b) b.onclick = function () { t.closePopup(); }; }
  var FECHAR = '<div class="botoes"><button id="fechar">Fechar</button></div>';
  function valor(id) { var x = document.getElementById(id); return x ? x.value : ''; }
  function pedido() {
    return { cardId: cardId, destino: valor('destino'), autor: eu, distribuidor: RC.PU.podeDistribuir(eu), sentenciante: valor('sentenciante') };
  }

  async function carregar() {
    var card = await t.card('id');
    var board = await t.board('id');
    var membro = await t.member('id', 'fullName', 'username');
    cardId = card.id; boardId = board.id; eu = RC.PU.pessoaDoMembro(membro);
    q = await RC.lerQuadro(RC.PU.cfg(boardId));
    var base = pedido(); base.destino = 'saneador';
    var p = RC.planoReclassificacao(q, base);          // checagens de coluna e de quem pode
    if (p.erro) { el.innerHTML = aviso('erro', esc(p.erro)) + FECHAR; ligarFechar(); RC.PU.ajustarAltura(); return; }
    try { sugestao = await RC.PU.sugerirSentenciante(boardId, p.card); } catch (e) { sugestao = null; }
    montar(p);
  }

  function montar(p) {
    el.innerHTML =
      '<p>Processo <span class="processo">' + esc(p.num) + '</span><br><span class="suave">' + (p.anterior ? 'Está com ' + esc(p.anterior) + '.' : 'Sem responsável.') + '</span></p>' +
      '<label class="campo" for="destino">Na verdade é</label><select id="destino"><option value="">Escolha…</option>' +
      Object.keys(RC.DESTINOS_RECLASS).map(function (k) { return '<option value="' + k + '">' + esc(RC.DESTINOS_RECLASS[k]) + '</option>'; }).join('') + '</select>' +
      '<div id="quem" hidden><label class="campo" for="sentenciante">Quem fez a sentença embargada</label><select id="sentenciante"><option value="">Escolha…</option>' +
      RC.PU.nomes().map(function (n) { return '<option value="' + esc(n) + '"' + (sugestao && sugestao.nome === n ? ' selected' : '') + '>' + esc(n) + '</option>'; }).join('') +
      '<option value="' + RC.SENTENCIANTE_FORA + '">Não está mais na equipe</option></select>' +
      (sugestao ? '<p class="suave">Sugestão: ' + esc(sugestao.nome) + ' (' + esc(sugestao.fonte) + '). Confira.</p>' : '<p class="suave">Não achei sugestão; confira no Projudi.</p>') + '</div>' +
      '<div id="previa"></div>' +
      '<div class="botoes"><button class="principal" id="confirmar" disabled>Reclassificar</button><button id="fechar">Cancelar</button></div>';
    document.getElementById('destino').onchange = atualizar;
    document.getElementById('sentenciante').onchange = atualizar;
    document.getElementById('confirmar').onclick = confirmar;
    ligarFechar();
    RC.PU.ajustarAltura();
  }

  function atualizar() {
    var box = document.getElementById('previa'), btn = document.getElementById('confirmar'), destino = valor('destino');
    document.getElementById('quem').hidden = destino !== 'edsentenca';
    btn.disabled = true; box.innerHTML = '';
    if (destino && (destino !== 'edsentenca' || valor('sentenciante'))) {
      var P = RC.planoReclassificacao(q, pedido());
      if (P.erro) box.innerHTML = aviso('erro', esc(P.erro));
      else {
        var h = 'Vai para a coluna <b>' + esc(P.lista) + '</b>, ' + (P.dono ? 'com <b>' + esc(P.dono) + '</b>.' : 'sem responsável no título.');
        if (destino !== 'edsentenca' && P.anterior) h += '<br>Sem compensação: ' + esc(P.anterior) + ' fica com um a menos hoje.';
        if (P.nota) h += '<br>' + esc(P.nota);
        if (P.linhas.length) h += '<br>' + P.linhas.slice(1).map(esc).join('<br>');
        box.innerHTML = aviso('info', h);
        btn.disabled = false;
      }
    }
    RC.PU.ajustarAltura();
  }

  async function confirmar() {
    var dados = pedido();
    el.innerHTML = '<p>Reclassificando…</p>';
    RC.PU.ajustarAltura();
    try {
      var r = await RC.reclassificar(RC.PU.cfg(boardId), dados);
      el.innerHTML = r.erro ? aviso('erro', esc(r.erro)) + FECHAR
        : aviso('ok', 'Reclassificado.') + '<pre>' + esc(r.texto.replace(/^\[SIMULAÇÃO\]\s*/, '')) + '</pre>' + FECHAR;
    } catch (e) {
      el.innerHTML = aviso('erro', 'Algo deu errado: ' + esc(e.message) + '. Confira o cartão e o RESUMO DO DIA antes de tentar de novo.') + FECHAR;
    }
    ligarFechar();
    RC.PU.ajustarAltura();
  }

  RC.PU.iniciarTela(el, carregar);
})();
