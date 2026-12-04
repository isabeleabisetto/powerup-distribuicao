// Constantes e utilitários comuns (página do Projudi e página de opções).
var RC = (typeof RC !== 'undefined' && RC) || {};

// Ordem = ordem da lista do dia (igual à planilha): INICIAL, DECISÃO, CUMPRIMENTO, EXTINÇÃO/HOMOLOGAÇÃO, ED,
// URGENTE e, por último, as que não entram na divisão (sentenças de mérito e saneadores).
// Dentro de cada localizador: ordem de entrada (Data Cadastro Localizador, do mais antigo para o mais novo).
RC.LOCS = [
  { id: '260831', nome: 'Z1 - DECISÃO INICIAL - Redistribuição',            grupo: 'INICIAL',              etiqueta: 'Inicial' },
  { id: '295276', nome: 'Z1 - DECISÃO - PI deve ser distribuída no Eproc',  grupo: 'INICIAL',              etiqueta: 'Inicial - Eproc' },
  { id: '178789', nome: 'Z1 - DECISÃO INICIAL',                             grupo: 'INICIAL',              etiqueta: 'Inicial' },
  { id: '178788', nome: 'Z1 - DECISÃO',                                     grupo: 'DECISÃO',              etiqueta: 'Decisão' },
  { id: '229637', nome: 'Z1 - DECISÃO - CUMPRIMENTO DE SENTENÇA/EXECUÇÃO',  grupo: 'CUMPRIMENTO',          etiqueta: 'Cumprimento' },
  { id: '178793', nome: 'Z2 - SENTENÇA DE EXTINÇÃO',                        grupo: 'EXTINÇÃO/HOMOLOGAÇÃO', etiqueta: 'Extinção' },
  { id: '178794', nome: 'Z2 - SENTENÇA HOMOLOGATÓRIA',                      grupo: 'EXTINÇÃO/HOMOLOGAÇÃO', etiqueta: 'Homologação' },
  { id: '178786', nome: 'Z2 - Sentença - ED',                               grupo: 'ED',                   etiqueta: 'ED' },
  { id: '178787', nome: 'Z0 - MANDAR CONCLUSO/URGENTE',                     grupo: 'URGENTE',              etiqueta: 'Urgente' },
  { id: '178792', nome: 'Z2 - SENTENÇA',                                    grupo: 'SENTENÇA',             etiqueta: 'Sentença' },
  { id: '178790', nome: 'Z1 - DECISÃO SANEADORA',                           grupo: 'SANEADOR',             etiqueta: 'Saneadora' }
];

RC.GRUPOS = ['INICIAL', 'DECISÃO', 'CUMPRIMENTO', 'EXTINÇÃO/HOMOLOGAÇÃO', 'ED', 'URGENTE', 'SENTENÇA', 'SANEADOR'];

// Plural usado no topo da lista.
RC.PLURAL = {
  'Inicial': 'iniciais', 'Inicial - Eproc': 'iniciais p/ Eproc', 'Decisão': 'decisões',
  'Saneadora': 'saneadores', 'Cumprimento': 'execuções', 'Homologação': 'homologações',
  'Extinção': 'extinções', 'Sentença': 'sentenças', 'ED': 'ED', 'Urgente': 'urgentes'
};

// Colunas do quadro: uma por tipo (como o painel de Conclusões do Projudi) + colunas de fase no final.
RC.LISTA_RESUMO = 'Resumo do dia';
RC.LISTA_BANCO = 'Sentença de Mérito';
RC.LISTA_SENT_VINC = 'Sentenças Vinculadas';
RC.LISTA_SANEADORES = 'Decisão Saneadora';
RC.LISTA_POR_ETIQUETA = {
  'Urgente': 'Urgentes', 'Decisão': 'Decisão', 'Inicial': 'Decisão Inicial', 'Inicial - Eproc': 'Decisão Inicial',
  'Saneadora': 'Decisão Saneadora', 'ED': 'Embargos de Declaração', 'Cumprimento': 'Cumprimento de Sentença',
  'Extinção': 'Homologação/Extinção', 'Homologação': 'Homologação/Extinção', 'Sentença': 'Sentença de Mérito'
};
RC.LISTAS_TRELLO = ['Resumo do dia', 'Urgentes', 'Decisão Inicial', 'Homologação/Extinção', 'Decisão',
  'Cumprimento de Sentença', 'Decisão Saneadora', 'Embargos de Declaração', 'Sentença de Mérito', 'Sentenças Vinculadas',
  'Minutando', 'Devolvido pela Dra.', 'Enviado p/ correção', 'Devolvido pela assessoria', 'Corrigido – liberado p/ Projudi', 'Minuta inserida'];

RC.ETIQUETAS_TRELLO = {
  'Inicial': 'green', 'Inicial - Eproc': 'lime', 'Decisão': 'blue', 'Saneadora': 'sky',
  'Cumprimento': 'orange', 'Homologação': 'purple', 'Extinção': 'black', 'Sentença': 'pink',
  'ED': 'yellow', 'Urgente': 'red', 'Vinculado': 'green_dark', 'Vinculado – fora da equipe': 'yellow_dark',
  'Pedido s/ decisão anterior': 'blue_dark',
  'Devolvido pela Dra.': 'orange_dark',
  'Ag. rodar no assistente': 'yellow_dark',
  'Minuta do assistente – conferir': 'green_light'
};
// v3.1.0: etiquetas do fluxo dos saneadores (na entrada → minuta pronta para conferir) e os nomes que tinham antes.
RC.ETIQUETA_RODAR = 'Ag. rodar no assistente';
RC.ETIQUETA_CONFERENCIA = 'Minuta do assistente – conferir';
RC.ETIQUETAS_ANTIGAS = [
  { novo: RC.ETIQUETA_RODAR, antigas: ['Ag. Minuta Claudio'] },
  { novo: RC.ETIQUETA_CONFERENCIA, antigas: ['Minuta Claudio - Conferência', 'Com minuta do assistente para conferência'] }
];
RC.RESPONSAVEL_SANEADORES = 'Isabele';            // quem roda os saneadores no assistente
RC.CONTA_AUTOMACAO = 'quintavaradefamilia';       // conta do sistema: fica no cartão enquanto o saneador aguarda o assistente

RC.EQUIPE_PADRAO = [
  { nome: 'Aline',   apelidos: ['aline'],          trello: '', login: '08782859973.asr' },
  { nome: 'Gustavo', apelidos: ['gustavo'],        trello: '', login: '09159877910' },
  { nome: 'Isabele', apelidos: ['isa', 'isabele'], trello: '', login: '05551294978.asr' },
  { nome: 'Jessica', apelidos: ['jessica'],        trello: '', login: '04779859980.asr' },
  { nome: 'Lilian',  apelidos: ['lilian'],         trello: '', login: '05183302901.asr' },
  { nome: 'Maicon',  apelidos: ['maicon'],         trello: '', login: '07162575994.asr' }
];

// Vínculos herdados: apelido de quem saiu do gabinete -> assessor da equipe que herdou os vinculados.
// Vale sempre, mesmo que as Opções salvas tenham outra lista de apelidos.
RC.VINCULO_HERDADO = {
  'bia':     { assessor: 'Isabele', origem: 'Beatriz Brelaz' },
  'beatriz': { assessor: 'Isabele', origem: 'Beatriz Brelaz' }
};

// v2.7.4 – Feriados forenses (dias sem rodada). Editável nas Opções; esta é a lista padrão.
// 2026: Decreto Judiciário TJPR nº 621/2025 (arts. 1º a 3º, incluindo os dias com expediente suspenso e o 08/09 de Curitiba).
// Recesso forense: 20/12 a 06/01. 2027: só as datas fixas/certas – conferir quando o TJPR publicar o decreto de 2027.
RC.FERIADOS_PADRAO = [
  '01/01/2026', '16/02/2026', '17/02/2026', '02/04/2026', '03/04/2026', '20/04/2026', '21/04/2026', '01/05/2026',
  '04/06/2026', '05/06/2026', '07/09/2026', '08/09/2026', '12/10/2026', '30/10/2026', '02/11/2026', '20/11/2026',
  '18/12/2026', '20/12/2026 a 06/01/2027',
  '08/02/2027', '09/02/2027', '25/03/2027', '26/03/2027', '21/04/2027', '27/05/2027', '07/09/2027', '08/09/2027',
  '12/10/2027', '02/11/2027', '15/11/2027', '20/12/2027 a 06/01/2028'
];
// Converte a lista (uma data "dd/mm/aaaa" ou um intervalo "dd/mm/aaaa a dd/mm/aaaa" por item) num Set de "aaaa-mm-dd".
RC.setFeriados = function (lista) {
  var s = new Set();
  function iso(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function data(t) { var m = String(t).match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/); return m ? new Date(+m[3], +m[2] - 1, +m[1]) : null; }
  (lista || RC.FERIADOS_PADRAO).forEach(function (l) {
    var p = String(l).split(/\s+(?:a|até|-|–)\s+/i), ini = data(p[0]), fim = p[1] ? data(p[1]) : ini;
    if (!ini || !fim) return;
    for (var d = new Date(ini); d <= fim; d.setDate(d.getDate() + 1)) s.add(iso(d));
  });
  return s;
};
RC.ehFeriado = function (d, lista) {
  d = d || new Date();
  var iso = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  return RC.setFeriados(lista).has(iso);
};

// Cor de capa de cada assessor no Trello.
RC.COR_CAPA = { Aline: 'pink', Gustavo: 'lime', Isabele: 'purple', Jessica: 'orange', Lilian: 'yellow', Maicon: 'blue' };

// Login do Projudi ("por 07162575994.asr" na coluna Pré-análise) → nome da equipe.
RC.nomePorLogin = function (login, equipe) {
  var dig = function (x) { return String(x || '').replace(/\D/g, ''); };
  var l = dig(login);
  if (!l) return null;
  var p = equipe.find(function (e) { return e.login && dig(e.login) === l; });
  return p ? p.nome : null;
};

// Sentença de mérito (Z2 - SENTENÇA): não entra na divisão do dia.
RC.LOC_SENTENCA_MERITO = '178792';
// Saneadores também não são distribuídos na hora (vão para o agrupador "Saneadores").
RC.LOC_SANEADORA = '178790';
RC.ASSESSOR_SENTENCAS = 'Maicon';

// Para onde vai cada processo: 'fora' (suspeição/impedimento), 'banco' (sentença de mérito sem vínculo,
// ou vinculada ao Maicon), 'sentVinc' (sentença de mérito vinculada a outro assessor da equipe) ou 'divisao'.
RC.destino = function (it) {
  if (it.impedimento) return 'fora';
  if (it.locId === RC.LOC_SANEADORA) return 'saneador';
  if (it.locId === RC.LOC_SENTENCA_MERITO) {
    if (!it.vinculo) return 'banco';
    if (it.vinculo.naEquipe) return it.vinculo.assessor === RC.ASSESSOR_SENTENCAS ? 'banco' : 'sentVinc';
  }
  return 'divisao';
};

// Pedidos que devem voltar a quem fez a decisão anterior (juntados depois da última decisão).
RC.PEDIDOS = [
  { re: /EMBARGOS DE DECLARA/, tipo: 'Embargos de declaração' },
  { re: /RECONSIDERA/, tipo: 'Pedido de reconsideração' },
  { re: /ESCLARECIMENTO|AJUSTE/, tipo: 'Pedido de ajuste/esclarecimento (saneador)' },
  { re: /RETRATA/, tipo: 'Pedido de exercício do juízo de retratação' },
  { re: /(COMUNICA|INTERPOSI)[^]*AGRAVO|AGRAVO[^]*(COMUNICA|INTERPOSI)/, excl: /DECIS[AÃ]O MONOCR|AC[OÓ]RD[AÃ]O|JULGAMENTO|RESULTADO/,
    tipo: 'Agravo – comunicação de interposição (conferir se há pedido expresso de retratação)' }
];
RC.LISTA_FINAL = 'Minuta inserida';
// v2.8.0: coluna de fase onde o assessor coloca o processo que está minutando (nunca é dado em compensação).
RC.LISTA_MINUTANDO = 'Minutando';

RC.MAGISTRADA = 'joslaine gurmini nogueira';

RC.NUM_RE = /\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}/;

RC.norm = function (s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/\s+/g, ' ').trim();
};
RC.txt = function (el) {
  return el ? el.textContent.replace(/ /g, ' ').replace(/\s+/g, ' ').trim() : '';
};
RC.escRe = function (s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); };
RC.sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
RC.dd = function (n) { return String(n).padStart(2, '0'); };
RC.hoje = function () { var d = new Date(); return RC.dd(d.getDate()) + '/' + RC.dd(d.getMonth() + 1) + '/' + d.getFullYear(); };
RC.agora = function () { var d = new Date(); return RC.dd(d.getHours()) + ':' + RC.dd(d.getMinutes()); };
RC.parseDataBR = function (s) {
  var m = String(s || '').match(/(\d{2})\/(\d{2})\/(\d{4})(?:\D+(\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) return 0;
  return new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)).getTime();
};

// Próximo dia útil depois de "de" (seg–sex, fora os feriados), em dd/mm/aaaa.
RC.proximoDiaUtil = function (feriados, de) {
  var d = new Date((de || new Date()).getTime());
  do { d.setDate(d.getDate() + 1); } while (d.getDay() === 0 || d.getDay() === 6 || RC.ehFeriado(d, feriados));
  return RC.dd(d.getDate()) + '/' + RC.dd(d.getMonth() + 1) + '/' + d.getFullYear();
};
// v3.1.1: data gravada pela busca automática. Do meio-dia em diante ela prepara o próximo dia útil; antes, o próprio dia.
RC.dataDaAutomatica = function (feriados, quando) {
  var d = quando || new Date();
  if (d.getHours() >= 12) return RC.proximoDiaUtil(feriados, d);
  return RC.dd(d.getDate()) + '/' + RC.dd(d.getMonth() + 1) + '/' + d.getFullYear();
};

// v3.1.2: dia para o qual a busca trabalha. Do meio-dia em diante é o dia seguinte (a busca de domingo à noite
// prepara a segunda); antes, o próprio dia. Com "só em dias úteis", ela só roda se esse dia for útil.
RC.diaAtendido = function (quando) {
  var d = new Date((quando || new Date()).getTime());
  if (d.getHours() >= 12) d.setDate(d.getDate() + 1);
  return d;
};
RC.buscaTemExpediente = function (feriados, quando) {
  var d = RC.diaAtendido(quando);
  return !(d.getDay() === 0 || d.getDay() === 6 || RC.ehFeriado(d, feriados));
};

RC.pool = async function (itens, n, fn) {
  var i = 0;
  var workers = Array.from({ length: Math.min(n, itens.length) }, async function () {
    while (i < itens.length && !RC.parar) { var k = i++; await fn(itens[k], k); }
  });
  await Promise.all(workers);
};

RC.contextoOk = function () {
  try { return !!(chrome.runtime && chrome.runtime.id); } catch (e) { return false; }
};
RC.MSG_RECARREGAR = 'A extensão foi atualizada ou recarregada. Aperte F5 nesta página do Projudi (ou entre de novo) e tente outra vez.';

RC.getConfig = async function () {
  if (!RC.contextoOk()) throw new Error(RC.MSG_RECARREGAR);
  var c = await chrome.storage.local.get(['equipe', 'trelloBoard', 'incluirLembretes', 'enviarAuto', 'trelloKey', 'trelloToken', 'distSimulacao', 'estagiarios', 'feriados', 'responsavelSaneadores', 'contaAutomacao']);
  return {
    // Completa logins que não estão nas Opções salvas com os padrões (pelo nome).
    equipe: (Array.isArray(c.equipe) && c.equipe.length ? c.equipe : RC.EQUIPE_PADRAO).map(function (e) {
      if (e.login) return e;
      var d = RC.EQUIPE_PADRAO.find(function (x) { return x.nome === e.nome; });
      return Object.assign({}, e, { login: d ? d.login : '' });
    }),
    trelloBoard: c.trelloBoard || '',
    feriados: Array.isArray(c.feriados) && c.feriados.length ? c.feriados : RC.FERIADOS_PADRAO,
    distSimulacao: c.distSimulacao !== false,
    estagiarios: Array.isArray(c.estagiarios) && c.estagiarios.length ? c.estagiarios : ['Gustavo'],
    responsavelSaneadores: c.responsavelSaneadores || RC.RESPONSAVEL_SANEADORES,
    contaAutomacao: c.contaAutomacao || RC.CONTA_AUTOMACAO,
    incluirLembretes: !!c.incluirLembretes,
    enviarAuto: !!c.enviarAuto,
    trelloPronto: !!(c.trelloKey && c.trelloToken && c.trelloBoard)
  };
};

RC.boardIdDe = function (s) {
  s = String(s || '').trim();
  var m = s.match(/trello\.com\/b\/([A-Za-z0-9]+)/);
  if (m) return m[1];
  return /^[A-Za-z0-9]{6,32}$/.test(s) ? s : '';
};


// Torna um painel arrastável pelo cabeçalho e lembra a posição (por painel).
RC.arrastavel = function (painel, alca, chave) {
  try {
    var pos = JSON.parse(localStorage.getItem('rc-pos-' + chave) || 'null');
    if (pos) { painel.style.left = pos.x + 'px'; painel.style.top = pos.y + 'px'; painel.style.right = 'auto'; painel.style.bottom = 'auto'; }
  } catch (e) { /* sem posição salva */ }
  alca.style.cursor = 'move';
  alca.title = 'Arraste para mover';
  alca.addEventListener('mousedown', function (ev) {
    if (ev.button !== 0 || (ev.target.closest && ev.target.closest('button,input,label'))) return;
    ev.preventDefault();
    var r = painel.getBoundingClientRect(), dx = ev.clientX - r.left, dy = ev.clientY - r.top;
    function mover(e) {
      var x = Math.min(Math.max(0, e.clientX - dx), window.innerWidth - 60);
      var y = Math.min(Math.max(0, e.clientY - dy), window.innerHeight - 30);
      painel.style.left = x + 'px'; painel.style.top = y + 'px'; painel.style.right = 'auto'; painel.style.bottom = 'auto';
    }
    function soltar() {
      document.removeEventListener('mousemove', mover); document.removeEventListener('mouseup', soltar);
      try { localStorage.setItem('rc-pos-' + chave, JSON.stringify({ x: parseInt(painel.style.left, 10), y: parseInt(painel.style.top, 10) })); } catch (e) { /* ok */ }
    }
    document.addEventListener('mousemove', mover); document.addEventListener('mouseup', soltar);
  });
};
