// Revisao do fluxo de uso diario: conferencia salva enquanto se troca de municipio, lote de mais de 30 selecionados,
// resultado de lote ainda nao exportado e acesso as exportacoes mais antigas. Roda os scripts reais da pagina num DOM de
// mentira (suporte-dom.js), com o servidor simulado: sem navegador, sem rede e sem dados reais.
import test from 'node:test';
import assert from 'node:assert/strict';
import { abrirPagina, textoVisivel, normalizar } from './suporte-dom.js';

const TAUA = { codigoIbge: '2313302', nome: 'Tauá', uf: 'CE' };
const CRATO = { codigoIbge: '2304202', nome: 'Crato', uf: 'CE' };

const assentar = async () => {
  for (let i = 0; i < 3; i += 1) await new Promise((resolver) => setImmediate(resolver));
};

function registro(versao, observacoes) {
  const atual = { situacao: 'conferido_sem_ocorrencia', responsavel: 'Fulana de Tal', dataConferencia: '2026-12-10', fonteConsultada: 'Portal Transferegov', observacoes };
  return {
    versao,
    atual,
    resumo: { situacao: atual.situacao, rotulo: 'conferido sem ocorrência', dataConferencia: atual.dataConferencia, responsavel: atual.responsavel, registradoEm: '2026-12-10T15:00:00.000Z', conferenciaAntiga: false, diasDesdeConferencia: 6, versao, quantidadeOcorrencias: null },
    historico: [], totalDeRevisoes: versao, revisoesOmitidas: 0,
  };
}

// ------------------------------------------------------------------ conferencia: salvar e trocar de municipio
/** Editor de Taua aberto; o PUT fica esperando ate o teste chamar `responderSalvamento`. Crato responde na hora. */
async function salvandoTaua() {
  let responderSalvamento = null;
  const responder = (url, opcoes) => {
    if (opcoes.method === 'PUT' && url === `/api/transferegov-manual/${TAUA.codigoIbge}`) return new Promise((resolver) => { responderSalvamento = resolver; });
    if (opcoes.method === 'PUT') return { status: 500, corpo: { erro: 'Gravação fictícia recusada.' } };
    if (url === `/api/transferegov-manual/${CRATO.codigoIbge}`) return { corpo: registro(1, 'texto do Crato') };
    return undefined;
  };
  const pagina = await abrirPagina({ responder });
  pagina.contexto.__m = TAUA;
  pagina.contexto.__reg = registro(1, 'texto de Tauá');
  pagina.executar(`
    cacheManual.set(__m.codigoIbge, __reg.resumo);
    manualEditor = { municipio: __m, registro: __reg, sujo: false };
    manualDesenharEditor();`);
  const editor = pagina.elemento('manual-editor');
  const escolherSituacao = () => {
    // O DOM de mentira nao copia o atributo "value" para a propriedade, como o navegador faz no botao de opcao.
    const opcao = editor.querySelector('#manual-situacao-conferido_sem_ocorrencia');
    opcao.value = 'conferido_sem_ocorrencia';
    opcao.checked = true;
  };
  escolherSituacao();
  editor.querySelector('#manual-formulario').disparar('submit');
  await assentar();
  assert.ok(responderSalvamento, 'o salvamento de Tauá está em andamento');
  return { pagina, editor, escolherSituacao, responderSalvamento: (r) => responderSalvamento(r) };
}

test('resposta atrasada do salvamento de um municipio nao entra no formulario de outro', async () => {
  const { pagina, editor, escolherSituacao, responderSalvamento } = await salvandoTaua();
  pagina.contexto.__outro = CRATO;
  pagina.executar('manualAbrir(__outro)');
  await assentar();
  assert.equal(editor.querySelector('#manual-observacoes').value, 'texto do Crato');

  responderSalvamento({ corpo: { registro: registro(2, 'texto de Tauá'), avisos: [] } });
  await assentar();

  assert.equal(pagina.executar('manualEditor.municipio.nome'), 'Crato');
  assert.equal(pagina.executar('manualEditor.registro.atual.observacoes'), 'texto do Crato');
  assert.equal(editor.querySelector('#manual-observacoes').value, 'texto do Crato');
  assert.equal(pagina.executar(`cacheManual.get('${TAUA.codigoIbge}').versao`), 2, 'o selo de Tauá reflete o que foi salvo');

  // E o proximo "Salvar" leva ao Crato so o que e do Crato.
  escolherSituacao();
  editor.querySelector('#manual-formulario').disparar('submit');
  await assentar();
  const envio = pagina.pedidos.filter((p) => p.metodo === 'PUT').at(-1);
  assert.equal(envio.url, `/api/transferegov-manual/${CRATO.codigoIbge}`);
  assert.doesNotMatch(envio.corpo, /texto de Tauá/);
});

test('fechar o painel durante o salvamento: a resposta atualiza o selo e nao reabre nem quebra nada', async () => {
  const { pagina, editor, responderSalvamento } = await salvandoTaua();
  pagina.executar('manualFechar()');
  responderSalvamento({ corpo: { registro: registro(2, 'texto de Tauá'), avisos: [] } });
  await assentar();
  assert.equal(pagina.executar('manualEditor'), null);
  assert.equal(editor.hidden, true);
  assert.equal(editor.textContent, '');
  assert.equal(pagina.executar(`cacheManual.get('${TAUA.codigoIbge}').versao`), 2);
});

// ------------------------------------------------------------------ conferencia: o que conta como nao salvo
async function editorDeTaua({ sujo }) {
  const pagina = await abrirPagina();
  pagina.contexto.__m = TAUA;
  pagina.contexto.__reg = registro(1, 'texto de Tauá');
  pagina.executar(`
    cacheManual.set(__m.codigoIbge, __reg.resumo);
    manualEditor = { municipio: __m, registro: __reg, sujo: ${sujo} };
    manualDesenharEditor();`);
  return { pagina, editor: pagina.elemento('manual-editor') };
}

test('"Conferência" do municipio que ja esta aberto, com texto digitado, nao oferece descartar nem recarrega', async () => {
  const { pagina, editor } = await editorDeTaua({ sujo: true });
  let perguntas = 0;
  pagina.contexto.window.confirm = () => { perguntas += 1; return true; };
  editor.querySelector('#manual-observacoes').value = 'ainda digitando';
  pagina.executar('manualAbrir(__m)');
  assert.equal(perguntas, 0);
  assert.equal(editor.querySelector('#manual-observacoes').value, 'ainda digitando');
  assert.ok(!pagina.pedidos.some((p) => p.url === `/api/transferegov-manual/${TAUA.codigoIbge}`));
});

test('motivo de retirada digitado conta como nao salvo; caixa fechada ou vazia, nao', async () => {
  const { pagina, editor } = await editorDeTaua({ sujo: false });
  const pendente = () => pagina.executar('manualTemAlteracoesNaoSalvas()');
  assert.equal(pendente(), false);
  const caixa = editor.querySelector('#manual-retirada');
  caixa.hidden = false;
  assert.equal(pendente(), false, 'aberta e vazia');
  editor.querySelector('#manual-retirar-motivo').value = 'registro feito no município errado';
  assert.equal(pendente(), true);
  pagina.contexto.window.confirm = () => false;
  pagina.executar('manualFechar()');
  assert.equal(pagina.executar('manualEditor?.municipio.nome'), 'Tauá', 'recusada a pergunta, o painel continua aberto');
  caixa.hidden = true;
  assert.equal(pendente(), false, 'retirada cancelada');
});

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

async function comLoteTerminado({ exportacao = { status: 201, corpo: { arquivo: 'ficticio.xlsx', bytes: 2048, pasta: 'exportacoes' } } } = {}) {
  const responder = (url, opcoes) => {
    if (url === '/api/lotes/abc123/exportar' && opcoes.method === 'POST') return exportacao;
    return recusaLotes(url, opcoes);
  };
  const pagina = await comSelecionados([TAUA], responder);
  pagina.contexto.__lote = loteTerminado;
  pagina.executar('renderLote(__lote)');
  return pagina;
}

test('comecar outro lote por cima de um resultado nao exportado pergunta antes; recusado, nada e pedido', async () => {
  const pagina = await comLoteTerminado();
  const perguntas = [];
  pagina.contexto.window.confirm = (texto) => { perguntas.push(texto); return false; };
  pagina.elemento('lote-iniciar').disparar('click');
  await assentar();
  assert.equal(perguntas.length, 1);
  assert.match(perguntas[0], /ainda não foi exportado para o Excel nesta janela/);
  assert.deepEqual(lotesPedidos(pagina), []);

  pagina.contexto.window.confirm = () => true;
  pagina.elemento('lote-iniciar').disparar('click');
  await assentar();
  assert.equal(lotesPedidos(pagina).length, 1);
});

test('depois de exportar, o lote seguinte comeca sem pergunta', async () => {
  const pagina = await comLoteTerminado();
  pagina.elemento('lote-exportar').disparar('click');
  await assentar();
  let perguntas = 0;
  pagina.contexto.window.confirm = () => { perguntas += 1; return false; };
  pagina.elemento('lote-iniciar').disparar('click');
  await assentar();
  assert.equal(perguntas, 0);
  assert.equal(lotesPedidos(pagina).length, 1);
});

test('exportacao que falhou nao conta como exportado', async () => {
  const pagina = await comLoteTerminado({ exportacao: { status: 503, corpo: { erro: 'Falha fictícia.' } } });
  pagina.elemento('lote-exportar').disparar('click');
  await assentar();
  assert.equal(pagina.executar('loteSemExportar()'), true);
});

test('lote sem nenhum municipio consultado nao segura nada', async () => {
  const pagina = await comLoteTerminado();
  pagina.executar("ultimoLote = { ...__lote, estado: 'cancelado', itens: [{ estado: 'cancelado' }] };");
  assert.equal(pagina.executar('loteSemExportar()'), false);
});

test('fechar a janela pergunta com lote em andamento ou nao exportado, e deixa de perguntar depois de exportar', async () => {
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
  assert.equal(pergunta(), true, 'resultado não exportado');
  pagina.elemento('lote-exportar').disparar('click');
  await assentar();
  assert.equal(pergunta(), false, 'exportado');
  pagina.executar('loteEmAndamento = true;');
  assert.equal(pergunta(), true, 'lote em andamento');
});

// ------------------------------------------------------------------ da tabela do lote para a conferencia
test('cada linha do lote abre a conferencia daquele municipio', async () => {
  const pagina = await comLoteTerminado();
  const botao = pagina.elemento('lote-corpo').querySelectorAll('button').find((b) => b.textContent === 'Conferência');
  assert.equal(botao.getAttribute('aria-label'), 'Conferência manual do Transferegov: Tauá (CE)');
  botao.disparar('click');
  assert.ok(pagina.pedidos.some((p) => p.metodo === 'GET' && p.url === `/api/transferegov-manual/${TAUA.codigoIbge}`));
  assert.equal(pagina.executar('manualEditor.municipio.nome'), 'Tauá');
});

// ------------------------------------------------------------------ exportacoes mais antigas
const arquivos = (quantos) => Array.from({ length: quantos }, (_, i) => ({
  nome: `consulta-ficticia-${String(i).padStart(2, '0')}.xlsx`, modificadoEm: new Date(Date.UTC(2026, 10, 20, 10, i)).toISOString(), idadeEmDias: 1, antiga: false,
}));

async function comExportacoes(quantos) {
  const lista = arquivos(quantos);
  const pagina = await abrirPagina({ responder: (url) => (url === '/api/exportacoes' ? { corpo: { prazoEmDias: 90, total: quantos, antigas: 0, arquivos: lista } } : undefined) });
  await assentar();
  const links = () => pagina.elemento('exportacoes-anteriores-lista').querySelectorAll('a').map((a) => a.getAttribute('download'));
  return { pagina, links, botao: pagina.elemento('exportacoes-anteriores-todas') };
}

test('ate 20 exportacoes nao ha botao "Mostrar todas"', async () => {
  const { links, botao } = await comExportacoes(20);
  assert.equal(links().length, 20);
  assert.equal(botao.hidden, true);
});

test('acima de 20, "Mostrar todas" alcanca as mais antigas e volta a recolher, sem pedir nada ao servidor', async () => {
  const { pagina, links, botao } = await comExportacoes(25);
  const pedidos = pagina.pedidos.length;
  assert.equal(links().length, 20);
  assert.ok(!links().includes('consulta-ficticia-00.xlsx'));
  assert.equal(botao.hidden, false);
  assert.equal(botao.textContent, 'Mostrar todas (25)');

  botao.disparar('click');
  assert.equal(links().length, 25);
  assert.equal(links().at(-1), 'consulta-ficticia-00.xlsx');
  assert.equal(pagina.elemento('exportacoes-anteriores-resto').textContent, '');
  assert.equal(botao.textContent, 'Mostrar só as 20 mais recentes');

  botao.disparar('click');
  assert.equal(links().length, 20);
  assert.equal(normalizar(textoVisivel(pagina.elemento('exportacoes-anteriores-resto'), 'simplificada')), 'Há mais 5 exportação(ões) que não aparecem aqui.');
  assert.equal(pagina.pedidos.length, pedidos);
});
