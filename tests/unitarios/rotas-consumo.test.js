// Consumo de cada rota: o que nao foi enviado nao conta; o que foi iniciado conta UMA vez, mesmo sem resposta. Servico e
// pagina de verdade, contador em pasta temporaria e "Google falso": sem rede, sem chave e sem chamada real.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { criarContador } from '../../src/app/rotas-contador.js';
import { criarServicoRotasGoogle, ErroRotas } from '../../src/app/rotas-google.js';
import { calcularDistancia } from '../../src/connectors/google-rotas/index.js';
import { extrairSedesECapitais } from '../../src/connectors/localidades-ibge/localidades.js';
import { montarZipDeLocalidades, CONTAGENS_DE_TESTE } from './suporte-localidades.js';
import { abrirPagina, textoVisivel, normalizar } from './suporte-dom.js';

const pastas = [];
afterEach(async () => { for (const p of pastas.splice(0)) await rm(p, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

const LOCALIDADES = extrairSedesECapitais(montarZipDeLocalidades(), { contagens: CONTAGENS_DE_TESTE });
const TAUA = { codigoIbge: '2313302', nome: 'Tauá', uf: 'CE' };
const FORTALEZA = { codigoIbge: '2304400', nome: 'Fortaleza', uf: 'CE' };
const SEM_PONTO = { codigoIbge: '1234567', nome: 'Sem Ponto', uf: 'CE' };
const CAPITAL_TXT = 'Não consumiu chamada.';
const CONTADA = 'Chamada contabilizada pelo app; não confirma cobrança do Google.';
const INCERTA = 'Considerada consumida pelo app; o Google não confirmou o resultado.';
const json = (corpo, status = 200) => new Response(JSON.stringify(corpo), { status });
const OK = () => json({ routes: [{ distanceMeters: 330_480 }] });

/** Servico real + conector real; `rede` e o fetch falso que o conector usa. A pagina fala com o servico por `responder`. */
async function montar(rede, { chave = 'CHAVE-FALSA-DE-TESTE-1234567890', localidades = async () => LOCALIDADES } = {}) {
  const pasta = await mkdtemp(path.join(tmpdir(), 'rotas-consumo-'));
  pastas.push(pasta);
  const contador = criarContador({ pasta });
  await contador.inicializar();
  let envios = 0;
  const servico = criarServicoRotasGoogle({
    configuracao: { ativo: true, chave },
    contador,
    obterLocalidades: localidades,
    calcularDistancia: (p) => calcularDistancia({ ...p, fetch: async () => { envios += 1; return rede(); } }),
    obterMunicipios: async () => ({ itens: [TAUA, FORTALEZA, SEM_PONTO] }),
    esperar: async () => {},
  });
  const responder = async (url, opcoes) => {
    try {
      if (url === '/api/selecao') return { corpo: { municipios: [], podeGravar: true, semPrefeitura: [] } };
      if (url === '/api/rotas-google/estado') return { corpo: await servico.estado() };
      if (url === '/api/rotas-google/verificar-lote') return { corpo: await servico.verificarLote(JSON.parse(opcoes.body).codigos) };
      if (url.startsWith('/api/rotas-google/consulta/')) return { corpo: await servico.consultar(url.split('/').at(-1)) };
    } catch (erro) {
      if (erro instanceof ErroRotas) return { status: erro.status, corpo: { erro: erro.message, codigo: erro.codigo } };
      throw erro;
    }
    return undefined;
  };
  const contados = async () => (await contador.estado()).contagem;
  return { responder, contados, envios: () => envios };
}

const esperar = async (condicao) => { for (let i = 0; i < 400 && !condicao(); i += 1) await new Promise((r) => setTimeout(r, 5)); };
/** Consulta um municipio pela pagina e devolve o texto da linha dele. */
async function linhaDepoisDeConsultar(responder, m) {
  const pagina = await abrirPagina({ responder });
  const linha = () => normalizar(textoVisivel(pagina.elemento('rotas-corpo'), 'simplificada'));
  pagina.contexto.__m = m;
  pagina.executar('rotasJuntoComAConsulta([__m])');
  await esperar(() => /consum|contabiliz/i.test(linha()));
  return linha();
}

for (const [nome, municipio, rede, opcoes, texto, contados, motivo] of [
  ['capital', FORTALEZA, OK, {}, CAPITAL_TXT, 0, /própria capital/],
  ['sem coordenadas', SEM_PONTO, OK, {}, CAPITAL_TXT, 0, /não tem coordenada/],
  ['coordenada inválida', TAUA, OK, { localidades: async () => ({ ...LOCALIDADES, sedes: { ...LOCALIDADES.sedes, [TAUA.codigoIbge]: { uf: 'CE' } } }) }, CAPITAL_TXT, 0, /não tem coordenada/],
  ['sem chave', TAUA, OK, { chave: '' }, CAPITAL_TXT, 0, /chave do Google não está configurada/],
  ['sucesso', TAUA, OK, {}, CONTADA, 1, /330,5 km/],
  ['erro respondido pelo Google', TAUA, () => json({ error: { status: 'INTERNAL' } }, 500), {}, CONTADA, 1, /respondeu com erro/],
  ['conexão sem resposta', TAUA, () => { throw new TypeError('fetch failed'); }, {}, INCERTA, 1, /Não foi possível falar com o Google/],
]) {
  test(`consumo, ${nome}: ${contados} chamada(s) no contador`, async () => {
    const s = await montar(rede, opcoes);
    const linha = await linhaDepoisDeConsultar(s.responder, municipio);
    assert.ok(linha.includes(texto), linha);
    assert.match(linha, motivo);
    assert.equal(await s.contados(), contados);
    assert.equal(s.envios(), contados, 'um envio por chamada contada, sem repetição');
    assert.doesNotMatch(linha, /token|cobrad/i);
  });
}

test('limite mensal atingido: não envia, não conta a mais e diz que não consumiu', async () => {
  const s = await montar(OK);
  const comLimiteAtingido = async (url, opcoes) => (url.startsWith('/api/rotas-google/consulta/')
    ? { status: 429, corpo: { erro: 'Limite mensal atingido.', codigo: 'CONTADOR_LIMITE' } }
    : s.responder(url, opcoes));
  const linha = await linhaDepoisDeConsultar(comLimiteAtingido, TAUA);
  assert.ok(linha.includes(CAPITAL_TXT), linha);
  assert.equal(await s.contados(), 0);
});

test('sem resposta do servidor local, ou cancelada com o pedido em andamento: considerada consumida; o resto da fila, não', async () => {
  const s = await montar(OK);
  const semResposta = async (url, opcoes) => {
    if (url.startsWith('/api/rotas-google/consulta/')) throw new TypeError('conexão caiu');
    return s.responder(url, opcoes);
  };
  assert.ok((await linhaDepoisDeConsultar(semResposta, TAUA)).includes('Considere consumida'));

  const cancelada = async (url, opcoes) => {
    if (url.startsWith('/api/rotas-google/consulta/')) throw Object.assign(new Error('abortada'), { name: 'AbortError' });
    return s.responder(url, opcoes);
  };
  const pagina = await abrirPagina({ responder: cancelada });
  pagina.contexto.__g = [TAUA, FORTALEZA];
  pagina.executar('rotasJuntoComAConsulta(__g)');
  const linhas = () => pagina.elemento('rotas-corpo').filhos.map((tr) => normalizar(textoVisivel(tr, 'simplificada')));
  await esperar(() => linhas().length === 2 && linhas().every((l) => /consum/i.test(l)));
  assert.match(linhas()[0], /indisponível.*Considere consumida/);
  assert.match(linhas()[1], /cancelada antes do envio.*Não consumiu chamada/);
});
