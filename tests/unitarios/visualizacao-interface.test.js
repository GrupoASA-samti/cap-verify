// Visualizacao simplificada x detalhada da interface web.
// Roda os scripts REAIS da pagina (index.html + manual.js + rotas.js + app.js) num DOM de mentira (suporte-dom.js), com
// DADOS SIMULADOS: nenhuma rede, nenhum servidor, nenhum dado real, nenhuma chamada ao Google.
//   - a pagina SEMPRE abre (e reabre ao recarregar) no modo simplificado, sem ler nem gravar preferencia;
//   - o botao alterna nos dois sentidos, com os rotulos pedidos;
//   - no simplificado somem codigo IBGE, horarios, URLs de origem, JSON bruto e diagnosticos tecnicos; ficam municipio e
//     UF, indicadores, estados (ex.: indisponivel), a referencia (ano/periodo) e os avisos; no detalhado aparece tudo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { criarConsultor } from '../../src/app/consolidar.js';
import { abrirPagina, lerPublico, textoVisivel, normalizar } from './suporte-dom.js';

const SIMPLIFICADA = 'simplificada';
const DETALHADA = 'detalhada';
const modoDe = (pagina) => pagina.doc.body.getAttribute('data-visualizacao');
const alternar = (pagina) => pagina.elemento('alternar-visualizacao').disparar('click');
const ver = (pagina, id, modo) => normalizar(textoVisivel(pagina.elemento(id), modo));

// ------------------------------------------------------------------------------------------ dados simulados
const siconfiItem = (valor, extra = {}) => ({
  status: 'ok', valor, exercicio: 2026, periodicidade: 'Q', periodo: 2,
  fonte: 'Siconfi - RGF', dataColeta: '2026-11-06T10:00:00.000Z', urlOrigem: 'https://exemplo.test/rgf?id_ente=2313302', ...extra,
});
const transferenciasOk = (codigo) => ({
  status: 'ok', motivo: null, valor: 86.2, valorSemArredondar: 86.19699, unidade: '%', anoReferencia: 2025,
  rotulo: 'Transferências correntes (Percentual em relação às receitas correntes brutas realizadas)',
  rotuloNaApiDoPanorama: 'Transferências correntes brutas (Percentual em relação às receitas correntes brutas realizadas)',
  metodo: 'calculado a partir dos componentes oficiais', formula: 'transferências correntes ÷ receitas correntes × 100',
  fonte: 'IBGE, Finanças públicas (pesquisa 21)', codigoIbge: codigo, codigoNaApi: String(codigo).slice(0, 6), pesquisa: 21,
  componentes: {
    numerador: { indicador: 165612, rotulo: 'Transferências correntes', unidade: 'R$', valor: 412518643.81 },
    denominador: { indicador: 28144, rotulo: 'Receitas correntes', unidade: 'R$', valor: 478576619.3 },
  },
  dataColeta: '2026-11-14T10:00:00.000Z', urlOrigem: 'https://exemplo.test/ibge/pesquisa21/231330',
});
const transferenciasIndisponivel = (codigo) => ({
  ...transferenciasOk(codigo), status: 'indisponivel', valor: null, valorSemArredondar: undefined,
  motivo: 'sem dado de 2025 para calcular: o IBGE não tem o componente para este município. Não houve substituição por outro ano.',
  componentes: { numerador: { indicador: 165612, rotulo: 'Transferências correntes', unidade: 'R$', valor: null }, denominador: { indicador: 28144, rotulo: 'Receitas correntes', unidade: 'R$', valor: null } },
});

function dependencias({ indisponivel = false } = {}) {
  return {
    consultarMunicipio: async (c) => ({
      municipio: { codigoIbge: c, nome: 'Tauá', uf: { sigla: 'CE', nome: 'Ceará' }, fonte: 'IBGE - Localidades', dataColeta: '2026-11-06T10:00:00.000Z' },
      populacao: { valor: 65035, ano: 2026, dataReferencia: '01/07/2026', fonte: 'IBGE - SIDRA, tabela 6579', dataColeta: '2026-11-06T10:00:00.000Z', urlOrigem: 'https://exemplo.test/sidra/6579' },
      indicadores: { percentualTransferenciasCorrentes: indisponivel ? transferenciasIndisponivel(c) : transferenciasOk(c) },
    }),
    consultarIndicadoresFiscais: async () => ({
      percentualDespesaComPessoal: siconfiItem(38.02),
      percentualDclSobreRcl: indisponivel
        ? siconfiItem(null, { status: 'indisponivel', motivo: 'Linha do RGF ausente neste período.' })
        : { ...siconfiItem(-11.4958), dcl: -55932863, rcl: 486548617.17, colunaDcl: 'Até o 2º Quadrimestre' },
      percentualDclSobreRclAjustada: siconfiItem(-12.3),
    }),
    obterContextoCapag: async () => ({
      contexto: {},
      cache: { origem: 'cache-sem-revalidar', coletadoEm: '2026-11-06T09:00:00.000Z', idadeMs: 120000, aviso: 'Não foi possível revalidar o arquivo no CKAN; o arquivo guardado pode estar desatualizado.' },
    }),
    buscarClassificacaoCapag: async () => (indisponivel
      ? { status: 'indisponivel', motivo: 'Município fora da planilha do CAPAG.' }
      : { status: 'ok', classificacaoCapag: 'B', referenciaArquivo: '01/09/2026', exercicioOuAnoBase: 2025, nomeDoRecurso: 'CAPAG Municípios', dataArquivo: '2026-09-01', fonte: 'CKAN', dataColeta: '2026-11-06T09:00:00.000Z', urlRecurso: 'https://exemplo.test/capag.xlsx' }),
    obterContextoCauc: async () => ({ contexto: {}, cache: { origem: 'rede', coletadoEm: '2026-11-06T09:30:00.000Z', idadeMs: 0 } }),
    buscarSituacaoCauc: async () => ({
      status: 'ok', resumo: { totalDeItens: 28, comDataDeValidade: 27, semComprovacao: 0, desabilitados: 1 },
      itens: [
        { item: '1.1', descricao: 'Regularidade quanto a tributos', valorOriginal: '30/04/27', situacao: 'data-de-validade', dataDeValidade: '2027-04-30' },
        { item: '1.3', descricao: 'Regularidade do FGTS', valorOriginal: 'Desabilitado', situacao: 'desabilitado', dataDeValidade: null },
      ],
      dataDaPesquisa: '2026-11-06', dataArquivo: '2026-11-06T11:10:05', fonte: 'CKAN', dataColeta: '2026-11-06T09:30:00.000Z',
      populacaoCauc: '55755', codigoSiafi: '1567', abrangencia: 'CNPJ principal', urlRecurso: 'https://exemplo.test/cauc.csv',
    }),
  };
}
const consultarTaua = (opcoes) => criarConsultor(dependencias(opcoes))('2313302');

const loteSimulado = () => ({
  id: 'abcdef123456', estado: 'concluido', total: 2, concluidos: 2, emAndamento: 0, comAlgumaFonteIndisponivel: 1,
  concluidoEm: '2026-12-02T15:04:05.000Z',
  itens: [
    { codigoIbge: '2313302', nome: 'Tauá', uf: 'CE', estado: 'concluido', fontes: { ibge: { status: 'ok' }, siconfi: { status: 'ok' }, capag: { status: 'ok' }, cauc: { status: 'ok' } } },
    { codigoIbge: '2312908', nome: 'Sobral', uf: 'CE', estado: 'concluido', fontes: { ibge: { status: 'ok' }, siconfi: { status: 'ok' }, capag: { status: 'indisponivel', motivo: 'Município fora da planilha do CAPAG.' }, cauc: { status: 'ok' } } },
  ],
  arquivosNacionais: {
    capag: { emCache: true, coletadoEm: '2026-11-06T09:00:00.000Z', cargasDeRede: 1, usosDoCache: 2 },
    cauc: { emCache: true, coletadoEm: '2026-11-06T09:30:00.000Z', cargasDeRede: 1, usosDoCache: 2 },
  },
});

/** Texto que NUNCA pode aparecer no simplificado: so existe nos dados tecnicos. */
const TECNICOS = [/2313302/, /consulta feita em/i, /Coletado em/, /Fonte:/, /abrir origem/, /https?:\/\//, /Dados brutos/, /Terminou em/, /versão \d/i, /Detalhes/];

// ---------------------------------------------------------------------------------------- modo inicial
test('a página abre sempre no modo simplificado, com o botão "Mostrar informações detalhadas"', async () => {
  const html = await lerPublico('index.html');
  assert.match(html, /<body data-visualizacao="simplificada">/, 'o HTML já nasce simplificado (sem esperar o JavaScript)');
  assert.match(html, /<button type="button" id="alternar-visualizacao"[^>]*>Mostrar informações detalhadas<\/button>/, 'rótulo inicial do botão, igual no HTML');
  assert.match(html, /id="visualizacao-estado"[^>]*role="status"[^>]*aria-live="polite"/, 'a mudança de modo é anunciada a leitores de tela');

  const pagina = await abrirPagina();
  assert.equal(modoDe(pagina), SIMPLIFICADA);
  assert.equal(pagina.elemento('alternar-visualizacao').textContent, 'Mostrar informações detalhadas');
  assert.match(pagina.elemento('visualizacao-estado').textContent, /^Visualização simplificada/);
});

test('recarregar volta sempre ao simplificado: nada é lido nem gravado no navegador', async () => {
  const primeira = await abrirPagina();
  alternar(primeira);
  assert.equal(modoDe(primeira), DETALHADA);
  // A "recarga" e uma pagina NOVA; o armazenamento do navegador (se houvesse preferencia) seria o mesmo.
  const segunda = await abrirPagina();
  assert.equal(modoDe(segunda), SIMPLIFICADA, 'recarregou: simplificado, mesmo depois de ter ficado detalhado');
  assert.equal(segunda.elemento('alternar-visualizacao').textContent, 'Mostrar informações detalhadas');
  for (const pagina of [primeira, segunda]) {
    const chamadas = pagina.armazenamento.chamadas;
    assert.equal(chamadas.some(([operacao]) => operacao === 'setItem'), false, 'nenhuma gravação no localStorage');
    assert.deepEqual(chamadas.filter(([, chave]) => /visualiza|modo/i.test(chave)), [], 'nenhuma chave de preferência');
    assert.deepEqual(chamadas, [['getItem', 'municipiosSelecionados.v1'], ['removeItem', 'manualUltimoResponsavel.v1']], 'só o que já existia antes: ler a seleção e limpar a chave antiga');
  }
});

test('código: o modo não usa localStorage, sessionStorage, cookie nem IndexedDB', async () => {
  const app = (await lerPublico('app.js')).replace(/\/\/.*$/gm, '');
  const secao = app.slice(app.indexOf('const MODO_INICIAL'), app.indexOf('function renderCampo'));
  assert.ok(secao.includes('aplicarVisualizacao'), 'seção do modo encontrada');
  assert.doesNotMatch(secao, /localStorage|sessionStorage|indexedDB|document\.cookie|history\./);
  assert.match(secao, /const MODO_INICIAL = 'simplificada';/);
  assert.match(app, /aplicarVisualizacao\(MODO_INICIAL\);/, 'ao abrir, aplica o modo inicial');
  assert.deepEqual([...app.matchAll(/localStorage\.setItem\(([^,]+),/g)].map((m) => m[1].trim()), ['CHAVE_SELECAO'], 'a única gravação continua sendo a seleção de municípios');
});

// ------------------------------------------------------------------------------------------ alternancia
test('o botão alterna nos dois sentidos, com os rótulos e o aviso de cada modo', async () => {
  const pagina = await abrirPagina();
  const botao = pagina.elemento('alternar-visualizacao');
  const estado = pagina.elemento('visualizacao-estado');
  for (let volta = 1; volta <= 3; volta++) {
    alternar(pagina);
    assert.equal(modoDe(pagina), DETALHADA, `volta ${volta}: simplificado -> detalhado`);
    assert.equal(botao.textContent, 'Voltar à visualização simplificada');
    assert.match(estado.textContent, /^Visualização detalhada/);
    alternar(pagina);
    assert.equal(modoDe(pagina), SIMPLIFICADA, `volta ${volta}: detalhado -> simplificado`);
    assert.equal(botao.textContent, 'Mostrar informações detalhadas');
    assert.match(estado.textContent, /^Visualização simplificada/);
  }
  assert.equal(botao.getAttribute('type'), 'button');
  assert.equal(botao.hasAttribute('aria-pressed'), false, 'o rótulo já diz o estado: sem aria-pressed duplicado');
});

test('alternar não refaz a tela nem muda dados: só o atributo do body, o botão e o aviso', async () => {
  const pagina = await abrirPagina();
  const resultado = await consultarTaua();
  pagina.executar('globalThis.__r = null');
  pagina.contexto.__r = resultado;
  pagina.executar('renderResultado(__r, $("resultado"))');
  const antes = pagina.elemento('resultado').filhos.map((f) => f.textContent);
  const idsAntes = pagina.elemento('resultado').filhos;
  alternar(pagina); alternar(pagina); alternar(pagina);
  assert.deepEqual(pagina.elemento('resultado').filhos.map((f) => f.textContent), antes, 'o conteúdo (todo o DOM) é o mesmo');
  assert.deepEqual(pagina.elemento('resultado').filhos, idsAntes, 'os mesmos nós: nada foi redesenhado');
});

// ------------------------------------------------------------------------- visibilidade: resultado do municipio
test('resultado do município: simplificado mostra nome, UF, indicadores, referência e avisos; esconde os dados técnicos', async () => {
  const pagina = await abrirPagina();
  pagina.contexto.__r = await consultarTaua();
  pagina.executar('renderResultado(__r, $("resultado"))');
  const secao = pagina.elemento('resultado');

  const simples = normalizar(textoVisivel(secao, SIMPLIFICADA));
  for (const esperado of [
    'Tauá — CE', 'IBGE', 'Siconfi (RGF)', 'CAPAG (Tesouro Nacional)', 'CAUC (Tesouro Nacional)',
    'População estimada', '65.035', 'Referência: 2026 (data de referência 01/07/2026)',
    'Transferências correntes (Percentual em relação às receitas correntes brutas realizadas)', '86,20%',
    'Referência: 2025; calculado a partir dos componentes oficiais do IBGE',
    'Despesa com pessoal', '38,02%', 'Referência: 2026, 2º quadrimestre', 'DCL/RCL', '-11,50%', '-12,30%',
    'Classificação CAPAG', 'Referência: arquivo de 01/09/2026; ano-base 2025',
    'Itens do extrato do CAUC', '28 itens', 'Referência: data da pesquisa 06/11/2026',
    'Os dois índices de DCL/RCL são distintos', 'CAPAG é a capacidade de pagamento', 'Esta tela não conclui "regular" ou "irregular"',
    'Aviso do arquivo nacional: Não foi possível revalidar o arquivo no CKAN', // aviso do cache sai dos detalhes e fica visivel
    'Transferegov (conferência manual)', 'Sem conferência registrada', 'Abrir conferência',
    'Irregularidades / inadimplências (Transferegov)', 'Nenhuma API ou arquivo aberto do Transferegov publica isso por município',
    'Distância e duração até a capital', 'Ver os 2 itens',
  ]) assert.ok(simples.includes(esperado), `simplificado deveria mostrar: ${esperado}`);
  for (const proibido of TECNICOS) assert.doesNotMatch(simples, proibido, `simplificado não deveria mostrar ${proibido}`);
  for (const tecnico of ['numerador', 'denominador', 'fórmula', 'Fonte do cadastro', 'Código SIAFI', 'Atualização exposta pelo CKAN', 'Arquivo nacional', 'IBGE - SIDRA']) {
    assert.ok(!simples.includes(tecnico), `simplificado não deveria mostrar: ${tecnico}`);
  }

  alternar(pagina);
  const completo = normalizar(textoVisivel(secao, DETALHADA));
  for (const esperado of [
    'Tauá — CE', 'Código IBGE 2313302', 'consulta feita em', 'Fonte: IBGE - SIDRA, tabela 6579', 'Coletado em:', 'abrir origem',
    'Transferências correntes — numerador (R$)', 'R$ 412.518.643,81', 'Total das receitas correntes — denominador (R$)',
    'Detalhes', 'Fonte do cadastro', 'Código SIAFI', 'Atualização exposta pelo CKAN', 'Arquivo nacional', 'Arquivo coletado em',
    'Dados brutos do conector (JSON)', 'Aviso do cache', 'Referência: 2025; calculado a partir dos componentes oficiais do IBGE',
  ]) assert.ok(completo.includes(esperado), `detalhado deveria mostrar: ${esperado}`);
  assert.ok(!completo.includes('Aviso do arquivo nacional'), 'no detalhado o aviso do cache fica só em "Detalhes", como antes (sem duplicar)');
  assert.ok(completo.length > normalizar(textoVisivel(secao, SIMPLIFICADA)).length, 'o detalhado mostra mais');

  alternar(pagina);
  assert.equal(normalizar(textoVisivel(secao, modoDe(pagina))), simples, 'voltar ao simplificado esconde exatamente o mesmo');
});

test('indicadores indisponíveis: o estado, o motivo e a referência continuam visíveis no simplificado', async () => {
  const pagina = await abrirPagina();
  pagina.contexto.__r = await consultarTaua({ indisponivel: true });
  pagina.executar('renderResultado(__r, $("resultado"))');
  const simples = normalizar(textoVisivel(pagina.elemento('resultado'), SIMPLIFICADA));
  assert.ok((simples.match(/indisponível/g) ?? []).length >= 4, 'cada indicador sem valor mostra "indisponível"');
  for (const esperado of [
    'sem dado de 2025 para calcular', 'Não houve substituição por outro ano', 'Referência: 2025; calculado a partir dos componentes oficiais',
    'Linha do RGF ausente neste período.', 'Município fora da planilha do CAPAG.', 'Referência: 2026, 2º quadrimestre',
  ]) assert.ok(simples.includes(esperado), `deveria mostrar: ${esperado}`);
  assert.doesNotMatch(simples, /Fonte:|Coletado em|abrir origem|https?:\/\//);
  assert.ok(!/—\s*R\$|numerador/.test(simples), 'os componentes de apoio (R$) seguem ocultos mesmo quando indisponíveis');
});

test('o título do município (nome e UF) aparece nos dois modos', async () => {
  const pagina = await abrirPagina();
  pagina.contexto.__r = await consultarTaua();
  pagina.executar('renderResultado(__r, $("resultado"))');
  const titulo = pagina.elemento('resultado').filhos[0].filhos[0];
  assert.equal(titulo.textContent, 'Tauá — CE');
  assert.equal(normalizar(textoVisivel(titulo, SIMPLIFICADA)), 'Tauá — CE');
  assert.equal(normalizar(textoVisivel(titulo, DETALHADA)), 'Tauá — CE');
});

// --------------------------------------------------------------------------------------- busca e selecao
test('busca e selecionados: o chip do código IBGE some no simplificado; nome, UF e "Sem prefeitura" ficam', async () => {
  const pagina = await abrirPagina();
  pagina.executar(`ultimosResultados = [
    { codigoIbge: '2313302', nome: 'Tauá', uf: 'CE', ufNome: 'Ceará' },
    { codigoIbge: '5300108', nome: 'Brasília', uf: 'DF', ufNome: 'Distrito Federal', semPrefeitura: true, motivoSemPrefeitura: 'Unidade sem prefeitura.' },
  ]; renderResultados();
  selecionados = [{ codigoIbge: '2312908', nome: 'Sobral', uf: 'CE', ufNome: 'Ceará' }]; renderSelecionados();`);
  const busca = pagina.elemento('resultados');
  const sel = pagina.elemento('selecionados');
  const sBusca = normalizar(textoVisivel(busca, SIMPLIFICADA));
  const sSel = normalizar(textoVisivel(sel, SIMPLIFICADA));
  for (const esperado of ['Tauá', 'CE', 'Adicionar', 'Brasília', 'DF', 'Sem prefeitura', 'Unidade sem prefeitura.']) assert.ok(sBusca.includes(esperado), esperado);
  for (const esperado of ['Sobral', 'CE', 'Conferência', 'Remover']) assert.ok(sSel.includes(esperado), esperado);
  assert.doesNotMatch(`${sBusca} ${sSel}`, /2313302|5300108|2312908/, 'sem código IBGE no simplificado');
  alternar(pagina);
  const dBusca = normalizar(textoVisivel(busca, DETALHADA));
  assert.ok(dBusca.includes('2313302') && dBusca.includes('5300108'));
  assert.ok(normalizar(textoVisivel(sel, DETALHADA)).includes('2312908'));
});

test('lista do IBGE: o texto técnico só aparece no detalhado; o aviso de lista desatualizada aparece nos dois', async () => {
  const pagina = await abrirPagina();
  const meta = (extra) => `mostrarMeta({ total: 5571, totalComPrefeitura: 5569, semPrefeitura: [{ nome: 'Brasília', uf: 'DF' }], dataColeta: '2026-11-28T10:22:48.000Z', origem: 'arquivo', ${extra} })`;
  pagina.executar(meta('desatualizado: false'));
  assert.equal(ver(pagina, 'busca-meta', SIMPLIFICADA), '', 'texto técnico oculto');
  assert.match(ver(pagina, 'busca-meta', DETALHADA), /5\.571 registros.*5\.569 municípios com prefeitura.*origem: cache em arquivo/);
  assert.equal(pagina.elemento('busca-aviso').hidden, true, 'sem aviso quando a lista está em dia');

  pagina.executar(meta("desatualizado: true, motivoDesatualizado: 'O IBGE não respondeu.'"));
  assert.equal(pagina.elemento('busca-aviso').hidden, false);
  for (const modo of [SIMPLIFICADA, DETALHADA]) assert.equal(ver(pagina, 'busca-aviso', modo), 'ATENÇÃO: lista desatualizada. O IBGE não respondeu.', `aviso em ${modo}`);
  assert.equal(ver(pagina, 'busca-meta', SIMPLIFICADA), '');
});

// --------------------------------------------------------------------------------------------------- lote
test('lote: a tabela mostra município, UF e o estado de cada fonte; o código, o horário e os arquivos em cache só no detalhado', async () => {
  const pagina = await abrirPagina();
  pagina.contexto.__l = loteSimulado();
  pagina.executar('renderLote(__l)');
  assert.equal(pagina.elemento('lote-tabela').hidden, false, 'a tabela do lote aparece');
  const tabela = pagina.elemento('lote-corpo'); // as linhas ficam no <tbody>
  const simples = normalizar(textoVisivel(tabela, SIMPLIFICADA));
  for (const esperado of ['Tauá', 'Sobral', 'CE', 'ok', 'indisponível', 'Ver detalhes']) assert.ok(simples.includes(esperado), esperado);
  assert.doesNotMatch(simples, /2313302|2312908/, 'sem código IBGE na tabela do lote');
  assert.equal(ver(pagina, 'lote-estado', SIMPLIFICADA), 'Lote concluído: 2 de 2 municípios; 1 com alguma fonte indisponível.', 'resultado do lote, sem o horário');
  assert.equal(ver(pagina, 'lote-arquivos', SIMPLIFICADA), '', 'arquivos nacionais em cache: só no detalhado');
  assert.match(pagina.elemento('lote-estado').textContent, /Terminou em/, 'o horário existe no DOM (só fica oculto)');

  alternar(pagina);
  const completo = normalizar(textoVisivel(tabela, DETALHADA));
  assert.ok(completo.includes('2313302') && completo.includes('2312908'));
  assert.match(ver(pagina, 'lote-estado', DETALHADA), /1 com alguma fonte indisponível\. Terminou em /);
  assert.match(ver(pagina, 'lote-arquivos', DETALHADA), /Arquivos nacionais em cache — CAPAG: arquivo coletado em .*baixado 1 vez\(es\), reaproveitado 2 vez\(es\)/);
});

test('lote em andamento: o progresso aparece nos dois modos (não há horário a esconder)', async () => {
  const pagina = await abrirPagina();
  pagina.contexto.__l = { ...loteSimulado(), estado: 'em-andamento', concluidos: 1, emAndamento: 1, concluidoEm: null };
  pagina.executar('renderLote(__l)');
  for (const modo of [SIMPLIFICADA, DETALHADA]) assert.equal(ver(pagina, 'lote-estado', modo), 'Lote em andamento: 1 de 2 municípios (1 sendo consultado(s) agora)');
});

test('detalhe aberto a partir do lote: o mesmo resultado, nos dois modos', async () => {
  const pagina = await abrirPagina();
  pagina.contexto.__r = await consultarTaua();
  pagina.executar('renderResultado(__r, $("lote-detalhe"))');
  const alvo = pagina.elemento('lote-detalhe');
  assert.ok(ver(pagina, 'lote-detalhe', SIMPLIFICADA).includes('Tauá — CE'));
  assert.doesNotMatch(ver(pagina, 'lote-detalhe', SIMPLIFICADA), /2313302|consulta feita em|Dados brutos/);
  assert.match(normalizar(textoVisivel(alvo, DETALHADA)), /Código IBGE 2313302.*Dados brutos do conector/);
});

// ------------------------------------------------------------------------------------ conferencia manual
const registroManual = () => ({
  versao: 3,
  atual: { situacao: 'conferido_sem_ocorrencia', responsavel: 'Fulana de Tal', dataConferencia: '2026-11-20', fonteConsultada: 'Portal Transferegov', urlDaFonte: 'https://exemplo.test/transferegov', observacoes: 'ok' },
  resumo: { situacao: 'conferido_sem_ocorrencia', rotulo: 'conferido sem ocorrência', dataConferencia: '2026-11-20', responsavel: 'Fulana de Tal', registradoEm: '2026-11-20T15:00:00.000Z', conferenciaAntiga: true, diasDesdeConferencia: 12, versao: 3, quantidadeOcorrencias: null },
  historico: [{ versao: 3, acao: 'registrar', dados: { situacao: 'conferido_sem_ocorrencia', dataConferencia: '2026-11-20', fonteConsultada: 'Portal Transferegov' }, registradoEm: '2026-11-20T15:00:00.000Z', responsavel: 'Fulana de Tal' }],
  totalDeRevisoes: 3, revisoesOmitidas: 0,
});

test('conferência manual: o formulário, o estado e os avisos ficam; código, versão, horário de registro e histórico só no detalhado', async () => {
  const pagina = await abrirPagina();
  pagina.contexto.__reg = registroManual();
  pagina.executar(`
    cacheManual.set('2313302', __reg.resumo);
    manualEditor = { municipio: { codigoIbge: '2313302', nome: 'Tauá', uf: 'CE' }, registro: __reg, sujo: false };
    $('manual-municipio').replaceChildren('— Tauá (CE)', el('span', { class: 'so-detalhado' }, ', código 2313302'));
    $('manual-editor').hidden = false; // como manualAbrir faz
    manualDesenharEditor();`);
  const painelEditor = pagina.elemento('manual-editor');
  const simples = normalizar(textoVisivel(painelEditor, SIMPLIFICADA));
  for (const esperado of [
    'Situação atual', 'conferido sem ocorrência', 'Conferido em 20/11/2026 por Fulana de Tal.', 'há 12 dias',
    'Conferência antiga: feita há 12 dias', 'Situação da conferência *', 'Conferido sem ocorrência', 'Responsável pela conferência *', 'Data da conferência *',
    'Fonte ou página consultada', 'Endereço (URL) da página, se quiser guardar', 'Observações', 'Salvar conferência', 'Retirar conferência…',
    'Não registre dados pessoais de terceiros', // os avisos dos campos livres continuam
  ]) assert.ok(simples.includes(esperado), `simplificado deveria mostrar: ${esperado}`);
  for (const proibido of [/versão 3/, /registrado em/, /Histórico/, /Versão 3/]) assert.doesNotMatch(simples, proibido, String(proibido));
  assert.equal(ver(pagina, 'manual-municipio', SIMPLIFICADA), '— Tauá (CE)', 'código oculto no título do painel');

  alternar(pagina);
  const completo = normalizar(textoVisivel(painelEditor, DETALHADA));
  for (const esperado of ['· versão 3', '(registrado em', 'Histórico (3 revisão(ões))']) assert.ok(completo.includes(esperado), `detalhado deveria mostrar: ${esperado}`);
  assert.equal(ver(pagina, 'manual-municipio', DETALHADA), '— Tauá (CE), código 2313302');
});

test('conferência manual: os campos de entrada são os mesmos nos dois modos (nada de formulário escondido)', async () => {
  const pagina = await abrirPagina();
  pagina.contexto.__reg = registroManual();
  pagina.executar(`cacheManual.set('2313302', __reg.resumo); manualEditor = { municipio: { codigoIbge: '2313302', nome: 'Tauá', uf: 'CE' }, registro: __reg, sujo: false }; manualDesenharEditor();`);
  const campos = pagina.elemento('manual-editor').querySelectorAll('input, textarea, select, button');
  assert.ok(campos.length >= 8, 'o formulário tem campos e botões');
  for (const c of campos) {
    for (let no = c; no && no !== pagina.elemento('manual-editor'); no = no.pai) {
      assert.ok(!no.className.split(/\s+/).includes('so-detalhado'), `campo ${c.id || c.localName} dentro de elemento oculto no simplificado`);
    }
  }
});

test('conferência manual: avisos de quarentena antiga continuam; o aviso informativo "nenhum com mais de 90 dias" é técnico', async () => {
  const pagina = await abrirPagina();
  const src = await lerPublico('manual.js');
  assert.match(src, /el\('p', \{ class: 'dica so-detalhado' \}, `\$\{corpo\.total\} arquivo\(s\) em quarentena na pasta dados\/; nenhum com mais de/);
  assert.match(src, /el\('div', \{ class: 'aviso-guarda', role: 'note' \},\s*el\('strong', \{\}, `\$\{antigos\.length\} arquivo\(s\) em quarentena com mais de/, 'o aviso de arquivos antigos não é ocultado');
  const app = await lerPublico('app.js');
  assert.match(app, /el\('p', \{ class: 'dica so-detalhado' \}, `\$\{lista\.total\} exportação\(ões\) do Excel neste computador; nenhuma com mais de/);
  assert.match(app, /alvo\.replaceChildren\(el\('div', \{ class: 'aviso-guarda', role: 'note' \},/, 'o aviso de exportações antigas não é ocultado');
  assert.ok(pagina);
});

test('bloco manual no resultado e painel: o texto explicativo e o aviso de armazenamento são visíveis nos dois modos', async () => {
  const html = await lerPublico('index.html');
  const painel = html.slice(html.indexOf('id="manual-painel"'), html.indexOf('<form id="form"'));
  assert.doesNotMatch(painel, /so-detalhado/, 'nada do painel manual (avisos de armazenamento e explicações) é ocultado');
  assert.match(painel, /id="manual-aviso-geral" class="aviso-guarda"/);
});

// ----------------------------------------------------------------------------------------------- rotas
test('rotas: distância, capital, situação, motivos, avisos e atribuição "Google Maps" ficam; código e horário só no detalhado', async () => {
  const pagina = await abrirPagina();
  pagina.executar(`
    selecionados = [{ codigoIbge: '2313302', nome: 'Tauá', uf: 'CE' }, { codigoIbge: '2312908', nome: 'Sobral', uf: 'CE' }];
    rotasEstado = { situacao: 'pronto', maximoPorLote: 30, limiteMensal: 300, contador: { situacao: 'ok', contagem: 1, restantes: 299 }, cotasDoGoogle: { porDia: 100, porMinuto: 100 } };
    resultadosRotas.set('2313302', { status: 'ok', distanciaKm: 343.5, capital: { nome: 'Fortaleza', uf: 'CE' }, consultadoEm: '2026-12-02T15:00:00.000Z' });
    resultadosRotas.set('2312908', { status: 'indisponivel', motivo: 'O Google respondeu com erro temporário.', capital: { nome: 'Fortaleza', uf: 'CE' } });
    rotasDesenhar();`);
  assert.equal(pagina.elemento('rotas-tabela').hidden, false, 'a tabela de rotas aparece');
  const tabela = pagina.elemento('rotas-corpo'); // as linhas ficam no <tbody>
  const simples = normalizar(textoVisivel(tabela, SIMPLIFICADA));
  for (const esperado of ['Tauá', 'Sobral', 'CE', 'Fortaleza (CE)', '343,5 km', 'ok', 'indisponível', 'O Google respondeu com erro temporário.']) assert.ok(simples.includes(esperado), esperado);
  assert.doesNotMatch(simples, /2313302|2312908|Consultado em/, 'sem código nem horário da consulta');
  assert.equal(ver(pagina, 'rotas-uso', SIMPLIFICADA), 'Uso neste mês: 1 de 300 · restam 299. A cota diária do projeto pode bloquear consultas mesmo com saldo mensal neste computador.');
  alternar(pagina);
  const completo = normalizar(textoVisivel(tabela, DETALHADA));
  assert.ok(completo.includes('2313302') && completo.includes('Consultado em'));
  const uso = ver(pagina, 'rotas-uso', DETALHADA);
  assert.match(uso, /^Uso neste mês \(horário do Pacífico\): 1 de 300 · restam 299\. Cotas no Google: 100 por dia e 100 por minuto, compartilhadas/);
  assert.match(uso, /A cota diária do projeto pode bloquear consultas/);
});

test('rotas: a atribuição "Google Maps", os avisos e os links dos termos nunca são ocultados', async () => {
  const html = await lerPublico('index.html');
  const painel = html.slice(html.indexOf('id="rotas-painel"'), html.indexOf('id="manual-painel"'));
  assert.doesNotMatch(painel, /so-detalhado/, 'nenhum elemento do painel de rotas no HTML é ocultado');
  assert.ok((painel.match(/GMP-attribution/g) ?? []).length >= 3, 'atribuição presente');
  assert.match(painel, /Termos Adicionais do Google Maps\/Google Earth/);
  const js = await lerPublico('rotas.js');
  for (const linha of js.split('\n').filter((l) => l.includes('so-detalhado'))) {
    assert.doesNotMatch(linha, /GMP-attribution|rotas-aviso|motivo\b.*nota|class: 'badge/, `rotas.js: ${linha.trim()}`);
  }
});

// ------------------------------------------------------------------------- CSS, celular e computador
test('CSS: as regras do modo existem, só escondem (display:none) e há layout próprio para celular', async () => {
  const css = await lerPublico('estilo.css');
  assert.match(css, /body\[data-visualizacao="simplificada"\] \.so-detalhado \{ display: none !important; \}/);
  assert.match(css, /body:not\(\[data-visualizacao="simplificada"\]\) \.so-simplificado \{ display: none !important; \}/);
  assert.doesNotMatch(css, /\.so-detalhado\s*\{[^}]*(visibility|opacity|font-size)/, 'a regra só oculta');
  const barra = /\.barra-visualizacao\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
  assert.match(barra, /position:\s*sticky/);
  assert.match(barra, /top:\s*0/);
  const celular = /@media \(max-width: 600px\) \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
  assert.match(celular, /\.barra-conteudo button \{ width: 100%; \}/, 'no celular o botão ocupa a largura');
  assert.match(celular, /\.barra-conteudo \.dica \{ position: absolute; left: -9999px;/, 'no celular a barra fixa fica compacta; o aviso continua para leitores de tela (fora da vista, não display:none)');
  assert.doesNotMatch(celular, /\.barra-conteudo \.dica \{[^}]*display:\s*none/, 'display:none tiraria o aviso da área anunciada');
  assert.match(css, /:root:not\(\[data-theme="light"\]\)/, 'o tema escuro existente continua');
  const html = await lerPublico('index.html');
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
});

test('guarda: só os elementos previstos são ocultados no simplificado, e nunca avisos, motivos, estados, valores ou campos', async () => {
  const html = await lerPublico('index.html');
  const noHtml = [...html.matchAll(/<[^>]*so-detalhado[^>]*>/g)].map((m) => m[0]);
  assert.deepEqual(noHtml.map((t) => /id="([^"]+)"|class="([^"]+)"/.exec(t)?.slice(1).find(Boolean)), ['so-detalhado', 'busca-meta', 'lote-arquivos'], 'HTML: só a data de coleta do subtítulo, o texto da lista do IBGE e os arquivos em cache');
  for (const arquivo of ['app.js', 'manual.js', 'rotas.js']) {
    const linhas = (await lerPublico(arquivo)).split('\n').filter((l) => l.includes('so-detalhado') && !l.trim().startsWith('//') && !l.trim().startsWith('*'));
    for (const l of linhas) {
      assert.doesNotMatch(l, /aviso-guarda|erros-manual|role: 'alert'|class: 'motivo|class: 'aviso[ '`]|conflito|\bbadge\(|campo-valor|GMP-attribution|<input|'input'|'textarea'|'select'|'button'/, `${arquivo}: ${l.trim()}`);
    }
  }
});

test('o botão de alternar é acessível: texto claro, foco visível, sempre alcançável (barra fixa no topo) e anunciado', async () => {
  const html = await lerPublico('index.html');
  const barra = html.slice(html.indexOf('class="barra-visualizacao"'), html.indexOf('<main'));
  assert.match(barra, /<button type="button" id="alternar-visualizacao" class="secundario" aria-controls="conteudo">/);
  assert.match(html, /<main id="conteudo">/, 'aria-controls aponta para um elemento que existe');
  assert.match(barra, /role="status" aria-live="polite"/);
  const css = await lerPublico('estilo.css');
  assert.match(css, /:focus-visible \{ outline: 3px solid var\(--acento\)/, 'o foco do teclado é visível em todos os botões');
});
