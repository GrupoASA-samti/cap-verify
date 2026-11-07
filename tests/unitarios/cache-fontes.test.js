// Testes do cache dos arquivos nacionais (sem rede, com relogio e esperas simulados).
import test from 'node:test';
import assert from 'node:assert/strict';
import { criarCacheDeContexto, congelarProfundo } from '../../src/app/cache-fontes.js';

const MIN = 60 * 1000;
const HORA = 60 * MIN;

/** Cria um cache de teste: relogio manual, esperas registradas e contagem de chamadas. */
function montar({ carregar, assinaturaAtual, ...resto } = {}) {
  const relogio = { t: 1_000_000 };
  const esperas = [];
  const chamadas = { carregar: 0, assinatura: 0 };
  let versao = 1;
  const cache = criarCacheDeContexto({
    nome: 'TESTE',
    carregar: async () => {
      chamadas.carregar++;
      if (carregar) return carregar(chamadas.carregar, versao);
      return { coletadoEm: new Date(relogio.t).toISOString(), recurso: { id: 'r1', last_modified: `v${versao}` }, dados: [1, 2, 3] };
    },
    assinaturaAtual: async () => {
      chamadas.assinatura++;
      if (assinaturaAtual) return assinaturaAtual(chamadas.assinatura);
      return `r1|v${versao}`;
    },
    assinaturaDoContexto: (c) => `${c.recurso.id}|${c.recurso.last_modified}`,
    agora: () => relogio.t,
    esperar: async (ms) => { esperas.push(ms); relogio.t += ms; },
    ...resto,
  });
  return { cache, relogio, esperas, chamadas, novaVersao: () => { versao++; } };
}

test('5 consultas seguidas carregam o arquivo uma unica vez', async () => {
  const { cache, chamadas } = montar();
  for (let i = 0; i < 5; i++) await cache.obter();
  assert.equal(chamadas.carregar, 1);
  assert.equal(chamadas.assinatura, 0, 'dentro do intervalo nao revalida');
  assert.equal(cache.estado().usosDoCache, 4);
});

test('consultas simultaneas compartilham a mesma carga', async () => {
  const { cache, chamadas } = montar();
  const respostas = await Promise.all([cache.obter(), cache.obter(), cache.obter(), cache.obter()]);
  assert.equal(chamadas.carregar, 1);
  assert.ok(respostas.every((r) => r.contexto === respostas[0].contexto), 'todas recebem o mesmo contexto');
});

test('apos 15 min revalida so os metadados e reaproveita se nada mudou', async () => {
  const { cache, relogio, chamadas } = montar();
  await cache.obter();
  relogio.t += 16 * MIN;
  const r = await cache.obter();
  assert.equal(chamadas.assinatura, 1);
  assert.equal(chamadas.carregar, 1, 'nao baixa de novo');
  assert.equal(r.cache.origem, 'cache-revalidado');
});

test('se o recurso mudou no CKAN, baixa de novo', async () => {
  const { cache, relogio, chamadas, novaVersao } = montar();
  await cache.obter();
  novaVersao();
  relogio.t += 16 * MIN;
  const r = await cache.obter();
  assert.equal(chamadas.carregar, 2);
  assert.equal(r.cache.origem, 'rede');
  assert.equal(r.contexto.recurso.last_modified, 'v2');
});

test('se a revalidacao falhar, usa a copia dentro do teto e avisa', async () => {
  const { cache, relogio } = montar({ assinaturaAtual: async () => { throw new Error('CKAN fora do ar'); } });
  await cache.obter();
  relogio.t += 20 * MIN;
  const r = await cache.obter();
  assert.equal(r.cache.origem, 'cache-sem-revalidar');
  assert.match(r.cache.aviso, /CKAN fora do ar/);
  assert.ok(r.cache.coletadoEm, 'a data real de coleta do arquivo acompanha o aviso');
});

test('passado o teto de 24 h baixa de novo, mesmo sem mudanca', async () => {
  const { cache, relogio, chamadas } = montar();
  await cache.obter();
  relogio.t += 25 * HORA;
  const r = await cache.obter();
  assert.equal(chamadas.carregar, 2);
  assert.equal(r.cache.origem, 'rede');
});

test('falha de rede: 3 tentativas com esperas de 1 s e 3 s, e depois funciona', async () => {
  const { cache, esperas, chamadas } = montar({
    carregar: async (n) => {
      if (n < 3) throw new Error('fetch failed');
      return { coletadoEm: 'x', recurso: { id: 'r1', last_modified: 'v1' } };
    },
  });
  const r = await cache.obter();
  assert.equal(chamadas.carregar, 3);
  assert.deepEqual(esperas, [1000, 3000]);
  assert.equal(r.cache.tentativas, 3);
});

test('falha total guarda a falha por 30 s (nao martela o portal) e depois tenta de novo', async () => {
  const { cache, relogio, chamadas, esperas } = montar({ carregar: async () => { throw new Error('fetch failed'); } });
  await assert.rejects(cache.obter(), /fetch failed.*3 tentativas/);
  assert.equal(chamadas.carregar, 3);
  const esperasDaPrimeira = esperas.length;
  // Dentro de 30 s: nao chama a rede de novo.
  await assert.rejects(cache.obter(), /fetch failed/);
  assert.equal(chamadas.carregar, 3, 'nenhuma chamada nova dentro dos 30 s');
  assert.equal(esperas.length, esperasDaPrimeira);
  // Depois de 30 s: tenta de novo.
  relogio.t += 31 * 1000;
  await assert.rejects(cache.obter(), /fetch failed/);
  assert.equal(chamadas.carregar, 6);
});

test('falha estrutural (arquivo sem a estrutura esperada) nao repete tentativas', async () => {
  const { cache, chamadas } = montar({
    carregar: async () => ({ coletadoEm: 'x', ok: false, falhaDeRede: false, motivo: 'sem cabecalho' }),
    contextoComFalha: (c) => c.ok === false,
    falhaDeRede: (c) => c.falhaDeRede === true,
  });
  const r = await cache.obter();
  assert.equal(chamadas.carregar, 1);
  assert.equal(r.contexto.motivo, 'sem cabecalho');
  await cache.obter();
  assert.equal(chamadas.carregar, 1, 'a falha fica guardada por 30 s');
});

test('falha de rede devolvida como contexto (CAUC) tambem tem tentativas', async () => {
  const { cache, chamadas } = montar({
    carregar: async (n) => (n < 2 ? { coletadoEm: 'x', ok: false, falhaDeRede: true, motivo: 'rede' } : { coletadoEm: 'y', ok: true, recurso: { id: 'r1', last_modified: 'v1' } }),
    contextoComFalha: (c) => c.ok === false,
    falhaDeRede: (c) => c.falhaDeRede === true,
  });
  const r = await cache.obter();
  assert.equal(chamadas.carregar, 2);
  assert.equal(r.contexto.ok, true);
});

test('versao nova no CKAN mas download falha: usa a copia anterior e avisa', async () => {
  const { cache, relogio, novaVersao } = montar({
    carregar: async (n, versao) => {
      if (n > 1) throw new Error('timeout');
      return { coletadoEm: 'antiga', recurso: { id: 'r1', last_modified: `v${versao}` } };
    },
  });
  await cache.obter();
  novaVersao();
  relogio.t += 16 * MIN;
  const r = await cache.obter();
  assert.equal(r.cache.origem, 'cache-sem-revalidar');
  assert.match(r.cache.aviso, /versao nova.*download falhou/i);
  assert.equal(r.contexto.coletadoEm, 'antiga');
});

test('o contexto em cache e congelado: nao da para altera-lo por engano', async () => {
  const { cache } = montar();
  const { contexto } = await cache.obter();
  assert.throws(() => contexto.dados.push(4), TypeError);
  assert.throws(() => { contexto.recurso.id = 'outro'; }, TypeError);
});

test('congelarProfundo congela objetos e arrays aninhados', () => {
  const o = congelarProfundo({ a: [{ b: 1 }], c: { d: [1, 2] } });
  assert.ok(Object.isFrozen(o) && Object.isFrozen(o.a) && Object.isFrozen(o.a[0]) && Object.isFrozen(o.c.d));
});
