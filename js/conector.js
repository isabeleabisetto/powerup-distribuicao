// Diz ao Trello quais botões o Power-Up mostra e onde.
(function () {
  var base = new URL('.', location.href).href;
  var icone = function (nome) { return { dark: base + 'icones/' + nome + '-claro.svg', light: base + 'icones/' + nome + '.svg' }; };

  async function pessoaAtual(t) {
    try { return RC.PU.pessoaDoMembro(await t.member('id', 'fullName', 'username')); } catch (e) { return null; }
  }

  TrelloPowerUp.initialize({
    // Botões no topo do quadro: "Regra do dia" para quem distribui; "Saneadores rodados" também para quem roda os saneadores.
    'board-buttons': async function (t) {
      var nome = await pessoaAtual(t), botoes = [];
      if (!nome) return botoes;
      var distribui = RC.PU.podeDistribuir(nome);
      botoes.push({
        icon: icone('troca'),
        text: 'Urgente posterior',
        callback: function (t2) {
          return t2.modal({ title: 'Urgente posterior', url: './urgente.html?v=3.2.0', fullscreen: false, height: 520 });
        }
      });
      if (distribui) botoes.push({
        icon: icone('regra'),
        text: 'Regra do dia',
        callback: function (t2) {
          return t2.modal({ title: 'Regra do dia', url: './regra.html?v=3.2.0', fullscreen: true });
        }
      });
      if (RC.PU.podeMarcarMinuta(nome)) botoes.push({
        icon: icone('regra'),
        text: 'Saneadores rodados',
        callback: function (t2) {
          return t2.modal({ title: 'Saneadores rodados', url: './saneadores.html', fullscreen: false, height: 600 });
        }
      });
      return botoes;
    },

    // Botões no cartão: compensação nas colunas de tipo e em "Minutando"; reclassificar só nas colunas de tipo.
    'card-buttons': async function (t) {
      var lista;
      try { lista = await t.list('name'); } catch (e) { return []; }
      var ok = RC.COLS_DIST.concat([RC.LISTA_MINUTANDO, RC.LISTA_SANEADORES]).map(RC.norm);
      if (ok.indexOf(RC.norm(lista.name)) < 0) return [];
      var compensar = {
        icon: icone('troca'),
        text: 'Pedir compensação',
        callback: function (t2) {
          return t2.popup({ title: 'Pedir compensação', url: './compensacao.html', height: 420 });
        }
      };
      // Saneador: com dono (em conferência) pode compensar; sem dono e ainda não marcado, "Saneador rodado".
      if (RC.norm(lista.name) === RC.norm(RC.LISTA_SANEADORES)) {
        var cs = null;
        try { cs = await t.card('name', 'labels'); } catch (e) { return []; }
        if (RC.donoDoTitulo(cs.name)) return [compensar];
        if (RC.temEtiqueta(cs, RC.nomesDaEtiqueta(RC.ETIQUETA_CONFERENCIA)) || !RC.PU.podeMarcarMinuta(await pessoaAtual(t))) return [];
        return [{
          icon: icone('regra'),
          text: 'Saneador rodado',
          callback: function (t2) { return t2.popup({ title: 'Saneador rodado', url: './minuta.html', height: 220 }); }
        }];
      }
      var botoes = [compensar];
      if (RC.COLS_DIST.map(RC.norm).indexOf(RC.norm(lista.name)) >= 0) {
        var nome = await pessoaAtual(t), card = null;
        try { card = await t.card('name'); } catch (e) { /* sem o título, só quem distribui vê */ }
        var dono = card && (RC.pessoaDaEquipe(RC.donoDoTitulo(card.name), RC.PU.equipe()));
        if (dono && dono === nome && RC.PU.ehEstagiario(nome)) botoes.push({
          icon: icone('troca'),
          text: 'Devolver para redistribuição',
          callback: function (t2) { return t2.popup({ title: 'Devolver para redistribuição', url: './devolver.html?v=3.2.0', height: 260 }); }
        });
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
