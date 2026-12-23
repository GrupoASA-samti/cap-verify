// A conferencia manual foi retirada em 22/12/2026: o servidor nao tem rota nem codigo que grave, leia ou altere esses
// registros. Servidor REAL em processo separado, isolado (fontes simuladas, pastas temporarias, Google desligado).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { iniciarServidorDoPacote } from '../../desktop/portatil/lancar.js';
import { MUNICIPIO_FICTICIO } from '../../desktop/simulacao/fontes-falsas.js';

const SO_WINDOWS = { skip: process.platform !== 'win32' && 'usa o iniciador do pacote, só para Windows' };
const RAIZ = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
const temporarias = [];
after(async () => { for (const p of temporarias) await rm(p, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });

test('as rotas antigas não criam nem alteram registros, com ou sem arquivo antigo na pasta', SO_WINDOWS, async () => {
  for (const comArquivoAntigo of [false, true]) {
    const base = await mkdtemp(path.join(tmpdir(), 'conferencias-removidas-'));
    temporarias.push(base);
    const dados = path.join(base, 'app', 'dados');
    const antigo = path.join(dados, 'transferegov-manual.json');
    if (comArquivoAntigo) {
      await mkdir(dados, { recursive: true });
      await writeFile(antigo, 'conteudo-antigo-ficticio');
    }
    const env = { ...process.env, APP_DADOS: path.join(base, 'app') };
    for (const nome of ['DADOS_DIR', 'EXPORT_DIR', 'CACHE_DIR', 'PREFERENCIAS_DIR', 'ENV_FILE', 'GOOGLE_MAPS_ROUTES_API_KEY', 'GOOGLE_ROTAS_ATIVO', 'NODE_OPTIONS']) delete env[nome];
    const servidor = await iniciarServidorDoPacote({
      env, raizDoApp: RAIZ, preCarregar: [pathToFileURL(path.join(RAIZ, 'desktop', 'simulacao', 'isolamento.js')).href],
      ambienteExtra: { ENV_FILE: path.join(base, 'nao-existe.env'), GOOGLE_ROTAS_ATIVO: 'nao' },
    });
    try {
      const origem = servidor.url.slice(0, -1);
      const pedir = (metodo, caminho, corpo) => new Promise((resolve, reject) => {
        const req = http.request(`${origem}${caminho}`, { method: metodo, agent: false, headers: { 'Content-Type': 'application/json', Origin: origem, 'Content-Length': Buffer.byteLength(corpo ?? '') } }, (res) => {
          res.resume();
          res.on('end', () => resolve(res.statusCode));
        });
        req.on('error', reject);
        req.end(corpo);
      });
      const cod = MUNICIPIO_FICTICIO.codigoIbge;
      const gravacao = JSON.stringify({ versaoEsperada: 0, situacao: 'conferido_sem_ocorrencia', fonteConsultada: 'x', dataConferencia: '2026-11-06', responsavel: 'Pessoa Ficticia' });
      for (const caminho of ['/api/transferegov-manual', '/api/transferegov-manual/estado', `/api/transferegov-manual/${cod}`, `/api/transferegov-manual?codigos=${cod}`]) {
        assert.equal(await pedir('GET', caminho), 404, `GET ${caminho}`);
        for (const metodo of ['PUT', 'POST', 'DELETE', 'PATCH']) assert.equal(await pedir(metodo, caminho, gravacao), 405, `${metodo} ${caminho}`);
      }
      assert.equal(await pedir('GET', '/api/quarentena'), 200, 'o servidor continua de pé');
    } finally {
      await servidor.parar?.();
      servidor.filho.kill();
      await new Promise((r) => (servidor.filho.exitCode === null && servidor.filho.signalCode === null ? servidor.filho.once('exit', r) : r()));
    }
    const arquivos = existsSync(dados) ? (await readdir(dados, { recursive: true })).filter((n) => /transferegov|copias/.test(n)) : [];
    assert.deepEqual(arquivos, comArquivoAntigo ? ['transferegov-manual.json'] : []);
    if (comArquivoAntigo) assert.equal(await readFile(antigo, 'utf8'), 'conteudo-antigo-ficticio', 'intocado');
  }
});

test('nada que o servidor carrega, direta ou indiretamente, lê ou grava conferências', async () => {
  const vistos = new Set();
  const visitar = async (arquivo) => {
    if (vistos.has(arquivo)) return;
    vistos.add(arquivo);
    for (const [, alvo] of (await readFile(arquivo, 'utf8')).matchAll(/(?:from|import\()\s*'(\.{1,2}\/[^']+)'/g)) await visitar(path.resolve(path.dirname(arquivo), alvo));
  };
  await visitar(path.join(RAIZ, 'src', 'app', 'server.js'));
  const nomes = [...vistos].map((a) => path.basename(a));
  assert.ok(nomes.length > 20 && nomes.includes('rotas-contador.js'), 'o grafo foi percorrido');
  assert.deepEqual(nomes.filter((n) => /manual|busca-dados/.test(n)), []);
});
