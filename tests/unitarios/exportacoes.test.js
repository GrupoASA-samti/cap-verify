// Pasta exportacoes/: o aplicativo nao gera mais planilhas; ela segue com os arquivos antigos e os relatorios de busca de
// dados pessoais, fora do Git. Nada aqui grava na pasta exportacoes/ do projeto.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pastaDasExportacoes, PASTA_PADRAO_DAS_EXPORTACOES } from '../../src/app/exportacoes.js';

test('EXPORT_DIR so vale se for um caminho absoluto; senao usa a pasta padrao do projeto', () => {
  const original = process.env.EXPORT_DIR;
  try {
    process.env.EXPORT_DIR = 'relativo/outra';
    assert.equal(pastaDasExportacoes(), PASTA_PADRAO_DAS_EXPORTACOES);
    const absoluta = path.join(tmpdir(), 'exportacoes-teste');
    process.env.EXPORT_DIR = absoluta;
    assert.equal(pastaDasExportacoes(), absoluta);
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
  assert.equal(git('check-ignore', '-q', 'src/app/exportacoes.js').status, 1, 'o codigo NAO e ignorado');
  assert.equal(git('check-ignore', '-q', 'docs/app-web-etapa-04.md').status, 1, 'a documentacao NAO e ignorada');
});
