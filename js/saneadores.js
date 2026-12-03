// Tela "Saneadores rodados" (abre pelo botão no topo do quadro): marca os saneadores que já têm minuta do assistente.
(function () {
  var t = RC.PU.t, el = document.getElementById('conteudo'), esc = RC.PU.esc;
  var boardId = null, eu = null, p = null, marcados = {};

  function aviso(tipo, html) { return '<div class="aviso ' + tipo + '">' + html + '</div>'; }
  function ligarFechar() { var b = document.getElementById('fechar'); if (b) b.onclick = function () { t.closeModal(); }; }
  var FECHAR = '<div class="botoes"><button id="fechar">Fechar</button></div>';

  async function carregar() {
    var board = await t.board('id');
    var membro = await t.member('id', 'fullName', 'username');
    boardId = board.id; eu = RC.PU.pessoaDoMembro(membro);
    if (!RC.PU.podeMarcarMinuta(eu)) {
      el.innerHTML = aviso('erro', 'Este botão é de quem distribui e de quem roda os saneadores (' + esc(RC.PU.responsavelSaneadores()) + ').') + FECHAR;
      ligarFechar(); return;
    }
    if (!CONFIG.simulacao) await RC.migrarEtiquetas(boardId);
    p = await RC.prepararMinutas(RC.PU.cfg(boardId));
    montar();
  }

  function montar() {
    var h = '<p class="suave">Marque os saneadores que já têm a minuta do assistente. Eles ficam prontos para conferir e saem na próxima aplicação da "Regra do dia".</p>';
    if (!p.aguardando.length) h += aviso('info', 'Não há cartões com "' + esc(RC.ETIQUETA_RODAR) + '" em "' + esc(RC.LISTA_SANEADORES) + '".');
    else {
      h += '<p><label><input type="checkbox" id="todos"> <b>Marcar todos</b> (' + p.aguardando.length + ')</label></p><table class="totais">' +
        p.aguardando.map(function (c) {
          return '<tr><td><label><input type="checkbox" data-id="' + esc(c.id) + '"' + (marcados[c.id] ? ' checked' : '') + '> <span class="processo">' + esc(c.num) + '</span></label></td></tr>';
        }).join('') + '</table>';
    }
    h += '<div class="botoes"><button class="principal" id="confirmar" disabled>Marcar como prontas</button><button id="fechar">Fechar</button></div>';
    el.innerHTML = h;
    el.querySelectorAll('input[data-id]').forEach(function (i) { i.onchange = function () { marcados[i.getAttribute('data-id')] = i.checked; botao(); }; });
    var todos = document.getElementById('todos');
    if (todos) todos.onchange = function () { p.aguardando.forEach(function (c) { marcados[c.id] = todos.checked; }); montar(); document.getElementById('todos').checked = todos.checked; };
    document.getElementById('confirmar').onclick = confirmar;
    ligarFechar();
    botao();
  }

  function escolhidos() { return p.aguardando.filter(function (c) { return marcados[c.id]; }); }
  function botao() { document.getElementById('confirmar').disabled = !escolhidos().length; RC.PU.ajustarAltura(); }

  async function confirmar() {
    var ids = escolhidos().map(function (c) { return c.id; }), logs = [];
    if (!ids.length) return;
    el.innerHTML = '<h2>Marcando as minutas prontas…</h2><pre class="log" id="log"></pre>';
    var elLog = document.getElementById('log');
    var log = function (m) { logs.push(m); elLog.textContent = logs.join('\n'); elLog.scrollTop = elLog.scrollHeight; };
    try {
      var r = await RC.marcarMinutaPronta(RC.PU.cfg(boardId), ids, eu, log);
      if (r.erro) el.innerHTML = aviso('erro', esc(r.erro)) + FECHAR;
      else el.innerHTML = aviso('ok', r.marcados.length + ' saneador(es) pronto(s) para conferir.') + '<pre>' + esc(r.texto) + '</pre>' + FECHAR;
    } catch (e) {
      el.innerHTML = aviso('erro', 'Algo deu errado: ' + esc(e.message) + '. Confira o RESUMO DO DIA antes de tentar de novo.') + FECHAR;
    }
    ligarFechar();
  }

  RC.PU.iniciarTela(el, carregar);
})();
