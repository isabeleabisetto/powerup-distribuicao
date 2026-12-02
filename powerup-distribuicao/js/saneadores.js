// Tela "Saneadores prontos" (abre pelo botão no topo do quadro).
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
    p = await RC.prepararConferencia(RC.PU.cfg(boardId));
    if (!RC.PU.podeVerSaneadores(eu, p.q.regraHoje)) {
      el.innerHTML = aviso('erro', 'Este botão é de quem distribui e de quem está marcado em "Saneador (gera minutas)" na regra de hoje.') + FECHAR;
      ligarFechar(); return;
    }
    montar();
  }

  function montar() {
    var h = '';
    if (p.aviso) h += aviso('erro', esc(p.aviso) + (p.aviso === RC.MSG_SEM_CONFERENCIA ? '. Marque quem confere na "Regra do dia".' : ''));
    else {
      h += '<p class="suave">Em conferência hoje: <b>' + esc(RC.grupoConferencia(p.regra).map(function (x) { return x.pessoa + (x.n != null ? ' (até ' + x.n + ' por dia)' : ''); }).join(', ')) + '</b>' +
        (p.vez ? ' · Na vez da conferência: <b>' + esc(p.vez) + '</b>' : '') + '</p>';
    }
    if (!p.cards.length) h += aviso('info', 'Não há cartões sem responsável em "' + esc(RC.LISTA_SANEADORES) + '".');
    else {
      h += '<p><label><input type="checkbox" id="todos"> <b>Marcar todos</b> (' + p.cards.length + ')</label></p><table class="totais">' +
        p.cards.map(function (c) {
          return '<tr><td><label><input type="checkbox" data-id="' + esc(c.id) + '"' + (marcados[c.id] ? ' checked' : '') + '> <span class="processo">' + esc(c.num) + '</span></label></td><td data-quem="' + esc(c.id) + '"></td></tr>';
        }).join('') + '</table>';
    }
    h += '<div id="resumo"></div><div class="botoes"><button class="principal" id="confirmar" disabled>Distribuir para conferência</button><button id="fechar">Fechar</button></div>';
    el.innerHTML = h;
    el.querySelectorAll('input[data-id]').forEach(function (i) { i.onchange = function () { marcados[i.getAttribute('data-id')] = i.checked; previa(); }; });
    var todos = document.getElementById('todos');
    if (todos) todos.onchange = function () { p.cards.forEach(function (c) { marcados[c.id] = todos.checked; }); montar(); document.getElementById('todos').checked = todos.checked; };
    document.getElementById('confirmar').onclick = confirmar;
    ligarFechar();
    previa();
  }

  function escolhidos() { return p.cards.filter(function (c) { return marcados[c.id]; }); }

  function previa() {
    var btn = document.getElementById('confirmar'), box = document.getElementById('resumo');
    el.querySelectorAll('[data-quem]').forEach(function (td) { td.textContent = ''; });
    btn.disabled = true; box.innerHTML = '';
    var itens = escolhidos();
    if (p.aviso || !itens.length) return;
    var d = RC.calcularConferencia(itens, p.regra, p.vez, p.jaHoje);
    itens.forEach(function (c) {
      var td = el.querySelector('[data-quem="' + c.id + '"]');
      if (td) td.textContent = d.dono[c.id] ? '→ ' + d.dono[c.id] : 'fica sem responsável (limite do dia)';
    });
    var n = itens.length - d.semDono.length;
    box.innerHTML = '<p class="suave">' + n + ' cartão(ões) a distribuir. Depois, fica na vez da conferência: <b>' + esc(d.proximo || '—') + '</b>.</p>' +
      (d.semDono.length ? aviso('atencao', d.semDono.length + ' passam do limite do dia e continuam sem responsável.') : '');
    btn.disabled = !n;
    RC.PU.ajustarAltura();
  }

  async function confirmar() {
    var ids = escolhidos().map(function (c) { return c.id; }), logs = [];
    el.innerHTML = '<h2>Distribuindo para conferência…</h2><pre class="log" id="log"></pre>';
    var elLog = document.getElementById('log');
    var log = function (m) { logs.push(m); elLog.textContent = logs.join('\n'); elLog.scrollTop = elLog.scrollHeight; };
    try {
      var r = await RC.distribuirSaneadores(RC.PU.cfg(boardId), ids, log);
      if (r.erro) el.innerHTML = aviso('erro', esc(r.erro)) + FECHAR;
      else el.innerHTML = aviso('ok', r.distribuidos.length + ' saneador(es) distribuído(s) para conferência.') + '<pre>' + esc(r.texto) + '</pre>' +
        (r.semDono.length ? aviso('atencao', 'Sem responsável (limite do dia): ' + esc(r.semDono.join(', '))) : '') +
        (logs.some(function (l) { return l.indexOf('⚠') === 0; }) ? '<pre class="log">' + esc(logs.join('\n')) + '</pre>' : '') + FECHAR;
    } catch (e) {
      el.innerHTML = aviso('erro', 'Algo deu errado: ' + esc(e.message) + '. Confira o RESUMO DO DIA antes de tentar de novo.') + FECHAR;
    }
    ligarFechar();
  }

  RC.PU.iniciarTela(el, carregar);
})();
