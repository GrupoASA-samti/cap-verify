// Kit LGPD, Fase 4, decisao 1: aviso de exportacoes do Excel com MAIS de 90 dias. So informativo.
// Tudo numa pasta temporaria: a pasta real exportacoes/ nunca e lida nem alterada.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile, utimes, stat, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { listarExportacoes, PRAZO_DE_AVISO_DAS_EXPORTACOES_EM_DIAS } from '../../src/app/exportacoes.js';

const DIA = 24 * 60 * 60 * 1000;
const AGORA = new Date('2026-11-30T12:00:00.000Z');
const pastas = [];
after(async () => { for (const p of pastas) await rm(p, { recursive: true, force: true }); });

async function pastaComArquivos(arquivos) {
  const pasta = await mkdtemp(path.join(tmpdir(), 'exportacoes-antigas-'));
  pastas.push(pasta);
  for (const [nome, idadeMs] of Object.entries(arquivos)) {
    const caminho = path.join(pasta, nome);
    await writeFile(caminho, `conteudo de teste de ${nome}`);
    const quando = new Date(AGORA.getTime() - idadeMs);
    await utimes(caminho, quando, quando);
    assert.equal((await stat(caminho)).mtimeMs, quando.getTime(), `data do arquivo de teste ${nome} gravada com precisão`);
  }
  return pasta;
}

const ARQUIVOS = {
  'consulta-prefeituras_2026-11-29_120000_lote-aaaaaa.xlsx': 1 * DIA, // recente
  'consulta-prefeituras_2026-09-01_120000_lote-bbbbbb.xlsx': 90 * DIA, // EXATAMENTE 90 dias: ainda no prazo
  'consulta-prefeituras_2026-09-01_115959_lote-cccccc.xlsx': 90 * DIA + 1000, // 90 dias e 1 segundo: antiga
  'consulta-prefeituras_2026-05-14_120000_lote-dddddd.xlsx': 200 * DIA, // bem antiga
};

test('prazo do aviso: 90 dias', () => {
  assert.equal(PRAZO_DE_AVISO_DAS_EXPORTACOES_EM_DIAS, 90);
});

test('marca só as exportações com MAIS de 90 dias; exatamente 90 dias ainda está no prazo', async () => {
  const pasta = await pastaComArquivos(ARQUIVOS);
  const r = await listarExportacoes(pasta, { agora: AGORA });
  assert.equal(r.prazoEmDias, 90);
  assert.equal(r.total, 4);
  assert.equal(r.antigas, 2);
  const porNome = Object.fromEntries(r.arquivos.map((a) => [a.nome, a]));
  assert.equal(porNome['consulta-prefeituras_2026-11-29_120000_lote-aaaaaa.xlsx'].antiga, false, 'recente');
  assert.equal(porNome['consulta-prefeituras_2026-09-01_120000_lote-bbbbbb.xlsx'].antiga, false, 'exatamente 90 dias');
  assert.equal(porNome['consulta-prefeituras_2026-09-01_115959_lote-cccccc.xlsx'].antiga, true, '90 dias e 1 segundo');
  assert.equal(porNome['consulta-prefeituras_2026-05-14_120000_lote-dddddd.xlsx'].antiga, true, '200 dias');
  assert.deepEqual(r.arquivos.map((a) => a.idadeEmDias), [200, 90, 90, 1], 'da mais antiga para a mais recente');
  assert.equal(porNome['consulta-prefeituras_2026-05-14_120000_lote-dddddd.xlsx'].modificadoEm, new Date(AGORA.getTime() - 200 * DIA).toISOString());
});

test('só metadados: nome, tipo, data, idade e marcação (nada do conteúdo, nem tamanho)', async () => {
  const pasta = await pastaComArquivos(ARQUIVOS);
  const r = await listarExportacoes(pasta, { agora: AGORA });
  for (const a of r.arquivos) assert.deepEqual(Object.keys(a).sort(), ['antiga', 'idadeEmDias', 'modificadoEm', 'nome', 'tipo']);
  assert.ok(r.arquivos.every((a) => a.tipo === 'planilha'));
  assert.doesNotMatch(JSON.stringify(r), /conteudo de teste/);
});

test('ignora o que não é exportação: outros arquivos, nomes fora do padrão e pastas', async () => {
  const pasta = await pastaComArquivos({
    ...ARQUIVOS,
    'anotacoes.txt': 400 * DIA,
    'nome com espaco.xlsx': 400 * DIA,
    '~$consulta-prefeituras.xlsx': 400 * DIA,
  });
  await mkdir(path.join(pasta, 'subpasta.xlsx'));
  const r = await listarExportacoes(pasta, { agora: AGORA });
  assert.equal(r.total, 4);
  assert.deepEqual(r.arquivos.map((a) => a.nome).sort(), Object.keys(ARQUIVOS).sort());
});

// Kit LGPD, Fase 5 (versao inicial): os relatorios da busca de dados pessoais (JSON) tambem entram no aviso, so por nome e data.
const RELATORIOS = {
  'busca-dados-pessoais_2026-11-29_120000.json': 1 * DIA,
  'busca-dados-pessoais_2026-05-14_120000_2.json': 200 * DIA,
};

test('identifica os relatórios de busca de dados pessoais pelo nome e conta junto das planilhas, sem abrir o conteúdo', async () => {
  const pasta = await pastaComArquivos({ ...ARQUIVOS, ...RELATORIOS });
  const r = await listarExportacoes(pasta, { agora: AGORA });
  assert.equal(r.total, 6);
  assert.equal(r.antigas, 3, '2 planilhas e 1 relatório com mais de 90 dias');
  const porNome = Object.fromEntries(r.arquivos.map((a) => [a.nome, a]));
  assert.equal(porNome['busca-dados-pessoais_2026-11-29_120000.json'].tipo, 'relatorio-de-busca');
  assert.equal(porNome['busca-dados-pessoais_2026-11-29_120000.json'].antiga, false);
  assert.equal(porNome['busca-dados-pessoais_2026-05-14_120000_2.json'].tipo, 'relatorio-de-busca');
  assert.equal(porNome['busca-dados-pessoais_2026-05-14_120000_2.json'].antiga, true);
  assert.equal(porNome['consulta-prefeituras_2026-11-29_120000_lote-aaaaaa.xlsx'].tipo, 'planilha');
  for (const a of r.arquivos) assert.deepEqual(Object.keys(a).sort(), ['antiga', 'idadeEmDias', 'modificadoEm', 'nome', 'tipo']);
  assert.doesNotMatch(JSON.stringify(r), /conteudo de teste/);
});

test('só reconhece o padrão exato do relatório; outros .json e nomes parecidos ficam de fora', async () => {
  const pasta = await pastaComArquivos({
    ...RELATORIOS,
    'busca-dados-pessoais.json': 400 * DIA,
    'busca-dados-pessoais_2026-11-29_120000.txt': 400 * DIA,
    'busca-dados-pessoais_2026-11-29_12000.json': 400 * DIA,
    'busca-dados-pessoais_2026-11-29_120000_x.json': 400 * DIA,
    'outro.json': 400 * DIA,
  });
  await mkdir(path.join(pasta, 'busca-dados-pessoais_2026-11-29_130000.json'));
  const r = await listarExportacoes(pasta, { agora: AGORA });
  assert.deepEqual(r.arquivos.map((a) => a.nome).sort(), Object.keys(RELATORIOS).sort());
});

test('o relatório não tem download: o nome de relatório não passa na validação do download de planilhas', async () => {
  const { NOME_VALIDO, NOME_DE_RELATORIO_VALIDO, caminhoSeguroDeExportacao } = await import('../../src/app/exportacoes.js');
  const pasta = await pastaComArquivos(RELATORIOS);
  assert.equal(NOME_VALIDO.test('busca-dados-pessoais_2026-11-29_120000.json'), false);
  assert.equal(NOME_DE_RELATORIO_VALIDO.test('busca-dados-pessoais_2026-11-29_120000.json'), true);
  assert.equal(await caminhoSeguroDeExportacao('busca-dados-pessoais_2026-11-29_120000.json', pasta), null);
});

test('pasta inexistente: lista vazia, sem erro e sem criar a pasta', async () => {
  const base = await mkdtemp(path.join(tmpdir(), 'exportacoes-antigas-'));
  pastas.push(base);
  const pasta = path.join(base, 'nao-existe');
  assert.deepEqual(await listarExportacoes(pasta, { agora: AGORA }), { prazoEmDias: 90, total: 0, antigas: 0, arquivos: [] });
  assert.deepEqual(await readdir(base), []);
});

test('listar não altera nada: mesmos arquivos, mesmo conteúdo e mesmas datas', async () => {
  const pasta = await pastaComArquivos(ARQUIVOS);
  const antes = {};
  for (const nome of await readdir(pasta)) antes[nome] = { bytes: await readFile(path.join(pasta, nome), 'utf8'), mtimeMs: (await stat(path.join(pasta, nome))).mtimeMs };
  await listarExportacoes(pasta, { agora: AGORA });
  await listarExportacoes(pasta, { agora: AGORA });
  const depois = {};
  for (const nome of await readdir(pasta)) depois[nome] = { bytes: await readFile(path.join(pasta, nome), 'utf8'), mtimeMs: (await stat(path.join(pasta, nome))).mtimeMs };
  assert.deepEqual(depois, antes);
});

test('o código não abre o conteúdo dos arquivos nem tem caminho para apagar exportações', async () => {
  const fonte = await readFile(new URL('../../src/app/exportacoes.js', import.meta.url), 'utf8');
  const listar = /export async function listarExportacoes[\s\S]*?\n\}/.exec(fonte)?.[0] ?? '';
  assert.ok(listar, 'função encontrada');
  assert.doesNotMatch(listar, /readFile|open\(|createReadStream|read-excel|write-excel/, 'só readdir e stat');
  assert.doesNotMatch(fonte, /\b(rm|unlink|rmdir|rename)\(|\b(rm|unlink|rmdir|rename),/, 'exportacoes.js não apaga nem move arquivos');

  const servidor = await readFile(new URL('../../src/app/server.js', import.meta.url), 'utf8');
  assert.match(servidor, /if \(url\.pathname === '\/api\/exportacoes'\) \{\s*return responderJson\(res, 200, await listarExportacoes\(\)\);/);
  assert.doesNotMatch(servidor, /DELETE/, 'nenhuma rota DELETE');

  const app = await readFile(new URL('../../src/app/public/app.js', import.meta.url), 'utf8');
  const aviso = /async function verificarExportacoesAntigas\(\) \{[\s\S]*?\n\}/.exec(app)?.[0] ?? '';
  assert.ok(aviso, 'aviso na tela');
  assert.match(aviso, /fetch\('\/api\/exportacoes'\)/, 'só lê a lista (GET)');
  assert.doesNotMatch(aviso, /'button'|method:|DELETE|apagar\(|excluir\(/, 'sem botão nem ação de apagar');
  assert.match(aviso, /O aplicativo não apaga nada sozinho e ainda não oferece exclusão/);
  assert.match(app, /^verificarExportacoesAntigas\(\);/m, 'verifica ao abrir a página');
  const html = await readFile(new URL('../../src/app/public/index.html', import.meta.url), 'utf8');
  assert.match(html, /<div id="exportacoes-antigas" role="status" aria-live="polite"><\/div>/);
});
