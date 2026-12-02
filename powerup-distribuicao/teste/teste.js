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
const nomesListas = ['Resumo do dia', 'Urgentes', 'Decisão Inicial', 'Homologação/Extinção', 'Decisão', 'Cumprimento de Sentença', 'Embargos de Declaração', 'Minutando', 'Minuta inserida'];
const listas = nomesListas.map(n => ({ id: id('l'), name: n }));
const L = n => listas.find(l => l.name === n).id;
const etq = { Homologação: { id: 'e1', name: 'Homologação' }, Extinção: { id: 'e2', name: 'Extinção' }, Decisão: { id: 'e3', name: 'Decisão' } };
const cards = [], acoes = [];
let posN = 1000, usuario = M('lilian'), relogio = Date.now() - 3600e3;
const novoCard = (lista, name, labels = [], desc = '') => { const c = { id: id('c'), name, desc, labels, pos: (posN += 1000), idList: L(lista), idMembers: [], cover: null, closed: false }; cards.push(c); return c; };
const comentar = (cardId, text, quem) => { const m = quem || usuario; acoes.push({ id: id('a'), type: 'commentCard', date: new Date(relogio += 1000).toISOString(), data: { text, card: { id: cardId } }, idMemberCreator: m.id, memberCreator: { id: m.id, username: m.username, fullName: m.fullName } }); };
const n = i => String(i).padStart(7, '0') + '-11.2025.8.16.0188';

RC.trello = async function (method, p, params) {
  params = params || {}; let m;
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
    if (params.idMembers != null) c.idMembers = String(params.idMembers).split(',').filter(Boolean);
    if (params.cover) c.cover = params.cover;
    return c;
  }
  if (method === 'POST' && (m = p.match(/^\/cards\/([^/]+)\/idMembers$/))) { const c = cards.find(x => x.id === m[1]); c.idMembers.push(params.value); return []; }
  if (method === 'DELETE' && (m = p.match(/^\/cards\/([^/]+)\/idMembers\/(.+)$/))) { const c = cards.find(x => x.id === m[1]); c.idMembers = c.idMembers.filter(x => x !== m[2]); return []; }
  throw new Error('rota não simulada: ' + method + ' ' + p);
};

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

  console.log('\n7) Sem cartão para trocar: pendência');
  ctx = await RC.PU.contexto(B.id);
  const urgLilian = cards.find(c => c.idList === L('Urgentes') && / · Lilian$/.test(c.name));
  const pu = RC.PU.previaCompensacao(ctx, urgLilian.id, 'Lilian', 'Maicon');
  ok(pu.pronto && !pu.troca, 'Maicon não tem urgente: prévia avisa pendência');
  comentar(resHoje.id, RC.PU.comandoCompensacao(pu.num, 'vinculado', 'Maicon'));
  await RC.distribuirPelaRegra(RC.PU.cfg(B.id), () => {}, { somente: ['compensacao'], semCores: true });
  const rp = await RC.PU.respostaCompensacao(resHoje.id, pu.num);
  ok(/Pendência aberta: Maicon deve 1 urgente a Lilian/.test(rp || ''), 'pendência registrada');

  console.log(falhas ? '\n' + falhas + ' FALHA(S)' : '\nTudo certo.');
  process.exit(falhas ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
