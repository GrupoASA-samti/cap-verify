// Testes do leitor de .env (so nomes de chaves, nunca valores; nao sobrescreve o ambiente; lista fixa de chaves).
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { carregarEnv, CHAVES_ACEITAS } from '../../src/app/env.js';

const pastas = [];
afterEach(async () => { for (const p of pastas.splice(0)) await rm(p, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
async function arquivoCom(texto) {
  const pasta = await mkdtemp(path.join(tmpdir(), 'env-teste-'));
  pastas.push(pasta);
  const arquivo = path.join(pasta, '.env');
  await writeFile(arquivo, texto);
  return arquivo;
}

test('le so as chaves da lista fixa, ignora comentarios, linhas vazias e outras variaveis', async () => {
  const env = {};
  const arquivo = await arquivoCom(['# comentario', '', 'GOOGLE_ROTAS_ATIVO=sim', 'GOOGLE_MAPS_ROUTES_API_KEY = "abc-123_XYZ" # nota', 'PORT=9999', 'DADOS_DIR=/tmp/x', 'OUTRA=1'].join('\n'));
  const carregadas = carregarEnv({ arquivo, env });
  assert.deepEqual(carregadas.sort(), ['GOOGLE_MAPS_ROUTES_API_KEY', 'GOOGLE_ROTAS_ATIVO']);
  assert.equal(env.GOOGLE_ROTAS_ATIVO, 'sim');
  assert.equal(env.GOOGLE_MAPS_ROUTES_API_KEY, 'abc-123_XYZ');
  assert.equal(env.PORT, undefined, 'PORT nao vem do .env');
  assert.equal(env.DADOS_DIR, undefined);
  assert.equal(env.OUTRA, undefined);
  assert.deepEqual([...CHAVES_ACEITAS], [
    'GOOGLE_ROTAS_ATIVO', 'GOOGLE_MAPS_ROUTES_API_KEY',
    'GOOGLE_ROTAS_LIMITE_MENSAL', 'GOOGLE_ROTAS_INSTALACOES_ATIVAS', 'GOOGLE_ROTAS_COTA_POR_MINUTO', 'GOOGLE_ROTAS_COTA_DIARIA_INFORMADA', // limites por cliente (15/12/2026)
  ]);
});

test('o ambiente real tem prioridade: o .env nao sobrescreve variavel ja definida', async () => {
  const env = { GOOGLE_ROTAS_ATIVO: 'nao' };
  const arquivo = await arquivoCom('GOOGLE_ROTAS_ATIVO=sim\nGOOGLE_MAPS_ROUTES_API_KEY=chave-do-arquivo-123');
  const carregadas = carregarEnv({ arquivo, env });
  assert.equal(env.GOOGLE_ROTAS_ATIVO, 'nao');
  assert.deepEqual(carregadas, ['GOOGLE_MAPS_ROUTES_API_KEY']);
});

test('arquivo ausente, grande demais ou ilegivel: nao carrega nada e nao falha (recurso fica desligado)', async () => {
  const env = {};
  assert.deepEqual(carregarEnv({ arquivo: path.join(tmpdir(), 'nao-existe', '.env'), env }), []);
  const grande = await arquivoCom(`GOOGLE_ROTAS_ATIVO=sim\n${'# x\n'.repeat(10_000)}`);
  assert.deepEqual(carregarEnv({ arquivo: grande, env }), []);
  assert.deepEqual(env, {});
});

test('ENV_FILE (caminho absoluto) troca o arquivo; caminho relativo e ignorado', async () => {
  const arquivo = await arquivoCom('GOOGLE_ROTAS_ATIVO=sim');
  const env = { ENV_FILE: arquivo };
  assert.deepEqual(carregarEnv({ env }), ['GOOGLE_ROTAS_ATIVO']);
  assert.equal(env.GOOGLE_ROTAS_ATIVO, 'sim');
});

test('formatos: BOM, CRLF, aspas simples, sem espacos; linhas malformadas sao ignoradas', async () => {
  const env = {};
  const arquivo = await arquivoCom('﻿GOOGLE_ROTAS_ATIVO=nao\r\nGOOGLE_MAPS_ROUTES_API_KEY=\'k-1234567890\'\r\n=sem-nome\r\nminuscula=1\r\n');
  carregarEnv({ arquivo, env });
  assert.equal(env.GOOGLE_ROTAS_ATIVO, 'nao');
  assert.equal(env.GOOGLE_MAPS_ROUTES_API_KEY, 'k-1234567890');
});

test('nunca devolve valores: o retorno so tem nomes de chaves', async () => {
  const env = {};
  const arquivo = await arquivoCom('GOOGLE_MAPS_ROUTES_API_KEY=SEGREDO-DE-TESTE-1234567890');
  const carregadas = carregarEnv({ arquivo, env });
  assert.equal(JSON.stringify(carregadas).includes('SEGREDO'), false);
});
