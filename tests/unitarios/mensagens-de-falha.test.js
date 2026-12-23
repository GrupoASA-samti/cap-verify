// Mensagens simples quando uma fonte nao entrega o dado. Tudo simulado: sem rede e sem fontes reais.
import test from 'node:test';
import assert from 'node:assert/strict';
import { explicarFalha } from '../../src/app/falhas-das-fontes.js';
import { criarConsultor } from '../../src/app/consolidar.js';
import { resumirIrregularidades } from '../../src/app/irregularidades-resumo.js';
import { buscarPercentualDespesaComPessoal } from '../../src/connectors/siconfi/despesaPessoal.js';
import { buscarPopulacaoEstimada } from '../../src/connectors/ibge/populacao.js';
import { consultarIrregularidades } from '../../src/connectors/transferegov-irregularidades/index.js';
import { abrirPagina, textoVisivel, normalizar } from './suporte-dom.js';

const PERIODOS = JSON.stringify([2026, 2025, 2024].map((anExercicio) => ({ anExercicio, inPeriodicidade: 'Q', nrPeriodo: 1, linhasEncontradas: 0 })));
const SEM_RELATORIO = `Nao foi possivel obter o RGF-Anexo 01 do RGF: Nenhum dado publicado foi encontrado para RGF-Anexo 01 do ente 2399999 nos periodos tentados: ${PERIODOS}`;

test('cada causa conhecida tem a sua frase; o resto é desconhecido', () => {
  const casos = [
    ['siconfi', SEM_RELATORIO, 'nao-encontrado', 'Não foi encontrado esse relatório no Siconfi para os períodos consultados (2024 a 2026).'],
    ['siconfi', 'Nenhuma linha com "DESPESA TOTAL COM PESSOAL" em "conta" foi encontrada.', 'nao-encontrado'],
    ['siconfi', 'RCL retornada como zero - divisao por zero, calculo nao realizado.', 'calculo'],
    ['ibge', 'sem dado de 2025 para calcular: o IBGE não tem o componente "x" (indicador 1) para este município em 2025.', 'nao-encontrado'],
    ['ibge', 'sem dado de 2025 para calcular: o componente "x" (indicador 1) não é um número válido em 2025.', 'formato'],
    ['ibge', 'não foi possível falar com a API do IBGE (falha de rede). Não houve substituição por outro ano.', 'conexao'],
    ['ibge', 'não foi possível falar com a API do IBGE (tempo esgotado). Não houve substituição por outro ano.', 'tempo'],
    ['ibge', 'a API do IBGE respondeu HTTP 503 para o período 2025.', 'servico'],
    ['ibge', 'a resposta da API do IBGE não está em JSON.', 'formato'],
    ['capag', 'Bloco documentado confirmado, mas o codigo 2399999 NAO foi encontrado na coluna "Codigo".', 'nao-encontrado'],
    ['capag', 'Municipio 1 confirmado, mas a celula da coluna CAPAG do bloco documentado (D) esta vazia.', 'nao-encontrado'],
    ['capag', 'A aba "Previa da CAPAG" esta vazia.', 'formato'],
    ['capag', 'fetch failed (3 tentativas)', 'conexao'],
    ['capag', 'tempo limite de 180s excedido ao carregar CAPAG (3 tentativas)', 'tempo'],
    ['cauc', 'Municipio 2399999 nao encontrado no CSV do CAUC.', 'nao-encontrado'],
    ['cauc', 'Erro de rede ao baixar o CSV do CAUC: fetch failed', 'conexao'],
    ['cauc', 'Falha ao baixar o CSV do CAUC (HTTP 500). URL: https://exemplo', 'servico'],
    ['cauc', 'Cabecalho do CSV do CAUC sem as colunas esperadas: UF.', 'formato'],
    ['cauc', 'Endereço recusado (domínio não permitido): x.', 'recusada'],
    ['transferegov', 'Não foi possível falar com o Transferegov (falha de rede).', 'conexao'],
    ['transferegov', 'A consulta ao Transferegov não foi concluída por um erro não identificado.', 'desconhecida'],
    ['transferegov', 'A tela do Transferegov veio sem a lista de municípios.', 'formato'],
    ['transferegov', 'A resposta do Transferegov não pôde ser confirmada como a consulta deste município.', 'nao-confirmada'],
    ['transferegov', 'A lista de municípios do Transferegov não tem exatamente um “X” em CE (encontrados: 2).', 'ambiguo'],
    ['siconfi', 'faltou identificar com seguranca: linha de DCL na coluna "X": 0 encontrada(s), esperava 1.', 'nao-encontrado'],
    ['siconfi', 'faltou identificar com seguranca: linha de DCL na coluna "X": 0 encontrada(s), esperava 1; linha de RCL (nao ajustada) na coluna "X": 2 encontrada(s), esperava 1.', 'ambiguo'],
    ['siconfi', '3 linhas correspondentes foram encontradas (esperava exatamente 1)', 'ambiguo'],
    ['capag', 'mas o codigo 2399999 NAO foi encontrado na coluna "Codigo" (0 linhas de dados).', 'formato'],
    ['capag', 'Codigo 1 encontrado na linha 2, mas o nome da linha difere; a linha nao foi confirmada.', 'nao-confirmada'],
    ['cauc', 'O CSV do CAUC veio sem nenhuma linha de municipio.', 'formato'],
    ['cauc', 'Esperava exatamente 1 recurso CSV de dados, encontrei 0. Recursos disponiveis: []', 'nao-encontrado'],
    ['cauc', 'Esperava exatamente 1 recurso CSV de dados, encontrei 2. Recursos disponiveis: []', 'ambiguo'],
    ['transferegov', 'O Transferegov não respondeu dentro do limite de tempo.', 'tempo'],
    ['transferegov', 'O acesso livre do Transferegov não abriu (HTTP 200).', 'formato'],
    ['transferegov', 'A lista de municípios do Transferegov não tem exatamente um “X” em CE (encontrados: 0).', 'nao-encontrado'],
    ['siconfi', Object.assign(new Error('x'), { name: 'TimeoutError' }), 'tempo'],
    ['siconfi', new SyntaxError('Unexpected token \'<\', "<html>" is not valid JSON'), 'formato'],
    ['siconfi', 'algo que ninguém previu', 'desconhecida', 'Não foi possível identificar por que o Siconfi não respondeu.'],
    ['capag', undefined, 'desconhecida'],
  ];
  for (const [fonte, motivo, causa, frase] of casos) {
    const r = explicarFalha(fonte, motivo);
    assert.equal(r.causa, causa, String(motivo));
    if (frase) assert.equal(r.mensagem, frase);
    assert.doesNotMatch(r.mensagem, /HTTP|JSON|fetch|URL|anExercicio|deixou de enviar/, String(motivo));
  }
});

const semDado = { status: 'indisponivel', valor: null, motivo: SEM_RELATORIO, fonte: 'Siconfi', dataColeta: 'x', urlOrigem: null };

async function consultaSimulada() {
  return criarConsultor({
    consultarMunicipio: async () => { throw new Error('fetch failed'); },
    consultarIndicadoresFiscais: async () => ({ percentualDespesaComPessoal: semDado, percentualDclSobreRcl: semDado, percentualDclSobreRclAjustada: semDado }),
    obterContextoCapag: async () => { throw new Error('motivo estranho'); },
    obterContextoCauc: async () => ({ contexto: {}, cache: { origem: 'cache-sem-revalidar', aviso: 'Nao foi possivel revalidar CAUC no CKAN (fetch failed); usando a copia.' } }),
    buscarSituacaoCauc: async () => ({ status: 'indisponivel', motivo: 'Municipio 2399999 nao encontrado no CSV do CAUC.' }),
  })('2399999');
}

test('uma mensagem por bloco, campos seguem indisponíveis e sem valor, técnico só nos detalhes recolhidos', async () => {
  const dados = await consultaSimulada();
  const siconfi = dados.blocos.find((b) => b.id === 'siconfi');
  for (const c of siconfi.campos) {
    assert.equal(c.status, 'indisponivel');
    assert.equal(c.valor, null);
    assert.equal(c.motivo, SEM_RELATORIO, 'o motivo técnico não muda');
  }

  const pagina = await abrirPagina();
  pagina.contexto.__blocos = dados.blocos;
  const [ibge, tela, capag, cauc] = [0, 1, 2, 3].map((i) => pagina.executar(`renderBloco(__blocos[${i}])`));
  const simples = (no) => normalizar(textoVisivel(no, 'simplificada'));

  const frase = 'Não foi encontrado esse relatório no Siconfi para os períodos consultados (2024 a 2026).';
  assert.equal(simples(tela).split(frase).length - 1, 1, 'uma vez no bloco');
  assert.equal(tela.querySelectorAll('.badge-indisponivel').length, 4, 'bloco e os três campos');
  assert.match(simples(ibge), /Não foi possível conectar com o IBGE\./);
  assert.match(simples(capag), /Não foi possível identificar por que o Tesouro \(CAPAG\) não respondeu\./);
  assert.match(simples(cauc), /Este município não foi encontrado no arquivo do CAUC\./);
  assert.match(simples(cauc), /o valor vem de uma cópia baixada antes/);
  for (const no of [ibge, tela, capag, cauc]) {
    assert.doesNotMatch(simples(no), /fetch failed|anExercicio|periodos tentados|motivo estranho|CSV|CKAN|Detalhes técnicos|[{}]/);
  }

  const detalhes = tela.querySelectorAll('details').find((d) => d.textContent.startsWith('Detalhes técnicos'));
  assert.equal(detalhes.getAttribute('open'), null, 'recolhido por padrão');
  assert.equal(detalhes.querySelectorAll('p').length, 1, 'motivo repetido aparece uma vez');
  assert.ok(normalizar(textoVisivel(detalhes, 'detalhada')).includes(normalizar(SEM_RELATORIO)));
  assert.match(textoVisivel(ibge, 'detalhada'), /Falha ao consultar esta fonte: fetch failed/);
});

test('Transferegov sem resposta: frase simples, nunca OK, técnico nos detalhes', async () => {
  const resumo = resumirIrregularidades({ status: 'indisponivel', motivo: 'O acesso livre do Transferegov não abriu (HTTP 503).', registros: null });
  assert.equal(resumo.status, 'indisponivel');
  assert.equal(resumo.contagens, null);
  assert.deepEqual(resumo.avisos, ['O Transferegov respondeu com erro e não entregou a informação.']);
  assert.match(resumo.detalheTecnico, /HTTP 503/);

  const pagina = await abrirPagina();
  pagina.contexto.__lote = { dados: { status: 'indisponivel', resumo, url: 'https://exemplo' } };
  const bloco = pagina.executar("blocoIrregularidades('2399999', __lote)");
  const simples = normalizar(textoVisivel(bloco, 'simplificada'));
  assert.match(simples, /Consulta não concluída.*respondeu com erro/);
  assert.doesNotMatch(simples, /HTTP|SICONV OK/);
  assert.match(textoVisivel(bloco, 'detalhada'), /HTTP 503/);
});

// ------------------------------------------------------------ conectores com respostas simuladas (fetch de mentira)
async function comFetch(falso, funcao) {
  const original = globalThis.fetch;
  globalThis.fetch = falso;
  try { return await funcao(); } finally { globalThis.fetch = original; }
}
const resposta = (corpo) => new Response(typeof corpo === 'string' ? corpo : JSON.stringify(corpo), { status: 200 });

test('Siconfi: lista vazia é "não encontrado", tentando todos os períodos; sem a lista é formato inesperado', async () => {
  let pedidos = 0;
  const vazio = await comFetch(async () => { pedidos += 1; return resposta({ items: [] }); }, () => buscarPercentualDespesaComPessoal('2399999'));
  assert.equal(pedidos, 15, 'a sequência de períodos não mudou');
  assert.equal(explicarFalha('siconfi', vazio.motivo).causa, 'nao-encontrado');

  for (const invalido of [{}, { items: null }, { items: 'x' }, [], null, '<html>manutenção</html>', '{"items":[']) {
    pedidos = 0;
    const r = await comFetch(async () => { pedidos += 1; return resposta(invalido); }, () => buscarPercentualDespesaComPessoal('2399999'));
    assert.equal(r.status, 'indisponivel');
    assert.equal(r.valor, null);
    assert.equal(explicarFalha('siconfi', r.motivo).mensagem, 'O Siconfi respondeu num formato inesperado.', JSON.stringify(invalido));
    assert.equal(pedidos, 1, 'resposta ilegível encerra, como já acontece com erro HTTP');
  }
});

test('Siconfi: formato inesperado depois de períodos vazios não vira "não encontrado"', async () => {
  let pedidos = 0;
  const r = await comFetch(async () => resposta((pedidos += 1) < 3 ? { items: [] } : {}), () => buscarPercentualDespesaComPessoal('2399999'));
  assert.equal(explicarFalha('siconfi', r.motivo).causa, 'formato');
});

test('população do IBGE: lista vazia e estrutura errada são coisas diferentes', async () => {
  const causa = async (dados) => {
    const erro = await comFetch(async (u) => resposta(String(u).endsWith('/periodos') ? [{ id: '2026' }] : dados),
      () => buscarPopulacaoEstimada('2313302').then(() => null, (e) => e));
    return explicarFalha('ibge', erro).causa;
  };
  assert.equal(await causa([]), 'nao-encontrado');
  assert.equal(await causa([{ resultados: [{ series: [] }] }]), 'nao-encontrado');
  assert.equal(await causa({ erro: 'x' }), 'formato');
  assert.equal(await causa([{ outra: 1 }]), 'formato');
});

test('Transferegov: tempo, rede e erro não identificado saem separados', async () => {
  const municipio = { codigoIbge: '2399999', nome: 'X', uf: 'CE' };
  for (const [erro, causa] of [
    [Object.assign(new Error('x'), { name: 'TimeoutError' }), 'tempo'],
    [new TypeError('fetch failed'), 'conexao'],
    [new TypeError('Cannot read properties of undefined'), 'desconhecida'],
  ]) {
    const r = await consultarIrregularidades(municipio, { fetch: async () => { throw erro; } });
    assert.equal(r.status, 'indisponivel');
    assert.equal(r.registros, null);
    assert.equal(explicarFalha('transferegov', r.motivo).causa, causa, erro.message);
  }
});
