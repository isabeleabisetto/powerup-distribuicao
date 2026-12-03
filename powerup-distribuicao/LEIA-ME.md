# Power-Up "Distribuição – 5ª Vara de Família"

Quatro botões dentro do Trello, sem nada para instalar no computador de ninguém:

- **Regra do dia** (topo do quadro, só para quem distribui): formulário com uma linha por pessoa, já preenchido com a última regra, prévia da distribuição e botão "Aplicar". As colunas "Saneador (gera minutas)" e "Saneador (conferência)" marcam quem gera e quem confere; o número na conferência é o limite por dia.
- **Saneadores prontos** (topo do quadro, para quem distribui e quem está marcado como quem gera): lista os cartões sem dono de "Decisão Saneadora" e distribui os marcados para conferência, com vez própria.
- **Desde a v3.1.0:** o botão "Saneadores prontos" virou **"Saneadores rodados"** (quadro) e **"Saneador rodado"** (cartão): troca "Ag. rodar no assistente" por "Minuta do assistente – conferir" e avisa no RESUMO. A distribuição para conferência sai ao aplicar a **Regra do dia**. A coluna "gera minutas" saiu (`responsavelSaneadores` no `config.js`), "Ausente" virou "Férias" e há a coluna "Ausente (1 dia)". "Pedir compensação" vale também em "Decisão Saneadora". Onde o texto abaixo divergir, vale este item.
- **Pedir compensação** (no cartão, nas colunas de tipo e em "Minutando"): motivo e assessor em listas, mostra qual cartão volta em troca e faz a compensação na hora. Sem cartão para trocar, só abre pendência se quem recebe alterna aquele tipo no dia.
- **Reclassificar** (no cartão, nas colunas de tipo, para quem está com ele ou distribui): Saneador, Sentença de mérito ou ED de sentença de mérito.

As regras são as mesmas da extensão: o Power-Up usa uma cópia do `distribuir.js` da extensão (v2.9.0). Ele escreve no RESUMO DO DIA os mesmos comentários de hoje (a regra, "Distribuição aplicada… Próximo na vez", "Compensação feita – …"), então a extensão continua sabendo quem está na vez e não repete nada. As duas podem funcionar juntas.

## O que vai em cada arquivo

| Arquivo | Para quê |
|---|---|
| `js/config.js` | **O único que você edita**: chave da API, quem distribui, estagiários, equipe |
| `index.html`, `js/conector.js` | Dizem ao Trello quais botões mostrar |
| `regra.html`, `js/regra.js` | Tela da regra do dia |
| `compensacao.html`, `js/compensacao.js` | Tela da compensação |
| `saneadores.html`, `js/saneadores.js` | Tela "Saneadores prontos" |
| `reclassificar.html`, `js/reclassificar.js` | Tela "Reclassificar" |
| `js/api.js`, `js/pagina.js` | Ligação com a API do Trello e autorização |
| `js/motor/` | Cópia do motor da extensão (com ajustes mínimos, marcados com "Power-Up") |
| `teste/teste.js` | Teste automático contra um quadro simulado (`node teste/teste.js`) |

## Instalação (uma vez, uns 20 minutos)

### 1. Publicar os arquivos no GitHub Pages (gratuito)

1. Crie uma conta em github.com (se ainda não tiver).
2. Clique em **New repository**, dê o nome `powerup-distribuicao`, deixe **Public** e crie.
3. Na página do repositório, clique em **uploading an existing file** e arraste **todo o conteúdo** desta pasta (as pastas `css`, `icones`, `js`, `teste` e os arquivos `.html`). Clique em **Commit changes**.
4. Vá em **Settings > Pages**. Em "Branch", escolha `main` e a pasta `/ (root)`. Salve.
5. Em 1 ou 2 minutos aparece o endereço, no formato `https://SEU-USUARIO.github.io/powerup-distribuicao/`. Guarde.

O repositório é público, mas não contém dados de processos: só o código, os nomes da equipe e os usuários do Trello. Os logins do Projudi não vão para cá.

### 2. Registrar o Power-Up no Trello

1. Abra **trello.com/power-ups/admin** e escolha a área de trabalho do quadro.
2. Clique em **New** e preencha:
   - Nome: `Distribuição 5ª Vara`
   - **Iframe connector URL**: o endereço do passo 1 (terminando em `/`)
3. Na aba **Capabilities**, ligue: **Board buttons**, **Card buttons**, **Authorization status** e **Show authorization**.
4. Na aba **API key**, gere a chave. Em **Allowed origins**, adicione `https://SEU-USUARIO.github.io`.

### 3. Colocar a chave no `config.js`

1. No GitHub, abra `js/config.js`, clique no lápis (editar).
2. Troque `COLE_AQUI_A_CHAVE_DA_API` pela chave do passo 2.4.
3. Confira a lista `distribuidores` (hoje: Lilian, Jessica, Maicon e Isabele). Clique em **Commit changes**.

### 4. Ativar no quadro TESTE

1. Abra o quadro **TESTE – Distribuição Projudi**.
2. Clique em **Power-Ups > Personalizado (Custom)** e adicione **Distribuição 5ª Vara**.
3. Na primeira vez que cada pessoa clicar num dos botões, o Trello pede **Autorizar**. É uma vez só por pessoa.

## Como testar no quadro TESTE

- A extensão não aponta para o quadro TESTE, então ali só o Power-Up age.
- **Regra do dia** só distribui cartões **sem** " · Nome" no título. Para testar, apague o nome de alguns cartões nas colunas de tipo (deixe só o número).
- A regra só é aplicada no dia do RESUMO. Em outro dia, crie à mão, na coluna "Resumo do dia", um cartão chamado `RESUMO DO DIA – dd/mm/aaaa` com a data do dia.
- O quadro copiado não tem os comentários antigos. Então, no primeiro teste, a alternância começa pelo primeiro nome em ordem alfabética, sem pendências.
- **Pedir compensação**: abra um cartão que esteja com você, clique no botão, escolha motivo e assessor. A tela mostra qual cartão volta antes de confirmar.

## Quando passar para o quadro de verdade

Basta adicionar o Power-Up no quadro "Distribuição Projudi" (passo 4). Os comandos digitados no RESUMO continuam funcionando pela extensão, para quem preferir.

## Atualizar o motor quando a extensão mudar

Se as regras da extensão mudarem, copie o novo `distribuir.js` e o `trello.js` para `js/motor/` e refaça os ajustes marcados com "Power-Up" (são poucas linhas). Depois rode `node teste/teste.js` para conferir.
