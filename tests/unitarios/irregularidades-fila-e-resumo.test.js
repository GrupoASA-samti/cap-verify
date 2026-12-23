// Fila unica do Transferegov, resumo por municipio e o lote que os usa. Sem rede: o "conector" aqui e uma funcao falsa.
import test from 'node:test';
import assert from 'node:assert/strict';
import { criarFilaDeIrregularidades, FALHAS_SEGUIDAS, MOTIVO_DA_PARADA } from '../../src/app/irregularidades-fila.js';
import { resumirIrregularidades, AVISO_SEM_REGISTRO, AVISO_DAS_DATAS } from '../../src/app/irregularidades-resumo.js';
import { criarGerenciadorDeLotes } from '../../src/app/lote.js';

const assentar = async () => { for (let i = 0; i < 5; i += 1) await new Promise((r) => setImmediate(r)); };
const municipio = (n) => ({ codigoIbge: `230000${n}`, nome: `Cidade ${n}`, uf: 'CE' });
const ok = (extra = {}) => ({ status: 'ok', registros: [], coletadoEm: '2026-12-21T12:00:00.000Z', ...extra });
const falha = () => ({ status: 'indisponivel', motivo: 'fora do ar', registros: null, coletadoEm: '2026-12-21T12:00:00.000Z' });

/** Fila com consultas que o teste responde a mao e relogio simulado. */
function montar() {
  const relogio = { t: 0 };
  const esperas = [];
  const abertas = []; // { codigo, responder }
  const chamadas = [];
  const fila = criarFilaDeIrregularidades({
    consultar: (m) => new Promise((responder) => { chamadas.push(m.codigoIbge); abertas.push({ codigo: m.codigoIbge, responder }); }),
    agora: () => relogio.t,
    esperar: async (ms) => { esperas.push(ms); relogio.t += ms; },
  });
  const responder = async (resultado) => { abertas.shift().responder(resultado); await assentar(); };
  return { fila, relogio, esperas, abertas, chamadas, responder };
}

test('uma consulta por vez, com pausa entre elas; o avulso passa a frente do lote e o mesmo municipio nao duplica', async () => {
  const { fila, esperas, abertas, chamadas, responder } = montar();
  const um = fila.pedir(municipio(1), { lote: 'a' });
  fila.pedir(municipio(2), { lote: 'a' });
  fila.pedir(municipio(3), { lote: 'a' });
  const avulso = fila.pedir(municipio(3));
  await assentar();
  assert.equal(abertas.length, 1);
  await responder(ok());
  await responder(ok());
  await responder(ok());
  assert.deepEqual(chamadas, ['2300001', '2300003', '2300002']);
  assert.deepEqual(esperas, [3000, 3000]);
  assert.equal((await um).status, 'ok');
  assert.equal((await avulso).status, 'ok');
});

test('resultado recente e reaproveitado; "novo", resultado vencido ou falha consultam de novo', async () => {
  const { fila, relogio, chamadas, responder } = montar();
  fila.pedir(municipio(1));
  await assentar();
  await responder(ok());
  assert.equal((await fila.pedir(municipio(1))).status, 'ok');
  assert.equal(chamadas.length, 1);
  fila.pedir(municipio(1), { novo: true });
  await assentar();
  await responder(falha());
  assert.equal(chamadas.length, 2);
  relogio.t += 16 * 60_000;
  fila.pedir(municipio(1));
  await assentar();
  assert.equal(chamadas.length, 3);
  await responder(falha());
  fila.pedir(municipio(1));
  await assentar();
  assert.equal(chamadas.length, 4, 'falha nao e guardada');
});

test('depois de falhas seguidas, o que o lote esperava nao e consultado; um lote novo volta a tentar', async () => {
  const { fila, chamadas, responder } = montar();
  const pedidos = [1, 2, 3, 4, 5].map((n) => fila.pedir(municipio(n), { lote: 'a' }));
  await assentar();
  for (let i = 0; i < FALHAS_SEGUIDAS; i += 1) await responder(falha());
  assert.equal(chamadas.length, FALHAS_SEGUIDAS);
  for (const r of await Promise.all(pedidos.slice(FALHAS_SEGUIDAS))) {
    assert.equal(r.naoConsultado, true);
    assert.equal(r.motivo, MOTIVO_DA_PARADA);
    assert.equal(r.registros, null);
  }
  fila.novaRodada();
  fila.pedir(municipio(4), { lote: 'b' });
  await assentar();
  assert.equal(chamadas.length, FALHAS_SEGUIDAS + 1);
});

test('cancelar o lote tira so o que era dele; a consulta em andamento termina', async () => {
  const { fila, chamadas, responder } = montar();
  const a = fila.pedir(municipio(1), { lote: 'a' });
  const b = fila.pedir(municipio(2), { lote: 'a' });
  const c = fila.pedir(municipio(3), { lote: 'b' });
  await assentar();
  fila.cancelarLote('a');
  assert.equal(await b, null);
  await responder(ok());
  await responder(ok());
  assert.equal((await a).status, 'ok');
  assert.equal((await c).status, 'ok');
  assert.deepEqual(chamadas, ['2300001', '2300003']);
});

test('excecao do conector vira indisponivel, sem resultado inventado', async () => {
  const fila = criarFilaDeIrregularidades({ consultar: async () => { throw new Error('rede'); } });
  const r = await fila.pedir(municipio(1));
  assert.equal(r.status, 'indisponivel');
  assert.equal(r.registros, null);
});

const registro = (situacao, eventos, cnpj = '00.000.000/0001-91') => ({
  dataDoRegistro: '01/01/2000', situacao, cnpj, eventos: eventos && eventos.map(([evento, dataInformada]) => ({ evento, dataInformada })),
});

test('resumo: excluidas e em aberto com as datas dos eventos, nunca a Data do Registro', () => {
  const registros = [
    ...Array.from({ length: 7 }, () => registro('Inadimplência Excluída', [['Inadimplência Excluída', '10/03/2025'], ['Inadimplente', '01/02/2024']])),
    registro('Inadimplência Excluída', [['Inadimplência Excluída', '16/09/2026']]),
    registro('Inadimplente', [['Inadimplente', '03/02/2026'], ['Inclusão', '01/01/2020']]),
    // reincluido: vale o evento "Inadimplente" mais recente dele
    registro('Inadimplente', [['Inadimplente', '12/12/2025'], ['Inadimplência Excluída', '01/06/2025'], ['Inadimplente', '01/01/2024']]),
  ];
  const r = resumirIrregularidades(ok({ registros, total: 10 }));
  assert.equal(r.texto, '8 inadimplências excluídas, última exclusão em 16/09/2026; 2 em aberto desde 12/12/2025');
  assert.doesNotMatch(r.texto, /2000/);
  assert.deepEqual(r.avisos, [AVISO_DAS_DATAS]);
});

test('resumo: outra situacao pelo nome, datas faltando, varios CNPJs e leitura parcial', () => {
  const registros = [
    registro('Inadimplente', null),
    registro('Inadimplente', [['Inadimplente', '05/05/2026']], '11.111.111/0001-91'),
    registro('Impugnado', []),
  ];
  const r = resumirIrregularidades(ok({ status: 'parcial', motivo: 'Há 40 registros.', registros, total: 40 }));
  assert.equal(r.texto, 'Nos 3 registros lidos, de 40: 2 em aberto desde 05/05/2026 (data não obtida para 1); 1 em outra situação (Impugnado)');
  assert.equal(r.status, 'parcial');
  assert.equal(r.avisos[0], 'Há 40 registros.');
  assert.match(r.avisos[1], /2 CNPJs/);
});

test('resumo: sem registro mostra SICONV OK junto do aviso; parcial, falha e "nao consultado" nunca viram OK', () => {
  const vazio = resumirIrregularidades(ok());
  assert.equal(vazio.texto, 'SICONV OK — ausência de registros não comprova regularidade');
  assert.deepEqual(vazio.avisos, [AVISO_SEM_REGISTRO]);
  for (const outro of [{ ...ok(), status: 'parcial', motivo: 'x' }, falha(), { ...falha(), naoConsultado: true }]) {
    assert.doesNotMatch(resumirIrregularidades(outro).texto, /OK/);
  }
  assert.equal(resumirIrregularidades(falha()).texto, 'Consulta não concluída');
  assert.equal(resumirIrregularidades({ ...falha(), naoConsultado: true }).status, 'nao-consultado');
});

// ------------------------------------------------------------------ lote
const fontes = () => ({ blocos: ['ibge', 'siconfi', 'capag', 'cauc'].map((id) => ({ id, status: 'ok' })) });

function loteCom(consultarTransferegov) {
  const fila = criarFilaDeIrregularidades({ consultar: consultarTransferegov, pausaMs: 0 });
  return criarGerenciadorDeLotes({
    consultar: async () => fontes(),
    resolverMunicipio: (c) => ({ nome: `Cidade ${c}`, uf: 'CE' }),
    limites: { intervaloEntreIniciosMs: 0 },
    irregularidades: fila,
  });
}

test('o lote termina as quatro fontes sem esperar o Transferegov travado, e pode ser cancelado', async () => {
  const g = loteCom(() => new Promise(() => {}));
  const { id } = g.criar(['2300001', '2300002']);
  await g.aguardar(id);
  let lote = g.obter(id);
  assert.equal(lote.estado, 'concluido');
  assert.equal(lote.transferegovPendentes, 2);
  assert.deepEqual(lote.itens.map((i) => i.transferegov.estado), ['consultando', 'na-fila']);
  lote = g.cancelar(id);
  assert.equal(lote.itens[1].transferegov.estado, 'cancelado');
  assert.equal(lote.transferegovPendentes, 1, 'a consulta em andamento termina');
  assert.equal(g.obterResultado(id, '2300001').transferegov.estado, 'consultando');
});

test('falha do Transferegov nao muda as fontes; o resumo vai no item e o resultado completo so no detalhe', async () => {
  const g = loteCom(async (m) => {
    if (m.codigoIbge === '2300001') throw new Error('fora do ar');
    return ok({ registros: [registro('Inadimplente', [['Inadimplente', '02/05/2025']])], total: 1 });
  });
  const { id } = g.criar(['2300001', '2300002']);
  await g.aguardar(id);
  await assentar();
  await assentar();
  const lote = g.obter(id);
  assert.equal(lote.transferegovPendentes, 0);
  assert.equal(lote.comAlgumaFonteIndisponivel, 0);
  assert.equal(lote.itens[0].transferegov.resumo.status, 'indisponivel');
  assert.equal(lote.itens[1].transferegov.resumo.texto, '1 em aberto desde 02/05/2025');
  assert.doesNotMatch(JSON.stringify(lote), /00\.000\.000/, 'o acompanhamento do lote nao carrega os registros');
  assert.equal(g.obterResultado(id, '2300002').transferegov.dados.registros.length, 1);
  assert.ok(!('transferegov' in g.obterResultados(id)['2300002']), 'a planilha nao recebe o Transferegov automatico');
});

test('consulta avulsa bem-sucedida atualiza o lote que tem o municipio; falha nao substitui', async () => {
  const lotes = loteCom(async () => falha());
  const { id } = lotes.criar(['2300001']);
  await assentar();
  lotes.atualizarIrregularidade('2300001', { ...falha(), resumo: resumirIrregularidades(falha()) });
  assert.equal(lotes.obter(id).itens[0].transferegov.resumo.status, 'indisponivel');
  lotes.atualizarIrregularidade('2300001', { ...ok(), resumo: resumirIrregularidades(ok()) });
  assert.equal(lotes.obter(id).itens[0].transferegov.resumo.status, 'ok');
  assert.equal(lotes.obter(id).itens[0].transferegov.resumo.status, 'ok');
  lotes.atualizarIrregularidade('2300001', { ...falha(), resumo: resumirIrregularidades(falha()) });
  assert.equal(lotes.obter(id).itens[0].transferegov.resumo.status, 'ok');
});
