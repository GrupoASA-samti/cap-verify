// Testes do gerenciador de lotes (sem rede): concorrencia, isolamento de falhas, validacao e cancelamento.
import test from 'node:test';
import assert from 'node:assert/strict';
import { criarGerenciadorDeLotes, ErroDeLote } from '../../src/app/lote.js';

const MUNICIPIOS = {
  2313302: { nome: 'Tauá', uf: 'CE' },
  2312908: { nome: 'Sobral', uf: 'CE' },
  5101837: { nome: 'Boa Esperança do Norte', uf: 'MT' },
  3550308: { nome: 'São Paulo', uf: 'SP' },
  1303908: { nome: 'São Paulo de Olivença', uf: 'AM' },
  5300108: { nome: 'Brasília', uf: 'DF', semPrefeitura: true },
};
const resolver = (c) => MUNICIPIOS[c] ?? null;
const blocos = (status = 'ok') => ({ blocos: ['ibge', 'siconfi', 'capag', 'cauc'].map((id) => ({ id, status })) });

/** Gerenciador com tempo simulado: `esperar` avanca o relogio sem esperar de verdade. */
function montar(consultar, limites = {}) {
  const relogio = { t: 0 };
  const esperas = [];
  const g = criarGerenciadorDeLotes({
    consultar,
    resolverMunicipio: resolver,
    limites,
    agora: () => relogio.t,
    esperar: async (ms) => { esperas.push(ms); relogio.t += ms; },
  });
  return { g, relogio, esperas };
}

test('processa todos os municipios e guarda o resultado de cada um', async () => {
  const { g } = montar(async (c) => ({ codigoIbge: c, ...blocos() }));
  const inicial = g.criar(['2313302', '2312908', '5101837']);
  assert.equal(inicial.total, 3);
  assert.equal(inicial.estado, 'em-andamento');
  await g.aguardar(inicial.id);
  const fim = g.obter(inicial.id);
  assert.equal(fim.estado, 'concluido');
  assert.equal(fim.concluidos, 3);
  assert.deepEqual(fim.itens.map((i) => i.estado), ['concluido', 'concluido', 'concluido']);
  assert.equal(g.obterResultado(inicial.id, '2312908').codigoIbge, '2312908');
  assert.equal(g.obterResultado(inicial.id, '9999999'), null);
});

test('nunca passa de 2 municipios ao mesmo tempo', async () => {
  let ativos = 0;
  let maximo = 0;
  const { g } = montar(async (c) => {
    ativos++;
    maximo = Math.max(maximo, ativos);
    await new Promise((r) => setTimeout(r, 15));
    ativos--;
    return { codigoIbge: c, ...blocos() };
  });
  const l = g.criar(['2313302', '2312908', '5101837', '3550308', '1303908']);
  await g.aguardar(l.id);
  assert.equal(maximo, 2);
  assert.equal(g.obter(l.id).concluidos, 5);
});

test('espaca o inicio dos municipios pelo intervalo configurado (tempo real, intervalo curto)', async () => {
  const inicios = [];
  const g = criarGerenciadorDeLotes({
    consultar: async (c) => { inicios.push(Date.now()); return { codigoIbge: c, ...blocos() }; },
    resolverMunicipio: resolver,
    limites: { intervaloEntreIniciosMs: 60 },
  });
  const l = g.criar(['2313302', '2312908', '5101837', '3550308']);
  await g.aguardar(l.id);
  assert.equal(inicios.length, 4);
  for (let i = 1; i < inicios.length; i++) {
    // 5 ms de folga: os temporizadores do Node podem disparar um pouco antes.
    assert.ok(inicios[i] - inicios[i - 1] >= 55, `inicio ${i} veio so ${inicios[i] - inicios[i - 1]} ms depois do anterior`);
  }
});

test('o intervalo padrao entre inicios e de 300 ms e a concorrencia padrao e 2', () => {
  const { g } = montar(async () => ({ ...blocos() }));
  assert.equal(g.limites().intervaloEntreIniciosMs, 300);
  assert.equal(g.limites().concorrencia, 2);
  assert.equal(g.limites().maximo, 30);
});

test('falha em um municipio nao interrompe os demais', async () => {
  const { g } = montar(async (c) => {
    if (c === '2312908') throw new Error('queda de rede simulada');
    return { codigoIbge: c, ...blocos() };
  });
  const l = g.criar(['2313302', '2312908', '5101837']);
  await g.aguardar(l.id);
  const fim = g.obter(l.id);
  assert.equal(fim.estado, 'concluido');
  assert.deepEqual(fim.itens.map((i) => i.estado), ['concluido', 'erro', 'concluido']);
  assert.match(fim.itens[1].erro, /queda de rede simulada/);
  assert.equal(fim.concluidos, 3);
});

test('uma fonte indisponivel aparece no resumo sem afetar as outras', async () => {
  const { g } = montar(async (c) => ({
    codigoIbge: c,
    blocos: [
      { id: 'ibge', status: 'ok' },
      { id: 'siconfi', status: 'ok' },
      { id: 'capag', status: c === '5101837' ? 'indisponivel' : 'ok', motivo: 'municipio nao esta na planilha' },
      { id: 'cauc', status: 'ok' },
    ],
  }));
  const l = g.criar(['2313302', '5101837']);
  await g.aguardar(l.id);
  const fim = g.obter(l.id);
  assert.equal(fim.comAlgumaFonteIndisponivel, 1);
  assert.equal(fim.itens[1].fontes.capag.status, 'indisponivel');
  assert.equal(fim.itens[1].fontes.cauc.status, 'ok');
  assert.equal(fim.itens[0].fontes.capag.status, 'ok');
});

test('validacao: lista vazia, codigo invalido, desconhecido, sem prefeitura e lote grande', () => {
  const { g } = montar(async () => ({ ...blocos() }));
  assert.throws(() => g.criar([]), ErroDeLote);
  assert.throws(() => g.criar('2313302'), ErroDeLote);
  assert.throws(() => g.criar(['abc']), /invalido/);
  assert.throws(() => g.criar([2313302]), /invalido/, 'numero (nao texto) e recusado');
  assert.throws(() => g.criar(['9999999']), /nao existe/);
  assert.throws(() => g.criar(['5300108']), /nao tem prefeitura/);
  const muitos = Array.from({ length: 31 }, (_, i) => String(1000000 + i));
  assert.throws(() => g.criar(muitos), /maximo 30/);
});

test('codigos repetidos sao tratados uma vez so', async () => {
  const { g } = montar(async (c) => ({ codigoIbge: c, ...blocos() }));
  const l = g.criar(['2313302', '2313302', '2312908']);
  assert.equal(l.total, 2);
  await g.aguardar(l.id);
});

test('so um lote por vez (409) e depois que termina um novo pode comecar', async () => {
  let liberar;
  const trava = new Promise((r) => { liberar = r; });
  const { g } = montar(async (c) => { await trava; return { codigoIbge: c, ...blocos() }; });
  const l1 = g.criar(['2313302']);
  assert.throws(() => g.criar(['2312908']), (e) => e instanceof ErroDeLote && e.status === 409);
  liberar();
  await g.aguardar(l1.id);
  const l2 = g.criar(['2312908']);
  await g.aguardar(l2.id);
  assert.equal(g.obter(l2.id).estado, 'concluido');
});

test('cancelar: os que ainda nao comecaram ficam cancelados e os em andamento terminam', async () => {
  let liberar;
  const trava = new Promise((r) => { liberar = r; });
  const { g } = montar(async (c) => { await trava; return { codigoIbge: c, ...blocos() }; });
  const l = g.criar(['2313302', '2312908', '5101837', '3550308']);
  await new Promise((r) => setTimeout(r, 20)); // os 2 primeiros ja comecaram
  g.cancelar(l.id);
  liberar();
  await g.aguardar(l.id);
  const fim = g.obter(l.id);
  assert.equal(fim.estado, 'cancelado');
  assert.deepEqual(fim.itens.map((i) => i.estado), ['concluido', 'concluido', 'cancelado', 'cancelado']);
});

test('cancelar depois que todos ja comecaram: o lote termina como concluido, nao como cancelado', async () => {
  let liberar;
  const trava = new Promise((r) => { liberar = r; });
  const { g } = montar(async (c) => { await trava; return { codigoIbge: c, ...blocos() }; });
  const l = g.criar(['2313302', '2312908']); // concorrencia 2: os dois comecam
  await new Promise((r) => setTimeout(r, 20));
  g.cancelar(l.id);
  liberar();
  await g.aguardar(l.id);
  const fim = g.obter(l.id);
  assert.deepEqual(fim.itens.map((i) => i.estado), ['concluido', 'concluido']);
  assert.equal(fim.estado, 'concluido');
});

test('guarda so os ultimos lotes e nunca descarta o que esta em andamento', async () => {
  const { g } = montar(async (c) => ({ codigoIbge: c, ...blocos() }), { maxLotesGuardados: 2 });
  const ids = [];
  for (const c of ['2313302', '2312908', '5101837']) {
    const l = g.criar([c]);
    ids.push(l.id);
    await g.aguardar(l.id);
  }
  assert.equal(g.obter(ids[0]), null, 'o mais antigo foi descartado');
  assert.ok(g.obter(ids[1]) && g.obter(ids[2]));
  assert.equal(g.atual().id, ids[2]);
});

test('snapshot nao carrega o resultado completo de cada municipio (so o resumo por fonte)', async () => {
  const { g } = montar(async (c) => ({ codigoIbge: c, ...blocos(), grande: 'x'.repeat(10_000) }));
  const l = g.criar(['2313302']);
  await g.aguardar(l.id);
  const texto = JSON.stringify(g.obter(l.id));
  assert.ok(texto.length < 3000, `snapshot com ${texto.length} caracteres`);
  assert.ok(!texto.includes('xxxxxxxx'));
});
