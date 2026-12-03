// Varreduras de SEGURANCA da etapa de rotas pelo Google (so na tela): chave fora do repositorio e do navegador,
// nada de armazenamento no navegador, atribuicao, sem mapa, isolamento dos conectores e dependencias inalteradas.
// So le arquivos do projeto; nenhuma rede.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir, stat } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ler = (relativo) => readFile(path.join(RAIZ, relativo), 'utf8');
const semComentarios = (js) => js.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

async function arquivosDoProjeto() {
  const git = spawnSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: RAIZ, encoding: 'utf8' });
  if (git.status === 0 && git.stdout.trim()) return git.stdout.split('\n').map((l) => l.trim()).filter(Boolean);
  const saida = [];
  const ignorar = new Set(['node_modules', '.git', 'backups', 'cache', 'exportacoes', 'dados']);
  const andar = async (pasta) => {
    for (const nome of await readdir(path.join(RAIZ, pasta))) {
      if (ignorar.has(nome)) continue;
      const relativo = path.join(pasta, nome);
      if ((await stat(path.join(RAIZ, relativo))).isDirectory()) await andar(relativo);
      else saida.push(relativo.replaceAll('\\', '/'));
    }
  };
  await andar('');
  return saida;
}

test('nenhuma chave de API do Google (formato AIza...) em nenhum arquivo versionavel do projeto', async () => {
  const arquivos = (await arquivosDoProjeto()).filter((f) => !/\.(xlsx|zip|png|jpg|ico|pdf)$/i.test(f));
  assert.ok(arquivos.length > 50);
  for (const f of arquivos) {
    let texto;
    try { texto = await ler(f); } catch { continue; }
    assert.doesNotMatch(texto, /AIza[0-9A-Za-z_-]{35}/, `${f} parece conter uma chave do Google`);
  }
});

test('o .env nunca e versionado (.gitignore) e o modelo .env.example nao traz valor de chave e deixa o recurso desligado', async () => {
  const gitignore = await ler('.gitignore');
  assert.match(gitignore, /^\.env$/m);
  assert.match(gitignore, /^\.env\.\*$/m);
  assert.match(gitignore, /^!\.env\.example$/m);
  assert.match(gitignore, /^dados\/$/m);
  const exemplo = await ler('.env.example');
  const linhas = exemplo.split('\n').filter((l) => l.trim() && !l.startsWith('#'));
  assert.deepEqual(linhas, ['GOOGLE_ROTAS_ATIVO=nao', 'GOOGLE_MAPS_ROUTES_API_KEY=']);
  const git = spawnSync('git', ['ls-files', '.env'], { cwd: RAIZ, encoding: 'utf8' });
  if (git.status === 0) assert.equal(git.stdout.trim(), '', '.env nao pode estar versionado');
});

test('a chave nunca vai para o navegador: nenhum arquivo publico a menciona, e o servidor a apaga do ambiente depois de ler', async () => {
  for (const arquivo of ['index.html', 'app.js', 'manual.js', 'rotas.js', 'estilo.css']) {
    const texto = await ler(`src/app/public/${arquivo}`);
    assert.doesNotMatch(texto, /GOOGLE_MAPS_ROUTES_API_KEY|X-Goog-Api-Key|AIza|api[_-]?key/i, arquivo);
  }
  const servidor = semComentarios(await ler('src/app/server.js'));
  assert.match(servidor, /delete process\.env\.GOOGLE_MAPS_ROUTES_API_KEY/);
  assert.match(servidor, /recursoLigado\(process\.env\.GOOGLE_ROTAS_ATIVO\)/);
  assert.doesNotMatch(servidor, /console\.[a-z]+\([^)]*chaveDoGoogle/, 'a chave nunca e registrada');
});

test('o painel de rotas nao usa NENHUM armazenamento do navegador (localStorage, sessionStorage, IndexedDB, cache, cookie)', async () => {
  const rotas = semComentarios(await ler('src/app/public/rotas.js'));
  assert.doesNotMatch(rotas, /localStorage|sessionStorage|indexedDB|caches\.|document\.cookie|navigator\.storage|serviceWorker|BroadcastChannel|postMessage|history\.(push|replace)State|location\.(hash|search)\s*=/);
  assert.doesNotMatch(rotas, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/);
  assert.doesNotMatch(rotas, /fetch\(\s*['"`]https?:/, 'o navegador nunca fala com o Google: so com o servidor local');
  // Os resultados vivem so em uma estrutura da pagina:
  assert.match(rotas, /const resultadosRotas = new Map\(\)/);
  // E nenhum outro arquivo publico toca nesses resultados nem os grava:
  for (const arquivo of ['app.js', 'manual.js']) {
    const texto = semComentarios(await ler(`src/app/public/${arquivo}`));
    assert.doesNotMatch(texto, /resultadosRotas|distanciaKm/, arquivo);
  }
  const app = semComentarios(await ler('src/app/public/app.js'));
  const gravacoes = [...app.matchAll(/localStorage\.setItem\(([^,]+),/g)].map((m) => m[1].trim());
  assert.deepEqual(gravacoes, [], 'o app nao grava nada no navegador (a selecao vai para o servidor local)');
});

test('atribuicao "Google Maps": texto com translate="no", nos tres lugares do painel, com o estilo exigido pelo Google', async () => {
  const html = await ler('src/app/public/index.html');
  const painel = html.slice(html.indexOf('id="rotas-painel"'), html.indexOf('id="manual-painel"'));
  const atribuicoes = [...painel.matchAll(/<span class="GMP-attribution" translate="no">Google Maps<\/span>/g)];
  assert.ok(atribuicoes.length >= 3, 'cabecalho do painel, texto de apresentacao e coluna da distancia');
  assert.match(painel, /<th>Distância de carro <span class="GMP-attribution" translate="no">Google Maps<\/span><\/th>/);
  assert.match(painel, /Termos Adicionais do Google Maps\/Google Earth/);
  assert.match(painel, /href="https:\/\/maps\.google\.com\/help\/terms_maps\/"/);
  assert.match(painel, /href="https:\/\/policies\.google\.com\/privacy"/);
  assert.match(painel, /não necessariamente o endereço da prefeitura/);
  assert.match(painel, /pode variar/);
  assert.match(painel, /não é salvo nem exportado/);
  const css = await ler('src/app/public/estilo.css');
  const regra = /\.GMP-attribution\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
  assert.match(regra, /font-family:\s*Roboto,\s*Sans-Serif/);
  assert.match(regra, /font-weight:\s*400/);
  assert.match(regra, /font-style:\s*normal/);
  assert.match(regra, /letter-spacing:\s*normal/);
  assert.match(regra, /white-space:\s*nowrap/);
  assert.match(regra, /color:\s*#5e5e5e/i);
  assert.match(css, /prefers-color-scheme: dark[\s\S]*GMP-attribution\s*\{\s*color:\s*#ffffff/i);
  assert.doesNotMatch(css, /@import|fonts\.googleapis/, 'a CSP nao permite carregar fontes externas');
  const rotasJs = await ler('src/app/public/rotas.js');
  assert.doesNotMatch(rotasJs, /Google Maps['"`]\s*\.toUpperCase|toLowerCase\(\)[^;]*Google Maps/);
});

test('SEM MAPA: nenhum arquivo publico carrega mapa, iframe, canvas, tiles ou bibliotecas de mapa', async () => {
  for (const arquivo of ['index.html', 'app.js', 'manual.js', 'rotas.js', 'estilo.css']) {
    const texto = await ler(`src/app/public/${arquivo}`);
    assert.doesNotMatch(texto, /<iframe|<canvas|<embed|<object|maps\.googleapis\.com\/maps\/api\/js|leaflet|openlayers|mapbox|openstreetmap|tile\.|polyline|google\.maps/i, arquivo);
  }
  const csp = await ler('src/app/server.js');
  assert.match(csp, /connect-src 'self'/);
  assert.doesNotMatch(csp, /googleapis\.com|gstatic\.com|google\.com/, 'a CSP nao libera nenhum dominio do Google no navegador');
});

test('isolamento: conectores nao importam uns aos outros; lote, consolidar e Excel nao conhecem o Google', async () => {
  const conectores = { 'google-rotas': ['index.js', 'origem-oficial.js'], 'localidades-ibge': ['index.js', 'localidades.js', 'zip.js', 'shapefile.js', 'capitais.js'] };
  for (const [pasta, arquivos] of Object.entries(conectores)) {
    for (const arquivo of arquivos) {
      const fonte = semComentarios(await ler(`src/connectors/${pasta}/${arquivo}`));
      const imports = [...fonte.matchAll(/from '([^']+)'/g)].map((m) => m[1]);
      for (const i of imports) assert.ok(i.startsWith('node:') || i.startsWith('./'), `${pasta}/${arquivo} importa "${i}"`);
    }
  }
  for (const outro of ['ibge', 'siconfi', 'capag', 'cauc']) {
    for (const arquivo of await readdir(path.join(RAIZ, 'src', 'connectors', outro))) {
      if (!arquivo.endsWith('.js')) continue;
      const fonte = await ler(`src/connectors/${outro}/${arquivo}`);
      assert.doesNotMatch(fonte, /google-rotas|localidades-ibge/, `${outro}/${arquivo}`);
    }
  }
  for (const arquivo of ['lote.js', 'consolidar.js', 'exportar-excel.js', 'exportacoes.js', 'cache-fontes.js']) {
    const fonte = await ler(`src/app/${arquivo}`);
    assert.doesNotMatch(fonte, /rotas-google|google-rotas|calcularDistancia|distanceMeters|distanciaKm|X-Goog/, arquivo);
  }
});

test('os modulos de rotas do Google nao registram nada em log e nao guardam resultado', async () => {
  for (const arquivo of ['src/app/rotas-google.js', 'src/app/rotas-contador.js', 'src/app/env.js', 'src/connectors/google-rotas/index.js', 'src/connectors/google-rotas/origem-oficial.js', 'src/connectors/localidades-ibge/index.js']) {
    const fonte = semComentarios(await ler(arquivo));
    assert.doesNotMatch(fonte, /console\./, arquivo);
  }
  // O servidor so imprime mensagens fixas sobre o recurso.
  const servidor = await ler('src/app/server.js');
  const linhas = servidor.split('\n').filter((l) => /\[rotas google\]/.test(l));
  assert.ok(linhas.length >= 3);
  for (const l of linhas) assert.doesNotMatch(l, /chave|resultado|distancia|\$\{r\.|\$\{resultado/i);
});

test('nenhuma dependencia nova foi instalada nesta etapa', async () => {
  const pacote = JSON.parse(await ler('package.json'));
  assert.deepEqual(Object.keys(pacote.dependencies).sort(), ['read-excel-file', 'write-excel-file']);
  assert.equal(pacote.dependencies['write-excel-file'], '4.1.1');
  assert.equal(pacote.engines.node, '>=18.0.0', 'o requisito do Node nao foi elevado');
  assert.equal(pacote.devDependencies, undefined);
  assert.equal(pacote.scripts['rotas:iniciar-contador'], 'node exemplos/inicializar-contador-rotas.js');
});

test('o codigo novo roda em Node 18: nada de node:sqlite, process.loadEnvFile, zlib.crc32 nem outras APIs novas', async () => {
  for (const arquivo of ['src/app/env.js', 'src/app/rotas-google.js', 'src/app/rotas-contador.js', 'src/connectors/google-rotas/index.js', 'src/connectors/google-rotas/origem-oficial.js']) {
    const fonte = semComentarios(await ler(arquivo));
    assert.doesNotMatch(fonte, /node:sqlite|loadEnvFile|crc32\(|\.toSorted|\.toReversed|Object\.groupBy|Array\.fromAsync|structuredClone\(/, arquivo);
  }
  for (const arquivo of await readdir(path.join(RAIZ, 'src', 'connectors', 'localidades-ibge'))) {
    const fonte = semComentarios(await ler(`src/connectors/localidades-ibge/${arquivo}`));
    assert.doesNotMatch(fonte, /node:sqlite|loadEnvFile|zlib\.crc32|\.toSorted|Object\.groupBy/, arquivo);
  }
});
