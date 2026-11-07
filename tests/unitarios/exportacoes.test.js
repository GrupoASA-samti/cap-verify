// Testes da gravacao das exportacoes: nunca sobrescrever, nomes seguros e arquivos fora do Git. Usam uma pasta
// temporaria do sistema (nao tocam na pasta exportacoes/ do projeto).
import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, readFile, readdir, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  nomeBaseDoArquivo, salvarSemSobrescrever, caminhoSeguroDeExportacao, lerExportacao, pastaDasExportacoes,
  PASTA_PADRAO_DAS_EXPORTACOES, NOME_VALIDO,
} from '../../src/app/exportacoes.js';

let pasta;
beforeEach(async () => { pasta = await mkdtemp(path.join(tmpdir(), 'exportacoes-teste-')); });
afterEach(async () => { await rm(pasta, { recursive: true, force: true }); });

test('nome do arquivo: data e hora locais e identificador do lote', () => {
  const nome = nomeBaseDoArquivo('abc123def456', new Date(2026, 10, 7, 9, 5, 3));
  assert.equal(nome, 'consulta-prefeituras_2026-11-07_090503_lote-abc123def456');
  assert.ok(NOME_VALIDO.test(`${nome}.xlsx`));
});

test('nome do arquivo: identificador de lote invalido e recusado', () => {
  for (const ruim of ['../x', 'ABC', '', 'abc 123', 'abc/123', 'zzzzzzzz', 'a'.repeat(30)]) {
    assert.throws(() => nomeBaseDoArquivo(ruim), /invalido/, ruim);
  }
});

test('nunca sobrescreve: o mesmo nome vira _2, _3 e o arquivo original fica intacto', async () => {
  const base = 'consulta-prefeituras_2026-11-07_090503_lote-abc123def456';
  const a = await salvarSemSobrescrever(Buffer.from('conteudo A'), base, pasta);
  const b = await salvarSemSobrescrever(Buffer.from('conteudo B'), base, pasta);
  const c = await salvarSemSobrescrever(Buffer.from('conteudo C'), base, pasta);
  assert.deepEqual([a.nome, b.nome, c.nome], [`${base}.xlsx`, `${base}_2.xlsx`, `${base}_3.xlsx`]);
  assert.equal((await readFile(a.caminho)).toString(), 'conteudo A');
  assert.equal((await readFile(b.caminho)).toString(), 'conteudo B');
  assert.equal((await readFile(c.caminho)).toString(), 'conteudo C');
  assert.equal(a.bytes, 10);
  assert.equal((await readdir(pasta)).length, 3);
});

test('nunca sobrescreve nem um arquivo que ja estava la, criado por outra pessoa', async () => {
  const base = 'consulta-prefeituras_2026-11-07_090503_lote-abc123def456';
  await writeFile(path.join(pasta, `${base}.xlsx`), 'ARQUIVO ANTIGO QUE NAO PODE SER PERDIDO');
  const novo = await salvarSemSobrescrever(Buffer.from('novo'), base, pasta);
  assert.equal(novo.nome, `${base}_2.xlsx`);
  assert.equal((await readFile(path.join(pasta, `${base}.xlsx`), 'utf8')), 'ARQUIVO ANTIGO QUE NAO PODE SER PERDIDO');
});

test('exportacoes simultaneas no mesmo segundo geram arquivos distintos', async () => {
  const base = 'consulta-prefeituras_2026-11-07_090503_lote-abc123def456';
  const resultados = await Promise.all(Array.from({ length: 8 }, (_, i) => salvarSemSobrescrever(Buffer.from(`c${i}`), base, pasta)));
  assert.equal(new Set(resultados.map((r) => r.nome)).size, 8);
  const conteudos = await Promise.all(resultados.map((r) => readFile(r.caminho, 'utf8')));
  assert.equal(new Set(conteudos).size, 8, 'nenhum arquivo foi sobrescrito por outro');
});

test('cria a pasta se ela nao existir', async () => {
  const subpasta = path.join(pasta, 'ainda', 'nao-existe');
  const r = await salvarSemSobrescrever(Buffer.from('x'), 'consulta-prefeituras_x_lote-abc123def456', subpasta);
  assert.equal((await readFile(r.caminho, 'utf8')), 'x');
});

test('download: so aceita nomes no padrao estrito, dentro da pasta', async () => {
  await writeFile(path.join(pasta, 'exportacao-valida.xlsx'), 'ok');
  await writeFile(path.join(pasta, 'nota.txt'), 'texto');
  await mkdir(path.join(pasta, 'pasta.xlsx'));
  assert.ok(await caminhoSeguroDeExportacao('exportacao-valida.xlsx', pasta));
  assert.equal((await lerExportacao('exportacao-valida.xlsx', pasta)).toString(), 'ok');
  for (const ruim of [
    '../package.json', '..\\package.json', '../exportacao-valida.xlsx', '/etc/passwd', 'C:\\Windows\\win.ini', 'a/b.xlsx', 'a\\b.xlsx',
    'nota.txt', 'exportacao-valida.XLSX.exe', 'exportacao-valida.xlsx ', '.xlsx', '..xlsx', '%2e%2e%2fpackage.json', 'x'.repeat(200) + '.xlsx',
    'pasta.xlsx', 'nao-existe.xlsx', '', null, undefined, 42, { toString: () => 'exportacao-valida.xlsx' },
  ]) {
    assert.equal(await caminhoSeguroDeExportacao(ruim, pasta), null, `deveria recusar: ${JSON.stringify(ruim)}`);
  }
  assert.equal(await lerExportacao('../package.json', pasta), null);
});

test('EXPORT_DIR so vale se for um caminho absoluto; senao usa a pasta padrao do projeto', () => {
  const original = process.env.EXPORT_DIR;
  try {
    process.env.EXPORT_DIR = 'relativo/outra';
    assert.equal(pastaDasExportacoes(), PASTA_PADRAO_DAS_EXPORTACOES);
    process.env.EXPORT_DIR = pasta;
    assert.equal(pastaDasExportacoes(), pasta);
    delete process.env.EXPORT_DIR;
    assert.equal(pastaDasExportacoes(), PASTA_PADRAO_DAS_EXPORTACOES);
    assert.equal(path.basename(PASTA_PADRAO_DAS_EXPORTACOES), 'exportacoes');
  } finally {
    if (original === undefined) delete process.env.EXPORT_DIR;
    else process.env.EXPORT_DIR = original;
  }
});

test('Git ignora a pasta exportacoes/ e qualquer .xlsx, mas nao o codigo', (t) => {
  const git = (...args) => spawnSync('git', args, { cwd: path.resolve(PASTA_PADRAO_DAS_EXPORTACOES, '..'), encoding: 'utf8' });
  if (git('--version').error) return t.skip('git nao encontrado neste computador');
  assert.equal(git('check-ignore', '-q', 'exportacoes/consulta.xlsx').status, 0, 'exportacoes/ ignorada');
  assert.equal(git('check-ignore', '-q', 'exportacoes/qualquer-coisa.txt').status, 0, 'a pasta inteira e ignorada');
  assert.equal(git('check-ignore', '-q', 'planilha-solta.xlsx').status, 0, '*.xlsx em qualquer lugar e ignorado');
  assert.equal(git('check-ignore', '-q', 'docs/outra/pasta/arquivo.xlsx').status, 0);
  assert.equal(git('check-ignore', '-q', 'src/app/exportar-excel.js').status, 1, 'o codigo NAO e ignorado');
  assert.equal(git('check-ignore', '-q', 'docs/app-web-etapa-04.md').status, 1, 'a documentacao NAO e ignorada');
});
