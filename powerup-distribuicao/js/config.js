// =====================================================================
//  CONFIGURAÇÃO DO POWER-UP "Distribuição – 5ª Vara de Família"
//  É o único arquivo que normalmente precisa ser editado.
// =====================================================================
var CONFIG = {
  // Nome que aparece na tela de autorização do Trello.
  appName: 'Distribuição 5ª Vara',

  // Chave da API do Power-Up (trello.com/power-ups/admin > seu Power-Up > Chave de API).
  appKey: 'a3ce92fc46a0de0c85f5ef62c675d84a',

  // Quem vê o botão "Regra do dia" e pode aplicar a distribuição (nomes da equipe abaixo).
  // Lista vazia [] = todos da equipe.
  distribuidores: ['Lilian', 'Jessica', 'Maicon', 'Isabele'],

  // Estagiários (mesmo papel que nas Opções da extensão).
  estagiarios: ['Gustavo'],

  // Usuário do Trello da conta usada pela extensão (a que posta a rodada automática).
  // Os comentários dessa conta não contam como troca manual, igual na extensão.
  contaAutomacao: 'quintavaradefamilia',

  // Quem roda os saneadores no assistente.
  responsavelSaneadores: 'Isabele',
  
  // true = não altera cartões; só comenta "[SIMULAÇÃO] ..." no RESUMO (igual ao modo simulação da extensão).
  simulacao: false,

  // Equipe: nome, apelidos e usuário do Trello (opcional; sem ele, vale o primeiro nome do perfil).
  // Os logins do Projudi NÃO ficam aqui: este arquivo fica num site público.
  equipe: [
    { nome: 'Aline',   apelidos: ['aline'],          trello: '' },
    { nome: 'Gustavo', apelidos: ['gustavo'],        trello: '' },
    { nome: 'Isabele', apelidos: ['isa', 'isabele'], trello: 'isabelecristinadeandrade' },
    { nome: 'Jessica', apelidos: ['jessica'],        trello: '' },
    { nome: 'Lilian',  apelidos: ['lilian'],         trello: 'lilianaidetebinkagoncalves' },
    { nome: 'Maicon',  apelidos: ['maicon'],         trello: '' }
  ]
};
