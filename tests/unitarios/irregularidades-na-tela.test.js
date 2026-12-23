// Consulta automatica do Transferegov na tela: resultado do municipio, lote, lista de selecionados. DOM de mentira,
// servidor simulado, dados ficticios: sem navegador e sem rede.
import test from 'node:test';
import assert from 'node:assert/strict';
import { abrirPagina, textoVisivel, normalizar } from './suporte-dom.js';

const TAUA = { codigoIbge: '2313302', nome: 'Tauá', uf: 'CE' };
const assentar = async () => { for (let i = 0; i < 5; i += 1) await new Promise((r) => setImmediate(r)); };
const texto = (pagina, id) => normalizar(textoVisivel(pagina.elemento(id), 'simplificada'));

const resumo = (textoDoResumo, status = 'ok', avisos = ['aviso fictício']) => ({ status, texto: textoDoResumo, avisos, coletadoEm: '2026-12-21T12:00:00.000Z' });
const dados = (r, extra = {}) => ({ status: r.status, fonte: 'Fonte fictícia', url: 'https://discricionarias.transferegov.sistema.gov.br/voluntarias/', registros: [], cobertura: [], resumo: r, ...extra });
const resultado = { codigoIbge: TAUA.codigoIbge, municipio: TAUA, geradoEm: '2026-12-21T12:00:00.000Z', duracaoMs: 10, blocos: [] };

test('consultar um municipio ja consulta o Transferegov, sem outro clique, e mostra o resumo e os registros', async () => {
  const registros = [{ dataDoRegistro: '01/01/2000', situacao: 'Inadimplente', cnpj: '00.000.000/0001-91', ente: 'ENTE FICTICIO', eventos: [] }];
  const pagina = await abrirPagina({
    responder: (url) => {
      if (url.startsWith('/api/consulta?')) return { corpo: resultado };
      if (url.startsWith('/api/transferegov-irregularidades?')) return { corpo: dados(resumo('1 em aberto desde 02/05/2025'), { registros }) };
      return undefined;
    },
  });
  pagina.executar(`consultar('${TAUA.codigoIbge}')`);
  await assentar();
  assert.equal(pagina.pedidos.filter((p) => p.url === `/api/transferegov-irregularidades?codigo=${TAUA.codigoIbge}`).length, 1);
  assert.match(texto(pagina, 'resultado'), /1 em aberto desde 02\/05\/2025/);
  assert.match(texto(pagina, 'resultado'), /aviso fictício/);
  assert.match(texto(pagina, 'resultado'), /Ver registros do Transferegov.*ENTE FICTICIO/);

  pagina.elemento('resultado').querySelectorAll('button').find((b) => b.textContent === 'Consultar de novo').disparar('click');
  await assentar();
  assert.equal(pagina.pedidos.at(-1).url, `/api/transferegov-irregularidades?codigo=${TAUA.codigoIbge}&novo=1`);
});

test('falha do Transferegov aparece como falha, com "Tentar de novo", e nao apaga o resultado das fontes', async () => {
  const pagina = await abrirPagina({
    responder: (url) => {
      if (url.startsWith('/api/consulta?')) return { corpo: resultado };
      if (url.startsWith('/api/transferegov-irregularidades?')) return { status: 503, corpo: { erro: 'Falha fictícia.' } };
      return undefined;
    },
  });
  pagina.executar(`consultar('${TAUA.codigoIbge}')`);
  await assentar();
  assert.match(texto(pagina, 'resultado'), /Tauá — CE/);
  assert.match(texto(pagina, 'resultado'), /Não foi possível consultar o Transferegov: Falha fictícia\./);
  assert.match(texto(pagina, 'resultado'), /Tentar de novo/);
  assert.doesNotMatch(texto(pagina, 'resultado'), /Nenhum registro/);
});

test('o lote mostra o resumo por municipio, continua acompanhando enquanto ha pendentes e atualiza a lista de selecionados', async () => {
  const item = (codigoIbge, nome, transferegov) => ({ codigoIbge, nome, uf: 'CE', estado: 'concluido', fontes: {}, transferegov });
  const lote = {
    id: 'abc123', estado: 'concluido', total: 2, concluidos: 2, emAndamento: 0, comAlgumaFonteIndisponivel: 0, concluidoEm: '2026-12-21T12:00:00.000Z',
    transferegovPendentes: 1, arquivosNacionais: null,
    itens: [
      item(TAUA.codigoIbge, 'Tauá', { estado: 'concluido', resumo: resumo('8 inadimplências excluídas, última exclusão em 16/09/2026') }),
      item('2304202', 'Crato', { estado: 'na-fila', resumo: null }),
    ],
  };
  const pagina = await abrirPagina({
    responder: (url) => (url === '/api/selecao' ? { corpo: { municipios: [TAUA], podeGravar: true, semPrefeitura: [] } } : undefined),
  });
  await assentar();
  pagina.contexto.__lote = lote;
  pagina.executar('renderLote(__lote)');
  assert.match(texto(pagina, 'lote-corpo'), /8 inadimplências excluídas/);
  assert.match(texto(pagina, 'lote-corpo'), /na fila/);
  assert.match(texto(pagina, 'lote-estado'), /Transferegov: 1 de 2 encerrados/);
  assert.equal(pagina.elemento('lote-cancelar').hidden, false, 'ainda da para cancelar a fila');
  assert.match(texto(pagina, 'selecionados'), /consulta automática.*8 inadimplências excluídas/);
});

test('o resultado aberto a partir do lote usa o que o lote ja obteve, sem consultar outra vez', async () => {
  const pagina = await abrirPagina();
  pagina.contexto.__r = { ...resultado, transferegov: { estado: 'concluido', dados: dados(resumo('Nenhum registro encontrado na consulta (não significa que esteja regular)')) } };
  pagina.executar(`renderResultado(__r, $('lote-detalhe'))`);
  assert.match(texto(pagina, 'lote-detalhe'), /não significa que esteja regular/);
  assert.ok(!pagina.pedidos.some((p) => p.url.startsWith('/api/transferegov-irregularidades')));
});
