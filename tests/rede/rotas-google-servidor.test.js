// Teste do servidor REAL (porta 3095) para a consulta de rotas pelo Google, com um "Google falso" (pre-carregamento que
// troca o fetch) e um arquivo de localidades de TESTE. NENHUMA chamada ao Google de verdade e nenhuma chave real.
// So usa a rede para a lista de municipios do IBGE (como os outros testes de servidor). Pastas temporarias.
// Roda com `npm.cmd run test:rede`.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, rm, readFile, writeFile, readdir, stat, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { calcularHash, NOME_DO_ARQUIVO } from '../../src/app/rotas-contador.js';
import { montarZipDeLocalidadesCompleto } from '../unitarios/suporte-localidades.js';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PORTA = 3095;
const BASE = `http://127.0.0.1:${PORTA}`;
const PRELOAD = pathToFileURL(path.join(RAIZ, 'tests', 'rede', 'suporte', 'preload-google-falso.mjs')).href;
const CHAVE_FALSA = 'CHAVE-FALSA-DE-TESTE-ABCDEF1234567890';
const json = { 'Content-Type': 'application/json' };

// A distancia que o "Google falso" devolve, nas formas em que poderia ser guardada.
const DISTANCIA_FALSA_EM_METROS = 330_480;
const VALORES_DA_DISTANCIA = [
  DISTANCIA_FALSA_EM_METROS, // metros
  DISTANCIA_FALSA_EM_METROS / 1000, // km
  Math.round(DISTANCIA_FALSA_EM_METROS / 100) / 10, // km com uma casa, como a tela mostra
];
// Em texto, so vale como numero INTEIRO em si: digitos antes ou depois significam outro numero (ex.: codigo IBGE 3304805).
const DISTANCIA_EM_TEXTO = /(?<!\d)330(?:[.,]?480|[.,]48|[.,]5)(?!\d)/;
const MARCAS_DO_GOOGLE = /distanciaKm|distanceMeters|Google|X-Goog|Routes API/i;
const HASH_SHA256 = /^[0-9a-f]{64}$/i; // o hash do contador pode conter qualquer sequencia de digitos

/** Procura a distancia ou marcas do Google como DADO (nomes de campo, numeros e textos). Devolve onde achou. */
function dadosDoGoogleEm(valor, onde = '$') {
  if (typeof valor === 'number') return VALORES_DA_DISTANCIA.includes(valor) ? [onde] : [];
  if (typeof valor === 'string') {
    const temDistancia = !HASH_SHA256.test(valor) && DISTANCIA_EM_TEXTO.test(valor);
    return temDistancia || MARCAS_DO_GOOGLE.test(valor) ? [onde] : [];
  }
  if (valor === null || typeof valor !== 'object') return [];
  return Object.entries(valor).flatMap(([campo, v]) => [
    ...(MARCAS_DO_GOOGLE.test(campo) ? [`${onde}.${campo} (nome do campo)`] : []),
    ...dadosDoGoogleEm(v, `${onde}.${campo}`),
  ]);
}
/** Arquivo JSON e examinado campo a campo; o que nao for JSON, como um texto unico. */
function dadosDoGoogleNoArquivo(conteudo) {
  let dados;
  try { dados = JSON.parse(conteudo); } catch { return dadosDoGoogleEm(conteudo); }
  return dadosDoGoogleEm(dados);
}

const limpezas = [];
afterEach(async () => { for (const f of limpezas.splice(0).reverse()) await f(); });

/** Cria o ambiente de um teste: pastas temporarias, controle do "Google" e do "IBGE". */
async function ambiente() {
  const raiz = await mkdtemp(path.join(tmpdir(), 'rotas-servidor-'));
  limpezas.push(() => rm(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const a = {
    raiz,
    dados: path.join(raiz, 'dados'),
    cache: path.join(raiz, 'cache'),
    exportacoes: path.join(raiz, 'exportacoes'),
    log: path.join(raiz, 'fake.log'),
    controle: path.join(raiz, 'controle.json'),
    zip: path.join(raiz, 'localidades.zip'),
    envInexistente: path.join(raiz, 'nao-existe', '.env'),
  };
  await writeFile(a.zip, montarZipDeLocalidadesCompleto());
  await writeFile(a.controle, JSON.stringify({ http: 200, corpo: { routes: [{ distanceMeters: DISTANCIA_FALSA_EM_METROS }] } }));
  await writeFile(a.log, '');
  return a;
}
const definirResposta = (a, http, corpo) => writeFile(a.controle, JSON.stringify({ http, corpo }));
const chamadasAoGoogle = async (a) => (await readFile(a.log, 'utf8')).split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((x) => x.tipo === 'google');

function variaveis(a, extra = {}) {
  const base = { ...process.env };
  for (const k of ['GOOGLE_ROTAS_ATIVO', 'GOOGLE_MAPS_ROUTES_API_KEY', 'ENV_FILE']) delete base[k];
  return {
    ...base, PORT: String(PORTA), DADOS_DIR: a.dados, EXPORT_DIR: a.exportacoes, CACHE_DIR: a.cache, ENV_FILE: a.envInexistente,
    FAKE_LOG: a.log, FAKE_CONTROLE: a.controle, FAKE_IBGE_ZIP: a.zip, FAKE_CHAVE_ESPERADA: CHAVE_FALSA, ...extra,
  };
}

async function iniciar(a, extra = {}) {
  const processo = spawn(process.execPath, ['--import', PRELOAD, 'src/app/server.js'], { cwd: RAIZ, env: variaveis(a, extra) });
  const saida = { texto: '' };
  processo.stdout.on('data', (d) => { saida.texto += String(d); });
  processo.stderr.on('data', (d) => { saida.texto += String(d); });
  await new Promise((resolver, rejeitar) => {
    const limite = setTimeout(() => rejeitar(new Error(`o servidor nao iniciou em 20 s. Saida: ${saida.texto}`)), 20_000);
    processo.stdout.on('data', (d) => { if (String(d).includes('Aplicação local')) { clearTimeout(limite); resolver(); } });
    processo.on('error', rejeitar);
  });
  const parar = () => new Promise((resolver) => {
    if (processo.exitCode !== null || processo.signalCode !== null) return resolver(); // ja terminou (ex.: parado pelo proprio teste)
    processo.once('exit', resolver);
    processo.kill();
  });
  limpezas.push(parar);
  return { processo, saida, parar };
}

const estado = async () => (await fetch(`${BASE}/api/rotas-google/estado`)).json();
const consulta = (codigo, cabecalhos = json) => fetch(`${BASE}/api/rotas-google/consulta/${codigo}`, { method: 'POST', headers: cabecalhos, body: '{}' });
const verificar = (codigos) => fetch(`${BASE}/api/rotas-google/verificar-lote`, { method: 'POST', headers: json, body: JSON.stringify({ codigos }) });
const arquivoDoContador = (a) => path.join(a.dados, NOME_DO_ARQUIVO);
const lerContador = async (a) => JSON.parse(await readFile(arquivoDoContador(a), 'utf8'));
function inicializarContador(a, extra = {}) {
  return spawnSync(process.execPath, ['exemplos/inicializar-contador-rotas.js'], { cwd: RAIZ, env: variaveis(a, extra), encoding: 'utf8' });
}
async function definirContagem(a, contagem) {
  const d = await lerContador(a);
  d.contagem = contagem;
  d.verificacao.valor = calcularHash(d);
  await writeFile(arquivoDoContador(a), JSON.stringify(d));
}
async function todosOsArquivos(pasta) {
  const saida = [];
  for (const nome of await readdir(pasta).catch(() => [])) {
    const caminho = path.join(pasta, nome);
    if ((await stat(caminho)).isDirectory()) saida.push(...(await todosOsArquivos(caminho)));
    else saida.push(caminho);
  }
  return saida;
}

// -------------------------------------------------------------- desligado
test('DESLIGADO por padrao: estado "desligado", consulta e lote recusados (403), nenhuma chamada ao Google, nada gravado', async () => {
  const a = await ambiente();
  const s = await iniciar(a);
  const e = await estado();
  assert.equal(e.situacao, 'desligado');
  assert.equal(e.ativo, false);
  assert.equal(e.limiteMensal, 300);
  assert.deepEqual([e.cotasDoGoogle.porDia, e.cotasDoGoogle.porMinuto], [100, 100]);
  const r = await consulta('2313302');
  assert.equal(r.status, 403);
  assert.equal((await r.json()).codigo, 'DESLIGADO');
  assert.equal((await verificar(['2313302'])).status, 403);
  assert.equal((await chamadasAoGoogle(a)).length, 0);
  assert.ok(!(await readdir(a.dados).catch(() => [])).some((n) => n.startsWith('rotas-google')), 'o contador nao foi criado sozinho');
  assert.match(s.saida.texto, /\[rotas google\] DESLIGADO/);
});

test('ligado SEM chave: estado "sem-chave" e consulta recusada (503), sem chamar o Google', async () => {
  const a = await ambiente();
  assert.equal(inicializarContador(a).status, 0);
  await iniciar(a, { GOOGLE_ROTAS_ATIVO: 'sim' });
  assert.equal((await estado()).situacao, 'sem-chave');
  const r = await consulta('2313302');
  assert.equal(r.status, 503);
  assert.equal((await r.json()).codigo, 'SEM_CHAVE');
  assert.equal((await chamadasAoGoogle(a)).length, 0);
});

// -------------------------------------------------- configuracao inicial do contador
test('configuracao inicial: cria o contador em zero so com o recurso desligado; ligado, recusa e nao cria nada', async () => {
  const a = await ambiente();
  const ligado = inicializarContador(a, { GOOGLE_ROTAS_ATIVO: 'sim' });
  assert.equal(ligado.status, 1);
  assert.match(ligado.stderr, /so pode ser feita com o recurso desligado/);
  assert.ok(!(await readdir(a.dados).catch(() => [])).length, 'nada criado');

  const primeira = inicializarContador(a);
  assert.equal(primeira.status, 0);
  assert.match(primeira.stdout, /Contador criado em zero/);
  assert.equal((await lerContador(a)).contagem, 0);
  const segunda = inicializarContador(a);
  assert.match(segunda.stdout, /ja existe/);
  assert.equal(`${primeira.stdout}${primeira.stderr}${segunda.stdout}`.includes(CHAVE_FALSA), false);
});

// ---------------------------------------------------------- ligado e funcionando
test('LIGADO: consulta ok com pontos do IBGE por codigo, chave so no cabecalho, preco Essentials, conta antes, sem cache, persiste apos reiniciar', async () => {
  const a = await ambiente();
  inicializarContador(a);
  let s = await iniciar(a, { GOOGLE_ROTAS_ATIVO: 'sim', GOOGLE_MAPS_ROUTES_API_KEY: CHAVE_FALSA });
  const e = await estado();
  assert.equal(e.situacao, 'pronto');
  assert.equal(e.chaveConfigurada, true);
  assert.equal(JSON.stringify(e).includes(CHAVE_FALSA), false, 'o estado nunca traz a chave');
  assert.match(s.saida.texto, /\[rotas google\] ATIVO: limite mensal de 300/);

  const resposta = await consulta('2313302');
  assert.equal(resposta.status, 200);
  assert.equal(resposta.headers.get('cache-control'), 'no-store');
  const r = await resposta.json();
  assert.equal(r.status, 'ok');
  assert.equal(r.distanciaKm, 330.5);
  assert.deepEqual(r.municipio, { nome: 'Tauá', uf: 'CE' });
  assert.deepEqual(r.capital, { codigoIbge: '2304400', nome: 'Fortaleza', uf: 'CE' });
  assert.equal(r.provedor, 'Google Maps (Routes API)');
  assert.deepEqual(r.consumo, { contagem: 1, restantes: 299, limite: 300 });
  assert.equal(JSON.stringify(r).includes(CHAVE_FALSA), false);

  // O que o "Google" recebeu
  const chamadas = await chamadasAoGoogle(a);
  assert.equal(chamadas.length, 1);
  const c = chamadas[0];
  assert.equal(c.url, 'https://routes.googleapis.com/directions/v2:computeRoutes');
  assert.equal(c.chaveNoCabecalho, true);
  assert.equal(c.urlTemChave, false);
  assert.equal(c.corpoTemChave, false);
  assert.equal(c.mascara, 'routes.distanceMeters');
  assert.equal(c.corpo.travelMode, 'DRIVE');
  assert.equal(c.corpo.routingPreference, 'TRAFFIC_UNAWARE');
  assert.equal(JSON.stringify(c.corpo).includes('departureTime'), false);
  assert.deepEqual(c.corpo.origin.location.latLng, { latitude: -6.001725, longitude: -40.294825 }, 'sede do IBGE de Taua');
  assert.equal(c.corpo.destination.location.latLng.latitude, -3.7254, 'capital do CE (Fortaleza) do arquivo de teste');
  assert.equal((await lerContador(a)).contagem, 1);

  // Sem cache: a mesma consulta chama o Google de novo e conta de novo.
  const r2 = await (await consulta('2313302')).json();
  assert.equal(r2.consumo.contagem, 2);
  assert.equal((await chamadasAoGoogle(a)).length, 2);

  // Persiste apos reiniciar o servidor.
  await s.parar();
  s = await iniciar(a, { GOOGLE_ROTAS_ATIVO: 'sim', GOOGLE_MAPS_ROUTES_API_KEY: CHAVE_FALSA });
  const depois = await estado();
  assert.equal(depois.contador.contagem, 2);
  assert.equal(depois.contador.restantes, 298);
  assert.equal((await (await consulta('2312908')).json()).consumo.contagem, 3);
  assert.equal((await lerContador(a)).contagem, 3);
});

test('a chave pode vir do .env (ENV_FILE), e nada a expoe: nem o estado, nem os arquivos publicos, nem a saida do servidor', async () => {
  const a = await ambiente();
  inicializarContador(a);
  const arquivoEnv = path.join(a.raiz, '.env');
  await writeFile(arquivoEnv, `GOOGLE_ROTAS_ATIVO=sim\nGOOGLE_MAPS_ROUTES_API_KEY=${CHAVE_FALSA}\n`);
  const s = await iniciar(a, { ENV_FILE: arquivoEnv });
  const e = await estado();
  assert.equal(e.situacao, 'pronto');
  assert.equal(e.chaveConfigurada, true);
  const r = await consulta('2313302');
  assert.equal((await r.json()).status, 'ok');
  assert.equal((await chamadasAoGoogle(a))[0].chaveNoCabecalho, true);
  for (const caminho of ['/', '/app.js', '/manual.js', '/rotas.js', '/estilo.css', '/api/rotas-google/estado']) {
    const texto = await (await fetch(`${BASE}${caminho}`)).text();
    assert.equal(texto.includes(CHAVE_FALSA), false, `${caminho} nao pode conter a chave`);
    assert.doesNotMatch(texto, /AIza[0-9A-Za-z_-]{35}/);
  }
  assert.equal(s.saida.texto.includes(CHAVE_FALSA), false, 'a chave nunca aparece na saida do servidor');
});

test('o detector acha a distancia como DADO e nao a confunde com parte de um codigo IBGE', () => {
  const comDado = [{ x: 330_480 }, { x: 330.48 }, { x: [330.5] }, { x: '330,5 km' }, { x: '330.480 m' }, { distanciaKm: null }];
  for (const exemplo of comDado) assert.notDeepEqual(dadosDoGoogleEm(exemplo), [], JSON.stringify(exemplo));
  const semDado = [{ codigoIbge: '3304805', nome: 'São Fidélis' }, { codigo: 3304805 }, { x: '13304800' }, { x: 3304.8 }];
  for (const exemplo of semDado) assert.deepEqual(dadosDoGoogleEm(exemplo), [], JSON.stringify(exemplo));
  assert.deepEqual(dadosDoGoogleNoArquivo('isto nao e JSON: 330480 m'), ['$']);
});

test('o recurso NAO guarda o resultado em lugar nenhum: nem em dados/, cache/, exportacoes/ nem na saida do servidor', async () => {
  const a = await ambiente();
  inicializarContador(a);
  const s = await iniciar(a, { GOOGLE_ROTAS_ATIVO: 'sim', GOOGLE_MAPS_ROUTES_API_KEY: CHAVE_FALSA });
  for (const c of ['2313302', '2312908']) assert.equal((await (await consulta(c)).json()).status, 'ok');
  await s.parar();
  const arquivos = [...(await todosOsArquivos(a.dados)), ...(await todosOsArquivos(a.cache)), ...(await todosOsArquivos(a.exportacoes))];
  assert.ok(arquivos.length > 0);
  for (const arquivo of arquivos) {
    const conteudo = await readFile(arquivo, 'utf8');
    assert.deepEqual(dadosDoGoogleNoArquivo(conteudo), [], `${path.basename(arquivo)} nao pode ter dado do Google`);
    assert.equal(conteudo.includes(CHAVE_FALSA), false, path.basename(arquivo));
  }
  // Em dados/ so existem o contador e as suas copias; nada de municipio ou valor.
  const emDados = (await todosOsArquivos(a.dados)).map((x) => path.relative(a.dados, x).replaceAll('\\', '/'));
  assert.ok(emDados.every((n) => n === NOME_DO_ARQUIVO || n.startsWith('rotas-google-contador-copias/')), emDados.join(', '));
  assert.doesNotMatch(s.saida.texto, /distancia|Tauá|2313302|Sobral|2312908|Fortaleza/i, 'a saida do servidor nao tem municipio nem valor');
  assert.doesNotMatch(s.saida.texto, DISTANCIA_EM_TEXTO, 'a saida do servidor nao tem a distancia');
  assert.doesNotMatch(s.saida.texto, /(?<!\d)330(?!\d)/, 'a saida do servidor nao tem a distancia em km inteiros');
});

test('capital: "nao se aplica", sem contar e sem chamar o Google; Brasilia e Noronha, 400', async () => {
  const a = await ambiente();
  inicializarContador(a);
  await iniciar(a, { GOOGLE_ROTAS_ATIVO: 'sim', GOOGLE_MAPS_ROUTES_API_KEY: CHAVE_FALSA });
  const r = await (await consulta('2304400')).json();
  assert.equal(r.status, 'nao_se_aplica');
  assert.equal(r.distanciaKm, undefined);
  assert.equal(r.contabilizada, false);
  assert.equal((await consulta('5300108')).status, 400);
  assert.equal((await consulta('2605459')).status, 400);
  assert.equal((await chamadasAoGoogle(a)).length, 0);
  assert.equal((await lerContador(a)).contagem, 0);
});

test('erros do Google viram "indisponivel" com motivo fixo, e a tentativa CONTA', async () => {
  const a = await ambiente();
  inicializarContador(a);
  await iniciar(a, { GOOGLE_ROTAS_ATIVO: 'sim', GOOGLE_MAPS_ROUTES_API_KEY: CHAVE_FALSA });
  await definirResposta(a, 429, { error: { status: 'RESOURCE_EXHAUSTED', message: `Quota exceeded ${CHAVE_FALSA}` } });
  const r = await (await consulta('2313302')).json();
  assert.equal(r.status, 'indisponivel');
  assert.equal(r.codigo, 'COTA');
  assert.equal(r.contabilizada, true);
  assert.equal(JSON.stringify(r).includes(CHAVE_FALSA), false);
  assert.equal((await lerContador(a)).contagem, 1);
  await definirResposta(a, 200, {});
  const semRota = await (await consulta('2312908')).json();
  assert.equal(semRota.codigo, 'SEM_ROTA');
  assert.equal(semRota.distanciaKm, undefined, 'sem rota nunca vira zero');
  assert.equal((await chamadasAoGoogle(a)).length, 2, 'sem repeticao automatica');
  assert.equal((await lerContador(a)).contagem, 2);
});

// ------------------------------------------------------------------ limites
test('limite mensal: a 300a e liberada, a 301a e bloqueada ANTES do Google; lote maior que o saldo e recusado por inteiro', async () => {
  const a = await ambiente();
  inicializarContador(a);
  await definirContagem(a, 298);
  await iniciar(a, { GOOGLE_ROTAS_ATIVO: 'sim', GOOGLE_MAPS_ROUTES_API_KEY: CHAVE_FALSA });
  const v = await verificar(['2313302', '2312908', '5101837']);
  assert.equal(v.status, 429);
  const corpoV = await v.json();
  assert.equal(corpoV.codigo, 'LOTE_MAIOR_QUE_O_SALDO');
  assert.equal(corpoV.restantes, 2);
  assert.equal((await chamadasAoGoogle(a)).length, 0, 'verificar nao consulta');
  assert.equal((await lerContador(a)).contagem, 298, 'verificar nao reserva');
  assert.equal((await (await verificar(['2313302', '2312908'])).json()).quantidade, 2);

  assert.equal((await (await consulta('2313302')).json()).consumo.contagem, 299);
  const ultima = await (await consulta('2312908')).json();
  assert.equal(ultima.consumo.contagem, 300);
  assert.equal(ultima.consumo.restantes, 0);
  const bloqueada = await consulta('5101837');
  assert.equal(bloqueada.status, 429);
  assert.equal((await bloqueada.json()).codigo, 'CONTADOR_LIMITE');
  assert.equal((await chamadasAoGoogle(a)).length, 2, 'a 301a nao chegou ao Google');
  assert.equal((await lerContador(a)).contagem, 300);
  assert.equal((await estado()).situacao, 'limite-atingido');
});

test('virada de mes: contador de um mes ANTERIOR comeca o mes atual em zero (e guarda o historico); de mes FUTURO bloqueia', async () => {
  const a = await ambiente();
  inicializarContador(a);
  const d = await lerContador(a);
  d.mes = '2000-01';
  d.contagem = 300;
  d.verificacao.valor = calcularHash(d);
  await writeFile(arquivoDoContador(a), JSON.stringify(d));
  // Sem as copias da configuracao inicial (que ja sao do mes atual e, por serem mais novas, valeriam mais).
  await rm(path.join(a.dados, 'rotas-google-contador-copias'), { recursive: true, force: true });
  await iniciar(a, { GOOGLE_ROTAS_ATIVO: 'sim', GOOGLE_MAPS_ROUTES_API_KEY: CHAVE_FALSA });
  const r = await (await consulta('2313302')).json();
  assert.equal(r.consumo.contagem, 1);
  const depois = await lerContador(a);
  assert.deepEqual(depois.historicoMensal, { '2000-01': 300 });

  const futuro = await lerContador(a);
  futuro.mes = '2999-01';
  futuro.verificacao.valor = calcularHash(futuro);
  await writeFile(arquivoDoContador(a), JSON.stringify(futuro));
  const e = await consulta('2312908');
  assert.equal(e.status, 503);
  assert.equal((await e.json()).codigo, 'CONTADOR_MES_FUTURO');
  assert.equal((await chamadasAoGoogle(a)).length, 1);
});

test('depois de ligado: contador AUSENTE ou INVALIDO bloqueia (503), nao chama o Google e nao cria nem altera o arquivo', async () => {
  const a = await ambiente();
  await iniciar(a, { GOOGLE_ROTAS_ATIVO: 'sim', GOOGLE_MAPS_ROUTES_API_KEY: CHAVE_FALSA });
  const ausente = await consulta('2313302');
  assert.equal(ausente.status, 503);
  assert.equal((await ausente.json()).codigo, 'CONTADOR_NAO_INICIALIZADO');
  assert.ok(!(await readdir(a.dados).catch(() => [])).some((n) => n.startsWith('rotas-google')), 'nao criou o contador em zero');
  assert.equal((await estado()).situacao, 'bloqueado');
  assert.equal((await verificar(['2313302'])).status, 503);

  await mkdir(a.dados, { recursive: true });
  await writeFile(arquivoDoContador(a), '{ "contagem": 1 }');
  const invalido = await consulta('2313302');
  assert.equal(invalido.status, 503);
  assert.equal((await invalido.json()).codigo, 'CONTADOR_INVALIDO');
  assert.equal(await readFile(arquivoDoContador(a), 'utf8'), '{ "contagem": 1 }', 'nada foi sobrescrito');
  assert.equal((await chamadasAoGoogle(a)).length, 0);
});

// --------------------------------------------------------------- protecoes HTTP
test('protecoes HTTP: JSON obrigatorio, origem local, metodos, codigo e rotas desconhecidas', async () => {
  const a = await ambiente();
  inicializarContador(a);
  await iniciar(a, { GOOGLE_ROTAS_ATIVO: 'sim', GOOGLE_MAPS_ROUTES_API_KEY: CHAVE_FALSA });
  assert.equal((await consulta('2313302', { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await consulta('2313302', { 'Content-Type': 'application/x-www-form-urlencoded' })).status, 415);
  assert.equal((await consulta('2313302', { ...json, Origin: 'http://evil.example.com' })).status, 403);
  assert.equal((await fetch(`${BASE}/api/rotas-google/consulta/2313302`)).status, 405, 'GET nao consulta');
  assert.equal((await fetch(`${BASE}/api/rotas-google/consulta/2313302`, { method: 'PUT', headers: json, body: '{}' })).status, 405);
  assert.equal((await fetch(`${BASE}/api/rotas-google/consulta/2313302`, { method: 'DELETE' })).status, 405);
  assert.equal((await fetch(`${BASE}/api/rotas-google/estado`, { method: 'POST', headers: json, body: '{}' })).status, 405);
  assert.equal((await consulta('abc')).status, 400);
  assert.equal((await consulta('9999999')).status, 404);
  assert.equal((await fetch(`${BASE}/api/rotas-google/consulta/%E0%A4%A`, { method: 'POST', headers: json, body: '{}' })).status, 400);
  assert.equal((await fetch(`${BASE}/api/rotas-google/outra-coisa`)).status, 404);
  assert.equal((await fetch(`${BASE}/api/rotas-google/consulta/2313302`, { method: 'POST', headers: json, body: 'nao e json' })).status, 400);
  assert.equal((await fetch(`${BASE}/api/rotas-google/consulta/2313302`, { method: 'POST', headers: json, body: JSON.stringify({ x: 'y'.repeat(10_000) }) })).status, 413);
  assert.equal((await verificar([])).status, 400);
  assert.equal((await verificar(Array.from({ length: 31 }, (_, i) => String(2300000 + i)))).status, 400);
  assert.equal((await chamadasAoGoogle(a)).length, 0, 'nenhum pedido invalido chegou ao Google');
  assert.equal((await lerContador(a)).contagem, 0, 'nenhum pedido invalido foi contado');
});

test('o lote e a exportacao nao tem nenhum caminho para o Google: /api/lotes nao menciona rotas do Google e a pagina serve o painel separado', async () => {
  const a = await ambiente();
  await iniciar(a);
  const lotes = await (await fetch(`${BASE}/api/lotes`)).text();
  assert.doesNotMatch(lotes, /google|distanciaKm|rotas-google/i);
  const html = await (await fetch(`${BASE}/`)).text();
  assert.match(html, /id="rotas-painel"/);
  assert.match(html, /translate="no">Google Maps</);
  assert.match(html, /não é salvo nem exportado|nao e salvo nem exportado|só aparece aqui/i);
  assert.equal((await fetch(`${BASE}/rotas.js`)).status, 200);
  for (const caminho of ['/src/app/rotas-google.js', '/rotas-google.js', '/rotas-contador.js', '/.env', '/dados/rotas-google-contador.json']) {
    assert.equal((await fetch(`${BASE}${caminho}`)).status, 404, caminho);
  }
});
