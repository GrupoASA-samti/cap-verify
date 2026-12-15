# Aplicação web — Etapa 2: busca de municípios e seleção de vários

## Status: implementado e validado na interface em 06/11/2026

Escopo: **só busca, seleção e visualização da lista selecionada.** Nenhuma
consulta das fontes (Siconfi, CAPAG, CAUC) é feita a partir da lista; isso é a
etapa 3. A consulta de um município por código IBGE (etapa 1) continua igual.
Nenhum conector foi alterado.

## O que foi feito

- **Lista de municípios em cache** (`src/app/municipios.js`), obtida com a função
  `listarMunicipios()` do conector IBGE (API de Localidades), usada sem
  alteração. Hoje: **5.571 registros** (5.569 municípios com prefeitura + 2
  unidades sem prefeitura, ver "Revisão 1" abaixo) e **27 UFs** (inclui o DF),
  sem códigos repetidos.
- **Busca** por nome (todas as palavras, sem acento nem diferença de
  maiúsculas; "embu guacu" acha "Embu-Guaçu"), por **código IBGE** (prefixo de
  dígitos) e/ou por **UF**. A ordem põe o nome igual primeiro, depois o que
  começa com o texto e depois o que contém; dentro disso, alfabética. Sem texto
  e sem UF não devolve nada (não despeja a lista inteira). Mostra no máximo 20
  resultados (limite configurável até 50) e informa o total ("Mostrando 20 de
  367…").
- **Seleção de vários municípios:** botão "Adicionar"/"Selecionado ✓" em cada
  resultado (alterna), lista "Municípios selecionados (N)" com **nome, UF e
  código IBGE visíveis**, "Remover" por item e "Remover todos" com confirmação
  em dois cliques. Limite de **100** municípios por seleção nesta versão
  (escolha minha, para manter a lista gerenciável até o lote da etapa 3; pode
  ser mudado).
- **A seleção persiste** no navegador (`localStorage`), com validação ao
  carregar: descarta entradas com código fora de 7 dígitos, UF fora do padrão,
  nome vazio/longo demais ou repetidas. Se o navegador não permitir
  armazenamento, a seleção vale até recarregar a página.
  *(Descrição desta etapa em 06/11/2026. **Desde 03/12/2026 a seleção fica num arquivo
  local**, não no navegador: ver "Revisão 2".)*
- Acessibilidade básica: rótulos nos campos, `aria-label` completo nos botões,
  `aria-pressed` no alternar, regiões `aria-live` para as mensagens e foco
  levado ao próximo item depois de remover.

### API nova (local)
- `GET /api/municipios?busca=…&uf=…&limite=…` → `{ total, itens[{codigoIbge,
  nome, uf, ufNome}], consultaVazia, meta }`.
- `GET /api/ufs` → `{ ufs[{sigla, nome}], meta }`.
- `meta`: fonte, URL de origem, **data de coleta** da lista, origem
  (`api` | `arquivo` | `memoria` | `cache-antigo`), total e `desatualizado`.
- Validações: busca até 60 caracteres, UF com 2 letras, limite numérico; erro
  400 com mensagem. Lista indisponível → 503.

### Cache da lista
- Dois níveis: memória e arquivo `cache/municipios.json` (pasta nova **ignorada
  pelo Git**). Validade de **7 dias**, contada pela data de coleta gravada.
- O servidor aquece o cache ao iniciar, sem bloquear.
- A resposta do IBGE só é gravada se for válida (mínimo de 5.000 municípios,
  código de 7 dígitos, UF e nome presentes). Gravação atômica (arquivo
  temporário + renomear). Limite de 30 s para o IBGE responder.
- Se a lista vencer e o IBGE não responder, usa a **cópia antiga** e mostra
  "ATENÇÃO: lista desatualizada" com o motivo. Sem cache e sem rede: erro claro,
  sem inventar lista.

## Como rodar
```
npm.cmd run web
```
Abra `http://127.0.0.1:3000`. Digite um nome ou código, escolha a UF se quiser,
use "Adicionar" e confira a lista de selecionados.

## O que foi executado (06/11/2026)

**Módulo e cache (com a API real do IBGE):** 1ª carga em ~0,6 s (origem `api`),
2ª em 1 ms (`memoria`); após reiniciar o servidor, origem `arquivo`. Buscas:
"taua" → Tauá-CE e Santo Antônio do Tauá-PA; "sao paulo" → São Paulo-SP primeiro;
"2313302" → Tauá; prefixo "23133" → Tauá e Tejuçuoca; UF=CE → 184 municípios;
"sao" → 367 resultados (corta em 5/20/50); "zzzz" → 0; sem texto e sem UF → 0.
**Cenários de falha:** cache vencido + rede simulada fora do ar → usa o cache
antigo e marca `desatualizado: true`; sem cache + sem rede → erro e nenhum
arquivo criado; arquivo de cache corrompido → ignora e baixa de novo.
**API:** UF inválida, limite não numérico e busca com 61 caracteres → 400;
Host falso → 403; POST → 405.
**Interface (navegador do app):** 27 UFs carregadas; busca "taua", "sao paulo"
e "sobral" com UF=CE; adicionei Tauá, São Paulo e Sobral (contador 3, UF e
código visíveis); removi São Paulo (foco foi para o próximo item); recarreguei a
página e a seleção voltou; "Remover todos" pediu confirmação e esvaziou a lista;
seleção **adulterada** no `localStorage` (nome com HTML, código curto, UF em
minúsculas, repetidas, valores que não são objetos) → entradas inválidas
descartadas, o HTML apareceu como texto e nenhum elemento ou script foi criado.
Sem erros no console. **Consulta por código (etapa 1)** de Tauá: os 4 blocos
`ok`, em 12,1 s.

## Revisão 1: unidades "Sem prefeitura" (decisão do usuário, 06/11/2026)

**Conferência da lista (somente leitura, antes do ajuste).** A API de Localidades
devolve 5.571 registros, idênticos aos 5.571 da tabela SIDRA 6579 (população) do
IBGE. A contagem do IBGE hoje é 5.569 municípios + 1 distrito federal + 1
distrito estadual (isso vem de uma busca web sobre o comunicado do IBGE, cuja
página não consegui abrir, HTTP 403; mas as listas do Tesouro batem): CAUC tem
5.569 códigos (faltam Brasília e Noronha), o Siconfi tem 5.570 entes municipais
(falta só Noronha; traz Brasília como ente municipal e o "Distrito Federal" como
ente distrital) e a planilha CAPAG tem 5.568 (faltam Brasília, Noronha e Boa
Esperança do Norte-MT, município novo ainda fora da planilha de 01/09/2026).
Nenhum código das fontes do Tesouro está ausente da API do IBGE.

**As duas unidades sem prefeitura** (lista fixa em `SEM_PREFEITURA`,
`src/app/municipios.js`; nunca deduzida por UF nem por presença em outras
fontes):
- **Brasília (5300108), DF:** o Distrito Federal não se divide em municípios
  (Constituição, art. 32); o Governo do DF acumula as funções de estado e de
  município. (O art. 32 é conhecimento geral; não o abri nesta sessão.)
- **Fernando de Noronha (2605459), PE:** o IBGE (Divisão Territorial do Brasil,
  PDF da biblioteca do IBGE) diz que hoje é "um Distrito Estadual, administrado
  por Pernambuco".

**Comportamento no seletor:**
- Continuam aparecendo na busca (por nome, código ou UF), com a etiqueta
  **"Sem prefeitura"** e uma explicação, **sem botão de adicionar**. A seleção
  também recusa essas unidades (defesa no código) e **retira** da seleção salva
  qualquer uma que já estivesse lá.
- Os demais **5.569 municípios continuam selecionáveis**, inclusive Boa Esperança
  do Norte, mesmo que uma fonte (como o CAPAG) ainda não tenha dados dele.
- A API devolve `semPrefeitura` e `motivoSemPrefeitura` em cada item, e no
  `meta`: `total` (5.571 registros), `totalComPrefeitura` (5.569) e a lista
  `semPrefeitura`. A linha de rodapé da busca mostra essa composição.
- A **consulta por código** (etapa 1) não mudou: digitando 5300108 ou 2605459,
  cada fonte mostra o seu motivo (Brasília: IBGE ok; Siconfi, CAPAG e CAUC
  indisponíveis).

**Validação (06/11/2026):** na API, "brasilia" → Brasília-DF `[SEM PREFEITURA]` e
Brasília de Minas (normal); "noronha" → Fernando de Noronha-PE `[SEM PREFEITURA]`
e Olímpio Noronha-MG (normal); UF=DF → só Brasília; busca "boa esperanca do
norte" → selecionável; `meta` com 5.571/5.569/2. Na interface: Brasília e
Fernando de Noronha aparecem com "Sem prefeitura" e **0 botões**; Boa Esperança
do Norte, Tauá e Sobral foram adicionados com clique (contador 3, armazenamento
com os 3 códigos); uma seleção antiga com Brasília e Noronha foi purgada ao
carregar ("2 unidade(s) sem prefeitura foram retiradas da seleção salva"); a
remoção e o filtro por UF=DF funcionaram; a consulta por código de Tauá
continuou com os 4 blocos `ok`. Sem erros no console.

## Revisão 2: seleção salva neste computador (opção A, 03/12/2026)

**Motivo.** No pacote portátil o perfil do Edge é temporário e a porta muda a cada abertura, então o `localStorage` não
sobrevivia entre aberturas.

**Local.** `selecao-municipios.json` na pasta de preferências, separada de `dados/` e `exportacoes/`:

| Como o aplicativo roda | Arquivo |
|---|---|
| Pacote portátil | `%LOCALAPPDATA%\ConsultaPrefeituras\preferencias\selecao-municipios.json` (fora do pacote) |
| Com `APP_DADOS` definida | `<APP_DADOS>\preferencias\selecao-municipios.json` |
| `npm.cmd run web` | `preferencias/selecao-municipios.json` na pasta do projeto (fora do Git e dos backups) |

`PREFERENCIAS_DIR` (caminho absoluto) vence as outras regras, como `DADOS_DIR` faz para os dados.

**Conteúdo (e só isto):**

```json
{ "versao": 1, "municipios": [ { "codigoIbge": "2399999", "nome": "Município Fictício de Teste", "uf": "CE", "ufNome": "Ceará" } ] }
```

Não há resultados de consultas, responsáveis, observações nem dados das rotas do Google. A seleção não vai para o Excel
por si, para as conferências manuais nem para o `localStorage`.

**Comportamento:**
- A tela **carrega a seleção antes** de liberar "Adicionar", "Remover" e "Remover todos", e nada é gravado antes disso
  (a lista salva não é substituída por uma vazia).
- Arquivo ausente = seleção vazia (ler não cria nada). "Remover todos" grava uma lista vazia.
- Cada mudança envia a lista inteira; as gravações são **em série** e **atômicas** (arquivo temporário e troca).
- Limites: até 100 municípios, código de 7 dígitos, só os quatro campos, nome até 100 caracteres, sem repetidos, arquivo
  até 128 KB. **Brasília e Fernando de Noronha** são recusados na gravação; se aparecerem num arquivo, ficam de fora, com aviso.
- `GET /api/selecao` e `PUT /api/selecao` (corpo `{ "municipios": [...] }`, JSON, origem local).

**Avisos na tela:**

| Situação | O que acontece com o arquivo | Na tela |
|---|---|---|
| Não deu para carregar (servidor) | Nada | Botões desativados e "Tentar carregar de novo" |
| Gravação falhou | O anterior continua inteiro | "A seleção NÃO foi salva", a seleção da janela é mantida e há "Tentar salvar de novo" |
| JSON inválido ou fora do formato | Copiado para `selecao-municipios.corrompido-AAAAMMDD-HHMMSS-mmm.json` (sem sobrescrever cópias) e retirado do lugar | Aviso; a seleção começa vazia. Desde 15/12/2026 a visualização simplificada não mostra o nome nem o caminho do arquivo (a detalhada mostra a mensagem completa); só apresentação, teste escrito e NÃO executado |
| Versão desconhecida | **Intacto**; gravação bloqueada até alguém resolver | Aviso; dá para selecionar nesta janela, sem salvar |
| Arquivo ilegível (acesso negado etc.) | Intacto; gravação bloqueada | Aviso; depois de resolver, fechar e abrir |

**Migração da seleção antiga (`npm.cmd run web`).** Só quando ainda **não existe arquivo**: a lista do `localStorage` é
enviada ao servidor e a chave `municipiosSelecionados.v1` é removida **somente depois** da gravação confirmada. Se falhar,
a chave fica. Como o `localStorage` depende do endereço e da porta, só migra quem abrir no mesmo endereço de antes. O pacote
portátil não depende disso.

**Limitações:**
- Com duas abas ou janelas abertas, vale a **última gravação**.
- Uma mudança feita no instante de fechar a janela pode não ser salva.
- Para sair do estado "versão desconhecida", é preciso mover ou apagar o arquivo à mão (o aplicativo não apaga).
- As cópias de quarentena da seleção **não** entram no aviso de 90 dias e nunca são apagadas.
- Sem backup: perda do computador = perda da seleção.
- Os códigos são conferidos pelo formato (7 dígitos), não contra a lista do IBGE.

**Validação (03/12/2026, só dados fictícios ou públicos, Google desligado, nenhuma chamada externa):** testes
`tests/unitarios/selecao-armazenamento.test.js`, `selecao-rotas.test.js` (servidor real isolado) e
`selecao-interface.test.js` (página num DOM de teste); suíte 516 de 516; pacote portátil com Edge falso 31 de 31, com a
seleção gravada numa abertura e lida na seguinte, em outra porta. No navegador embutido do aplicativo de desktop, com o
servidor isolado: a seleção voltou depois de recarregar e o aviso de versão desconhecida apareceu.

**Verificação com janela real do Edge, pelo usuário (03/12/2026):** `testar-pacote.js --janela-selecao`, pacote portátil, dados
fictícios. Saída colada por ele: 42 de 42, com a seleção gravada na 1ª janela e mantida na 2ª, em outra porta; ele informa que o
município fictício apareceu em "Municípios selecionados" na 2ª janela. O assistente não viu as janelas.

## O que não foi confirmado

- Nove códigos do IBGE não passam na minha verificação de dígito verificador
  (Bom Princípio do Piauí, Brejo do Piauí, Canavieira, Quixaba, Cônego Marinho,
  Ponto Chique, Coronel Barros, Buriti de Goiás e Buritinópolis). Estão iguais na
  API e na tabela SIDRA, então foram mantidos como publicados; a fórmula é só uma
  checagem minha.
- Nomes que existem em mais de uma UF (240 casos) aparecem como itens diferentes,
  com UF e código para distinguir; não há desambiguação extra.
- Não testei seleção perto do limite de 100 pela interface, nem celular.
- A busca não usa "fuzzy" (erros de digitação não são corrigidos).
- "Sant'ana" acha também nomes que contêm as palavras "sant" e "ana" em qualquer
  lugar (ex.: "Barra de Santana"), mas com ranking mais baixo.
- Durante os testes, o portal do Tesouro Transparente falhou **de forma
  intermitente para esta máquina**, duas vezes (a primeira com timeout e
  `ECONNRESET` por alguns minutos; a segunda, uma consulta com "fetch failed"
  em CAPAG e CAUC). A consulta mostrou os dois como indisponíveis com o motivo e
  o resto continuou; a repetição logo depois deu os 4 blocos `ok` em 13,1 s, e 3
  rodadas de 2 requisições simultâneas ao CKAN responderam 200. Não sei a causa.
  Tentativas automáticas com espera ficam para a etapa 3.

## Segurança desta etapa

- Continua só em 127.0.0.1, com validação de `Host`, só GET/HEAD e CSP.
- Entradas novas (busca, UF, limite) validadas no servidor; a busca nunca vira
  URL nem caminho de arquivo.
- Nome e UF vindos da API e da seleção salva entram na página com
  `textContent`; a seleção salva é revalidada ao carregar (no servidor e na tela).
- O cache é gravado em `cache/` (ignorado pelo Git) e não guarda segredos; são
  dados públicos do IBGE.

## Próxima etapa

Etapa 3: consulta em lote dos municípios selecionados, com progresso, cache dos
arquivos nacionais de CAPAG e CAUC, timeout e concorrência limitada. **Exige
autorização explícita** para refatorar os conectores CAPAG e CAUC.
