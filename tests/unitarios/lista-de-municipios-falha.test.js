// Lista de municipios do IBGE com falha, no servidor REAL (processo separado) e na pagina, mais a tabela do lote com falha
// parcial. Sem rede: um pre-carregamento troca o fetch do servidor por respostas inventadas e recusa qualquer outro endereco.
// APP_DADOS temporaria, ENV_FILE inexistente, Google desligado.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { obterMunicipios, limparCacheEmMemoria } from '../../src/app/municipios.js';
import { criarConsultor } from '../../src/app/consolidar.js';
import { criarGerenciadorDeLotes } from '../../src/app/lote.js';
import { abrirPagina, textoVisivel, normalizar } from './suporte-dom.js';

const LISTA = 'https://servicodados.ibge.gov.br/api/v1/localidades/municipios';
const SERVIDOR = fileURLToPath(new URL('../../src/app/server.js', import.meta.url));
const FORMATO = 'O IBGE respondeu num formato inesperado.';
const TECNICO = /[{}]|HTTP|fetch|JSON|URL|Lista de municipios|sem resposta do IBGE/;

const pasta = await mkdtemp(path.join(tmpdir(), 'lista-ibge-'));
after(() => rm(pasta, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
const PRE = path.join(pasta, 'ibge-falso.mjs');
await writeFile(PRE, `
const semCodigo = JSON.stringify(Array.from({ length: 5100 }, (_, i) => ({ id: 'x' + i, nome: 'Falso ' + i, microrregiao: { mesorregiao: { UF: { sigla: 'CE', nome: 'Ceará' } } } })));
const CORPOS = { http: '', 'nao-json': '<html>manutenção</html>', objeto: '{}', vazia: '[]', 'item-nulo': '[null]', 'sem-codigo': semCodigo };
globalThis.fetch = async (url) => {
  console.log('PEDIDO ' + url);
  if (String(url) !== '${LISTA}') throw new Error('rede bloqueada no teste');
  const modo = process.env.FALHA_DA_LISTA;
  if (modo === 'rede') throw new TypeError('fetch failed');
  return new Response(CORPOS[modo], { status: modo === 'http' ? 503 : 200 });
};
`, 'utf8');

async function portaLivre() {
  const s = net.createServer().listen(0, '127.0.0.1');
  await once(s, 'listening');
  const { port } = s.address();
  s.close();
  return port;
}

/** Sobe o servidor real com a lista falhando do jeito pedido. */
async function subir(modo) {
  const porta = await portaLivre();
  const env = { ...process.env, PORT: String(porta), APP_DADOS: path.join(pasta, modo), ENV_FILE: path.join(pasta, 'nao-existe.env'), GOOGLE_ROTAS_ATIVO: 'nao', FALHA_DA_LISTA: modo };
  for (const nome of ['DADOS_DIR', 'EXPORT_DIR', 'CACHE_DIR', 'PREFERENCIAS_DIR', 'GOOGLE_MAPS_ROUTES_API_KEY', 'NODE_OPTIONS', 'NODE_TEST_CONTEXT', 'CODIGO_DE_ENTRADA_DO_APP']) delete env[nome];
  const filho = spawn(process.execPath, ['--import', pathToFileURL(PRE).href, SERVIDOR], { env, stdio: ['ignore', 'pipe', 'ignore'] });
  const linhas = [];
  await new Promise((pronto, falhou) => {
    filho.on('exit', (c) => falhou(new Error(`servidor saiu com ${c}`)));
    createInterface({ input: filho.stdout }).on('line', (l) => { linhas.push(l); if (l.startsWith('Aplicação local')) pronto(); });
  });
  const origem = `http://127.0.0.1:${porta}`;
  const chamar = async (caminho, opcoes = {}) => {
    const r = await fetch(origem + caminho, { ...opcoes, headers: opcoes.method === 'POST' ? { 'Content-Type': 'application/json', Origin: origem } : {} });
    return { status: r.status, corpo: await r.json() };
  };
  return { chamar, pedidos: () => linhas.filter((l) => l.startsWith('PEDIDO ')).map((l) => l.slice(7)), parar: () => filho.kill() };
}

const lote = { method: 'POST', body: JSON.stringify({ codigos: ['2313302'] }) };

for (const [modo, mensagem] of [
  ['rede', 'Não foi possível conectar com o IBGE.'],
  ['http', 'O IBGE respondeu com erro e não entregou a informação.'],
  ['nao-json', FORMATO], ['objeto', FORMATO], ['vazia', FORMATO], ['item-nulo', FORMATO], ['sem-codigo', FORMATO],
]) {
  test(`servidor, lista do IBGE com falha (${modo}): frase simples e nenhum município`, async () => {
    const s = await subir(modo);
    try {
      for (const [caminho, opcoes] of [['/api/municipios?busca=falso'], ['/api/ufs'], ['/api/transferegov-irregularidades?codigo=2313302'], ['/api/lotes', lote]]) {
        const r = await s.chamar(caminho, opcoes);
        assert.equal(r.status, 503, caminho);
        assert.equal(r.corpo.mensagem, mensagem, caminho);
        assert.deepEqual(Object.keys(r.corpo).sort(), ['erro', 'mensagem'], `${caminho}: nada de itens, UFs, município ou lote`);
      }
      assert.doesNotMatch(JSON.stringify((await s.chamar('/api/lotes')).corpo), /2313302/, 'nenhum lote foi criado');
      assert.deepEqual([...new Set(s.pedidos())], [LISTA], 'nenhuma outra fonte foi consultada');
    } finally {
      s.parar();
    }
  });
}

test('página ligada ao servidor com falha: frase simples; detalhe técnico só na visualização detalhada', async () => {
  const s = await subir('objeto');
  try {
    const pagina = await abrirPagina({
      responder: async (url, opcoes) => {
        if (url === '/api/selecao') return { corpo: { municipios: [{ codigoIbge: '2313302', nome: 'Tauá', uf: 'CE', ufNome: 'Ceará' }], podeGravar: true, semPrefeitura: [] } };
        if (!/^\/api\/(municipios|ufs|lotes)/.test(url)) return undefined;
        return s.chamar(url, opcoes);
      },
    });
    const ver = (id, modo) => normalizar(textoVisivel(pagina.elemento(id), modo));
    const fraseSimples = (estado) => {
      assert.ok(ver(estado, 'simplificada').includes(FORMATO), `${estado}: ${ver(estado, 'simplificada')}`);
      assert.doesNotMatch(ver(estado, 'simplificada'), TECNICO);
    };
    const conferir = (estado) => {
      fraseSimples(estado);
      assert.equal(ver('busca-meta', 'simplificada'), '');
      assert.match(ver('busca-meta', 'detalhada'), /Detalhes técnicos.*formato inesperado/);
      assert.equal(pagina.elemento('busca-meta').querySelector('details').getAttribute('open'), null);
      pagina.elemento('busca-meta').replaceChildren();
    };

    await new Promise((r) => setTimeout(r, 500)); // a pagina pede as UFs ao abrir
    fraseSimples('busca-estado');

    pagina.elemento('busca').value = 'falso';
    await pagina.executar('buscarMunicipios()');
    assert.equal(pagina.executar('ultimosResultados.length'), 0, 'nenhum município na tela');
    conferir('busca-estado');

    await pagina.executar('iniciarLote()');
    fraseSimples('lote-estado');
  } finally {
    s.parar();
  }
});

test('lista antiga continua a mesma quando a atualização vem inválida', async () => {
  const uf = { microrregiao: { mesorregiao: { UF: { sigla: 'CE', nome: 'Ceará' } } } };
  const boa = Array.from({ length: 5000 }, (_, i) => ({ id: 2300000 + i, nome: `Cidade ${i}`, ...uf }));
  const fetchOriginal = globalThis.fetch;
  const agoraOriginal = Date.now;
  try {
    limparCacheEmMemoria();
    globalThis.fetch = async () => new Response(JSON.stringify(boa));
    const antes = await obterMunicipios();
    Date.now = () => agoraOriginal() + 8 * 24 * 60 * 60 * 1000;
    globalThis.fetch = async () => new Response('{}');
    const depois = await obterMunicipios();
    assert.equal(depois.meta.desatualizado, true);
    assert.equal(depois.meta.mensagemDesatualizado, FORMATO);
    assert.deepEqual(depois.itens, antes.itens);
  } finally {
    globalThis.fetch = fetchOriginal;
    Date.now = agoraOriginal;
    limparCacheEmMemoria();
  }
});

test('tabela do lote: fonte que falha só em campos (bloco não derrubado) mostra a explicação, sem texto técnico', async () => {
  const semDado = { status: 'indisponivel', valor: null, motivo: 'Nao foi possivel obter o RGF-Anexo 01 do RGF: Resposta do Siconfi em formato inesperado (sem a lista "items"). URL: https://x' };
  const consultar = criarConsultor({
    consultarMunicipio: async (c) => ({ municipio: { codigoIbge: c, nome: 'Tauá', uf: { sigla: 'CE' } }, populacao: { valor: 1, ano: 2026, dataReferencia: '01/07/2026' },
      indicadores: { percentualTransferenciasCorrentes: { status: 'indisponivel', anoReferencia: 2025, motivo: 'sem dado de 2025 para calcular: o IBGE não tem o componente.', componentes: {} } } }),
    consultarIndicadoresFiscais: async () => ({ percentualDespesaComPessoal: semDado, percentualDclSobreRcl: { status: 'ok', valor: 1 }, percentualDclSobreRclAjustada: { status: 'ok', valor: 1 } }),
    obterContextoCapag: async () => ({ contexto: {} }),
    buscarClassificacaoCapag: async () => ({ status: 'indisponivel', motivo: 'o codigo NAO foi encontrado na coluna "Codigo"' }),
    obterContextoCauc: async () => ({ contexto: {} }),
    buscarSituacaoCauc: async () => ({ status: 'ok', itens: [], resumo: {} }),
  });
  const lotes = criarGerenciadorDeLotes({ consultar, resolverMunicipio: () => ({ nome: 'Tauá', uf: 'CE' }) });
  const { id } = lotes.criar(['2313302']);
  await lotes.aguardar(id);

  const pagina = await abrirPagina();
  pagina.contexto.__l = lotes.obter(id);
  pagina.executar('renderLote(__l)');
  const linha = normalizar(textoVisivel(pagina.elemento('lote-corpo'), 'simplificada'));
  for (const frase of [
    'necessários para o percentual de transferências correntes.',
    'O Siconfi respondeu num formato inesperado.',
    'Este município não foi encontrado no arquivo da CAPAG.',
  ]) assert.ok(linha.includes(frase), `faltou “${frase}” em: ${linha}`);
  assert.match(linha, /parcial/);
  assert.doesNotMatch(linha, /[{}]|URL|items|sem dado de|coluna/);
  const titulos = pagina.elemento('lote-corpo').querySelectorAll('td').map((td) => td.getAttribute('title') ?? '');
  assert.doesNotMatch(titulos.join(' '), /URL|items|sem dado de|coluna/);
});

test('tabela do lote: município com falha total tem frase curta no mouse e o técnico só no detalhado, recolhido', async () => {
  const tecnico = 'TypeError: Cannot read properties of undefined {"url":"https://x"}';
  const lotes = criarGerenciadorDeLotes({ consultar: async () => { throw new Error(tecnico); }, resolverMunicipio: () => ({ nome: 'Tauá', uf: 'CE' }) });
  const { id } = lotes.criar(['2313302']);
  await lotes.aguardar(id);

  const pagina = await abrirPagina();
  pagina.contexto.__l = lotes.obter(id);
  pagina.executar('renderLote(__l)');
  const corpo = pagina.elemento('lote-corpo');
  const titulos = corpo.querySelectorAll('td').map((td) => td.getAttribute('title')).filter(Boolean);
  assert.ok(titulos.length >= 4);
  assert.deepEqual([...new Set(titulos)], ['Não foi possível consultar este município.']);
  assert.doesNotMatch(normalizar(textoVisivel(corpo, 'simplificada')), /TypeError|undefined|url|[{}]/);
  assert.ok(normalizar(textoVisivel(corpo, 'detalhada')).includes(`Detalhes técnicos ${tecnico}`));
  assert.equal(corpo.querySelector('details').getAttribute('open'), null);
});
