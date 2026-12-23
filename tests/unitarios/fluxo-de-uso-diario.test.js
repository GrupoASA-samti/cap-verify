// Revisao do fluxo de uso diario: lote de mais de 30 selecionados
// e resultado de lote que fica so na tela. Roda os scripts reais da pagina num DOM de
// mentira (suporte-dom.js), com o servidor simulado: sem navegador, sem rede e sem dados reais.
import test from 'node:test';
import assert from 'node:assert/strict';
import { abrirPagina, textoVisivel, normalizar } from './suporte-dom.js';

const TAUA = { codigoIbge: '2313302', nome: 'Tauá', uf: 'CE' };
const CRATO = { codigoIbge: '2304202', nome: 'Crato', uf: 'CE' };

const assentar = async () => {
  for (let i = 0; i < 3; i += 1) await new Promise((resolver) => setImmediate(resolver));
};

// ------------------------------------------------------------------ lote com mais de 30 selecionados
const muitos = (quantos) => Array.from({ length: quantos }, (_, i) => ({ codigoIbge: String(2300000 + i), nome: `Cidade ${String(i + 1).padStart(2, '0')}`, uf: 'CE' }));

async function comSelecionados(lista, responder = null) {
  const pagina = await abrirPagina({ responder });
  pagina.contexto.__lista = lista;
  pagina.executar('selecionados = [...__lista]; selecaoCarregada = true; renderSelecionados();');
  return pagina;
}

const lotesPedidos = (pagina) => pagina.pedidos.filter((p) => p.url === '/api/lotes' && p.metodo === 'POST').map((p) => JSON.parse(p.corpo).codigos);
// Recusa o lote: basta ver o que foi pedido, sem deixar acompanhamento rodando.
const recusaLotes = (url, opcoes) => (url === '/api/lotes' && opcoes.method === 'POST' ? { status: 409, corpo: { erro: 'Lote fictício recusado.' } } : undefined);

test('ate 30 selecionados, o lote continua como antes: sem escolha de parte e com todos', async () => {
  const pagina = await comSelecionados(muitos(30), recusaLotes);
  assert.equal(pagina.elemento('lote-grupo-area').hidden, true);
  assert.equal(pagina.elemento('lote-iniciar').textContent, 'Consultar selecionados (30)');
  pagina.elemento('lote-iniciar').disparar('click');
  await assentar();
  assert.deepEqual(lotesPedidos(pagina).map((c) => c.length), [30]);
});

test('acima de 30, da para consultar cada parte sem tirar ninguem da selecao', async () => {
  const lista = muitos(65);
  const pagina = await comSelecionados(lista, recusaLotes);
  const escolha = pagina.elemento('lote-grupo');
  assert.equal(pagina.elemento('lote-grupo-area').hidden, false);
  assert.deepEqual(escolha.querySelectorAll('option').map((o) => o.textContent), [
    '1 a 30: de Cidade 01 (CE) a Cidade 30 (CE)',
    '31 a 60: de Cidade 31 (CE) a Cidade 60 (CE)',
    '61 a 65: de Cidade 61 (CE) a Cidade 65 (CE)',
  ]);
  const botao = pagina.elemento('lote-iniciar');
  assert.equal(botao.disabled, false);
  assert.equal(botao.textContent, 'Consultar 30 de 65 selecionados');

  escolha.value = '2';
  escolha.disparar('change');
  assert.equal(botao.textContent, 'Consultar 5 de 65 selecionados');
  botao.disparar('click');
  await assentar();
  assert.deepEqual(lotesPedidos(pagina), [lista.slice(60).map((m) => m.codigoIbge)]);
  assert.equal(pagina.executar('selecionados.length'), 65);
  assert.ok(!pagina.pedidos.some((p) => p.metodo === 'PUT'), 'a seleção salva não é regravada');
});

test('se a selecao encolhe e a parte escolhida deixa de existir, volta para a primeira', async () => {
  const pagina = await comSelecionados(muitos(65));
  pagina.executar('grupoDoLote = 2; selecionados = selecionados.slice(0, 40); renderSelecionados();');
  assert.equal(pagina.executar('grupoDoLote'), 0);
  assert.equal(pagina.elemento('lote-iniciar').textContent, 'Consultar 30 de 40 selecionados');
  pagina.executar('selecionados = selecionados.slice(0, 12); renderSelecionados();');
  assert.equal(pagina.elemento('lote-grupo-area').hidden, true);
  assert.equal(pagina.elemento('lote-iniciar').textContent, 'Consultar selecionados (12)');
});

test('durante um lote, nem o botao nem a escolha da parte ficam disponiveis', async () => {
  const pagina = await comSelecionados(muitos(40));
  pagina.executar('loteEmAndamento = true; atualizarBotaoDoLote();');
  assert.equal(pagina.elemento('lote-iniciar').disabled, true);
  assert.equal(pagina.elemento('lote-grupo').disabled, true);
});

// ------------------------------------------------------------------ resultado de lote ainda nao exportado
const loteTerminado = { id: 'abc123', estado: 'concluido', total: 1, concluidos: 1, emAndamento: 0, comAlgumaFonteIndisponivel: 0, concluidoEm: null, itens: [{ ...TAUA, estado: 'concluido', fontes: {} }] };

async function comLoteTerminado() {
  const pagina = await comSelecionados([TAUA], recusaLotes);
  pagina.contexto.__lote = loteTerminado;
  pagina.executar('renderLote(__lote)');
  return pagina;
}

test('outro lote comeca sem pergunta: nao ha resultado a salvar', async () => {
  const pagina = await comLoteTerminado();
  let perguntas = 0;
  pagina.contexto.window.confirm = () => { perguntas += 1; return false; };
  pagina.elemento('lote-iniciar').disparar('click');
  await assentar();
  assert.equal(perguntas, 0);
  assert.equal(lotesPedidos(pagina).length, 1);
});

test('fechar a janela so pergunta com lote em andamento', async () => {
  const pagina = await comLoteTerminado();
  const ouvintes = [];
  pagina.contexto.window.addEventListener = (tipo, funcao) => ouvintes.push(funcao);
  const fonte = (await import('node:fs')).readFileSync(new URL('../../src/app/public/app.js', import.meta.url), 'utf8');
  pagina.executar(/window\.addEventListener\?\.\('beforeunload'[\s\S]*?\n\}\);/.exec(fonte)[0]);
  const pergunta = () => {
    let impedido = false;
    ouvintes[0]({ preventDefault() { impedido = true; } });
    return impedido;
  };
  assert.equal(pergunta(), false, 'lote terminado');
  pagina.executar('loteEmAndamento = true;');
  assert.equal(pergunta(), true, 'lote em andamento');
});
