// Selecao de municipios na pagina: inicializacao, gravacao, falhas e migracao da chave antiga do navegador. Roda os
// scripts REAIS da pagina num DOM de mentira (suporte-dom.js), com um servidor local SIMULADO: nenhuma rede, nenhum
// arquivo, nenhum dado real.
import test from 'node:test';
import assert from 'node:assert/strict';
import { abrirPagina, textoVisivel, normalizar } from './suporte-dom.js';

const CHAVE = 'municipiosSelecionados.v1';
const SOBRAL = { codigoIbge: '2312908', nome: 'Sobral', uf: 'CE', ufNome: 'Ceará' };
const TAUA = { codigoIbge: '2313302', nome: 'Tauá', uf: 'CE', ufNome: 'Ceará' };
const SEM_PREFEITURA = ['5300108', '2605459'];
const respirar = async () => { for (let i = 0; i < 8; i += 1) await new Promise((r) => setImmediate(r)); };

/** Servidor local de mentira para /api/selecao; o resto fica pendurado. */
function servidorFalso({ municipios = [], existe = false, gravavel = true, aviso = null, aoGravar, aoLer } = {}) {
  const gravacoes = [];
  const responder = (url, opcoes) => {
    if (url !== '/api/selecao') return undefined;
    if ((opcoes.method ?? 'GET') === 'GET') return aoLer ? aoLer() : { corpo: { municipios, existe, gravavel, aviso, semPrefeitura: SEM_PREFEITURA } };
    const lista = JSON.parse(opcoes.body).municipios;
    gravacoes.push(lista);
    return aoGravar ? aoGravar(lista, gravacoes.length) : { corpo: { total: lista.length, aviso: null } };
  };
  return { responder, gravacoes };
}
async function abrir(configuracao, armazenado) {
  const servidor = servidorFalso(configuracao);
  const pagina = await abrirPagina({ responder: servidor.responder, armazenado });
  await respirar();
  return { ...pagina, ...servidor };
}
const adicionar = async (pagina, m) => { pagina.contexto.__m = m; pagina.executar('alternar(__m)'); await respirar(); };
const selecionadosNaTela = (pagina) => pagina.executar('selecionados.map((m) => m.codigoIbge).join()');
const aviso = (pagina) => (pagina.elemento('sel-aviso').hidden ? '' : pagina.elemento('sel-aviso').textContent);
const navegadorGravou = (pagina) => pagina.armazenamento.chamadas.filter(([op]) => op === 'setItem');
const removeuAChave = (pagina) => pagina.armazenamento.chamadas.some(([op, k]) => op === 'removeItem' && k === CHAVE);

// ------------------------------------------------------------------------------------------ inicializacao
test('enquanto a seleção não carrega, nada muda nem é gravado (a lista salva não é sobrescrita por uma vazia)', async () => {
  let liberar;
  const espera = new Promise((r) => { liberar = r; });
  const pagina = await abrir({ aoLer: () => espera });
  pagina.executar(`ultimosResultados = [${JSON.stringify(TAUA)}]; renderResultados();`);
  const botao = pagina.elemento('resultados').querySelector('button');
  assert.equal(botao.getAttribute('disabled'), 'disabled', '"Adicionar" desativado');
  await adicionar(pagina, TAUA);
  pagina.executar('remover("2312908", false); limparTudo(); limparTudo(); salvarSelecao();');
  await respirar();
  assert.equal(selecionadosNaTela(pagina), '');
  assert.deepEqual(pagina.gravacoes, []);
  assert.equal(pagina.elemento('sel-vazio').hidden, true, 'não afirma "nenhum selecionado" antes de saber');
  assert.match(pagina.elemento('sel-estado').textContent, /Carregando a seleção salva/);

  liberar({ corpo: { municipios: [SOBRAL], existe: true, gravavel: true, aviso: null, semPrefeitura: SEM_PREFEITURA } });
  await respirar();
  assert.equal(selecionadosNaTela(pagina), SOBRAL.codigoIbge);
  assert.equal(pagina.elemento('resultados').querySelector('button').getAttribute('disabled'), null, '"Adicionar" liberado');
  assert.equal(pagina.elemento('sel-estado').textContent, '');
  assert.deepEqual(pagina.gravacoes, [], 'carregar não grava');
});

test('seleção salva aparece na tela e cada mudança é enviada inteira; "remover todos" envia lista vazia', async () => {
  const pagina = await abrir({ municipios: [SOBRAL], existe: true });
  assert.match(normalizar(textoVisivel(pagina.elemento('selecionados'), 'simplificada')), /Sobral/);
  assert.equal(pagina.elemento('contagem').textContent, '(1)');
  await adicionar(pagina, TAUA);
  pagina.executar('limparTudo()'); // pede confirmacao no proprio botao
  pagina.executar('limparTudo()');
  await respirar();
  assert.deepEqual(pagina.gravacoes, [[SOBRAL, TAUA], []]);
  assert.deepEqual(navegadorGravou(pagina), []);
  const envio = pagina.pedidos.find((p) => p.metodo === 'PUT');
  assert.equal(envio.url, '/api/selecao');
  assert.equal(envio.opcoes.headers['Content-Type'], 'application/json');
  assert.equal(envio.opcoes.keepalive, true);
  assert.deepEqual(Object.keys(JSON.parse(envio.corpo)), ['municipios']);
});

test('só os quatro campos vão para o servidor, mesmo que o objeto da tela tenha mais coisas', async () => {
  const pagina = await abrir({});
  await adicionar(pagina, { ...TAUA, populacao: 65035, responsavel: 'Pessoa', distanciaKm: 343 });
  assert.deepEqual(pagina.gravacoes, [[TAUA]]);
});

test('as gravações saem uma por vez, na ordem das mudanças', async () => {
  const pendentes = [];
  const pagina = await abrir({ aoGravar: () => new Promise((r) => pendentes.push(r)) });
  await adicionar(pagina, SOBRAL);
  await adicionar(pagina, TAUA);
  assert.equal(pagina.gravacoes.length, 1, 'a segunda espera a primeira');
  pendentes[0]({ corpo: { total: 1, aviso: null } });
  await respirar();
  assert.deepEqual(pagina.gravacoes, [[SOBRAL], [SOBRAL, TAUA]]);
});

// ------------------------------------------------------------------------------------------ falhas
test('falha ao carregar: botões desativados, aviso e "Tentar carregar de novo"; nada é gravado', async () => {
  let vez = 0;
  const pagina = await abrir({
    aoLer: () => (++vez === 1
      ? { status: 500, corpo: { erro: 'Erro interno.' } }
      : { corpo: { municipios: [SOBRAL], existe: true, gravavel: true, aviso: null, semPrefeitura: SEM_PREFEITURA } }),
  });
  assert.match(aviso(pagina), /Não foi possível carregar a seleção salva \(Erro interno\.\).*Nada foi alterado/);
  const botao = pagina.elemento('sel-tentar');
  assert.equal(botao.hidden, false);
  assert.equal(botao.textContent, 'Tentar carregar de novo');
  await adicionar(pagina, TAUA);
  assert.deepEqual([selecionadosNaTela(pagina), pagina.gravacoes], ['', []]);
  botao.disparar('click');
  await respirar();
  assert.equal(selecionadosNaTela(pagina), SOBRAL.codigoIbge);
  assert.equal(aviso(pagina), '');
  assert.equal(botao.hidden, true);
});

test('falha ao gravar: a seleção continua na tela, o aviso diz que NÃO foi salva e dá para tentar de novo', async () => {
  const pagina = await abrir({
    aoGravar: (lista, vez) => (vez === 1 ? { status: 503, corpo: { erro: 'Disco cheio.', codigo: 'GRAVACAO' } } : { corpo: { total: lista.length, aviso: null } }),
  });
  await adicionar(pagina, TAUA);
  assert.equal(selecionadosNaTela(pagina), TAUA.codigoIbge);
  assert.match(aviso(pagina), /A seleção NÃO foi salva\. Disco cheio\..*não foi substituído/);
  assert.equal(pagina.elemento('sel-tentar').textContent, 'Tentar salvar de novo');
  pagina.elemento('sel-tentar').disparar('click');
  await respirar();
  assert.deepEqual(pagina.gravacoes, [[TAUA], [TAUA]]);
  assert.equal(aviso(pagina), '');
  assert.equal(pagina.elemento('sel-tentar').hidden, true);
});

test('arquivo bloqueado (versão desconhecida ou ilegível): o aviso fica, dá para selecionar e nada é enviado', async () => {
  const pagina = await abrir({ existe: true, gravavel: false, aviso: 'Formato de versão desconhecida.' }, { [CHAVE]: JSON.stringify([SOBRAL]) });
  assert.equal(aviso(pagina), 'Formato de versão desconhecida.');
  assert.equal(selecionadosNaTela(pagina), '', 'não migra por cima de um arquivo que existe');
  await adicionar(pagina, TAUA);
  assert.equal(selecionadosNaTela(pagina), TAUA.codigoIbge);
  assert.deepEqual(pagina.gravacoes, []);
  assert.equal(aviso(pagina), 'Formato de versão desconhecida.');
  assert.equal(removeuAChave(pagina), false);
});

test('aviso de carregamento (arquivo corrompido) não é apagado por uma gravação bem-sucedida', async () => {
  const pagina = await abrir({ aviso: 'O arquivo da seleção estava inválido.' });
  await adicionar(pagina, TAUA);
  assert.equal(aviso(pagina), 'O arquivo da seleção estava inválido.');
});

// ------------------------------------------------------------------------------------------ migracao
test('migração: sem arquivo, a seleção antiga vai ao servidor e a chave só é removida depois da confirmação', async () => {
  let confirmar;
  const antiga = [SOBRAL, { codigoIbge: '5300108', nome: 'Brasília', uf: 'DF', ufNome: '' }, SOBRAL, { lixo: true }, TAUA];
  const pagina = await abrir({ aoGravar: () => new Promise((r) => { confirmar = r; }) }, { [CHAVE]: JSON.stringify(antiga) });
  assert.deepEqual(pagina.gravacoes, [[SOBRAL, TAUA]], 'sem repetidos, inválidos nem unidades sem prefeitura');
  assert.equal(removeuAChave(pagina), false, 'ainda não confirmou');
  assert.ok(pagina.armazenamento.dados.has(CHAVE));
  confirmar({ corpo: { total: 2, aviso: null } });
  await respirar();
  assert.equal(removeuAChave(pagina), true);
  assert.equal(pagina.armazenamento.dados.has(CHAVE), false);
  assert.match(pagina.elemento('sel-estado').textContent, /trazida para este computador \(2\)/);
  assert.deepEqual(navegadorGravou(pagina), []);

  // Segunda abertura: o arquivo ja existe; nada de migrar outra vez, mesmo que a chave reaparecesse.
  const outra = await abrir({ municipios: [SOBRAL, TAUA], existe: true }, { [CHAVE]: JSON.stringify([TAUA]) });
  assert.deepEqual(outra.gravacoes, []);
  assert.equal(selecionadosNaTela(outra), `${SOBRAL.codigoIbge},${TAUA.codigoIbge}`);
  assert.equal(outra.armazenamento.chamadas.some(([op, k]) => op === 'getItem' && k === CHAVE), false);
});

test('migração que falha mantém a chave antiga; ao conseguir salvar depois, ela é removida', async () => {
  const pagina = await abrir(
    { aoGravar: (lista, vez) => (vez === 1 ? { status: 503, corpo: { erro: 'Falhou.' } } : { corpo: { total: lista.length, aviso: null } }) },
    { [CHAVE]: JSON.stringify([SOBRAL]) },
  );
  assert.equal(removeuAChave(pagina), false);
  assert.match(aviso(pagina), /NÃO foi salva/);
  assert.equal(selecionadosNaTela(pagina), SOBRAL.codigoIbge);
  pagina.elemento('sel-tentar').disparar('click');
  await respirar();
  assert.equal(removeuAChave(pagina), true);
});

test('sem chave antiga (ou ilegível), a seleção começa vazia e nada é enviado', async () => {
  for (const armazenado of [{}, { [CHAVE]: 'não é JSON' }, { [CHAVE]: '[]' }, { [CHAVE]: '{"a":1}' }]) {
    const pagina = await abrir({}, armazenado);
    assert.equal(selecionadosNaTela(pagina), '');
    assert.deepEqual(pagina.gravacoes, []);
    assert.equal(pagina.elemento('sel-vazio').hidden, false);
    assert.equal(removeuAChave(pagina), false);
  }
});
