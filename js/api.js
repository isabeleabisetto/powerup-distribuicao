// Ligação do Power-Up com o Trello: autorização de quem clica, chamadas à API e leitura do quadro.
// Carregar depois de config.js e dos arquivos de js/motor/.
var RC = (typeof RC !== 'undefined' && RC) || {};
RC.PU = RC.PU || {};

// ---------------------------------------------------------------- autorização e API
RC.PU.key = null;
RC.PU.token = null;

// Devolve true se a pessoa já autorizou o Power-Up (e guarda o token para as chamadas).
RC.PU.prepararApi = async function (t) {
  var api = t.getRestApi();
  if (!(await api.isAuthorized())) return false;
  RC.PU.key = CONFIG.appKey;
  RC.PU.token = await api.getToken();
  return !!RC.PU.token;
};
RC.PU.autorizar = function (t) {
  return t.getRestApi().authorize({ scope: 'read,write', expiration: 'never' });
};

// Mesma assinatura do RC.trello da extensão: (método, caminho, parâmetros, json).
RC.trello = async function (method, path, params, json) {
  if (!RC.PU.token) throw new Error('Power-Up ainda não autorizado.');
  var url = new URL('https://api.trello.com/1' + path);
  url.searchParams.set('key', RC.PU.key);
  url.searchParams.set('token', RC.PU.token);
  var opts = { method: method };
  params = params || {};
  if (method === 'GET' || method === 'DELETE') {
    Object.keys(params).forEach(function (k) { if (params[k] != null) url.searchParams.append(k, String(params[k])); });
  } else if (json) {
    opts.headers = { 'Content-Type': 'application/json' };
    opts.body = JSON.stringify(params);
  } else {
    var b = new URLSearchParams();
    Object.keys(params).forEach(function (k) { if (params[k] != null) b.append(k, String(params[k])); });
    opts.body = b;
  }
  for (var tent = 0; ; tent++) {
    var r = await fetch(url, opts);
    if (r.status === 429 && tent < 6) { await RC.sleep(1500 * (tent + 1)); continue; }   // limite de requisições do Trello
    var txt = await r.text();
    if (!r.ok) throw new Error('Trello ' + r.status + ': ' + txt.slice(0, 200));
    return txt ? JSON.parse(txt) : null;
  }
};

// ---------------------------------------------------------------- equipe e pessoa que está usando
RC.PU.equipe = function () { return CONFIG.equipe; };
RC.PU.nomes = function () { return CONFIG.equipe.map(function (e) { return e.nome; }); };

// Mesmo critério da extensão (pessoaDoAutor): usuário do Trello nas configurações ou primeiro nome do perfil.
RC.PU.pessoaDoMembro = function (m) {
  var eq = RC.PU.equipe();
  var p = eq.find(function (e) { return e.trello && RC.norm(e.trello.replace(/^@/, '')) === RC.norm(m.username || ''); });
  return p ? p.nome : RC.pessoaDaEquipe((m.fullName || '').split(' ')[0], eq);
};
RC.PU.podeDistribuir = function (nome) {
  if (!nome) return false;
  var d = CONFIG.distribuidores || [];
  return !d.length || d.some(function (x) { return RC.norm(x) === RC.norm(nome); });
};

// "Saneadores rodados": quem distribui e quem roda os saneadores no assistente.
RC.PU.responsavelSaneadores = function () { return CONFIG.responsavelSaneadores || RC.RESPONSAVEL_SANEADORES; };
RC.PU.podeMarcarMinuta = function (nome) {
  if (!nome) return false;
  return RC.PU.podeDistribuir(nome) || RC.norm(nome) === RC.norm(RC.PU.responsavelSaneadores());
};

// Configuração no formato que o motor (distribuir.js) espera.
RC.PU.cfg = function (boardId) {
  return {
    equipe: RC.PU.equipe(), trelloBoard: boardId, distSimulacao: !!CONFIG.simulacao,
    estagiarios: CONFIG.estagiarios || [], distribuidores: CONFIG.distribuidores || [], responsavelSaneadores: RC.PU.responsavelSaneadores(),
    contaAutomacao: CONFIG.contaAutomacao || RC.CONTA_AUTOMACAO, trelloPronto: true, incluirLembretes: false, enviarAuto: false
  };
};

// ---------------------------------------------------------------- leitura do quadro (igual ao motor, sem alterar nada)
RC.PU.numDe = function (nome) { return (String(nome).match(RC.NUM_RE) || [String(nome)])[0]; };

RC.PU.contexto = async function (boardId) {
  var sim = !!CONFIG.simulacao;
  var nossos = function (a) { var t = (a.data && a.data.text) || ''; return sim ? t.indexOf(RC.SIM) === 0 : t.indexOf(RC.SIM) !== 0; };
  var b = await RC.trello('GET', '/boards/' + boardId, { fields: 'id,name' });
  var listas = await RC.trello('GET', '/boards/' + b.id + '/lists', { filter: 'open', fields: 'name' });
  var porNome = {}, nomeLista = {};
  listas.forEach(function (l) { porNome[RC.norm(l.name)] = l; nomeLista[l.id] = l.name; });
  var membros = await RC.trello('GET', '/boards/' + b.id + '/members', { fields: 'username,fullName' });
  var auto = membros.find(function (m) { return CONFIG.contaAutomacao && RC.norm(m.username) === RC.norm(CONFIG.contaAutomacao); });
  RC.ID_CONTA_AUTOMACAO = auto ? auto.id : null;
  var ctx = { board: b, listas: listas, porNome: porNome, nomeLista: nomeLista, membros: membros, resumos: [], resumo: null, ehHoje: false,
    acoes: [], textosPend: [], pend: [], cards: [], regraHoje: null, regraVigente: null, regraHojeTexto: '', regraAnteriorTexto: '', jaDistribuiuHoje: false, vez: null };
  var lResumo = porNome[RC.norm(RC.LISTA_RESUMO)];
  if (!lResumo) return ctx;

  ctx.resumos = (await RC.trello('GET', '/lists/' + lResumo.id + '/cards', { fields: 'name' })).map(function (c) {
    var m = c.name.match(/RESUMO DO DIA\s*[–—-]\s*(\d{2}\/\d{2}\/\d{4})/i);
    return m ? { id: c.id, name: c.name, data: m[1], ts: RC.parseDataBR(m[1]) } : null;
  }).filter(Boolean).sort(function (x, y) { return y.ts - x.ts; });
  if (!ctx.resumos.length) return ctx;
  ctx.resumo = ctx.resumos.find(function (r) { return r.data === RC.hoje(); }) || ctx.resumos[0];
  ctx.ehHoje = ctx.resumo.data === RC.hoje();

  async function comentarios(id) {
    var a = await RC.trello('GET', '/cards/' + id + '/actions', { filter: 'commentCard', limit: 100 });
    return a.slice().reverse();
  }
  var porResumo = {};
  for (var r0 of ctx.resumos.slice(0, 6)) porResumo[r0.id] = await comentarios(r0.id);
  ctx.acoes = porResumo[ctx.resumo.id] || [];
  ctx.resumos.slice(0, 6).slice().reverse().forEach(function (r) {
    (porResumo[r.id] || []).filter(nossos).forEach(function (a) { ctx.textosPend.push(a.data.text); });
  });
  ctx.pend = RC.lerPendencias(ctx.textosPend);
  ctx.vezAnterior = RC.lerProximo(ctx.textosPend);   // o motor usa este valor ao aplicar a regra

  // regra do dia (último comentário REGRA neste RESUMO) e a mais recente de qualquer RESUMO (para preencher o formulário)
  function ultimaRegra(acs) { for (var i = acs.length - 1; i >= 0; i--) if (RC.RE_REGRA.test(acs[i].data.text || '')) return acs[i]; return null; }
  var rh = ultimaRegra(ctx.acoes);
  if (rh) {
    ctx.regraHojeTexto = rh.data.text;
    try { ctx.regraHoje = RC.lerRegra(rh.data.text, RC.PU.equipe(), { outroDia: !ctx.ehHoje }); } catch (e) { ctx.regraHoje = null; }
    var depois = ctx.acoes.slice(ctx.acoes.indexOf(rh) + 1);
    ctx.jaDistribuiuHoje = depois.some(function (a) { return nossos(a) && /distribuição (aplicada|corrigida|que seria aplicada)|nada a distribuir:/i.test(a.data.text || ''); });
  }
  for (var r1 of ctx.resumos.slice(0, 6)) {
    var rg = ultimaRegra(porResumo[r1.id] || []);
    if (rg) { ctx.regraAnteriorTexto = rg.data.text; break; }
  }
  // regra que o motor usaria agora: a deste RESUMO ou, sem nenhuma nele, a mais recente de outro
  try {
    var daRegra = rh ? ctx.acoes : (porResumo[(ctx.resumos.slice(0, 6).find(function (r) { return ultimaRegra(porResumo[r.id] || []); }) || {}).id] || []);
    var textos = daRegra.map(function (a) { return a.data.text || ''; }).filter(function (x) { return RC.RE_REGRA.test(x); });
    var ultima = rh ? ctx.regraHoje : (ctx.regraAnteriorTexto ? RC.lerRegra(ctx.regraAnteriorTexto, RC.PU.equipe(), { outroDia: true }) : null);
    ctx.regraVigente = RC.regraDosAvulsos(ultima, textos, RC.PU.equipe(), !rh || !ctx.ehHoje);
  } catch (e) { ctx.regraVigente = null; }
  ctx.vez = RC.lerProximo(ctx.acoes.filter(nossos).map(function (a) { return a.data.text; })) || ctx.vezAnterior;
  ctx.cards = await RC.trello('GET', '/boards/' + b.id + '/cards', { filter: 'open', fields: 'name,desc,labels,pos,idList,idMembers' });
  return ctx;
};

// Cartões das colunas de tipo ainda sem responsável, na ordem da fila (igual ao filaSemDono do motor).
RC.PU.fila = function (ctx) {
  var f = [];
  if (!ctx.resumo) return f;
  RC.COLS_DIST.forEach(function (col) {
    var l = ctx.porNome[RC.norm(col)]; if (!l) return;
    ctx.cards.filter(function (c) { return c.idList === l.id; }).sort(function (x, y) { return x.pos - y.pos; }).forEach(function (c) {
      if (RC.donoDoTitulo(c.name)) return;
      var mr = (c.desc || '').match(/Rodada de (\d{2}\/\d{2}\/\d{4})/i);
      if (mr && RC.parseDataBR(mr[1]) > ctx.resumo.ts) return;
      var tipo = RC.tipoDoCartao(col, c.labels);
      f.push({ id: c.id, num: RC.PU.numDe(c.name), tipo: tipo, col: col, card: c, especial: RC.especialDoCartao(c, RC.PU.equipe(), tipo) });
    });
  });
  return f;
};

// ---------------------------------------------------------------- regra: formulário <-> texto
// Estado do formulário: { Nome: { tipos: { decisao: { on: true, n: 8 } }, sentenca: bool, conf: { on, n }, restante: bool, ausente: bool (férias), ausenteHoje: bool } }
RC.PU.TIPOS_FORM = ['inicial', 'decisao', 'cumprimento', 'homologacao', 'extincao', 'ed', 'urgente'];

RC.PU.estadoVazio = function () {
  var e = {};
  RC.PU.nomes().forEach(function (n) {
    e[n] = { tipos: {}, sentenca: false, conf: { on: false, n: '' }, restante: false, ausente: false, ausenteHoje: false };
    RC.PU.TIPOS_FORM.forEach(function (t) { e[n].tipos[t] = { on: false, n: '' }; });
  });
  return e;
};

// Preenche o formulário a partir do texto de uma regra já usada.
// deHoje: o texto é a regra de hoje (só então "Ausente hoje" volta marcado).
RC.PU.estadoDaRegra = function (texto, deHoje) {
  var e = RC.PU.estadoVazio(), eq = RC.PU.equipe(), r, ausHoje = [];
  // lida como "de outro dia" para conservar os tipos de quem está ausente só hoje
  try { r = RC.lerRegra(texto, eq, { outroDia: true }); if (deHoje) ausHoje = RC.lerRegra(texto, eq).ausentesHoje; } catch (x) { return e; }
  ausHoje.forEach(function (p) { if (e[p]) e[p].ausenteHoje = true; });
  r.cotas.forEach(function (q) { if (e[q.pessoa] && e[q.pessoa].tipos[q.tipo]) e[q.pessoa].tipos[q.tipo] = { on: true, n: q.n }; });
  Object.keys(r.claims).forEach(function (t) { r.claims[t].forEach(function (p) { if (e[p] && e[p].tipos[t]) e[p].tipos[t] = { on: true, n: '' }; }); });
  r.restante.forEach(function (p) { if (e[p]) e[p].restante = true; });
  r.conferencia.forEach(function (x) { if (e[x.pessoa]) e[x.pessoa].conf = { on: true, n: x.n == null ? '' : x.n }; });
  r.ausentes.forEach(function (p) { if (e[p]) e[p].ausente = true; });
  String(texto).split('\n').forEach(function (l) {             // "Maicon: sentença" (o motor ignora, mas fica registrado)
    var m = l.replace(/@\w+/g, '').match(/^\s*([^:]+):(.*)$/);
    if (!m || !/senten/i.test(m[2])) return;
    m[1].split(/,|\s+e\s+|\//).forEach(function (n) { var p = RC.pessoaDaEquipe(n.trim(), eq); if (p && e[p]) e[p].sentenca = true; });
  });
  return e;
};

// Monta o texto da regra no formato que o motor lê.
RC.PU.textoDaRegra = function (estado) {
  var L = ['@board REGRA'], restante = [], ausentes = [], hoje = [];
  RC.PU.nomes().forEach(function (nome) {
    var s = estado[nome]; if (!s) return;
    if (s.ausente) { ausentes.push(nome); return; }
    var itens = [];
    RC.PU.TIPOS_FORM.forEach(function (t) {
      var x = s.tipos[t]; if (!x || !x.on) return;
      var info = RC.infoTipo(t), n = parseInt(x.n, 10);
      itens.push(n > 0 ? n + ' ' + (n === 1 ? info.singular : info.plural) : info.plural);
    });
    if (s.sentenca) itens.push('sentença');
    if (s.ausenteHoje) hoje.push(nome);       // os tipos ficam no texto, para voltarem no dia seguinte
    if (s.conf && s.conf.on) {
      var q = parseInt(s.conf.n, 10);
      itens.push(q > 0 ? q + (q === 1 ? ' saneador' : ' saneadores') + ' para conferência' : 'conferência de saneadores');
    }
    if (itens.length) L.push(nome + ': ' + itens.join(', '));
    if (s.restante) restante.push(nome);
  });
  if (restante.length) L.push('Restante: ' + restante.join(', '));
  if (ausentes.length) L.push('Ausentes: ' + ausentes.join(', '));
  if (hoje.length) L.push('Ausente hoje: ' + hoje.join(', '));
  return L.join('\n');
};

// Prévia: o mesmo cálculo que o motor fará ao aplicar. Devolve {erro} ou {regra, d, fila, totais}.
RC.PU.previa = function (ctx, texto) {
  if (!ctx.resumo) return { erro: 'Não há nenhum cartão "RESUMO DO DIA" no quadro.' };
  if (!ctx.ehHoje) return { erro: 'O RESUMO DO DIA de hoje ainda não existe (a rodada de hoje não saiu). O último é de ' + ctx.resumo.data + '.' };
  var regra;
  try { regra = RC.lerRegra(texto, RC.PU.equipe()); } catch (e) { return { erro: 'Regra incompleta: ' + e.message + '.' }; }
  var fila = RC.PU.fila(ctx);
  // saneadores com minuta pronta (ctx.conf vem de RC.prepararConferencia, na tela da regra)
  var san = null;
  if (ctx.conf && ctx.conf.cards.length) {
    san = { cards: ctx.conf.cards, ninguem: !RC.grupoConferencia(regra).length,
      d: RC.calcularConferencia(ctx.conf.cards, regra, ctx.conf.vez, ctx.conf.jaHoje, ctx.conf.pend) };
  }
  // sem cartão comum na fila, a regra ainda vale a pena registrar se marca quem confere saneadores
  if (!fila.length) return { regra: regra, fila: fila, san: san, vazio: true, registravel: !!regra.conferencia.length };
  var d;
  try { d = RC.calcularDistribuicao(fila, regra, RC.PU.nomes(), ctx.vezAnterior, ctx.pend); }
  catch (e) { return { erro: e.message.charAt(0).toUpperCase() + e.message.slice(1) + '.' }; }
  var totais = {};
  fila.forEach(function (c) {
    var p = d.dono[c.id];
    totais[p] = totais[p] || { total: 0 };
    totais[p][c.tipo] = (totais[p][c.tipo] || 0) + 1; totais[p].total++;
  });
  var gv = RC.grupoDaVez(regra);
  return { regra: regra, fila: fila, san: san, d: d, totais: totais, comeca: gv[RC.inicioDaVez(gv, ctx.vezAnterior)] || null };
};

// ---------------------------------------------------------------- compensação: verificação antes de pedir
RC.PU.MOTIVOS = [
  { valor: 'vinculado', rotulo: 'Vinculado' },
  { valor: 'ED', rotulo: 'Embargos de declaração (ED)' },
  { valor: 'reconsideração', rotulo: 'Pedido de reconsideração' },
  { valor: 'retratação', rotulo: 'Agravo com pedido de retratação' },
  { valor: 'ajuste de saneador', rotulo: 'Ajuste de saneador' }
];

// Repete as checagens do motor (seção 5 do distribuir.js) e diz o que vai acontecer, sem alterar nada.
RC.PU.previaCompensacao = function (ctx, cardId, autor, V) {
  var eq = RC.PU.equipe();
  var card = ctx.cards.find(function (c) { return c.id === cardId; });
  if (!card) return { erro: 'Não achei este cartão no quadro.' };
  var num = RC.PU.numDe(card.name);
  if (!RC.NUM_RE.test(num)) return { erro: 'O título do cartão não tem número de processo.' };
  var col = ctx.nomeLista[card.idList] || '';
  var ok = RC.COLS_DIST.concat([RC.LISTA_MINUTANDO, RC.LISTA_SANEADORES]).map(RC.norm);
  if (ok.indexOf(RC.norm(col)) < 0) return { erro: 'O cartão está na coluna "' + col + '". A compensação vale para as colunas de tipo, "' + RC.LISTA_SANEADORES + '" e "' + RC.LISTA_MINUTANDO + '".' };
  var dono = RC.pessoaDaEquipe(RC.donoDoTitulo(card.name), eq) || RC.donoDoTitulo(card.name);
  if (!autor) return { erro: 'Não reconheci você na equipe. Peça para incluir seu usuário do Trello nas configurações do Power-Up.' };
  if (!dono || RC.norm(dono) !== RC.norm(autor)) return { erro: 'Só quem está com o cartão pode pedir a compensação. Este cartão está com ' + (dono || 'ninguém') + '.' };
  if (!V) return { num: num, dono: dono, pronto: false };
  if (RC.norm(V) === RC.norm(autor)) return { erro: 'O assessor indicado é você mesma(o).' };
  var deFerias = V + ' está como ausente na regra de hoje. Combine à mão com quem distribui.';
  if (RC.estaDeFerias(ctx.regraHoje, V)) return { erro: deFerias };
  var tipo = RC.tipoDoPedido(col, card.labels);
  if (!tipo) return { erro: 'Não consegui saber o tipo do processo pela coluna nem pela etiqueta.' };
  var ausenteHoje = RC.ausenteHoje(ctx.regraHoje, V);
  if (ausenteHoje && (tipo === 'urgente' || RC.norm(col) === 'urgentes' || RC.temEtiqueta(card, ['Urgente']))) return { erro: deFerias };
  var ja = {};
  var sim = !!CONFIG.simulacao;
  var nossos = ctx.acoes.map(function (a) { return a.data.text || ''; }).filter(function (t) { return sim ? t.indexOf(RC.SIM) === 0 : t.indexOf(RC.SIM) !== 0; });
  ctx.textosPend.concat(nossos).forEach(function (t) {
    if (!/compensação feita/i.test(t)) return;
    (String(t).match(new RegExp(RC.NUM_RE.source, 'g')) || []).forEach(function (n) { ja[n] = 1; });
  });
  var cands = RC.candidatosTroca(ctx.porNome, ctx.cards, eq, function (c) { return RC.donoDoTitulo(c.name); }, ja);
  var foraDivisao = !!ctx.regraVigente && (ausenteHoje || !RC.entrouNaDivisao(ctx.regraVigente, V, tipo));     // v3.2.2
  var esc = foraDivisao ? null : RC.escolherTroca(cands, tipo, V, card.id);
  var alterna = !!ctx.regraVigente && (tipo === 'saneador' ? RC.naConferencia(ctx.regraVigente, V) : RC.naAlternancia(ctx.regraVigente, V, tipo));
  var semPendencia = !esc && !!ctx.regraVigente && (foraDivisao || !alterna);
  return { num: num, dono: dono, tipo: tipo, troca: esc, semPendencia: semPendencia, foraDivisao: foraDivisao, ausenteHoje: ausenteHoje, pronto: true, card: card };
};

// ---------------------------------------------------------------- reclassificação: sugestão de quem fez a sentença embargada
// 1º cartão anterior do processo com etiqueta de sentença; depois a descrição; por fim qualquer cartão anterior.
RC.PU.sugerirSentenciante = async function (boardId, card) {
  var eq = RC.PU.equipe(), num = RC.PU.numDe(card.name);
  var todos = await RC.trello('GET', '/boards/' + boardId + '/cards/all', { fields: 'name,idList,closed,labels,dateLastActivity' });
  var antes = todos.filter(function (c) { return c.id !== card.id && RC.PU.numDe(c.name) === num && RC.donoDoTitulo(c.name); })
    .sort(function (x, y) { return String(y.dateLastActivity).localeCompare(String(x.dateLastActivity)); });
  function dono(c) { return c ? RC.pessoaDaEquipe(RC.donoDoTitulo(c.name), eq) : null; }
  var sent = antes.find(function (c) { return (c.labels || []).some(function (l) { return RC.norm(l.name) === 'sentenca'; }) && dono(c); });
  if (sent) return { nome: dono(sent), fonte: 'cartão anterior de sentença deste processo' };
  var m = (card.desc || '').match(/\*\*(Vinculado a|Quem decidiu antes \(sugestão\)):\*\*\s*([^\s–(]+)/);
  var d = m && RC.pessoaDaEquipe(m[2], eq);
  if (d) return { nome: d, fonte: 'descrição do cartão' };
  var qualquer = antes.find(dono);
  return qualquer ? { nome: dono(qualquer), fonte: 'cartão anterior deste processo (conferir se foi a sentença)' } : null;
};

// Texto do comando, no formato que o motor (e a extensão) reconhecem.
RC.PU.comandoCompensacao = function (num, motivo, V) { return 'COMPENSAÇÃO ' + num + ' – ' + motivo + ' – ' + V; };

// Último comentário do RESUMO que responde a uma compensação deste número.
RC.PU.respostaCompensacao = async function (resumoId, num) {
  var a = await RC.trello('GET', '/cards/' + resumoId + '/actions', { filter: 'commentCard', limit: 30 });
  var r = a.find(function (x) { return (x.data.text || '').indexOf('feita – ' + num) >= 0; });
  return r ? r.data.text : null;
};

// ---------------------------------------------------------------- urgente posterior e devolução
RC.PU.ehEstagiario = function (nome) {
  return !!nome && (CONFIG.estagiarios || []).some(function (x) { return RC.norm(x) === RC.norm(nome); });
};
RC.PU.numerosDe = function (texto) {
  var todos = String(texto || '').match(new RegExp(RC.NUM_RE.source, 'g')) || [];
  return todos.filter(function (n, i) { return todos.indexOf(n) === i && !/^0000000-00\./.test(n); });
};
RC.PU.comandoUrgente = function (nums) { return 'URGENTE POSTERIOR\n' + nums.join('\n'); };
RC.PU.comandoDevolucao = function (num) { return 'devolver ' + num + ' para redistribuição'; };
// Para quem cada número iria agora, sem alterar nada.
RC.PU.previaUrgente = function (ctx, texto) {
  if (!ctx.resumo) return { erro: 'Não há nenhum cartão "RESUMO DO DIA" no quadro.' };
  var nums = RC.PU.numerosDe(texto);
  if (!nums.length) return { nums: [], linhas: [] };
  var estado = { regra: ctx.regraVigente, vez: ctx.vez, pend: ctx.pend.slice() };
  return { nums: nums, semRegra: !ctx.regraVigente, linhas: nums.map(function (num) {
    var c = ctx.cards.find(function (x) { return RC.PU.numDe(x.name) === num; });
    var dono = c && RC.donoDoTitulo(c.name);
    if (dono) return { num: num, texto: 'já está com ' + dono + ' (' + ctx.nomeLista[c.idList] + '). Nada muda.' };
    if (!ctx.regraVigente) return { num: num, texto: 'aguarda a regra do dia.' };
    var tipo = (c && RC.tipoDoCartao(ctx.nomeLista[c.idList], c.labels)) || 'urgente';
    var at = RC.atribuirUm({ id: c ? c.id : num, num: num, tipo: tipo, card: c, especial: c ? RC.especialDoCartao(c, RC.PU.equipe(), tipo) : null }, estado);
    return { num: num, dono: at.dono, texto: at.dono ? '→ ' + at.dono + (c ? '' : ' (cartão novo em Urgentes)') : (at.nota || 'ninguém na vez') };
  }) };
};

// ---------------------------------------------------------------- utilidades de tela
RC.PU.esc = function (s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
};
