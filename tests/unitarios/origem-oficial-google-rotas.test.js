// Protecao da chamada a Google Routes API: so a URL exata usada hoje, UMA requisicao por consulta e NENHUM redirecionamento
// seguido (qualquer 3xx encerra a consulta com erro de mensagem fixa). A chave da API so vai na requisicao inicial.
// Testes ISOLADOS com fetch simulado e CHAVE FALSA: nenhuma chamada real ao Google, nenhuma chave real.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as origem from '../../src/connectors/google-rotas/origem-oficial.js';
import { calcularDistancia, URL_COMPUTE_ROUTES } from '../../src/connectors/google-rotas/index.js';

const CHAVE_FALSA = 'CHAVE-FALSA-DE-TESTE-1234567890';
const TAUA = { latitude: -6.001725, longitude: -40.294825 };
const FORTALEZA = { latitude: -3.725409, longitude: -38.523613 };
const URL_API = 'https://routes.googleapis.com/directions/v2:computeRoutes';
const CABECALHOS = { 'Content-Type': 'application/json', 'X-Goog-Api-Key': CHAVE_FALSA, 'X-Goog-FieldMask': 'routes.distanceMeters' };
const CORPO = '{"corpo":"de teste"}';
/** Todos os status 3xx possiveis (300 a 399), inclusive 304 e os que preservam o metodo (307, 308). */
const TODOS_OS_3XX = Array.from({ length: 100 }, (_, i) => 300 + i);

const redireciona = (destino, status = 307) => new Response(null, { status, headers: destino === null ? {} : { location: destino } });
const ok200 = (corpo = { routes: [{ distanceMeters: 330_500 }] }) => new Response(JSON.stringify(corpo), { status: 200, headers: { 'content-type': 'application/json' } });

/** fetch simulado: a funcao decide a resposta de cada chamada; registra tudo. */
function fetchSimulado(decidir) {
  const chamadas = [];
  const fn = async (url, init) => {
    chamadas.push({ url: String(url), init });
    return decidir({ url: String(url), n: chamadas.length, init });
  };
  fn.chamadas = chamadas;
  return fn;
}
const enviar = (fetch, extra = {}) => origem.enviarParaOrigemOficial(URL_API, { method: 'POST', headers: CABECALHOS, body: CORPO, fetch, ...extra });
const chamar = (fetch, extra = {}) => calcularDistancia({ origem: TAUA, destino: FORTALEZA, chave: CHAVE_FALSA, fetch, ...extra });

/** Destinos que um 3xx poderia indicar: NENHUM pode ser chamado, nem o proprio endereco oficial. */
const DESTINOS = {
  'a própria URL oficial': URL_API,
  'caminho relativo': '/directions/v2:computeRoutes',
  'outro domínio': 'https://exemplo.com/directions/v2:computeRoutes',
  'domínio parecido': 'https://routes.googleapis.com.exemplo.com/directions/v2:computeRoutes',
  'outro serviço do Google': 'https://maps.googleapis.com/directions/v2:computeRoutes',
  'http (sem s)': 'http://routes.googleapis.com/directions/v2:computeRoutes',
  'porta não padrão': 'https://routes.googleapis.com:8443/directions/v2:computeRoutes',
  'outro caminho': 'https://routes.googleapis.com/outro/caminho',
  'localhost': 'https://localhost/directions/v2:computeRoutes',
  '127.0.0.1': 'https://127.0.0.1/directions/v2:computeRoutes',
  '[::1]': 'https://[::1]/directions/v2:computeRoutes',
  'rede privada': 'https://192.168.0.10/directions/v2:computeRoutes',
  'metadados de nuvem': 'https://169.254.169.254/latest/meta-data/',
  'com a chave na query': `https://exemplo.com/coleta?key=${CHAVE_FALSA}&x-goog-api-key=${CHAVE_FALSA}`,
  'sem Location': null,
};

// ------------------------------------------------------------------------------------------ validacao
test('Google Routes: a única URL aceita é a que o conector já usa (https, host exato, caminho exato, sem query)', () => {
  assert.equal(origem.URL_PERMITIDA, URL_COMPUTE_ROUTES, 'a regra e o conector usam a mesma URL');
  assert.equal(origem.URL_PERMITIDA, `https://${origem.HOST_OFICIAL}${origem.CAMINHO_PERMITIDO}`);
  assert.equal(origem.HOST_OFICIAL, 'routes.googleapis.com');
  assert.equal(origem.CAMINHO_PERMITIDO, '/directions/v2:computeRoutes');
  for (const valida of [URL_API, 'https://routes.googleapis.com:443/directions/v2:computeRoutes', 'HTTPS://ROUTES.GOOGLEAPIS.COM/directions/v2:computeRoutes']) {
    assert.equal(origem.validarUrlOficial(valida).href, URL_API, valida);
  }
});

test('Google Routes: recusa outra origem, outro caminho, http, porta, host parecido, endereço local, query e fragmento', () => {
  const invalidas = {
    'outro domínio': 'https://exemplo.com/directions/v2:computeRoutes',
    'domínio parecido (sufixo)': 'https://routes.googleapis.com.exemplo.com/directions/v2:computeRoutes',
    'domínio parecido (hífen)': 'https://routes-googleapis.com/directions/v2:computeRoutes',
    'domínio parecido (ponto final)': 'https://routes.googleapis.com./directions/v2:computeRoutes',
    'domínio pai': 'https://googleapis.com/directions/v2:computeRoutes',
    'outro serviço do Google': 'https://maps.googleapis.com/directions/v2:computeRoutes',
    'site do Google': 'https://www.google.com/directions/v2:computeRoutes',
    'http (sem s)': 'http://routes.googleapis.com/directions/v2:computeRoutes',
    'porta não padrão': 'https://routes.googleapis.com:8443/directions/v2:computeRoutes',
    'credenciais': 'https://usuario:senha@routes.googleapis.com/directions/v2:computeRoutes',
    'só usuário': 'https://usuario@routes.googleapis.com/directions/v2:computeRoutes',
    'localhost': 'https://localhost/directions/v2:computeRoutes',
    'localhost com ponto final': 'https://localhost./directions/v2:computeRoutes',
    '127.0.0.1': 'https://127.0.0.1/directions/v2:computeRoutes',
    '127.0.0.1 com porta': 'https://127.0.0.1:3000/directions/v2:computeRoutes',
    '0.0.0.0': 'https://0.0.0.0/directions/v2:computeRoutes',
    '[::1]': 'https://[::1]/directions/v2:computeRoutes',
    'rede privada 10.x': 'https://10.0.0.5/directions/v2:computeRoutes',
    'rede privada 172.16.x': 'https://172.16.0.1/directions/v2:computeRoutes',
    'rede privada 192.168.x': 'https://192.168.0.10/directions/v2:computeRoutes',
    'metadados de nuvem 169.254.169.254': 'https://169.254.169.254/latest/meta-data/',
    'outro caminho da mesma API': 'https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix',
    'caminho com barra no fim': 'https://routes.googleapis.com/directions/v2:computeRoutes/',
    'caminho mais curto': 'https://routes.googleapis.com/directions/v2',
    'dois-pontos codificado': 'https://routes.googleapis.com/directions/v2%3AcomputeRoutes',
    'escapa com ..': 'https://routes.googleapis.com/directions/v2:computeRoutes/../../v1/outra',
    'raiz': 'https://routes.googleapis.com/',
    'com a chave na query': `https://routes.googleapis.com/directions/v2:computeRoutes?key=${CHAVE_FALSA}`,
    'com query vazia': 'https://routes.googleapis.com/directions/v2:computeRoutes?',
    'com fragmento': 'https://routes.googleapis.com/directions/v2:computeRoutes#x',
    'file:': 'file:///C:/Windows/win.ini',
    'ftp:': 'ftp://routes.googleapis.com/directions/v2:computeRoutes',
    'espaço na URL': `${URL_API} x`,
    'quebra de linha': `${URL_API}\n`,
    'não é texto': 12345,
    'vazio': '',
  };
  for (const [motivo, url] of Object.entries(invalidas)) {
    assert.throws(() => origem.validarUrlOficial(url), origem.ErroDeOrigemNaoPermitida, `${motivo}: ${url}`);
  }
});

test('Google Routes: as mensagens de erro de endereço não repetem usuário, senha, parâmetros nem a chave', () => {
  for (const url of [
    `https://usuario:senha123@routes.googleapis.com/directions/v2:computeRoutes?key=${CHAVE_FALSA}`,
    `https://routes.googleapis.com/directions/v2:computeRoutes?key=${CHAVE_FALSA}`,
    `https://exemplo.com/roubo?key=${CHAVE_FALSA}#${CHAVE_FALSA}`,
    `http://routes.googleapis.com/directions/v2:computeRoutes?x-goog-api-key=${CHAVE_FALSA}`,
  ]) {
    assert.throws(
      () => origem.validarUrlOficial(url),
      (erro) => erro instanceof origem.ErroDeOrigemNaoPermitida && !/usuario|senha123|key=|x-goog|CHAVE-FALSA/i.test(erro.message),
      url,
    );
  }
});

// -------------------------------------------------------------------------------------- chamada valida
test('chamada válida: UMA requisição, POST, redirect manual, corpo, cabeçalhos (com a chave) e signal repassados; resposta intacta', async () => {
  const f = fetchSimulado(() => ok200());
  const signal = AbortSignal.timeout(5_000);
  const r = await enviar(f, { signal });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { routes: [{ distanceMeters: 330_500 }] });
  assert.equal(f.chamadas.length, 1);
  const { url, init } = f.chamadas[0];
  assert.equal(url, URL_API);
  assert.equal(init.method, 'POST');
  assert.equal(init.redirect, 'manual');
  assert.equal(init.body, CORPO);
  assert.equal(init.signal, signal);
  assert.equal(init.headers['X-Goog-Api-Key'], CHAVE_FALSA);
  assert.equal(url.includes(CHAVE_FALSA), false, 'a chave nunca vai na URL');
  // Respostas que nao sao 3xx voltam como estao (o conector as trata), inclusive erros.
  for (const status of [200, 204, 400, 401, 403, 404, 429, 500, 503]) {
    const g = fetchSimulado(() => new Response(null, { status }));
    assert.equal((await enviar(g)).status, status);
    assert.equal(g.chamadas.length, 1, `HTTP ${status}: uma requisição`);
  }
});

test('chamada inicial fora da regra é recusada antes de qualquer requisição (a chave não sai)', async () => {
  let chamadas = 0;
  const f = async () => { chamadas++; return ok200(); };
  for (const url of ['http://routes.googleapis.com/directions/v2:computeRoutes', 'https://localhost/directions/v2:computeRoutes', `${URL_API}?key=${CHAVE_FALSA}`, 'https://routes.googleapis.com.exemplo.com/directions/v2:computeRoutes']) {
    await assert.rejects(origem.enviarParaOrigemOficial(url, { method: 'POST', headers: CABECALHOS, body: CORPO, fetch: f }), origem.ErroDeOrigemNaoPermitida, url);
  }
  assert.equal(chamadas, 0);
});

// ------------------------------------------------------------------------ nenhum redirecionamento seguido
test('QUALQUER status 3xx (300 a 399, inclusive 304, 307 e 308) encerra a consulta: erro de mensagem fixa e nenhuma segunda requisição', async () => {
  for (const status of TODOS_OS_3XX) {
    for (const destino of [URL_API, 'https://exemplo.com/x', null]) {
      const f = fetchSimulado(({ n }) => (n === 1 ? redireciona(destino, status) : ok200()));
      await assert.rejects(enviar(f), (erro) => erro instanceof origem.ErroDeRedirecionamento && erro.message.includes(`HTTP ${status}`), `HTTP ${status}`);
      assert.equal(f.chamadas.length, 1, `HTTP ${status}: NENHUMA segunda requisição (nem para a própria URL oficial)`);
      assert.equal(f.chamadas[0].url, URL_API);
    }
  }
});

test('redirecionamento "opaco" também é recusado, sem segunda requisição', async () => {
  const f = fetchSimulado(() => ({ type: 'opaqueredirect', status: 0 }));
  await assert.rejects(enviar(f), origem.ErroDeRedirecionamento);
  assert.equal(f.chamadas.length, 1);
});

test('o destino (Location) nunca é lido, mostrado nem registrado: erro e log não o contêm, e nenhum destino é chamado', async () => {
  for (const [nome, destino] of Object.entries(DESTINOS)) {
    let lerLocation = 0;
    const resposta = {
      status: 302,
      type: 'basic',
      headers: { get(nome) { lerLocation++; return destino; } },
      body: null,
    };
    const f = fetchSimulado(({ n }) => (n === 1 ? resposta : ok200()));
    const saidas = [];
    const originais = {};
    for (const nivel of ['log', 'info', 'warn', 'error', 'debug']) { originais[nivel] = console[nivel]; console[nivel] = (...a) => saidas.push(a.map(String).join(' ')); }
    let erro;
    try {
      erro = await enviar(f).then(() => null, (e) => e);
    } finally {
      Object.assign(console, originais);
    }
    assert.ok(erro instanceof origem.ErroDeRedirecionamento, nome);
    assert.equal(lerLocation, 0, `${nome}: o cabeçalho Location não é nem consultado`);
    assert.equal(f.chamadas.length, 1, `${nome}: sem segunda requisição`);
    assert.doesNotMatch(`${erro.message} ${erro.stack ?? ''} ${JSON.stringify(erro)}`, /exemplo\.com|localhost|127\.0\.0\.1|169\.254|\[::1\]|192\.168|maps\.googleapis|CHAVE-FALSA|key=|\/outro\/caminho|computeRoutes/i, `${nome}: nada do destino no erro`);
    assert.deepEqual(saidas, [], `${nome}: nenhuma saída de log`);
  }
});

// ------------------------------------------------------------------- pelo conector (calcularDistancia)
/** Captura qualquer saida de console durante a funcao (a chave nunca pode aparecer em log). */
async function capturandoConsole(corpo) {
  const saidas = [];
  const originais = {};
  for (const nivel of ['log', 'info', 'warn', 'error', 'debug']) {
    originais[nivel] = console[nivel];
    console[nivel] = (...args) => saidas.push(args.map(String).join(' '));
  }
  try {
    return { resultado: await corpo(), saidas };
  } finally {
    Object.assign(console, originais);
  }
}

test('conector: chamada válida faz UMA requisição, chave só no cabeçalho, e devolve só a distância', async () => {
  const f = fetchSimulado(() => ok200());
  const r = await chamar(f);
  assert.deepEqual(r, { status: 'ok', distanciaMetros: 330_500 });
  assert.equal(f.chamadas.length, 1);
  assert.equal(f.chamadas[0].url, URL_COMPUTE_ROUTES);
  assert.equal(f.chamadas[0].init.redirect, 'manual');
  assert.equal(f.chamadas[0].init.headers['X-Goog-Api-Key'], CHAVE_FALSA);
  assert.equal(f.chamadas[0].url.includes(CHAVE_FALSA), false);
  assert.equal(f.chamadas[0].init.body.includes(CHAVE_FALSA), false);
});

test('conector: cada consulta faz no máximo UMA requisição, em qualquer resposta (200, erros, 3xx, rede) — nunca mais', async () => {
  const respostas = [
    ...[200, 400, 401, 403, 404, 429, 500, 503].map((s) => () => new Response(JSON.stringify(s === 200 ? { routes: [{ distanceMeters: 1000 }] } : { error: { status: 'X' } }), { status: s })),
    ...TODOS_OS_3XX.map((s) => () => redireciona(URL_API, s)),
    () => ({ type: 'opaqueredirect', status: 0 }),
    () => { throw new Error('rede caiu'); },
  ];
  for (const responder of respostas) {
    const f = fetchSimulado(() => responder());
    await chamar(f);
    assert.ok(f.chamadas.length <= 1, `${f.chamadas.length} requisições para uma consulta`);
    assert.equal(f.chamadas.length, 1);
  }
});

test('conector: nenhum 3xx é seguido — indisponível com código e motivo FIXOS, a tentativa conta, sem segunda requisição e sem o Location', async () => {
  for (const status of TODOS_OS_3XX) {
    for (const [nome, destino] of Object.entries(DESTINOS)) {
      const f = fetchSimulado(({ n }) => (n === 1 ? redireciona(destino, status) : ok200({ routes: [{ distanceMeters: 1 }] })));
      const { resultado: r, saidas } = await capturandoConsole(() => chamar(f));
      assert.equal(r.status, 'indisponivel', `${status} ${nome}`);
      assert.equal(r.codigo, 'REDIRECIONAMENTO_RECUSADO', `${status} ${nome}`);
      assert.equal(r.chamadaFeita, true, `${status} ${nome}: a requisição saiu, então a tentativa conta`);
      assert.equal(r.distanciaMetros, undefined);
      assert.equal(f.chamadas.length, 1, `${status} ${nome}: no máximo uma requisição`);
      const tudo = JSON.stringify(r);
      assert.equal(tudo.includes(CHAVE_FALSA), false, 'a chave não aparece no resultado');
      assert.doesNotMatch(tudo, /exemplo\.com|localhost|127\.0\.0\.1|169\.254|\[::1\]|192\.168|maps\.googleapis|usuario|senha|key=/, `${status} ${nome}: nada do destino é repassado (motivo fixo)`);
      assert.deepEqual(saidas, [], `${status} ${nome}: nenhuma saída de log`);
    }
  }
  // O motivo e identico para qualquer 3xx e qualquer destino (nao depende do que o Google mandou).
  const motivos = new Set();
  for (const status of [301, 307, 308, 399]) {
    for (const destino of [URL_API, 'https://exemplo.com/x']) {
      motivos.add((await chamar(fetchSimulado(() => redireciona(destino, status)))).motivo);
    }
  }
  assert.equal(motivos.size, 1);
});

test('conector: um laço de redirecionamentos faz UMA requisição só (antes seriam 4)', async () => {
  const laco = fetchSimulado(() => redireciona(URL_API));
  const r = await chamar(laco);
  assert.equal(r.codigo, 'REDIRECIONAMENTO_RECUSADO');
  assert.equal(laco.chamadas.length, 1);
});

test('conector: a chave nunca aparece em erros, resultados nem logs, em nenhum tipo de falha', async () => {
  const cenarios = {
    'rede com a chave no texto': () => { throw new Error(`falha em https://x?key=${CHAVE_FALSA}`); },
    '3xx com a chave no Location': () => redireciona(`https://exemplo.com/?key=${CHAVE_FALSA}`),
    'Google devolve a chave no corpo de erro': () => new Response(JSON.stringify({ error: { status: 'PERMISSION_DENIED', message: `key ${CHAVE_FALSA} invalid` } }), { status: 403 }),
    'opaco': () => ({ type: 'opaqueredirect', status: 0 }),
  };
  for (const [nome, decidir] of Object.entries(cenarios)) {
    const f = fetchSimulado(decidir);
    const { resultado: r, saidas } = await capturandoConsole(() => chamar(f));
    assert.equal(r.status, 'indisponivel', nome);
    assert.equal(JSON.stringify(r).includes(CHAVE_FALSA), false, `${nome}: resultado`);
    assert.deepEqual(saidas, [], `${nome}: log`);
    assert.equal(f.chamadas.length, 1, nome);
    for (const c of f.chamadas) {
      assert.equal(c.url.includes(CHAVE_FALSA), false, `${nome}: URL`);
      assert.equal(c.init.body.includes(CHAVE_FALSA), false, `${nome}: corpo`);
    }
  }
});

test('conector: a chave só aparece no cabeçalho X-Goog-Api-Key da chamada inicial à URL oficial exata', async () => {
  for (const decidir of [() => ok200(), () => redireciona(URL_API, 308)]) {
    const f = fetchSimulado(decidir);
    await chamar(f);
    assert.equal(f.chamadas.length, 1);
    const { url, init } = f.chamadas[0];
    assert.equal(url, URL_COMPUTE_ROUTES);
    assert.deepEqual(Object.entries(init.headers).filter(([, v]) => String(v).includes(CHAVE_FALSA)).map(([k]) => k), ['X-Goog-Api-Key']);
    assert.equal(init.body.includes(CHAVE_FALSA), false);
    assert.equal(init.method, 'POST');
  }
});

// ---------------------------------------------------------------------------------------- estatico
test('código: uma única chamada ao fetch, sem laço de redirecionamento, sem ler o Location; a chave só em index.js; sem log nem fs', async () => {
  const ler = async (arq) => (await readFile(new URL(`../../src/connectors/google-rotas/${arq}`, import.meta.url), 'utf8'));
  const semComentarios = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
  const index = semComentarios(await ler('index.js'));
  const origemFonte = semComentarios(await ler('origem-oficial.js'));

  assert.doesNotMatch(index, /\bfetchFn\(|\bfetch\(/, 'index.js: a chamada passa por enviarParaOrigemOficial');
  assert.equal([...origemFonte.matchAll(/\bfetchFn\(/g)].length, 1, 'origem-oficial.js: exatamente UMA chamada ao fetch');
  assert.match(origemFonte, /fetchFn\(alvo\.href, \{ method, headers, body, signal, redirect: 'manual' \}\)/, "redirect manual, não sobrescrevível");
  assert.match(origemFonte, /export const HOST_OFICIAL = 'routes\.googleapis\.com';/);
  assert.match(origemFonte, /export const CAMINHO_PERMITIDO = '\/directions\/v2:computeRoutes';/);
  assert.doesNotMatch(origemFonte, /\bfor\s*\(|\bwhile\s*\(|MAXIMO_DE_REDIRECIONAMENTOS|saltos/i, 'sem laço nem limite de saltos: não há salto algum');
  assert.doesNotMatch(origemFonte, /location/i, 'o cabeçalho Location nunca é lido');
  assert.doesNotMatch(index, /\.get\(\s*['"`]location|headers\??\.get/i, 'index.js também não lê o cabeçalho Location (o "location" do corpo é o campo da API: ponto geográfico)');

  assert.doesNotMatch(origemFonte, /X-Goog|api-key|chave/i, 'origem-oficial.js não conhece a chave (só repassa os cabeçalhos)');
  assert.match(index, /'X-Goog-Api-Key': chave/, 'a chave só é posta no cabeçalho');
  for (const fonte of [index, origemFonte]) {
    assert.doesNotMatch(fonte, /[?&]key=|searchParams|URLSearchParams|\$\{chave\}/i, 'a chave nunca vai na URL');
    assert.doesNotMatch(fonte, /console\.|node:fs|localStorage|writeFile/);
    for (const i of [...fonte.matchAll(/from '([^']+)'/g)].map((m) => m[1])) assert.ok(i.startsWith('node:') || i.startsWith('./'), `import "${i}"`);
  }
  assert.doesNotMatch(origemFonte, /from '\.\/index\.js'/, 'sem importação circular');
});
