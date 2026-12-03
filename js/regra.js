// Tela "Regra do dia" (abre pelo botão no topo do quadro).
(function () {
  var t = RC.PU.t, el = document.getElementById('conteudo'), esc = RC.PU.esc;
  var ctx = null, eu = null, boardId = null, estado = null, ultimaPrevia = null;
  var ROTULOS = { inicial: 'Iniciais', decisao: 'Decisões', cumprimento: 'Cumprim.', homologacao: 'Homolog.', extincao: 'Extinções', ed: 'ED sent.', urgente: 'Urgentes' };

  function aviso(tipo, html) { return '<div class="aviso ' + tipo + '">' + html + '</div>'; }
  function contagemFila(fila) {
    var c = {};
    fila.forEach(function (x) { c[x.tipo] = (c[x.tipo] || 0) + 1; });
    return RC.PU.TIPOS_FORM.filter(function (tp) { return c[tp]; }).map(function (tp) {
      return c[tp] + ' ' + (c[tp] === 1 ? RC.infoTipo(tp).singular : RC.infoTipo(tp).plural);
    }).join(', ');
  }

  async function carregar() {
    var board = await t.board('id');
    var membro = await t.member('id', 'fullName', 'username');
    boardId = board.id; eu = RC.PU.pessoaDoMembro(membro);
    if (!RC.PU.podeDistribuir(eu)) {
      el.innerHTML = aviso('erro', 'Só quem distribui pode aplicar a regra do dia (' + esc((CONFIG.distribuidores || []).join(', ')) + ').');
      return;
    }
    if (!CONFIG.simulacao) await RC.migrarEtiquetas(boardId);
    ctx = await RC.PU.contexto(boardId);
    try { ctx.conf = await RC.prepararConferencia(RC.PU.cfg(boardId)); } catch (e) { ctx.conf = null; }
    estado = RC.PU.estadoDaRegra(ctx.regraHojeTexto || ctx.regraAnteriorTexto || RC.MODELO_REGRA, !!ctx.regraHojeTexto && ctx.ehHoje);
    montar();
  }

  function montar() {
    var fila = RC.PU.fila(ctx), topo = '';
    if (ctx.resumo) {
      topo += '<p><b>' + esc(ctx.resumo.name) + '</b> · ' + (fila.length ? fila.length + ' processo(s) sem responsável: ' + esc(contagemFila(fila)) : 'nenhum processo sem responsável') + '</p>';
      if (ctx.vezAnterior) topo += '<p class="suave">Na vez (continua de onde parou): <b>' + esc(ctx.vezAnterior) + '</b>' +
        (ctx.pend.length ? ' · Pendências em aberto: ' + esc(ctx.pend.map(RC.textoPend).join('; ')) : '') + '</p>';
    }
    if (ctx.jaDistribuiuHoje) topo += aviso('atencao', 'A distribuição de hoje já foi aplicada. Uma regra nova vale só para os cartões que ainda estão sem responsável.');
    if (ctx.regraHojeTexto || ctx.regraAnteriorTexto) topo += '<p class="suave">Preenchido com a ' + (ctx.regraHojeTexto ? 'regra de hoje' : 'última regra usada') + '. Ajuste o que mudou.</p>';

    var cab = '<tr><th>Pessoa</th>' + RC.PU.TIPOS_FORM.map(function (tp) { return '<th' + (tp === 'ed' ? ' title="Embargos de declaração de sentença"' : '') + '>' + ROTULOS[tp] + '</th>'; }).join('') +
      '<th class="sep" title="Alterna no que sobrar">Restante</th><th title="Recebe os saneadores prontos para conferir">Saneador (conf.)</th>' +
      '<th class="sep">Sentença</th><th class="sep">Férias</th><th title="Atestado, por exemplo: não recebe nada hoje">Ausente (1 dia)</th></tr>';
    var linhas = RC.PU.nomes().map(function (n) {
      var s = estado[n];
      var tds = RC.PU.TIPOS_FORM.map(function (tp) {
        var x = s.tipos[tp];
        return '<td><input type="checkbox" data-p="' + esc(n) + '" data-t="' + tp + '"' + (x.on ? ' checked' : '') + ' aria-label="' + esc(n + ' – ' + ROTULOS[tp]) + '">' +
          (x.on ? '<input type="number" min="1" placeholder="todos" title="Quantidade (vazio = todos, ou alternando com quem mais marcou)" data-p="' + esc(n) + '" data-q="' + tp + '" value="' + esc(x.n) + '">' : '') + '</td>';
      }).join('');
      var caixa = function (x, rotulo) { return '<input type="checkbox" data-p="' + esc(n) + '" data-x="' + x + '"' + (s[x] ? ' checked' : '') + ' aria-label="' + esc(n + ' – ' + rotulo) + '">'; };
      return '<tr' + (s.ausente || s.ausenteHoje ? ' class="ausente"' : '') + '><td>' + esc(n) + '</td>' + tds +
        '<td class="sep">' + caixa('restante', 'Restante') + '</td>' +
        '<td><input type="checkbox" data-p="' + esc(n) + '" data-c="on"' + (s.conf.on ? ' checked' : '') + ' aria-label="' + esc(n + ' – Saneador (conf.)') + '">' +
        (s.conf.on ? '<input type="number" min="1" placeholder="todos" title="Limite por dia (vazio = sem limite, alternando)" data-p="' + esc(n) + '" data-c="n" value="' + esc(s.conf.n) + '">' : '') + '</td>' +
        '<td class="sep">' + caixa('sentenca', 'Sentença') + '</td>' +
        '<td class="sep col-ausente">' + caixa('ausente', 'Férias') + '</td>' +
        '<td class="col-ausente">' + caixa('ausenteHoje', 'Ausente (1 dia)') + '</td></tr>';
    }).join('');

    el.innerHTML = topo +
      '<div class="rolagem"><table class="tabela-regra">' + cab + linhas + '</table></div>' +
      '<p class="suave">Marque os tipos de cada pessoa. Número = os primeiros da fila; sem número = todos (ou alternando, se mais de uma pessoa marcar o mesmo tipo). "Restante" alterna no que sobrar, em ordem alfabética. Em "Saneador (conf.)", o número é o limite por dia; ao aplicar, saem os saneadores já marcados em "Saneadores rodados".</p>' +
      // botões antes da prévia: a lista de saneadores pode ser longa e não pode escondê-los
      '<div class="botoes"><button class="principal" id="aplicar" disabled>Aplicar distribuição</button><button id="fechar">Fechar</button></div>' +
      '<div id="previa"></div>';

    el.querySelectorAll('input').forEach(function (i) { i.addEventListener(i.type === 'number' ? 'input' : 'change', mudou); });
    document.getElementById('aplicar').onclick = aplicar;
    document.getElementById('fechar').onclick = function () { t.closeModal(); };
    previa();
  }

  function mudou(ev) {
    var i = ev.target, n = i.getAttribute('data-p'), s = estado[n];
    if (i.hasAttribute('data-t')) { s.tipos[i.getAttribute('data-t')].on = i.checked; montar(); return; }
    if (i.hasAttribute('data-q')) { s.tipos[i.getAttribute('data-q')].n = i.value; previa(); return; }
    if (i.getAttribute('data-c') === 'on') { s.conf.on = i.checked; montar(); return; }
    if (i.getAttribute('data-c') === 'n') { s.conf.n = i.value; previa(); return; }
    var x = i.getAttribute('data-x');
    s[x] = i.checked;
    if (x === 'ausente' && i.checked) s.ausenteHoje = false;
    if (x === 'ausenteHoje' && i.checked) s.ausente = false;
    if (x === 'ausente' || x === 'ausenteHoje') montar(); else previa();
  }

  function saneadoresPrevia(san) {
    if (!san) return '';
    if (san.ninguem) return aviso('atencao', san.cards.length + ' saneador(es) pronto(s) para conferir, mas ninguém está marcado em "Saneador (conf.)": continuam sem responsável.');
    var tot = {};
    san.cards.forEach(function (c) { var p = san.d.dono[c.id]; if (p) tot[p] = (tot[p] || 0) + 1; });
    var partes = RC.PU.nomes().filter(function (n) { return tot[n]; }).map(function (n) { return n + ' ' + tot[n]; });
    if (san.d.semDono.length) partes.push('sem responsável (limite do dia) ' + san.d.semDono.length);
    return '<p>Saneadores para conferir (' + san.cards.length + '): <b>' + esc(partes.join(' · ')) + '</b></p>';
  }

  function previa() {
    var box = document.getElementById('previa'), btn = document.getElementById('aplicar');
    var texto = RC.PU.textoDaRegra(estado), p = RC.PU.previa(ctx, texto);
    ultimaPrevia = { texto: texto, p: p };
    btn.disabled = true;
    var h = '<h2>Prévia</h2>';
    if (p.erro) h += aviso('erro', esc(p.erro));
    else if (p.vazio && p.registravel) {
      h += aviso('info', 'Não há processos sem responsável nas colunas de tipo. ' + (p.san ? 'Serão distribuídos só os saneadores prontos.' : 'A regra será apenas registrada, para valer nos saneadores.')) + saneadoresPrevia(p.san) + '<pre>' + esc(texto) + '</pre>';
      btn.disabled = false;
    } else if (p.vazio) h += aviso('info', 'Não há processos sem responsável nas colunas de tipo. Nada a distribuir agora.') + saneadoresPrevia(p.san);
    else {
      var tipos = RC.PU.TIPOS_FORM.filter(function (tp) { return Object.keys(p.totais).some(function (n) { return p.totais[n][tp]; }); });
      h += '<div class="lado"><div><table class="totais"><tr><th>Pessoa</th>' + tipos.map(function (tp) { return '<th>' + ROTULOS[tp] + '</th>'; }).join('') + '<th>Total</th></tr>' +
        RC.PU.nomes().filter(function (n) { return p.totais[n]; }).map(function (n) {
          return '<tr><td>' + esc(n) + '</td>' + tipos.map(function (tp) { return '<td class="n">' + (p.totais[n][tp] || '') + '</td>'; }).join('') + '<td class="n"><b>' + p.totais[n].total + '</b></td></tr>';
        }).join('') + '</table>';
      if (p.comeca) h += '<p class="suave">A alternância começa por <b>' + esc(p.comeca) + '</b>. Depois desta distribuição, fica na vez: <b>' + esc(p.d.proximo || '—') + '</b>.</p>';
      var pend = [];
      p.d.pendQuitadas.forEach(function (x) { pend.push('quitada: ' + RC.textoPend(x)); });
      p.d.pendAnuladas.forEach(function (x) { pend.push('anulada: ' + RC.textoPend(x)); });
      if (pend.length) h += '<p class="suave">Pendências: ' + esc(pend.join('; ')) + '</p>';
      h += saneadoresPrevia(p.san) + '</div><div><p class="suave">Será registrado no RESUMO:</p><pre>' + esc(texto) + '</pre></div></div>';
      btn.disabled = false;
    }
    box.innerHTML = h;
  }

  async function aplicar() {
    if (!ultimaPrevia || ultimaPrevia.p.erro || (ultimaPrevia.p.vazio && !ultimaPrevia.p.registravel)) return;
    var texto = ultimaPrevia.texto, logs = [];
    el.innerHTML = '<h2>Aplicando a distribuição…</h2><p class="suave">Isso leva alguns segundos (títulos, cores e membros de cada cartão).</p><pre class="log" id="log"></pre>';
    var elLog = document.getElementById('log');
    var log = function (m) { logs.push(m); elLog.textContent = logs.join('\n'); elLog.scrollTop = elLog.scrollHeight; };
    try {
      RC.ORIGEM = 'pelo Power-Up, aplicada por ' + eu;
      await RC.trello('POST', '/cards/' + ctx.resumo.id + '/actions/comments', { text: texto });
      log('Regra registrada no RESUMO.');
      var r = await RC.distribuirPelaRegra(RC.PU.cfg(boardId), log, { somente: ['regra'], diagnostico: true });
      var a = await RC.trello('GET', '/cards/' + ctx.resumo.id + '/actions', { filter: 'commentCard', limit: 10 });
      var resp = a.find(function (x) { return /distribuição (aplicada|que seria aplicada)|regra não entendida|nada a distribuir/i.test(x.data.text || ''); });
      var ok = resp && /distribuição (aplicada|que seria aplicada)|nada a distribuir/i.test(resp.data.text);
      var alertas = logs.filter(function (m) { return String(m).indexOf('⚠') === 0; });
      el.innerHTML = (ok ? aviso('ok', 'Distribuição aplicada.') : aviso('erro', 'A distribuição não foi aplicada' + (r ? ' (' + esc(r) + ')' : '') + '.')) +
        (alertas.length ? aviso('erro', alertas.map(esc).join('<br>')) : '') +
        (resp ? '<pre>' + esc(resp.data.text) + '</pre>' : '') +
        a.filter(function (x) { return RC.RE_LOTE_CONFERENCIA.test(x.data.text || '') && x.data.text !== texto; }).slice(0, /saneadores p\/ conferência/.test(r || '') ? 1 : 0)
          .map(function (x) { return '<pre>' + esc(x.data.text) + '</pre>'; }).join('') +
        '<div class="botoes"><button class="principal" id="fechar">Fechar</button></div>';
    } catch (e) {
      el.innerHTML = aviso('erro', 'Algo deu errado: ' + esc(e.message) + '. Confira o RESUMO DO DIA antes de tentar de novo.') +
        (logs.length ? '<pre class="log">' + esc(logs.join('\n')) + '</pre>' : '') + '<div class="botoes"><button id="fechar">Fechar</button></div>';
    }
    document.getElementById('fechar').onclick = function () { t.closeModal(); };
  }

  RC.PU.ajustarAltura = function () {};     // tela cheia: redimensionar cortava o fim da página e tirava a rolagem
  RC.PU.iniciarTela(el, carregar);
})();
