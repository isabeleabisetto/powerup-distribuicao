// Tela "Pedir compensação" (abre pelo botão do cartão).
(function () {
  var t = RC.PU.t, el = document.getElementById('conteudo'), esc = RC.PU.esc;
  var ctx = null, eu = null, cardId = null, boardId = null;

  function aviso(tipo, html) { return '<div class="aviso ' + tipo + '">' + html + '</div>'; }

  async function carregar() {
    var card = await t.card('id', 'name');
    var board = await t.board('id');
    var membro = await t.member('id', 'fullName', 'username');
    cardId = card.id; boardId = board.id; eu = RC.PU.pessoaDoMembro(membro);
    ctx = await RC.PU.contexto(boardId);
    montar();
  }

  function montar() {
    var p = RC.PU.previaCompensacao(ctx, cardId, eu, null);
    if (p.erro) { el.innerHTML = aviso('erro', esc(p.erro)) + '<div class="botoes"><button id="fechar">Fechar</button></div>'; ligarFechar(); return; }
    var opcoesAss = RC.PU.nomes().filter(function (n) { return RC.norm(n) !== RC.norm(eu); })
      .map(function (n) {     // v3.2.2: a lista já mostra o que acontece com cada nome
        var pv = RC.PU.previaCompensacao(ctx, cardId, eu, n);
        var marca = pv.erro ? ' (ausente hoje: combinar com quem distribui)' : pv.foraDivisao ? ' (não entrou hoje: sem compensação)' : '';
        return '<option value="' + esc(n) + '">' + esc(n + marca) + '</option>';
      }).join('');
    var opcoesMot = RC.PU.MOTIVOS.map(function (m) { return '<option value="' + esc(m.valor) + '">' + esc(m.rotulo) + '</option>'; }).join('');
    el.innerHTML =
      '<p>Processo <span class="processo">' + esc(p.num) + '</span><br><span class="suave">Hoje com você (' + esc(eu) + ').</span></p>' +
      '<label class="campo" for="motivo">Motivo</label><select id="motivo"><option value="">Escolha…</option>' + opcoesMot + '</select>' +
      '<label class="campo" for="assessor">Vai para</label><select id="assessor"><option value="">Escolha…</option>' + opcoesAss + '</select>' +
      '<div id="previa"></div>' +
      '<div class="botoes"><button class="principal" id="confirmar" disabled>Confirmar</button><button id="fechar">Cancelar</button></div>';
    document.getElementById('motivo').onchange = atualizar;
    document.getElementById('assessor').onchange = atualizar;
    document.getElementById('confirmar').onclick = confirmar;
    ligarFechar();
    RC.PU.ajustarAltura();
  }

  function ligarFechar() { var b = document.getElementById('fechar'); if (b) b.onclick = function () { t.closePopup(); }; }

  function atualizar() {
    var motivo = document.getElementById('motivo').value, V = document.getElementById('assessor').value;
    var box = document.getElementById('previa'), btn = document.getElementById('confirmar');
    btn.disabled = true; box.innerHTML = '';
    if (V) {
      var p = RC.PU.previaCompensacao(ctx, cardId, eu, V);
      if (p.erro) box.innerHTML = aviso('erro', esc(p.erro));
      else if (p.troca) {
        var tipoT = RC.nomeTipo(p.troca.cand.tipo);
        box.innerHTML = aviso('info', 'Este processo vai para <b>' + esc(V) + '</b>.<br>Em troca, você recebe o <span class="processo">' + esc(p.troca.cand.num) +
          '</span> (' + esc(tipoT) + (p.troca.via === 'mesmo tipo' ? ', o mais recente de ' + esc(V) + ' desse tipo' :', porque ' + esc(V) + ' não tem ' + esc(RC.nomeTipo(p.tipo)) + ' para trocar') + ').');
        btn.disabled = !motivo;
      } else if (p.semPendencia) {
        box.innerHTML = aviso('atencao', 'Este processo vai para <b>' + esc(V) + '</b>, sem cartão em troca e <b>sem pendência</b>' + (p.ausenteHoje ? '.' : p.foraDivisao ? ': ' + esc(V) + ' não entrou na divisão de hoje.' : ': ' + esc(V) + ' está fora da alternância de ' + esc(RC.nomeTipo(p.tipo, true)) + ' hoje.'));
        btn.disabled = !motivo;
      } else {
        box.innerHTML = aviso('atencao', 'Este processo vai para <b>' + esc(V) + '</b>, mas ' + esc(V) + ' não tem cartão do mesmo tipo para trocar agora. Fica a pendência "' +
          esc(RC.textoPend({ v: V, tipo: p.tipo, b: eu })) + '", quitada na próxima ' + (p.tipo === 'saneador' ? 'distribuição de saneadores' : 'alternância') + '.');
        btn.disabled = !motivo;
      }
      if (!p.erro && p.ausenteHoje) box.innerHTML += aviso('atencao', esc(RC.avisoAusenteHoje(V)));
    }
    RC.PU.ajustarAltura();
  }

  async function confirmar() {
    var motivo = document.getElementById('motivo').value, V = document.getElementById('assessor').value;
    var p = RC.PU.previaCompensacao(ctx, cardId, eu, V);
    if (p.erro || !motivo) return;
    el.innerHTML = '<p>Fazendo a compensação…</p>';
    RC.PU.ajustarAltura();
    try {
      RC.ORIGEM = 'pelo Power-Up';
      await RC.trello('POST', '/cards/' + ctx.resumo.id + '/actions/comments', { text: RC.PU.comandoCompensacao(p.num, motivo, V) });
      await RC.distribuirPelaRegra(RC.PU.cfg(boardId), function () {}, { somente: ['compensacao'], semCores: true });
      var resp = await RC.PU.respostaCompensacao(ctx.resumo.id, p.num);
      var ok = resp && /compensação feita/i.test(resp) && !/não feita/i.test(resp);
      el.innerHTML = (ok ? aviso('ok', 'Compensação feita.') : aviso(resp ? 'erro' : 'atencao', resp ? 'Compensação não feita.' : 'O pedido foi registrado no RESUMO, mas não vi a resposta. Confira o RESUMO DO DIA.')) +
        (resp ? '<pre>' + esc(resp.replace(/^\[SIMULAÇÃO\]\s*/, '')) + '</pre>' : '') +
        '<div class="botoes"><button class="principal" id="fechar">Fechar</button></div>';
    } catch (e) {
      el.innerHTML = aviso('erro', 'Algo deu errado: ' + esc(e.message)) + '<div class="botoes"><button id="fechar">Fechar</button></div>';
    }
    ligarFechar();
    RC.PU.ajustarAltura();
  }

  RC.PU.iniciarTela(el, carregar);
})();
