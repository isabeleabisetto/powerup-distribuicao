// Diz ao Trello quais botões o Power-Up mostra e onde.
(function () {
  var base = new URL('.', location.href).href;
  var icone = function (nome) { return { dark: base + 'icones/' + nome + '-claro.svg', light: base + 'icones/' + nome + '.svg' }; };

  async function pessoaAtual(t) {
    try { return RC.PU.pessoaDoMembro(await t.member('id', 'fullName', 'username')); } catch (e) { return null; }
  }

  // Para quem não distribui: é quem gera as minutas na regra de hoje? (guardado por 1 minuto)
  var cacheGera = { t: 0, board: '', regra: null };
  async function regraDeHoje(t) {
    try {
      var board = await t.board('id');
      if (cacheGera.board === board.id && Date.now() - cacheGera.t < 60000) return cacheGera.regra;
      if (!(await RC.PU.prepararApi(t))) return null;
      var ctx = await RC.PU.contexto(board.id);
      cacheGera = { t: Date.now(), board: board.id, regra: ctx.ehHoje ? ctx.regraHoje : null };
      return cacheGera.regra;
    } catch (e) { return null; }
  }

  TrelloPowerUp.initialize({
    // Botões no topo do quadro: "Regra do dia" para quem distribui; "Saneadores prontos" também para quem gera as minutas.
    'board-buttons': async function (t) {
      var nome = await pessoaAtual(t), botoes = [];
      if (!nome) return botoes;
      var distribui = RC.PU.podeDistribuir(nome);
      if (distribui) botoes.push({
        icon: icone('regra'),
        text: 'Regra do dia',
        callback: function (t2) {
          return t2.modal({ title: 'Regra do dia', url: './regra.html', fullscreen: false, height: 680 });
        }
      });
      if (distribui || RC.PU.podeVerSaneadores(nome, await regraDeHoje(t))) botoes.push({
        icon: icone('regra'),
        text: 'Saneadores prontos',
        callback: function (t2) {
          return t2.modal({ title: 'Saneadores prontos', url: './saneadores.html', fullscreen: false, height: 600 });
        }
      });
      return botoes;
    },

    // Botões no cartão: compensação nas colunas de tipo e em "Minutando"; reclassificar só nas colunas de tipo.
    'card-buttons': async function (t) {
      var lista;
      try { lista = await t.list('name'); } catch (e) { return []; }
      var ok = RC.COLS_DIST.concat([RC.LISTA_MINUTANDO]).map(RC.norm);
      if (ok.indexOf(RC.norm(lista.name)) < 0) return [];
      var botoes = [{
        icon: icone('troca'),
        text: 'Pedir compensação',
        callback: function (t2) {
          return t2.popup({ title: 'Pedir compensação', url: './compensacao.html', height: 420 });
        }
      }];
      if (RC.COLS_DIST.map(RC.norm).indexOf(RC.norm(lista.name)) >= 0) {
        var nome = await pessoaAtual(t), card = null;
        try { card = await t.card('name'); } catch (e) { /* sem o título, só quem distribui vê */ }
        var dono = card && (RC.pessoaDaEquipe(RC.donoDoTitulo(card.name), RC.PU.equipe()));
        if (nome && (RC.PU.podeDistribuir(nome) || dono === nome)) botoes.push({
          icon: icone('troca'),
          text: 'Reclassificar',
          callback: function (t2) {
            return t2.popup({ title: 'Reclassificar', url: './reclassificar.html', height: 460 });
          }
        });
      }
      return botoes;
    },

    'authorization-status': function (t) {
      return t.getRestApi().isAuthorized().then(function (a) { return { authorized: a }; });
    },
    'show-authorization': function (t) {
      return t.popup({ title: 'Autorizar o Power-Up', url: './autorizar.html', height: 170 });
    }
  }, { appKey: CONFIG.appKey, appName: CONFIG.appName });
})();
