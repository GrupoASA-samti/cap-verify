// Teste do servidor real (porta 3098) para a conferencia manual do Transferegov. Usa pasta de dados TEMPORARIA
// (nunca a dados/ do projeto). Nao consulta nenhuma fonte de dados; so a lista de municipios do IBGE (uma vez, ou do
// cache local), que o servidor usa para validar o codigo. Nao roda em `npm test`; rode com `npm.cmd run test:rede`.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtemp, rm, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PORTA = 3098;
const BASE = `http://127.0.0.1:${PORTA}`;
const json = { 'Content-Type': 'application/json' };
let servidor;
let pastaDosDados;
let pastaDeExportacao;

function iniciar() {
  const processo = spawn(process.execPath, ['src/app/server.js'], { cwd: RAIZ, env: { ...process.env, PORT: String(PORTA), DADOS_DIR: pastaDosDados, EXPORT_DIR: pastaDeExportacao } });
  return new Promise((resolver, rejeitar) => {
    const limite = setTimeout(() => rejeitar(new Error('o servidor nao iniciou em 20 s')), 20_000);
    processo.stdout.on('data', (d) => { if (String(d).includes('Aplicação local')) { clearTimeout(limite); resolver(processo); } });
    processo.on('error', rejeitar);
  });
}
const parar = (processo) => new Promise((resolver) => { processo.once('exit', resolver); processo.kill(); });

before(async () => {
  pastaDosDados = await mkdtemp(path.join(tmpdir(), 'dados-servidor-'));
  pastaDeExportacao = await mkdtemp(path.join(tmpdir(), 'export-servidor-'));
  servidor = await iniciar();
});
after(async () => {
  if (servidor) await parar(servidor);
  await rm(pastaDosDados, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  await rm(pastaDeExportacao, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const dados = (extra = {}) => ({ situacao: 'conferido_sem_ocorrencia', fonteConsultada: 'Portal Transferegov (teste)', dataConferencia: '2026-01-02', responsavel: 'Ana Souza', ...extra });
const put = (codigo, corpo, cabecalhos = json) => fetch(`${BASE}/api/transferegov-manual/${codigo}`, { method: 'PUT', headers: cabecalhos, body: typeof corpo === 'string' ? corpo : JSON.stringify(corpo) });

test('estado do armazenamento e município sem registro (não conferido)', async () => {
  const estado = await (await fetch(`${BASE}/api/transferegov-manual/estado`)).json();
  assert.equal(estado.estado, 'pronto');
  assert.equal(estado.limiteDeDiasParaConferenciaAntiga, 30);
  const r = await (await fetch(`${BASE}/api/transferegov-manual/2313302`)).json();
  assert.equal(r.situacao, 'nao_conferido');
  assert.equal(r.versao, 0);
  assert.equal(r.nome, 'Tauá');
  const lote = await (await fetch(`${BASE}/api/transferegov-manual?codigos=2313302,2312908`)).json();
  assert.equal(lote.resumos['2313302'].situacao, 'nao_conferido');
  assert.equal(lote.resumos['2312908'].quantidadeOcorrencias, null);
});

test('registrar, ler, conflito de versão (409), retirar e histórico', async () => {
  const salvo = await put('2313302', { versaoEsperada: 0, dados: dados() });
  assert.equal(salvo.status, 200);
  const corpo = await salvo.json();
  assert.equal(corpo.registro.situacao, 'conferido_sem_ocorrencia');
  assert.equal(corpo.registro.atual.quantidadeOcorrencias, 0);
  assert.equal(corpo.registro.versao, 1);

  const conflito = await put('2313302', { versaoEsperada: 0, dados: dados({ responsavel: 'Bruno Lima' }) });
  assert.equal(conflito.status, 409);
  const c = await conflito.json();
  assert.equal(c.versaoAtual, 1);
  assert.equal(c.registroAtual.atual.responsavel, 'Ana Souza');

  const retirada = await put('2313302', { versaoEsperada: 1, dados: { situacao: 'nao_conferido', responsavel: 'Ana Souza', motivoDaAlteracao: 'Município errado' } });
  assert.equal(retirada.status, 200);
  const depois = await (await fetch(`${BASE}/api/transferegov-manual/2313302`)).json();
  assert.equal(depois.situacao, 'nao_conferido');
  assert.equal(depois.totalDeRevisoes, 2);
  assert.equal(depois.historico[1].dados.situacao, 'conferido_sem_ocorrencia', 'o historico preserva a conferencia retirada');
});

test('validações do servidor: 400, 404, 415, 422, 403, 413 e 405', async () => {
  assert.equal((await put('abc', { versaoEsperada: 0, dados: dados() })).status, 400);
  assert.equal((await put('9999999', { versaoEsperada: 0, dados: dados() })).status, 404);
  assert.equal((await put('5300108', { versaoEsperada: 0, dados: dados() })).status, 400, 'Brasilia e unidade sem prefeitura');
  assert.equal((await put('2605459', { versaoEsperada: 0, dados: dados() })).status, 400, 'Fernando de Noronha tambem');
  assert.equal((await put('2312908', 'isto nao e json')).status, 400);
  assert.equal((await put('2312908', { versaoEsperada: 0, dados: dados() }, { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await put('2312908', 'a=1', { 'Content-Type': 'application/x-www-form-urlencoded' })).status, 415);
  assert.equal((await put('2312908', { versaoEsperada: 0, dados: dados() }, { ...json, Origin: 'http://evil.example.com' })).status, 403);
  const invalido = await put('2312908', { versaoEsperada: 0, dados: dados({ responsavel: '', dataConferencia: '2999-01-01' }) });
  assert.equal(invalido.status, 422);
  assert.ok((await invalido.json()).erros.some((e) => e.campo === 'dataConferencia'));
  assert.equal((await put('2312908', { versaoEsperada: 0, dados: dados({ observacoes: 'x'.repeat(200_000) }) })).status, 413);
  assert.equal((await fetch(`${BASE}/api/transferegov-manual/2312908`, { method: 'POST', headers: json, body: '{}' })).status, 405);
  assert.equal((await fetch(`${BASE}/api/transferegov-manual/2312908`, { method: 'DELETE' })).status, 405);
  assert.equal((await fetch(`${BASE}/api/transferegov-manual`, { method: 'PUT', headers: json, body: '{}' })).status, 405);
  assert.equal((await fetch(`${BASE}/api/transferegov-manual?codigos=${'1234567,'.repeat(101)}`)).status, 400);
  assert.equal((await fetch(`${BASE}/api/transferegov-manual/%E0%A4%A`)).status, 400, 'URL mal formada');
  // Nada disso gravou algo para Sobral.
  assert.equal((await (await fetch(`${BASE}/api/transferegov-manual/2312908`)).json()).versao, 0);
});

test('Host de fora é recusado (403) mesmo na API manual', async () => {
  const status = await new Promise((resolver, rejeitar) => {
    const req = http.request({ host: '127.0.0.1', port: PORTA, path: '/api/transferegov-manual/estado', headers: { Host: 'evil.example.com' } }, (res) => { res.resume(); resolver(res.statusCode); });
    req.on('error', rejeitar);
    req.end();
  });
  assert.equal(status, 403);
});

test('texto malicioso é guardado como texto e a página não o executa nem o expõe fora da API', async () => {
  const xss = '<img src=x onerror=alert(1)>';
  const r = await put('2312908', { versaoEsperada: 0, dados: dados({ observacoes: xss, responsavel: '=1+1' }) });
  assert.equal(r.status, 200);
  const lido = await (await fetch(`${BASE}/api/transferegov-manual/2312908`)).json();
  assert.equal(lido.atual.observacoes, xss);
  assert.equal(lido.atual.responsavel, '=1+1');
  const cabecalhos = (await fetch(`${BASE}/api/transferegov-manual/2312908`)).headers;
  assert.match(cabecalhos.get('content-type'), /application\/json/);
  assert.match((await fetch(`${BASE}/`)).headers.get('content-security-policy'), /script-src 'self'/);
});

test('arquivos públicos: manual.js é servido; dados/ e o JSON de conferências não são expostos', async () => {
  const js = await fetch(`${BASE}/manual.js`);
  assert.equal(js.status, 200);
  assert.match(js.headers.get('content-type'), /javascript/);
  const fonte = await js.text();
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(/.test(fonte), 'a interface so usa textContent');
  assert.ok(!/transferegov\.gov|api\.transferegov|fetch\(['"`]https?:/i.test(fonte), 'a interface nao consulta o Transferegov');
  for (const caminho of ['/dados/transferegov-manual.json', '/transferegov-manual.json', '/../dados/transferegov-manual.json', '/dados/', '/manual-armazenamento.js', '/manual-servico.js', '/manual-modelo.js']) {
    const r = await fetch(`${BASE}${caminho}`);
    assert.equal(r.status, 404, `${caminho} nao pode ser servido`);
  }
});

test('os dados sobrevivem a reiniciar o servidor, ficam só na pasta temporária e há cópia de recuperação', async () => {
  await parar(servidor);
  servidor = await iniciar();
  const lido = await (await fetch(`${BASE}/api/transferegov-manual/2312908`)).json();
  assert.equal(lido.situacao, 'conferido_sem_ocorrencia');
  assert.equal(lido.versao, 1);
  const retirado = await (await fetch(`${BASE}/api/transferegov-manual/2313302`)).json();
  assert.equal(retirado.totalDeRevisoes, 2, 'o historico tambem');

  const arquivos = await readdir(pastaDosDados);
  assert.ok(arquivos.includes('transferegov-manual.json'));
  assert.ok(arquivos.includes('copias'));
  assert.ok((await readdir(path.join(pastaDosDados, 'copias'))).length >= 1);
  const bruto = JSON.parse(await readFile(path.join(pastaDosDados, 'transferegov-manual.json'), 'utf8'));
  assert.equal(bruto.verificacao.algoritmo, 'sha256');
  assert.match(bruto.verificacao.descricao, /corrupção acidental/);
  assert.match(bruto.verificacao.descricao, /Não protege contra adulteração/);
});

test('arquivo corrompido: o servidor sobe, restaura da última cópia válida (ou bloqueia) e nunca sobrescreve em silêncio', async () => {
  await parar(servidor);
  const { writeFile } = await import('node:fs/promises');
  await writeFile(path.join(pastaDosDados, 'transferegov-manual.json'), '{ corrompido');
  servidor = await iniciar();
  const estado = await (await fetch(`${BASE}/api/transferegov-manual/estado`)).json();
  assert.equal(estado.estado, 'pronto', 'havia copia valida');
  assert.match(estado.aviso, /restaur/i);
  const lido = await (await fetch(`${BASE}/api/transferegov-manual/2312908`)).json();
  assert.equal(lido.situacao, 'conferido_sem_ocorrencia', 'dados restaurados da copia');
  const arquivos = await readdir(pastaDosDados);
  assert.ok(arquivos.some((a) => a.startsWith('transferegov-manual.corrompido-')), 'o arquivo ruim foi guardado em quarentena, nao apagado');
});
