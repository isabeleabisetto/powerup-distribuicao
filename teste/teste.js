// Teste do Power-Up contra um Trello simulado em memória (node teste/teste.js).
// Confere: formulário <-> texto da regra, prévia = distribuição aplicada, compensação e checagens.
const fs = require('fs'), vm = require('vm'), path = require('path');
const raiz = path.join(__dirname, '..');
const ctxVm = vm.createContext({ console, URL, URLSearchParams, setTimeout, Date, Math, JSON, Promise });
['js/motor/shared.js', 'js/motor/trello.js', 'js/motor/distribuir.js', 'js/config.js', 'js/api.js'].forEach(f =>
  vm.runInContext(fs.readFileSync(path.join(raiz, f), 'utf8'), ctxVm, { filename: f }));
const RC = ctxVm.RC;
RC.sleep = () => Promise.resolve();

let falhas = 0;
function ok(cond, msg) { if (cond) console.log('  ✓ ' + msg); else { falhas++; console.log('  ✗ ' + msg); } }

// ------------------------------------------------------------ Trello simulado
let seq = 1; const id = p => p + (seq++).toString(16).padStart(6, '0');
const B = { id: 'board1', name: 'TESTE – Distribuição Projudi' };
const membros = [
  ['lilian', 'lilianaidetebinkagoncalves', 'Lilian Aide Tebinka Goncalves'], ['isabele', 'isabelecristinadeandrade', 'Isabele Cristina De Andrade'],
  ['aline', 'alinex', 'Aline Souza'], ['jessica', 'jessicay', 'Jessica Lima'], ['maicon', 'maiconz', 'Maicon Alves'],
  ['gustavo', 'gustavow', 'Gustavo Reis'], ['auto', 'quintavaradefamilia', 'QUINTA VARA DE FAMILIA']
].map(([i, u, f]) => ({ id: 'm_' + i, username: u, fullName: f }));
const M = u => membros.find(m => m.username === u || m.id === 'm_' + u);
const nomesListas = ['Resumo do dia', 'Urgentes', 'Decisão Inicial', 'Homologação/Extinção', 'Decisão', 'Cumprimento de Sentença', 'Decisão Saneadora', 'Embargos de Declaração', 'Sentença de Mérito', 'Sentenças Vinculadas', 'Minutando', 'Minuta inserida'];
const listas = nomesListas.map(n => ({ id: id('l'), name: n }));
const L = n => listas.find(l => l.name === n).id;
const etq = { Homologação: { id: 'e1', name: 'Homologação' }, Extinção: { id: 'e2', name: 'Extinção' }, Decisão: { id: 'e3', name: 'Decisão' } };
const cards = [], acoes = [];
let posN = 1000, usuario = M('lilian'), relogio = Date.now() - 3600e3;
const novoCard = (lista, name, labels = [], desc = '') => { const c = { id: id('c'), name, desc, labels, pos: (posN += 1000), idList: L(lista), idMembers: [], cover: null, closed: false }; cards.push(c); return c; };
const comentar = (cardId, text, quem) => { const m = quem || usuario; acoes.push({ id: id('a'), type: 'commentCard', date: new Date(relogio += 1000).toISOString(), data: { text, card: { id: cardId } }, idMemberCreator: m.id, memberCreator: { id: m.id, username: m.username, fullName: m.fullName } }); };
const n = i => String(i).padStart(7, '0') + '-11.2025.8.16.0188';

const rotulos = () => Object.values(etq);
RC.trello = async function (method, p, params) {
  params = params || {}; let m;
  if (method === 'GET' && /^\/boards\/[^/]+\/cards\/all$/.test(p)) return cards.map(c => JSON.parse(JSON.stringify(c)));
  if (method === 'PUT' && (m = p.match(/^\/labels\/(.+)$/))) { const l = rotulos().find(x => x.id === m[1]); const k = Object.keys(etq).find(x => etq[x] === l); delete etq[k]; l.name = params.name; etq[l.name] = l; cards.forEach(c => c.labels.forEach(x => { if (x.id === l.id) x.name = l.name; })); return l; }
  if (method === 'DELETE' && (m = p.match(/^\/labels\/(.+)$/))) { Object.keys(etq).forEach(k => { if (etq[k].id === m[1]) delete etq[k]; }); cards.forEach(c => { c.labels = c.labels.filter(x => x.id !== m[1]); }); return {}; }
  if (method === 'POST' && p === '/labels') { const l = { id: id('e'), name: params.name, color: params.color }; etq[params.name] = l; return l; }
  if (method === 'POST' && (m = p.match(/^\/cards\/([^/]+)\/idLabels$/))) {
    const c = cards.find(x => x.id === m[1]);
    if (c.labels.some(l => l.id === params.value)) throw new Error('Trello 400: that label is already on the card');
    c.labels.push(rotulos().find(l => l.id === params.value)); return [];
  }
  if (method === 'GET' && (m = p.match(/^\/boards\/([^/]+)$/))) return B;
  if (method === 'GET' && /\/lists$/.test(p)) return listas;
  if (method === 'GET' && /\/members$/.test(p)) return membros;
  if (method === 'GET' && p === '/members/me') return usuario;
  if (method === 'GET' && (m = p.match(/^\/lists\/([^/]+)\/cards$/))) return cards.filter(c => c.idList === m[1] && !c.closed).sort((a, b) => a.pos - b.pos);
  if (method === 'GET' && /^\/boards\/[^/]+\/cards/.test(p)) return cards.filter(c => !c.closed).map(c => JSON.parse(JSON.stringify(c)));
  if (method === 'GET' && /^\/boards\/[^/]+\/labels$/.test(p)) return Object.values(etq);
  if (method === 'GET' && /^\/boards\/[^/]+\/actions$/.test(p)) return acoes.slice().reverse();
  if (method === 'GET' && (m = p.match(/^\/cards\/([^/]+)\/actions$/))) {
    if (params.filter !== 'commentCard') return [];
    return acoes.filter(a => a.data.card.id === m[1]).slice().reverse().slice(0, params.limit || 50);
  }
  if (method === 'POST' && (m = p.match(/^\/cards\/([^/]+)\/actions\/comments$/))) { comentar(m[1], params.text); return {}; }
  if (method === 'PUT' && (m = p.match(/^\/cards\/([^/]+)$/))) {
    const c = cards.find(x => x.id === m[1]);
    if (params.name != null) c.name = params.name;
    if (params.idList != null) c.idList = params.idList;
    if (params.idLabels != null) c.labels = String(params.idLabels).split(',').filter(Boolean).map(i => rotulos().find(l => l.id === i));
    if (params.idMembers != null) c.idMembers = String(params.idMembers).split(',').filter(Boolean);
    if (params.cover) c.cover = params.cover;
    return c;
  }
  if (method === 'POST' && (m = p.match(/^\/cards\/([^/]+)\/idMembers$/))) { const c = cards.find(x => x.id === m[1]); c.idMembers.push(params.value); return []; }
  if (method === 'DELETE' && (m = p.match(/^\/cards\/([^/]+)\/idMembers\/(.+)$/))) { const c = cards.find(x => x.id === m[1]); c.idMembers = c.idMembers.filter(x => x !== m[2]); return []; }
  if (method === 'POST' && p === '/cards') { const c = { id: id('c'), name: params.name, desc: params.desc || '', labels: String(params.idLabels || '').split(',').filter(Boolean).map(i => rotulos().find(l => l.id === i)), pos: (posN += 1000), idList: params.idList, idMembers: [], cover: null, closed: false }; cards.push(c); return JSON.parse(JSON.stringify(c)); }
  throw new Error('rota não simulada: ' + method + ' ' + p);
};

// ------------------------------------------------------------ v2.9.0
const diaBR = delta => { const d = new Date(); d.setDate(d.getDate() + delta); return RC.dd(d.getDate()) + '/' + RC.dd(d.getMonth() + 1) + '/' + d.getFullYear(); };
const rotulo = nome => etq[nome] || (etq[nome] = { id: id('e'), name: nome });
const comentariosDe = c => acoes.filter(a => a.data.card.id === c.id).map(a => a.data.text);
const ultimo = c => comentariosDe(c).pop() || '';
const ultimoLote = c => comentariosDe(c).filter(x => RC.RE_LOTE_CONFERENCIA.test(x)).pop() || '';
const foto = () => JSON.stringify(cards.map(c => [c.name, c.idList, c.labels.map(l => l.name)]));
const cfg = () => RC.PU.cfg(B.id);
// quadro zerado: RESUMO de ontem (com a vez principal em Lilian) e, se informada, a regra de hoje
function cenario(regra) {
  cards.length = 0; acoes.length = 0;
  const ontem = novoCard('Resumo do dia', 'RESUMO DO DIA – ' + diaBR(-1));
  comentar(ontem.id, '@board Distribuição aplicada (automática, pela extensão)\n\nPróximo na vez (urgentes fora do horário): Lilian', M('quintavaradefamilia'));
  const res = novoCard('Resumo do dia', 'RESUMO DO DIA – ' + diaBR(0));
  if (regra) comentar(res.id, regra, M('lilian'));
  return { ontem, res };
}
const saneadores = (q, base = 700, estado = 'Minuta do assistente – conferir') => Array.from({ length: q }, (_, i) => novoCard('Decisão Saneadora', n(base + i), [rotulo('Saneadora'), rotulo(estado)]));
const BASE = '@board REGRA\nAline: 3 decisões\nRestante: Jessica, Lilian\nMaicon: sentença';

async function testesV290() {
  usuario = M('isabele'); RC.ORIGEM = undefined;

  const RODAR = 'Ag. rodar no assistente', CONF = 'Minuta do assistente – conferir';
  const nomes = c => c.labels.map(l => l.name).sort().join('|');
  const CF = BASE + '\nIsabele: conferência de saneadores';
  const aplicar = () => RC.distribuirPelaRegra(cfg(), () => {}, { somente: ['regra'] });

  console.log('\n8) Saneadores: regra e formulário');
  const antiga = RC.lerRegra(BASE + '\nIsabele: saneador', RC.PU.equipe());
  ok(!antiga.conferencia.length, 'regra antiga com "Isabele: saneador" é lida sem erro');
  ok(!!RC.lerRegra('REGRA\nIsabele: saneador', RC.PU.equipe()), 'mesmo quando é o único item');
  let erro = ''; try { RC.lerRegra('REGRA\nAline: 3 saneadores', RC.PU.equipe()); } catch (e) { erro = e.message; }
  ok(/saneador não reconhecido/.test(erro), 'item ambíguo ("3 saneadores") é recusado');
  const f = RC.PU.estadoVazio(); f.Isabele.conf.on = true; f.Lilian.conf = { on: true, n: 1 };
  const volta = RC.PU.estadoDaRegra(RC.PU.textoDaRegra(f), true);
  ok(volta.Isabele.conf.on && volta.Lilian.conf.n === 1 && !/saneador$/m.test(RC.PU.textoDaRegra(f)), 'formulário ↔ texto: conferência');

  console.log('\n9) Etiquetas antigas: migração');
  cenario(null);
  Object.keys(etq).forEach(k => { if (/assistente|Claudio/.test(k)) delete etq[k]; });
  const v1 = rotulo('Ag. Minuta Claudio'), v2 = rotulo('Minuta Claudio - Conferência'), v3 = rotulo('Com minuta do assistente para conferência');
  const a1 = novoCard('Decisão Saneadora', n(600), [v1]), a2 = novoCard('Decisão Saneadora', n(601), [v2]), a3 = novoCard('Decisão Saneadora', n(602), [v3]);
  await RC.migrarEtiquetas(B.id); await RC.migrarEtiquetas(B.id);
  ok(nomes(a1) === RODAR && a1.labels[0].id === v1.id, 'renomeada mantendo a etiqueta e os cartões');
  ok(nomes(a2) === CONF && nomes(a3) === CONF && a3.labels[0].id === v2.id, 'a da v2.9.0 é juntada na de conferência');
  ok(Object.values(etq).filter(l => /assistente|Claudio/.test(l.name)).length === 2, 'duas etiquetas, sem duplicar, mesmo rodando duas vezes');

  console.log('\n10) Saneadores: entrada e minutas prontas');
  let k = cenario(CF);
  let s = saneadores(3, 700, RODAR); s.forEach(c => { c.idMembers = ['m_auto']; });
  let antes = foto(); await aplicar();
  ok(antes === foto(), 'aguardando o assistente não é distribuído');
  usuario = M('isabele');
  let r = await RC.marcarMinutaPronta(cfg(), [s[0].id, s[1].id], 'Isabele');
  ok(nomes(s[0]) === CONF + '|Saneadora' && !s[0].idMembers.length && s[0].name === n(700) && nomes(s[2]) === RODAR + '|Saneadora', 'troca a etiqueta e tira a conta do sistema, sem distribuir');
  ok(ultimo(k.res) === '@lilianaidetebinkagoncalves Saneadores com minuta do assistente prontos para conferir: ' + n(700) + ', ' + n(701) + ' (por Isabele)', 'aviso no RESUMO');
  ok((await RC.prepararMinutas(cfg())).aguardando.length === 1, 'lista só quem ainda aguarda');
  ok(RC.PU.podeMarcarMinuta('Isabele') && RC.PU.podeMarcarMinuta('Lilian') && !RC.PU.podeMarcarMinuta('Aline'), 'botão: distribuidores e responsável');

  console.log('\n11) Saneadores: saem na Regra do dia');
  k = cenario(null); s = saneadores(4);
  const EQ = BASE + '\nAline e Jessica e Lilian: conferência de saneadores';
  let pctx = await RC.PU.contexto(B.id); pctx.conf = await RC.prepararConferencia(cfg());
  const pv = RC.PU.previa(pctx, EQ);
  comentar(k.res.id, EQ, M('lilian'));
  await aplicar();
  ok(s.map(c => RC.donoDoTitulo(c.name)).join() === 'Aline,Jessica,Lilian,Aline' && s.every(c => c.idList === L('Decisão Saneadora')), 'alternância alfabética, continuando na coluna');
  ok(s.every(c => pv.san.d.dono[c.id] === RC.donoDoTitulo(c.name)), 'igual à prévia');
  ok(/Próximo na conferência: Jessica$/.test(ultimoLote(k.res)) && s[0].idMembers.join() === 'm_aline', 'vez própria e membro');
  ok(/^Nada a distribuir/.test(ultimo(k.res)), 'a regra só é dada por atendida depois dos saneadores');
  const mais = saneadores(1, 720); antes = foto(); await RC.distribuirPelaRegra(cfg(), () => {});
  ok(antes === foto() && mais[0].name === n(720), 'marcado depois espera a próxima aplicação');
  comentar(k.res.id, EQ, M('lilian')); await aplicar();
  ok(/ · Jessica$/.test(mais[0].name), 'reaplicar distribui o que está sem dono');
  k = cenario(BASE); s = saneadores(1); await aplicar();
  ok(s[0].name === n(700), 'ninguém em conferência: fica sem dono');
  k = cenario(BASE + '\nAline: 1 saneador para conferência'); s = saneadores(2); await aplicar();
  ok(/ · Aline$/.test(s[0].name) && s[1].name === n(701), 'número é limite por dia');

  console.log('\n12) Saneadores: compensação e pendência');
  const REG = BASE + '\nIsabele e Jessica: conferência de saneadores';
  const pedir = async (num, V, quem) => { comentar(k.res.id, RC.PU.comandoCompensacao(num, 'vinculado', V), M(quem)); await RC.distribuirPelaRegra(cfg(), () => {}, { somente: ['compensacao'], semCores: true }); };
  k = cenario(REG);
  let meu = novoCard('Decisão Saneadora', n(730) + ' · Isabele', [rotulo('Saneadora')]);
  const dela = novoCard('Decisão Saneadora', n(731) + ' · Jessica', [rotulo('Saneadora')]);
  ok(RC.PU.previaCompensacao(await RC.PU.contexto(B.id), meu.id, 'Isabele', 'Jessica').troca.cand.id === dela.id, 'prévia mostra o saneador em troca');
  await pedir(n(730), 'Jessica', 'isabelecristinadeandrade');
  ok(/ · Jessica$/.test(meu.name) && / · Isabele$/.test(dela.name), 'troca saneador por saneador');
  k = cenario(REG); meu = novoCard('Decisão Saneadora', n(732) + ' · Isabele', [rotulo('Saneadora')]);
  await pedir(n(732), 'Jessica', 'isabelecristinadeandrade');
  ok(/Pendência aberta: Jessica deve 1 saneador a Isabele/.test(ultimo(k.res)), 'sem saneador para trocar: pendência');
  s = saneadores(2, 740); comentar(k.res.id, REG, M('lilian')); await aplicar();
  ok(s.map(c => RC.donoDoTitulo(c.name)).join() === 'Isabele,Isabele' && /Pendência quitada: Jessica deve 1 saneador a Isabele/.test(ultimoLote(k.res)), 'quitada na distribuição de saneadores');
  k = cenario(BASE); meu = novoCard('Decisão Saneadora', n(733) + ' · Isabele', [rotulo('Saneadora')]);
  await pedir(n(733), 'Maicon', 'isabelecristinadeandrade');
  ok(/ · Maicon$/.test(meu.name) && /Sem pendência/.test(ultimo(k.res)), 'fora da conferência: sem pendência');

  console.log('\n13) Férias x ausente 1 dia');
  const AH = BASE + '\nAusente hoje: Jessica';
  ok(RC.lerRegra(AH, RC.PU.equipe()).restante.join() === 'Lilian', 'ausente hoje não recebe');
  ok(RC.lerRegra(AH, RC.PU.equipe(), { outroDia: true }).restante.join() === 'Jessica,Lilian', 'no dia seguinte não vale mais');
  const fa = RC.PU.estadoVazio(); fa.Jessica.restante = true; fa.Jessica.ausenteHoje = true; fa.Lilian.restante = true;
  const tfa = RC.PU.textoDaRegra(fa);
  ok(/Restante: Jessica, Lilian/.test(tfa) && /Ausente hoje: Jessica/.test(tfa), 'o texto conserva os tipos');
  ok(RC.PU.estadoDaRegra(tfa, true).Jessica.ausenteHoje && !RC.PU.estadoDaRegra(tfa, false).Jessica.ausenteHoje && RC.PU.estadoDaRegra(tfa, false).Jessica.restante, 'formulário do dia seguinte volta desmarcado');
  const dp = RC.calcularDistribuicao([], RC.lerRegra(AH, RC.PU.equipe()), RC.PU.nomes(), null, [{ v: 'Jessica', tipo: 'decisao', b: 'Lilian' }]);
  ok(dp.pendAbertas.length === 1 && !dp.pendAnuladas.length, 'pendência de quem está ausente hoje continua aberta');
  k = cenario(AH);
  const urg = novoCard('Urgentes', n(750) + ' · Lilian', [rotulo('Urgente')]);
  await pedir(n(750), 'Jessica', 'lilianaidetebinkagoncalves');
  ok(/ · Lilian$/.test(urg.name) && /não feita.*Ausentes/.test(ultimo(k.res)), 'urgente: bloqueado');
  const dec = novoCard('Decisão', n(751) + ' · Lilian', [rotulo('Decisão')]);
  ok(RC.PU.previaCompensacao(await RC.PU.contexto(B.id), dec.id, 'Lilian', 'Jessica').ausenteHoje, 'a tela avisa a ausência');
  await pedir(n(751), 'Jessica', 'lilianaidetebinkagoncalves');
  ok(/ · Jessica$/.test(dec.name) && /Sem pendência/.test(ultimo(k.res)) && /fica com Jessica para quando voltar/.test(ultimo(k.res)), 'não urgente: vai sem pendência, com aviso');
  k = cenario(BASE + '\nAusentes: Jessica'); const dec2 = novoCard('Decisão', n(752) + ' · Lilian', [rotulo('Decisão')]);
  await pedir(n(752), 'Jessica', 'lilianaidetebinkagoncalves');
  ok(/ · Lilian$/.test(dec2.name), 'férias: bloqueado');

  console.log('\n14) Reclassificar: saneador');
  k = cenario(BASE);
  let c = novoCard('Decisão', n(801) + ' · Aline', [rotulo('Decisão'), rotulo('Vinculado')]); c.idMembers = ['m_aline'];
  const deJessica = novoCard('Decisão', n(802) + ' · Jessica', [rotulo('Decisão')]);
  usuario = M('alinex');
  r = await RC.reclassificar(cfg(), { cardId: deJessica.id, destino: 'saneador', autor: 'Aline', distribuidor: false });
  ok(/quem está com o cartão ou quem distribui/.test(r.erro || ''), 'não pode reclassificar cartão alheio sem ser distribuidor');
  await RC.reclassificar(cfg(), { cardId: c.id, destino: 'saneador', autor: 'Aline', distribuidor: false });
  ok(c.idList === L('Decisão Saneadora') && c.name === n(801) && c.idMembers.join() === 'm_auto', 'vai para Decisão Saneadora, sem dono, com a conta do sistema');
  ok(nomes(c) === RODAR + '|Saneadora|Vinculado', 'etiqueta "Ag. rodar no assistente"');
  ok(ultimo(k.res) === 'Reclassificado: ' + n(801) + ' – Decisão → Saneador (por Aline)', 'comentário no formato combinado, sem compensação');
  antes = foto(); await RC.distribuirPelaRegra(cfg(), () => {}, { somente: ['complementar', 'compensacao'] });
  ok(antes === foto(), 'não é redistribuído nem compensado');
  const min = novoCard('Minutando', n(803) + ' · Aline');
  ok(/colunas de tipo/.test((await RC.reclassificar(cfg(), { cardId: min.id, destino: 'saneador', autor: 'Aline' })).erro || ''), 'fora das colunas de tipo: recusado');

  console.log('\n15) Reclassificar: sentença de mérito');
  usuario = M('lilian');
  const s1 = novoCard('Cumprimento de Sentença', n(811) + ' · Jessica', [rotulo('Cumprimento')]);
  const s2 = novoCard('Decisão', n(812) + ' · Jessica', [rotulo('Decisão'), rotulo('Vinculado')], '**Vinculado a:** Aline – lembrete');
  const s3 = novoCard('Decisão', n(813) + ' · Jessica', [rotulo('Decisão'), rotulo('Vinculado')], '**Vinculado a:** Maicon – lembrete');
  for (const x of [s1, s2, s3]) await RC.reclassificar(cfg(), { cardId: x.id, destino: 'sentenca', autor: 'Lilian', distribuidor: true });
  ok(s1.idList === L('Sentença de Mérito') && s1.name === n(811) && s1.labels.map(l => l.name).join() === 'Sentença', 'sem vínculo: banco de Sentença de Mérito');
  ok(s2.idList === L('Sentenças Vinculadas') && s2.idMembers.join() === 'm_aline', 'vinculada a outro assessor: Sentenças Vinculadas');
  ok(s3.idList === L('Sentença de Mérito') && s3.idMembers.join() === 'm_maicon', 'vinculada ao Maicon: banco, com Maicon como membro');

  console.log('\n16) Reclassificar: ED de sentença de mérito');
  const ED = '@board REGRA\nAline: embargos\nGustavo: iniciais\nRestante: Jessica, Lilian\nMaicon: sentença';
  const edDe = (num, dono) => novoCard('Decisão', n(num) + ' · ' + dono, [rotulo('Decisão')]);
  const recl = (x, quem) => RC.reclassificar(cfg(), { cardId: x.id, destino: 'edsentenca', autor: 'Lilian', distribuidor: true, sentenciante: quem });
  k = cenario(ED);
  let alvo = edDe(821, 'Lilian'), troca = novoCard('Embargos de Declaração', n(822) + ' · Jessica', [rotulo('ED')]);
  await recl(alvo, 'Jessica');
  ok(alvo.idList === L('Embargos de Declaração') && alvo.name === n(821) + ' · Jessica' && alvo.labels.map(l => l.name).sort().join() === 'ED,Vinculado', 'volta para quem fez a sentença, em Embargos');
  ok(troca.name === n(822) + ' · Lilian' && ultimo(k.res).indexOf('Reclassificado: ' + n(821) + ' – Decisão → ED de sentença de mérito (por Lilian)\nCompensação feita – ') === 0, 'com ED para devolver: troca registrada no RESUMO');
  alvo = edDe(823, 'Lilian');
  await recl(alvo, 'Jessica');
  ok(!RC.lerPendencias(comentariosDe(k.res)).length && /Sem pendência/.test(ultimo(k.res)), 'ED é só da Aline: Jessica não alterna embargos → sem pendência');
  k = cenario(BASE); alvo = edDe(824, 'Lilian');
  await recl(alvo, 'Jessica');
  ok(RC.lerPendencias(comentariosDe(k.res)).map(RC.textoPend).join() === 'Jessica deve 1 embargos a Lilian', 'quem alterna embargos e não tem para devolver: pendência');
  k = cenario(BASE); alvo = edDe(825, 'Lilian');
  await recl(alvo, 'Maicon');
  ok(alvo.name === n(825) + ' · Maicon' && !RC.lerPendencias(comentariosDe(k.res)).length, 'Maicon (fora da alternância) recebe sem pendência');
  alvo = edDe(826, 'Lilian'); troca = novoCard('Embargos de Declaração', n(827) + ' · Maicon', [rotulo('ED')]);
  await recl(alvo, 'Maicon');
  ok(troca.name === n(827) + ' · Lilian', 'fora da alternância mas com ED para devolver: troca');
  alvo = edDe(828, 'Lilian');
  await recl(alvo, RC.SENTENCIANTE_FORA);
  ok(alvo.name === n(828) + ' · Lilian' && alvo.labels.some(l => l.name === 'Vinculado – fora da equipe'), 'saiu da equipe: "Vinculado – fora da equipe", fica com quem está');
  k = cenario(BASE + '\nAusentes: Aline'); alvo = edDe(829, 'Lilian');
  await recl(alvo, 'Aline');
  ok(alvo.name === n(829) + ' · Lilian' && /Ausentes/.test(ultimo(k.res)), 'ausente: fica com quem está, com observação');
  alvo = edDe(830, 'Lilian'); await recl(alvo, 'Lilian');
  ok(alvo.name === n(830) + ' · Lilian' && !/Compensação/.test(ultimo(k.res)), 'já está com quem fez a sentença: só muda de coluna');
  const velho = novoCard('Minuta inserida', n(831) + ' · Maicon', [rotulo('Sentença')]); velho.dateLastActivity = '2026-10-01';
  alvo = edDe(831, 'Lilian');
  const sug = await RC.PU.sugerirSentenciante(B.id, alvo);
  ok(sug && sug.nome === 'Maicon', 'sugere quem fez a sentença pelo cartão anterior');

  console.log('\n17) Compensação: na alternância sem o tipo continua gerando pendência');
  k = cenario(BASE);
  const u = novoCard('Urgentes', n(841) + ' · Lilian', [rotulo('Urgente')]);
  comentar(k.res.id, RC.PU.comandoCompensacao(n(841), 'vinculado', 'Jessica'), M('lilian'));
  await RC.distribuirPelaRegra(cfg(), () => {}, { somente: ['compensacao'], semCores: true });
  ok(u.name === n(841) + ' · Jessica' && /Pendência aberta: Jessica deve 1 urgente a Lilian/.test(ultimo(k.res)), 'Jessica alterna urgentes: pendência como antes');
}

async function testesRegraSemFila() {
  console.log('\n20) Regra reaplicada sem cartão na fila: uma resposta só');
  const k = cenario(BASE);
  comentar(k.res.id, '@board Distribuição aplicada (automática, pela extensão)\n\nPróximo na vez (urgentes fora do horário): Lilian', M('quintavaradefamilia'));
  comentar(k.res.id, BASE + '\nIsabele: saneador, conferência de saneadores', M('lilian'));
  for (let i = 0; i < 3; i++) await RC.distribuirPelaRegra(cfg(), () => {});
  ok(comentariosDe(k.res).filter(t => /Nada a distribuir/.test(t)).length === 1, 'o ciclo da extensão não repete "Nada a distribuir"');
  const novo = novoCard('Decisão', n(950), [rotulo('Decisão')]);
  await RC.distribuirPelaRegra(cfg(), () => {});
  ok(/ · Lilian$/.test(novo.name) && /Distribuição complementar/.test(ultimo(k.res)), 'cartão que entra depois segue a vez (complementar)');
  ok((await RC.PU.contexto(B.id)).jaDistribuiuHoje, 'a tela da regra sabe que a regra já foi atendida');
}

// A extensão (pasta vizinha) precisa ter o mesmo motor; só o cabeçalho "Cópia…" difere.
function testesMotores() {
  console.log('\n18) Extensão e Power-Up com o mesmo motor');
  const ext = path.join(raiz, '..', 'rodada-conclusao');
  if (!fs.existsSync(ext)) { console.log('  – pasta da extensão não encontrada; conferência pulada'); return; }
  const ler = f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
  ok(ler(path.join(ext, 'distribuir.js')) === ler(path.join(raiz, 'js/motor/distribuir.js')).split('\n').slice(2).join('\n'), 'distribuir.js igual nas duas pastas');
  ok(ler(path.join(ext, 'shared.js')) === ler(path.join(raiz, 'js/motor/shared.js')), 'shared.js igual nas duas pastas');
  const v = vm.createContext({ console, setTimeout });
  ['shared.js', 'trello.js', 'distribuir.js', 'saida.js'].forEach(f => vm.runInContext(ler(path.join(ext, f)), v, { filename: f }));
  ok(/Reclassificar/.test(v.RC.textoProcedimentos()) && typeof v.RC.distribuirSaneadores === 'function', 'arquivos da extensão carregam');
}

// Abre cada tela nova ou alterada numa página mínima de mentira, para pegar erro de script.
async function testesTelas() {
  console.log('\n19) Telas');
  const k = cenario(BASE + '\nIsabele: conferência de saneadores'); const s = saneadores(2, 700, RC.ETIQUETA_RODAR);
  const c = novoCard('Decisão', n(901) + ' · Isabele', [rotulo('Decisão')]);
  async function abrir(script, idCartao, quemUsa) {
    const nos = {}, no = () => ({ innerHTML: '', textContent: '', value: '', querySelectorAll: () => [], querySelector: () => null, addEventListener() {} });
    const el = no();
    ctxVm.document = { getElementById: i => i === 'conteudo' ? el : (nos[i] || (nos[i] = no())) };
    let fim;
    RC.PU.t = { board: async () => ({ id: B.id }), card: async () => ({ id: idCartao || c.id, name: (cards.find(x => x.id === (idCartao || c.id)) || {}).name }), member: async () => M(quemUsa || 'isabele'), closeModal() {}, closePopup() {} };
    RC.PU.ajustarAltura = () => {};
    RC.PU.iniciarTela = (e, mostrar) => { fim = mostrar(); };
    vm.runInContext(fs.readFileSync(path.join(raiz, script), 'utf8'), ctxVm, { filename: script });
    await fim;
    if (quemUsa) usuario = M(quemUsa);
    return { el, nos };
  }
  let t = await abrir('js/regra.js');
  ok(!/gera minutas/.test(t.el.innerHTML) && /Saneador \(conf\.\)/.test(t.el.innerHTML) && /ED sent\./.test(t.el.innerHTML) && /Férias<\/th>.*Ausente \(1 dia\)/.test(t.el.innerHTML), 'Regra do dia: colunas novas');
  t = await abrir('js/saneadores.js');
  ok(t.el.innerHTML.indexOf(n(700)) >= 0 && /Marcar como prontas/.test(t.el.innerHTML), 'Saneadores rodados lista quem aguarda o assistente');
  t = await abrir('js/minuta.js', s[0].id);
  ok(/Saneador rodado/.test(t.el.innerHTML), 'botão do cartão: Saneador rodado');
  t = await abrir('js/reclassificar.js');
  ok(/ED de sentença de mérito/.test(t.el.innerHTML), 'Reclassificar mostra as três opções');
  t.nos.destino.value = 'saneador'; t.nos.destino.onchange();
  ok(/Decisão Saneadora/.test(t.nos.previa.innerHTML) && t.nos.confirmar.disabled === false, 'prévia da reclassificação');
  await t.nos.confirmar.onclick();
  ok(/Reclassificado/.test(t.el.innerHTML) && c.idList === L('Decisão Saneadora'), 'confirmar reclassifica');
  const meu = novoCard('Decisão Inicial', n(903) + ' · Gustavo');
  t = await abrir('js/urgente.js');
  t.nos.nums.value = n(904); t.nos.nums.oninput();
  ok(/→ /.test(t.nos.previa.innerHTML) && t.nos.distribuir.disabled === false, 'tela do urgente posterior mostra quem está na vez');
  await t.nos.distribuir.onclick();
  ok(/Urgente posterior/.test(t.el.innerHTML), 'confirmar distribui o urgente');
  t = await abrir('js/devolver.js', meu.id, 'gustavow');
  ok(/Devolver o processo/.test(t.el.innerHTML), 'tela de devolução para o estagiário');
  await t.nos.confirmar.onclick();
  ok(/Processo devolvido/.test(t.el.innerHTML) && !/Gustavo/.test(meu.name), 'confirmar devolve');
}
// v3.2.0: urgente posterior e devolução pela tela; a regra só de saneadores não troca a vez dos avulsos
async function testesAvulsos() {
  console.log('\n21) Urgente posterior e devolução');
  rotulo('Urgente');
  const REGRA = '@board REGRA\nGustavo: iniciais\nAline: 3 decisões\nRestante: Jessica, Lilian\nMaicon: sentença';
  const k = cenario(REGRA);
  comentar(k.res.id, '@board Distribuição aplicada (automática, pela extensão)\n\nPróximo na vez (urgentes fora do horário): Jessica', M('quintavaradefamilia'));
  comentar(k.res.id, '@board REGRA\nIsabele: conferência de saneadores\nAusente hoje:', M('lilian'));
  usuario = M('maiconz'); RC.ORIGEM = 'pelo Power-Up';
  let ctx = await RC.PU.contexto(B.id);
  ok(ctx.regraVigente.restante.join() === 'Jessica,Lilian' && ctx.regraVigente.conferencia[0].pessoa === 'Isabele', 'regra só de saneadores não apaga a distribuição do dia');
  const p = RC.PU.previaUrgente(ctx, 'proc ' + n(960) + ' e ' + n(961) + ', ' + n(960));
  ok(p.nums.length === 2 && p.linhas[0].dono === 'Jessica' && p.linhas[1].dono === 'Lilian', 'prévia: segue a vez, sem repetir número');
  comentar(k.res.id, RC.PU.comandoUrgente(p.nums));
  await RC.distribuirPelaRegra(cfg(), () => {}, { somente: ['urgente'] });
  const u1 = cards.find(c => c.name === n(960) + ' · Jessica'), u2 = cards.find(c => c.name === n(961) + ' · Lilian');
  ok(u1 && u2 && u1.idList === L('Urgentes'), 'cartões criados em Urgentes como na prévia');
  const antes = foto(); usuario = M('quintavaradefamilia');
  await RC.distribuirPelaRegra(cfg(), () => {}, { somente: ['urgente'] });
  ok(foto() === antes, 'a extensão não repete o urgente já atendido');
  ok(/já está com Jessica/.test(RC.PU.previaUrgente(await RC.PU.contexto(B.id), n(960)).linhas[0].texto), 'prévia avisa quem já está com o processo');
  const g = novoCard('Decisão Inicial', n(962) + ' · Gustavo', [], '');
  ok(RC.PU.ehEstagiario('Gustavo') && !RC.PU.ehEstagiario('Lilian'), 'só o estagiário devolve');
  usuario = M('gustavow'); comentar(k.res.id, RC.PU.comandoDevolucao(n(962)));
  await RC.distribuirPelaRegra(cfg(), () => {}, { somente: ['devolucao'] });
  ok(/ · (Jessica|Lilian)$/.test(g.name) && comentariosDe(k.res).some(x => x.indexOf('Devolução ' + n(962) + ' (estagiário Gustavo)') === 0), 'devolução vai para o próximo do "Restante"');
}

// ------------------------------------------------------------ quadro de partida
const ontem = '01/12/2026', hoje = RC.hoje();
const resOntem = novoCard('Resumo do dia', 'RESUMO DO DIA – ' + ontem);
const resHoje = novoCard('Resumo do dia', 'RESUMO DO DIA – ' + hoje);
comentar(resOntem.id, 'REGRA\nGustavo: iniciais\nAline: 3 decisões, homologações, extinções\nRestante: Jessica, Lilian\nMaicon: sentença\nAusentes:', M('lilian'));
comentar(resOntem.id, '@board Distribuição aplicada (automática, pela extensão)\n\nPróximo na vez (urgentes fora do horário): Lilian', M('quintavaradefamilia'));
comentar(resOntem.id, 'Urgente posterior 0000001-11.2025.8.16.0188 → Lilian – vinculado.\nPendência aberta: Lilian deve 1 urgente a Jessica.\nPróximo na vez: Lilian', M('quintavaradefamilia'));
// cartões já distribuídos em dias anteriores (pool para compensação)
const alineDec1 = novoCard('Decisão', n(101) + ' · Aline'); const alineDec2 = novoCard('Decisão', n(102) + ' · Aline');
novoCard('Minutando', n(103) + ' · Aline', [etq.Decisão]);
// fila de hoje, sem responsável
for (let i = 1; i <= 2; i++) novoCard('Decisão Inicial', n(200 + i), [], '_Rodada de ' + hoje + '_');
for (let i = 1; i <= 6; i++) novoCard('Decisão', n(300 + i), [], '_Rodada de ' + hoje + '_');
for (let i = 1; i <= 3; i++) novoCard('Cumprimento de Sentença', n(400 + i), [], '_Rodada de ' + hoje + '_');
novoCard('Homologação/Extinção', n(501), [etq.Homologação]); novoCard('Homologação/Extinção', n(502), [etq.Extinção]);
for (let i = 1; i <= 3; i++) novoCard('Urgentes', n(600 + i));

(async () => {
  console.log('\n1) Formulário ↔ texto da regra');
  const estado = RC.PU.estadoDaRegra(acoes[0].data.text);
  ok(estado.Aline.tipos.decisao.on && estado.Aline.tipos.decisao.n === 3, 'Aline: 3 decisões');
  ok(estado.Gustavo.tipos.inicial.on && estado.Gustavo.tipos.inicial.n === '', 'Gustavo: iniciais (todas)');
  ok(estado.Jessica.restante && estado.Lilian.restante && !estado.Aline.restante, 'Restante: Jessica e Lilian');
  ok(estado.Maicon.sentenca, 'Maicon: sentença');
  const texto = RC.PU.textoDaRegra(estado);
  console.log(texto.split('\n').map(l => '      ' + l).join('\n'));
  const r1 = RC.lerRegra(texto, RC.PU.equipe()), r0 = RC.lerRegra(acoes[0].data.text, RC.PU.equipe());
  const norm = r => JSON.stringify({ cotas: r.cotas.map(q => q.pessoa + q.tipo + q.n).sort(), claims: Object.keys(r.claims).sort().map(k => k + r.claims[k].join()), restante: r.restante, ausentes: r.ausentes });
  ok(norm(r1) === norm(r0), 'texto gerado é lido pelo motor com o mesmo conteúdo da regra original');
  const e2 = RC.PU.estadoVazio(); e2.Lilian.tipos.urgente = { on: true, n: 1 }; e2.Jessica.ausente = true;
  ok(RC.PU.textoDaRegra(e2) === '@board REGRA\nLilian: 1 urgente\nAusentes: Jessica', 'singular com 1 e linha de ausentes');

  console.log('\n2) Prévia da regra');
  let ctx = await RC.PU.contexto(B.id);
  ok(ctx.ehHoje && ctx.resumo.id === resHoje.id, 'acha o RESUMO de hoje');
  ok(ctx.vezAnterior === 'Lilian', 'na vez: Lilian (continua do dia anterior)');
  ok(ctx.pend.length === 1 && ctx.pend[0].v === 'Lilian', 'lê a pendência aberta (Lilian deve 1 urgente a Jessica)');
  const p = RC.PU.previa(ctx, texto);
  ok(!p.erro && p.fila.length === 16, 'fila com os 16 cartões sem responsável');
  console.log('      totais:', JSON.stringify(p.totais));
  ok(p.totais.Gustavo.inicial === 2 && p.totais.Aline.decisao === 3 && p.totais.Aline.homologacao === 1 && p.totais.Aline.extincao === 1, 'cotas e tipos fixos');
  ok(p.d.pendQuitadas.length === 1, 'pendência quitada no bloco de urgentes');
  const semRestante = RC.PU.estadoDaRegra(texto); semRestante.Jessica.restante = semRestante.Lilian.restante = false;
  ok(/não diz para quem vão/.test(RC.PU.previa(ctx, RC.PU.textoDaRegra(semRestante)).erro || ''), 'regra incompleta aparece na prévia, antes de aplicar');

  console.log('\n3) Aplicar a regra (como Lilian, pelo Power-Up)');
  usuario = M('lilian'); RC.ORIGEM = 'pelo Power-Up, aplicada por Lilian';
  comentar(resHoje.id, texto);
  const r = await RC.distribuirPelaRegra(RC.PU.cfg(B.id), () => {}, { somente: ['regra'] });
  ok(/distribuídos 16/.test(r || ''), 'motor informa 16 distribuídos');
  const diverg = p.fila.filter(c => cards.find(x => x.id === c.id).name !== c.num + ' · ' + p.d.dono[c.id]);
  ok(diverg.length === 0, 'cada cartão ficou exatamente com quem a prévia mostrou');
  const resp = acoes.filter(a => a.data.card.id === resHoje.id).pop().data.text;
  ok(/Distribuição aplicada \(pelo Power-Up, aplicada por Lilian\)/.test(resp), 'comentário de distribuição registrado no RESUMO');
  ok(resp.indexOf('Próximo na vez (urgentes fora do horário): ' + p.d.proximo) >= 0, 'próximo na vez igual ao da prévia (' + p.d.proximo + ')');
  const lil = cards.find(c => c.name === n(301) + ' · ' + p.d.dono[cards.find(x => x.name.startsWith(n(301))).id]);
  ok(cards.filter(c => / · /.test(c.name) && c.cover).length >= 16, 'cores aplicadas');

  console.log('\n4) Extensão rodando depois (ciclo completo) não refaz nada');
  usuario = M('quintavaradefamilia'); RC.ORIGEM = undefined;
  const antes = JSON.stringify(cards.map(c => c.name));
  const r2 = await RC.distribuirPelaRegra(RC.PU.cfg(B.id), () => {});
  ok(!r2 && antes === JSON.stringify(cards.map(c => c.name)), 'nenhuma mudança: ' + (r2 || 'nada a fazer'));

  console.log('\n5) Compensação');
  ctx = await RC.PU.contexto(B.id);
  const decLilian = cards.filter(c => c.idList === L('Decisão') && / · Lilian$/.test(c.name))[0];
  const errJ = RC.PU.previaCompensacao(ctx, decLilian.id, 'Jessica', 'Aline');
  ok(/Só quem está com o cartão/.test(errJ.erro || ''), 'Jessica não pode pedir pelo cartão da Lilian');
  ok(/você mesma/.test(RC.PU.previaCompensacao(ctx, decLilian.id, 'Lilian', 'Lilian').erro || ''), 'não pode indicar a si mesma');
  const minut = cards.find(c => c.idList === L('Minutando'));
  ok(/Só quem está/.test(RC.PU.previaCompensacao(ctx, minut.id, 'Lilian', 'Aline').erro || ''), 'cartão em Minutando de outra pessoa: recusado');
  const pc = RC.PU.previaCompensacao(ctx, decLilian.id, 'Lilian', 'Aline');
  const alineDecs = cards.filter(c => c.idList === L('Decisão') && / · Aline$/.test(c.name)).sort((a, b) => b.pos - a.pos);
  ok(pc.troca && pc.troca.cand.id === alineDecs[0].id, 'prévia: devolve a decisão mais recente da Aline (' + (pc.troca && pc.troca.cand.num) + ')');
  usuario = M('lilian'); RC.ORIGEM = 'pelo Power-Up';
  comentar(resHoje.id, RC.PU.comandoCompensacao(pc.num, 'ED', 'Aline'));
  await RC.distribuirPelaRegra(RC.PU.cfg(B.id), () => {}, { somente: ['compensacao'], semCores: true });
  ok(decLilian.name === pc.num + ' · Aline', 'processo foi para a Aline');
  ok(cards.find(c => c.id === pc.troca.cand.id).name === pc.troca.cand.num + ' · Lilian', 'a troca veio para a Lilian');
  const rc = await RC.PU.respostaCompensacao(resHoje.id, pc.num);
  ok(/^Compensação feita – /.test(rc || ''), 'resposta no RESUMO: ' + (rc || '').split('\n')[0]);
  ok(decLilian.idMembers.indexOf('m_aline') >= 0 && decLilian.cover && decLilian.cover.color === 'pink', 'membro e cor da Aline no cartão');

  console.log('\n6) Pedido repetido é recusado sem estragar nada');
  comentar(resHoje.id, RC.PU.comandoCompensacao(pc.num, 'ED', 'Aline'));
  await RC.distribuirPelaRegra(RC.PU.cfg(B.id), () => {}, { somente: ['compensacao'], semCores: true });
  ok(decLilian.name === pc.num + ' · Aline', 'cartão continua com a Aline');

  console.log('\n7) Sem cartão para trocar, destinatário fora da alternância: sem pendência (v2.9.0)');
  ctx = await RC.PU.contexto(B.id);
  const urgLilian = cards.find(c => c.idList === L('Urgentes') && / · Lilian$/.test(c.name));
  const pu = RC.PU.previaCompensacao(ctx, urgLilian.id, 'Lilian', 'Maicon');
  ok(pu.pronto && !pu.troca && pu.semPendencia, 'Maicon (só sentença) não tem urgente: prévia avisa que vai sem pendência');
  comentar(resHoje.id, RC.PU.comandoCompensacao(pu.num, 'vinculado', 'Maicon'));
  await RC.distribuirPelaRegra(RC.PU.cfg(B.id), () => {}, { somente: ['compensacao'], semCores: true });
  const rp = await RC.PU.respostaCompensacao(resHoje.id, pu.num);
  ok(/^Compensação feita – /.test(rp || '') && /Sem pendência: Maicon está fora da alternância/.test(rp) && !/deve 1/.test(rp), 'resposta no RESUMO sem pendência');
  ok(urgLilian.name === pu.num + ' · Maicon', 'o processo foi para o Maicon mesmo assim');

  await testesV290();
  testesMotores();
  await testesTelas();
  await testesRegraSemFila();
  await testesAvulsos();

  console.log(falhas ? '\n' + falhas + ' FALHA(S)' : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
