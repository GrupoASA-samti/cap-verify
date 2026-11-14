// Teste COM REDE (so a API publica do IBGE): indicador A, "Transferencias correntes (Percentual em relacao as
// receitas correntes brutas realizadas)", calculado a partir dos componentes oficiais. Poucas requisicoes.
// Roda com `npm.cmd run test:rede`. Nada do Google.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buscarTransferenciasCorrentes } from '../../src/connectors/ibge/transferencias-correntes.js';

test('Taua (2313302), 2025: calculado a partir dos componentes oficiais, ~86,2%', { timeout: 60_000 }, async () => {
  const r = await buscarTransferenciasCorrentes('2313302');
  assert.equal(r.status, 'ok', r.motivo);
  assert.ok(Math.abs(r.valor - 86.2) < 0.05, `valor: ${r.valor}`);
  assert.equal(r.anoReferencia, 2025);
  assert.equal(r.codigoNaApi, '231330');
  assert.equal(r.componentes.numerador.indicador, 165612);
  assert.equal(r.componentes.denominador.indicador, 28144);
  assert.ok(r.componentes.numerador.valor > 0 && r.componentes.denominador.valor > r.componentes.numerador.valor);
  assert.match(r.dataColeta, /^\d{4}-\d{2}-\d{2}T/);
  console.log(`   Taua 2025: ${r.componentes.numerador.valor} / ${r.componentes.denominador.valor} = ${r.valorSemArredondar.toFixed(4)}% (valor ${r.valor})`);
});

test('municipio sem dado de 2025 no IBGE (Acre, 1200252): indisponivel, sem usar 2024', { timeout: 60_000 }, async () => {
  const r = await buscarTransferenciasCorrentes('1200252');
  assert.equal(r.status, 'indisponivel');
  assert.equal(r.valor, null);
  assert.match(r.motivo, /sem dado de 2025/);
  assert.match(r.motivo, /Não houve substituição por outro ano/);
  assert.doesNotMatch(r.urlOrigem, /2024/);
});

test('a formula reproduz o indicador JA PUBLICADO pelo IBGE em 2024 (Panorama 60048) em uma amostra de municipios', { timeout: 180_000 }, async () => {
  // Amostra fixa, de varios estados e tamanhos. O indicador publicado vem da pesquisa 10058, indicador 60048, que a
  // API serve ate 2024; o calculado vem dos componentes da pesquisa 21 (a mesma conta usada para 2025).
  const amostra = ['2313302', '2304400', '3550308', '3304557', '5300108', '4106902', '2927408', '1302603', '4314902', '2611606',
    '3106200', '5208707', '1501402', '2111300', '3205309', '4205407', '2507507', '2408102', '2800308', '1100205'];
  let comparados = 0;
  for (const codigo of amostra) {
    const calculado = await buscarTransferenciasCorrentes(codigo, { ano: 2024 });
    const resposta = await fetch(`https://servicodados.ibge.gov.br/api/v1/pesquisas/10058/periodos/2024/indicadores/60048/resultados/${codigo.slice(0, 6)}`);
    assert.equal(resposta.ok, true, `${codigo}: HTTP ${resposta.status}`);
    const publicado = (await resposta.json())?.[0]?.res?.find((e) => e.localidade === codigo.slice(0, 6))?.res?.['2024'];
    if (!/^\d+(\.\d+)?$/.test(String(publicado ?? '')) || calculado.status !== 'ok') continue; // sem dado em uma das duas: nao compara
    comparados += 1;
    assert.ok(Math.abs(calculado.valor - Number(publicado)) <= 0.0051, `${codigo}: calculado ${calculado.valor} x publicado ${publicado}`);
  }
  assert.ok(comparados >= 10, `so ${comparados} municipios comparados`);
  console.log(`   formula x indicador publicado (2024): ${comparados} municipios conferidos, diferenca maxima 0,005`);
});
