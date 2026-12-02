// Protecao das requisicoes dos conectores IBGE (API de dados), Localidades do Brasil 2022 (arquivo do IBGE) e Siconfi:
// so as origens oficiais ja usadas no codigo, com redirecionamentos conferidos um a um (maximo de 3 saltos).
// Testes ISOLADOS com fetch simulado: nada sai daqui (nem IBGE, nem Tesouro, nem Google).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as origemIbge from '../../src/connectors/ibge/origem-oficial.js';
import * as origemSiconfi from '../../src/connectors/siconfi/origem-oficial.js';
import * as origemLocalidades from '../../src/connectors/localidades-ibge/origem-oficial.js';
import { buscarMunicipioPorCodigo, listarMunicipios } from '../../src/connectors/ibge/localidades.js';
import { buscarPopulacaoEstimada } from '../../src/connectors/ibge/populacao.js';
import { buscarTransferenciasCorrentes, montarUrl } from '../../src/connectors/ibge/transferencias-correntes.js';
import { buscarAnexoRgf } from '../../src/connectors/siconfi/rgf.js';
import { obterLocalidades, limparCacheDeMemoria, URL_DO_ARQUIVO, ErroDeLocalidades } from '../../src/connectors/localidades-ibge/index.js';

const IBGE = 'https://servicodados.ibge.gov.br';
const SICONFI = 'https://apidatalake.tesouro.gov.br/ords/siconfi/tt/rgf';
const RGF_QUERY = `${SICONFI}?an_exercicio=2026&in_periodicidade=Q&nr_periodo=2&co_tipo_demonstrativo=RGF&no_anexo=RGF-Anexo+01&co_poder=E&id_ente=2313302`;

/** Para cada origem: URLs validas (as que o conector monta) e a troca de host para montar as invalidas. */
const MODULOS = [
  {
    nome: 'IBGE (API de dados)',
    m: origemIbge,
    host: 'servicodados.ibge.gov.br',
    validas: [
      `${IBGE}/api/v1/localidades/municipios/2313302`,
      `${IBGE}/api/v1/localidades/municipios`,
      `${IBGE}/api/v1/localidades/estados/CE/municipios`,
      `${IBGE}/api/v3/agregados/6579/periodos`,
      `${IBGE}/api/v3/agregados/6579/periodos/2026/variaveis/allxp?localidades=N6[2313302]`,
      montarUrl('231330', 2025),
      `${IBGE}:443/api/v1/localidades/municipios/2313302`,
    ],
    caminho: '/api/v1/localidades/municipios/2313302',
    caminhosRecusados: {
      'outra API do mesmo host': `${IBGE}/api/v2/malhas/2313302`,
      'outro agregado do SIDRA': `${IBGE}/api/v3/agregados/9999/periodos`,
      'outra pesquisa': `${IBGE}/api/v1/pesquisas/22/periodos/2025/indicadores/1/resultados/231330`,
      'escapa com ..': `${IBGE}/api/v1/localidades/../../v2/malhas/x`,
      'raiz': `${IBGE}/`,
    },
  },
  {
    nome: 'Siconfi',
    m: origemSiconfi,
    host: 'apidatalake.tesouro.gov.br',
    validas: [SICONFI, RGF_QUERY, `https://apidatalake.tesouro.gov.br:443/ords/siconfi/tt/rgf?id_ente=2313302`],
    caminho: '/ords/siconfi/tt/rgf',
    caminhosRecusados: {
      'outro endpoint (RREO)': 'https://apidatalake.tesouro.gov.br/ords/siconfi/tt/rreo?id_ente=2313302',
      'subcaminho': `${SICONFI}/extra`,
      'escapa com ..': 'https://apidatalake.tesouro.gov.br/ords/siconfi/tt/rgf/../../../outra',
      'documentação': 'https://apidatalake.tesouro.gov.br/docs/siconfi/',
    },
  },
  {
    nome: 'Localidades do Brasil 2022',
    m: origemLocalidades,
    host: 'geoftp.ibge.gov.br',
    validas: [URL_DO_ARQUIVO],
    caminho: new URL(URL_DO_ARQUIVO).pathname,
    caminhosRecusados: {
      'outro arquivo da mesma pasta': URL_DO_ARQUIVO.replace('Localidades_Brasil_shp.zip', 'outro.zip'),
      'outra edição': URL_DO_ARQUIVO.replace('/2022/', '/2010/'),
      'a pasta': URL_DO_ARQUIVO.replace('Localidades_Brasil_shp.zip', ''),
    },
  },
];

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
const json = (corpo) => new Response(JSON.stringify(corpo), { status: 200, headers: { 'content-type': 'application/json' } });

/** Destinos de redirecionamento que NUNCA podem ser seguidos (montados a partir do host e do caminho oficiais). */
function destinosProibidos(host, caminho) {
  return {
    'outro domínio': `https://exemplo.com${caminho}`,
    'domínio parecido (sufixo)': `https://${host}.exemplo.com${caminho}`,
    'domínio parecido (hífen)': `https://${host.replace('.', '-')}${caminho}`,
    'outro subdomínio de gov.br': `https://www.gov.br${caminho}`,
    'http (sem s)': `http://${host}${caminho}`,
    'localhost': `https://localhost${caminho}`,
    '127.0.0.1': `https://127.0.0.1${caminho}`,
    '[::1]': `https://[::1]${caminho}`,
    'rede privada 10.x': `https://10.0.0.5${caminho}`,
    'rede privada 192.168.x': `https://192.168.0.10${caminho}`,
    'metadados de nuvem 169.254.169.254': `https://169.254.169.254/latest/meta-data/`,
    'porta diferente': `https://${host}:8443${caminho}`,
    'credenciais': `https://usuario:senha@${host}${caminho}`,
    'file:': 'file:///C:/Windows/win.ini',
    'protocolo relativo para outro host': `//exemplo.com${caminho}`,
  };
}

const pastas = [];
after(async () => { for (const p of pastas) await rm(p, { recursive: true, force: true }); });

/** Troca o fetch global durante a funcao (os conectores IBGE e Siconfi usam o fetch global). */
async function comFetchGlobal(fn, corpo) {
  const original = globalThis.fetch;
  globalThis.fetch = fn;
  try {
    return await corpo();
  } finally {
    globalThis.fetch = original;
  }
}

for (const { nome, m, host, validas, caminho, caminhosRecusados } of MODULOS) {
  const urlValida = validas[0];

  test(`${nome}: aceita só https, host exato ${host}, porta padrão, sem credenciais e os caminhos já usados`, () => {
    assert.equal(m.HOST_OFICIAL, host);
    assert.equal(m.MAXIMO_DE_REDIRECIONAMENTOS, 3);
    for (const valida of validas) assert.doesNotThrow(() => m.validarUrlOficial(valida), valida);
    const invalidas = {
      ...destinosProibidos(host, caminho),
      ...caminhosRecusados,
      'domínio parecido (ponto final)': `https://${host}.${caminho}`,
      'domínio pai': `https://${host.split('.').slice(1).join('.')}${caminho}`,
      'só usuário na URL': `https://usuario@${host}${caminho}`,
      'ftp:': `ftp://${host}${caminho}`,
      'espaço na URL': `https://${host}${caminho} x`,
      'quebra de linha': `https://${host}${caminho}\n`,
      'não é texto': 12345,
      'vazio': '',
    };
    for (const [motivo, url] of Object.entries(invalidas)) {
      assert.throws(() => m.validarUrlOficial(url), m.ErroDeOrigemNaoPermitida, `${motivo}: ${url}`);
    }
  });

  test(`${nome}: a mensagem de erro não repete usuário, senha nem parâmetros da URL`, () => {
    assert.throws(
      () => m.validarUrlOficial(`https://usuario:senha123@${host}${caminho}?token=segredo`),
      (erro) => erro instanceof m.ErroDeOrigemNaoPermitida && /credenciais/.test(erro.message) && !/usuario|senha123|segredo/.test(erro.message),
    );
  });

  test(`${nome}: chamada normal (HTTP 200 direto) usa redirect manual e repassa signal e cabeçalhos`, async () => {
    const { fn, chamadas } = fetchSimulado({ [new URL(urlValida).href]: ok('conteudo') });
    const signal = AbortSignal.timeout(5_000);
    const r = await m.buscarNaOrigemOficial(urlValida, { fetch: fn, signal, headers: { 'User-Agent': 'teste' } });
    assert.equal(await r.text(), 'conteudo');
    assert.equal(chamadas.length, 1);
    assert.equal(chamadas[0].init.redirect, 'manual');
    assert.equal(chamadas[0].init.signal, signal);
    assert.deepEqual(chamadas[0].init.headers, { 'User-Agent': 'teste' });
    // Respostas sem redirecionamento (erros HTTP e 304) voltam como estão, para o conector tratar.
    for (const status of [204, 304, 404, 500]) {
      const s = fetchSimulado({ [new URL(urlValida).href]: () => new Response(null, { status }) });
      assert.equal((await m.buscarNaOrigemOficial(urlValida, { fetch: s.fn })).status, status);
    }
  });

  test(`${nome}: redirecionamento válido (mesma origem e caminho permitido) é seguido, inclusive relativo`, async () => {
    const destino = new URL(validas[validas.length > 1 ? 1 : 0]).href;
    for (const status of [301, 302, 303, 307, 308]) {
      const { fn, chamadas } = fetchSimulado({ [urlValida]: redireciona(destino, status), [destino]: ok('final') });
      if (destino === urlValida) {
        // So ha uma URL valida (arquivo de localidades): redireciona para ela mesma por caminho relativo, uma vez.
        let primeira = true;
        const f = async (url, init) => { chamadas.push({ url, init }); if (primeira) { primeira = false; return redireciona(caminho, status); } return ok('final'); };
        assert.equal(await (await m.buscarNaOrigemOficial(urlValida, { fetch: f })).text(), 'final');
      } else {
        assert.equal(await (await m.buscarNaOrigemOficial(urlValida, { fetch: fn })).text(), 'final');
      }
      assert.equal(chamadas.length, 2, `HTTP ${status}`);
      assert.ok(chamadas.every((c) => c.init.redirect === 'manual'));
    }
    // Relativo (so o caminho, mesma origem).
    let n = 0;
    const relativo = async (url) => (n++ === 0 ? redireciona(new URL(destino).pathname + new URL(destino).search) : ok('rel'));
    assert.equal(await (await m.buscarNaOrigemOficial(urlValida, { fetch: relativo })).text(), 'rel');
    assert.equal(n, 2);
  });

  test(`${nome}: redirecionamento para host ou protocolo não permitido é recusado, sem requisição ao destino`, async () => {
    for (const [motivo, destino] of Object.entries({ ...destinosProibidos(host, caminho), ...caminhosRecusados })) {
      const chamadas = [];
      const fn = async (url) => { chamadas.push(String(url)); return chamadas.length === 1 ? redireciona(destino) : ok('NAO DEVERIA CHEGAR AQUI'); };
      await assert.rejects(m.buscarNaOrigemOficial(urlValida, { fetch: fn }), m.ErroDeOrigemNaoPermitida, motivo);
      assert.equal(chamadas.length, 1, `${motivo}: o destino recusado não pode ser chamado`);
    }
  });

  test(`${nome}: excesso de saltos, redirecionamento sem destino ou opaco falham com segurança`, async () => {
    const destino = new URL(urlValida).href;
    let n = 0;
    const laco = async () => { n++; return redireciona(destino); };
    await assert.rejects(m.buscarNaOrigemOficial(urlValida, { fetch: laco }), /mais de 3 redirecionamentos/);
    assert.equal(n, 4, 'a chamada inicial e mais 3 saltos; o 4o redirecionamento não é seguido');

    await assert.rejects(m.buscarNaOrigemOficial(urlValida, { fetch: async () => redireciona(null) }), /sem destino/);
    await assert.rejects(m.buscarNaOrigemOficial(urlValida, { fetch: async () => ({ type: 'opaqueredirect', status: 0 }) }), /sem destino verificável/);
  });

  test(`${nome}: URL inicial fora da regra é recusada antes de qualquer requisição`, async () => {
    let chamadas = 0;
    const fn = async () => { chamadas++; return ok(); };
    for (const url of [`http://${host}${caminho}`, `https://localhost${caminho}`, `https://${host}.exemplo.com${caminho}`]) {
      await assert.rejects(m.buscarNaOrigemOficial(url, { fetch: fn }), m.ErroDeOrigemNaoPermitida, url);
    }
    assert.equal(chamadas, 0);
  });
}

// --------------------------------------------------------------------- conectores, de ponta a ponta (simulado)
test('IBGE Localidades: chamada normal passa; redirecionamento para fora lança antes de chamar o destino', async () => {
  const url = `${IBGE}/api/v1/localidades/municipios/2313302`;
  const municipio = { id: 2313302, nome: 'Tauá', microrregiao: { mesorregiao: { UF: { sigla: 'CE', nome: 'Ceará' } } } };
  const normal = fetchSimulado({ [url]: () => json(municipio) });
  const r = await comFetchGlobal(normal.fn, () => buscarMunicipioPorCodigo('2313302'));
  assert.equal(r.nome, 'Tauá');
  assert.equal(r.urlOrigem, url);
  assert.equal(normal.chamadas[0].init.redirect, 'manual');

  for (const destino of ['https://servicodados.ibge.gov.br.exemplo.com/x', 'http://servicodados.ibge.gov.br/api/v1/localidades/municipios', 'https://127.0.0.1/api']) {
    const chamadas = [];
    const fn = async (u) => { chamadas.push(String(u)); return redireciona(destino); };
    await assert.rejects(comFetchGlobal(fn, () => listarMunicipios()), origemIbge.ErroDeOrigemNaoPermitida, destino);
    assert.deepEqual(chamadas, [`${IBGE}/api/v1/localidades/municipios`]);
  }
});

test('IBGE População (SIDRA): redirecionamento válido é seguido; para localhost é recusado', async () => {
  const periodos = `${IBGE}/api/v3/agregados/6579/periodos`;
  const espelho = `${IBGE}/api/v3/agregados/6579/periodos?v=2`;
  const dados = `${IBGE}/api/v3/agregados/6579/periodos/2026/variaveis/allxp?localidades=N6[2313302]`;
  const corpoDados = [{ resultados: [{ series: [{ serie: { 2026: '65035' } }] }] }];
  const valido = fetchSimulado({ [periodos]: () => redireciona(espelho, 301), [espelho]: () => json([{ id: '2026' }]), [dados]: () => json(corpoDados) });
  const r = await comFetchGlobal(valido.fn, () => buscarPopulacaoEstimada('2313302'));
  assert.equal(r.valor, 65035);
  assert.equal(valido.chamadas.length, 3);

  const chamadas = [];
  const paraLocal = async (u) => { chamadas.push(String(u)); return redireciona('https://localhost/api/v3/agregados/6579/periodos'); };
  await assert.rejects(comFetchGlobal(paraLocal, () => buscarPopulacaoEstimada('2313302')), /domínio não permitido/);
  assert.deepEqual(chamadas, [periodos]);
});

test('IBGE indicador A: redirecionamento para fora vira indisponível com motivo (sem trocar de ano e sem chamar o destino)', async () => {
  const url = montarUrl('231330', 2025);
  const chamadas = [];
  const fn = async (u) => { chamadas.push(String(u)); return redireciona('https://evil.exemplo.com/roubo'); };
  const r = await buscarTransferenciasCorrentes('2313302', { fetch: fn, agora: () => new Date('2026-12-01T12:00:00Z') });
  assert.equal(r.status, 'indisponivel');
  assert.equal(r.valor, null);
  assert.match(r.motivo, /recusada por segurança/);
  assert.match(r.motivo, /domínio não permitido/);
  assert.match(r.motivo, /Não houve substituição por outro ano/);
  assert.deepEqual(chamadas, [url]);

  // Excesso de saltos dentro da propria origem tambem vira indisponivel.
  let n = 0;
  const laco = async () => { n++; return redireciona(url); };
  const t = await buscarTransferenciasCorrentes('2313302', { fetch: laco });
  assert.equal(t.status, 'indisponivel');
  assert.match(t.motivo, /mais de 3 redirecionamentos/);
  assert.equal(n, 4);
});

test('Siconfi RGF: chamada normal com redirect manual; redirecionamento http ou para outro host é recusado', async () => {
  const parametros = { idEnte: '2313302', noAnexo: 'RGF-Anexo 01', anExercicio: 2026, inPeriodicidade: 'Q', nrPeriodo: 2 };
  const normal = [];
  const fnNormal = async (u, init) => { normal.push({ u: String(u), init }); return json({ items: [{ conta: 'x' }] }); };
  const r = await comFetchGlobal(fnNormal, () => buscarAnexoRgf(parametros));
  assert.equal(r.linhas.length, 1);
  assert.equal(normal.length, 1);
  assert.equal(new URL(normal[0].u).origin + new URL(normal[0].u).pathname, SICONFI);
  assert.equal(normal[0].init.redirect, 'manual');

  for (const destino of [SICONFI.replace('https:', 'http:'), 'https://apidatalake.tesouro.gov.br.exemplo.com/ords/siconfi/tt/rgf', 'https://192.168.0.1/ords/siconfi/tt/rgf']) {
    const chamadas = [];
    const fn = async (u) => { chamadas.push(String(u)); return redireciona(destino, 307); };
    await assert.rejects(comFetchGlobal(fn, () => buscarAnexoRgf(parametros)), origemSiconfi.ErroDeOrigemNaoPermitida, destino);
    assert.equal(chamadas.length, 1, `${destino}: não pode ser chamado`);
  }
});

test('Localidades do Brasil 2022: redirecionamento para fora e URL trocada são recusados; nada vai para o cache', async () => {
  const pasta = await mkdtemp(path.join(tmpdir(), 'origem-localidades-'));
  pastas.push(pasta);
  limparCacheDeMemoria();
  const chamadas = [];
  const fn = async (u, init) => { chamadas.push({ u: String(u), init }); return redireciona('https://geoftp.ibge.gov.br.exemplo.com/Localidades_Brasil_shp.zip'); };
  await assert.rejects(
    obterLocalidades({ fetch: fn, pastaDoCache: pasta }),
    (e) => e instanceof ErroDeLocalidades && /recusado por segurança/.test(e.message) && /domínio não permitido/.test(e.message),
  );
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].u, URL_DO_ARQUIVO);
  assert.equal(chamadas[0].init.redirect, 'manual');
  assert.equal(chamadas[0].init.headers['User-Agent'], 'consulta-prefeituras-local/0.1');
  assert.ok(chamadas[0].init.signal, 'o tempo limite continua valendo');

  limparCacheDeMemoria();
  let tentativas = 0;
  await assert.rejects(
    obterLocalidades({ fetch: async () => { tentativas++; return ok(); }, pastaDoCache: pasta, url: 'https://127.0.0.1/Localidades_Brasil_shp.zip' }),
    /recusado por segurança/,
  );
  assert.equal(tentativas, 0, 'URL fora da regra não é chamada');
  assert.deepEqual(await readdir(pasta), [], 'nada gravado no cache');
});
