// Tela sem a conferencia manual e sem a consulta por codigo (pedido do usuario em 22/12/2026), e o "OK" que anima ao
// ficar pronto. DOM de mentira (suporte-dom.js): sem navegador, sem rede.
import test from 'node:test';
import assert from 'node:assert/strict';
import { abrirPagina, lerPublico } from './suporte-dom.js';

const assentar = async () => {
  for (let i = 0; i < 3; i += 1) await new Promise((resolver) => setImmediate(resolver));
};

test('a pagina nao tem conferencia manual nem consulta por codigo, e nao pede nada delas ao servidor', async () => {
  const pagina = await abrirPagina();
  for (const id of ['manual-painel', 'manual-editor', 'sel-conferencia', 'form', 'codigo', 'consultar', 'taua']) assert.equal(pagina.elemento(id), null, id);
  assert.ok(!pagina.pedidos.some((p) => p.url.includes('transferegov-manual')));
  assert.ok(pagina.pedidos.some((p) => p.url === '/api/quarentena'), 'o aviso de quarentena continua');
  assert.ok(pagina.armazenamento.chamadas.some(([a, k]) => a === 'removeItem' && k === 'manualUltimoResponsavel.v1'));
  assert.ok(pagina.elemento('rotas-painel'), 'as rotas continuam');
});

test('"Consultar" de um municipio faz uma consulta por vez', async () => {
  let responder = null; // a consulta fica pendente ate o teste responder (senao o relogio da tela nao para)
  const pagina = await abrirPagina({ responder: (url) => (url.startsWith('/api/consulta') ? new Promise((r) => { responder = r; }) : undefined) });
  pagina.contexto.__m = { codigoIbge: '2313302', nome: 'Tauá', uf: 'CE' };
  pagina.executar("consultarMunicipio(__m, 'sel-estado'); consultarMunicipio(__m, 'busca-estado');");
  await assentar();
  assert.equal(pagina.pedidos.filter((p) => p.url === '/api/consulta?codigo=2313302').length, 1);
  assert.match(pagina.elemento('busca-estado').textContent, /Já há uma consulta em andamento/);
  responder({ status: 500, corpo: { erro: 'fim do teste' } });
  await assentar();
});

test('o OK sai em caixa alta e so anima quando acabou de ficar pronto', async () => {
  const pagina = await abrirPagina();
  const selo = () => pagina.executar("badge('ok', 'lote|2313302|ibge')");
  assert.equal(selo().textContent, 'OK');
  assert.match(selo().className, /\bnovo\b/);
  pagina.executar("okDesde.set('lote|2313302|ibge', Date.now() - 5000)");
  assert.doesNotMatch(selo().className, /\bnovo\b/, 'redesenho posterior nao repete a animacao');
  assert.doesNotMatch(pagina.executar("badge('parcial', 'x')").className, /\bnovo\b/);
  const css = await lerPublico('estilo.css');
  assert.match(css, /\.badge-ok\.novo::before \{ content: '✓'/);
  assert.match(css, /prefers-reduced-motion: reduce\) \{ \.badge-ok\.novo/);
});
