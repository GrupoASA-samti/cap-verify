// Integracao ISOLADA do token de sessao contra o servidor REAL (src/app/server.js), em processo separado.
//
// Sem rede externa: o isolamento do ensaio e carregado antes do servidor (fetch so responde fontes simuladas; conexao fora de
// 127.0.0.1, processos filhos e arquivos reais sao recusados). APP_DADOS temporaria, ENV_FILE inexistente, Google desligado.
// Nenhum Edge, nenhuma janela, nenhum pacote.
//
// O que prova: pedido sem sessao recebe 401 ANTES de ler, gravar, apagar ou consultar (a pasta de dados inteira fica identica e
// nenhuma fonte e chamada), e os MESMOS pedidos, com a sessao, produzem o efeito. Cada recusa tem o seu contraexemplo.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { iniciarServidorDoPacote } from '../../desktop/portatil/lancar.js';
import { MUNICIPIO_FICTICIO } from '../../desktop/simulacao/fontes-falsas.js';
import { VARIAVEL_DO_CODIGO_DE_ENTRADA } from '../../src/app/sessao-local.js';

const SO_WINDOWS = { skip: process.platform !== 'win32' && 'usa o iniciador do pacote, só para Windows', timeout: 120_000 };
const RAIZ = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
const ISOLAMENTO = pathToFileURL(path.join(RAIZ, 'desktop', 'simulacao', 'isolamento.js')).href;
const temporarias = [];
after(async () => { for (const p of temporarias) await rm(p, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });
async function novaBase() {
  const base = await mkdtemp(path.join(tmpdir(), 'sessao-integracao-'));
  temporarias.push(base);
  return base;
}
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));

const pedir = (porta, caminho, { metodo = 'GET', cabecalhos = {}, corpo } = {}) => new Promise((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port: porta, path: caminho, method: metodo, headers: cabecalhos, agent: false }, (res) => {
    const partes = [];
    res.on('data', (d) => partes.push(d));
    res.on('end', () => {
      const texto = Buffer.concat(partes).toString('utf8');
      resolve({ status: res.statusCode, cabecalhos: res.headers, texto, json: () => JSON.parse(texto) });
    });
  });
  req.on('error', reject);
  req.end(corpo);
});

function ambienteBase(base) {
  const env = { ...process.env, APP_DADOS: path.join(base, 'app') };
  const retirar = new Set(['DADOS_DIR', 'EXPORT_DIR', 'CACHE_DIR', 'PREFERENCIAS_DIR', 'ENV_FILE', 'GOOGLE_MAPS_ROUTES_API_KEY', 'GOOGLE_ROTAS_ATIVO', 'NODE_OPTIONS', 'NODE_TEST_CONTEXT', VARIAVEL_DO_CODIGO_DE_ENTRADA]);
  for (const nome of Object.keys(env)) if (retirar.has(nome.toUpperCase())) delete env[nome];
  return env;
}

/** Todos os arquivos da pasta, com o resumo do conteudo. Qualquer criacao, alteracao, remocao ou renomeacao muda o retrato. */
async function retrato(pasta, relativo = '') {
  const linhas = [];
  for (const item of await readdir(path.join(pasta, relativo), { withFileTypes: true })) {
    const caminho = relativo ? `${relativo}/${item.name}` : item.name;
    if (item.isDirectory()) linhas.push(`${caminho}/`, ...(await retrato(pasta, caminho)));
    else linhas.push(`${caminho} ${createHash('sha256').update(await readFile(path.join(pasta, caminho))).digest('hex')}`);
  }
  return linhas.sort();
}

const simulados = (linhas) => linhas.filter((l) => l.startsWith('{"tipo":"simulado"'));
const bloqueados = (linhas) => linhas.filter((l) => /^\{"tipo":"(bloqueado|rede-bloqueada|arquivo-bloqueado|processo-bloqueado)"/.test(l));

test('servidor real com sessão: sem ela nada é lido, gravado ou consultado; com ela o fluxo inteiro funciona', SO_WINDOWS, async () => {
  const base = await novaBase();
  const app = path.join(base, 'app');
  const preferencias = path.join(app, 'preferencias');
  const selecao = path.join(preferencias, 'selecao-municipios.json');
  // Isca de LEITURA: um GET /api/selecao que chegasse a rota poria este arquivo invalido em quarentena.
  await mkdir(preferencias, { recursive: true });
  await writeFile(selecao, 'isca-nao-e-json', 'utf8');

  const saida = [];
  const respostas = [];
  const s = await iniciarServidorDoPacote({
    env: ambienteBase(base), raizDoApp: RAIZ, sessao: true, preCarregar: [ISOLAMENTO],
    ambienteExtra: { ENV_FILE: path.join(base, 'nao-existe.env'), GOOGLE_ROTAS_ATIVO: 'nao' },
    aoEvento: (linha) => saida.push(linha),
  });
  let erros = '';
  s.filho.stderr.on('data', (d) => { erros += d; });
  const abertura = new URL(s.urlDeAbertura);
  const codigo = abertura.searchParams.get('c');
  const origem = `http://127.0.0.1:${s.porta}`;
  const json = { 'Content-Type': 'application/json', Origin: origem };
  const chamar = async (caminho, opcoes) => {
    const r = await pedir(s.porta, caminho, opcoes);
    respostas.push(r);
    return r;
  };
  const cod = MUNICIPIO_FICTICIO.codigoIbge;
  const post = (corpo) => ({ metodo: 'POST', cabecalhos: json, corpo: JSON.stringify(corpo) });
  const put = (corpo) => ({ metodo: 'PUT', cabecalhos: json, corpo: JSON.stringify(corpo) });
  const pedidosComEfeito = (idDoLote, arquivo) => [
    ['/', {}], ['/app.js', {}], ['/manual.js', {}], ['/rotas.js', {}], ['/estilo.css', {}], ['/', { metodo: 'HEAD' }],
    ['/api/selecao', {}], ['/api/selecao', put({ municipios: [MUNICIPIO_FICTICIO] })],
    ['/api/transferegov-manual/estado', {}], [`/api/transferegov-manual?codigos=${cod}`, {}], [`/api/transferegov-manual/${cod}`, {}],
    [`/api/transferegov-manual/${cod}`, put({ versaoEsperada: 0 })],
    [`/api/consulta?codigo=${cod}`, {}], ['/api/municipios?busca=Fict', {}], ['/api/ufs', {}],
    ['/api/lotes', {}], ['/api/lotes', post({ codigos: [cod] })],
    [`/api/lotes/${idDoLote}`, {}], [`/api/lotes/${idDoLote}/municipios/${cod}`, {}],
    [`/api/lotes/${idDoLote}/exportar`, post({})], [`/api/lotes/${idDoLote}/cancelar`, post({})],
    ['/api/exportacoes', {}], [`/api/exportacoes/${arquivo}`, {}], ['/api/quarentena', {}],
    ['/api/rotas-google/estado', {}], ['/api/rotas-google/verificar-lote', post({ codigos: [cod] })], [`/api/rotas-google/consulta/${cod}`, post({})],
    ['/nao-existe', {}],
  ];
  async function todosRecusados(rotulo, lista, cabecalhosExtras = {}) {
    const antes = await retrato(app);
    const fontesAntes = simulados(saida).length;
    for (const [caminho, opcoes] of lista) {
      const r = await chamar(caminho, { ...opcoes, cabecalhos: { ...opcoes.cabecalhos, ...cabecalhosExtras } });
      assert.equal(r.status, 401, `${rotulo}: ${opcoes.metodo ?? 'GET'} ${caminho}`);
    }
    await pausa(700); // da tempo a um efeito assincrono (arquivo ou consulta) aparecer, se houvesse
    assert.deepEqual(await retrato(app), antes, `${rotulo}: a pasta de dados ficou idêntica`);
    assert.equal(simulados(saida).length, fontesAntes, `${rotulo}: nenhuma fonte foi consultada`);
  }

  try {
    // Espera o que o servidor faz sozinho ao iniciar (lista de municipios no cache, pasta de dados) se aquietar.
    let anterior = null;
    for (let i = 0, iguais = 0; iguais < 4; i += 1) {
      assert.ok(i < 100, 'o servidor não se aquietou depois de iniciar');
      await pausa(300);
      const atual = JSON.stringify([await retrato(app), simulados(saida).length]);
      iguais = atual === anterior && simulados(saida).length > 0 ? iguais + 1 : 0;
      anterior = atual;
    }

    // 1. Antes de qualquer entrada.
    await todosRecusados('sem cookie', pedidosComEfeito('abc123', 'qualquer.xlsx'));
    assert.equal(await readFile(selecao, 'utf8'), 'isca-nao-e-json', 'a isca não foi lida nem posta em quarentena');

    // 2. Codigo errado nao abre a sessao.
    const errado = await chamar(`/entrar?c=${'A'.repeat(43)}`);
    assert.equal(errado.status, 401);
    assert.equal(errado.cabecalhos['set-cookie'], undefined);

    // 3. Endereco malformado: recusado antes da sessao, sem cair no erro interno (que registra uma linha).
    const socket = net.connect(s.porta, '127.0.0.1');
    let bruto = '';
    socket.on('data', (d) => { bruto += d; });
    await once(socket, 'connect');
    socket.write(`GET //[ HTTP/1.1\r\nHost: 127.0.0.1:${s.porta}\r\nConnection: close\r\n\r\n`);
    await once(socket, 'close');
    assert.match(bruto, /^HTTP\/1\.1 400 /);
    assert.doesNotMatch(erros, /Erro interno/);

    // 4. A entrada valida.
    const entrou = await pedir(s.porta, `${abertura.pathname}${abertura.search}`);
    respostas.push(entrou);
    assert.equal(entrou.status, 303);
    assert.equal(entrou.cabecalhos.location, '/');
    const cabecalhoDoCookie = entrou.cabecalhos['set-cookie'][0];
    assert.match(cabecalhoDoCookie, /; HttpOnly; SameSite=Strict; Path=\/$/);
    const Cookie = cabecalhoDoCookie.split(';')[0];
    const valorDoCookie = Cookie.slice(Cookie.indexOf('=') + 1);
    assert.notEqual(valorDoCookie, codigo);
    const autorizado = (caminho, opcoes = {}) => pedir(s.porta, caminho, { ...opcoes, cabecalhos: { ...opcoes.cabecalhos, Cookie } });

    // 5. Uso unico, no servidor real.
    assert.equal((await chamar(`${abertura.pathname}${abertura.search}`)).status, 401);

    // 6. Com a sessao: pagina e estaticos.
    for (const caminho of ['/', '/app.js', '/manual.js', '/rotas.js', '/estilo.css']) assert.equal((await autorizado(caminho)).status, 200, caminho);

    // 7. Contraexemplo da isca: agora o GET chega a rota e a quarentena acontece.
    const lida = await autorizado('/api/selecao');
    assert.equal(lida.status, 200);
    assert.match(lida.json().aviso, /estava inválido/);
    assert.equal(existsSync(selecao), false);
    assert.ok((await readdir(preferencias)).some((n) => n.includes('.corrompido-')), 'com sessão, a leitura teve o efeito');

    // 8. Contraexemplo da gravacao.
    assert.equal((await autorizado('/api/selecao', put({ municipios: [MUNICIPIO_FICTICIO] }))).status, 200);
    assert.deepEqual(JSON.parse(await readFile(selecao, 'utf8')), { versao: 1, municipios: [MUNICIPIO_FICTICIO] });

    // 9. Contraexemplo da consulta: lote com fontes simuladas, ate o fim.
    const fontesAntesDoLote = simulados(saida).length;
    const criado = await autorizado('/api/lotes', post({ codigos: [cod] }));
    assert.equal(criado.status, 202);
    const { id } = criado.json();
    let lote = null;
    for (let i = 0; i < 300; i += 1) {
      lote = (await autorizado(`/api/lotes/${id}`)).json();
      if (lote.estado !== 'em-andamento') break;
      await pausa(100);
    }
    assert.equal(lote.estado, 'concluido');
    assert.ok(simulados(saida).length > fontesAntesDoLote, 'com sessão, as fontes (simuladas) foram consultadas');

    // 10. Contraexemplo da exportacao e do download.
    const exportado = await autorizado(`/api/lotes/${id}/exportar`, post({}));
    assert.equal(exportado.status, 201);
    const { arquivo, download } = exportado.json();
    assert.ok(existsSync(path.join(app, 'exportacoes', arquivo)));
    assert.equal((await autorizado(download)).status, 200);

    // 11. Com a sessao ja aberta por outra pessoa, continuar sem o cookie (ou com um falso) da no mesmo: agora com lote e arquivo
    //     que EXISTEM, inclusive o download.
    await todosRecusados('sessão aberta, pedido sem cookie', pedidosComEfeito(id, arquivo));
    await todosRecusados('sessão aberta, cookie falso', pedidosComEfeito(id, arquivo), { Cookie: `consulta_prefeituras_sessao_${s.porta}=${'B'.repeat(43)}` });
    await todosRecusados('sessão aberta, código no lugar do cookie', pedidosComEfeito(id, arquivo), { Cookie: `consulta_prefeituras_sessao_${s.porta}=${codigo}` });

    // 12. As protecoes antigas continuam valendo por cima da sessao.
    assert.equal((await autorizado('/api/selecao', { ...put({ municipios: [] }), cabecalhos: { ...json, Origin: 'http://exemplo.test' } })).status, 403);
    assert.equal((await autorizado('/', { cabecalhos: { Host: 'exemplo.test' } })).status, 403);

    assert.deepEqual(bloqueados(saida), [], 'nenhuma chamada não simulada, rede, arquivo real ou processo');
  } finally {
    await s.fechar();
  }

  // 13. O codigo nao esta na saida nem no registro de erros do servidor, nem em resposta alguma, nem em arquivo da pasta de dados.
  const registros = `${saida.join('\n')}\n${erros}`;
  assert.ok(!registros.includes(codigo), 'código fora de stdout e stderr do servidor');
  assert.ok(!s.url.includes(codigo), 'código fora da url que o iniciador registra');
  for (const r of respostas) assert.ok(!(JSON.stringify(r.cabecalhos) + r.texto).includes(codigo), 'código fora de cabeçalhos e corpos das respostas');
  for (const linha of await retrato(app)) {
    if (linha.endsWith('/')) continue;
    const conteudo = await readFile(path.join(app, linha.slice(0, linha.lastIndexOf(' '))));
    assert.ok(!conteudo.includes(codigo), 'código fora dos arquivos da pasta de dados');
  }
});

test('npm run web: o mesmo comando, sem a variável, sobe e atende sem sessão', SO_WINDOWS, async () => {
  const pacote = JSON.parse(await readFile(path.join(RAIZ, 'package.json'), 'utf8'));
  assert.equal(pacote.scripts.web, 'node src/app/server.js');

  const base = await novaBase();
  const porta = await new Promise((resolve) => {
    const sonda = net.createServer();
    sonda.listen(0, '127.0.0.1', () => { const { port } = sonda.address(); sonda.close(() => resolve(port)); });
  });
  // Sem o iniciador e sem a corda de vida: so o isolamento e o server.js, como o `npm run web` o executa.
  const filho = spawn(process.execPath, ['--import', ISOLAMENTO, path.join('src', 'app', 'server.js')], {
    cwd: RAIZ, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
    env: { ...ambienteBase(base), ENV_FILE: path.join(base, 'nao-existe.env'), GOOGLE_ROTAS_ATIVO: 'nao', PORT: String(porta) },
  });
  const saiu = once(filho, 'exit');
  let erros = '';
  filho.stderr.on('data', (d) => { erros += d; });
  try {
    await new Promise((resolve, reject) => {
      const prazo = setTimeout(() => reject(new Error(`não ficou pronto. ${erros}`)), 30_000);
      filho.once('exit', (codigo) => { clearTimeout(prazo); reject(new Error(`saiu antes de ficar pronto (código ${codigo}). ${erros}`)); });
      createInterface({ input: filho.stdout }).on('line', (linha) => {
        if (!linha.startsWith('{') && linha.includes(`http://127.0.0.1:${porta}`)) { clearTimeout(prazo); resolve(); }
      });
    });
    const pagina = await pedir(porta, '/');
    assert.equal(pagina.status, 200);
    assert.match(pagina.texto, /Consulta de prefeituras/);
    assert.equal(pagina.cabecalhos['set-cookie'], undefined);
    assert.equal((await pedir(porta, '/app.js')).status, 200);
    const json = { 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${porta}` };
    assert.equal((await pedir(porta, '/api/selecao', { metodo: 'PUT', cabecalhos: json, corpo: JSON.stringify({ municipios: [MUNICIPIO_FICTICIO] }) })).status, 200);
    assert.deepEqual((await pedir(porta, '/api/selecao')).json().municipios, [MUNICIPIO_FICTICIO]);
    assert.equal((await pedir(porta, '/entrar?c=qualquer')).status, 404, 'sem sessão, /entrar nem existe');
  } finally {
    filho.stdin.end(); // o isolamento pede o encerramento ordenado; so o processo que este teste abriu
    const prazo = setTimeout(() => filho.kill(), 15_000);
    await saiu;
    clearTimeout(prazo);
  }
});
