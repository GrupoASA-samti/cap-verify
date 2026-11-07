// Teste COM REDE do fluxo completo: servidor real (porta 3099, pasta de exportacao temporaria), lote de 2 municipios
// reais, exportacao, download e leitura do arquivo. Nao roda em `npm test`; rode com `npm.cmd run test:rede`.
// Faz poucas requisicoes: 2 municipios e um download de cada arquivo nacional.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import readExcelFile from 'read-excel-file/node';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PORTA = 3099;
const BASE = `http://127.0.0.1:${PORTA}`;
let servidor;
let pastaTemporaria;

const json = { 'Content-Type': 'application/json' };
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

before(async () => {
  pastaTemporaria = await mkdtemp(path.join(tmpdir(), 'exportacoes-rede-'));
  servidor = spawn(process.execPath, ['src/app/server.js'], { cwd: RAIZ, env: { ...process.env, PORT: String(PORTA), EXPORT_DIR: pastaTemporaria } });
  await new Promise((resolver, rejeitar) => {
    const limite = setTimeout(() => rejeitar(new Error('o servidor nao iniciou em 20 s')), 20_000);
    servidor.stdout.on('data', (d) => { if (String(d).includes('Aplicação local')) { clearTimeout(limite); resolver(); } });
    servidor.on('error', rejeitar);
  });
});

after(async () => {
  servidor?.kill();
  await rm(pastaTemporaria, { recursive: true, force: true });
});

async function aguardarFim(id, ms = 240_000) {
  const limite = Date.now() + ms;
  for (;;) {
    const lote = await (await fetch(`${BASE}/api/lotes/${id}`)).json();
    if (lote.estado !== 'em-andamento') return lote;
    if (Date.now() > limite) throw new Error('lote nao terminou a tempo');
    await esperar(1000);
  }
}

test('lote real de 2 municipios, exportacao, download e leitura do arquivo', { timeout: 300_000 }, async () => {
  // 1) cria o lote
  const criacao = await fetch(`${BASE}/api/lotes`, { method: 'POST', headers: json, body: JSON.stringify({ codigos: ['2313302', '5101837'] }) });
  assert.equal(criacao.status, 202);
  const { id } = await criacao.json();

  // 2) enquanto roda, exportar e recusado (409)
  const cedo = await fetch(`${BASE}/api/lotes/${id}/exportar`, { method: 'POST', headers: json, body: '{}' });
  assert.equal(cedo.status, 409);
  assert.match((await cedo.json()).erro, /Aguarde o lote terminar/);

  const fim = await aguardarFim(id);
  assert.equal(fim.estado, 'concluido');
  assert.deepEqual(fim.itens.map((i) => i.estado), ['concluido', 'concluido']);

  // 3) exporta
  const resposta = await fetch(`${BASE}/api/lotes/${id}/exportar`, { method: 'POST', headers: json, body: '{}' });
  assert.equal(resposta.status, 201);
  const exportacao = await resposta.json();
  assert.match(exportacao.arquivo, new RegExp(`^consulta-prefeituras_\\d{4}-\\d{2}-\\d{2}_\\d{6}_lote-${id}\\.xlsx$`));
  assert.ok(exportacao.bytes > 3000);
  assert.deepEqual(Object.keys(exportacao.linhasPorAba).sort(), ['CAUC itens', 'Detalhes', 'Fontes e notas', 'Resumo', 'Rotas (pendente)', 'Transferegov (manual)']);

  // 4) o arquivo foi gravado so na pasta de exportacao e a segunda exportacao NAO sobrescreve a primeira
  const segunda = await (await fetch(`${BASE}/api/lotes/${id}/exportar`, { method: 'POST', headers: json, body: '{}' })).json();
  assert.notEqual(segunda.arquivo, exportacao.arquivo);
  const noDisco = (await readdir(pastaTemporaria)).sort();
  assert.deepEqual(noDisco, [exportacao.arquivo, segunda.arquivo].sort());

  // 5) download: os bytes recebidos sao os do arquivo gravado
  const baixado = await fetch(`${BASE}${exportacao.download}`);
  assert.equal(baixado.status, 200);
  assert.match(baixado.headers.get('content-type'), /spreadsheetml\.sheet/);
  assert.match(baixado.headers.get('content-disposition'), /attachment; filename="consulta-prefeituras_/);
  const bytes = Buffer.from(await baixado.arrayBuffer());
  assert.deepEqual(bytes, await readFile(path.join(pastaTemporaria, exportacao.arquivo)));

  // 6) leitura do arquivo: dados reais, fontes separadas, pendencias vazias
  const abas = Object.fromEntries((await readExcelFile(bytes)).map((a) => [a.sheet, a.data]));
  const resumo = abas.Resumo;
  const col = (t) => resumo[0].indexOf(t);
  assert.equal(resumo.length, 3);
  const taua = resumo.find((l) => l[0] === '2313302');
  const boa = resumo.find((l) => l[0] === '5101837');
  assert.equal(taua[col('IBGE — Status')], 'ok');
  assert.equal(typeof taua[col('IBGE — População estimada (hab.)')], 'number');
  assert.equal(taua[col('CAPAG — Classificação')], 'B');
  assert.match(String(taua[col('CAUC — Itens com data de validade')] + taua[col('CAUC — Itens sem comprovação ("!")')] + taua[col('CAUC — Itens desabilitados')]), /^\d+$/);
  assert.equal(boa[col('CAPAG — Status')], 'indisponível', 'Boa Esperanca do Norte ainda nao esta na planilha do CAPAG');
  assert.equal(boa[col('CAPAG — Classificação')], null);
  assert.equal(abas['CAUC itens'].length, 1 + 28 * 2);
  assert.equal(abas['Transferegov (manual)'].length, 1 + 6);
  assert.equal(abas['Rotas (pendente)'].length, 1 + 4);
  const iValorManual = abas['Transferegov (manual)'][0].indexOf('Valor informado manualmente');
  assert.ok(abas['Transferegov (manual)'].slice(1).every((l) => l[iValorManual] === null));
  console.log(`   exportacao real: ${exportacao.bytes} bytes; linhas por aba: ${JSON.stringify(exportacao.linhasPorAba)}`);
});

test('exportacao: protecoes do servidor (formulario, origem, lote inexistente, nomes de arquivo)', { timeout: 60_000 }, async () => {
  const sem = async (corpo) => fetch(`${BASE}/api/lotes/abcdef123456/exportar`, corpo);
  assert.equal((await sem({ method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'a=1' })).status, 415);
  assert.equal((await sem({ method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: '{}' })).status, 415);
  assert.equal((await sem({ method: 'POST', headers: { ...json, Origin: 'http://evil.example.com' }, body: '{}' })).status, 403);
  assert.equal((await sem({ method: 'POST', headers: json, body: '{}' })).status, 404, 'lote inexistente');
  assert.equal((await sem({ method: 'GET' })).status, 404, 'GET nao exporta');

  for (const nome of ['..%2Fpackage.json', '..%5Cpackage.json', '%2e%2e%2fpackage.json', 'package.json', 'nao-existe.xlsx', 'a%2Fb.xlsx', '%00.xlsx']) {
    const r = await fetch(`${BASE}/api/exportacoes/${nome}`);
    assert.ok([400, 404].includes(r.status), `${nome} deveria ser recusado, veio ${r.status}`);
    const corpo = await r.text();
    assert.ok(!corpo.includes('"name": "consulta-prefeituras"'), 'nao pode vazar o package.json');
  }
});
