// Testes offline do conector CAUC refatorado (contexto compartilhado), com fetch simulado.
// Tambem exercita, com dados SINTETICOS, valores que ainda nao apareceram nos dados reais ("!" e validade vencida).
import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { buscarSituacaoCauc, carregarContextoCauc } from '../../src/connectors/cauc/index.js';

const CSV = [
  '"Data da Pesquisa: 06/11/2026"',
  '"Tipo de Ente: Municípios"',
  '"Abrangência: CNPJ principal dos Entes Federados"',
  '"UF";"Nome do Ente Federado";"Código IBGE";"Código SIAFI";"Região";"População";"Fonte";"1.1";"1.2";"1.3"',
  '"CE";"Tauá";"2313302";"1567";"NE";"55755";;"28/12/26";"!";"Desabilitado"',
  '"CE";"Sobral";"2312908";"1111";"NE";"212437";;"01/01/26";"06/11/26";"Desabilitado"',
  '"Código do Itens";"Exigência"',
  '"1.1";"Regularidade quanto a Tributos"',
  '"4.3";"Regularidade quanto à Concessão de Incentivos Fiscais"',
].join('\r\n');

// Enderecos no formato oficial (o conector so baixa da origem oficial do Tesouro Transparente). Nada sai daqui:
// o fetch e simulado.
const RECURSOS = 'https://www.tesourotransparente.gov.br/ckan/dataset/72b5f371-0c35-4613-8076-c99c821a6410/resource';
const URL_DO_CSV = `${RECURSOS}/mun/download/municipios.csv`;
const CKAN = {
  success: true,
  result: {
    resources: [
      { id: 'meta', name: 'Metadados CAUC Municípios', format: 'PDF', url: `${RECURSOS}/meta/download/metadados.pdf`, last_modified: '2025-03-06T09:13:06' },
      { id: 'est', name: 'Relatório da situação dos estados e do DF no CAUC', format: 'CSV', url: `${RECURSOS}/est/download/estados.csv`, last_modified: '2026-11-06T11:10:03' },
      { id: 'mun', name: 'Relatório da situação dos municípios no CAUC', format: 'CSV', url: URL_DO_CSV, last_modified: '2026-11-06T11:10:05' },
    ],
  },
};

const fetchOriginal = globalThis.fetch;
let chamadas;

function simularRede({ derrubar = false } = {}) {
  chamadas = [];
  globalThis.fetch = async (url) => {
    chamadas.push(String(url));
    if (derrubar) throw new TypeError('fetch failed');
    if (String(url).includes('package_show')) return new Response(JSON.stringify(CKAN), { status: 200 });
    if (String(url) === URL_DO_CSV) {
      return new Response(Buffer.from(CSV, 'latin1'), { status: 200 }); // o CSV real e Windows-1252
    }
    return new Response('nao encontrado', { status: 404 });
  };
}

beforeEach(() => simularRede());
afterEach(() => { globalThis.fetch = fetchOriginal; });

test('sem contexto: descobre o recurso e baixa o CSV a cada consulta (comportamento de sempre)', async () => {
  const r = await buscarSituacaoCauc('2313302', { nomeEsperado: 'Tauá', ufEsperada: 'CE' });
  assert.equal(r.status, 'ok');
  assert.equal(r.nome, 'Tauá');
  assert.equal(chamadas.length, 2);
  await buscarSituacaoCauc('2312908');
  assert.equal(chamadas.length, 4, 'sem contexto, cada consulta baixa de novo');
});

test('com contexto: varias consultas, o arquivo e baixado uma unica vez', async () => {
  const contexto = await carregarContextoCauc();
  assert.equal(contexto.ok, true);
  assert.equal(chamadas.length, 2);
  const a = await buscarSituacaoCauc('2313302', { contexto });
  const b = await buscarSituacaoCauc('2312908', { contexto });
  const c = await buscarSituacaoCauc('9999999', { contexto });
  assert.equal(chamadas.length, 2, 'nenhuma chamada de rede nas consultas com contexto');
  assert.equal(a.status, 'ok');
  assert.equal(b.status, 'ok');
  assert.equal(c.status, 'indisponivel');
  assert.match(c.motivo, /nao encontrado/);
});

test('dataColeta com contexto e a coleta do arquivo, nao a da consulta', async () => {
  const contexto = await carregarContextoCauc();
  const r = await buscarSituacaoCauc('2313302', { contexto });
  assert.equal(r.dataColeta, contexto.coletadoEm);
});

test('valores especiais: "!" sem comprovacao, "Desabilitado" e validade ja vencida na data da pesquisa', async () => {
  const contexto = await carregarContextoCauc();
  const taua = await buscarSituacaoCauc('2313302', { contexto });
  const item = (r, codigo) => r.itens.find((i) => i.item === codigo);
  assert.equal(item(taua, '1.1').situacao, 'data-de-validade');
  assert.equal(item(taua, '1.1').dataDeValidade, '2026-12-28');
  assert.equal(item(taua, '1.1').validadeJaPassada, false);
  assert.equal(item(taua, '1.2').situacao, 'sem-comprovacao');
  assert.equal(item(taua, '1.2').dataDeValidade, null);
  assert.equal(item(taua, '1.3').situacao, 'desabilitado');
  assert.deepEqual(
    [taua.resumo.comDataDeValidade, taua.resumo.semComprovacao, taua.resumo.desabilitados],
    [1, 1, 1]
  );
  const sobral = await buscarSituacaoCauc('2312908', { contexto });
  assert.equal(item(sobral, '1.1').validadeJaPassada, true, '01/01/26 e anterior a data da pesquisa (06/11/2026)');
});

test('itens da legenda sem coluna (4.3) e acentos Windows-1252 sao tratados', async () => {
  const contexto = await carregarContextoCauc();
  assert.equal(contexto.diagnosticoBase.codificacao, 'windows-1252');
  assert.deepEqual(contexto.diagnosticoBase.itensDaLegendaSemColunaNoCsv, ['4.3']);
  assert.equal(contexto.diagnosticoBase.totalDeLinhasDeDados, 2);
});

test('rede fora do ar: o contexto volta como falha de rede (vale tentar de novo) e a consulta fica indisponivel', async () => {
  simularRede({ derrubar: true });
  const contexto = await carregarContextoCauc();
  assert.equal(contexto.ok, false);
  assert.equal(contexto.falhaDeRede, true);
  const r = await buscarSituacaoCauc('2313302', { contexto });
  assert.equal(r.status, 'indisponivel');
  assert.match(r.motivo, /fetch failed/);
  assert.equal(r.dataColeta, contexto.coletadoEm);
});

test('o contexto nao e alterado pelas consultas (pode ser compartilhado)', async () => {
  const contexto = await carregarContextoCauc();
  const antes = JSON.stringify(contexto);
  await buscarSituacaoCauc('2313302', { contexto });
  await buscarSituacaoCauc('2312908', { contexto });
  assert.equal(JSON.stringify(contexto), antes);
});
