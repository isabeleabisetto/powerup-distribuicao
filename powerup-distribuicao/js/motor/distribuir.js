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
RC.MODELO_REGRA = '@board REGRA\nGustavo: iniciais\nAline: 8 decisões, homologações, extinções\nRestante: Jessica, Lilian\nMaicon: sentença\nAusentes:';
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
RC.lerRegra = function (texto, equipe) {
  function pessoa(nome) {
    var p = RC.pessoaDaEquipe(nome, equipe);
    if (!p) throw new Error('nome não reconhecido: "' + String(nome).trim() + '"');
    return p;
  }
  function nomes(s) { return String(s).split(/,|\s+e\s+|\//).map(function (x) { return x.trim(); }).filter(Boolean).map(pessoa); }
  var r = { cotas: [], claims: {}, ordemClaims: [], restante: [], ausentes: [], citados: [] };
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
    var ps = nomes(m[1]);
    ps.forEach(citar);
    if (!resto) return;
    resto.split(/,|;|\s+e\s+|\//).map(function (x) { return x.trim(); }).filter(Boolean).forEach(function (item) {
      var it = RC.norm(item).replace(/\b(cada|cada uma?|para cada)\b/g, ' ')
        .replace(/^(o\s+)?restante\s+(de|do|da|dos|das)\s+/, '').replace(/^(todas?|todos?)\s+(as|os)?\s*/, '').trim();
      if (!it) return;
      if (/^senten/.test(it)) return;                                   // "sentença (de mérito)": coluna que o Maicon escolhe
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
  if (!r.cotas.length && !r.ordemClaims.length && !r.restante.length) throw new Error('a regra não indica ninguém');
  // v2.6: quem alterna fica sempre em ordem alfabética (a ordem escrita na regra não importa)
  r.restante.sort(RC.alfa);
  r.ordemClaims.forEach(function (t) { if (r.claims[t].length > 1) r.claims[t].sort(RC.alfa); });
  return r;
};
RC.alfa = function (a, b) { return RC.norm(a).localeCompare(RC.norm(b)); };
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

// ---------------------------------------------------------------- distribuição inicial
// fila: [{id, num, tipo, especial}] na ordem da fila. equipeNomes: nomes da equipe (para "fora da distribuição").
RC.calcularDistribuicao = function (fila, regra, equipeNomes, vezAnterior, pendencias) {
  var dono = {}, notas = [], compens = [], cont = {}, fixos = {};
  var gvK = RC.chaveGrupo(RC.grupoDaVez(regra));
  var gvL = RC.grupoDaVez(regra);
  if (gvL.length) cont[gvK] = RC.inicioDaVez(gvL, vezAnterior);   // continua de onde parou no dia anterior
  // pendências: anula as de quem não alterna hoje naquele tipo; as demais são quitadas na alternância
  var pend = [], anuladas = [], quitadas = [];
  (pendencias || []).forEach(function (p) {
    var g = RC.grupoDoTipo(regra, p.tipo) || [];
    var dentro = function (n) { return g.some(function (x) { return RC.norm(x) === RC.norm(n); }) && regra.ausentes.indexOf(n) < 0; };
    if (dentro(p.v) && dentro(p.b)) pend.push({ v: g.find(function (x) { return RC.norm(x) === RC.norm(p.v); }), tipo: p.tipo, b: g.find(function (x) { return RC.norm(x) === RC.norm(p.b); }) });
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
      if (regra.ausentes.indexOf(V) >= 0) { notas.push(c.num + ': ' + V + ' ausente – ficou com ' + B); return; }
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
  return { dono: dono, compens: compens, notas: notas, proximo: proximo, pendAbertas: pend, pendQuitadas: quitadas, pendAnuladas: anuladas };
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
  var especialValido = esp && (esp.tipo === 'vinc' || esp.tipo === 'pedido') && V && regra.ausentes.indexOf(V) < 0;
  if (esp && esp.tipo === 'fora') out.nota = 'vinculado fora da equipe – segue a vez';
  else if (esp && (esp.tipo === 'vinc' || esp.tipo === 'pedido') && !V) out.nota = (esp.tipo === 'vinc' ? 'vínculo' : 'autor anterior') + ' não identificado – segue a vez';
  else if (esp && V && regra.ausentes.indexOf(V) >= 0) out.nota = V + ' ausente – segue a vez';
  if (!especialValido) {
    // comum: se quem está na vez deve 1 deste tipo a alguém, quita a pendência
    var p = grupo ? ctx.pend.find(function (x) { return x.v === B && x.tipo === c.tipo; }) : null;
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
RC.MOTIVOS_COMPENSACAO = [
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
  if (!mot) return { num: num, erro: 'motivo não reconhecido (use vinculado, ED, reconsideração, retratação ou ajuste de saneador)' };
  if (!alvo) return { num: num, erro: 'não reconheci o assessor (escreva o nome no fim, ex.: "minutada por Lilian")' };
  return { num: num, motivo: mot.nome, alvo: alvo };
};
// Tipo do cartão do pedido: pela coluna, se estiver numa coluna de tipo; senão (ex.: "Minutando"), pela etiqueta.
RC.tipoDoPedido = function (col, labels) {
  if (RC.COLS_DIST.map(RC.norm).indexOf(RC.norm(col)) >= 0) return RC.tipoDoCartao(col, labels);
  var nomes = (labels || []).map(function (l) { return l.name || ''; });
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
  var regra = null, erroRegra = null, vezAnterior = null, regraDeOutroDia = false;
  if (regraAc) { try { regra = RC.lerRegra(regraAc.data.text, equipe); } catch (e) { erroRegra = e.message; } }
  else {
    // sem regra neste RESUMO (ex.: à noite, com o RESUMO do dia seguinte já criado): usa a regra mais recente de um RESUMO anterior,
    // só para urgentes posteriores e devoluções (a distribuição inicial e a complementar exigem a regra do próprio dia)
    for (var ro of resumos) {
      if (ro.id === resumo.id) continue;
      var aco = await comentarios(ro.id);
      var rg = null;
      for (var j = aco.length - 1; j >= 0; j--) { if (RC.RE_REGRA.test(aco[j].data.text || '')) { rg = aco[j]; break; } }
      if (!rg) continue;
      try { regra = RC.lerRegra(rg.data.text, equipe); regraDeOutroDia = true; } catch (e) { regra = null; }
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

  var jaDistribuiu = !!regraAc && depoisDaRegra.some(function (a) { return nossos(a) && /distribuição (aplicada|corrigida|que seria aplicada)/i.test(a.data.text || ''); });
  var vez = RC.lerProximo(acoes.filter(nossos).map(function (a) { return a.data.text; })) || vezAnterior || RC.lerProximo(textosPend);
  var houveGravacao = false;

  // 1) distribuição inicial
  var jaRecusou = depoisDaRegra.some(function (a) { return nossos(a) && /regra não entendida/i.test(a.data.text || ''); });
  if (fazer('regra') && regra && !regraDeOutroDia && ehHoje && !jaDistribuiu && !jaRecusou) {
    var fila = filaSemDono();
    if (!fila.length) {
      await comentar('Nada a distribuir: todos os cartões das colunas de tipo já têm responsável.');
      feito.push('nada a distribuir');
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
  }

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
    var cand = g.filter(function (p) { return estagiarios.indexOf(p) < 0 && regra.ausentes.indexOf(p) < 0; });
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
  var listaOk = RC.COLS_DIST.concat([RC.LISTA_MINUTANDO]).map(RC.norm);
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
      if (regra && regra.ausentes.indexOf(V) >= 0) { await recusaC(V + ' está em "Ausentes" na regra do dia – combine à mão com quem distribui.'); continue; }
      var tipoP = RC.tipoDoPedido(colP, cardP.labels);
      if (!tipoP) { await recusaC('não consegui saber o tipo do processo pela coluna nem pela etiqueta.'); continue; }
      // candidatos à troca: cartões das colunas de tipo
      var cands = [];
      RC.COLS_DIST.forEach(function (col) {
        var l = porNome[RC.norm(col)]; if (!l) return;
        cardsTodos.filter(function (c) { return c.idList === l.id; }).forEach(function (c) {
          var bloq = (c.labels || []).some(function (lb) { return /^(vinculado|pedido)/.test(RC.norm(lb.name || '')); }) || !!jaCompensados[numDe(c.name)];
          cands.push({ id: c.id, num: numDe(c.name), tipo: RC.tipoDoCartao(col, c.labels), dono: RC.pessoaDaEquipe(donoAtual(c), equipe) || donoAtual(c), pos: c.pos, card: c, bloqueado: bloq });
        });
      });
      var esc = RC.escolherTroca(cands, tipoP, V, cardP.id);
      var itemP = { id: cardP.id, num: numC, card: cardP };
      await gravarDono(itemP, V); await ajustarCartao(cardP, V); houveGravacao = true;
      jaCompensados[numC] = 1;
      var info = RC.infoTipo(tipoP), linhasC;
      if (esc) {
        await gravarDono(esc.cand, autorC); await ajustarCartao(esc.cand.card, autorC);
        jaCompensados[esc.cand.num] = 1;
        var tipoT = RC.infoTipo(esc.cand.tipo).singular;
        if (!sim) {
          await RC.trello('POST', '/cards/' + cardP.id + '/actions/comments', { text: 'COMPENSAÇÃO: com ' + esc.cand.num + ' – motivo: ' + cmd.motivo + '\n(automática, pedida por ' + autorC + ' no RESUMO: ' + numC + ' → ' + V + '; em troca ' + esc.cand.num + ' → ' + autorC + ')' });
          await RC.trello('POST', '/cards/' + esc.cand.id + '/actions/comments', { text: 'COMPENSAÇÃO: com ' + numC + ' – motivo: ' + cmd.motivo + '\n(automática: este cartão passou de ' + V + ' para ' + autorC + ' em troca do ' + numC + ', que foi para ' + V + ')' });
        }
        linhasC = ['Compensação feita – ' + numC + ' (' + cmd.motivo + ', pedida por ' + autorC + '):',
          '- ' + numC + ' → ' + arroba(V) + ' (' + info.singular + ')',
          '- em troca: ' + esc.cand.num + ' → ' + arroba(autorC) + ' (' + tipoT + ') – ' + (esc.via === 'mesmo tipo' ? 'cartão mais recente de ' + V + ' do mesmo tipo' : 'sem ' + info.singular + ' de ' + V + ' para trocar: decisão ↔ cumprimento')];
      } else {
        var pnova = { v: V, tipo: tipoP, b: autorC };
        pend.push(pnova);
        if (!sim) await RC.trello('POST', '/cards/' + cardP.id + '/actions/comments', { text: 'COMPENSAÇÃO pedida por ' + autorC + ' – motivo: ' + cmd.motivo + '. Cartão passou para ' + V + '. Sem cartão de ' + V + ' para trocar: pendência "' + RC.textoPend(pnova) + '".' });
        linhasC = ['Compensação feita – ' + numC + ' (' + cmd.motivo + ', pedida por ' + autorC + '):',
          '- ' + numC + ' → ' + arroba(V) + ' (' + info.singular + ')',
          '- ' + V + ' não tem ' + (tipoP === 'decisao' || tipoP === 'cumprimento' ? 'decisão nem cumprimento' : info.singular) + ' para trocar (fora das colunas de fase).',
          'Pendência aberta: ' + RC.textoPend(pnova) + '.'];
      }
      await comentar(linhasC.join('\n'));
      feito.push('compensação ' + numC + ' → ' + V + (esc ? ' ↔ ' + esc.cand.num + ' → ' + autorC : ' (pendência)'));
    }
  }

  if (houveGravacao && !sim && !opts.semCores) { try { await RC.aplicarCoresMembros(cfg, log); } catch (e) { log('⚠ Cores e membros: ' + e.message); } }
  if (feito.length) log((sim ? 'Simulação: ' : '') + feito.join(' · '));
  return feito.length ? (sim ? 'simulação – ' : '') + feito.join(' · ') : null;
};
