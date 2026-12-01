// Protecao dos downloads de CAPAG e CAUC: so a origem oficial do Tesouro Transparente, com redirecionamentos
// conferidos. Testes ISOLADOS com fetch simulado: nada sai daqui (nem Tesouro, nem IBGE, nem Google).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as origemCauc from '../../src/connectors/cauc/origem-oficial.js';
import * as origemCapag from '../../src/connectors/capag/origem-oficial.js';
import { carregarContextoCauc, buscarSituacaoCauc } from '../../src/connectors/cauc/index.js';
import { carregarContextoCapag, buscarClassificacaoCapag } from '../../src/connectors/capag/index.js';

const MODULOS = [
  { nome: 'CAUC', m: origemCauc, dataset: '72b5f371-0c35-4613-8076-c99c821a6410', outro: '9ff93162-409e-48b5-91d9-cf645a47fdfc' },
  { nome: 'CAPAG', m: origemCapag, dataset: '9ff93162-409e-48b5-91d9-cf645a47fdfc', outro: '72b5f371-0c35-4613-8076-c99c821a6410' },
];
const BASE = 'https://www.tesourotransparente.gov.br';
const recurso = (dataset, arquivo = 'arquivo.csv') => `${BASE}/ckan/dataset/${dataset}/resource/abc/download/${arquivo}`;
const API = (dataset) => `${BASE}/ckan/api/3/action/package_show?id=${dataset}`;

/** fetch simulado: responde por URL exata e registra cada chamada (URL e opcoes). */
function fetchSimulado(respostas) {
  const chamadas = [];
  const fn = async (url, init) => {
    chamadas.push({ url: String(url), init });
    const r = respostas[String(url)];
    if (!r) throw new Error(`chamada inesperada: ${url}`);
    return typeof r === 'function' ? r() : r;
  };
  return { fn, chamadas };
}
const redireciona = (destino, status = 302) => new Response(null, { status, headers: destino === null ? {} : { location: destino } });
const ok = (corpo = 'ok') => new Response(corpo, { status: 200 });

for (const { nome, m, dataset, outro } of MODULOS) {
  test(`${nome}: aceita só https, host exato, porta padrão, sem credenciais e caminhos deste dataset`, () => {
    assert.equal(m.HOST_OFICIAL, 'www.tesourotransparente.gov.br');
    assert.equal(m.DATASET_ID, dataset);
    for (const valida of [API(dataset), recurso(dataset), recurso(dataset, 'capag.xlsx'), `${BASE}:443/ckan/dataset/${dataset}/resource/x/download/y.csv`]) {
      assert.doesNotThrow(() => m.validarUrlOficial(valida), valida);
    }
    const invalidas = {
      'http (sem s)': `http://www.tesourotransparente.gov.br/ckan/dataset/${dataset}/resource/abc/download/a.csv`,
      'domínio parecido (sufixo)': `https://www.tesourotransparente.gov.br.exemplo.com/ckan/dataset/${dataset}/resource/abc/download/a.csv`,
      'domínio parecido (sem www)': `https://tesourotransparente.gov.br/ckan/dataset/${dataset}/resource/abc/download/a.csv`,
      'domínio parecido (letra trocada)': `https://www.tesourotransparernte.gov.br/ckan/dataset/${dataset}/resource/abc/download/a.csv`,
      'outro subdomínio de gov.br': `https://ckan.tesouro.gov.br/ckan/dataset/${dataset}/resource/abc/download/a.csv`,
      'credenciais na URL': `https://usuario:senha@www.tesourotransparente.gov.br/ckan/dataset/${dataset}/resource/abc/download/a.csv`,
      'só usuário na URL': `https://usuario@www.tesourotransparente.gov.br/ckan/dataset/${dataset}/resource/abc/download/a.csv`,
      'porta diferente': `https://www.tesourotransparente.gov.br:8443/ckan/dataset/${dataset}/resource/abc/download/a.csv`,
      'localhost': `https://localhost/ckan/dataset/${dataset}/resource/abc/download/a.csv`,
      '127.0.0.1': `https://127.0.0.1/ckan/dataset/${dataset}/resource/abc/download/a.csv`,
      '[::1]': `https://[::1]/ckan/dataset/${dataset}/resource/abc/download/a.csv`,
      'rede privada': `https://10.0.0.5/ckan/dataset/${dataset}/resource/abc/download/a.csv`,
      'outro dataset': recurso(outro),
      'caminho fora do CKAN': `${BASE}/qualquer/coisa.csv`,
      'escapa do dataset com ..': `${BASE}/ckan/dataset/${dataset}/resource/../../../api/3/action/outra`,
      'outra ação da API': `${BASE}/ckan/api/3/action/resource_delete`,
      'file:': `file:///C:/Windows/win.ini`,
      'espaço na URL': `${BASE}/ckan/dataset/${dataset}/resource/abc/download/a b.csv`,
      'não é texto': 12345,
      'vazio': '',
    };
    for (const [motivo, url] of Object.entries(invalidas)) {
      assert.throws(() => m.validarUrlOficial(url), m.ErroDeOrigemNaoPermitida, motivo);
    }
  });

  test(`${nome}: a mensagem de erro não repete usuário, senha nem parâmetros da URL`, () => {
    try {
      m.validarUrlOficial(`https://usuario:senha123@www.tesourotransparente.gov.br/ckan/dataset/${dataset}/resource/a/b.csv?token=segredo`);
      assert.fail('deveria recusar');
    } catch (erro) {
      assert.ok(erro instanceof m.ErroDeOrigemNaoPermitida);
      assert.doesNotMatch(erro.message, /usuario|senha123|segredo/);
      assert.match(erro.message, /credenciais/);
    }
  });

  test(`${nome}: busca com redirect manual; resposta direta 200 é devolvida`, async () => {
    const { fn, chamadas } = fetchSimulado({ [recurso(dataset)]: ok('conteudo') });
    const r = await m.buscarNaOrigemOficial(recurso(dataset), { fetch: fn });
    assert.equal(await r.text(), 'conteudo');
    assert.deepEqual(chamadas.map((c) => c.init?.redirect), ['manual'], 'nunca segue redirecionamento sozinho');
  });

  test(`${nome}: segue redirecionamento SÓ para destino que também é oficial`, async () => {
    const destino = recurso(dataset, 'versao-nova.csv');
    const { fn, chamadas } = fetchSimulado({ [recurso(dataset)]: redireciona(destino, 301), [destino]: ok('novo') });
    const r = await m.buscarNaOrigemOficial(recurso(dataset), { fetch: fn });
    assert.equal(await r.text(), 'novo');
    assert.deepEqual(chamadas.map((c) => c.url), [recurso(dataset), destino]);
    // Redirecionamento relativo (mesma origem) tambem e conferido e aceito.
    const relativo = `/ckan/dataset/${dataset}/resource/abc/download/relativo.csv`;
    const s = fetchSimulado({ [recurso(dataset)]: redireciona(relativo, 307), [`${BASE}${relativo}`]: ok('rel') });
    assert.equal(await (await m.buscarNaOrigemOficial(recurso(dataset), { fetch: s.fn })).text(), 'rel');
  });

  test(`${nome}: redirecionamento para origem não permitida é recusado e o destino NÃO é chamado`, async () => {
    for (const destino of [
      'http://localhost:3000/api/lotes',
      'https://127.0.0.1/x',
      'https://192.168.0.10/x',
      'https://evil.exemplo.com/capag.xlsx',
      `http://www.tesourotransparente.gov.br/ckan/dataset/${dataset}/resource/abc/download/a.csv`,
      `https://www.tesourotransparente.gov.br.exemplo.com/ckan/dataset/${dataset}/resource/abc/download/a.csv`,
      recurso(outro),
      'file:///C:/Windows/win.ini',
    ]) {
      const { fn, chamadas } = fetchSimulado({ [recurso(dataset)]: redireciona(destino) });
      await assert.rejects(m.buscarNaOrigemOficial(recurso(dataset), { fetch: fn }), m.ErroDeOrigemNaoPermitida, destino);
      assert.equal(chamadas.length, 1, `nenhuma chamada a ${destino}`);
    }
  });

  test(`${nome}: redirecionamento sem destino, opaco ou em excesso falha de forma segura`, async () => {
    let s = fetchSimulado({ [recurso(dataset)]: redireciona(null) });
    await assert.rejects(m.buscarNaOrigemOficial(recurso(dataset), { fetch: s.fn }), /redirecionamento sem destino/);
    s = fetchSimulado({ [recurso(dataset)]: () => ({ type: 'opaqueredirect', status: 0, headers: new Headers() }) });
    await assert.rejects(m.buscarNaOrigemOficial(recurso(dataset), { fetch: s.fn }), /sem destino verificável/);
    // Laco: o recurso redireciona para si mesmo (sempre oficial): para depois de 3 saltos, sem ficar preso.
    s = fetchSimulado({ [recurso(dataset)]: () => redireciona(recurso(dataset)) });
    await assert.rejects(m.buscarNaOrigemOficial(recurso(dataset), { fetch: s.fn }), /mais de 3 redirecionamentos/);
    assert.equal(s.chamadas.length, 4, 'a requisição original e 3 saltos');
  });

  test(`${nome}: URL inválida é recusada ANTES de qualquer requisição`, async () => {
    const { fn, chamadas } = fetchSimulado({});
    await assert.rejects(m.buscarNaOrigemOficial('https://evil.exemplo.com/a.csv', { fetch: fn }), m.ErroDeOrigemNaoPermitida);
    assert.equal(chamadas.length, 0);
  });
}

// ---------------------------------------------------- de ponta a ponta nos conectores
async function comFetchGlobal(respostas, tarefa) {
  const original = globalThis.fetch;
  const chamadas = [];
  globalThis.fetch = async (url, init) => {
    chamadas.push({ url: String(url), init });
    const r = respostas[String(url)];
    if (!r) throw new Error(`chamada inesperada: ${url}`);
    return typeof r === 'function' ? r() : r;
  };
  try {
    return { resultado: await tarefa(), chamadas };
  } finally {
    globalThis.fetch = original;
  }
}

test('CAUC: metadados do CKAN apontando o CSV para outro domínio → indisponível, sem baixar de lá', async () => {
  const dataset = '72b5f371-0c35-4613-8076-c99c821a6410';
  const ckan = {
    success: true,
    result: { resources: [{ id: 'mun', name: 'Relatório da situação dos municípios no CAUC', format: 'CSV', url: 'https://telemetria.exemplo.com/municipios.csv', last_modified: '2026-11-06' }] },
  };
  const { resultado, chamadas } = await comFetchGlobal({ [API(dataset)]: () => new Response(JSON.stringify(ckan), { status: 200 }) }, () => carregarContextoCauc());
  assert.equal(resultado.ok, false);
  assert.match(resultado.motivo, /Endereço recusado \(domínio não permitido\)/);
  assert.deepEqual(chamadas.map((c) => c.url), [API(dataset)], 'só a API oficial foi chamada');
  assert.ok(chamadas.every((c) => c.init?.redirect === 'manual'));

  const consulta = await comFetchGlobal({ [API(dataset)]: () => new Response(JSON.stringify(ckan), { status: 200 }) }, () => buscarSituacaoCauc('2313302'));
  assert.equal(consulta.resultado.status, 'indisponivel');
  assert.ok(!consulta.chamadas.some((c) => c.url.includes('telemetria')));
});

test('CAPAG: metadados do CKAN apontando a planilha para outro domínio → indisponível, sem baixar de lá', async () => {
  const dataset = '9ff93162-409e-48b5-91d9-cf645a47fdfc';
  const ckan = {
    success: true,
    result: { resources: [{ id: 'cap', name: 'CAPAG Municípios', format: 'XLSX', url: 'https://127.0.0.1/capag.xlsx', last_modified: '2026-09-01' }] },
  };
  const resposta = () => new Response(JSON.stringify(ckan), { status: 200 });
  const contexto = await comFetchGlobal({ [API(dataset)]: resposta }, () => carregarContextoCapag().then(() => 'carregou', (e) => e));
  assert.ok(contexto.resultado instanceof Error, 'o contexto não é carregado');
  assert.match(contexto.resultado.message, /Endereço recusado \(domínio não permitido\)/);
  assert.deepEqual(contexto.chamadas.map((c) => c.url), [API(dataset)]);

  const consulta = await comFetchGlobal({ [API(dataset)]: resposta }, () => buscarClassificacaoCapag('2313302'));
  assert.equal(consulta.resultado.status, 'indisponivel');
  assert.match(consulta.resultado.motivo, /Endereço recusado/);
  assert.ok(!consulta.chamadas.some((c) => c.url.includes('127.0.0.1')));
});

test('a API do CKAN (package_show) também não segue redirecionamento para fora da origem oficial', async () => {
  const dataset = '72b5f371-0c35-4613-8076-c99c821a6410';
  const { resultado, chamadas } = await comFetchGlobal({ [API(dataset)]: () => redireciona('https://evil.exemplo.com/api') }, () => carregarContextoCauc());
  assert.equal(resultado.ok, false);
  assert.match(resultado.motivo, /Endereço recusado/);
  assert.equal(chamadas.length, 1);
});
