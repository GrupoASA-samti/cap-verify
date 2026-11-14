// Teste COM REDE: uma consulta completa de Taua (4 fontes). Nao roda em `npm test`; rode com `npm.cmd run test:rede`.
// Faz poucas requisicoes (1 municipio) e baixa cada arquivo nacional uma vez.
import test from 'node:test';
import assert from 'node:assert/strict';
import { consultarTudo } from '../../src/app/consolidar.js';
import { limparCaches, estadoDosCaches } from '../../src/app/cache-fontes.js';

test('Taua (2313302): as quatro fontes respondem, em blocos separados e com referencia', { timeout: 240_000 }, async () => {
  limparCaches();
  const r = await consultarTudo('2313302');

  assert.deepEqual(r.blocos.map((b) => b.id), ['ibge', 'siconfi', 'capag', 'cauc', 'pendencias']);
  assert.equal(r.municipio.nome, 'Tauá');
  assert.equal(r.municipio.uf, 'CE');
  const status = Object.fromEntries(r.blocos.map((b) => [b.id, b.status]));
  assert.deepEqual(status, { ibge: 'ok', siconfi: 'ok', capag: 'ok', cauc: 'ok', pendencias: 'pendente' },
    `status inesperados: ${JSON.stringify(status)} (motivos: ${JSON.stringify(r.blocos.map((b) => b.motivo ?? b.campos.map((c) => c.motivo)))})`);

  const campo = (bloco, chave) => r.blocos.find((b) => b.id === bloco).campos.find((c) => c.chave === chave);

  // IBGE: populacao com ano
  assert.ok(Number.isInteger(campo('ibge', 'ibge.populacao').valor) && campo('ibge', 'ibge.populacao').valor > 1000);
  assert.match(campo('ibge', 'ibge.populacao').referencia, /^\d{4} /);

  // IBGE, indicador A (calculado a partir dos componentes oficiais de 2025; Taua ~ 86,2% conferido em 14/11/2026)
  const a = campo('ibge', 'ibge.transferenciasCorrentes');
  assert.equal(a.status, 'ok', a.motivo);
  assert.equal(a.rotulo, 'Transferências correntes (Percentual em relação às receitas correntes brutas realizadas)');
  assert.ok(Math.abs(a.valor - 86.2) < 0.05, `A de Taua em 2025: ${a.valor}`);
  assert.match(a.referencia, /^2025; calculado a partir dos componentes oficiais/);
  assert.match(a.urlOrigem, /pesquisas\/21\/periodos\/2025\/indicadores\/165612\|28144\/resultados\/231330$/);
  const numerador = campo('ibge', 'ibge.transferenciasCorrentes.numerador').valor;
  const denominador = campo('ibge', 'ibge.transferenciasCorrentes.denominador').valor;
  assert.ok(numerador > 0 && denominador > numerador);
  assert.equal(Math.round((numerador / denominador) * 10000) / 100, a.valor);

  // Siconfi: tres valores numericos, cada um com a referencia do periodo
  for (const chave of ['siconfi.despesaPessoal', 'siconfi.dclRcl', 'siconfi.dclRclAjustada']) {
    assert.equal(typeof campo('siconfi', chave).valor, 'number', chave);
    assert.match(campo('siconfi', chave).referencia, /quadrimestre|semestre/, chave);
  }
  // Valores conferidos em 06/11/2026 (2026, 2o quadrimestre): so se a referencia ainda for essa.
  if (campo('siconfi', 'siconfi.despesaPessoal').referencia === '2026, 2º quadrimestre') {
    assert.equal(campo('siconfi', 'siconfi.despesaPessoal').valor, 38.02);
    assert.equal(campo('siconfi', 'siconfi.dclRclAjustada').valor, -12.3);
    assert.ok(Math.abs(campo('siconfi', 'siconfi.dclRcl').valor - -11.4958) < 0.001);
  }

  // CAPAG e CAUC: valores e referencias, vindos do arquivo nacional baixado agora
  assert.match(campo('capag', 'capag.classificacao').valor, /^[ABCD]$|^n\.d\.$/i);
  assert.match(campo('capag', 'capag.classificacao').referencia, /arquivo de \d{2}\/\d{2}\/\d{4}; ano-base \d{4}/);
  assert.match(campo('cauc', 'cauc.itens').valor, /^28 itens/);
  assert.match(campo('cauc', 'cauc.itens').referencia, /data da pesquisa \d{2}\/\d{2}\/\d{4}/);
  for (const id of ['capag', 'cauc']) {
    const detalhe = r.blocos.find((b) => b.id === id).detalhes.find((d) => d.rotulo === 'Arquivo nacional');
    assert.match(detalhe.valor, /baixado agora/, `${id}: primeira consulta baixa o arquivo`);
  }

  // Cada arquivo nacional foi carregado exatamente uma vez
  const e = estadoDosCaches();
  assert.equal(e.capag.cargasDeRede, 1);
  assert.equal(e.cauc.cargasDeRede, 1);
  console.log(`   Taua consultada em ${(r.duracaoMs / 1000).toFixed(1)} s (inclui o download dos dois arquivos nacionais)`);
});
