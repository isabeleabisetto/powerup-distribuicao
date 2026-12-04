// Cópia do distribuir.js da extensão v2.8.1, com 3 ajustes para o Power-Up (marcados com "Power-Up"):
// opts.somente, opts.semCores e RC.ORIGEM. Sem esses parâmetros, funciona igual à extensão.
// v2.5 – Distribuição automática pelo Trello, seguindo as mesmas regras da skill "distribuir-rodada-conclusao".
// Não usa o Claude. A cada ciclo (alarme de 2 min no background), confere o RESUMO DO DIA e:
//   1) aplica a REGRA do dia (cotas, tipos compartilhados em alternância, "Restante"; v2.8.0: sem compensação na entrada);
//   2) distribui cartões novos sem dono depois da distribuição (distribuição complementar, pelo "Próximo na vez");
//   3) atende "URGENTE POSTERIOR <número>" (cria o cartão em Urgentes, se faltar, e entrega a quem está na vez);
//   4) atende "devolver <número> para redistribuição" escrito pelo próprio estagiário;
//   5) (v2.8.0) atende "COMPENSAÇÃO <número> – <motivo> – <assessor>" escrito por quem está com o cartão.
// Modo simulação (padrão ao instalar): não mexe em cartão nenhum; só comenta "[SIMULAÇÃO] ..." o que faria.
var RC = (typeof RC !== 'undefined' && RC) || {};

// ---------------------------------------------------------------- tipos e fila
// Ordem da fila (igual à planilha antiga). Homologação e extinção dividem a mesma coluna; a etiqueta separa.
RC.TIPOS_DIST = [
  { tipo: 'inicial',     col: 'Decisão Inicial',         plural: 'iniciais', singular: 'inicial',     re: /^inic/ },
  { tipo: 'decisao',     col: 'Decisão',                 plural: 'decisões', singular: 'decisão',     re: /^decis/ },
  { tipo: 'cumprimento', col: 'Cumprimento de Sentença', plural: 'cumprimentos', singular: 'cumprimento', re: /^(cumpr|exec)/ },
  { tipo: 'homologacao', col: 'Homologação/Extinção',    plural: 'homologações', singular: 'homologação', re: /^homol/ },
  { tipo: 'extincao',    col: 'Homologação/Extinção',    plural: 'extinções', singular: 'extinção',    re: /^extin/ },
  { tipo: 'ed',          col: 'Embargos de Declaração',  plural: 'embargos', singular: 'embargos',     re: /^(embarg|eds?$)/ },
  { tipo: 'urgente',     col: 'Urgentes',                plural: 'urgentes', singular: 'urgente',     re: /^urg/ }
];
RC.COLS_DIST = ['Decisão Inicial', 'Decisão', 'Cumprimento de Sentença', 'Homologação/Extinção', 'Embargos de Declaração', 'Urgentes'];
RC.MODELO_REGRA = '@board REGRA\nGustavo: iniciais\nAline: 8 decisões, homologações, extinções\nRestante: Jessica, Lilian\nMaicon: sentença\nAusentes:\nAusente hoje:';
RC.SIM = '[SIMULAÇÃO] ';
RC.RE_REGRA = /^\s*(@board\s*)?regra\b(?!\s+n[ãa]o\s+entendida)/i;   // "Regra não entendida" é resposta, não regra
RC.RE_RESPOSTA_URG = /^\s*(\[SIMULAÇÃO\]\s*)?urgente posterior\s+\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}\s*(→|:)/i;
RC.ESTAGIARIOS_PADRAO = ['Gustavo'];

RC.infoTipo = function (t) { return RC.TIPOS_DIST.find(function (x) { return x.tipo === t; }); };
RC.tipoDaPalavra = function (p) {
  p = RC.norm(p).replace(/[^a-z ]/g, ' ').trim();
  if (/inic/.test(p)) return 'inicial';
  var w = p.split(/\s+/)[0] || '';
  var t = RC.TIPOS_DIST.find(function (x) { return x.re.test(w); });
  return t ? t.tipo : null;
};
// Tipo do cartão pela coluna (e, na coluna Homologação/Extinção, pela etiqueta).
RC.tipoDoCartao = function (col, labels) {
  if (RC.norm(col) === RC.norm('Homologação/Extinção')) {
    return (labels || []).some(function (l) { return /extin/.test(RC.norm(l.name || '')); }) ? 'extincao' : 'homologacao';
  }
  var t = RC.TIPOS_DIST.find(function (x) { return RC.norm(x.col) === RC.norm(col); });
  return t ? t.tipo : null;
};
RC.donoDoTitulo = function (nome) { var m = String(nome || '').match(/ · ([^·]+)$/); return m ? m[1].trim() : ''; };

// Nome da equipe a partir de nome/apelido (inclui vínculos herdados: Bia/Beatriz → Isabele).
RC.pessoaDaEquipe = function (s, equipe) {
  var n = RC.norm(s || '').replace(/[^a-z ]/g, ' ').trim();
  if (!n) return null;
  var p = equipe.find(function (e) {
    return RC.norm(e.nome) === n || (e.apelidos || []).some(function (a) { return RC.norm(a) === n; });
  });
  if (p) return p.nome;
  var h = (RC.VINCULO_HERDADO || {})[n] || (RC.VINCULO_HERDADO || {})[n.split(' ')[0]];
  if (h) return h.assessor;
  var p2 = equipe.find(function (e) { return RC.norm(e.nome) === n.split(' ')[0]; });
  return p2 ? p2.nome : null;
};

// ---------------------------------------------------------------- leitura da regra
// Formato (uma linha por pessoa):  REGRA / Nome: itens / Nome e Nome: itens / Restante: nomes / Ausentes: nomes
// Itens: "iniciais", "8 decisões", "1 inicial cada", "restante de decisões", "homologações", "extinções", "sentença" (ignorado).
// Tipo sem número citado para UMA pessoa → todos daquele tipo vão para ela.
// Tipo sem número citado para VÁRIAS pessoas → alternância entre elas, na ordem em que foram citadas, contínua entre os tipos.
// opts.outroDia: a regra é de um dia anterior; "Ausente hoje" não vale mais.
RC.lerRegra = function (texto, equipe, opts) {
  var antigoSaneador = false;
  function pessoa(nome) {
    var p = RC.pessoaDaEquipe(nome, equipe);
    if (!p) throw new Error('nome não reconhecido: "' + String(nome).trim() + '"');
    return p;
  }
  function nomes(s) { return String(s).split(/,|\s+e\s+|\//).map(function (x) { return x.trim(); }).filter(Boolean).map(pessoa); }
  var r = { cotas: [], claims: {}, ordemClaims: [], restante: [], ausentes: [], ausentesHoje: [], citados: [], conferencia: [] };
  function citar(p) { if (r.citados.indexOf(p) < 0) r.citados.push(p); }
  var linhas = String(texto).split(/\n| \| /).map(function (l) {
    return l.replace(/@board/ig, '').replace(/@\w+/g, '').replace(/\*/g, '').trim();
  }).filter(Boolean);
  if (!linhas.length || !/^regra\b/i.test(linhas[0])) throw new Error('o comentário não começa com REGRA');
  var primeira = linhas.shift().replace(/^regra\s*:?\s*/i, '');
  if (primeira) linhas.unshift(primeira);
  linhas.forEach(function (l) {
    var m = l.match(/^([^:]+):\s*(.*)$/);
    if (!m) throw new Error('linha sem ":" → "' + l + '"');
    var quem = RC.norm(m[1]).trim(), resto = m[2].trim();
    if (/^(restante|resto|demais)$/.test(quem)) { r.restante = nomes(resto); r.restante.forEach(citar); return; }
    if (/^(ausentes?|ferias|afastad[oa]s?)$/.test(quem)) { r.ausentes = resto ? nomes(resto) : []; return; }
    if (/^ausentes? (hoje|\(?1 dia\)?)$/.test(quem)) { r.ausentesHoje = resto && !(opts && opts.outroDia) ? nomes(resto) : []; return; }
    var ps = nomes(m[1]);
    ps.forEach(citar);
    if (!resto) return;
    resto.split(/,|;|\s+e\s+|\//).map(function (x) { return x.trim(); }).filter(Boolean).forEach(function (item) {
      var it = RC.norm(item).replace(/\b(cada|cada uma?|para cada)\b/g, ' ')
        .replace(/^(o\s+)?restante\s+(de|do|da|dos|das)\s+/, '').replace(/^(todas?|todos?)\s+(as|os)?\s*/, '').trim();
      if (!it) return;
      if (/^senten/.test(it)) return;                                   // "sentença (de mérito)": coluna que o Maicon escolhe
      if (/confer/.test(it)) {                                          // v2.9.0: "conferência de saneadores" / "3 saneadores para conferência"
        var q = it.match(/^(\d+)/);
        ps.forEach(function (p) {
          r.conferencia = r.conferencia.filter(function (x) { return x.pessoa !== p; });
          r.conferencia.push({ pessoa: p, n: q ? parseInt(q[1], 10) : null });
        });
        return;
      }
      if (/^saneador(\s*\(?\s*gera.*)?$/.test(it)) { antigoSaneador = true; return; }   // regra antiga ("quem gera"): ignorado
      if (/saneador/.test(it)) throw new Error('item de saneador não reconhecido para ' + ps.join(' e ') + ': "' + item + '" (use "conferência de saneadores" para quem confere)');
      if (/^(restante|resto|demais)$/.test(it)) { ps.forEach(function (p) { if (r.restante.indexOf(p) < 0) r.restante.push(p); }); return; }
      var mm = it.match(/^(\d+)?\s*([a-z ].*)$/);
      var tipo = mm && RC.tipoDaPalavra(mm[2]);
      if (!tipo) throw new Error('tipo não reconhecido para ' + ps.join(' e ') + ': "' + item + '" (use iniciais, decisões, cumprimentos, homologações, extinções, embargos ou urgentes)');
      var n = mm[1] ? parseInt(mm[1], 10) : null;
      if (n != null) ps.forEach(function (p) { r.cotas.push({ pessoa: p, tipo: tipo, n: n }); });
      else {
        if (!r.claims[tipo]) { r.claims[tipo] = []; r.ordemClaims.push(tipo); }
        ps.forEach(function (p) { if (r.claims[tipo].indexOf(p) < 0) r.claims[tipo].push(p); });
      }
    });
  });
  if (!r.cotas.length && !r.ordemClaims.length && !r.restante.length && !r.conferencia.length && !antigoSaneador) throw new Error('a regra não indica ninguém');
  // quem está de férias ou ausente hoje não recebe nada, mesmo que a regra digitada à mão ainda o cite nos tipos
  function presente(p) { return !RC.estaAusente(r, p); }
  r.cotas = r.cotas.filter(function (q) { return presente(q.pessoa); });
  r.restante = r.restante.filter(presente);
  r.conferencia = r.conferencia.filter(function (x) { return presente(x.pessoa); });
  r.ordemClaims = r.ordemClaims.filter(function (t) {
    r.claims[t] = r.claims[t].filter(presente);
    if (!r.claims[t].length) delete r.claims[t];
    return !!r.claims[t];
  });
  // v2.6: quem alterna fica sempre em ordem alfabética (a ordem escrita na regra não importa)
  r.restante.sort(RC.alfa);
  r.ordemClaims.forEach(function (t) { if (r.claims[t].length > 1) r.claims[t].sort(RC.alfa); });
  return r;
};
RC.alfa = function (a, b) { return RC.norm(a).localeCompare(RC.norm(b)); };
RC.estaNaLista = function (lista, nome) { return (lista || []).some(function (x) { return RC.norm(x) === RC.norm(nome); }); };
RC.estaDeFerias = function (regra, nome) { return !!regra && RC.estaNaLista(regra.ausentes, nome); };
RC.ausenteHoje = function (regra, nome) { return !!regra && !RC.estaDeFerias(regra, nome) && RC.estaNaLista(regra.ausentesHoje, nome); };
RC.estaAusente = function (regra, nome) { return RC.estaDeFerias(regra, nome) || RC.ausenteHoje(regra, nome); };
RC.avisoAusenteHoje = function (nome) { return nome + ' está ausente hoje; o processo fica com ' + nome + ' para quando voltar.'; };
RC.msgFerias = function (nome) { return nome + ' está em "Ausentes" na regra do dia – combine à mão com quem distribui.'; };
// Posição de início da alternância: quem estava na vez; se essa pessoa não está no grupo de hoje,
// o próximo nome em ordem alfabética depois dela (se não houver, volta ao primeiro).
RC.inicioDaVez = function (grupo, vez) {
  if (!vez || !grupo.length) return 0;
  var i = grupo.findIndex(function (p) { return RC.norm(p) === RC.norm(vez); });
  if (i >= 0) return i;
  var j = grupo.findIndex(function (p) { return RC.alfa(p, vez) > 0; });
  return j >= 0 ? j : 0;
};
// Grupo que alterna um tipo (várias pessoas no tipo, ou o Restante); null se o tipo vai para uma pessoa só.
RC.grupoDoTipo = function (regra, tipo) {
  var g = regra.claims[tipo];
  if (g && g.length === 1) return null;
  if (g && g.length > 1) return g;
  return regra.restante.length ? regra.restante : null;
};

// Grupo cuja alternância define "quem está na vez" (urgentes posteriores, complementar, devolução).
RC.grupoDaVez = function (regra) {
  if (regra.claims.urgente && regra.claims.urgente.length > 1) return regra.claims.urgente;
  if (regra.restante.length) return regra.restante;
  var maior = null;
  regra.ordemClaims.forEach(function (t) { var g = regra.claims[t]; if (g.length > 1 && (!maior || g.length > maior.length)) maior = g; });
  if (maior) return maior;
  if (regra.claims.urgente && regra.claims.urgente.length === 1) return regra.claims.urgente;
  return [];
};
RC.chaveGrupo = function (g) { return g.join('|'); };
// v2.9.0: a pessoa está na alternância do dia para este tipo (divide o tipo com outras e não está ausente)?
// Quem está fora dela não gera pendência quando recebe um vinculado sem ter o que devolver.
RC.naAlternancia = function (regra, nome, tipo) {
  var g = RC.grupoDoTipo(regra, tipo) || [];
  return RC.estaNaLista(g, nome) && !RC.estaAusente(regra, nome);
};
// v3.2.2: entrou na divisão do dia = recebe algum tipo na regra (quantidade, tipo ou "Restante"); no saneador, também
// vale estar em conferência. Só "sentença" ou só conferência (para os demais tipos) não conta. Quem não entrou recebe
// o vinculado/pedido sem troca e sem pendência.
RC.entrouNaDivisao = function (regra, nome, tipo) {
  if (!regra || RC.estaAusente(regra, nome)) return false;
  if (RC.estaNaLista(regra.restante, nome)) return true;
  if (regra.ordemClaims.some(function (t) { return RC.estaNaLista(regra.claims[t], nome); })) return true;
  if (regra.cotas.some(function (q) { return RC.norm(q.pessoa) === RC.norm(nome); })) return true;
  return tipo === 'saneador' && RC.naConferencia(regra, nome);
};
// Saneador: basta estar marcado em conferência hoje (mesmo sozinho).
RC.naConferencia = function (regra, nome) {
  return RC.grupoConferencia(regra).some(function (x) { return RC.norm(x.pessoa) === RC.norm(nome); });
};
RC.nomeTipo = function (t, plural) {
  if (t === 'saneador') return plural ? 'saneadores' : 'saneador';
  var i = RC.infoTipo(t);
  return i ? (plural ? i.plural : i.singular) : t;
};

// ---------------------------------------------------------------- distribuição inicial
// fila: [{id, num, tipo, especial}] na ordem da fila. equipeNomes: nomes da equipe (para "fora da distribuição").
RC.calcularDistribuicao = function (fila, regra, equipeNomes, vezAnterior, pendencias) {
  var dono = {}, notas = [], compens = [], cont = {}, fixos = {};
  var gvK = RC.chaveGrupo(RC.grupoDaVez(regra));
  var gvL = RC.grupoDaVez(regra);
  if (gvL.length) cont[gvK] = RC.inicioDaVez(gvL, vezAnterior);   // continua de onde parou no dia anterior
  // pendências: anula as de quem não alterna hoje naquele tipo; as demais são quitadas na alternância
  var pend = [], anuladas = [], quitadas = [];
  var guardadas = [];        // de quem está ausente só hoje: continuam abertas
  (pendencias || []).forEach(function (p) {
    if (p.tipo === 'saneador') return;      // quitadas só na distribuição dos saneadores
    var g = RC.grupoDoTipo(regra, p.tipo) || [];
    var dentro = function (n) { return RC.estaNaLista(g, n) && !RC.estaAusente(regra, n); };
    if (RC.ausenteHoje(regra, p.v) || RC.ausenteHoje(regra, p.b)) guardadas.push(p);
    else if (dentro(p.v) && dentro(p.b)) pend.push({ v: g.find(function (x) { return RC.norm(x) === RC.norm(p.v); }), tipo: p.tipo, b: g.find(function (x) { return RC.norm(x) === RC.norm(p.b); }) });
    else anuladas.push(p);
  });
  // 1) cotas com número: os N primeiros do tipo
  regra.cotas.forEach(function (q) {
    var livres = fila.filter(function (c) { return c.tipo === q.tipo && !dono[c.id]; });
    livres.slice(0, q.n).forEach(function (c) { dono[c.id] = q.pessoa; });
  });
  // 2) tipos citados sem número: uma pessoa → todos; várias → alternância contínua entre elas
  // 3) o que sobrar → "Restante", alternância contínua
  fila.forEach(function (c) {
    if (dono[c.id]) return;
    var g = regra.claims[c.tipo];
    if (!g || !g.length) g = regra.restante;
    if (!g || !g.length) return;
    var k = RC.chaveGrupo(g); cont[k] = cont[k] || 0;
    var quem = g[cont[k] % g.length]; cont[k]++;
    var pq = pend.find(function (p) { return p.v === quem && p.tipo === c.tipo; });
    if (pq && !(c.especial && c.especial.tipo)) { dono[c.id] = pq.b; fixos[c.id] = 1; quitadas.push(pq); pend.splice(pend.indexOf(pq), 1); }
    else dono[c.id] = quem;
  });
  var semDono = fila.filter(function (c) { return !dono[c.id]; });
  if (semDono.length) {
    var tipos = Array.from(new Set(semDono.map(function (c) { return RC.infoTipo(c.tipo).plural; })));
    throw new Error('a regra não diz para quem vão: ' + tipos.join(', ') + ' (inclua esses tipos para alguém ou uma linha "Restante: ...")');
  }
  // 4) compensação no mesmo tipo: vinculados primeiro, depois pedidos/ED
  var naRegra = regra.citados;
  ['vinc', 'pedido'].forEach(function (tp) {
    fila.filter(function (c) { return c.especial && c.especial.tipo === tp; }).forEach(function (c) {
      var V = c.especial.alvo, B = dono[c.id], rot = tp === 'vinc' ? 'vinculado' : 'pedido/ED';
      if (!V) { notas.push(c.num + ': ' + (tp === 'vinc' ? 'vínculo' : 'autor anterior') + ' não identificado – ficou com ' + B); return; }
      if (RC.estaAusente(regra, V)) { notas.push(c.num + ': ' + V + ' ausente – ficou com ' + B); return; }
      if (B === V) return;
      dono[c.id] = V;
      if (naRegra.indexOf(V) < 0) { notas.push(V + ' fora da distribuição: +1 em ' + RC.infoTipo(c.tipo).plural + ', sem compensação (' + c.num + ', ' + rot + ')'); return; }
      var k = fila.indexOf(c);
      var mesmos = fila.filter(function (x) { return x.tipo === c.tipo && x !== c && dono[x.id] === V && !fixos[x.id] && !(x.especial && x.especial.tipo); });
      var depois = mesmos.filter(function (x) { return fila.indexOf(x) > k; });
      var antes = mesmos.filter(function (x) { return fila.indexOf(x) < k; });
      var t = depois[0] || antes[antes.length - 1];
      if (t) { dono[t.id] = B; compens.push(c.num + ' → ' + V + ' (' + rot + ') ↔ ' + t.num + ' → ' + B); }
      else notas.push('sem compensação: ' + V + ' +1 em ' + RC.infoTipo(c.tipo).plural + ' (' + c.num + ')');
    });
  });
  fila.filter(function (c) { return c.especial && c.especial.tipo === 'fora'; }).forEach(function (c) {
    notas.push(c.num + ': vinculado fora da equipe – ficou com ' + dono[c.id]);
  });
  // próximo na vez = continuação da alternância do grupo da vez
  var gv = RC.grupoDaVez(regra), proximo = null;
  if (gv.length) proximo = gv[(cont[RC.chaveGrupo(gv)] || 0) % gv.length];
  return { dono: dono, compens: compens, notas: notas, proximo: proximo, pendAbertas: pend.concat(guardadas), pendQuitadas: quitadas, pendAnuladas: anuladas };
};

// ---------------------------------------------------------------- um cartão por vez (complementar / urgente posterior)
// ctx: {regra, vez: nome|null, pend: [{v, tipo, b}] (abertas)}. Retorna {dono, nota, abre, quita} e atualiza ctx.vez/ctx.pend.
RC.atribuirUm = function (c, ctx) {
  var regra = ctx.regra, out = { dono: null, nota: '', abre: null, quita: null };
  var claim = regra.claims[c.tipo];
  var gv = RC.grupoDaVez(regra);
  var grupo = null, fixo = null;
  if (claim && claim.length === 1) fixo = claim[0];
  else if (claim && claim.length > 1) grupo = claim;
  else if (regra.restante.length) grupo = regra.restante;
  if (!fixo && !grupo) { out.nota = 'a regra do dia não diz para quem vão ' + RC.infoTipo(c.tipo).plural; return out; }
  var usaVez = grupo && RC.chaveGrupo(grupo) === RC.chaveGrupo(gv);
  var iVez = 0;
  if (grupo) {
    var vz = usaVez ? ctx.vez : (ctx.vezOutros || {})[RC.chaveGrupo(grupo)];
    iVez = RC.inicioDaVez(grupo, vz);
  }
  function avancar() {
    if (!grupo) return;
    var prox = grupo[(iVez + 1) % grupo.length];
    if (usaVez) ctx.vez = prox; else { ctx.vezOutros = ctx.vezOutros || {}; ctx.vezOutros[RC.chaveGrupo(grupo)] = prox; }
  }
  var B = fixo || grupo[iVez];
  var esp = c.especial || null, V = esp && esp.alvo;
  var especialValido = esp && (esp.tipo === 'vinc' || esp.tipo === 'pedido') && V && !RC.estaAusente(regra, V);
  if (esp && esp.tipo === 'fora') out.nota = 'vinculado fora da equipe – segue a vez';
  else if (esp && (esp.tipo === 'vinc' || esp.tipo === 'pedido') && !V) out.nota = (esp.tipo === 'vinc' ? 'vínculo' : 'autor anterior') + ' não identificado – segue a vez';
  else if (esp && V && RC.estaAusente(regra, V)) out.nota = V + ' ausente – segue a vez';
  if (!especialValido) {
    // comum: se quem está na vez deve 1 deste tipo a alguém, quita a pendência
    var p = grupo ? ctx.pend.find(function (x) { return x.v === B && x.tipo === c.tipo && !RC.estaAusente(regra, x.b); }) : null;
    if (p) {
      out.dono = p.b; out.quita = p; ctx.pend.splice(ctx.pend.indexOf(p), 1);
      out.nota = (out.nota ? out.nota + '; ' : '') + 'quita a pendência "' + RC.textoPend(p) + '"';
    } else out.dono = B;
    avancar();
    return out;
  }
  // vinculado / pedido / ED de sentença
  out.dono = V;
  var rot = esp.tipo === 'vinc' ? 'vinculado' : 'pedido/ED';
  if (V === B) { out.nota = rot + ' – era a vez de ' + V; avancar(); return out; }
  if (regra.citados.indexOf(V) < 0) { out.nota = rot + ' – ' + V + ' fora da distribuição, sem compensação; a vez não anda'; return out; }
  if (grupo && grupo.indexOf(V) >= 0) {
    out.abre = { v: V, tipo: c.tipo, b: B }; ctx.pend.push(out.abre);
    out.nota = rot + ' – a vez não anda; pendência: ' + V + ' deve 1 a ' + B;
  } else out.nota = rot + ' – vai para ' + V + ' (sem compensação)';
  return out;
};

// ---------------------------------------------------------------- vínculo/pedido do cartão
// v2.7: ED, reconsideração e agravo com pedido de retratação NÃO são compensados automaticamente.
// v2.8.0: vinculados também não (a leitura do vínculo falhava muito). Na entrada, tudo é distribuído como cartão comum;
// quem recebe e identifica o vínculo/pedido comenta "COMPENSAÇÃO <número> – <motivo> – <assessor>" no RESUMO (RC.processarCompensacoes).
RC.COMPENSAR_PEDIDOS = false;
RC.COMPENSAR_VINCULADOS = false;
RC.especialDoCartao = function (card, equipe, tipo) {
  if (!RC.COMPENSAR_VINCULADOS && !RC.COMPENSAR_PEDIDOS) return null;
  var et = (card.labels || []).map(function (l) { return RC.norm(l.name); });
  var desc = card.desc || '';
  if (et.some(function (l) { return /^vinculado\s*[–-]\s*fora/.test(l); })) {
    // vínculo herdado marcado como "fora" (ex.: Bia) volta a ser vínculo da equipe
    var vf = (desc.match(/\*\*Vinculado a:\*\*\s*([^\s–(]+)/) || [])[1];
    var hf = vf && RC.pessoaDaEquipe(vf, equipe);
    return hf ? { tipo: 'vinc', alvo: hf, herdado: true } : { tipo: 'fora' };
  }
  if (et.indexOf('vinculado') >= 0) {
    var v = (desc.match(/\*\*Vinculado a:\*\*\s*([^\s–(]+)/) || [])[1];
    return { tipo: 'vinc', alvo: RC.pessoaDaEquipe(v, equipe) };
  }
  if (RC.COMPENSAR_PEDIDOS && (et.some(function (l) { return /^pedido/.test(l); }) || tipo === 'ed')) {
    var a = (desc.match(/\*\*Quem decidiu antes \(sugestão\):\*\*\s*([^\s–(]+)/) || [])[1];
    return { tipo: 'pedido', alvo: RC.pessoaDaEquipe(a, equipe) };
  }
  return null;
};

// ---------------------------------------------------------------- v2.8.0: compensação pedida no RESUMO
// Quem recebeu o cartão e viu que é de outro assessor comenta no RESUMO DO DIA, uma linha por processo:
//   COMPENSAÇÃO 0001234-56.2026.8.16.0188 – ED – minutada por Lilian
//   COMPENSAÇÃO 0001234-56.2026.8.16.0188 – vinculado – Lilian
// A extensão passa o cartão para o assessor indicado e devolve a quem pediu o cartão mais recente (v2.8.1) desse assessor
// na coluna do MESMO tipo (sem esse tipo: decisão ↔ cumprimento; urgente só com urgente). Sem cartão para trocar,
// o cartão vai assim mesmo e abre a pendência "<assessor> deve 1 <tipo> a <quem pediu>".
// Nunca dá em troca cartão de coluna de fase (inclusive "Minutando") nem cartão com vínculo/pedido/compensação anterior.
RC.RE_CMD_COMPENSACAO = /^\s*(?:@board\s*)?compensa[çc][ãa]o\s*:?\s*(\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4})(.*)$/i;
RC.MOTIVO_ED_SENTENCA = 'ED de sentença';   // v3.2.1: passa o cartão a quem fez a sentença, sem compensação
RC.MOTIVOS_COMPENSACAO = [
  { re: /\b(ed|eds|embargos?)( de declaracao)?( (de|da|a|na|em))? sentenca/, nome: RC.MOTIVO_ED_SENTENCA },
  { re: /vincul/, nome: 'vinculado' },
  { re: /saneador|ajuste/, nome: 'ajuste de saneador' },
  { re: /reconsider/, nome: 'reconsideração' },
  { re: /retrat|agravo/, nome: 'retratação (agravo com pedido expresso)' },
  { re: /\bed\b|\beds\b|embarg/, nome: 'ED' }
];
RC.MODELO_COMPENSACAO = 'COMPENSAÇÃO 0000000-00.2026.8.16.0188 – ED – minutada por Lilian';
// Lê uma linha do comando. Retorna {num, motivo, alvo} ou {num, erro}; null se a linha não é comando.
RC.lerComandoCompensacao = function (linha, equipe) {
  var m = String(linha || '').match(RC.RE_CMD_COMPENSACAO);
  if (!m) return null;
  var num = m[1], resto = RC.norm(m[2]);
  var mot = RC.MOTIVOS_COMPENSACAO.find(function (x) { return x.re.test(resto); });
  var palavras = resto.split(/[^a-z]+/).filter(Boolean), alvo = null;
  for (var i = palavras.length - 1; i >= 0 && !alvo; i--) {
    if (/^(ed|eds|por|de|da|do|a|o|e|com)$/.test(palavras[i])) continue;
    alvo = RC.pessoaDaEquipe(palavras[i], equipe);
  }
  if (!mot) return { num: num, erro: 'motivo não reconhecido (use vinculado, ED, ED de sentença, reconsideração, retratação ou ajuste de saneador)' };
  if (!alvo) return { num: num, erro: 'não reconheci o assessor (escreva o nome no fim, ex.: "minutada por Lilian")' };
  return { num: num, motivo: mot.nome, alvo: alvo };
};
// Tipo do cartão do pedido: pela coluna, se estiver numa coluna de tipo; senão (ex.: "Minutando"), pela etiqueta.
RC.tipoDoPedido = function (col, labels) {
  if (RC.COLS_DIST.map(RC.norm).indexOf(RC.norm(col)) >= 0) return RC.tipoDoCartao(col, labels);
  if (RC.norm(col) === RC.norm(RC.LISTA_SANEADORES)) return 'saneador';
  var nomes = (labels || []).map(function (l) { return l.name || ''; });
  if (nomes.some(function (n) { return RC.norm(n) === 'saneadora'; })) return 'saneador';
  if (nomes.some(function (n) { return /^urg/.test(RC.norm(n)); })) return 'urgente';
  for (var n of nomes) { var t = RC.tipoDaPalavra(n); if (t) return t; }
  return null;
};
// candidatos: [{id, num, tipo, dono, pos, ordemCol, bloqueado}] só de colunas de tipo.
// Retorna {cand, via} ou null. v2.8.1: devolve o "mais recente" = o mais abaixo na coluna.
RC.escolherTroca = function (candidatos, tipo, V, idPedido) {
  function de(t) {
    return candidatos.filter(function (c) { return c.tipo === t && c.id !== idPedido && !c.bloqueado && RC.norm(c.dono) === RC.norm(V); })
      .sort(function (x, y) { return y.pos - x.pos; })[0] || null;   // v2.8.1: o MAIS RECENTE (o último na coluna)
  }
  var c = de(tipo);
  if (c) return { cand: c, via: 'mesmo tipo' };
  var alt = tipo === 'decisao' ? 'cumprimento' : tipo === 'cumprimento' ? 'decisao' : null;
  if (alt && (c = de(alt))) return { cand: c, via: 'decisão ↔ cumprimento' };
  return null;
};

// Cartões que podem ser dados em troca: colunas de tipo e saneadores em conferência (com dono).
RC.candidatosTroca = function (porNome, cards, equipe, donoDe, jaCompensados) {
  var cands = [];
  RC.COLS_DIST.concat([RC.LISTA_SANEADORES]).forEach(function (col) {
    var l = porNome[RC.norm(col)]; if (!l) return;
    var saneador = col === RC.LISTA_SANEADORES;
    cards.filter(function (c) { return c.idList === l.id; }).forEach(function (c) {
      var num = (c.name.match(RC.NUM_RE) || [c.name])[0];
      var bloq = (c.labels || []).some(function (lb) { return /^(vinculado|pedido)/.test(RC.norm(lb.name || '')); }) || !!jaCompensados[num] ||
        (saneador && RC.temEtiqueta(c, RC.nomesDaEtiqueta(RC.ETIQUETA_RODAR)));
      var d = donoDe(c);
      cands.push({ id: c.id, num: num, tipo: saneador ? 'saneador' : RC.tipoDoCartao(col, c.labels), dono: RC.pessoaDaEquipe(d, equipe) || d, pos: c.pos, card: c, bloqueado: bloq });
    });
  });
  return cands;
};

// ---------------------------------------------------------------- comentários: pendências e "próximo na vez"
RC.lerPendencias = function (textos) {     // textos em ordem cronológica
  var abertas = [];
  textos.forEach(function (t) {
    String(t).split('\n').forEach(function (l) {
      var m = l.match(/([A-ZÀ-Úa-zà-ú]+) deve 1 ([a-zà-úçã\/]+) a ([A-ZÀ-Úa-zà-ú]+)/);
      if (!m) return;
      var tipo = RC.tipoDaPalavra(m[2]) || m[2];
      var key = function (x) { return RC.norm(x.v) === RC.norm(m[1]) && x.tipo === tipo && RC.norm(x.b) === RC.norm(m[3]); };
      if (/quitad|anulad/i.test(l)) { var i = abertas.findIndex(key); if (i >= 0) abertas.splice(i, 1); }
      else if (/abert|pendente|pendência/i.test(l)) abertas.push({ v: m[1], tipo: tipo, b: m[3] });
    });
  });
  return abertas;
};
RC.lerProximo = function (textos) {
  var p = null;
  textos.forEach(function (t) { var m = String(t).match(/Próximo na vez[^:]*:\s*([A-ZÀ-Úa-zà-ú]+)/i); if (m) p = m[1]; });
  return p;
};
RC.textoPend = function (p) { var t = RC.infoTipo(p.tipo); return p.v + ' deve 1 ' + (t ? t.singular : p.tipo) + ' a ' + p.b; };

// ---------------------------------------------------------------- v3.1.0: etiquetas dos saneadores e conta do sistema
RC.chaveEtiqueta = function (s) { return RC.norm(s).replace(/[–—]/g, '-'); };
RC.temEtiqueta = function (card, nomes) {
  var k = nomes.map(RC.chaveEtiqueta);
  return (card.labels || []).some(function (l) { return k.indexOf(RC.chaveEtiqueta(l.name || '')) >= 0; });
};
// Nome atual e nomes antigos de uma etiqueta do fluxo (em simulação as antigas não são renomeadas, mas valem igual).
RC.nomesDaEtiqueta = function (nome) {
  var m = RC.ETIQUETAS_ANTIGAS.find(function (x) { return x.novo === nome; });
  return [nome].concat(m ? m.antigas : []);
};
RC.idContaSistema = function (membros, cfg) {
  var u = RC.norm((cfg && cfg.contaAutomacao) || RC.CONTA_AUTOMACAO).replace(/^@/, '');
  var m = membros.find(function (x) { return RC.norm(x.username) === u; });
  return m ? m.id : null;
};
// Renomeia as etiquetas antigas (mantém cor e cartões). Se o nome novo já existe, passa os cartões para ele e apaga a antiga.
// Pode rodar várias vezes. Falha não interrompe o resto: tenta de novo na próxima vez.
RC.migrarEtiquetas = async function (idBoard, log) {
  log = log || function () {};
  try {
    var etqs = await RC.trello('GET', '/boards/' + idBoard + '/labels', { limit: 1000, fields: 'name,color' });
    for (var m of RC.ETIQUETAS_ANTIGAS) {
      var acha = function (nome) { return etqs.filter(function (l) { return RC.chaveEtiqueta(l.name || '') === RC.chaveEtiqueta(nome); }); };
      var alvo = acha(m.novo)[0] || null;
      var velhas = [];
      m.antigas.forEach(function (n) { velhas = velhas.concat(acha(n)); });
      if (!velhas.length) continue;
      if (!alvo) {
        alvo = velhas.shift();
        await RC.trello('PUT', '/labels/' + alvo.id, { name: m.novo });
        log('Etiqueta "' + alvo.name + '" renomeada para "' + m.novo + '".');
      }
      if (!velhas.length) continue;
      var cards = await RC.trello('GET', '/boards/' + idBoard + '/cards/all', { fields: 'name,labels' });
      for (var v of velhas) {
        for (var c of cards) {
          var ids = (c.labels || []).map(function (l) { return l.id; });
          if (ids.indexOf(v.id) >= 0 && ids.indexOf(alvo.id) < 0) {
            await RC.trello('POST', '/cards/' + c.id + '/idLabels', { value: alvo.id });
            c.labels.push({ id: alvo.id, name: m.novo });
          }
        }
        await RC.trello('DELETE', '/labels/' + v.id);
        log('Etiqueta "' + v.name + '" juntada em "' + m.novo + '".');
      }
    }
  } catch (e) { log('⚠ Etiquetas dos saneadores: ' + e.message); }
};

// ---------------------------------------------------------------- v2.9.0: leitura do quadro para as ações avulsas
// Usada por "Saneadores prontos" e "Reclassificar". Segue os mesmos critérios do ciclo completo.
RC.lerQuadro = async function (cfg) {
  var sim = cfg.distSimulacao !== false;
  var board = RC.boardIdDe(cfg.trelloBoard);
  if (!board) throw new Error('Informe o link do quadro do Trello nas opções.');
  var b = await RC.trello('GET', '/boards/' + board, { fields: 'id,name' });
  var listas = await RC.trello('GET', '/boards/' + b.id + '/lists', { filter: 'open', fields: 'name' });
  var porNome = {}, nomeLista = {};
  listas.forEach(function (l) { porNome[RC.norm(l.name)] = l; nomeLista[l.id] = l.name; });
  var lResumo = porNome[RC.norm(RC.LISTA_RESUMO)];
  if (!lResumo) throw new Error('Sem coluna "' + RC.LISTA_RESUMO + '".');
  var resumos = (await RC.trello('GET', '/lists/' + lResumo.id + '/cards', { fields: 'name' })).map(function (c) {
    var m = c.name.match(/RESUMO DO DIA\s*[–—-]\s*(\d{2}\/\d{2}\/\d{4})/i);
    return m ? { id: c.id, name: c.name, data: m[1], ts: RC.parseDataBR(m[1]) } : null;
  }).filter(Boolean).sort(function (x, y) { return y.ts - x.ts; });
  if (!resumos.length) throw new Error('Nenhum cartão "RESUMO DO DIA" no Trello.');
  var resumo = resumos.find(function (r) { return r.data === RC.hoje(); }) || resumos[0];
  var q = { sim: sim, equipe: cfg.equipe, board: b, listas: listas, porNome: porNome, nomeLista: nomeLista, resumos: resumos, resumo: resumo,
    ehHoje: resumo.data === RC.hoje(), regra: null, regraHoje: null, erroRegraHoje: null, textosPend: [], cache: {} };
  q.nossos = function (a) { var t = a.data.text || ''; return sim ? t.indexOf(RC.SIM) === 0 : t.indexOf(RC.SIM) !== 0; };
  q.comentarios = async function (id) {
    if (!q.cache[id]) q.cache[id] = (await RC.trello('GET', '/cards/' + id + '/actions', { filter: 'commentCard', limit: 100 })).slice().reverse();
    return q.cache[id];
  };
  q.textos = async function (id) { return (await q.comentarios(id)).filter(q.nossos).map(function (a) { return a.data.text; }); };
  for (var r0 of resumos.slice(0, 6).reverse()) q.textosPend = q.textosPend.concat(await q.textos(r0.id));
  // regra vigente: a do RESUMO atual; sem nenhuma nele, a mais recente de um RESUMO anterior
  for (var r1 of [resumo].concat(resumos.filter(function (r) { return r.id !== resumo.id; }).slice(0, 5))) {
    var acs = await q.comentarios(r1.id);
    var rg = acs.slice().reverse().find(function (a) { return RC.RE_REGRA.test(a.data.text || ''); });
    if (!rg) continue;
    try { var deHoje = r1.id === resumo.id && q.ehHoje; q.regra = RC.lerRegra(rg.data.text, cfg.equipe, { outroDia: !deHoje }); if (deHoje) q.regraHoje = q.regra; }
    catch (e) { if (r1.id === resumo.id) q.erroRegraHoje = e.message; }
    break;
  }
  q.membros = await RC.trello('GET', '/boards/' + b.id + '/members', { fields: 'username,fullName' });
  q.cards = await RC.trello('GET', '/boards/' + b.id + '/cards', { filter: 'open', fields: 'name,desc,labels,pos,idList,idMembers' });
  return q;
};
RC.idMembroDe = function (q, nome) {
  var p = q.equipe.find(function (e) { return e.nome === nome; });
  var u = RC.norm((p && p.trello) || '').replace(/^@/, '');
  var m = q.membros.find(function (x) { return (u && RC.norm(x.username) === u) || RC.norm(x.fullName).split(' ')[0] === RC.norm(nome); });
  return m ? m.id : null;
};
// Membros do cartão depois de trocar o responsável: sai quem é da equipe, entra o novo (se houver).
RC.membrosCom = function (q, card, nome) {
  var daEquipe = q.equipe.map(function (e) { return RC.idMembroDe(q, e.nome); }).filter(Boolean);
  var ids = (card.idMembers || []).filter(function (x) { return daEquipe.indexOf(x) < 0; });
  var novo = nome && RC.idMembroDe(q, nome);
  if (novo) ids.push(novo);
  return ids;
};
RC.pintarCapa = async function (cardId, nome) {
  var cor = nome ? RC.COR_CAPA[nome] : null;
  if (nome && !cor) return;
  try { await RC.trello('PUT', '/cards/' + cardId, { cover: cor ? { color: cor, size: 'normal' } : { color: null } }, true); }
  catch (e) { /* capa é opcional */ }
};

// ---------------------------------------------------------------- v2.9.0: saneadores com minuta para conferência
// Vez própria ("Próximo na conferência"), independente da alternância principal. Saneador nunca cai no "Restante".
RC.MSG_SEM_CONFERENCIA = 'Ninguém marcado em conferência hoje';
RC.RE_LOTE_CONFERENCIA = /^\s*(\[SIMULAÇÃO\]\s*)?Saneadores p\/ conferência:/;
RC.grupoConferencia = function (regra) {
  if (!regra) return [];
  return regra.conferencia.filter(function (x) { return !RC.estaAusente(regra, x.pessoa); })
    .sort(function (a, b) { return RC.alfa(a.pessoa, b.pessoa); });
};
RC.lerProximoConferencia = function (textos) {
  var p = null;
  textos.forEach(function (t) { var m = String(t).match(/Próximo na conferência:\s*([A-ZÀ-Úa-zà-ú]+)/i); if (m) p = m[1]; });
  return p;
};
// Quantos saneadores cada pessoa já recebeu nos lotes destes comentários (a quantidade da regra é um limite por dia).
RC.contarConferencia = function (textos) {
  var c = {};
  textos.filter(function (t) { return RC.RE_LOTE_CONFERENCIA.test(t); }).forEach(function (t) {
    var re = /\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}\s*→\s*([A-ZÀ-Úa-zà-ú]+)/g, m;
    while ((m = re.exec(t))) c[m[1]] = (c[m[1]] || 0) + 1;
  });
  return c;
};
// itens: [{id, num}] na ordem da coluna. Quem tem quantidade recebe primeiro, até o limite do dia;
// o resto alterna entre quem não tem quantidade. O que exceder fica sem dono.
RC.calcularConferencia = function (itens, regra, vez, jaHoje, pendencias) {
  var g = RC.grupoConferencia(regra), dono = {}, semDono = [], usados = 0, quitadas = [];
  var pend = (pendencias || []).filter(function (p) { return p.tipo === 'saneador'; });
  var cotas = g.filter(function (x) { return x.n != null; }).map(function (x) { return { pessoa: x.pessoa, saldo: Math.max(0, x.n - ((jaHoje || {})[x.pessoa] || 0)) }; });
  var livres = g.filter(function (x) { return x.n == null; }).map(function (x) { return x.pessoa; });
  var i = RC.inicioDaVez(livres, vez);
  itens.forEach(function (c) {
    var q = cotas.find(function (x) { return x.saldo > 0; });
    var quem = null;
    if (q) { quem = q.pessoa; q.saldo--; }
    else if (livres.length) { quem = livres[(i + usados) % livres.length]; usados++; }
    if (!quem) { semDono.push(c); return; }
    // pendência de saneador: só é quitada com os dois em conferência hoje; senão continua aberta
    var pq = pend.find(function (p) { return RC.norm(p.v) === RC.norm(quem) && RC.naConferencia(regra, p.b); });
    if (pq) { quem = pq.b; pend.splice(pend.indexOf(pq), 1); quitadas.push({ id: c.id, p: pq }); }
    dono[c.id] = quem;
  });
  return { dono: dono, semDono: semDono, quitadas: quitadas, proximo: livres.length ? livres[(i + usados) % livres.length] : (vez || null) };
};
RC.textoConferencia = function (pares, proximo, quitadas) {
  return ['Saneadores p/ conferência: ' + pares.map(function (x) { return x.num + ' → ' + x.nome; }).join(', ') + '. Próximo na conferência: ' + (proximo || '—')]
    .concat((quitadas || []).map(function (p) { return 'Pendência quitada: ' + RC.textoPend(p) + '.'; })).join('\n');
};
// Situação para a tela e para a distribuição: cartões sem dono em "Decisão Saneadora", vez e quantidades de hoje.
RC.prepararConferencia = async function (cfg) {
  var q = await RC.lerQuadro(cfg);
  var lista = q.porNome[RC.norm(RC.LISTA_SANEADORES)];
  if (!lista) throw new Error('Sem coluna "' + RC.LISTA_SANEADORES + '".');
  var hoje = q.ehHoje ? await q.textos(q.resumo.id) : [];
  var simulados = {};     // em simulação os títulos não mudam: o que já saiu num lote é lido dos comentários
  if (q.sim) hoje.filter(function (t) { return RC.RE_LOTE_CONFERENCIA.test(t); }).forEach(function (t) {
    (t.match(new RegExp(RC.NUM_RE.source, 'g')) || []).forEach(function (n) { simulados[n] = 1; });
  });
  // só entram os que já têm a minuta do assistente marcada como pronta
  var cards = RC.saneadoresSemDono(q, lista).filter(function (c) {
    return RC.temEtiqueta(c.card, RC.nomesDaEtiqueta(RC.ETIQUETA_CONFERENCIA)) && !simulados[c.num];
  });
  var vez = null, textos = [];
  for (var r of q.resumos.filter(function (x) { return x.ts <= q.resumo.ts; }).slice(0, 30)) {
    var t = await q.textos(r.id);
    textos = t.concat(textos);                    // ordem cronológica
    if (!vez) vez = RC.lerProximoConferencia(t);
  }
  var pend = RC.lerPendencias(textos).filter(function (p) { return p.tipo === 'saneador'; });
  var aviso = null;
  if (q.erroRegraHoje && q.ehHoje) aviso = 'A regra de hoje não foi entendida: ' + q.erroRegraHoje;
  else if (!RC.grupoConferencia(q.regraHoje).length) aviso = RC.MSG_SEM_CONFERENCIA;
  return { q: q, cards: cards, vez: vez, jaHoje: RC.contarConferencia(hoje), pend: pend, regra: q.regraHoje, aviso: aviso };
};
// Cartões de "Decisão Saneadora" sem responsável, na ordem da coluna.
RC.saneadoresSemDono = function (q, lista) {
  return q.cards.filter(function (c) { return c.idList === lista.id && !RC.donoDoTitulo(c.name); })
    .sort(function (x, y) { return x.pos - y.pos; })
    .map(function (c) { return { id: c.id, num: (c.name.match(RC.NUM_RE) || [c.name])[0], card: c }; })
    .filter(function (c) { return RC.NUM_RE.test(c.num); });
};
// v3.1.0: "Saneadores rodados". aguardando = com "Ag. rodar no assistente"; marcaveis = ainda sem a etiqueta de conferir.
RC.prepararMinutas = async function (cfg) {
  var q = await RC.lerQuadro(cfg);
  var lista = q.porNome[RC.norm(RC.LISTA_SANEADORES)];
  if (!lista) throw new Error('Sem coluna "' + RC.LISTA_SANEADORES + '".');
  var marcaveis = RC.saneadoresSemDono(q, lista).filter(function (c) { return !RC.temEtiqueta(c.card, RC.nomesDaEtiqueta(RC.ETIQUETA_CONFERENCIA)); });
  return { q: q, marcaveis: marcaveis, aguardando: marcaveis.filter(function (c) { return RC.temEtiqueta(c.card, RC.nomesDaEtiqueta(RC.ETIQUETA_RODAR)); }) };
};
// Troca a etiqueta, tira a conta do sistema e avisa no RESUMO. Não distribui.
RC.marcarMinutaPronta = async function (cfg, ids, quem, log) {
  log = log || function () {};
  var q = await RC.lerQuadro(cfg);
  if (!q.sim) { await RC.migrarEtiquetas(q.board.id, log); q = await RC.lerQuadro(cfg); }
  var p = await RC.prepararMinutas(cfg);
  var itens = p.marcaveis.filter(function (c) { return ids.indexOf(c.id) >= 0; });
  if (!itens.length) return { erro: 'Nenhum dos cartões marcados continua aguardando a minuta em "' + RC.LISTA_SANEADORES + '".' };
  var idEtq = null;
  if (!q.sim) {
    var etqs = await RC.trello('GET', '/boards/' + q.board.id + '/labels', { limit: 1000, fields: 'name,color' });
    idEtq = await RC.garantirEtiqueta(q.board.id, etqs, RC.ETIQUETA_CONFERENCIA, RC.ETIQUETAS_TRELLO[RC.ETIQUETA_CONFERENCIA]);
  }
  var sistema = RC.idContaSistema(q.membros, cfg), rodar = RC.nomesDaEtiqueta(RC.ETIQUETA_RODAR).map(RC.chaveEtiqueta);
  var feitos = [], falha = null;
  for (var c of itens) {
    try {
      if (!q.sim) {
        var labels = (c.card.labels || []).filter(function (l) { return rodar.indexOf(RC.chaveEtiqueta(l.name || '')) < 0; }).map(function (l) { return l.id; });
        if (labels.indexOf(idEtq) < 0) labels.push(idEtq);
        await RC.trello('PUT', '/cards/' + c.id, { idLabels: labels.join(','), idMembers: (c.card.idMembers || []).filter(function (x) { return x !== sistema; }).join(',') });
      }
    } catch (e) { falha = c.num + ': ' + e.message; break; }
    feitos.push(c.num);
    log(c.num + ' pronto para conferir');
  }
  var texto = null;
  if (feitos.length) {
    var fora = [quem, cfg.responsavelSaneadores || RC.RESPONSAVEL_SANEADORES].map(RC.norm);
    var mencoes = (cfg.distribuidores || []).filter(function (n) { return fora.indexOf(RC.norm(n)) < 0; }).map(function (n) {
      var e = q.equipe.find(function (x) { return RC.norm(x.nome) === RC.norm(n); });
      return e && e.trello ? '@' + e.trello.replace(/^@/, '') : null;
    }).filter(Boolean);
    texto = (q.sim ? RC.SIM : (mencoes.length ? mencoes.join(' ') + ' ' : '')) +
      'Saneadores com minuta do assistente prontos para conferir: ' + feitos.join(', ') + ' (por ' + quem + ')';
    await RC.trello('POST', '/cards/' + q.resumo.id + '/actions/comments', { text: texto });
  }
  if (falha) throw new Error('Parei em ' + falha + (feitos.length ? ' (' + feitos.length + ' já marcado(s) e registrado(s) no RESUMO)' : ''));
  return { marcados: feitos, texto: texto };
};
// Distribui os saneadores prontos (ids; sem ids = todos). Retorna {erro} ou {distribuidos: [{num, nome}], semDono: [num], proximo, texto}.
RC.distribuirSaneadores = async function (cfg, ids, log) {
  log = log || function () {};
  var p = await RC.prepararConferencia(cfg), q = p.q;
  if (p.aviso) return { erro: p.aviso };
  var itens = p.cards.filter(function (c) { return !ids || ids.indexOf(c.id) >= 0; });
  if (!itens.length) return { erro: 'Nenhum saneador pronto e sem responsável em "' + RC.LISTA_SANEADORES + '".' };
  var d = RC.calcularConferencia(itens, p.regra, p.vez, p.jaHoje, p.pend);
  var fora = d.semDono.map(function (c) { return c.num; });
  var comDono = itens.filter(function (c) { return d.dono[c.id]; });
  if (!comDono.length) return { erro: 'O limite de hoje de quem está em conferência já foi atingido. Nada distribuído.' };
  var sistema = RC.idContaSistema(q.membros, cfg);
  var feitos = [], falha = null;
  for (var c of comDono) {
    var nome = d.dono[c.id];
    try {
      if (!q.sim) await RC.trello('PUT', '/cards/' + c.id, { name: c.num + ' · ' + nome, idMembers: RC.membrosCom(q, c.card, nome).filter(function (x) { return x !== sistema; }).join(',') });
    } catch (e) { falha = c.num + ': ' + e.message; break; }
    feitos.push({ id: c.id, num: c.num, nome: nome });
    if (q.sim) continue;
    await RC.pintarCapa(c.id, nome);
    log(c.num + ' → ' + nome);
  }
  // se parou no meio, a vez registrada é a de quem receberia o primeiro cartão não gravado
  var proximo = falha ? RC.calcularConferencia(itens.slice(0, itens.indexOf(comDono[feitos.length])), p.regra, p.vez, p.jaHoje, p.pend).proximo : d.proximo;
  var texto = null;
  if (feitos.length) {
    var quitadas = d.quitadas.filter(function (x) { return feitos.some(function (f) { return f.id === x.id; }); }).map(function (x) { return x.p; });
    texto = (q.sim ? RC.SIM : '') + RC.textoConferencia(feitos, proximo, quitadas);
    await RC.trello('POST', '/cards/' + q.resumo.id + '/actions/comments', { text: texto });
  }
  if (falha) throw new Error('Parei em ' + falha + (feitos.length ? ' (' + feitos.length + ' já distribuído(s) e registrado(s) no RESUMO)' : ''));
  return { distribuidos: feitos, semDono: fora, proximo: proximo, texto: texto };
};

// ---------------------------------------------------------------- v2.9.0: reclassificação (localizador errado)
RC.DESTINOS_RECLASS = { saneador: 'Saneador', sentenca: 'Sentença de mérito', edsentenca: 'ED de sentença de mérito' };
RC.ROTULO_TIPO = { inicial: 'Inicial', decisao: 'Decisão', cumprimento: 'Cumprimento', homologacao: 'Homologação', extincao: 'Extinção', ed: 'ED', urgente: 'Urgente' };
RC.ETIQUETAS_DE_TIPO = ['Inicial', 'Inicial - Eproc', 'Decisão', 'Cumprimento', 'Homologação', 'Extinção', 'ED', 'Urgente', 'Saneadora', 'Sentença',
  'Ag. rodar no assistente', 'Minuta do assistente – conferir'];
RC.SENTENCIANTE_FORA = 'fora';
// Calcula o que vai acontecer, sem alterar nada. pedido: {cardId, destino, autor, distribuidor, sentenciante: nome|'fora'}.
RC.planoReclassificacao = function (q, pedido) {
  var card = q.cards.find(function (c) { return c.id === pedido.cardId; });
  if (!card) return { erro: 'Não achei este cartão no quadro.' };
  var num = (card.name.match(RC.NUM_RE) || [])[0];
  if (!num) return { erro: 'O título do cartão não tem número de processo.' };
  var col = q.nomeLista[card.idList] || '';
  var colsOk = pedido.peloComentario ? RC.COLS_DIST.concat([RC.LISTA_MINUTANDO, RC.LISTA_SANEADORES]) : RC.COLS_DIST;
  if (colsOk.map(RC.norm).indexOf(RC.norm(col)) < 0) return { erro: 'O cartão está na coluna "' + col + '". A reclassificação vale só para as colunas de tipo.' };
  var titulo = RC.donoDoTitulo(card.name);
  var B = RC.pessoaDaEquipe(titulo, q.equipe) || titulo, autor = pedido.autor;
  if (!autor) return { erro: 'Não reconheci você na equipe.' };
  if (!pedido.distribuidor && RC.norm(B) !== RC.norm(autor)) return { erro: 'Só quem está com o cartão ou quem distribui pode reclassificar. Este cartão está com ' + (B || 'ninguém') + '.' };
  if (!RC.DESTINOS_RECLASS[pedido.destino]) return { erro: 'Escolha para o que reclassificar.' };
  var tipo = pedido.peloComentario ? RC.tipoDoPedido(col, card.labels) : RC.tipoDoCartao(col, card.labels);
  var P = { num: num, card: card, autor: autor, anterior: B, destino: pedido.destino, dono: null, membro: null, lista: null,
    adicionar: [], linhas: [], nota: '' };
  P.cabecalho = 'Reclassificado: ' + num + ' – ' + (RC.ROTULO_TIPO[tipo] || col) + ' → ' + RC.DESTINOS_RECLASS[pedido.destino] + ' (por ' + autor + ')';
  if (pedido.destino === 'saneador') {
    P.lista = RC.LISTA_SANEADORES; P.adicionar = ['Saneadora', RC.ETIQUETA_RODAR]; P.sistema = true;
  } else if (pedido.destino === 'sentenca') {
    var vinc = (card.labels || []).some(function (l) { return RC.norm(l.name) === 'vinculado'; }) &&
      RC.pessoaDaEquipe(((card.desc || '').match(/\*\*Vinculado a:\*\*\s*([^\s–(]+)/) || [])[1], q.equipe);
    P.lista = vinc && vinc !== RC.ASSESSOR_SENTENCAS ? RC.LISTA_SENT_VINC : RC.LISTA_BANCO;
    P.membro = vinc || null; P.adicionar = ['Sentença'];
  } else {
    var V = pedido.sentenciante;
    if (!V) return { erro: 'Indique quem fez a sentença embargada.' };
    P.lista = 'Embargos de Declaração'; P.dono = B || null; P.adicionar = ['ED'];
    var urgente = RC.temEtiqueta(card, ['Urgente']) || tipo === 'urgente';
    var ausente = RC.estaDeFerias(q.regra, V) || (urgente && RC.ausenteHoje(q.regra, V));
    if (V === RC.SENTENCIANTE_FORA) {
      P.adicionar.push('Vinculado – fora da equipe');
      P.nota = 'Vinculado – fora da equipe: ' + (B ? 'fica com ' + B : 'fica sem responsável') + '.';
    } else {
      P.adicionar.push('Vinculado');
      if (ausente) P.nota = V + ' está em "Ausentes" na regra do dia – ' + (B ? 'fica com ' + B : 'fica sem responsável') + '.';
      else {
        P.dono = V;
        // v3.2.1: ED de sentença não gera troca nem pendência (quase nunca há outro ED de sentença para devolver)
        if (B && RC.norm(B) === RC.norm(V)) P.nota = 'ED continua com ' + V + ', que fez a sentença.';
        else P.nota = 'ED vai para ' + V + ', que fez a sentença.';
        if (RC.ausenteHoje(q.regra, V)) P.nota += '\n' + RC.avisoAusenteHoje(V);
      }
    }
    P.membro = P.dono;
    if (pedido.peloComentario) {     // pedido pelo celular: a resposta precisa conter "feita – <número>" para não repetir
      var marcar = pedido.arroba || function (x) { return x; };
      P.cabecalho = 'Reclassificação feita – ' + num + ' (ED de sentença, pedida por ' + autor + '):';
      P.linhas = ['- ' + num + ' → ' + (P.dono ? marcar(P.dono) : 'sem responsável') + ' (Embargos de Declaração), sem troca e sem pendência.'];
    }
  }
  if (!q.porNome[RC.norm(P.lista)]) return { erro: 'Sem coluna "' + P.lista + '" no quadro.' };
  return P;
};
// Executa. Retorna {erro} ou {plano, texto}. Nenhum destino gera compensação: quem estava com o cartão fica com um a menos.
RC.reclassificar = async function (cfg, pedido, log) {
  log = log || function () {};
  var q = await RC.lerQuadro(cfg);
  var P = RC.planoReclassificacao(q, pedido);
  if (P.erro) return { erro: P.erro };
  if (!q.sim) {
    var etqs = await RC.trello('GET', '/boards/' + q.board.id + '/labels', { limit: 1000, fields: 'name,color' });
    var tirar = RC.ETIQUETAS_DE_TIPO.concat(pedido.destino === 'edsentenca' ? ['Vinculado', 'Vinculado – fora da equipe'] : []).map(RC.norm);
    var idLabels = (P.card.labels || []).filter(function (l) { return tirar.indexOf(RC.norm(l.name)) < 0; }).map(function (l) { return l.id; });
    for (var nome of P.adicionar) idLabels.push(await RC.garantirEtiqueta(q.board.id, etqs, nome, RC.ETIQUETAS_TRELLO[nome]));
    // título, coluna, etiquetas e membro numa só chamada: o ciclo automático nunca vê o cartão sem dono numa coluna de tipo
    var membrosP = RC.membrosCom(q, P.card, P.membro), sistema = RC.idContaSistema(q.membros, cfg);
    if (sistema) {
      membrosP = membrosP.filter(function (x) { return x !== sistema; });
      if (P.sistema) membrosP.push(sistema);
    }
    var params = { name: P.num + (P.dono ? ' · ' + P.dono : ''), idLabels: idLabels.join(','), idMembers: membrosP.join(',') };
    var idLista = q.porNome[RC.norm(P.lista)].id;
    if (idLista !== P.card.idList) { params.idList = idLista; params.pos = 'bottom'; }
    await RC.trello('PUT', '/cards/' + P.card.id, params);
    await RC.pintarCapa(P.card.id, P.dono);
  }
  var texto = (q.sim ? RC.SIM : '') + [P.cabecalho].concat(P.nota ? [P.nota] : [], P.linhas).join('\n');
  await RC.trello('POST', '/cards/' + q.resumo.id + '/actions/comments', { text: texto });
  log(P.cabecalho);
  return { plano: P, texto: texto };
};

// v3.2.0: urgente posterior, devolução, complementar e compensação seguem a distribuição inicial do dia.
// Uma regra posterior que não diz quem recebe (ex.: só conferência de saneadores) não a substitui: dela valem
// apenas as ausências e quem confere.
RC.regraDosAvulsos = function (ultima, textos, equipe, outroDia) {
  if (!ultima) return ultima;
  var recebeUrgente = function (r) { return !!(r.restante.length || r.claims.urgente || r.cotas.some(function (q) { return q.tipo === 'urgente'; })); };
  var distribuiTipos = function (r) { return !!(r.restante.length || r.ordemClaims.length || r.cotas.length); };
  if (recebeUrgente(ultima)) return ultima;
  var lidas = [];
  (textos || []).forEach(function (t) { try { lidas.push(RC.lerRegra(t, equipe, { outroDia: !!outroDia })); } catch (e) { /* regra com erro não serve de base */ } });
  lidas.reverse();
  var base = lidas.find(recebeUrgente) || (distribuiTipos(ultima) ? null : lidas.find(distribuiTipos));
  if (!base) return ultima;
  var presente = function (p) { return !RC.estaAusente(ultima, p); };
  var uniao = function (a, b) { return a.concat(b.filter(function (x) { return a.indexOf(x) < 0; })); };
  base.restante = base.restante.filter(presente);
  base.cotas = base.cotas.filter(function (q) { return presente(q.pessoa); });
  base.ordemClaims = base.ordemClaims.filter(function (t) {
    base.claims[t] = base.claims[t].filter(presente);
    if (!base.claims[t].length) delete base.claims[t];
    return !!base.claims[t];
  });
  base.conferencia = (ultima.conferencia.length ? ultima.conferencia : base.conferencia).filter(function (x) { return presente(x.pessoa); });
  base.ausentes = uniao(ultima.ausentes, base.ausentes);
  base.ausentesHoje = uniao(ultima.ausentesHoje, base.ausentesHoje);
  base.citados = uniao(base.citados, ultima.citados);
  return base;
};

// ---------------------------------------------------------------- ciclo completo
RC.distribuirPelaRegra = async function (cfg, log, opts) {
  opts = opts || {};
  log = log || function () {};
  // Power-Up: opts.somente = ['regra'|'urgente'|'devolucao'|'complementar'|'compensacao'] limita as etapas; sem isso, faz tudo (como a extensão).
  var fazer = function (x) { return !opts.somente || opts.somente.indexOf(x) >= 0; };
  var sim = cfg.distSimulacao !== false;
  var P = sim ? RC.SIM : '';
  var equipe = cfg.equipe;
  var estagiarios = (cfg.estagiarios && cfg.estagiarios.length ? cfg.estagiarios : RC.ESTAGIARIOS_PADRAO)
    .map(function (n) { return RC.pessoaDaEquipe(n, equipe) || n; });
  var feito = [];

  var board = RC.boardIdDe(cfg.trelloBoard);
  if (!board) throw new Error('Informe o link do quadro do Trello nas opções.');
  var b = await RC.trello('GET', '/boards/' + board, { fields: 'id,name' });
  var listas = await RC.trello('GET', '/boards/' + b.id + '/lists', { filter: 'open', fields: 'name' });
  var porNome = {}; listas.forEach(function (l) { porNome[RC.norm(l.name)] = l; });
  if (!sim) await RC.migrarEtiquetas(b.id, log);
  var lResumo = porNome[RC.norm(RC.LISTA_RESUMO)];
  if (!lResumo) { log('Sem coluna "' + RC.LISTA_RESUMO + '".'); return null; }

  // RESUMO DO DIA de hoje; se não houver, o mais recente (para urgentes posteriores e devoluções fora do dia útil)
  var resumos = (await RC.trello('GET', '/lists/' + lResumo.id + '/cards', { fields: 'name' })).map(function (c) {
    var m = c.name.match(/RESUMO DO DIA\s*[–—-]\s*(\d{2}\/\d{2}\/\d{4})/i);
    return m ? { id: c.id, name: c.name, data: m[1], ts: RC.parseDataBR(m[1]) } : null;
  }).filter(Boolean).sort(function (x, y) { return y.ts - x.ts; });
  if (!resumos.length) { if (opts.manual) log('Nenhum cartão "RESUMO DO DIA" no Trello.'); return null; }
  var resumo = resumos.find(function (r) { return r.data === RC.hoje(); }) || resumos[0];
  var ehHoje = resumo.data === RC.hoje();

  async function comentarios(cardId) {
    var a = await RC.trello('GET', '/cards/' + cardId + '/actions', { filter: 'commentCard', limit: 100 });
    return a.slice().reverse();        // cronológico
  }
  var acoes = await comentarios(resumo.id);
  var nossos = function (a) {          // comentários desta automação no modo atual
    var t = a.data.text || '';
    return sim ? t.indexOf(RC.SIM) === 0 : (t.indexOf(RC.SIM) !== 0);
  };
  // pendências: RESUMOs anteriores (até 5) + este
  var textosPend = [];
  for (var r0 of resumos.slice(0, 6).reverse()) {
    var ac = r0.id === resumo.id ? acoes : await comentarios(r0.id);
    ac.filter(nossos).forEach(function (a) { textosPend.push(a.data.text); });
  }
  var pend = RC.lerPendencias(textosPend);

  // membros do quadro (para @)
  var membros = await RC.trello('GET', '/boards/' + b.id + '/members', { fields: 'username,fullName' });
  function userDe(nome) {
    var p = equipe.find(function (e) { return e.nome === nome; });
    var u = RC.norm((p && p.trello) || '').replace(/^@/, '');
    var m = membros.find(function (x) { return (u && RC.norm(x.username) === u) || RC.norm(x.fullName).split(' ')[0] === RC.norm(nome); });
    return m ? m.username : null;
  }
  function arroba(nome) { var u = userDe(nome); return (!sim && u) ? '@' + u : nome; }
  function pessoaDoAutor(ac) {
    var mc = ac.memberCreator || {};
    var p = equipe.find(function (e) { return e.trello && RC.norm(e.trello.replace(/^@/, '')) === RC.norm(mc.username || ''); });
    return p ? p.nome : RC.pessoaDaEquipe((mc.fullName || '').split(' ')[0], equipe);
  }
  async function comentar(texto) {
    await RC.trello('POST', '/cards/' + resumo.id + '/actions/comments', { text: P + texto });
    acoes.push({ date: new Date().toISOString(), data: { text: P + texto } });
  }

  // regra do dia
  var regraAc = null;
  for (var i = acoes.length - 1; i >= 0; i--) {
    if (RC.RE_REGRA.test(acoes[i].data.text || '')) { regraAc = acoes[i]; break; }
  }
  var depoisDaRegra = regraAc ? acoes.slice(acoes.indexOf(regraAc) + 1) : [];
  var regra = null, erroRegra = null, vezAnterior = null, regraDeOutroDia = false, acoesDaRegra = acoes;
  if (regraAc) { try { regra = RC.lerRegra(regraAc.data.text, equipe, { outroDia: !ehHoje }); } catch (e) { erroRegra = e.message; } }
  else {
    // sem regra neste RESUMO (ex.: à noite, com o RESUMO do dia seguinte já criado): usa a regra mais recente de um RESUMO anterior,
    // só para urgentes posteriores e devoluções (a distribuição inicial e a complementar exigem a regra do próprio dia)
    for (var ro of resumos) {
      if (ro.id === resumo.id) continue;
      var aco = await comentarios(ro.id);
      var rg = null;
      for (var j = aco.length - 1; j >= 0; j--) { if (RC.RE_REGRA.test(aco[j].data.text || '')) { rg = aco[j]; break; } }
      if (!rg) continue;
      try { regra = RC.lerRegra(rg.data.text, equipe, { outroDia: true }); regraDeOutroDia = true; acoesDaRegra = aco; } catch (e) { regra = null; }
      vezAnterior = RC.lerProximo(aco.filter(nossos).map(function (x) { return x.data.text; }));
      break;
    }
  }
  var autorRegra = regraAc && regraAc.memberCreator ? regraAc.memberCreator.username : '';

  if (regraAc && erroRegra && fazer('regra')) {
    var jaRespondeu = depoisDaRegra.some(function (a) { return nossos(a) && /regra não entendida/i.test(a.data.text || ''); });
    if (!jaRespondeu && ehHoje) {
      await comentar((sim || !autorRegra ? '' : '@' + autorRegra + ' ') + 'Regra não entendida: ' + erroRegra + '.\nNada foi distribuído. Corrija e comente de novo, no modelo:\n\n' + RC.MODELO_REGRA);
      feito.push('regra não entendida');
    }
    if (opts.manual) log('⚠ Regra não entendida: ' + erroRegra);
  } else if (!regraAc && opts.manual) log('Nenhum comentário começando com REGRA em "' + resumo.name + '". Modelo:\n' + RC.MODELO_REGRA);

  // cartões do quadro
  var cardsTodos = await RC.trello('GET', '/boards/' + b.id + '/cards', { filter: 'open', fields: 'name,desc,labels,pos,idList,idMembers' });
  var nomeLista = {}; listas.forEach(function (l) { nomeLista[l.id] = l.name; });
  // donos já atribuídos em simulação (lidos dos próprios comentários de simulação)
  var donoSim = {};
  if (sim) acoes.filter(nossos).forEach(function (a) {
    String(a.data.text).split('\n').forEach(function (l) {
      var m = l.match(/(\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4})\s*→\s*([A-ZÀ-Úa-zà-ú]+)/);
      if (m) donoSim[m[1]] = m[2];
    });
  });
  function numDe(nome) { return (String(nome).match(RC.NUM_RE) || [String(nome)])[0]; }
  function donoAtual(c) { return RC.donoDoTitulo(c.name) || donoSim[numDe(c.name)] || ''; }
  function filaSemDono() {
    var f = [];
    RC.COLS_DIST.forEach(function (col) {
      var l = porNome[RC.norm(col)]; if (!l) return;
      cardsTodos.filter(function (c) { return c.idList === l.id; }).sort(function (x, y) { return x.pos - y.pos; }).forEach(function (c) {
        if (donoAtual(c)) return;
        // cartão de rodada posterior a este RESUMO (ex.: rodada de amanhã feita à noite) nunca entra aqui
        var mr = (c.desc || '').match(/Rodada de (\d{2}\/\d{2}\/\d{4})/i);
        if (mr && RC.parseDataBR(mr[1]) > resumo.ts) return;
        var tipo = RC.tipoDoCartao(col, c.labels);
        f.push({ id: c.id, num: numDe(c.name), tipo: tipo, col: col, card: c, especial: RC.especialDoCartao(c, equipe, tipo) });
      });
    });
    return f;   // ordem dos blocos (RC.COLS_DIST) e, dentro de cada coluna, a posição
  }
  async function gravarDono(item, nome) {
    if (!sim) await RC.trello('PUT', '/cards/' + item.id, { name: item.num + ' · ' + nome });
    item.card.name = item.num + ' · ' + nome;
  }

  // "Nada a distribuir" também atende a regra: sem isso, ela era respondida de novo a cada ciclo de 2 minutos
  var jaDistribuiu = !!regraAc && depoisDaRegra.some(function (a) { return nossos(a) && /distribuição (aplicada|corrigida|que seria aplicada)|nada a distribuir:/i.test(a.data.text || ''); });
  var vez = RC.lerProximo(acoes.filter(nossos).map(function (a) { return a.data.text; })) || vezAnterior || RC.lerProximo(textosPend);
  var houveGravacao = false;

  // 1) distribuição inicial
  var jaRecusou = depoisDaRegra.some(function (a) { return nossos(a) && /regra não entendida/i.test(a.data.text || ''); });
  if (fazer('regra') && regra && !regraDeOutroDia && ehHoje && !jaDistribuiu && !jaRecusou) {
    var fila = filaSemDono(), nadaNaFila = false;
    if (!fila.length) {
      // a resposta só é registrada depois dos saneadores: se a janela fechar no meio, a regra segue pendente
      // e o ciclo automático da extensão termina o que faltou
      nadaNaFila = true;
      jaDistribuiu = true;
    } else {
      var d = null;
      try { d = RC.calcularDistribuicao(fila, regra, equipe.map(function (e) { return e.nome; }), RC.lerProximo(textosPend), pend); }
      catch (e) {
        await comentar((sim || !autorRegra ? '' : '@' + autorRegra + ' ') + 'Regra não entendida: ' + e.message + '.\nNada foi distribuído. Corrija e comente de novo, no modelo:\n\n' + RC.MODELO_REGRA);
        feito.push('regra incompleta'); d = null;
      }
      if (d) {
        log('Distribuindo ' + fila.length + ' cartão(ões)…');
        for (var c of fila) await gravarDono(c, d.dono[c.id]);
        houveGravacao = true;
        var tot = {}, porTipo = {};
        fila.forEach(function (c) {
          var p = d.dono[c.id]; tot[p] = (tot[p] || 0) + 1;
          porTipo[p] = porTipo[p] || {}; porTipo[p][c.tipo] = (porTipo[p][c.tipo] || 0) + 1;
        });
        var txt = [sim ? 'Distribuição que seria aplicada (simulação: nenhum cartão foi alterado)' : '@board Distribuição aplicada (' + (RC.ORIGEM || 'automática, pela extensão') + ')', '',
          'Regra (' + (regraAc.memberCreator ? regraAc.memberCreator.fullName : '') + '): ' + regraAc.data.text.replace(/@board/ig, '').replace(/\s*\n\s*/g, ' | ').trim(), '',
          'Totais (' + fila.length + '):'];
        Object.keys(tot).forEach(function (p) {
          txt.push('- ' + p + ': ' + tot[p] + ' (' + RC.TIPOS_DIST.filter(function (t) { return porTipo[p][t.tipo]; })
            .map(function (t) { return porTipo[p][t.tipo] + ' ' + t.plural; }).join(', ') + ')');
        });
        txt.push('', 'Compensações: ' + (d.compens.length ? '' : 'nenhuma.'));
        d.compens.forEach(function (x) { txt.push('- ' + x); });
        if (d.notas.length) { txt.push('', 'Observações:'); d.notas.forEach(function (x) { txt.push('- ' + x); }); }
        if (d.pendQuitadas.length || d.pendAnuladas.length || d.pendAbertas.length) {
          txt.push('', 'Pendências de dias anteriores:');
          d.pendQuitadas.forEach(function (p) { txt.push('- Pendência quitada: ' + RC.textoPend(p)); });
          d.pendAnuladas.forEach(function (p) { txt.push('- Pendência anulada (quem deve ou quem recebe não alterna hoje): ' + RC.textoPend(p)); });
          d.pendAbertas.forEach(function (p) { txt.push('- (segue valendo) ' + RC.textoPend(p)); });
        }
        pend = d.pendAbertas;
        txt.push('', 'Alternância em ordem alfabética, continuando de onde parou: começou por ' + (RC.grupoDaVez(regra)[RC.inicioDaVez(RC.grupoDaVez(regra), RC.lerProximo(textosPend))] || '—') + '.');
        txt.push('', 'Próximo na vez (urgentes fora do horário): ' + (d.proximo || '—'));
        if (sim) { txt.push('', 'Por processo:'); fila.forEach(function (c) { txt.push('- ' + c.num + ' → ' + d.dono[c.id]); }); }
        await comentar(txt.join('\n'));
        vez = d.proximo;
        feito.push((sim ? 'simulados ' : 'distribuídos ') + fila.length);
        jaDistribuiu = true;
      }
    }
    // v3.1.0: junto com a regra saem os saneadores com minuta pronta, entre quem está em conferência
    if (jaDistribuiu && porNome[RC.norm(RC.LISTA_SANEADORES)] && RC.grupoConferencia(regra).length) {
      try {
        log('Distribuindo os saneadores para conferência… não feche esta janela.');
        var san = await RC.distribuirSaneadores(cfg, null, log);
        if (san.erro) log('⚠ Saneadores: ' + san.erro);
        if (san.distribuidos) {
          acoes.push({ date: new Date().toISOString(), data: { text: san.texto } });
          san.distribuidos.forEach(function (x) { var cs = cardsTodos.find(function (c) { return c.id === x.id; }); if (cs && !sim) cs.name = x.num + ' · ' + x.nome; });
          feito.push('saneadores p/ conferência ' + san.distribuidos.length);
        }
      } catch (e) { log('⚠ Saneadores: ' + e.message); }
    }
    if (nadaNaFila) {
      await comentar('Nada a distribuir: todos os cartões das colunas de tipo já têm responsável.');
      feito.push('nada a distribuir');
    }
  }

  // daqui em diante (o que chega depois) vale a distribuição inicial do dia
  regra = RC.regraDosAvulsos(regra, acoesDaRegra.map(function (a) { return a.data.text || ''; }).filter(function (t) { return RC.RE_REGRA.test(t); }),
    equipe, !ehHoje || regraDeOutroDia);

  // 2) URGENTE POSTERIOR
  var etiquetas = null;
  async function idEtiqueta(nome) {
    if (!etiquetas) etiquetas = await RC.trello('GET', '/boards/' + b.id + '/labels', { fields: 'name', limit: 100 });
    var e = etiquetas.find(function (x) { return RC.norm(x.name) === RC.norm(nome); });
    return e ? e.id : null;
  }
  var lUrg = porNome[RC.norm('Urgentes')];
  if (fazer('urgente')) for (var k = 0; k < acoes.length; k++) {
    var a = acoes[k], t = a.data.text || '';
    if (!/^\s*(@board\s*)?urgentes?\s+posterior/i.test(t) || RC.RE_RESPOSTA_URG.test(t)) continue;   // ignora as próprias respostas
    var depois = acoes.slice(k + 1);
    for (var linha of t.split('\n')) {
      var mnum = linha.match(RC.NUM_RE); if (!mnum) continue;
      var num = mnum[0];
      if (/^0000000-00\./.test(num)) continue;   // número de exemplo do modelo
      if (depois.some(function (x) { return nossos(x) && (x.data.text || '').indexOf('Urgente posterior ' + num) >= 0; })) continue;
      if (!regra) {
        if (!depois.some(function (x) { return nossos(x) && /aguarda a regra/.test(x.data.text || '') && (x.data.text || '').indexOf(num) >= 0; })) {
          await comentar('Urgente posterior ' + num + ': aguarda a regra do dia (sem regra válida em "' + resumo.name + '" não dá para saber quem está na vez).');
        }
        continue;
      }
      // anotação opcional: vinculado / ED / pedido
      var esp = null, mv;
      if ((mv = linha.match(/vinculad[oa]\s*:?\s*([A-Za-zÀ-ú]+)/i))) esp = { tipo: 'vinc', alvo: RC.pessoaDaEquipe(mv[1], equipe), info: 'vinculado informado por ' + (pessoaDoAutor(a) || 'quem pediu') };
      else if (RC.COMPENSAR_PEDIDOS && ((mv = linha.match(/(?:ED|embargos)[^:]*:\s*([A-Za-zÀ-ú]+)/i)) || (mv = linha.match(/pedido\s*:?\s*([A-Za-zÀ-ú]+)/i)))) esp = { tipo: 'pedido', alvo: RC.pessoaDaEquipe(mv[1], equipe), info: 'ED/pedido informado por ' + (pessoaDoAutor(a) || 'quem pediu') };
      var marca = esp;                                   // anotação vira etiqueta/descrição do cartão novo
      if (esp && esp.tipo === 'vinc' && !RC.COMPENSAR_VINCULADOS) esp = null;   // v2.8.0: não direciona; segue a vez
      var existente = cardsTodos.find(function (c) { return numDe(c.name) === num; });
      if (existente && donoAtual(existente) && depois.some(function (x) { return (x.data.text || '').indexOf(num) >= 0; })) continue;   // já atendido (ex.: pelo Claude)
      if (existente && donoAtual(existente)) {
        await comentar('Urgente posterior ' + num + ' → já tem responsável: ' + donoAtual(existente) + ' (coluna ' + nomeLista[existente.idList] + '). Nada alterado.');
        continue;
      }
      var item;
      if (existente) {
        var tp = RC.tipoDoCartao(nomeLista[existente.idList], existente.labels) || 'urgente';
        item = { id: existente.id, num: num, tipo: tp, card: existente, especial: esp || RC.especialDoCartao(existente, equipe, tp) };
      } else {
        var novo = { id: 'sim-' + num, name: num, desc: '', labels: [], pos: 1e15, idList: lUrg ? lUrg.id : null };
        if (!sim) {
          if (!lUrg) { await comentar('Urgente posterior ' + num + ': não achei a coluna Urgentes.'); continue; }
          var labs = [await idEtiqueta('Urgente')];
          if (marca && marca.tipo === 'vinc') labs.push(await idEtiqueta('Vinculado'));
          if (marca && marca.tipo === 'pedido') labs.push(await idEtiqueta('Pedido s/ decisão anterior'));
          var desc = ['Criado pela extensão a partir do pedido de ' + ((a.memberCreator && a.memberCreator.fullName) || 'alguém') + ' no RESUMO DO DIA em ' + new Date(a.date).toLocaleString('pt-BR') + '.',
            'Capa do Projudi não lida – conferir lembretes (vínculo, impedimento/suspeição).'];
          if (marca && marca.alvo) desc.push((marca.tipo === 'vinc' ? '**Vinculado a:** ' : '**Quem decidiu antes (sugestão):** ') + marca.alvo + ' (' + marca.info + ') – compensar pelo comando COMPENSAÇÃO no RESUMO, se for o caso.');
          novo = await RC.trello('POST', '/cards', { idList: lUrg.id, name: num, pos: 'bottom', desc: desc.join('\n'), idLabels: labs.filter(Boolean).join(',') });
          novo.labels = []; cardsTodos.push(novo);
        }
        item = { id: novo.id, num: num, tipo: 'urgente', card: novo, especial: esp };
      }
      var ctx = { regra: regra, vez: vez, pend: pend };
      var at = RC.atribuirUm(item, ctx);
      if (!at.dono) { await comentar('Urgente posterior ' + num + ': ' + at.nota + '. Nada distribuído.'); continue; }
      await gravarDono(item, at.dono); houveGravacao = true;
      vez = ctx.vez;
      var linhas2 = ['Urgente posterior ' + num + ' → ' + arroba(at.dono) + (existente ? '' : (sim ? ' (o cartão seria criado em Urgentes)' : ' (cartão criado em Urgentes)')) + (at.nota ? ' – ' + at.nota : '') + '.'];
      if (at.abre) linhas2.push('Pendência aberta: ' + RC.textoPend(at.abre) + '.');
      if (at.quita) linhas2.push('Pendência quitada: ' + RC.textoPend(at.quita) + '.');
      linhas2.push('Próximo na vez: ' + (vez || '—'));
      await comentar(linhas2.join('\n'));
      feito.push('urgente ' + num + ' → ' + at.dono);
    }
  }

  // 3) devolução pelo estagiário
  if (fazer('devolucao')) for (var k2 = 0; k2 < acoes.length; k2++) {
    var a2 = acoes[k2], t2 = a2.data.text || '';
    var md = t2.match(/devolv\w*\s+(?:o\s+)?(?:processo\s+)?(\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4})\s+para\s+redistribui/i);
    if (!md || t2.indexOf(RC.SIM) === 0) continue;
    var numD = md[1];
    var depois2 = acoes.slice(k2 + 1);
    if (depois2.some(function (x) { return nossos(x) && (x.data.text || '').indexOf('Devolução ' + numD) >= 0; })) continue;
    var autor = pessoaDoAutor(a2);
    var cardD = cardsTodos.find(function (c) { return numDe(c.name) === numD; });
    var userAutor = a2.memberCreator && a2.memberCreator.username;
    var recusa = function (motivo) { return comentar('Devolução ' + numD + ' não feita: ' + motivo + (sim || !userAutor ? '' : ' @' + userAutor)); };
    if (!autor || estagiarios.indexOf(autor) < 0) { await recusa('só os estagiários (' + estagiarios.join(', ') + ') podem devolver os próprios processos; para os demais, vale a troca combinada.'); continue; }
    if (!cardD) { await recusa('não achei o cartão desse processo no quadro.'); continue; }
    var colD = nomeLista[cardD.idList];
    if (RC.COLS_DIST.map(RC.norm).indexOf(RC.norm(colD)) < 0) { await recusa('o cartão está na coluna "' + colD + '" (só vale para colunas de tipo).'); continue; }
    if (cardD && RC.norm(donoAtual(cardD)) !== RC.norm(autor) && depois2.some(function (x) { return (x.data.text || '').indexOf(numD) >= 0; })) continue;   // já redistribuído (ex.: pelo Claude)
    if (RC.norm(donoAtual(cardD)) !== RC.norm(autor)) { await recusa('o cartão não é seu (está com ' + (donoAtual(cardD) || 'ninguém') + ').'); continue; }
    if (!regra) { await recusa('não há regra válida em "' + resumo.name + '" para saber quem está na vez.'); continue; }
    var g = regra.restante.length ? regra.restante : RC.grupoDaVez(regra);
    var cand = g.filter(function (p) { return estagiarios.indexOf(p) < 0 && !RC.estaAusente(regra, p); });
    if (!cand.length) { await recusa('a regra do dia não tem alternância para redistribuir; o distribuidor precisa indicar.'); continue; }
    var iv = RC.inicioDaVez(g, vez), novoDono = null;
    for (var s = 0; s < g.length; s++) { var pc = g[(iv + s) % g.length]; if (cand.indexOf(pc) >= 0) { novoDono = pc; iv = (iv + s) % g.length; break; } }
    var itemD = { id: cardD.id, num: numD, card: cardD };
    await gravarDono(itemD, novoDono); houveGravacao = true;
    if (RC.chaveGrupo(g) === RC.chaveGrupo(RC.grupoDaVez(regra))) vez = g[(iv + 1) % g.length];
    if (!sim) await RC.trello('POST', '/cards/' + cardD.id + '/actions/comments', { text: 'Devolvido por ' + autor + ' para redistribuição → ' + novoDono });
    await comentar('Devolução ' + numD + ' (estagiário ' + autor + ') → ' + arroba(novoDono) + '. Sem compensação.\nPróximo na vez: ' + (vez || '—') + (sim ? '\n- ' + numD + ' → ' + novoDono : ''));
    feito.push('devolução ' + numD + ' → ' + novoDono);
  }

  // 4) distribuição complementar (cartões novos sem dono depois da distribuição do dia)
  // só no RESUMO mais recente: se já existe RESUMO de um dia seguinte, não há complementar no anterior
  if (fazer('complementar') && regra && !regraDeOutroDia && ehHoje && jaDistribuiu && resumo.id === resumos[0].id) {
    var resto = filaSemDono();
    if (resto.length) {
      var ctx2 = { regra: regra, vez: vez, pend: pend }, linhas3 = [], abertas = [], quitadas = [];
      for (var it2 of resto) {
        var at2 = RC.atribuirUm(it2, ctx2);
        if (!at2.dono) { linhas3.push('- ' + it2.num + ': ' + at2.nota + ' – não distribuído'); continue; }
        await gravarDono(it2, at2.dono); houveGravacao = true;
        linhas3.push('- ' + it2.num + ' → ' + arroba(at2.dono) + ' (' + RC.infoTipo(it2.tipo).plural + (at2.nota ? '; ' + at2.nota : '') + ')');
        if (at2.abre) abertas.push(at2.abre); if (at2.quita) quitadas.push(at2.quita);
      }
      vez = ctx2.vez;
      var txt3 = ['Distribuição complementar (cartões que entraram depois da distribuição do dia):'].concat(linhas3);
      abertas.forEach(function (p) { txt3.push('Pendência aberta: ' + RC.textoPend(p) + '.'); });
      quitadas.forEach(function (p) { txt3.push('Pendência quitada: ' + RC.textoPend(p) + '.'); });
      txt3.push('Próximo na vez: ' + (vez || '—'));
      await comentar(txt3.join('\n'));
      feito.push('complementar ' + resto.length);
    }
  }

  // 5) v2.8.0: COMPENSAÇÃO pedida no RESUMO por quem está com o cartão
  var listaOk = RC.COLS_DIST.concat([RC.LISTA_MINUTANDO, RC.LISTA_SANEADORES]).map(RC.norm);
  var jaCompensados = {};      // números já envolvidos numa compensação automática (não entram de novo como troca)
  textosPend.concat(acoes.filter(nossos).map(function (x) { return x.data.text || ''; })).forEach(function (t) {
    if (!/compensação feita/i.test(t)) return;
    (String(t).match(new RegExp(RC.NUM_RE.source, 'g')) || []).forEach(function (n) { jaCompensados[n] = 1; });
  });
  function idMembro(nome) {
    var u = userDe(nome); if (!u) return null;
    var m = membros.find(function (x) { return x.username === u; }); return m ? m.id : null;
  }
  async function ajustarCartao(card, nome) {      // membro (só o novo assessor da equipe) e capa normal na cor dele
    if (sim) return;
    var idsEquipe = equipe.map(function (e) { return idMembro(e.nome); }).filter(Boolean);
    var novoId = idMembro(nome);
    var ids = (card.idMembers || []).filter(function (x) { return idsEquipe.indexOf(x) < 0; });
    if (novoId) ids.push(novoId);
    try { await RC.trello('PUT', '/cards/' + card.id, { idMembers: ids.join(',') }); card.idMembers = ids; } catch (e) { log('⚠ membro de ' + card.name + ': ' + e.message); }
    var cor = RC.COR_CAPA[nome];
    if (cor) { try { await RC.trello('PUT', '/cards/' + card.id, { cover: { color: cor, size: 'normal' } }, true); } catch (e) { /* capa é opcional */ } }
  }
  if (fazer('compensacao')) for (var k3 = 0; k3 < acoes.length; k3++) {
    var a3 = acoes[k3], t3 = a3.data.text || '';
    if (t3.indexOf(RC.SIM) === 0) continue;
    var depois3 = acoes.slice(k3 + 1);
    for (var linhaC of t3.split('\n')) {
      var cmd = RC.lerComandoCompensacao(linhaC, equipe);
      if (!cmd || /^0000000-00\./.test(cmd.num)) continue;
      var numC = cmd.num;
      if (depois3.some(function (x) { return nossos(x) && (x.data.text || '').indexOf('feita – ' + numC) >= 0; })) continue;   // já respondido ("Compensação feita – <n>" / "não feita – <n>")
      var userA = a3.memberCreator && a3.memberCreator.username;
      var recusaC = function (motivo) { return comentar('Compensação não feita – ' + numC + ': ' + motivo + (sim || !userA ? '' : ' @' + userA) + '\nModelo: ' + RC.MODELO_COMPENSACAO); };
      if (cmd.erro) { await recusaC(cmd.erro + '.'); continue; }
      var autorC = pessoaDoAutor(a3), V = cmd.alvo;
      var cardP = cardsTodos.find(function (c) { return numDe(c.name) === numC; });
      if (!cardP) { await recusaC('não achei o cartão desse processo no quadro.'); continue; }
      var colP = nomeLista[cardP.idList] || '';
      if (listaOk.indexOf(RC.norm(colP)) < 0) { await recusaC('o cartão está na coluna "' + colP + '" (vale para as colunas de tipo e para "' + RC.LISTA_MINUTANDO + '").'); continue; }
      var donoP = RC.pessoaDaEquipe(donoAtual(cardP), equipe) || donoAtual(cardP);
      if (!autorC || RC.norm(donoP) !== RC.norm(autorC)) { await recusaC('só quem está com o cartão pode pedir a compensação (o cartão está com ' + (donoP || 'ninguém') + ').'); continue; }
      if (RC.norm(V) === RC.norm(autorC)) { await recusaC('o assessor indicado é você mesmo.'); continue; }
      if (cmd.motivo === RC.MOTIVO_ED_SENTENCA) {     // v3.2.1: mesmo efeito do botão "Reclassificar", sem compensação
        var rEd = await RC.reclassificar(cfg, { cardId: cardP.id, destino: 'edsentenca', autor: autorC, distribuidor: false, sentenciante: V, peloComentario: true, arroba: arroba }, log);
        if (rEd.erro) { await recusaC(rEd.erro); continue; }
        if (!sim) {     // atualiza a leitura em memória para os comandos seguintes do mesmo ciclo
          cardP.name = numC + (rEd.plano.dono ? ' · ' + rEd.plano.dono : '');
          var lEd = porNome[RC.norm(rEd.plano.lista)]; if (lEd) cardP.idList = lEd.id;
        }
        jaCompensados[numC] = 1;
        feito.push('ED de sentença ' + numC + ' → ' + (rEd.plano.dono || 'sem responsável') + ' (sem compensação)');
        continue;
      }
      if (RC.estaDeFerias(regra, V)) { await recusaC(RC.msgFerias(V)); continue; }
      var tipoP = RC.tipoDoPedido(colP, cardP.labels);
      if (!tipoP) { await recusaC('não consegui saber o tipo do processo pela coluna nem pela etiqueta.'); continue; }
      var urgenteP = tipoP === 'urgente' || RC.norm(colP) === 'urgentes' || RC.temEtiqueta(cardP, ['Urgente']);
      if (urgenteP && RC.ausenteHoje(regra, V)) { await recusaC(RC.msgFerias(V)); continue; }
      var cands = RC.candidatosTroca(porNome, cardsTodos, equipe, donoAtual, jaCompensados);
      var foraDivisao = !!regra && !RC.entrouNaDivisao(regra, V, tipoP);     // v3.2.2: sem troca e sem pendência
      var esc = foraDivisao ? null : RC.escolherTroca(cands, tipoP, V, cardP.id);
      var itemP = { id: cardP.id, num: numC, card: cardP };
      await gravarDono(itemP, V); await ajustarCartao(cardP, V); houveGravacao = true;
      jaCompensados[numC] = 1;
      var info = { singular: RC.nomeTipo(tipoP), plural: RC.nomeTipo(tipoP, true) }, linhasC;
      var alterna = tipoP === 'saneador' ? RC.naConferencia(regra, V) : (regra ? RC.naAlternancia(regra, V, tipoP) : false);
      if (esc) {
        await gravarDono(esc.cand, autorC); await ajustarCartao(esc.cand.card, autorC);
        jaCompensados[esc.cand.num] = 1;
        var tipoT = RC.nomeTipo(esc.cand.tipo);
        if (!sim) {
          await RC.trello('POST', '/cards/' + cardP.id + '/actions/comments', { text: 'COMPENSAÇÃO: com ' + esc.cand.num + ' – motivo: ' + cmd.motivo + '\n(automática, pedida por ' + autorC + ' no RESUMO: ' + numC + ' → ' + V + '; em troca ' + esc.cand.num + ' → ' + autorC + ')' });
          await RC.trello('POST', '/cards/' + esc.cand.id + '/actions/comments', { text: 'COMPENSAÇÃO: com ' + numC + ' – motivo: ' + cmd.motivo + '\n(automática: este cartão passou de ' + V + ' para ' + autorC + ' em troca do ' + numC + ', que foi para ' + V + ')' });
        }
        linhasC = ['Compensação feita – ' + numC + ' (' + cmd.motivo + ', pedida por ' + autorC + '):',
          '- ' + numC + ' → ' + arroba(V) + ' (' + info.singular + ')',
          '- em troca: ' + esc.cand.num + ' → ' + arroba(autorC) + ' (' + tipoT + ') – ' + (esc.via === 'mesmo tipo' ? 'cartão mais recente de ' + V + ' do mesmo tipo' : 'sem ' + info.singular + ' de ' + V + ' para trocar: decisão ↔ cumprimento')];
      } else if (regra && !alterna) {   // v2.9.0: fora da alternância → vai sem pendência
        var porque = RC.ausenteHoje(regra, V) ? ' está ausente hoje' : foraDivisao ? ' não entrou na divisão de hoje' : ' está fora da alternância de ' + info.plural + ' hoje';
        if (!sim) await RC.trello('POST', '/cards/' + cardP.id + '/actions/comments', { text: 'COMPENSAÇÃO pedida por ' + autorC + ' – motivo: ' + cmd.motivo + '. Cartão passou para ' + V + '. Sem troca e sem pendência (' + V + porque + ').' });
        linhasC = ['Compensação feita – ' + numC + ' (' + cmd.motivo + ', pedida por ' + autorC + '):',
          '- ' + numC + ' → ' + arroba(V) + ' (' + info.singular + ')',
          foraDivisao ? '- Sem troca: quem não entrou na divisão do dia não devolve cartão.'
            : '- ' + V + ' não tem ' + (tipoP === 'decisao' || tipoP === 'cumprimento' ? 'decisão nem cumprimento' : info.singular) + ' para trocar (fora das colunas de fase).',
          'Sem pendência: ' + V + porque + '.'];
      } else {
        var pnova = { v: V, tipo: tipoP, b: autorC };
        pend.push(pnova);
        if (!sim) await RC.trello('POST', '/cards/' + cardP.id + '/actions/comments', { text: 'COMPENSAÇÃO pedida por ' + autorC + ' – motivo: ' + cmd.motivo + '. Cartão passou para ' + V + '. Sem cartão de ' + V + ' para trocar: pendência "' + RC.textoPend(pnova) + '".' });
        linhasC = ['Compensação feita – ' + numC + ' (' + cmd.motivo + ', pedida por ' + autorC + '):',
          '- ' + numC + ' → ' + arroba(V) + ' (' + info.singular + ')',
          '- ' + V + ' não tem ' + (tipoP === 'decisao' || tipoP === 'cumprimento' ? 'decisão nem cumprimento' : info.singular) + ' para trocar (fora das colunas de fase).',
          'Pendência aberta: ' + RC.textoPend(pnova) + '.'];
      }
      if (RC.ausenteHoje(regra, V)) linhasC.push(RC.avisoAusenteHoje(V));
      await comentar(linhasC.join('\n'));
      feito.push('compensação ' + numC + ' → ' + V + (esc ? ' ↔ ' + esc.cand.num + ' → ' + autorC : (linhasC.some(function (l) { return /^Pendência aberta/.test(l); }) ? ' (pendência)' : ' (sem troca)')));
    }
  }

  if (houveGravacao && !sim && !opts.semCores) { try { await RC.aplicarCoresMembros(cfg, log); } catch (e) { log('⚠ Cores e membros: ' + e.message); } }
  if (feito.length) log((sim ? 'Simulação: ' : '') + feito.join(' · '));
  return feito.length ? (sim ? 'simulação – ' : '') + feito.join(' · ') : null;
};
