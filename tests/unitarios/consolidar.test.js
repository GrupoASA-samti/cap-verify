// Testes do consolidador por municipio (sem rede): blocos separados e falha isolada por fonte.
import test from 'node:test';
import assert from 'node:assert/strict';
import { criarConsultor } from '../../src/app/consolidar.js';

const siconfiItem = (valor) => ({
  status: 'ok', valor, exercicio: 2026, periodicidade: 'Q', periodo: 2,
  fonte: 'Siconfi - RGF', dataColeta: '2026-11-06T10:00:00.000Z', urlOrigem: 'https://exemplo.test/rgf',
});

/** Indicador A no formato do conector (valores de Taua em 2025). */
const transferenciasOk = (codigo) => ({
  status: 'ok', motivo: null, valor: 86.2, valorSemArredondar: 86.19699065394772, unidade: '%', anoReferencia: 2025,
  rotulo: 'Transferências correntes (Percentual em relação às receitas correntes brutas realizadas)',
  rotuloNaApiDoPanorama: 'Transferências correntes brutas (Percentual em relação às receitas correntes brutas realizadas)',
  metodo: 'calculado a partir dos componentes oficiais (a API do IBGE não fornece este percentual pronto para 2025)',
  formula: 'transferências correntes brutas realizadas ÷ total das receitas correntes brutas realizadas × 100',
  fonte: 'IBGE, Finanças públicas (pesquisa 21) ...', codigoIbge: codigo, codigoNaApi: String(codigo).slice(0, 6), pesquisa: 21,
  componentes: {
    numerador: { indicador: 165612, rotulo: 'Transferências correntes', unidade: 'R$', valor: 412518643.81 },
    denominador: { indicador: 28144, rotulo: 'Receitas orçamentárias brutas realizadas > Correntes', unidade: 'R$', valor: 478576619.3 },
  },
  dataColeta: '2026-11-14T10:00:00.000Z',
  urlOrigem: 'https://servicodados.ibge.gov.br/api/v1/pesquisas/21/periodos/2025/indicadores/165612|28144/resultados/231330',
});

function dependencias(sobrescritas = {}) {
  const chamadas = { capag: [], cauc: [] };
  const base = {
    consultarMunicipio: async (c) => ({
      municipio: { codigoIbge: c, nome: 'Tauá', uf: { sigla: 'CE', nome: 'Ceará' }, fonte: 'IBGE', dataColeta: '2026-11-06T10:00:00.000Z' },
      populacao: { valor: 65035, ano: 2026, dataReferencia: '01/07/2026', fonte: 'SIDRA', dataColeta: '2026-11-06T10:00:00.000Z', urlOrigem: 'https://exemplo.test/pop' },
      indicadores: { percentualTransferenciasCorrentes: transferenciasOk(c) },
    }),
    consultarIndicadoresFiscais: async () => ({
      percentualDespesaComPessoal: siconfiItem(38.02),
      percentualDclSobreRcl: { ...siconfiItem(-11.4958), dcl: -1, rcl: 2, colunaDcl: 'Até o 2º Quadrimestre' },
      percentualDclSobreRclAjustada: siconfiItem(-12.3),
    }),
    obterContextoCapag: async () => ({ contexto: { marca: 'ctx-capag' }, cache: { origem: 'cache', coletadoEm: '2026-11-06T09:00:00.000Z', idadeMs: 120000 } }),
    buscarClassificacaoCapag: async (c, opcoes) => {
      chamadas.capag.push({ c, opcoes });
      return { status: 'ok', classificacaoCapag: 'B', referenciaArquivo: '01/09/2026', exercicioOuAnoBase: 2025, nomeDoRecurso: 'Capag', dataArquivo: 'x', fonte: 'CKAN', dataColeta: '2026-11-06T09:00:00.000Z', urlRecurso: 'https://exemplo.test/capag.xlsx' };
    },
    obterContextoCauc: async () => ({ contexto: { marca: 'ctx-cauc' }, cache: { origem: 'rede', coletadoEm: '2026-11-06T09:30:00.000Z', idadeMs: 0 } }),
    buscarSituacaoCauc: async (c, opcoes) => {
      chamadas.cauc.push({ c, opcoes });
      return {
        status: 'ok', resumo: { totalDeItens: 28, comDataDeValidade: 27, semComprovacao: 0, desabilitados: 1 },
        itens: [], dataDaPesquisa: '2026-11-06', dataArquivo: '2026-11-06T11:10:05', fonte: 'CKAN', dataColeta: '2026-11-06T09:30:00.000Z',
        populacaoCauc: '55755', codigoSiafi: '1567', abrangencia: 'CNPJ principal', urlRecurso: 'https://exemplo.test/cauc.csv',
      };
    },
  };
  return { deps: { ...base, ...sobrescritas }, chamadas };
}

const status = (r) => Object.fromEntries(r.blocos.map((b) => [b.id, b.status]));

test('tudo certo: cinco blocos separados e CAPAG/CAUC recebem o contexto do cache', async () => {
  const { deps, chamadas } = dependencias();
  const r = await criarConsultor(deps)('2313302');
  assert.deepEqual(r.blocos.map((b) => b.id), ['ibge', 'siconfi', 'capag', 'cauc', 'pendencias']);
  assert.deepEqual(status(r), { ibge: 'ok', siconfi: 'ok', capag: 'ok', cauc: 'ok', pendencias: 'pendente' });
  assert.deepEqual(chamadas.capag[0].opcoes, { contexto: { marca: 'ctx-capag' } });
  assert.deepEqual(chamadas.cauc[0].opcoes, { contexto: { marca: 'ctx-cauc' } });
  assert.equal(r.municipio.nome, 'Tauá');
});

test('valores e referencias de cada fonte sao preservados', async () => {
  const { deps } = dependencias();
  const r = await criarConsultor(deps)('2313302');
  const campo = (bloco, chave) => r.blocos.find((b) => b.id === bloco).campos.find((c) => c.chave === chave);
  assert.equal(campo('ibge', 'ibge.populacao').valor, 65035);
  assert.equal(campo('siconfi', 'siconfi.despesaPessoal').valor, 38.02);
  assert.equal(campo('siconfi', 'siconfi.dclRcl').valor, -11.4958);
  assert.equal(campo('siconfi', 'siconfi.dclRclAjustada').valor, -12.3);
  assert.equal(campo('capag', 'capag.classificacao').valor, 'B');
  assert.match(campo('capag', 'capag.classificacao').referencia, /01\/09\/2026.*2025/);
  assert.equal(campo('capag', 'capag.classificacao').dataColeta, '2026-11-06T09:00:00.000Z', 'data de coleta e a do arquivo');
  assert.match(campo('cauc', 'cauc.itens').valor, /28 itens/);
});

test('indicador A (IBGE): percentual calculado e os dois componentes ficam em campos separados e rastreaveis', async () => {
  const { deps } = dependencias();
  const r = await criarConsultor(deps)('2313302');
  const ibge = r.blocos.find((b) => b.id === 'ibge');
  const campo = (chave) => ibge.campos.find((c) => c.chave === chave);
  const a = campo('ibge.transferenciasCorrentes');
  assert.equal(a.rotulo, 'Transferências correntes (Percentual em relação às receitas correntes brutas realizadas)');
  assert.equal(a.valor, 86.2);
  assert.equal(a.unidade, '%');
  assert.equal(a.status, 'ok');
  assert.match(a.referencia, /2025/);
  assert.match(a.referencia, /calculado a partir dos componentes oficiais/);
  assert.match(a.referencia, /não fornece o percentual pronto para 2025/);
  assert.match(a.fonte, /Finanças públicas|IBGE/);
  assert.match(a.urlOrigem, /^https:\/\/servicodados\.ibge\.gov\.br\/api\/v1\/pesquisas\/21\/periodos\/2025\//);
  assert.equal(a.dataColeta, '2026-11-14T10:00:00.000Z');
  const n = campo('ibge.transferenciasCorrentes.numerador');
  const d = campo('ibge.transferenciasCorrentes.denominador');
  assert.deepEqual([n.valor, n.unidade, n.status], [412518643.81, 'R$', 'ok']);
  assert.deepEqual([d.valor, d.unidade, d.status], [478576619.3, 'R$', 'ok']);
  assert.match(n.referencia, /165612/);
  assert.match(d.referencia, /28144/);
  const detalhe = (rotulo) => ibge.detalhes.find((x) => x.rotulo === rotulo)?.valor;
  assert.match(detalhe('Transferências correntes — fórmula'), /÷ total das receitas correntes brutas realizadas × 100/);
  assert.match(detalhe('Transferências correntes — método'), /calculado/);
  assert.equal(detalhe('Transferências correntes — código do município na API do IBGE (6 dígitos)'), '231330');
  assert.equal(ibge.status, 'ok');
});

test('indicador A sem dado de 2025: campo indisponivel com motivo, valor nulo e componentes sem valor; as outras fontes seguem', async () => {
  const { deps } = dependencias({
    consultarMunicipio: async (c) => ({
      municipio: { codigoIbge: c, nome: 'Município X', uf: { sigla: 'AC', nome: 'Acre' }, fonte: 'IBGE', dataColeta: 'x' },
      populacao: { valor: 1000, ano: 2026, dataReferencia: '01/07/2026', fonte: 'SIDRA', dataColeta: 'x', urlOrigem: 'https://exemplo.test/pop' },
      indicadores: {
        percentualTransferenciasCorrentes: {
          ...transferenciasOk(c), status: 'indisponivel', valor: null, valorSemArredondar: undefined,
          motivo: 'sem dado de 2025 para calcular: a API não devolveu o componente "Transferências correntes" (indicador 165612) para 2025. Não houve substituição por outro ano.',
          componentes: {
            numerador: { indicador: 165612, rotulo: 'Transferências correntes', unidade: 'R$', valor: null },
            denominador: { indicador: 28144, rotulo: 'Receitas correntes', unidade: 'R$', valor: null },
          },
        },
      },
    }),
  });
  const r = await criarConsultor(deps)('1200252');
  const ibge = r.blocos.find((b) => b.id === 'ibge');
  const a = ibge.campos.find((c) => c.chave === 'ibge.transferenciasCorrentes');
  assert.equal(a.status, 'indisponivel');
  assert.equal(a.valor, null, 'sem valor, nunca zero e nunca o de 2024');
  assert.match(a.motivo, /sem dado de 2025/);
  assert.match(a.referencia, /2025/);
  for (const chave of ['ibge.transferenciasCorrentes.numerador', 'ibge.transferenciasCorrentes.denominador']) {
    const c = ibge.campos.find((x) => x.chave === chave);
    assert.equal(c.status, 'indisponivel');
    assert.equal(c.valor, null);
  }
  assert.equal(ibge.campos.find((c) => c.chave === 'ibge.populacao').valor, 1000, 'a populacao segue ok');
  assert.equal(ibge.status, 'parcial');
  assert.equal(status(r).siconfi, 'ok');
});

test('indicador B nao aparece: segue pendente e independente (sem campo, sem valor do A)', async () => {
  const { deps } = dependencias();
  const r = await criarConsultor(deps)('2313302');
  const todos = r.blocos.flatMap((b) => b.campos);
  assert.equal(todos.some((c) => /fontes externas/i.test(c.rotulo) || /fontesExternas|receitasExternas/i.test(c.chave)), false);
});

test('conector que devolve algo fora do formato novo: o campo fica pendente (nunca inventa valor)', async () => {
  const { deps } = dependencias({
    consultarMunicipio: async (c) => ({
      municipio: { codigoIbge: c, nome: 'Tauá', uf: { sigla: 'CE', nome: 'Ceará' }, fonte: 'IBGE', dataColeta: 'x' },
      populacao: { valor: 65035, ano: 2026, dataReferencia: '01/07/2026', fonte: 'SIDRA', dataColeta: 'x', urlOrigem: 'https://exemplo.test/pop' },
      indicadores: {},
    }),
  });
  const r = await criarConsultor(deps)('2313302');
  const a = r.blocos.find((b) => b.id === 'ibge').campos.find((c) => c.chave === 'ibge.transferenciasCorrentes');
  assert.equal(a.status, 'pendente');
  assert.equal(a.valor, null);
});

test('o bloco informa se o arquivo nacional veio do cache ou da rede', async () => {
  const { deps } = dependencias();
  const r = await criarConsultor(deps)('2313302');
  const detalhe = (id, rotulo) => r.blocos.find((b) => b.id === id).detalhes.find((d) => d.rotulo === rotulo)?.valor;
  assert.match(detalhe('capag', 'Arquivo nacional'), /reaproveitado do cache/);
  assert.match(detalhe('cauc', 'Arquivo nacional'), /baixado agora/);
  assert.equal(detalhe('capag', 'Arquivo coletado em'), '2026-11-06T09:00:00.000Z');
});

test('aviso do cache (revalidacao falhou) aparece nos detalhes', async () => {
  const { deps } = dependencias({
    obterContextoCapag: async () => ({ contexto: {}, cache: { origem: 'cache-sem-revalidar', coletadoEm: '2026-11-05T09:00:00.000Z', idadeMs: 3_600_000, aviso: 'Nao foi possivel revalidar CAPAG no CKAN (timeout)' } }),
  });
  const r = await criarConsultor(deps)('2313302');
  const detalhes = r.blocos.find((b) => b.id === 'capag').detalhes;
  assert.match(detalhes.find((d) => d.rotulo === 'Aviso do cache').valor, /timeout/);
});

test('uma fonte que lanca erro fica indisponivel e as outras seguem normalmente', async () => {
  const { deps } = dependencias({ consultarIndicadoresFiscais: async () => { throw new Error('Siconfi fora do ar'); } });
  const r = await criarConsultor(deps)('2313302');
  assert.deepEqual(status(r), { ibge: 'ok', siconfi: 'indisponivel', capag: 'ok', cauc: 'ok', pendencias: 'pendente' });
  assert.match(r.blocos.find((b) => b.id === 'siconfi').motivo, /Siconfi fora do ar/);
});

test('falha ao carregar o arquivo nacional do CAPAG afeta so o CAPAG', async () => {
  const { deps, chamadas } = dependencias({ obterContextoCapag: async () => { throw new Error('fetch failed (3 tentativas)'); } });
  const r = await criarConsultor(deps)('2313302');
  assert.deepEqual(status(r), { ibge: 'ok', siconfi: 'ok', capag: 'indisponivel', cauc: 'ok', pendencias: 'pendente' });
  assert.match(r.blocos.find((b) => b.id === 'capag').motivo, /fetch failed/);
  assert.equal(chamadas.capag.length, 0, 'sem contexto nao tenta consultar');
});

test('municipio que nao esta na planilha do CAPAG: indisponivel com o motivo do conector (sem inventar)', async () => {
  const { deps } = dependencias({
    buscarClassificacaoCapag: async () => ({ status: 'indisponivel', motivo: 'o codigo 5101837 NAO foi encontrado na planilha', classificacaoCapag: null, fonte: 'CKAN', dataColeta: 'x', urlRecurso: null }),
  });
  const r = await criarConsultor(deps)('5101837');
  const capag = r.blocos.find((b) => b.id === 'capag');
  assert.equal(capag.status, 'indisponivel');
  assert.equal(capag.campos[0].valor, null, 'sem valor, nunca zero');
  assert.match(capag.campos[0].motivo, /NAO foi encontrado/);
  assert.equal(r.blocos.find((b) => b.id === 'cauc').status, 'ok');
});
