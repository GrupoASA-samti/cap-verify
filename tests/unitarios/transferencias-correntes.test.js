// Testes do indicador A (IBGE): "Transferencias correntes (Percentual em relacao as receitas correntes brutas
// realizadas)", CALCULADO a partir de dois componentes oficiais. Sem rede: o fetch e simulado.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buscarTransferenciasCorrentes, codigoDeSeisDigitos, montarUrl, ANO_DE_REFERENCIA, ID_DO_NUMERADOR, ID_DO_DENOMINADOR,
  ROTULO_OFICIAL, FORMULA, PESQUISA,
} from '../../src/connectors/ibge/transferencias-correntes.js';

const AGORA = () => new Date('2026-11-14T13:00:00.000Z');

/** Resposta no formato real da API: lista de { id, res: [{ localidade, res: { ano: valor } }] }. */
const AUSENTE = Symbol('componente ausente na resposta');
const resposta = (codigo6, { num = '412518643.81', den = '478576619.3', ano = 2025, so } = {}) => {
  const bloco = (id, valor) => ({ id, res: valor === AUSENTE ? [] : [{ localidade: codigo6, res: { [ano]: valor }, notas: { [ano]: null } }] });
  const itens = [bloco(ID_DO_DENOMINADOR, den), bloco(ID_DO_NUMERADOR, num)];
  return so ? itens.filter((b) => so.includes(b.id)) : itens;
};

const fetchCom = (corpo, { ok = true, status = 200 } = {}) => {
  const chamadas = [];
  const f = async (url, init) => {
    chamadas.push({ url, init });
    return { ok, status, json: async () => { if (corpo instanceof Error) throw corpo; return corpo; } };
  };
  f.chamadas = chamadas;
  return f;
};

const buscar = (codigo, corpo, opcoes = {}, resp = {}) => buscarTransferenciasCorrentes(codigo, { fetch: fetchCom(corpo, resp), agora: AGORA, ...opcoes });

// ------------------------------------------------------------------ o caso real de Taua
test('Taua 2025: 412.518.643,81 / 478.576.619,30 x 100 = 86,2% (calculado, com rastreabilidade completa)', async () => {
  const r = await buscar('2313302', resposta('231330'));
  assert.equal(r.status, 'ok');
  assert.equal(r.valor, 86.2);
  assert.ok(Math.abs(r.valorSemArredondar - 86.19699065394772) < 1e-9);
  assert.equal(r.anoReferencia, 2025);
  assert.equal(r.unidade, '%');
  assert.equal(r.rotulo, 'Transferências correntes (Percentual em relação às receitas correntes brutas realizadas)');
  assert.equal(r.rotulo, ROTULO_OFICIAL);
  assert.equal(r.formula, FORMULA);
  assert.match(r.formula, /transferências correntes brutas realizadas ÷ total das receitas correntes brutas realizadas × 100/);
  assert.match(r.metodo, /calculado a partir dos componentes oficiais/);
  assert.match(r.metodo, /não fornece este percentual pronto para 2025/, 'nunca diz que a API deu o percentual pronto');
  assert.deepEqual(
    [r.componentes.numerador.indicador, r.componentes.numerador.valor, r.componentes.denominador.indicador, r.componentes.denominador.valor],
    [165612, 412518643.81, 28144, 478576619.3]
  );
  assert.equal(r.pesquisa, PESQUISA);
  assert.equal(r.codigoIbge, '2313302');
  assert.equal(r.codigoNaApi, '231330', 'a API exige o codigo de 6 digitos');
  assert.equal(r.dataColeta, '2026-11-14T13:00:00.000Z');
  assert.equal(r.urlOrigem, 'https://servicodados.ibge.gov.br/api/v1/pesquisas/21/periodos/2025/indicadores/165612|28144/resultados/231330');
  assert.match(r.fonte, /Finanças públicas \(pesquisa 21\)/);
  assert.match(r.fonte, /Siconfi\/Finbra/);
  assert.equal(r.motivo, null);
});

test('uma unica chamada, so a URL do IBGE, sem repeticao e com o ano padrao 2025', async () => {
  const f = fetchCom(resposta('231330'));
  await buscarTransferenciasCorrentes('2313302', { fetch: f, agora: AGORA });
  assert.equal(f.chamadas.length, 1);
  assert.equal(ANO_DE_REFERENCIA, 2025);
  assert.match(f.chamadas[0].url, /^https:\/\/servicodados\.ibge\.gov\.br\/api\/v1\/pesquisas\/21\/periodos\/2025\/indicadores\/165612\|28144\/resultados\/231330$/);
});

test('codigo de 6 digitos: so aceita 7 digitos e corta o digito verificador', () => {
  assert.equal(codigoDeSeisDigitos('2313302'), '231330');
  assert.equal(codigoDeSeisDigitos(2313302), '231330');
  for (const ruim of ['231330', '23133020', 'abc', '', null, undefined, '2313 02', '23133.2']) assert.equal(codigoDeSeisDigitos(ruim), null, String(ruim));
  assert.equal(montarUrl('231330', 2025).endsWith('/resultados/231330'), true);
});

// ------------------------------------------------------------------ dado ausente ou invalido
test('codigo invalido: indisponivel e NENHUMA chamada', async () => {
  for (const ruim of ['123', 'abc', '', null, undefined, '2313302; DROP']) {
    const f = fetchCom(resposta('231330'));
    const r = await buscarTransferenciasCorrentes(ruim, { fetch: f, agora: AGORA });
    assert.equal(r.status, 'indisponivel', String(ruim));
    assert.equal(r.valor, null);
    assert.match(r.motivo, /código IBGE inválido/);
    assert.equal(f.chamadas.length, 0);
  }
});

test('ano invalido: indisponivel e nenhuma chamada (o ano vai na URL)', async () => {
  for (const ruim of [1999, 2101, 2025.5, '2025', '2025/../x', null, NaN]) {
    const f = fetchCom(resposta('231330'));
    const r = await buscarTransferenciasCorrentes('2313302', { ano: ruim, fetch: f, agora: AGORA });
    assert.equal(r.status, 'indisponivel', String(ruim));
    assert.equal(f.chamadas.length, 0);
  }
});

test('municipio sem dado de 2025 (resposta vazia): indisponivel com motivo, valor nulo e SEM usar 2024', async () => {
  const f = fetchCom([]);
  const r = await buscarTransferenciasCorrentes('1200252', { fetch: f, agora: AGORA });
  assert.equal(r.status, 'indisponivel');
  assert.equal(r.valor, null, 'nunca zero');
  assert.match(r.motivo, /sem dado de 2025/);
  assert.match(r.motivo, /Não houve substituição por outro ano/);
  assert.equal(f.chamadas.length, 1, 'nao tenta 2024 nem outro periodo');
  assert.doesNotMatch(f.chamadas[0].url, /2024/);
});

test('falta so o numerador (como 120025): indisponivel, o denominador fica registrado e nada e inventado', async () => {
  const r = await buscar('1200252', resposta('120025', { num: AUSENTE, den: '132.01' }));
  assert.equal(r.status, 'indisponivel');
  assert.equal(r.valor, null);
  assert.equal(r.componentes.numerador.valor, null);
  assert.equal(r.componentes.denominador.valor, 132.01);
  assert.match(r.motivo, /Transferências correntes/);
  assert.match(r.motivo, /165612/);
});

test('falta so o denominador: indisponivel', async () => {
  const r = await buscar('2313302', resposta('231330', { den: AUSENTE }));
  assert.equal(r.status, 'indisponivel');
  assert.equal(r.componentes.numerador.valor, 412518643.81);
  assert.equal(r.componentes.denominador.valor, null);
  assert.match(r.motivo, /28144/);
});

test('componente de outro municipio (localidade diferente) nao e usado', async () => {
  const r = await buscar('2313302', resposta('230440'));
  assert.equal(r.status, 'indisponivel');
  assert.equal(r.valor, null);
});

test('valores nao numericos ("-", "...", "", "X", NaN, negativo, notacao cientifica): indisponivel, nunca zero', async () => {
  for (const ruim of ['-', '...', '', '   ', 'X', 'NaN', '-5', '1e9', '1,5', '12 3', null]) {
    const r = await buscar('2313302', resposta('231330', { num: ruim }));
    assert.equal(r.status, 'indisponivel', `numerador ${JSON.stringify(ruim)}`);
    assert.equal(r.valor, null);
    assert.match(r.motivo, /Transferências correntes/);
    const d = await buscar('2313302', resposta('231330', { den: ruim }));
    assert.equal(d.status, 'indisponivel', `denominador ${JSON.stringify(ruim)}`);
    assert.equal(d.valor, null);
  }
});

test('denominador zero: indisponivel (sem divisao por zero, sem Infinity nem NaN)', async () => {
  for (const zero of ['0', '0.00', 0]) {
    const r = await buscar('2313302', resposta('231330', { den: zero, num: '0' }));
    assert.equal(r.status, 'indisponivel');
    assert.equal(r.valor, null);
    assert.match(r.motivo, /não é maior que zero/);
  }
});

test('transferencias maiores que o total das receitas correntes: componentes incompativeis, indisponivel', async () => {
  const r = await buscar('2313302', resposta('231330', { num: '600000000', den: '478576619.3' }));
  assert.equal(r.status, 'indisponivel');
  assert.equal(r.valor, null);
  assert.match(r.motivo, /incompatíveis/);
  assert.equal(r.componentes.numerador.valor, 600000000, 'os valores da fonte ficam registrados');
});

test('numerador zero com denominador positivo e um 0% LEGITIMO (a fonte informou 0), nao ausencia', async () => {
  const r = await buscar('2313302', resposta('231330', { num: '0', den: '1000' }));
  assert.equal(r.status, 'ok');
  assert.equal(r.valor, 0);
});

test('100%: numerador igual ao denominador', async () => {
  const r = await buscar('2313302', resposta('231330', { num: '500', den: '500' }));
  assert.equal(r.status, 'ok');
  assert.equal(r.valor, 100);
});

test('aceita componentes numericos (number) e arredonda a 2 casas como o IBGE publica', async () => {
  const r = await buscar('2313302', resposta('231330', { num: 1, den: 3 }));
  assert.equal(r.status, 'ok');
  assert.equal(r.valor, 33.33);
  assert.ok(r.valorSemArredondar > 33.3333 && r.valorSemArredondar < 33.3334);
});

test('componente repetido na resposta: ambiguo, indisponivel (nao escolhe em silencio)', async () => {
  const corpo = [...resposta('231330'), { id: ID_DO_NUMERADOR, res: [{ localidade: '231330', res: { 2025: '1' } }] }];
  const r = await buscar('2313302', corpo);
  assert.equal(r.status, 'indisponivel');
  assert.match(r.motivo, /mais de uma vez/);
  const duplicado = resposta('231330');
  duplicado[1].res.push({ localidade: '231330', res: { 2025: '2' } });
  const r2 = await buscar('2313302', duplicado);
  assert.equal(r2.status, 'indisponivel');
  assert.match(r2.motivo, /mais de um valor/);
});

test('valor so de outro ano na resposta (ex.: 2024): nao e aceito como 2025', async () => {
  const corpo = resposta('231330', { ano: 2024 });
  const r = await buscar('2313302', corpo);
  assert.equal(r.status, 'indisponivel');
  assert.equal(r.valor, null);
  assert.match(r.motivo, /sem valor/);
});

// ------------------------------------------------------------------ falhas da API
test('erro HTTP: indisponivel com o status e sem trocar de periodo', async () => {
  for (const status of [400, 404, 500, 503]) {
    const f = fetchCom([], { ok: false, status });
    const r = await buscarTransferenciasCorrentes('2313302', { fetch: f, agora: AGORA });
    assert.equal(r.status, 'indisponivel');
    assert.match(r.motivo, new RegExp(`HTTP ${status}`));
    assert.equal(f.chamadas.length, 1, 'nenhuma nova tentativa');
  }
});

test('falha de rede e tempo esgotado: indisponivel, sem lancar', async () => {
  const rede = async () => { throw new TypeError('fetch failed'); };
  const r = await buscarTransferenciasCorrentes('2313302', { fetch: rede, agora: AGORA });
  assert.equal(r.status, 'indisponivel');
  assert.match(r.motivo, /falha de rede/);
  const tempo = async () => { const e = new Error('x'); e.name = 'TimeoutError'; throw e; };
  const t = await buscarTransferenciasCorrentes('2313302', { fetch: tempo, agora: AGORA });
  assert.match(t.motivo, /tempo esgotado/);
});

test('resposta que nao e JSON ou nao e lista: indisponivel', async () => {
  const a = await buscar('2313302', new SyntaxError('Unexpected token <'));
  assert.equal(a.status, 'indisponivel');
  assert.match(a.motivo, /não está em JSON/);
  for (const estranho of [{}, 'texto', 42, null]) {
    const b = await buscar('2313302', estranho);
    assert.equal(b.status, 'indisponivel', JSON.stringify(estranho));
    assert.match(b.motivo, /formato inesperado/);
  }
});

test('o resultado nunca traz valor quando indisponivel e sempre traz rotulo, ano e formula (rastreabilidade)', async () => {
  const r = await buscar('2313302', []);
  assert.equal(r.valor, null);
  assert.equal(r.rotulo, ROTULO_OFICIAL);
  assert.equal(r.anoReferencia, 2025);
  assert.equal(r.formula, FORMULA);
  assert.match(r.urlOrigem, /^https:\/\//);
  assert.equal(r.dataColeta, '2026-11-14T13:00:00.000Z');
});
