// Etapa 1 do plano de instalacao por usuario: caminhos locais configuraveis (APP_DADOS).
// Testes ISOLADOS: so pastas TEMPORARIAS (tmpdir), nenhuma rede (o IBGE e simulado), nenhum servidor, nenhum Google.
// Nenhum teste le, cria ou grava nos caminhos reais do projeto (dados/, exportacoes/, cache/, .env): antes de qualquer
// gravacao o teste confere que o caminho resolvido esta DENTRO da pasta temporaria; se nao estiver, falha sem gravar.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  RAIZ_DO_PROJETO, PADROES_SEM_APP_DADOS, ErroDeCaminhos,
  raizDosDadosDoApp, pastaDosDados, pastaDasExportacoes, pastaDoCache, pastaDasPreferencias, arquivoDeAmbiente, caminhosEfetivos,
} from '../../src/app/caminhos.js';
import { carregarEnv } from '../../src/app/env.js';
import { pastaDosDadosManuais, PASTA_PADRAO_DOS_DADOS } from '../../src/app/manual-servico.js';
import { pastaDasExportacoes as pastaDasExportacoesDoModulo, PASTA_PADRAO_DAS_EXPORTACOES } from '../../src/app/exportacoes.js';
import { obterMunicipios, limparCacheEmMemoria, NOME_DO_ARQUIVO_DE_CACHE } from '../../src/app/municipios.js';

const raizReal = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
const temporarias = [];
after(async () => { for (const p of temporarias) await rm(p, { recursive: true, force: true }); });

/** Pasta temporaria do teste; dentro dela ficam a "instalacao" (APP_DADOS) e as pastas explicitas (nada e criado nelas). */
async function criarBase() {
  const base = await mkdtemp(path.join(tmpdir(), 'caminhos-'));
  temporarias.push(base);
  return {
    base,
    app: path.join(base, 'instalacao'),
    explicitos: {
      DADOS_DIR: path.join(base, 'explicito-dados'),
      EXPORT_DIR: path.join(base, 'explicito-exportacoes'),
      CACHE_DIR: path.join(base, 'explicito-cache'),
      PREFERENCIAS_DIR: path.join(base, 'explicito-preferencias'),
      ENV_FILE: path.join(base, 'explicito', 'ambiente.env'),
    },
  };
}
const dentroDe = (pasta, arquivo) => { const rel = path.relative(pasta, arquivo); return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel); };
const mostrar = (t, titulo, efetivos) => t.diagnostic(`${titulo}\n` + Object.entries(efetivos).map(([nome, { caminho, origem }]) => `      ${nome.padEnd(11)} ${origem.padEnd(9)} ${caminho}`).join('\n'));
const caminhos = (efetivos) => Object.fromEntries(Object.entries(efetivos).map(([k, v]) => [k, v.caminho]));
const origens = (efetivos) => Object.fromEntries(Object.entries(efetivos).map(([k, v]) => [k, v.origem]));

// ------------------------------------------------------------------------------- 1. sem APP_DADOS
test('sem APP_DADOS: os caminhos atuais (dados/, exportacoes/, cache/ e .env do projeto) continuam sendo usados, e as preferências ficam em preferencias/', (t) => {
  assert.equal(path.resolve(RAIZ_DO_PROJETO), raizReal, 'a raiz do projeto é a pasta que contém src/ e package.json');
  const esperado = {
    dados: path.join(raizReal, 'dados'), exportacoes: path.join(raizReal, 'exportacoes'),
    cache: path.join(raizReal, 'cache'), preferencias: path.join(raizReal, 'preferencias'), ambiente: path.join(raizReal, '.env'),
  };
  for (const env of [{}, { APP_DADOS: '' }, { APP_DADOS: undefined }]) {
    const efetivos = caminhosEfetivos(env);
    assert.deepEqual(caminhos(efetivos), esperado, JSON.stringify(env));
    assert.deepEqual(origens(efetivos), { dados: 'padrao', exportacoes: 'padrao', cache: 'padrao', preferencias: 'padrao', ambiente: 'padrao' });
    assert.equal(pastaDasPreferencias(env), esperado.preferencias);
    assert.equal(pastaDosDados(env), esperado.dados);
    assert.equal(pastaDasExportacoes(env), esperado.exportacoes);
    assert.equal(pastaDoCache(env), esperado.cache);
    assert.equal(arquivoDeAmbiente(env), esperado.ambiente);
    assert.equal(raizDosDadosDoApp(env), null);
  }
  assert.deepEqual({ ...PADROES_SEM_APP_DADOS }, esperado);
  // As constantes antigas continuam existindo, com o mesmo valor de sempre.
  assert.equal(PASTA_PADRAO_DOS_DADOS, esperado.dados);
  assert.equal(PASTA_PADRAO_DAS_EXPORTACOES, esperado.exportacoes);
  mostrar(t, 'CENÁRIO 1 — sem APP_DADOS (env vazio)', caminhosEfetivos({}));
});

// ------------------------------------------------------------------------------- 2. APP_DADOS
test('APP_DADOS deriva os cinco caminhos: <APP_DADOS>/dados, /exportacoes, /cache, /preferencias e /.env', async (t) => {
  const { app } = await criarBase();
  const efetivos = caminhosEfetivos({ APP_DADOS: app });
  assert.deepEqual(caminhos(efetivos), {
    dados: path.join(app, 'dados'), exportacoes: path.join(app, 'exportacoes'), cache: path.join(app, 'cache'),
    preferencias: path.join(app, 'preferencias'), ambiente: path.join(app, '.env'),
  });
  assert.deepEqual(origens(efetivos), { dados: 'APP_DADOS', exportacoes: 'APP_DADOS', cache: 'APP_DADOS', preferencias: 'APP_DADOS', ambiente: 'APP_DADOS' });
  assert.equal(raizDosDadosDoApp({ APP_DADOS: app }), app);
  // Separador no fim, ou ".." no caminho, resultam no mesmo lugar (sem sair da raiz da instalacao).
  assert.deepEqual(caminhos(caminhosEfetivos({ APP_DADOS: app + path.sep })), caminhos(efetivos));
  for (const c of Object.values(caminhos(efetivos))) assert.ok(dentroDe(app, c), c);
  // Nenhum caminho cai na pasta do projeto.
  for (const c of Object.values(caminhos(efetivos))) assert.ok(!dentroDe(raizReal, c), `${c} não pode estar dentro do projeto`);
  mostrar(t, 'CENÁRIO 2 — APP_DADOS definida', efetivos);
});

// ------------------------------------------------------------------------------- 3. explicitas vencem
test('DADOS_DIR, EXPORT_DIR, CACHE_DIR, PREFERENCIAS_DIR e ENV_FILE sobrescrevem, cada uma, só o seu caminho derivado de APP_DADOS', async (t) => {
  const { app, explicitos } = await criarBase();
  const derivados = caminhos(caminhosEfetivos({ APP_DADOS: app }));
  const chaveDe = { DADOS_DIR: 'dados', EXPORT_DIR: 'exportacoes', CACHE_DIR: 'cache', PREFERENCIAS_DIR: 'preferencias', ENV_FILE: 'ambiente' };
  for (const [variavel, chave] of Object.entries(chaveDe)) {
    const efetivos = caminhosEfetivos({ APP_DADOS: app, [variavel]: explicitos[variavel] });
    assert.deepEqual(caminhos(efetivos), { ...derivados, [chave]: explicitos[variavel] }, `${variavel} sozinha`);
    assert.deepEqual(origens(efetivos), { dados: 'APP_DADOS', exportacoes: 'APP_DADOS', cache: 'APP_DADOS', preferencias: 'APP_DADOS', ambiente: 'APP_DADOS', [chave]: variavel });
    mostrar(t, `CENÁRIO 3.${Object.keys(chaveDe).indexOf(variavel) + 1} — APP_DADOS + só ${variavel}`, efetivos);
  }
  // As cinco juntas.
  const todas = caminhosEfetivos({ APP_DADOS: app, ...explicitos });
  assert.deepEqual(caminhos(todas), { dados: explicitos.DADOS_DIR, exportacoes: explicitos.EXPORT_DIR, cache: explicitos.CACHE_DIR, preferencias: explicitos.PREFERENCIAS_DIR, ambiente: explicitos.ENV_FILE });
  mostrar(t, 'CENÁRIO 3.5 — APP_DADOS + as cinco explícitas', todas);
  // Sem APP_DADOS, a explicita vale e as outras ficam no padrao de sempre.
  const sozinha = caminhosEfetivos({ CACHE_DIR: explicitos.CACHE_DIR });
  assert.deepEqual(caminhos(sozinha), { ...caminhos(caminhosEfetivos({})), cache: explicitos.CACHE_DIR });
  mostrar(t, 'CENÁRIO 3.6 — sem APP_DADOS, só CACHE_DIR', sozinha);
});

test('variável explícita vazia ou relativa continua sendo ignorada (como sempre), com ou sem APP_DADOS', async () => {
  const { app } = await criarBase();
  for (const variavel of ['DADOS_DIR', 'EXPORT_DIR', 'CACHE_DIR', 'PREFERENCIAS_DIR', 'ENV_FILE']) {
    for (const valor of ['', 'relativo/pasta', './aqui', '..\\fora']) {
      const semApp = caminhosEfetivos({ [variavel]: valor });
      assert.deepEqual(caminhos(semApp), caminhos(caminhosEfetivos({})), `${variavel}=${valor} sem APP_DADOS`);
      const comApp = caminhosEfetivos({ APP_DADOS: app, [variavel]: valor });
      assert.deepEqual(caminhos(comApp), caminhos(caminhosEfetivos({ APP_DADOS: app })), `${variavel}=${valor} com APP_DADOS`);
    }
  }
});

test('APP_DADOS definida mas relativa é um ERRO de configuração (nunca cai em silêncio na pasta do projeto) e a mensagem é fixa', () => {
  for (const valor of ['relativo/pasta', './aqui', '..\\fora', 'instalacao', ' ']) {
    for (const funcao of [pastaDosDados, pastaDasExportacoes, pastaDoCache, pastaDasPreferencias, arquivoDeAmbiente, caminhosEfetivos, raizDosDadosDoApp]) {
      assert.throws(() => funcao({ APP_DADOS: valor }), (erro) => erro instanceof ErroDeCaminhos && /APP_DADOS precisa ser um caminho absoluto/.test(erro.message) && !erro.message.includes(valor.trim() || 'sem-valor-algum'), `${funcao.name}(${JSON.stringify(valor)})`);
    }
  }
  // Mesmo com todas as explicitas definidas, a configuracao invalida nao passa em silencio.
  assert.throws(() => pastaDosDados({ APP_DADOS: 'relativo', DADOS_DIR: path.join(tmpdir(), 'x') }), ErroDeCaminhos);
});

test('o módulo só calcula caminhos: não usa node:fs e não cria nenhuma pasta', async () => {
  const { app, explicitos } = await criarBase();
  caminhosEfetivos({ APP_DADOS: app, ...explicitos });
  for (const pasta of [app, ...Object.values(explicitos)]) assert.equal(existsSync(pasta), false, `${pasta} não deveria existir`);
  assert.deepEqual(await readdir(path.dirname(app)), [], 'a pasta temporária continua vazia');
  const fonte = await readFile(new URL('../../src/app/caminhos.js', import.meta.url), 'utf8');
  assert.doesNotMatch(fonte.replace(/\/\*[\s\S]*?\*\//g, ''), /node:fs|readFile|writeFile|mkdir|rename|unlink|copyFile|rm\(|rmdir/);
});

// ------------------------------------------------------------------------------- 4. integracao com os modulos reais
async function comAmbiente(valores, corpo) {
  const guardado = {};
  for (const k of ['APP_DADOS', 'DADOS_DIR', 'EXPORT_DIR', 'CACHE_DIR', 'PREFERENCIAS_DIR', 'ENV_FILE']) { guardado[k] = process.env[k]; delete process.env[k]; }
  Object.assign(process.env, valores);
  try {
    return await corpo();
  } finally {
    for (const [k, v] of Object.entries(guardado)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
}

test('os módulos reais (dados, exportações) usam a pasta derivada de APP_DADOS, e a explícita vence', async (t) => {
  const { app, explicitos } = await criarBase();
  await comAmbiente({ APP_DADOS: app }, () => {
    assert.equal(pastaDosDadosManuais(), path.join(app, 'dados'));
    assert.equal(pastaDasExportacoesDoModulo(), path.join(app, 'exportacoes'));
  });
  await comAmbiente({ APP_DADOS: app, DADOS_DIR: explicitos.DADOS_DIR, EXPORT_DIR: explicitos.EXPORT_DIR }, () => {
    assert.equal(pastaDosDadosManuais(), explicitos.DADOS_DIR);
    assert.equal(pastaDasExportacoesDoModulo(), explicitos.EXPORT_DIR);
  });
  await comAmbiente({}, () => {
    assert.equal(pastaDosDadosManuais(), PASTA_PADRAO_DOS_DADOS);
    assert.equal(pastaDasExportacoesDoModulo(), PASTA_PADRAO_DAS_EXPORTACOES);
  });
  t.diagnostic(`módulos reais com APP_DADOS: dados=${path.join(app, 'dados')} · exportações=${path.join(app, 'exportacoes')}`);
});

test('o arquivo de ambiente vem de <APP_DADOS>/.env; ENV_FILE vence; sem o arquivo, não cai no .env do projeto', async (t) => {
  const { app, explicitos } = await criarBase();
  const envDaInstalacao = path.join(app, '.env');
  // Pre-condicao de seguranca: o arquivo resolvido tem de estar na pasta temporaria (senao poderia ler o .env real).
  assert.equal(arquivoDeAmbiente({ APP_DADOS: app }), envDaInstalacao);
  assert.ok(dentroDe(app, envDaInstalacao) && !dentroDe(raizReal, envDaInstalacao));

  // Sem arquivo em <APP_DADOS>/.env: nada e carregado (nao cai no .env do projeto).
  const vazio = {};
  assert.deepEqual(carregarEnv({ env: { APP_DADOS: app, ...vazio } }), []);

  await mkdir(app, { recursive: true });
  await writeFile(envDaInstalacao, 'GOOGLE_ROTAS_ATIVO=sim\n', 'utf8'); // valor de TESTE, sem chave
  const envA = { APP_DADOS: app };
  assert.deepEqual(carregarEnv({ env: envA }), ['GOOGLE_ROTAS_ATIVO']);
  assert.equal(envA.GOOGLE_ROTAS_ATIVO, 'sim', 'leu <APP_DADOS>/.env');

  await mkdir(path.dirname(explicitos.ENV_FILE), { recursive: true });
  await writeFile(explicitos.ENV_FILE, 'GOOGLE_ROTAS_ATIVO=nao\n', 'utf8');
  const envB = { APP_DADOS: app, ENV_FILE: explicitos.ENV_FILE };
  assert.deepEqual(carregarEnv({ env: envB }), ['GOOGLE_ROTAS_ATIVO']);
  assert.equal(envB.GOOGLE_ROTAS_ATIVO, 'nao', 'ENV_FILE explícito vence o <APP_DADOS>/.env');
  t.diagnostic(`arquivo de ambiente: sem ENV_FILE=${envDaInstalacao} · com ENV_FILE=${explicitos.ENV_FILE}`);
});

// ------------------------------------------------------------------------------- 5. cache da lista de municipios
function listaDoIbgeSimulada(total = 5100) {
  return Array.from({ length: total }, (_, i) => ({
    id: 1100000 + i, nome: `Município de teste ${i}`,
    'regiao-imediata': { 'regiao-intermediaria': { UF: { sigla: 'CE', nome: 'Ceará' } } },
  }));
}
async function comIbgeSimulado(corpo) {
  const original = globalThis.fetch;
  const chamadas = [];
  globalThis.fetch = async (url) => {
    chamadas.push(String(url));
    if (new URL(String(url)).hostname !== 'servicodados.ibge.gov.br') throw new TypeError('destino não previsto no teste');
    return new Response(JSON.stringify(listaDoIbgeSimulada()), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    return await corpo(chamadas);
  } finally {
    globalThis.fetch = original;
  }
}

test('o cache da lista de municípios usa a pasta configurada: <APP_DADOS>/cache, CACHE_DIR vence, e o arquivo é relido de lá', async (t) => {
  const { app, explicitos } = await criarBase();
  const cacheDaInstalacao = path.join(app, 'cache');
  const arquivoDaInstalacao = path.join(cacheDaInstalacao, NOME_DO_ARQUIVO_DE_CACHE);
  assert.equal(NOME_DO_ARQUIVO_DE_CACHE, 'municipios.json');

  await comIbgeSimulado(async (chamadas) => {
    // (a) APP_DADOS: o cache e gravado em <APP_DADOS>/cache/municipios.json
    await comAmbiente({ APP_DADOS: app }, async () => {
      assert.equal(pastaDoCache(), cacheDaInstalacao);
      assert.ok(dentroDe(app, cacheDaInstalacao) && !dentroDe(raizReal, cacheDaInstalacao), 'pré-condição: só grava na pasta temporária');
      limparCacheEmMemoria();
      const r = await obterMunicipios();
      assert.equal(r.meta.origem, 'api');
      assert.equal(r.itens.length, 5100);
    });
    assert.equal(chamadas.length, 1, 'baixou uma vez (simulado)');
    assert.equal(existsSync(arquivoDaInstalacao), true, 'gravou em <APP_DADOS>/cache/municipios.json');
    assert.equal(JSON.parse(await readFile(arquivoDaInstalacao, 'utf8')).itens.length, 5100);
    assert.deepEqual((await readdir(cacheDaInstalacao)).sort(), [NOME_DO_ARQUIVO_DE_CACHE], 'só o arquivo do cache (sem .tmp sobrando)');

    // (b) sem memoria, o arquivo e RELIDO da mesma pasta, sem nova chamada ao IBGE
    await comAmbiente({ APP_DADOS: app }, async () => {
      limparCacheEmMemoria();
      const r = await obterMunicipios();
      assert.equal(r.meta.origem, 'arquivo');
    });
    assert.equal(chamadas.length, 1, 'nenhuma nova chamada: leu o arquivo da pasta configurada');

    // (c) CACHE_DIR explicito vence APP_DADOS: grava na pasta explicita e nao toca no cache da instalacao
    const antes = await readFile(arquivoDaInstalacao, 'utf8');
    await comAmbiente({ APP_DADOS: app, CACHE_DIR: explicitos.CACHE_DIR }, async () => {
      assert.equal(pastaDoCache(), explicitos.CACHE_DIR);
      assert.ok(dentroDe(path.dirname(explicitos.CACHE_DIR), explicitos.CACHE_DIR) && !dentroDe(raizReal, explicitos.CACHE_DIR), 'pré-condição: só grava na pasta temporária');
      limparCacheEmMemoria();
      const r = await obterMunicipios();
      assert.equal(r.meta.origem, 'api', 'a pasta explícita não tinha cache: baixou de novo');
    });
    assert.equal(chamadas.length, 2);
    assert.equal(existsSync(path.join(explicitos.CACHE_DIR, NOME_DO_ARQUIVO_DE_CACHE)), true, 'gravou na pasta explícita');
    assert.equal(await readFile(arquivoDaInstalacao, 'utf8'), antes, 'o cache de <APP_DADOS>/cache não foi alterado');
  });
  limparCacheEmMemoria();
  t.diagnostic(`cache de municípios: com APP_DADOS=${arquivoDaInstalacao} · com CACHE_DIR=${path.join(explicitos.CACHE_DIR, NOME_DO_ARQUIVO_DE_CACHE)}`);
});

test('sem APP_DADOS nem CACHE_DIR, o cache de municípios usa cache/ do projeto (só o caminho é conferido: nada é gravado)', async () => {
  await comAmbiente({}, () => {
    assert.equal(pastaDoCache(), path.join(raizReal, 'cache'));
  });
});

// ------------------------------------------------------------------------------- 6. o servidor e a centralizacao
const semComentarios = (texto) => texto.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
async function arquivosJs(pasta) {
  const saida = [];
  for (const e of await readdir(pasta, { withFileTypes: true })) {
    const caminho = path.join(pasta, e.name);
    if (e.isDirectory()) { if (e.name !== 'public') saida.push(...(await arquivosJs(caminho))); } else if (e.name.endsWith('.js')) saida.push(caminho);
  }
  return saida;
}

test('o servidor usa a pasta de cache central para a lista de localidades; nenhum outro módulo decide caminhos sozinho', async () => {
  const servidor = semComentarios(await readFile(new URL('../../src/app/server.js', import.meta.url), 'utf8'));
  assert.match(servidor, /const pastaDoCacheDeLocalidades = pastaDoCache\(\);/);
  assert.match(servidor, /obterLocalidades\(\{ pastaDoCache: pastaDoCacheDeLocalidades \}\)/);
  assert.match(servidor, /import \{ pastaDoCache, pastaDasPreferencias \} from '\.\/caminhos\.js';/);
  assert.doesNotMatch(servidor, /CACHE_DIR|process\.env\.(DADOS_DIR|EXPORT_DIR|ENV_FILE|APP_DADOS)/);

  const raizSrc = fileURLToPath(new URL('../../src', import.meta.url));
  const exemplos = fileURLToPath(new URL('../../exemplos', import.meta.url));
  const permitidoSoAqui = path.join(raizSrc, 'app', 'caminhos.js');
  for (const arquivo of [...(await arquivosJs(raizSrc)), ...(await arquivosJs(exemplos))]) {
    if (arquivo === permitidoSoAqui) continue;
    const codigo = semComentarios(await readFile(arquivo, 'utf8'));
    const nome = path.relative(raizReal, arquivo);
    assert.doesNotMatch(codigo, /\b(DADOS_DIR|EXPORT_DIR|CACHE_DIR|PREFERENCIAS_DIR|ENV_FILE|APP_DADOS)\b/, `${nome}: só caminhos.js lê as variáveis de caminho`);
    if (arquivo === path.join(raizSrc, 'connectors', 'localidades-ibge', 'index.js')) continue; // conector isolado: tem o proprio padrao e recebe a pasta do servidor
    assert.doesNotMatch(codigo, /path\.join\(\s*RAIZ[\w_]*\s*,\s*['"](dados|exportacoes|cache|preferencias|\.env)['"]/, `${nome}: o padrão das pastas fica em caminhos.js`);
  }
});

test('o conector de localidades continua isolado (não importa o módulo de caminhos) e usa a pasta que o servidor passa', async () => {
  const conector = semComentarios(await readFile(new URL('../../src/connectors/localidades-ibge/index.js', import.meta.url), 'utf8'));
  assert.doesNotMatch(conector, /caminhos\.js|from '\.\.\/\.\.\/app/);
  assert.match(conector, /pastaDoCache = PASTA_PADRAO_DO_CACHE,/, 'sem pasta informada, o padrão do próprio conector');
  assert.match(conector, /path\.join\(pastaDoCache, NOME_DO_CACHE\)/, 'com pasta informada, grava nela');
});
