// Fluxo do dia a dia: consultar um municipio pelo botao (sem digitar o codigo IBGE), resumo e filtro da conferencia nos
// selecionados, "proximo a conferir" e o aviso ao fechar com texto nao salvo. Roda os scripts reais da pagina num DOM de
// mentira (suporte-dom.js): sem navegador, sem rede e sem dados reais.
import test from 'node:test';
import assert from 'node:assert/strict';
import { abrirPagina, textoVisivel, normalizar } from './suporte-dom.js';

const TAUA = { codigoIbge: '2313302', nome: 'Tauá', uf: 'CE', ufNome: 'Ceará' };
const SOBRAL = { codigoIbge: '2312908', nome: 'Sobral', uf: 'CE', ufNome: 'Ceará' };
const CRATO = { codigoIbge: '2304202', nome: 'Crato', uf: 'CE', ufNome: 'Ceará' };
const ICO = { codigoIbge: '2305407', nome: 'Icó', uf: 'CE', ufNome: 'Ceará' };

const resumo = (situacao, conferenciaAntiga = false) => ({
  situacao, conferenciaAntiga, versao: 1, dataConferencia: '2026-11-20', responsavel: 'Fulana de Tal', diasDesdeConferencia: conferenciaAntiga ? 45 : 5, quantidadeOcorrencias: null,
});
const QUATRO_GRUPOS = {
  [TAUA.codigoIbge]: resumo('nao_conferido'),
  [SOBRAL.codigoIbge]: resumo('conferido_sem_ocorrencia'),
  [CRATO.codigoIbge]: resumo('conferido_com_ocorrencia', true),
  [ICO.codigoIbge]: resumo('nao_foi_possivel_confirmar'),
};

const assentar = () => new Promise((resolver) => setImmediate(resolver));

/** Pagina com os municipios selecionados e os resumos ja carregados (sem gravar nada). */
async function paginaCom({ municipios = [TAUA, SOBRAL, CRATO, ICO], resumos = QUATRO_GRUPOS, responder = null } = {}) {
  const pagina = await abrirPagina({ responder });
  pagina.contexto.__m = municipios;
  pagina.contexto.__r = resumos;
  pagina.executar(`
    for (const [codigo, r] of Object.entries(__r)) cacheManual.set(codigo, r);
    selecionados = [...__m]; selecaoCarregada = true; renderSelecionados();`);
  const nomesNaLista = () => pagina.elemento('selecionados').querySelectorAll('.nome').map((n) => n.textContent);
  const filtrar = (ligado) => {
    const caixa = pagina.elemento('sel-filtro');
    caixa.checked = ligado;
    caixa.disparar('change');
  };
  return { pagina, nomesNaLista, filtrar, ver: (id) => normalizar(textoVisivel(pagina.elemento(id), 'simplificada')) };
}

const botaoDe = (pagina, idDaLista, nome) =>
  pagina.elemento(idDaLista).querySelectorAll('button').find((b) => b.textContent === 'Consultar' && (b.getAttribute('aria-label') ?? '').includes(nome));

// ------------------------------------------------------------------ resumo e filtro
test('o resumo conta cada grupo uma vez, e o filtro comeca desligado mostrando todos', async () => {
  const { pagina, nomesNaLista, ver } = await paginaCom();
  assert.equal(pagina.elemento('sel-conferencia').hidden, false);
  assert.equal(ver('sel-conferencia-resumo'), 'Conferência do Transferegov — não conferidos: 1 · não foi possível confirmar: 1 · conferidos há mais de 30 dias: 1 · conferidos há até 30 dias: 1.');
  assert.deepEqual(nomesNaLista(), ['Tauá', 'Sobral', 'Crato', 'Icó']);
  assert.equal(pagina.elemento('sel-filtro-aviso').hidden, true);
});

test('com o filtro ligado somem so os conferidos ha ate 30 dias; a selecao em si nao muda nem e gravada', async () => {
  const { pagina, nomesNaLista, filtrar, ver } = await paginaCom();
  const gravacoes = () => pagina.pedidos.filter((p) => p.metodo !== 'GET').length;
  const antes = gravacoes();
  filtrar(true);
  assert.deepEqual(nomesNaLista(), ['Tauá', 'Crato', 'Icó']);
  assert.equal(ver('sel-filtro-aviso'), 'Mostrando 3 de 4. A consulta em lote e as rotas continuam usando todos os selecionados.');
  assert.equal(pagina.executar('selecionados.length'), 4);
  assert.match(pagina.elemento('lote-iniciar').textContent, /\(4\)/);
  assert.equal(gravacoes(), antes);
  assert.ok(!pagina.armazenamento.chamadas.some(([operacao]) => operacao === 'setItem'), 'o filtro nao e guardado no navegador');
  filtrar(false);
  assert.deepEqual(nomesNaLista(), ['Tauá', 'Sobral', 'Crato', 'Icó']);
  assert.equal(pagina.elemento('sel-filtro-aviso').hidden, true);
});

test('com o filtro ligado e tudo conferido ha pouco, a lista vazia vem explicada', async () => {
  const { nomesNaLista, filtrar, ver } = await paginaCom({ municipios: [SOBRAL] });
  filtrar(true);
  assert.deepEqual(nomesNaLista(), []);
  assert.equal(ver('sel-filtro-aviso'), 'Nenhum dos selecionados precisa de conferência agora: todos foram conferidos há até 30 dias.');
});

test('enquanto algum estado nao foi lido nao ha contagem nem filtro: o desconhecido nao vira "nao conferido"', async () => {
  const { pagina, nomesNaLista, filtrar } = await paginaCom({ resumos: { [SOBRAL.codigoIbge]: resumo('conferido_sem_ocorrencia') } });
  assert.equal(pagina.elemento('sel-conferencia').hidden, true);
  filtrar(true);
  assert.deepEqual(nomesNaLista(), ['Tauá', 'Sobral', 'Crato', 'Icó']);
  assert.equal(pagina.executar(`manualGrupoDeConferencia('${TAUA.codigoIbge}')`), null);
});

test('com o armazenamento das conferencias indisponivel o filtro nao esconde ninguem e nao ha "proximo"', async () => {
  const { pagina, nomesNaLista, filtrar } = await paginaCom();
  filtrar(true);
  pagina.executar(`manualIndisponivel = 'bloqueado'; renderSelecionados();`);
  assert.equal(pagina.elemento('sel-conferencia').hidden, true);
  assert.deepEqual(nomesNaLista(), ['Tauá', 'Sobral', 'Crato', 'Icó']);
  assert.equal(pagina.executar(`manualProximoAConferir('${TAUA.codigoIbge}')`), null);
});

test('remover com o filtro ligado leva o foco ao "Remover" vizinho na lista que esta na tela', async () => {
  const { pagina, filtrar } = await paginaCom();
  filtrar(true);
  pagina.executar(`remover('${TAUA.codigoIbge}', true)`);
  const focado = pagina.elemento('selecionados').querySelectorAll('button').filter((b) => b.focado);
  assert.deepEqual(focado.map((b) => [b.textContent, b.getAttribute('data-codigo')]), [['Remover', CRATO.codigoIbge]]);
});

// ------------------------------------------------------------------ proximo a conferir
test('o proximo segue a ordem da lista, pula os conferidos ha pouco, da a volta e nunca e o proprio municipio', async () => {
  const { pagina } = await paginaCom();
  const proximo = (m) => pagina.executar(`manualProximoAConferir('${m.codigoIbge}')?.nome ?? null`);
  assert.equal(proximo(TAUA), 'Crato');
  assert.equal(proximo(SOBRAL), 'Crato');
  assert.equal(proximo(CRATO), 'Icó');
  assert.equal(proximo(ICO), 'Tauá');
  pagina.executar(`selecionados = selecionados.slice(0, 2);`);
  assert.equal(proximo(TAUA), null, 'sobrou so o atual e um conferido ha pouco');
});

function abrirEditorDe(pagina, m, { sujo = false } = {}) {
  pagina.contexto.__atual = m;
  pagina.executar(`
    manualEditor = { municipio: __atual, registro: { versao: 0, atual: null, resumo: cacheManual.get(__atual.codigoIbge), historico: [], totalDeRevisoes: 0, revisoesOmitidas: 0 }, sujo: ${sujo} };
    manualDesenharEditor();`);
}

test('o editor traz o atalho para o proximo, que abre a conferencia daquele municipio', async () => {
  const { pagina } = await paginaCom();
  abrirEditorDe(pagina, TAUA);
  const area = pagina.elemento('manual-editor').querySelector('#manual-proximo');
  assert.equal(area.textContent, 'Próximo a conferir: Crato (CE)');
  area.querySelector('button').disparar('click');
  assert.ok(pagina.pedidos.some((p) => p.metodo === 'GET' && p.url === `/api/transferegov-manual/${CRATO.codigoIbge}`));
  assert.equal(pagina.executar('manualEditor.municipio.nome'), 'Crato');
});

test('com texto nao salvo, o atalho pede confirmacao e, recusada, nada muda', async () => {
  const { pagina } = await paginaCom();
  abrirEditorDe(pagina, TAUA, { sujo: true });
  pagina.contexto.window.confirm = () => false;
  pagina.elemento('manual-editor').querySelector('#manual-proximo').querySelector('button').disparar('click');
  assert.equal(pagina.executar('manualEditor.municipio.nome'), 'Tauá');
  assert.ok(!pagina.pedidos.some((p) => p.url === `/api/transferegov-manual/${CRATO.codigoIbge}`));
});

test('o atalho acompanha a selecao sem redesenhar o formulario (o que estava digitado fica)', async () => {
  const { pagina } = await paginaCom();
  abrirEditorDe(pagina, TAUA);
  const editor = pagina.elemento('manual-editor');
  editor.querySelector('#manual-observacoes').value = 'texto em digitação';
  pagina.executar(`remover('${CRATO.codigoIbge}', false)`);
  assert.equal(editor.querySelector('#manual-proximo').textContent, 'Próximo a conferir: Icó (CE)');
  assert.equal(editor.querySelector('#manual-observacoes').value, 'texto em digitação');
  pagina.executar(`remover('${ICO.codigoIbge}', false)`);
  assert.equal(editor.querySelector('#manual-proximo').textContent, '');
});

// ------------------------------------------------------------------ consultar pelo botao
test('"Consultar" nos selecionados faz a consulta de sempre com o codigo daquele municipio e leva ao resultado', async () => {
  let responderConsulta;
  const responder = (url) => (url.startsWith('/api/consulta') ? new Promise((resolver) => { responderConsulta = resolver; }) : undefined);
  const { pagina, ver } = await paginaCom({ responder });
  let rolagens = 0;
  pagina.elemento('estado').scrollIntoView = () => { rolagens += 1; };

  botaoDe(pagina, 'selecionados', 'Sobral').disparar('click');
  const consultas = () => pagina.pedidos.filter((p) => p.url.startsWith('/api/consulta')).map((p) => p.url);
  assert.deepEqual(consultas(), ['/api/consulta?codigo=2312908']);
  assert.equal(ver('sel-estado'), 'Consultando as fontes de Sobral (CE). O resultado abre no fim da página.');
  assert.equal(pagina.elemento('consultar').disabled, true);

  // Uma por vez: o segundo clique so avisa.
  botaoDe(pagina, 'selecionados', 'Crato').disparar('click');
  assert.deepEqual(consultas(), ['/api/consulta?codigo=2312908']);
  assert.equal(ver('sel-estado'), 'Já há uma consulta em andamento. Espere ela terminar para consultar outro município.');

  responderConsulta({ status: 400, corpo: { erro: 'Resposta fictícia do teste.' } });
  await assentar();
  await assentar();
  assert.equal(pagina.elemento('estado').textContent, 'Resposta fictícia do teste.');
  assert.equal(pagina.elemento('consultar').disabled, false);
  assert.equal(rolagens, 1);
});

test('"Consultar" nos resultados da busca nao exige adicionar o municipio a selecao', async () => {
  // A consulta precisa de resposta: pendurada, o relogio de "Consultando…" seguraria o processo do teste aberto.
  const responder = (url) => (url.startsWith('/api/consulta') ? { status: 400, corpo: { erro: 'Resposta fictícia.' } } : undefined);
  const { pagina } = await paginaCom({ municipios: [], responder });
  pagina.contexto.__busca = [TAUA];
  pagina.executar('ultimosResultados = __busca; renderResultados();');
  botaoDe(pagina, 'resultados', 'Tauá').disparar('click');
  assert.ok(pagina.pedidos.some((p) => p.url === '/api/consulta?codigo=2313302'));
  assert.equal(pagina.executar('selecionados.length'), 0);
});

test('unidade sem prefeitura continua sem botao nenhum', async () => {
  const { pagina } = await paginaCom({ municipios: [] });
  pagina.executar(`ultimosResultados = [{ codigoIbge: '5300108', nome: 'Brasília', uf: 'DF', semPrefeitura: true }]; renderResultados();`);
  assert.equal(pagina.elemento('resultados').querySelectorAll('button').length, 0);
});

test('com conferencia sendo digitada, o fim da consulta nao tira a pessoa de onde esta', async () => {
  const responder = (url) => (url.startsWith('/api/consulta') ? { status: 400, corpo: { erro: 'Resposta fictícia.' } } : undefined);
  const { pagina } = await paginaCom({ responder });
  let rolagens = 0;
  pagina.elemento('estado').scrollIntoView = () => { rolagens += 1; };
  abrirEditorDe(pagina, TAUA, { sujo: true });
  botaoDe(pagina, 'selecionados', 'Sobral').disparar('click');
  await assentar();
  await assentar();
  assert.equal(pagina.elemento('estado').textContent, 'Resposta fictícia.');
  assert.equal(rolagens, 0);
});

// ------------------------------------------------------------------ aviso ao fechar
test('fechar ou recarregar so pergunta quando ha conferencia digitada e nao salva', async () => {
  const pagina = await abrirPagina();
  // O window de mentira nao tem eventos: registra o ouvinte com uma segunda execucao da mesma linha do app.
  const ouvintes = [];
  pagina.contexto.window.addEventListener = (tipo, funcao) => ouvintes.push([tipo, funcao]);
  const fonte = (await import('node:fs')).readFileSync(new URL('../../src/app/public/app.js', import.meta.url), 'utf8');
  const trecho = /window\.addEventListener\?\.\('beforeunload'[\s\S]*?\n\}\);/.exec(fonte);
  assert.ok(trecho, 'o ouvinte de beforeunload existe em app.js');
  pagina.executar(trecho[0]);
  assert.deepEqual(ouvintes.map(([tipo]) => tipo), ['beforeunload']);

  const disparar = () => {
    const evento = { impedido: false, preventDefault() { this.impedido = true; } };
    ouvintes[0][1](evento);
    return evento.impedido;
  };
  assert.equal(disparar(), false, 'sem conferencia aberta');
  pagina.executar('manualEditor = { sujo: false };');
  assert.equal(disparar(), false, 'conferencia aberta sem alteracoes');
  pagina.executar('manualEditor.sujo = true;');
  assert.equal(disparar(), true, 'conferencia com texto nao salvo');
});
