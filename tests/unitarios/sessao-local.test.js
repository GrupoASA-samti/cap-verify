// Token de sessao por execucao (etapa 7 do plano de instalacao). A prova de ponta a ponta contra o servidor real (recusa antes de
// efeitos colaterais, fluxo com sessao, `npm run web`) esta em sessao-local-integracao.test.js.
//
// Nenhuma janela e nenhum Edge (o Edge e FALSO), nenhuma rede fora de 127.0.0.1, nenhum dado real e nenhum .env. O servidor do
// aplicativo so e iniciado em processo separado, com o isolamento carregado e APP_DADOS temporaria (importar server.js o iniciaria).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  CAMINHO_DE_ENTRADA, CODIGO_SEM_SESSAO, MENSAGEM_SEM_SESSAO, VALIDADE_DO_CODIGO_MS, VARIAVEL_DO_CODIGO_DE_ENTRADA, criarSessaoLocal,
  gerarCodigoDeEntrada, lerCodigoDeEntrada,
} from '../../src/app/sessao-local.js';
import { CODIGOS, ambienteDoServidor, executarPrototipo } from '../../desktop/ciclo.js';
import { iniciarServidorDoPacote } from '../../desktop/portatil/lancar.js';
import { MUNICIPIO_FICTICIO } from '../../desktop/simulacao/fontes-falsas.js';

const SO_WINDOWS = { skip: process.platform !== 'win32' && 'usa o iniciador, só para Windows' };
const RAIZ = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
const ISOLAMENTO = pathToFileURL(path.join(RAIZ, 'desktop', 'simulacao', 'isolamento.js')).href;
const ler = (relativo) => readFile(path.join(RAIZ, relativo), 'utf8');
const temporarias = [];
after(async () => { for (const p of temporarias) await rm(p, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });
async function novaBase() {
  const base = await mkdtemp(path.join(tmpdir(), 'sessao-local-'));
  temporarias.push(base);
  return base;
}

const pedir = (porta, caminho, { metodo = 'GET', cabecalhos = {}, corpo } = {}) => new Promise((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port: porta, path: caminho, method: metodo, headers: cabecalhos, agent: false }, (res) => {
    const partes = [];
    res.on('data', (d) => partes.push(d));
    res.on('end', () => resolve({ status: res.statusCode, cabecalhos: res.headers, texto: Buffer.concat(partes).toString('utf8') }));
  });
  req.on('error', reject);
  req.end(corpo);
});
const entrada = (codigo) => `${CAMINHO_DE_ENTRADA}?c=${codigo}`;
const cookieDe = (resposta) => String(resposta.cabecalhos['set-cookie']?.[0] ?? '').split(';')[0];
const com = (cookie) => ({ cabecalhos: { Cookie: cookie } });

/** Servidor minimo em 127.0.0.1 com o modulo na frente; `atendidos` registra o que PASSOU pela verificacao. */
async function comServidor(corpoDoTeste, { codigo = gerarCodigoDeEntrada(), agora } = {}) {
  const atendidos = [];
  let sessao = null;
  const servidor = http.createServer((req, res) => {
    if (sessao.tratar(req, res, new URL(req.url, 'http://local.invalid'))) return;
    atendidos.push(`${req.method} ${req.url}`);
    res.writeHead(200);
    res.end('atendido');
  });
  await new Promise((resolve) => servidor.listen(0, '127.0.0.1', resolve));
  const { port } = servidor.address();
  sessao = criarSessaoLocal({ codigo, porta: port, agora, cabecalhos: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
  try {
    await corpoDoTeste({ porta: port, codigo, atendidos });
  } finally {
    servidor.closeAllConnections?.();
    await new Promise((resolve) => servidor.close(resolve));
  }
}

// ------------------------------------------------------------------------------------------ leitura do codigo
test('sem a variável de ambiente não há código: a proteção fica desligada e não toca em nenhum pedido', () => {
  const env = { OUTRA: '1' };
  assert.equal(lerCodigoDeEntrada(env), null);
  assert.deepEqual(env, { OUTRA: '1' });
  const sessao = criarSessaoLocal({ codigo: null, porta: 3000 });
  assert.equal(sessao.ativa, false);
  const res = { writeHead: () => assert.fail('não pode responder'), end: () => assert.fail('não pode responder') };
  assert.equal(sessao.tratar({ method: 'GET', headers: {} }, res, new URL('http://local.invalid/api/selecao')), false);
});

test('o código lido sai do ambiente na hora', () => {
  const codigo = gerarCodigoDeEntrada();
  const env = { [VARIAVEL_DO_CODIGO_DE_ENTRADA]: codigo, OUTRA: '1' };
  assert.equal(lerCodigoDeEntrada(env), codigo);
  assert.deepEqual(env, { OUTRA: '1' });
});

test('variável presente mas inválida: erro de mensagem fixa (o servidor não inicia), nunca "sem proteção"', () => {
  for (const ruim of ['', ' ', 'curto', 'a'.repeat(42), 'a'.repeat(44), `${'a'.repeat(42)}!`, 'SEGREDO']) {
    const env = { [VARIAVEL_DO_CODIGO_DE_ENTRADA]: ruim };
    assert.throws(() => lerCodigoDeEntrada(env), (erro) => erro.message === 'O código de entrada da sessão é inválido. O servidor não inicia.', JSON.stringify(ruim));
    assert.equal(VARIAVEL_DO_CODIGO_DE_ENTRADA in env, false, 'sai do ambiente mesmo inválida');
  }
  for (const ruim of ['', undefined, 'curto']) assert.throws(() => criarSessaoLocal({ codigo: ruim, porta: 1 }), /não inicia/);
});

test('cada código sorteado tem o formato esperado e não se repete', () => {
  const sorteados = Array.from({ length: 200 }, gerarCodigoDeEntrada);
  for (const c of sorteados) assert.match(c, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(new Set(sorteados).size, sorteados.length);
});

// ------------------------------------------------------------------------------------------ a verificacao
test('antes de entrar, tudo é recusado com 401: página, scripts e API, em qualquer método, sem chegar ao tratador', async () => {
  await comServidor(async ({ porta, atendidos }) => {
    const casos = [
      ['GET', '/'], ['HEAD', '/'], ['GET', '/app.js'], ['GET', '/estilo.css'], ['GET', '/api/selecao'], ['PUT', '/api/selecao'],
      ['POST', '/api/lotes'], ['GET', '/api/exportacoes'], ['PUT', '/api/transferegov-manual/2399999'],
      ['POST', '/api/rotas-google/consulta/2399999'], ['GET', '/nao-existe'], ['GET', '/entrar/../api/selecao'],
    ];
    for (const [metodo, caminho] of casos) assert.equal((await pedir(porta, caminho, { metodo })).status, 401, `${metodo} ${caminho}`);
    assert.deepEqual(atendidos, []);
  });
});

test('a recusa usa mensagem fixa: JSON com código na API, texto na página, com os cabeçalhos de segurança', async () => {
  await comServidor(async ({ porta }) => {
    const api = await pedir(porta, '/api/selecao');
    assert.deepEqual(JSON.parse(api.texto), { erro: MENSAGEM_SEM_SESSAO, codigo: CODIGO_SEM_SESSAO });
    const pagina = await pedir(porta, '/');
    assert.equal(pagina.texto, MENSAGEM_SEM_SESSAO);
    assert.match(pagina.cabecalhos['content-type'], /^text\/plain/);
    for (const r of [api, pagina]) {
      assert.equal(r.cabecalhos['cache-control'], 'no-store');
      assert.equal(r.cabecalhos['x-content-type-options'], 'nosniff');
      assert.equal(r.cabecalhos['set-cookie'], undefined);
    }
  });
});

test('código errado, ausente ou repetido no endereço não dá cookie', async () => {
  await comServidor(async ({ porta, codigo }) => {
    for (const caminho of [CAMINHO_DE_ENTRADA, entrada(''), entrada(gerarCodigoDeEntrada()), entrada(codigo.slice(1)), `${entrada(codigo)}&c=${codigo}`]) {
      const r = await pedir(porta, caminho);
      assert.equal(r.status, 401, caminho);
      assert.equal(r.cabecalhos['set-cookie'], undefined, caminho);
    }
    assert.equal((await pedir(porta, entrada(codigo))).status, 303, 'as tentativas erradas não gastam o código certo');
  });
});

test('o código certo dá um cookie HttpOnly e SameSite=Strict, com outro valor, e leva para / sem o código', async () => {
  await comServidor(async ({ porta, codigo }) => {
    const r = await pedir(porta, entrada(codigo));
    assert.equal(r.status, 303);
    assert.equal(r.cabecalhos.location, '/');
    const cabecalho = r.cabecalhos['set-cookie'];
    assert.equal(cabecalho.length, 1);
    assert.match(cabecalho[0], new RegExp(`^consulta_prefeituras_sessao_${porta}=[A-Za-z0-9_-]{43}; HttpOnly; SameSite=Strict; Path=/$`));
    assert.ok(!JSON.stringify(r).includes(codigo), 'o código não volta na resposta');
  });
});

test('só GET gasta o código: HEAD e POST em /entrar são recusados e o código continua valendo', async () => {
  await comServidor(async ({ porta, codigo }) => {
    for (const metodo of ['HEAD', 'POST', 'OPTIONS']) assert.equal((await pedir(porta, entrada(codigo), { metodo })).status, 401, metodo);
    assert.equal((await pedir(porta, entrada(codigo))).status, 303);
  });
});

test('o código vale uma vez: sem o cookie, o mesmo endereço é recusado; com o cookie, só volta para a página', async () => {
  await comServidor(async ({ porta, codigo }) => {
    const cookie = cookieDe(await pedir(porta, entrada(codigo)));
    assert.equal((await pedir(porta, entrada(codigo))).status, 401);
    const recarga = await pedir(porta, entrada(codigo), com(cookie));
    assert.equal(recarga.status, 303);
    assert.equal(recarga.cabecalhos['set-cookie'], undefined);
  });
});

test('uso único sob concorrência: de vinte entradas simultâneas com o código certo, só uma recebe o cookie', async () => {
  await comServidor(async ({ porta, codigo }) => {
    const respostas = await Promise.all(Array.from({ length: 20 }, () => pedir(porta, entrada(codigo))));
    assert.deepEqual(respostas.map((r) => r.status).sort(), [303, ...Array(19).fill(401)]);
    assert.equal(respostas.filter((r) => r.cabecalhos['set-cookie']).length, 1);
  });
});

test('o código expira: vale até o último instante do prazo e é recusado a partir dele', async () => {
  for (const [decorrido, esperado] of [[VALIDADE_DO_CODIGO_MS - 1, 303], [VALIDADE_DO_CODIGO_MS, 401], [VALIDADE_DO_CODIGO_MS * 100, 401]]) {
    let relogio = 5_000;
    await comServidor(async ({ porta, codigo, atendidos }) => {
      relogio += decorrido;
      const r = await pedir(porta, entrada(codigo));
      assert.equal(r.status, esperado, `${decorrido} ms`);
      if (esperado === 401) {
        assert.equal(r.cabecalhos['set-cookie'], undefined);
        assert.equal((await pedir(porta, '/')).status, 401);
        assert.deepEqual(atendidos, []);
      }
    }, { agora: () => relogio });
  }
});

test('o prazo é só do código: a sessão já aberta continua valendo depois dele', async () => {
  let relogio = 0;
  await comServidor(async ({ porta, codigo }) => {
    const cookie = cookieDe(await pedir(porta, entrada(codigo)));
    relogio = VALIDADE_DO_CODIGO_MS * 100;
    assert.equal((await pedir(porta, '/', com(cookie))).status, 200);
  }, { agora: () => relogio });
});

test('com o cookie os pedidos passam, inclusive junto de outros cookies', async () => {
  await comServidor(async ({ porta, codigo, atendidos }) => {
    const cookie = cookieDe(await pedir(porta, entrada(codigo)));
    assert.equal((await pedir(porta, '/', com(cookie))).status, 200);
    assert.equal((await pedir(porta, '/api/selecao', { metodo: 'PUT', ...com(`outro=1; ${cookie}; mais=2`), corpo: '{}' })).status, 200);
    assert.deepEqual(atendidos, ['GET /', 'PUT /api/selecao']);
  });
});

test('cookie inventado, com o código de entrada no lugar do valor ou de outra porta não passa', async () => {
  await comServidor(async ({ porta, codigo, atendidos }) => {
    const cookie = cookieDe(await pedir(porta, entrada(codigo)));
    const valor = cookie.slice(cookie.indexOf('=') + 1);
    const nome = `consulta_prefeituras_sessao_${porta}`;
    for (const falso of [`${nome}=`, `${nome}=${gerarCodigoDeEntrada()}`, `${nome}=${codigo}`, `consulta_prefeituras_sessao_1=${valor}`, valor]) {
      assert.equal((await pedir(porta, '/api/selecao', com(falso))).status, 401, falso);
    }
    assert.deepEqual(atendidos, []);
  });
});

test('o cookie de uma execução não vale na seguinte', async () => {
  let anterior = null;
  const codigo = gerarCodigoDeEntrada();
  await comServidor(async ({ porta }) => {
    const cookie = cookieDe(await pedir(porta, entrada(codigo)));
    anterior = cookie.slice(cookie.indexOf('=') + 1);
  }, { codigo });
  await comServidor(async ({ porta, codigo: novo }) => {
    assert.equal((await pedir(porta, entrada(novo))).status, 303);
    assert.equal((await pedir(porta, '/', com(`consulta_prefeituras_sessao_${porta}=${anterior}`))).status, 401);
  });
});

// ------------------------------------------------------------------------------------------ o iniciador
test('o ciclo abre o Edge em urlDeAbertura e o registro do iniciador não contém o código', SO_WINDOWS, async () => {
  const baseTemporaria = path.join(await novaBase(), 'tmp');
  const codigo = gerarCodigoDeEntrada();
  const logs = [];
  let aberto = null;
  const r = await executarPrototipo({
    baseTemporaria,
    env: {},
    nomeTrava: `\\\\.\\pipe\\cp-sessao-${process.pid}-${Date.now()}`,
    localizar: () => 'C:\\falso\\msedge.exe',
    intervaloMs: 40,
    estabilidadeMs: 120,
    log: (m) => logs.push(m),
    iniciarServidor: async () => {
      const filho = new EventEmitter();
      filho.exitCode = null;
      filho.signalCode = null;
      return { filho, pid: 1, porta: 1, url: 'http://127.0.0.1:1/', urlDeAbertura: `http://127.0.0.1:1${entrada(codigo)}`, fechar: async () => true };
    },
    abrirEdge: (executavel, argumentos) => {
      aberto = argumentos[0];
      const perfil = argumentos.find((a) => a.startsWith('--user-data-dir=')).slice('--user-data-dir='.length);
      mkdirSync(perfil, { recursive: true });
      writeFileSync(path.join(perfil, 'lockfile'), '');
      const processo = new EventEmitter();
      processo.pid = 2;
      setTimeout(() => { rmSync(path.join(perfil, 'lockfile'), { force: true }); processo.emit('exit', 0); }, 150);
      return processo;
    },
  });
  assert.equal(r.codigo, CODIGOS.ok, logs.join('\n'));
  assert.equal(aberto, `--app=http://127.0.0.1:1${entrada(codigo)}`);
  assert.ok(logs.some((l) => l.includes('http://127.0.0.1:1/')));
  assert.ok(!logs.join('\n').includes(codigo));
  assert.ok(!JSON.stringify(r).includes(codigo), 'nem no relatório do ciclo');
});

test('se abrir o Edge lança um erro com os argumentos dentro, o código não vai para o registro nem sobe na exceção', SO_WINDOWS, async () => {
  const codigo = gerarCodigoDeEntrada();
  const logs = [];
  let fechou = false;
  const r = await executarPrototipo({
    baseTemporaria: path.join(await novaBase(), 'tmp'),
    env: {},
    nomeTrava: `\\\\.\\pipe\\cp-sessao-erro-${process.pid}-${Date.now()}`,
    localizar: () => 'C:\\falso\\msedge.exe',
    log: (m) => logs.push(m),
    iniciarServidor: async () => {
      const filho = new EventEmitter();
      filho.exitCode = null;
      filho.signalCode = null;
      return { filho, pid: 1, porta: 1, url: 'http://127.0.0.1:1/', urlDeAbertura: `http://127.0.0.1:1${entrada(codigo)}`, fechar: async () => { fechou = true; return true; } };
    },
    abrirEdge: (executavel, argumentos) => {
      throw Object.assign(new Error(`spawn falhou: ${argumentos.join(' ')}`), { spawnargs: argumentos });
    },
  });
  assert.equal(r.codigo, CODIGOS.edgeAusente);
  assert.equal(fechou, true, 'o servidor é encerrado');
  assert.equal(r.temporariosRemovidos, true);
  assert.equal(r.travaLiberada, true);
  assert.ok(logs.includes('O Edge não pôde ser iniciado.'));
  assert.ok(!logs.join('\n').includes(codigo));
  assert.ok(!JSON.stringify(r).includes(codigo));
});

test('a variável do código não vem do ambiente do usuário: o iniciador a retira', () => {
  const ambiente = ambienteDoServidor({ [VARIAVEL_DO_CODIGO_DE_ENTRADA]: 'x', codigo_de_entrada_do_app: 'y', OUTRA: '1' }, 'C:\\tmp\\app');
  assert.equal(Object.keys(ambiente).some((n) => n.toUpperCase() === VARIAVEL_DO_CODIGO_DE_ENTRADA), false);
  assert.equal(ambiente.OUTRA, '1');
});

// ------------------------------------------------------------------------------------------ o servidor real, isolado
async function subir(base, opcoes, envExtra = {}) {
  const env = { ...process.env, APP_DADOS: path.join(base, 'app') };
  for (const nome of ['DADOS_DIR', 'EXPORT_DIR', 'CACHE_DIR', 'PREFERENCIAS_DIR', 'ENV_FILE', 'GOOGLE_MAPS_ROUTES_API_KEY', 'GOOGLE_ROTAS_ATIVO', 'NODE_OPTIONS']) delete env[nome];
  return iniciarServidorDoPacote({
    env: { ...env, ...envExtra }, raizDoApp: RAIZ, preCarregar: [ISOLAMENTO],
    ambienteExtra: { ENV_FILE: path.join(base, 'nao-existe.env'), GOOGLE_ROTAS_ATIVO: 'nao' },
    ...opcoes,
  });
}

test('servidor do pacote com sessão: nada é lido nem gravado sem o cookie; com ele, página e API funcionam', SO_WINDOWS, async () => {
  const base = await novaBase();
  const arquivo = path.join(base, 'app', 'preferencias', 'selecao-municipios.json');
  const s = await subir(base, { sessao: true });
  try {
    assert.equal(s.url, `http://127.0.0.1:${s.porta}/`, 'url continua sem o código');
    const abertura = new URL(s.urlDeAbertura);
    assert.equal(abertura.pathname, CAMINHO_DE_ENTRADA);
    const origem = `http://127.0.0.1:${s.porta}`;
    const json = { 'Content-Type': 'application/json', Origin: origem };
    const corpo = JSON.stringify({ municipios: [MUNICIPIO_FICTICIO] });

    assert.equal((await pedir(s.porta, '/')).status, 401);
    assert.equal((await pedir(s.porta, '/api/selecao')).status, 401);
    assert.equal((await pedir(s.porta, '/api/selecao', { metodo: 'PUT', cabecalhos: json, corpo })).status, 401);
    assert.equal(existsSync(arquivo), false, 'o PUT sem sessão não gravou nada');

    const entrou = await pedir(s.porta, `${abertura.pathname}${abertura.search}`);
    assert.equal(entrou.status, 303);
    assert.match(entrou.cabecalhos['content-security-policy'], /default-src 'self'/);
    const Cookie = cookieDe(entrou);
    assert.equal((await pedir(s.porta, '/', com(Cookie))).status, 200);
    assert.equal((await pedir(s.porta, '/app.js', com(Cookie))).status, 200);
    assert.equal((await pedir(s.porta, '/api/selecao', { metodo: 'PUT', cabecalhos: { ...json, Cookie }, corpo })).status, 200);
    assert.equal(existsSync(arquivo), true);
    // As protecoes de antes continuam valendo com o cookie: origem de outro site segue recusada.
    assert.equal((await pedir(s.porta, '/api/selecao', { metodo: 'PUT', cabecalhos: { ...json, Cookie, Origin: 'http://exemplo.test' }, corpo })).status, 403);
  } finally {
    await s.fechar();
  }
});

test('servidor do pacote sem a opção de sessão: como antes, e um código herdado do ambiente é ignorado', SO_WINDOWS, async () => {
  const s = await subir(await novaBase(), {}, { [VARIAVEL_DO_CODIGO_DE_ENTRADA]: gerarCodigoDeEntrada() });
  try {
    assert.equal(s.urlDeAbertura, undefined);
    assert.equal((await pedir(s.porta, '/')).status, 200);
  } finally {
    await s.fechar();
  }
});

// ------------------------------------------------------------------------------------------ estatico
test('no servidor, a verificação vem depois da do Host e antes de qualquer rota', async () => {
  const servidor = await ler('src/app/server.js');
  const inicio = servidor.indexOf('http.createServer(async (req, res) => {');
  const host = servidor.indexOf('hostPermitido(req.headers.host)', inicio);
  const sessao = servidor.indexOf('if (sessao.tratar(req, res, url)) return;', inicio);
  const primeiraRota = servidor.indexOf('await tratarRotaDaSelecao(req, res, url)', inicio);
  assert.ok(inicio > 0 && host > inicio && sessao > host && primeiraRota > sessao);
  assert.match(servidor, /criarSessaoLocal\(\{ codigo: lerCodigoDeEntrada\(\), porta: PORTA, cabecalhos: CABECALHOS_DE_SEGURANCA \}\)/);
});

test('o pacote liga a sessão por padrão, e o nome da variável é o mesmo no iniciador', async () => {
  const lancar = await ler('desktop/portatil/lancar.js');
  assert.match(lancar, /iniciarServidorDoPacote\(\{ env: ambiente, travaDoServidor, sessao: true \}\)/);
  assert.ok((await ler('desktop/ciclo.js')).includes(`'${VARIAVEL_DO_CODIGO_DE_ENTRADA}'`));
});

test('o módulo só usa node:crypto e não registra nem guarda nada', async () => {
  const fonte = (await ler('src/app/sessao-local.js')).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.deepEqual([...fonte.matchAll(/from '([^']+)'/g)].map((m) => m[1]), ['node:crypto']);
  assert.doesNotMatch(fonte, /console\.|writeFile|appendFile|\bfetch\(/);
});
