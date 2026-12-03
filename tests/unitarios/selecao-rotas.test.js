// Rota /api/selecao no servidor REAL, num processo separado com o isolamento carregado (fontes simuladas; rede externa,
// processos filhos e arquivos reais recusados), APP_DADOS temporaria, ENV_FILE inexistente e Google desligado. O servidor
// nunca e importado aqui (importar server.js iniciaria o servidor).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { iniciarServidorDoPacote } from '../../desktop/portatil/lancar.js';
import { resumirEventos } from '../../desktop/simulacao/app-simulado.js';
import { MUNICIPIO_FICTICIO } from '../../desktop/simulacao/fontes-falsas.js';

const SO_WINDOWS = { skip: process.platform !== 'win32' && 'usa o iniciador do pacote, só para Windows' };
const RAIZ = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
const ISOLAMENTO = pathToFileURL(path.join(RAIZ, 'desktop', 'simulacao', 'isolamento.js')).href;
const temporarias = [];
after(async () => { for (const p of temporarias) await rm(p, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });

async function novaBase() {
  const base = await mkdtemp(path.join(tmpdir(), 'selecao-rotas-'));
  temporarias.push(base);
  return base;
}

async function subir(base) {
  const env = { ...process.env, APP_DADOS: path.join(base, 'app') };
  for (const nome of ['DADOS_DIR', 'EXPORT_DIR', 'CACHE_DIR', 'PREFERENCIAS_DIR', 'ENV_FILE', 'GOOGLE_MAPS_ROUTES_API_KEY', 'GOOGLE_ROTAS_ATIVO', 'NODE_OPTIONS']) delete env[nome];
  const eventos = [];
  const servidor = await iniciarServidorDoPacote({
    env, raizDoApp: RAIZ, preCarregar: [ISOLAMENTO],
    ambienteExtra: { ENV_FILE: path.join(base, 'nao-existe.env'), GOOGLE_ROTAS_ATIVO: 'nao' },
    aoEvento: (linha) => { if (linha.startsWith('{"tipo"')) eventos.push(JSON.parse(linha)); },
  });
  const origem = servidor.url.slice(0, -1);
  const pedir = (caminho, { metodo = 'GET', corpo, cabecalhos = {} } = {}) => new Promise((resolve, reject) => {
    const req = http.request(`${origem}${caminho}`, { method: metodo, headers: cabecalhos, agent: false }, (res) => {
      const partes = [];
      res.on('data', (d) => partes.push(d));
      res.on('end', () => {
        const texto = Buffer.concat(partes).toString('utf8');
        resolve({ status: res.statusCode, cabecalhos: res.headers, json: () => JSON.parse(texto) });
      });
    });
    req.on('error', reject);
    req.end(corpo);
  });
  const json = { 'Content-Type': 'application/json', Origin: origem };
  const gravar = (municipios) => pedir('/api/selecao', { metodo: 'PUT', cabecalhos: json, corpo: JSON.stringify({ municipios }) });
  return { ...servidor, origem, pedir, gravar, json, eventos };
}

function semNadaBloqueado(eventos) {
  const resumo = resumirEventos(eventos);
  assert.equal(resumo.isolamentoAtivo, true);
  assert.deepEqual([resumo.chamadasRecusadas, resumo.redeBloqueada, resumo.arquivosBloqueados, resumo.processosBloqueados], [[], [], [], []]);
  return resumo;
}

test('a seleção gravada por um servidor aparece em outro, em outra porta, e fica só em <APP_DADOS>/preferencias', SO_WINDOWS, async () => {
  const base = await novaBase();
  const arquivo = path.join(base, 'app', 'preferencias', 'selecao-municipios.json');
  const um = await subir(base);
  try {
    const vazia = await um.pedir('/api/selecao');
    assert.equal(vazia.status, 200);
    assert.match(vazia.cabecalhos['cache-control'], /no-store/);
    const { semPrefeitura, ...estado } = vazia.json();
    assert.deepEqual(estado, { municipios: [], existe: false, gravavel: true, aviso: null });
    assert.deepEqual([...semPrefeitura].sort(), ['2605459', '5300108']);
    assert.equal(existsSync(arquivo), false, 'ler não cria o arquivo');
    const r = await um.gravar([MUNICIPIO_FICTICIO]);
    assert.deepEqual([r.status, r.json()], [200, { total: 1, aviso: null }]);
    assert.deepEqual(JSON.parse(await readFile(arquivo, 'utf8')), { versao: 1, municipios: [MUNICIPIO_FICTICIO] });
    // So o aquecimento da lista de municipios, que o servidor ja fazia ao iniciar (aqui, simulado).
    const outras = semNadaBloqueado(um.eventos).alvosSimulados.filter((alvo) => !alvo.endsWith('/api/v1/localidades/municipios'));
    assert.deepEqual(outras, [], 'guardar a seleção não consulta fonte alguma');
  } finally {
    await um.fechar();
  }
  const dois = await subir(base);
  try {
    if (dois.porta === um.porta) assert.fail('o teste precisa de portas diferentes');
    assert.deepEqual((await dois.pedir('/api/selecao')).json().municipios, [MUNICIPIO_FICTICIO]);
    assert.equal((await dois.gravar([])).status, 200);
    assert.deepEqual(JSON.parse(await readFile(arquivo, 'utf8')), { versao: 1, municipios: [] });
    assert.deepEqual(await readdir(path.join(base, 'app', 'preferencias')), ['selecao-municipios.json']);
    assert.equal(existsSync(path.join(base, 'app', 'dados')), false);
    assert.equal(existsSync(path.join(base, 'app', 'exportacoes')), false);
    semNadaBloqueado(dois.eventos);
  } finally {
    await dois.fechar();
  }
});

test('recusas: origem, tipo, método, corpo, tamanho, campos e unidades sem prefeitura; nada é gravado', SO_WINDOWS, async () => {
  const base = await novaBase();
  const s = await subir(base);
  try {
    const corpo = JSON.stringify({ municipios: [MUNICIPIO_FICTICIO] });
    const casos = [
      ['origem de outro site', 403, { metodo: 'PUT', cabecalhos: { ...s.json, Origin: 'http://exemplo.test' }, corpo }],
      ['tipo errado', 415, { metodo: 'PUT', cabecalhos: { 'Content-Type': 'text/plain' }, corpo }],
      ['POST', 405, { metodo: 'POST', cabecalhos: s.json, corpo }],
      ['DELETE', 405, { metodo: 'DELETE' }],
      ['JSON quebrado', 400, { metodo: 'PUT', cabecalhos: s.json, corpo: '{' }],
      ['corpo nulo', 400, { metodo: 'PUT', cabecalhos: s.json, corpo: 'null' }],
      ['campo a mais no corpo', 400, { metodo: 'PUT', cabecalhos: s.json, corpo: JSON.stringify({ municipios: [], versao: 9 }) }],
      ['sem a lista', 400, { metodo: 'PUT', cabecalhos: s.json, corpo: '{}' }],
      ['campo a mais no município', 400, { metodo: 'PUT', cabecalhos: s.json, corpo: JSON.stringify({ municipios: [{ ...MUNICIPIO_FICTICIO, responsavel: 'x' }] }) }],
      ['Brasília', 400, { metodo: 'PUT', cabecalhos: s.json, corpo: JSON.stringify({ municipios: [{ codigoIbge: '5300108', nome: 'Brasília', uf: 'DF', ufNome: '' }] }) }],
      ['Fernando de Noronha', 400, { metodo: 'PUT', cabecalhos: s.json, corpo: JSON.stringify({ municipios: [{ codigoIbge: '2605459', nome: 'Fernando de Noronha', uf: 'PE', ufNome: '' }] }) }],
      ['grande demais', 413, { metodo: 'PUT', cabecalhos: s.json, corpo: JSON.stringify({ municipios: ['x'.repeat(70_000)] }) }],
    ];
    for (const [nome, status, pedido] of casos) {
      const r = await s.pedir('/api/selecao', pedido).catch((erro) => ({ status: erro.code }));
      // Corpo grande: o servidor pode responder 413 ou fechar a conexao antes de ler tudo.
      if (status === 413) assert.ok([413, 'ECONNRESET', 'EPIPE', 'ECONNABORTED'].includes(r.status), `${nome}: ${r.status}`);
      else assert.equal(r.status, status, nome);
    }
    assert.equal(existsSync(path.join(base, 'app', 'preferencias')), false);
    semNadaBloqueado(s.eventos);
  } finally {
    await s.fechar();
  }
});

test('arquivo de versão desconhecida: o servidor avisa, recusa gravar (409) e não o altera; corrompido vai para quarentena', SO_WINDOWS, async () => {
  const base = await novaBase();
  const pasta = path.join(base, 'app', 'preferencias');
  const arquivo = path.join(pasta, 'selecao-municipios.json');
  await mkdir(pasta, { recursive: true });
  const texto = '{"versao":99,"municipios":[]}';
  await writeFile(arquivo, texto, 'utf8');
  const s = await subir(base);
  try {
    const r = (await s.pedir('/api/selecao')).json();
    assert.deepEqual([r.gravavel, r.existe, r.municipios], [false, true, []]);
    assert.match(r.aviso, /versão desconhecida/);
    const gravacao = await s.gravar([MUNICIPIO_FICTICIO]);
    assert.deepEqual([gravacao.status, gravacao.json().codigo], [409, 'VERSAO_DESCONHECIDA']);
    assert.equal(await readFile(arquivo, 'utf8'), texto);

    await writeFile(arquivo, 'nao-e-json', 'utf8');
    const depois = (await s.pedir('/api/selecao')).json();
    assert.deepEqual([depois.gravavel, depois.existe, depois.municipios], [true, false, []]);
    assert.match(depois.aviso, /estava inválido/);
    assert.match((await readdir(pasta)).join(), /^selecao-municipios\.corrompido-[\d-]+\.json$/);
    semNadaBloqueado(s.eventos);
  } finally {
    await s.fechar();
  }
});
