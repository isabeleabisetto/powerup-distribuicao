// Tela "Urgente posterior" (botão no topo do quadro, para toda a equipe).
(function () {
  var t = RC.PU.t, el = document.getElementById('conteudo'), esc = RC.PU.esc;
  var ctx = null, boardId = null;

  function aviso(tipo, html) { return '<div class="aviso ' + tipo + '">' + html + '</div>'; }
  function ligarFechar() { var b = document.getElementById('fechar'); if (b) b.onclick = function () { t.closeModal(); }; }

  async function carregar() {
    var board = await t.board('id');
    var membro = await t.member('id', 'fullName', 'username');
    boardId = board.id;
    if (!RC.PU.pessoaDoMembro(membro)) {
      el.innerHTML = aviso('erro', 'Não reconheci você na equipe.') + '<div class="botoes"><button id="fechar">Fechar</button></div>';
      ligarFechar(); return;
    }
    ctx = await RC.PU.contexto(boardId);
    montar();
  }

  function montar() {
    el.innerHTML =
      '<p class="suave">Confira a capa no Projudi e cole o número do processo (um por linha). Vai para quem está na vez na distribuição do dia.</p>' +
      '<textarea id="nums" rows="4" style="width:100%;box-sizing:border-box;font:inherit" placeholder="0000000-00.2026.8.16.0188"></textarea>' +
      '<div class="botoes"><button class="principal" id="distribuir" disabled>Distribuir</button><button id="fechar">Cancelar</button></div>' +
      '<div id="previa"></div>';
    document.getElementById('nums').oninput = atualizar;
    document.getElementById('distribuir').onclick = distribuir;
    ligarFechar();
  }

  function atualizar() {
    var texto = document.getElementById('nums').value;
    var p = RC.PU.previaUrgente(ctx, texto), box = document.getElementById('previa'), btn = document.getElementById('distribuir');
    btn.disabled = true;
    if (p.erro) { box.innerHTML = aviso('erro', esc(p.erro)); return; }
    if (!p.nums.length) { box.innerHTML = texto.trim() ? aviso('atencao', 'Ainda não reconheci um número de processo completo.') : ''; return; }
    box.innerHTML = '<table class="totais">' + p.linhas.map(function (l) {
      return '<tr><td class="processo">' + esc(l.num) + '</td><td>' + esc(l.texto) + '</td></tr>';
    }).join('') + '</table>' + (p.semRegra ? aviso('atencao', 'Não há regra válida. O pedido fica registrado e é atendido quando a regra for comentada.') : '');
    btn.disabled = false;
  }

  async function distribuir() {
    var p = RC.PU.previaUrgente(ctx, document.getElementById('nums').value);
    if (p.erro || !p.nums.length) return;
    el.innerHTML = '<p>Distribuindo… Não feche a janela até aparecer o botão "Fechar".</p>';
    try {
      RC.ORIGEM = 'pelo Power-Up';
      await RC.trello('POST', '/cards/' + ctx.resumo.id + '/actions/comments', { text: RC.PU.comandoUrgente(p.nums) });
      await RC.distribuirPelaRegra(RC.PU.cfg(boardId), function () {}, { somente: ['urgente'] });
      var a = await RC.trello('GET', '/cards/' + ctx.resumo.id + '/actions', { filter: 'commentCard', limit: 30 });
      var respostas = p.nums.map(function (n) {
        var r = a.find(function (x) { var s = (x.data.text || '').replace(/^\[SIMULAÇÃO\]\s*/, ''); return s.indexOf('Urgente posterior ' + n) === 0; });
        return r ? r.data.text : n + ': o pedido foi registrado, mas não vi a resposta. Confira o RESUMO DO DIA.';
      });
      el.innerHTML = respostas.map(function (r) { return '<pre>' + esc(r) + '</pre>'; }).join('') + '<div class="botoes"><button class="principal" id="fechar">Fechar</button></div>';
    } catch (e) {
      el.innerHTML = aviso('erro', 'Algo deu errado: ' + esc(e.message) + '. Confira o RESUMO DO DIA antes de tentar de novo.') + '<div class="botoes"><button id="fechar">Fechar</button></div>';
    }
    ligarFechar();
  }

  RC.PU.ajustarAltura = function () {};
  RC.PU.iniciarTela(el, carregar);
})();
