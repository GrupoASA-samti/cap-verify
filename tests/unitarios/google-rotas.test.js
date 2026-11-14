// Testes do cliente da Google Routes API com fetch SIMULADO. Nenhuma chamada real ao Google, nenhuma chave real.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  calcularDistancia, montarCorpo, URL_COMPUTE_ROUTES, MASCARA_DE_CAMPOS, DISTANCIA_MAXIMA_EM_METROS,
} from '../../src/connectors/google-rotas/index.js';

const CHAVE_FALSA = 'CHAVE-FALSA-DE-TESTE-1234567890';
const TAUA = { latitude: -6.001725, longitude: -40.294825 };
const FORTALEZA = { latitude: -3.725409, longitude: -38.523613 };

function fetchSimulado(resposta) {
  const chamadas = [];
  const f = async (url, init) => {
    chamadas.push({ url, init });
    if (resposta instanceof Error) throw resposta;
    if (typeof resposta === 'function') return resposta(url, init);
    return resposta;
  };
  f.chamadas = chamadas;
  return f;
}
const http = (status, corpo, { json = true } = {}) => ({ ok: status >= 200 && status < 300, status, json: async () => { if (!json) throw new SyntaxError('x'); return corpo; } });
const chamar = (fetch, extra = {}) => calcularDistancia({ origem: TAUA, destino: FORTALEZA, chave: CHAVE_FALSA, fetch, ...extra });

// -------------------------------------------------------- a requisicao (e o preco)
test('requisicao: URL oficial, POST, chave SO no cabecalho, mascara so de distanceMeters', async () => {
  const f = fetchSimulado(http(200, { routes: [{ distanceMeters: 330_500 }] }));
  const r = await chamar(f);
  assert.equal(f.chamadas.length, 1, 'exatamente UMA chamada');
  const { url, init } = f.chamadas[0];
  assert.equal(url, 'https://routes.googleapis.com/directions/v2:computeRoutes');
  assert.equal(url, URL_COMPUTE_ROUTES);
  assert.equal(url.includes(CHAVE_FALSA), false, 'a chave nunca vai na URL');
  assert.equal(init.method, 'POST');
  assert.equal(init.headers['X-Goog-Api-Key'], CHAVE_FALSA);
  assert.equal(init.headers['X-Goog-FieldMask'], 'routes.distanceMeters');
  assert.equal(MASCARA_DE_CAMPOS, 'routes.distanceMeters');
  assert.equal(init.headers['Content-Type'], 'application/json');
  assert.equal(init.body.includes(CHAVE_FALSA), false, 'nem no corpo');
  assert.deepEqual(r, { status: 'ok', distanciaMetros: 330_500 });
});

test('o corpo trava o SKU Essentials: DRIVE, TRAFFIC_UNAWARE explicito, sem departureTime, sem polilinha, sem alternativas', async () => {
  const corpo = montarCorpo(TAUA, FORTALEZA);
  assert.deepEqual(corpo, {
    origin: { location: { latLng: { latitude: -6.001725, longitude: -40.294825 } } },
    destination: { location: { latLng: { latitude: -3.725409, longitude: -38.523613 } } },
    travelMode: 'DRIVE',
    routingPreference: 'TRAFFIC_UNAWARE',
    computeAlternativeRoutes: false,
    languageCode: 'pt-BR',
    units: 'METRIC',
  });
  const texto = JSON.stringify(corpo);
  assert.doesNotMatch(texto, /TRAFFIC_AWARE|departureTime|arrivalTime|polyline|waypoints|intermediates|optimizeWaypointOrder|routeModifiers|extraComputations|requestedReferenceRoutes|TWO_WHEELER|TRANSIT/);
  assert.doesNotMatch(MASCARA_DE_CAMPOS, /polyline|duration|legs|travelAdvisory|steps|viewport/, 'a mascara so pede a distancia (sem polilinha: nada de mapa)');
});

test('o fonte do conector nunca usa TRAFFIC_AWARE nem departureTime (o exemplo da documentacao do Google usaria Pro)', async () => {
  const fonte = await readFile(new URL('../../src/connectors/google-rotas/index.js', import.meta.url), 'utf8');
  const semComentarios = fonte.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(semComentarios, /TRAFFIC_AWARE|departureTime|polyline|console\./);
  assert.match(semComentarios, /TRAFFIC_UNAWARE/);
});

// -------------------------------------------------------------- resultados
test('sucesso: devolve so a distancia em metros (e nada de chave, corpo bruto ou outros campos)', async () => {
  const r = await chamar(fetchSimulado(http(200, { routes: [{ distanceMeters: 1234, duration: '10s', polyline: { encodedPolyline: 'abc' } }] })));
  assert.deepEqual(r, { status: 'ok', distanciaMetros: 1234 });
});

test('sem rota: {} ou routes vazia = "sem rota" (nunca zero); distancia ausente, zero, negativa, texto ou enorme = resposta invalida', async () => {
  for (const corpo of [{}, { routes: [] }]) {
    const r = await chamar(fetchSimulado(http(200, corpo)));
    assert.equal(r.status, 'indisponivel');
    assert.equal(r.codigo, 'SEM_ROTA');
    assert.equal(r.chamadaFeita, true);
  }
  for (const distanceMeters of [undefined, 0, -5, '330000', null, Number.NaN, DISTANCIA_MAXIMA_EM_METROS + 1]) {
    const r = await chamar(fetchSimulado(http(200, { routes: [{ distanceMeters }] })));
    assert.equal(r.status, 'indisponivel', String(distanceMeters));
    assert.equal(r.codigo, 'RESPOSTA_INVALIDA', String(distanceMeters));
    assert.equal(r.distanciaMetros, undefined);
  }
  for (const corpo of [null, 'texto', [], { routes: 'x' }, { routes: [null] }]) {
    const r = await chamar(fetchSimulado(http(200, corpo)));
    assert.equal(r.status, 'indisponivel');
  }
  const semJson = await chamar(fetchSimulado(http(200, null, { json: false })));
  assert.equal(semJson.codigo, 'RESPOSTA_INVALIDA');
});

test('erros do Google viram motivos FIXOS, sem repetir o texto do Google (que poderia ter detalhes da chave)', async () => {
  const casos = [
    [429, { error: { status: 'RESOURCE_EXHAUSTED', message: `Quota exceeded for key ${CHAVE_FALSA}` } }, 'COTA'],
    [200 + 203, { error: { status: 'PERMISSION_DENIED', message: `API key ${CHAVE_FALSA} not valid` } }, 'CHAVE'],
    [401, { error: { status: 'UNAUTHENTICATED' } }, 'CHAVE'],
    [403, null, 'CHAVE'],
    [404, { error: { status: 'NOT_FOUND', message: 'nada' } }, 'SEM_ROTA'],
    [400, { error: { status: 'INVALID_ARGUMENT', message: `campo ${CHAVE_FALSA}` } }, 'REQUISICAO_INVALIDA'],
    [500, { error: { status: 'INTERNAL' } }, 'SERVIDOR'],
    [503, null, 'SERVIDOR'],
  ];
  for (const [status, corpo, codigo] of casos) {
    const r = await chamar(fetchSimulado(http(status, corpo)));
    assert.equal(r.status, 'indisponivel', String(status));
    assert.equal(r.codigo, codigo, String(status));
    assert.equal(r.chamadaFeita, true);
    assert.equal(JSON.stringify(r).includes(CHAVE_FALSA), false, 'a chave nao aparece no resultado');
    assert.doesNotMatch(r.motivo, /Quota exceeded|not valid|campo /);
  }
  // 429 por status HTTP sem corpo
  assert.equal((await chamar(fetchSimulado(http(429, null, { json: false })))).codigo, 'COTA');
});

test('rede caiu e tempo esgotado: indisponivel (REDE), a tentativa conta (chamadaFeita), SEM repeticao e sem texto do erro', async () => {
  const f = fetchSimulado(new Error(`falha em https://x?key=${CHAVE_FALSA}`));
  const r = await chamar(f);
  assert.equal(f.chamadas.length, 1, 'nenhuma tentativa automatica');
  assert.equal(r.codigo, 'REDE');
  assert.equal(r.chamadaFeita, true);
  assert.equal(JSON.stringify(r).includes(CHAVE_FALSA), false);

  let sinal;
  const lento = (url, init) => new Promise((_, rejeitar) => { sinal = init.signal; init.signal.addEventListener('abort', () => rejeitar(Object.assign(new Error('abortado'), { name: 'AbortError' }))); });
  const t = await chamar(lento, { timeoutMs: 20 });
  assert.equal(t.codigo, 'REDE');
  assert.equal(sinal.aborted, true);
});

test('antes de chamar: chave ausente/curta e pontos invalidos NAO fazem requisicao (chamadaFeita=false)', async () => {
  for (const chave of [undefined, '', 'curta', null, 123]) {
    const f = fetchSimulado(http(200, { routes: [{ distanceMeters: 1 }] }));
    const r = await calcularDistancia({ origem: TAUA, destino: FORTALEZA, chave, fetch: f });
    assert.equal(r.codigo, 'SEM_CHAVE');
    assert.equal(r.chamadaFeita, false);
    assert.equal(f.chamadas.length, 0);
  }
  for (const [o, d] of [[null, FORTALEZA], [TAUA, undefined], [{ latitude: 'x', longitude: 1 }, FORTALEZA], [{ latitude: 91, longitude: 0 }, FORTALEZA], [TAUA, { latitude: 0, longitude: 181 }], [{ latitude: Number.NaN, longitude: 0 }, FORTALEZA]]) {
    const f = fetchSimulado(http(200, { routes: [{ distanceMeters: 1 }] }));
    const r = await calcularDistancia({ origem: o, destino: d, chave: CHAVE_FALSA, fetch: f });
    assert.equal(r.codigo, 'PONTOS_INVALIDOS');
    assert.equal(r.chamadaFeita, false);
    assert.equal(f.chamadas.length, 0);
  }
});

test('cada chamada a calcularDistancia faz exatamente 1 requisicao, mesmo em erro (sem laco de repeticao)', async () => {
  for (const resposta of [http(500, null), http(429, null), http(200, {}), new Error('x')]) {
    const f = fetchSimulado(resposta);
    await chamar(f);
    assert.equal(f.chamadas.length, 1);
  }
});

test('o conector nao guarda nada: sem fs, sem cache, sem log, e nao importa outros conectores', async () => {
  const bruto = await readFile(new URL('../../src/connectors/google-rotas/index.js', import.meta.url), 'utf8');
  const fonte = bruto.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, ''); // so o codigo, sem os comentarios
  assert.doesNotMatch(fonte, /node:fs|writeFile|localStorage|console\.|from '\.\.\/(ibge|siconfi|capag|cauc|localidades-ibge)/);
  assert.doesNotMatch(fonte, /let (cache|resultados|ultimo)|new Map\(|memo/i);
});
