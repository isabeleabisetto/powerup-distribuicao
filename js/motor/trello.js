// Cópia do trello.js da extensão v2.8.1. Ajuste para o Power-Up: RC.ID_CONTA_AUTOMACAO em lerCompensacoes.
// RC.trello é redefinido em ../api.js (chamada direta à API com a autorização de quem clicou).
// Envio ao Trello (as chamadas passam pelo background, que guarda chave e token).
var RC = (typeof RC !== 'undefined' && RC) || {};

RC.trello = function (method, path, params, json) {
  return new Promise(function (resolve, reject) {
    chrome.runtime.sendMessage({ tipo: 'trello', method: method, path: path, params: params || {}, json: !!json }, function (r) {
      if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
      if (r && r.ok) resolve(r.data); else reject(new Error(r ? r.erro : 'sem resposta do Trello'));
    });
  });
};

RC.garantirEtiqueta = async function (idBoard, existentes, nome, cor) {
  var x = existentes.find(function (l) { return RC.norm(l.name) === RC.norm(nome); });
  if (x) return x.id;
  try { x = await RC.trello('POST', '/labels', { name: nome, color: cor, idBoard: idBoard }); }
  catch (e) { x = await RC.trello('POST', '/labels', { name: nome, color: 'null', idBoard: idBoard }); }
  return x.id;
};

RC.enviarTrello = async function (res, cfg, log) {
  var board = RC.boardIdDe(cfg.trelloBoard);
  if (!board) throw new Error('Informe o link do quadro do Trello nas opções.');
  var b = await RC.trello('GET', '/boards/' + board, { fields: 'id,name' });
  var idBoard = b.id;
  log('Trello: quadro "' + b.name + '"');

  var listas = await RC.trello('GET', '/boards/' + idBoard + '/lists', { filter: 'open', fields: 'name' });
  var L = {};
  for (var n of RC.LISTAS_TRELLO) {
    var l = listas.find(function (x) { return RC.norm(x.name) === RC.norm(n); });
    if (!l) l = await RC.trello('POST', '/lists', { name: n, idBoard: idBoard, pos: 'bottom' });
    L[n] = l.id;
  }

  await RC.migrarEtiquetas(idBoard, log);   // antes de garantir as etiquetas, para não duplicar as renomeadas
  var etqs = await RC.trello('GET', '/boards/' + idBoard + '/labels', { limit: 1000, fields: 'name,color' });
  var E = {};
  for (var nome in RC.ETIQUETAS_TRELLO) E[nome] = await RC.garantirEtiqueta(idBoard, etqs, nome, RC.ETIQUETAS_TRELLO[nome]);

  // Cartões abertos fora de "Minuta inserida" = processo já em andamento (não duplica).
  // Cartões em "Minuta inserida" ou arquivados = histórico, usado para achar quem decidiu antes.
  var todos = await RC.trello('GET', '/boards/' + idBoard + '/cards/all', { fields: 'name,idList,idMembers,closed,dateLastActivity' });
  var idFinal = L[RC.LISTA_FINAL];
  var noQuadro = new Set(todos.filter(function (c) { return !c.closed && c.idList !== idFinal; })
    .map(function (c) { return (c.name.match(RC.NUM_RE) || [])[0]; }).filter(Boolean));
  var historico = {};
  todos.filter(function (c) { return c.closed || c.idList === idFinal; }).forEach(function (c) {
    var n = (c.name.match(RC.NUM_RE) || [])[0]; if (!n) return;
    if (!historico[n] || c.dateLastActivity > historico[n].dateLastActivity) historico[n] = c;
  });

  var membros = await RC.trello('GET', '/boards/' + idBoard + '/members', { fields: 'username,fullName' });
  function membroDe(nomeAss) {
    var p = cfg.equipe.find(function (e) { return e.nome === nomeAss; });
    var user = RC.norm((p && p.trello) || '').replace(/^@/, '');
    var m = membros.find(function (x) {
      return (user && RC.norm(x.username) === user) || RC.norm(x.fullName).split(' ')[0] === RC.norm(nomeAss);
    });
    return m ? m.id : null;
  }

  function nomeDoMembro(id) {
    var m = membros.find(function (x) { return x.id === id; }); if (!m) return null;
    var p = cfg.equipe.find(function (e) {
      return (e.trello && RC.norm(e.trello) === RC.norm(m.username)) || RC.norm(m.fullName).split(' ')[0] === RC.norm(e.nome);
    });
    return p ? p.nome : null;
  }
  function autorAnterior(numero) {
    var c = historico[numero]; if (!c) return null;
    var porTitulo = (c.name.match(/ · ([^·]+)$/) || [])[1];
    if (porTitulo && cfg.equipe.some(function (e) { return e.nome === porTitulo.trim(); })) return porTitulo.trim();
    for (var id of (c.idMembers || [])) { var n = nomeDoMembro(id); if (n) return n; }
    return null;
  }
  res.itens.forEach(function (it) {
    if (!it.pedido) return;
    if (it.autorDecisao && it.autorDecisao.assessor) { it.autorSugerido = it.autorDecisao.assessor; it.fonteAutor = 'inicial "' + it.autorDecisao.inicial + '" no cabeçalho da decisão'; }
    else { it.autorSugerido = autorAnterior(it.numero); it.fonteAutor = it.autorSugerido ? 'cartão anterior no Trello' : ''; }
  });

  var cl = RC.classificar(res);
  var pulados = [], criados = 0;
  var envio = cl.divisao.concat(cl.sentVinc, cl.banco, cl.saneador);
  for (var it of envio) {
    if (RC.parar) break;
    var dest = RC.destino(it);
    if (noQuadro.has(it.numero)) { if (dest === 'divisao') pulados.push(it); continue; }
    var lista = dest === 'sentVinc' ? L[RC.LISTA_SENT_VINC] : L[RC.LISTA_POR_ETIQUETA[it.etiqueta]];
    var idLabels = [E[it.etiqueta]];
    if (it.vinculo) idLabels.push(E[it.vinculo.naEquipe ? 'Vinculado' : 'Vinculado – fora da equipe']);
    if (it.pedido) idLabels.push(E['Pedido s/ decisão anterior']);
    var params = { idList: lista, name: it.numero, desc: RC.descCartao(it, res, cfg),
      idLabels: idLabels.filter(Boolean).join(','), pos: 'bottom' };
    // Data de início = dia da rodada/distribuição (a conclusão é feita logo depois da divisão da chefe).
    // Com "Para amanhã", é a data do próximo dia útil. A entrada no localizador fica na descrição.
    var ts = RC.parseDataBR(res.data);
    if (ts) params.start = new Date(ts).toISOString();
    // No banco, só a sentença vinculada ao Maicon já sai atribuída; as demais ele pega quando escolher.
    var sugerido = (it.vinculo && it.vinculo.naEquipe) ? it.vinculo.assessor : it.autorSugerido;
    // v2.8.0: nas colunas distribuídas o cartão sai sem membro (vínculo/autor é só sinalização; compensação pelo RESUMO).
    if (sugerido && dest !== 'divisao' && dest !== 'saneador') { var mid = membroDe(sugerido); if (mid) params.idMembers = mid; }
    // v3.1.0: saneador entra aguardando o assistente, com a conta do sistema como membro e sem nome no título.
    if (dest === 'saneador') {
      params.idLabels = idLabels.concat(E[RC.ETIQUETA_RODAR]).filter(Boolean).join(',');
      var sistema = RC.idContaSistema(membros, cfg);
      if (sistema) params.idMembers = sistema;
    }
    await RC.trello('POST', '/cards', params);
    criados++;
    if (criados % 5 === 0) log('Trello: ' + criados + ' cartões criados…');
    await RC.sleep(120);
  }
  var noBanco = null;
  try { noBanco = (await RC.trello('GET', '/lists/' + L[RC.LISTA_BANCO] + '/cards', { fields: 'id' })).length; } catch (e) { /* opcional */ }
  await RC.trello('POST', '/cards', { idList: L[RC.LISTA_RESUMO], name: 'RESUMO DO DIA – ' + res.data,
    desc: RC.montarResumo(res, { pulados: pulados, noBanco: noBanco }), pos: 'top' });
  log('Trello: ' + criados + ' cartões + resumo criados' + (pulados.length ? ' (' + pulados.length + ' já estavam no quadro)' : '') + '.');
  return { criados: criados, pulados: pulados.length };
};

// ---------------------------------------------------------------- v2.7.2: trocas formalizadas por comentário
// Quando o assessor faz uma troca manual (vinculado, ED, reconsideração…), ele troca o cartão e registra num
// COMENTÁRIO do cartão com qual processo foi compensado e o motivo. Nesses cartões, o que vale é o cartão como
// ficou depois da troca – a extensão não pode "corrigir" de volta pelo nome antigo do título.
// Comentário de troca = fala em compensação/troca E cita um número CNJ (ex.: "vinculado lilian compensado com o 0001720-96.2023.8.16.0188").
RC.RE_COMPENSACAO = /compens|\btroc(a|as|ou|ado|ada|ados|adas|amos)\b|\btroquei\b|permut/i;
RC.ehComentarioCompensacao = function (txt) {
  txt = String(txt || '');
  return RC.RE_COMPENSACAO.test(txt) && RC.NUM_RE.test(txt);
};

// Lê os comentários do quadro e devolve { meuId, porCard: { idCard: { data, texto } } } com o comentário de troca
// mais recente de cada cartão. Comentários da própria extensão (mesma conta do token) não contam.
RC.lerCompensacoes = async function (idBoard) {
  var me = null;
  try { me = await RC.trello('GET', '/members/me', { fields: 'id' }); } catch (e) { /* segue sem filtrar o autor */ }
  // Power-Up: quem age é a pessoa que clicou; a conta a ignorar é a da extensão (RC.ID_CONTA_AUTOMACAO).
  var meuId = RC.ID_CONTA_AUTOMACAO !== undefined ? RC.ID_CONTA_AUTOMACAO : (me && me.id);
  var porCard = {}, antes = null;
  for (var pag = 0; pag < 10; pag++) {           // até 10.000 comentários (mais recentes primeiro)
    var params = { filter: 'commentCard', limit: 1000, fields: 'data,date,idMemberCreator', memberCreator: 'false' };
    if (antes) params.before = antes;
    var acs = await RC.trello('GET', '/boards/' + idBoard + '/actions', params);
    if (!acs || !acs.length) break;
    acs.forEach(function (a) {
      var idC = a.data && a.data.card && a.data.card.id; if (!idC) return;
      if (meuId && a.idMemberCreator === meuId) return;
      if (porCard[idC] || !RC.ehComentarioCompensacao(a.data.text)) return;
      porCard[idC] = { data: a.date, texto: a.data.text };
    });
    if (acs.length < 1000) break;
    antes = acs[acs.length - 1].id;
  }
  return { meuId: meuId, porCard: porCard };
};

// Decide quem é o dono de um cartão que teve troca formalizada.
//   nomeDoMembro(id) → nome da equipe (ou null).
// - um só assessor como membro e o título igual (ou sem nome) → esse assessor;
// - título e membro diferentes → vale a última alteração FEITA POR UMA PESSOA (troca de membro ou de título);
//   alterações da própria extensão são ignoradas. Sem alteração humana registrada → vale o membro.
// - mais de um assessor como membro → indefinido (a extensão não mexe e avisa).
RC.donoCompensado = async function (c, nomeDoMembro, meuId, equipe) {
  var titulo = ((String(c.name || '').match(/ · ([^·]+)$/) || [])[1] || '').trim();
  if (titulo && equipe && RC.pessoaDaEquipe) titulo = RC.pessoaDaEquipe(titulo, equipe) || titulo;   // "Isa" → Isabele
  var nomes = [];
  (c.idMembers || []).forEach(function (id) { var n = nomeDoMembro(id); if (n && nomes.indexOf(n) < 0) nomes.push(n); });
  if (nomes.length > 1) return { dono: null, titulo: titulo, motivo: 'mais de um assessor como membro (' + nomes.join(', ') + ')' };
  if (!nomes.length) return { dono: titulo || null, titulo: titulo, motivo: titulo ? '' : 'sem responsável' };
  var membro = nomes[0];
  if (!titulo || RC.norm(titulo) === RC.norm(membro)) return { dono: membro, titulo: titulo };
  var acs = [];
  try { acs = await RC.trello('GET', '/cards/' + c.id + '/actions', { filter: 'addMemberToCard,updateCard', limit: 200, fields: 'type,data,date,idMemberCreator', memberCreator: 'false' }); } catch (e) { /* sem histórico: vale o membro */ }
  for (var a of (acs || [])) {                    // mais recente primeiro
    if (meuId && a.idMemberCreator === meuId) continue;
    if (a.type === 'addMemberToCard' && nomeDoMembro(a.data && a.data.idMember)) return { dono: membro, titulo: titulo };
    if (a.type === 'updateCard' && a.data && a.data.old && Object.prototype.hasOwnProperty.call(a.data.old, 'name')) return { dono: titulo, titulo: titulo };
  }
  return { dono: membro, titulo: titulo };
};

// Troca (ou acrescenta) o " · Nome" no fim do título.
RC.tituloComDono = function (nome, dono) {
  nome = String(nome || '');
  return / · [^·]+$/.test(nome) ? nome.replace(/ · [^·]+$/, ' · ' + dono) : nome + ' · ' + dono;
};

// Aplica cor de capa e membro conforme o " · Nome" do título (usado depois da distribuição feita pelo Claude).
// v2.7.2: em cartão com troca formalizada por comentário, o dono vem de RC.donoCompensado (e o título é acertado).
// Nas colunas distribuídas, deixa só o assessor como membro; nas demais, só acrescenta o assessor.
RC.COLUNAS_DISTRIBUIDAS = ['Urgentes', 'Decisão Inicial', 'Homologação/Extinção', 'Decisão', 'Cumprimento de Sentença', 'Embargos de Declaração'];
RC.aplicarCoresMembros = async function (cfg, log) {
  var board = RC.boardIdDe(cfg.trelloBoard);
  if (!board) throw new Error('Informe o link do quadro do Trello nas opções.');
  var b = await RC.trello('GET', '/boards/' + board, { fields: 'id,name' });
  var listas = await RC.trello('GET', '/boards/' + b.id + '/lists', { filter: 'open', fields: 'name' });
  var nomeLista = {}; listas.forEach(function (l) { nomeLista[l.id] = l.name; });
  var distrib = new Set(RC.COLUNAS_DISTRIBUIDAS.map(RC.norm));
  var membros = await RC.trello('GET', '/boards/' + b.id + '/members', { fields: 'username,fullName' });
  function membroDe(nomeAss) {
    var p = cfg.equipe.find(function (e) { return e.nome === nomeAss; });
    var user = RC.norm((p && p.trello) || '').replace(/^@/, '');
    var m = membros.find(function (x) {
      return (user && RC.norm(x.username) === user) || RC.norm(x.fullName).split(' ')[0] === RC.norm(nomeAss);
    });
    return m ? m.id : null;
  }
  var idsEquipe = new Set(cfg.equipe.map(function (e) { return membroDe(e.nome); }).filter(Boolean));
  var cards = await RC.trello('GET', '/boards/' + b.id + '/cards', { filter: 'open', fields: 'name,idList,idMembers,cover' });
  function nomeDoMembro(id) {
    if (!id) return null;
    var m = membros.find(function (x) { return x.id === id; }); if (!m) return null;
    var p = cfg.equipe.find(function (e) {
      var user = RC.norm(e.trello || '').replace(/^@/, '');
      return (user && RC.norm(m.username) === user) || RC.norm(m.fullName).split(' ')[0] === RC.norm(e.nome);
    });
    return p ? p.nome : null;
  }
  var comp = { porCard: {} };
  try { comp = await RC.lerCompensacoes(b.id); } catch (e) { log('⚠ Não consegui ler os comentários de troca: ' + e.message + ' – cartões com troca podem ficar errados.'); }
  var nCor = 0, nMem = 0, semMembro = {}, total = 0, trocas = [], indefinidos = [], nComp = 0;
  for (var c of cards) {
    if (RC.parar) { log('Interrompido.'); break; }
    var nome = ((c.name.match(/ · ([^·]+)$/) || [])[1] || '').trim();
    if (comp.porCard[c.id]) {
      var num = (c.name.match(RC.NUM_RE) || [c.name])[0];
      nComp++;
      var r = await RC.donoCompensado(c, nomeDoMembro, comp.meuId, cfg.equipe);
      if (!r.dono) { if (r.motivo !== 'sem responsável') indefinidos.push(num + ': ' + r.motivo); continue; }
      if (RC.norm(r.dono) !== RC.norm(RC.pessoaDaEquipe(nome, cfg.equipe) || nome)) {
        await RC.trello('PUT', '/cards/' + c.id, { name: RC.tituloComDono(c.name, r.dono) });
        trocas.push(num + ': título ' + (nome || '(sem nome)') + ' → ' + r.dono);
      }
      nome = r.dono;
    }
    var nomeEq = RC.pessoaDaEquipe(nome, cfg.equipe) || nome;   // v2.7.4: reconhece apelidos no título (" · Isa" = Isabele)
    var pessoa = cfg.equipe.find(function (e) { return RC.norm(e.nome) === RC.norm(nomeEq); });
    if (!pessoa) continue;
    total++;
    var cor = RC.COR_CAPA[pessoa.nome];
    if (cor && (!c.cover || c.cover.color !== cor || c.cover.size !== 'normal')) {   // v2.8.0: capa normal (faixa no topo; etiqueta, datas e membro aparecem)
      await RC.trello('PUT', '/cards/' + c.id, { cover: { color: cor, size: 'normal' } }, true); nCor++;
    }
    var idM = membroDe(pessoa.nome);
    if (!idM) { semMembro[pessoa.nome] = 1; continue; }
    var mudou = false;
    if ((c.idMembers || []).indexOf(idM) < 0) { await RC.trello('POST', '/cards/' + c.id + '/idMembers', { value: idM }); mudou = true; }
    if (distrib.has(RC.norm(nomeLista[c.idList] || ''))) {
      for (var outro of (c.idMembers || [])) {
        if (outro !== idM && idsEquipe.has(outro)) { await RC.trello('DELETE', '/cards/' + c.id + '/idMembers/' + outro); mudou = true; }
      }
    }
    if (mudou) nMem++;
  }
  log('Cores e membros: ' + total + ' cartão(ões) com responsável; ' + nCor + ' capa(s) e ' + nMem + ' membro(s) ajustados.');
  if (nComp) log('Trocas por comentário respeitadas: ' + nComp + ' cartão(ões)' + (trocas.length ? '; título acertado em ' + trocas.length + ':\n   ' + trocas.join('\n   ') : '.'));
  if (indefinidos.length) log('⚠ Troca com responsável indefinido (não alterados – confira à mão):\n   ' + indefinidos.join('\n   '));
  var sm = Object.keys(semMembro);
  if (sm.length) log('⚠ Não estão no quadro como membros (só cor aplicada): ' + sm.join(', '));
};
