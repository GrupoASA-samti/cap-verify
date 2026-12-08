// Versao do aplicativo no rodape da pagina. Testes sem rede e sem servidor (importar server.js iniciaria o
// servidor): a funcao de src/app/versao.js e executada, e o uso dela no servidor e na pagina e conferido no codigo.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { lerVersaoDoApp, inserirVersaoNaPagina, MARCADOR_DA_VERSAO } from '../../src/app/versao.js';

const ler = (relativo) => readFile(new URL(`../../${relativo}`, import.meta.url), 'utf8');

const pastas = [];
after(async () => { for (const p of pastas) await rm(p, { recursive: true, force: true }); });

async function arquivoCom(conteudo) {
  const pasta = await mkdtemp(path.join(tmpdir(), 'versao-'));
  pastas.push(pasta);
  const arquivo = path.join(pasta, 'package.json');
  await writeFile(arquivo, conteudo);
  return arquivo;
}

test('a versao vem do package.json do aplicativo', async () => {
  const pacote = JSON.parse(await ler('package.json'));
  assert.equal(lerVersaoDoApp(), pacote.version);
  assert.equal(lerVersaoDoApp(await arquivoCom('{"version":"1.2.3-teste.1"}')), '1.2.3-teste.1');
});

test('arquivo ausente ou invalido, ou versao com outro formato: nenhuma versao', async () => {
  assert.equal(lerVersaoDoApp(path.join(tmpdir(), 'nao-existe', 'package.json')), '');
  for (const conteudo of ['nao e json', '{}', '{"version":2}', '{"version":""}', '{"version":"0.2"}', '{"version":"<b>1.0.0</b>"}', '{"version":"1.0.0 <script>"}']) {
    assert.equal(lerVersaoDoApp(await arquivoCom(conteudo)), '', conteudo);
  }
});

test('a pagina recebe a versao no rodape; sem versao valida, nada aparece', async () => {
  const html = await ler('src/app/public/index.html');
  const pronta = inserirVersaoNaPagina(html, '9.8.7');
  assert.ok(!pronta.includes(MARCADOR_DA_VERSAO));
  const rodape = pronta.slice(pronta.indexOf('<footer'), pronta.indexOf('</footer>'));
  assert.ok(rodape.includes('<span class="versao-do-app">Versão 9.8.7</span>'));

  for (const versao of ['', 'abc', '1.0.0"><script>']) {
    const semVersao = inserirVersaoNaPagina(html, versao);
    assert.equal(semVersao, html.replace(MARCADOR_DA_VERSAO, ''), String(versao));
  }
});

test('o rodape tem um unico marcador, vale nas duas visualizacoes e nao ganha codigo nem horario', async () => {
  const html = await ler('src/app/public/index.html');
  assert.equal(html.split(MARCADOR_DA_VERSAO).length - 1, 1);
  const rodape = html.slice(html.indexOf('<footer'), html.indexOf('</footer>'));
  assert.ok(rodape.includes(MARCADOR_DA_VERSAO));
  assert.doesNotMatch(rodape, /so-detalhado|so-simplificado|hidden/);
  const css = await ler('src/app/public/estilo.css');
  assert.doesNotMatch(/\.versao-do-app \{([^}]*)\}/.exec(css)?.[1] ?? 'display: none', /display:\s*none/);
  // A versao e o unico conteudo acrescentado: o texto inserido nao traz codigo IBGE nem horario.
  const acrescentado = inserirVersaoNaPagina(MARCADOR_DA_VERSAO, '9.8.7');
  assert.equal(acrescentado, '<span class="versao-do-app">Versão 9.8.7</span>');
});

test('fonte unica: o numero nao e repetido na pagina, e o servidor usa a mesma leitura para a pagina e o Excel', async () => {
  const { version } = JSON.parse(await ler('package.json'));
  for (const arquivo of ['index.html', 'app.js', 'manual.js', 'rotas.js']) {
    assert.ok(!(await ler(`src/app/public/${arquivo}`)).includes(version), `${arquivo}: número da versão escrito à mão`);
  }
  const servidor = await ler('src/app/server.js');
  assert.match(servidor, /^const versaoDoApp = lerVersaoDoApp\(\);$/m);
  assert.match(servidor, /inserirVersaoNaPagina\(conteudo\.toString\('utf8'\), versaoDoApp\)/);
  assert.match(servidor, /montarPlanilhas\([^\n]*\{ versaoDoApp, manuais \}\)/);
  assert.doesNotMatch(servidor, /package\.json'/, 'só src/app/versao.js lê o package.json');
});

test('mostrar a versao nao cria rota nem pedido a mais', async () => {
  assert.doesNotMatch(await ler('src/app/server.js'), /\/api\/versao/);
  for (const arquivo of ['app.js', 'manual.js', 'rotas.js']) {
    assert.doesNotMatch(await ler(`src/app/public/${arquivo}`), /api\/versao|versao-do-app|versaoDoApp/, arquivo);
  }
  assert.doesNotMatch(await ler('src/app/versao.js'), /fetch\(|https?:\/\/|node:(http|https|net)/);
});
