// Testes do consolidador por municipio (sem rede): blocos separados e falha isolada por fonte.
import test from 'node:test';
import assert from 'node:assert/strict';
import { criarConsultor } from '../../src/app/consolidar.js';

const siconfiItem = (valor) => ({
  status: 'ok', valor, exercicio: 2026, periodicidade: 'Q', periodo: 2,
  fonte: 'Siconfi - RGF', dataColeta: '2026-11-06T10:00:00.000Z', urlOrigem: 'https://exemplo.test/rgf',
});

function dependencias(sobrescritas = {}) {
  const chamadas = { capag: [], cauc: [] };
  const base = {
    consultarMunicipio: async (c) => ({
      municipio: { codigoIbge: c, nome: 'Tauá', uf: { sigla: 'CE', nome: 'Ceará' }, fonte: 'IBGE', dataColeta: '2026-11-06T10:00:00.000Z' },
      populacao: { valor: 65035, ano: 2026, dataReferencia: '01/07/2026', fonte: 'SIDRA', dataColeta: '2026-11-06T10:00:00.000Z', urlOrigem: 'https://exemplo.test/pop' },
      indicadores: { percentualTransferenciasCorrentes: { status: 'aguardando confirmação da fonte e definição' } },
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
