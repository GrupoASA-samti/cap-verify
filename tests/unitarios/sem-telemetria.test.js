// Kit LGPD, Fase 7: "nenhuma telemetria", formalizado em teste.
//
// O aplicativo so fala com:
//   - o proprio servidor local (o navegador nunca chama outro endereco);
//   - as fontes publicas das consultas (IBGE e Tesouro) e, sob demanda e so quando ligado, o Google Routes.
// Nada e enviado para nos nem para servicos de analise, erro, anuncio ou estatistica.
//
// Testes ISOLADOS: nenhuma chamada real sai daqui. A parte "em execucao" troca o fetch global por um GUARDA
// que responde de forma simulada aos destinos previstos e RECUSA (e registra) qualquer outro destino.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ler = (relativo) => readFile(path.join(RAIZ, relativo), 'utf8');

/**
 * Destinos externos PREVISTOS (so servidor; sempre https). Qualquer outro host faz o teste falhar.
 * Ao incluir uma fonte nova, acrescente aqui de proposito e documente em docs/kit-lgpd-produto.md (Fase 7).
 */
const DESTINOS_PREVISTOS = Object.freeze({
  'servicodados.ibge.gov.br': 'IBGE: Localidades, SIDRA (população) e Pesquisas (indicador A)',
  'geoftp.ibge.gov.br': 'IBGE: arquivo "Localidades do Brasil 2022" (sede e capital para as rotas)',
  'apidatalake.tesouro.gov.br': 'Tesouro: API do Siconfi (RGF)',
  'www.tesourotransparente.gov.br': 'Tesouro Transparente (CKAN): metadados e arquivos de CAPAG e CAUC',
  'routes.googleapis.com': 'Google Routes, só sob demanda e só com o recurso ligado',
  'discricionarias.transferegov.sistema.gov.br': 'Transferegov: Registro de Irregularidade (acesso livre), só sob demanda',
  'idp.transferegov.sistema.gov.br': 'Transferegov: provedor de identidade do mesmo acesso livre',
});
/** Links que a pessoa pode CLICAR na página (atribuição exigida pelo Google). Não são chamadas automáticas. */
const LINKS_DE_NAVEGACAO = Object.freeze(['maps.google.com', 'policies.google.com']);
const ORIGEM_LOCAL = ['127.0.0.1', 'localhost'];

async function arquivos(pasta, extensoes) {
  const saida = [];
  for (const e of await readdir(path.join(RAIZ, pasta), { withFileTypes: true })) {
    const relativo = path.join(pasta, e.name);
    if (e.isDirectory()) saida.push(...(await arquivos(relativo, extensoes)));
    else if (extensoes.some((x) => e.name.endsWith(x))) saida.push(relativo);
  }
  return saida;
}

/**
 * URLs absolutas COM endereço que aparecem dentro de textos ('...', "...", `...`) no código. Comentários sem aspas
 * ficam de fora; prefixos sem endereço ('https://' de uma checagem, 'https://…' de um placeholder) também.
 * Um endereço em template (`http://${HOST}:...`) entra como está.
 */
const urlsLiterais = (fonte) => [...fonte.matchAll(/['"`](https?:\/\/(?:[A-Za-z0-9][A-Za-z0-9.-]*|\$\{[A-Z_]+\})[^'"`\s]*)/g)].map((m) => m[1]);

// ------------------------------------------------------------------ estatico
test('servidor: todo endereço externo escrito no código é um destino previsto, sempre por https', async () => {
  const encontrados = [];
  for (const arquivo of await arquivos('src', ['.js', '.mjs'])) {
    if (arquivo.includes(`${path.sep}public${path.sep}`)) continue; // navegador: teste proprio abaixo
    for (const url of urlsLiterais(await readFile(path.join(RAIZ, arquivo), 'utf8'))) {
      if (url.startsWith('http://${HOST}')) { // HOST = '127.0.0.1' (src/app/server.js): a propria origem local
        assert.equal(arquivo, path.join('src', 'app', 'server.js'), `${arquivo}: ${url}`);
        continue;
      }
      const { protocol, hostname } = new URL(url.replace(/\$\{.*$/, ''));
      encontrados.push(hostname);
      if (ORIGEM_LOCAL.includes(hostname)) continue; // o proprio servidor (Host/Origin permitidos)
      assert.equal(protocol, 'https:', `${arquivo}: ${url} (só https)`);
      assert.ok(Object.hasOwn(DESTINOS_PREVISTOS, hostname), `${arquivo}: destino externo NÃO previsto: ${hostname}`);
    }
  }
  assert.match(await ler('src/app/server.js'), /^const HOST = '127\.0\.0\.1';$/m, 'o servidor continua só em 127.0.0.1');
  // Os destinos previstos continuam sendo os usados de fato (a lista nao fica maior que o necessario).
  for (const host of Object.keys(DESTINOS_PREVISTOS)) assert.ok(encontrados.includes(host), `destino previsto sem uso no código: ${host}`);
});

test('servidor: só o fetch faz chamadas de saída (nada de http/https/net/tls/dgram para fora, nem processos que acessem a rede)', async () => {
  for (const arquivo of await arquivos('src', ['.js', '.mjs'])) {
    if (arquivo.includes(`${path.sep}public${path.sep}`)) continue;
    const fonte = await readFile(path.join(RAIZ, arquivo), 'utf8');
    assert.doesNotMatch(fonte, /from 'node:(https|net|tls|dgram|http2)'|require\(['"](https?|net|tls|dgram|http2)['"]\)/, arquivo);
    assert.doesNotMatch(fonte, /from 'node:child_process'|require\(['"]child_process['"]\)/, arquivo);
    assert.doesNotMatch(fonte, /\bhttps?\.(request|get)\s*\(/, arquivo);
    if (/from 'node:http'/.test(fonte)) assert.equal(arquivo, path.join('src', 'app', 'server.js'), `${arquivo}: node:http só no servidor local`);
  }
});

test('navegador: só chama o próprio servidor; nenhum script, imagem, fonte, beacon ou socket de fora', async () => {
  for (const arquivo of ['app.js', 'manual.js', 'rotas.js']) {
    const fonte = await ler(`src/app/public/${arquivo}`);
    assert.deepEqual(urlsLiterais(fonte), [], `${arquivo}: nenhuma URL absoluta`);
    assert.doesNotMatch(fonte, /sendBeacon|XMLHttpRequest|new WebSocket|new EventSource|new Image\(|importScripts|navigator\.(geolocation|clipboard)/, arquivo);
    // fetch so com caminho local: literal "/api/...", ou a variavel url das funcoes auxiliares (que recebem "/api/...").
    for (const m of fonte.matchAll(/\bfetch\(\s*([^,)]+)/g)) {
      assert.match(m[1].trim(), /^[`'"]\/api\/|^url$/, `${arquivo}: fetch com destino não local: ${m[1]}`);
    }
    for (const m of fonte.matchAll(/(?:rotasFetch|rotasPost|manualFetch)\(\s*([`'"][^`'"]*)/g)) {
      assert.match(m[1], /^[`'"]\/api\//, `${arquivo}: chamada auxiliar com destino não local: ${m[1]}`);
    }
  }
  const html = await ler('src/app/public/index.html');
  assert.doesNotMatch(html, /<(script|img|iframe|link|source|embed|object|audio|video)\b[^>]*\b(src|href|data)\s*=\s*["']?(https?:)?\/\//i, 'index.html carrega recurso de fora');
  for (const m of html.matchAll(/href\s*=\s*"(https?:\/\/[^"]+)"/g)) {
    assert.ok(LINKS_DE_NAVEGACAO.includes(new URL(m[1]).hostname), `index.html: link externo não previsto: ${m[1]}`);
    const tag = html.slice(html.lastIndexOf('<', m.index), html.indexOf('>', m.index) + 1);
    assert.match(tag, /^<a\b/, `index.html: endereço externo fora de um link clicável: ${tag}`);
  }
  const css = await ler('src/app/public/estilo.css');
  assert.doesNotMatch(css, /@import|url\(\s*['"]?(https?:)?\/\//i, 'estilo.css carrega recurso de fora');
});

test('navegador: a política de segurança (CSP) só permite falar com o próprio servidor', async () => {
  const servidor = await ler('src/app/server.js');
  const csp = /'Content-Security-Policy':\s*([\s\S]*?),\n\};/.exec(servidor)?.[1] ?? '';
  for (const diretiva of ["default-src 'self'", "script-src 'self'", "connect-src 'self'", "img-src 'self' data:", "form-action 'self'"]) {
    assert.ok(csp.includes(diretiva), `CSP sem: ${diretiva}`);
  }
  assert.doesNotMatch(csp, /https?:|\*/, 'CSP libera algum domínio externo');
});

test('dependências: só as duas bibliotecas de Excel aprovadas, sem scripts de instalação que acessem a rede', async () => {
  const pacote = JSON.parse(await ler('package.json'));
  assert.deepEqual(Object.keys(pacote.dependencies ?? {}).sort(), ['read-excel-file', 'write-excel-file']);
  assert.equal(pacote.devDependencies, undefined);
  for (const [nome, comando] of Object.entries(pacote.scripts ?? {})) {
    assert.doesNotMatch(`${nome} ${comando}`, /install|curl|wget|https?:/i, `script ${nome}`);
  }
});

// ------------------------------------------------------------- em execucao
/** Troca o fetch global por um guarda: destinos previstos recebem resposta simulada; os outros são recusados. */
function instalarGuarda({ responder = () => new Response('{}', { status: 503 }) } = {}) {
  const original = globalThis.fetch;
  const chamadas = [];
  const recusadas = [];
  globalThis.fetch = async (entrada, init) => {
    const url = new URL(typeof entrada === 'string' ? entrada : entrada.url);
    chamadas.push(url.href);
    if (url.protocol !== 'https:' || !Object.hasOwn(DESTINOS_PREVISTOS, url.hostname)) {
      recusadas.push(url.href);
      throw new TypeError(`GUARDA: destino não previsto (${url.host})`);
    }
    return responder(url, init); // simulado: nunca vai para a rede
  };
  return { chamadas, recusadas, hosts: () => [...new Set(chamadas.map((u) => new URL(u).hostname))], restaurar: () => { globalThis.fetch = original; } };
}

const pastas = [];
after(async () => { for (const p of pastas) await rm(p, { recursive: true, force: true }); });

test('em execução: as consultas de um município só tentam os destinos previstos (respostas simuladas, nada sai daqui)', async (t) => {
  const guarda = instalarGuarda(); // toda fonte prevista "responde" 503 simulado
  try {
    const { consultarMunicipio } = await import('../../src/connectors/ibge/index.js');
    const { consultarIndicadoresFiscais } = await import('../../src/connectors/siconfi/index.js');
    const { buscarClassificacaoCapag } = await import('../../src/connectors/capag/index.js');
    const { buscarSituacaoCauc } = await import('../../src/connectors/cauc/index.js');
    const { obterLocalidades, limparCacheDeMemoria } = await import('../../src/connectors/localidades-ibge/index.js');
    const pastaDoCache = await mkdtemp(path.join(tmpdir(), 'sem-telemetria-'));
    pastas.push(pastaDoCache);
    limparCacheDeMemoria?.();
    for (const tarefa of [
      () => consultarMunicipio('2313302'),
      () => consultarIndicadoresFiscais('2313302'),
      () => buscarClassificacaoCapag('2313302'),
      () => buscarSituacaoCauc('2313302'),
      () => obterLocalidades({ pastaDoCache }),
    ]) {
      try { await tarefa(); } catch { /* a fonte "fora do ar" pode lançar: só importam os destinos tentados */ }
    }
  } finally {
    guarda.restaurar();
  }
  t.diagnostic(`destinos tentados (simulados): ${guarda.hosts().join(', ')} · ${guarda.chamadas.length} chamada(s)`);
  assert.ok(guarda.chamadas.length > 0, 'as consultas tentaram as fontes');
  for (const host of ['servicodados.ibge.gov.br', 'geoftp.ibge.gov.br', 'apidatalake.tesouro.gov.br', 'www.tesourotransparente.gov.br']) {
    assert.ok(guarda.hosts().includes(host), `a consulta deveria ter tentado ${host}`);
  }
  assert.deepEqual(guarda.recusadas, [], `destinos não previstos: ${guarda.recusadas.join(', ')}`);
  for (const host of guarda.hosts()) assert.ok(Object.hasOwn(DESTINOS_PREVISTOS, host), host);
  assert.ok(!guarda.hosts().includes('routes.googleapis.com'), 'consulta de município não chama o Google');
});

test('em execução: o Google Routes só é chamado quando a rota é pedida, e a resposta é simulada (chave falsa)', async () => {
  const guarda = instalarGuarda({
    responder: () => new Response(JSON.stringify({ routes: [{ distanceMeters: 330_480 }] }), { status: 200, headers: { 'content-type': 'application/json' } }),
  });
  let resultado;
  try {
    const { calcularDistancia } = await import('../../src/connectors/google-rotas/index.js');
    resultado = await calcularDistancia({
      origem: { latitude: -6.0, longitude: -40.29 }, destino: { latitude: -3.73, longitude: -38.52 }, chave: 'CHAVE-FALSA-DE-TESTE-1234567890',
    });
  } finally {
    guarda.restaurar();
  }
  assert.deepEqual(guarda.recusadas, []);
  assert.deepEqual(guarda.hosts(), ['routes.googleapis.com']);
  assert.equal(guarda.chamadas.length, 1, 'uma chamada, sem repetição');
  assert.equal(resultado.status, 'ok');
});

test('o guarda detecta e recusa comunicação não prevista (telemetria, domínio parecido, http sem s)', async () => {
  const guarda = instalarGuarda();
  const tentar = async (url) => { try { await fetch(url); return 'passou'; } catch { return 'recusada'; } };
  try {
    for (const url of [
      'https://telemetria.exemplo.com/coleta',
      'https://www.google-analytics.com/collect',
      'https://servicodados.ibge.gov.br.exemplo.com/x', // parece o IBGE, mas e outro dominio
      'http://servicodados.ibge.gov.br/api/v1/localidades', // sem https
      'https://maps.google.com/help/terms_maps/', // link de navegacao: o servidor nao o chama
    ]) assert.equal(await tentar(url), 'recusada', url);
    assert.equal(await tentar('https://servicodados.ibge.gov.br/api/v1/localidades/municipios/2313302'), 'passou');
  } finally {
    guarda.restaurar();
  }
  assert.equal(guarda.recusadas.length, 5);
});

// ------------------------------------- downloads de CAPAG e CAUC (URL vinda dos metadados do CKAN)
// Antes, este era o "limite conhecido" da Fase 7: os arquivos eram baixados pela URL que o CKAN informa, sem
// restricao. Desde 01/12/2026 os dois conectores so fazem requisicoes pela origem oficial, com redirecionamentos
// conferidos (src/connectors/capag/origem-oficial.js e src/connectors/cauc/origem-oficial.js).
test('CAPAG e CAUC: nenhum fetch direto; toda requisição passa pela origem oficial com redirect manual', async () => {
  for (const pasta of ['src/connectors/capag', 'src/connectors/cauc']) {
    for (const arquivo of await arquivos(pasta, ['.js'])) {
      const fonte = await readFile(path.join(RAIZ, arquivo), 'utf8');
      if (arquivo.endsWith('origem-oficial.js')) {
        assert.match(fonte, /fetchFn\(atual\.href, \{ redirect: 'manual' \}\)/, `${arquivo}: redirect manual`);
        assert.match(fonte, /export const HOST_OFICIAL = 'www\.tesourotransparente\.gov\.br';/, `${arquivo}: host exato`);
        continue;
      }
      assert.doesNotMatch(fonte, /\bfetch\(/, `${arquivo}: fetch direto (deveria usar buscarNaOrigemOficial)`);
    }
  }
});

// ------------------------------------- IBGE (API de dados), Localidades do Brasil 2022 e Siconfi
// Desde 01/12/2026 estes conectores tambem so fazem requisicoes pela origem oficial ja usada no codigo, com
// redirecionamentos conferidos (src/connectors/{ibge,localidades-ibge,siconfi}/origem-oficial.js). O Google Routes
// tem a regra propria (URL exata, chave so no cabecalho), testada mais abaixo.
const ORIGENS_IBGE_SICONFI = Object.freeze({
  'src/connectors/ibge': 'servicodados.ibge.gov.br',
  'src/connectors/localidades-ibge': 'geoftp.ibge.gov.br',
  'src/connectors/siconfi': 'apidatalake.tesouro.gov.br',
});

test('IBGE, Localidades e Siconfi: nenhum fetch direto; toda requisição passa pela origem oficial (host exato, redirect manual)', async () => {
  for (const [pasta, host] of Object.entries(ORIGENS_IBGE_SICONFI)) {
    assert.ok(Object.hasOwn(DESTINOS_PREVISTOS, host), `${host} é um destino previsto`);
    let temOrigem = false;
    for (const arquivo of await arquivos(pasta, ['.js'])) {
      const fonte = await readFile(path.join(RAIZ, arquivo), 'utf8');
      if (arquivo.endsWith('origem-oficial.js')) {
        temOrigem = true;
        assert.match(fonte, /fetchFn\(atual\.href, \{ \.\.\.extras, redirect: 'manual' \}\)/, `${arquivo}: redirect manual (e não sobrescrevível)`);
        assert.match(fonte, new RegExp(`export const HOST_OFICIAL = '${host.replace(/\./g, '\\.')}';`), `${arquivo}: host exato`);
        assert.match(fonte, /export const MAXIMO_DE_REDIRECIONAMENTOS = 3;/, `${arquivo}: no máximo 3 saltos`);
        assert.doesNotMatch(fonte, /from '\.\.\//, `${arquivo}: não importa outro conector`);
        continue;
      }
      // Nem o fetch global nem o fetch injetado (fetchFn) sao chamados direto: so via buscarNaOrigemOficial.
      assert.doesNotMatch(fonte, /\bfetch(Fn)?\(/, `${arquivo}: fetch direto (deveria usar buscarNaOrigemOficial)`);
    }
    assert.ok(temOrigem, `${pasta}: falta o origem-oficial.js`);
  }
});

test('em execução: redirecionamento de IBGE, Localidades ou Siconfi para fora não é seguido (nem para telemetria, nem para outra fonte prevista)', async () => {
  const { buscarMunicipioPorCodigo } = await import('../../src/connectors/ibge/localidades.js');
  const { buscarTransferenciasCorrentes } = await import('../../src/connectors/ibge/transferencias-correntes.js');
  const { buscarAnexoRgf } = await import('../../src/connectors/siconfi/rgf.js');
  const { obterLocalidades, limparCacheDeMemoria } = await import('../../src/connectors/localidades-ibge/index.js');
  const pastaDoCache = await mkdtemp(path.join(tmpdir(), 'sem-telemetria-redir-'));
  pastas.push(pastaDoCache);
  const tarefas = {
    'servicodados.ibge.gov.br': [
      () => buscarMunicipioPorCodigo('2313302'),
      () => buscarTransferenciasCorrentes('2313302'),
    ],
    'apidatalake.tesouro.gov.br': [
      () => buscarAnexoRgf({ idEnte: '2313302', noAnexo: 'RGF-Anexo 01', anExercicio: 2026, inPeriodicidade: 'Q', nrPeriodo: 2 }),
    ],
    'geoftp.ibge.gov.br': [() => { limparCacheDeMemoria(); return obterLocalidades({ pastaDoCache }); }],
  };
  for (const destino of [
    'https://telemetria.exemplo.com/coleta', // nao previsto: o guarda recusaria, mas o conector nem chega a pedir
    'https://www.tesourotransparente.gov.br/ckan/api/3/action/package_show', // previsto, mas de OUTRA fonte
    'http://servicodados.ibge.gov.br/api/v1/localidades/municipios', // http sem s
  ]) {
    for (const [host, lista] of Object.entries(tarefas)) {
      for (const tarefa of lista) {
        const guarda = instalarGuarda({ responder: () => new Response(null, { status: 302, headers: { location: destino } }) });
        try {
          const r = await tarefa().catch((e) => e);
          if (r && !(r instanceof Error)) assert.equal(r.status, 'indisponivel', `${host} -> ${destino}`);
        } finally {
          guarda.restaurar();
        }
        assert.deepEqual(guarda.recusadas, [], `${host} -> ${destino}: o conector recusou antes do fetch`);
        assert.deepEqual(guarda.hosts(), [host], `${host} -> ${destino}: só a origem do próprio conector foi chamada`);
        assert.equal(guarda.chamadas.length, 1, `${host} -> ${destino}: o redirecionamento não foi seguido`);
      }
    }
  }
});

test('em execução: metadados do CKAN com URL de download fora da origem oficial não geram requisição para fora', async () => {
  const ckanApontandoPara = (url, formato) => async () => new Response(JSON.stringify({
    success: true,
    result: { resources: [{ id: 'x', name: 'Relatório da situação dos municípios no CAUC CAPAG Municípios', format: formato, url, last_modified: '2026-11-06' }] },
  }), { status: 200, headers: { 'content-type': 'application/json' } });
  const { carregarContextoCauc } = await import('../../src/connectors/cauc/index.js');
  const { carregarContextoCapag } = await import('../../src/connectors/capag/index.js');
  for (const [url, formato, carregar] of [
    ['https://www.google-analytics.com/collect.csv', 'CSV', carregarContextoCauc],
    ['https://127.0.0.1/planilha.xlsx', 'XLSX', carregarContextoCapag],
  ]) {
    const guarda = instalarGuarda({ responder: ckanApontandoPara(url, formato) });
    try {
      await carregar().catch(() => {});
    } finally {
      guarda.restaurar();
    }
    assert.deepEqual(guarda.recusadas, [], `o conector recusou ${url} ANTES do fetch (o guarda nem chegou a ver)`);
    assert.ok(guarda.chamadas.every((u) => new URL(u).hostname === 'www.tesourotransparente.gov.br'), 'só a API oficial do CKAN');
  }
});

// ------------------------------------- Google Routes (URL exata; a chave so vai a URL validada)
// Desde 02/12/2026 a chamada ao Google tambem passa por origem-oficial.js: so https://routes.googleapis.com/directions/
// v2:computeRoutes (sem query), UMA unica requisicao por consulta e NENHUM redirecionamento seguido (qualquer 3xx e erro
// de mensagem fixa, sem ler o Location). A chave (cabecalho X-Goog-Api-Key) so sai nessa requisicao inicial: nunca vai a
// outro endereco, nem na URL, nem em erro ou log. Assim o uso do Google fica previsivel (1 requisicao = 1 consulta contada).
test('Google Routes: nenhum fetch direto; uma única requisição pela origem oficial (URL exata, redirect manual, sem seguir 3xx)', async () => {
  for (const arquivo of await arquivos('src/connectors/google-rotas', ['.js'])) {
    const fonte = await readFile(path.join(RAIZ, arquivo), 'utf8');
    if (arquivo.endsWith('origem-oficial.js')) {
      const codigo = fonte.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
      assert.match(codigo, /fetchFn\(alvo\.href, \{ method, headers, body, signal, redirect: 'manual' \}\)/, `${arquivo}: redirect manual (e não sobrescrevível)`);
      assert.equal([...codigo.matchAll(/\bfetchFn\(/g)].length, 1, `${arquivo}: exatamente uma chamada ao fetch (sem segunda requisição)`);
      assert.match(codigo, /export const HOST_OFICIAL = 'routes\.googleapis\.com';/, `${arquivo}: host exato`);
      assert.match(codigo, /export const CAMINHO_PERMITIDO = '\/directions\/v2:computeRoutes';/, `${arquivo}: caminho exato`);
      assert.doesNotMatch(codigo, /\bfor\s*\(|\bwhile\s*\(|MAXIMO_DE_REDIRECIONAMENTOS|location/i, `${arquivo}: sem laço de saltos e sem ler o Location`);
      assert.doesNotMatch(fonte, /from '\.\.\//, `${arquivo}: não importa outro conector`);
      continue;
    }
    assert.doesNotMatch(fonte, /\bfetch(Fn)?\(/, `${arquivo}: fetch direto (deveria usar enviarParaOrigemOficial)`);
  }
});

test('em execução: nenhum redirecionamento do Google é seguido (qualquer 3xx, qualquer destino) e a chave só chega ao endereço oficial, uma vez (simulado, chave falsa)', async () => {
  const { calcularDistancia } = await import('../../src/connectors/google-rotas/index.js');
  const CHAVE = 'CHAVE-FALSA-DE-TESTE-1234567890';
  const origem = { latitude: -6.0, longitude: -40.29 };
  const destinoDaRota = { latitude: -3.73, longitude: -38.52 };
  for (const destino of [
    'https://telemetria.exemplo.com/coleta', // nao previsto
    'https://servicodados.ibge.gov.br/api/v1/localidades/municipios', // previsto, mas de OUTRA fonte
    'http://routes.googleapis.com/directions/v2:computeRoutes', // http sem s
    'https://routes.googleapis.com/outro/caminho', // mesmo host, caminho diferente
    'https://127.0.0.1/directions/v2:computeRoutes', // local
    'https://routes.googleapis.com/directions/v2:computeRoutes', // ate a propria URL oficial: nao se segue
  ]) {
    for (const status of [301, 302, 303, 307, 308]) {
      const cabecalhosVistos = [];
      const guarda = instalarGuarda({ responder: (url, init) => { cabecalhosVistos.push({ host: url.hostname, init }); return new Response(null, { status, headers: { location: destino } }); } });
      let resultado;
      try {
        resultado = await calcularDistancia({ origem, destino: destinoDaRota, chave: CHAVE });
      } finally {
        guarda.restaurar();
      }
      assert.deepEqual(guarda.recusadas, [], `${status} ${destino}: o conector nem tentou o destino (o guarda nada recusou)`);
      assert.deepEqual(guarda.hosts(), ['routes.googleapis.com'], `${status} ${destino}: só o Google oficial foi chamado`);
      assert.equal(guarda.chamadas.length, 1, `${status} ${destino}: o redirecionamento não foi seguido (uma única requisição)`);
      assert.equal(guarda.chamadas[0], 'https://routes.googleapis.com/directions/v2:computeRoutes');
      assert.equal(cabecalhosVistos.length, 1);
      assert.equal(cabecalhosVistos[0].init.headers['X-Goog-Api-Key'], CHAVE, 'a chave vai no cabeçalho da requisição oficial');
      assert.equal(cabecalhosVistos[0].init.redirect, 'manual');
      assert.equal(resultado.status, 'indisponivel');
      assert.equal(resultado.codigo, 'REDIRECIONAMENTO_RECUSADO');
      assert.equal(JSON.stringify(resultado).includes(CHAVE), false, 'a chave não aparece no resultado');
      assert.ok(!guarda.chamadas.some((u) => u.includes(CHAVE)), 'a chave nunca vai na URL');
      assert.doesNotMatch(JSON.stringify(resultado), /telemetria|exemplo|127\.0\.0\.1|servicodados|outro\/caminho/, 'o destino (Location) não é repassado');
    }
  }
});
