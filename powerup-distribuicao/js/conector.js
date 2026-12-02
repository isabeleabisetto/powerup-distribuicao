// Diz ao Trello quais botões o Power-Up mostra e onde.
(function () {
  var base = new URL('.', location.href).href;
  var icone = function (nome) { return { dark: base + 'icones/' + nome + '-claro.svg', light: base + 'icones/' + nome + '.svg' }; };

  async function pessoaAtual(t) {
    try { return RC.PU.pessoaDoMembro(await t.member('id', 'fullName', 'username')); } catch (e) { return null; }
  }

  TrelloPowerUp.initialize({
    // Botão no topo do quadro: só para quem distribui.
    'board-buttons': async function (t) {
      var nome = await pessoaAtual(t);
      if (!RC.PU.podeDistribuir(nome)) return [];
      return [{
        icon: icone('regra'),
        text: 'Regra do dia',
        callback: function (t2) {
          return t2.modal({ title: 'Regra do dia', url: './regra.html', fullscreen: false, height: 680 });
        }
      }];
    },

    // Botão no cartão: só nas colunas de tipo e em "Minutando".
    'card-buttons': async function (t) {
      var lista;
      try { lista = await t.list('name'); } catch (e) { return []; }
      var ok = RC.COLS_DIST.concat([RC.LISTA_MINUTANDO]).map(RC.norm);
      if (ok.indexOf(RC.norm(lista.name)) < 0) return [];
      return [{
        icon: icone('troca'),
        text: 'Pedir compensação',
        callback: function (t2) {
          return t2.popup({ title: 'Pedir compensação', url: './compensacao.html', height: 420 });
        }
      }];
    },

    'authorization-status': function (t) {
      return t.getRestApi().isAuthorized().then(function (a) { return { authorized: a }; });
    },
    'show-authorization': function (t) {
      return t.popup({ title: 'Autorizar o Power-Up', url: './autorizar.html', height: 170 });
    }
  }, { appKey: CONFIG.appKey, appName: CONFIG.appName });
})();
