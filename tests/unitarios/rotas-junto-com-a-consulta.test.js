// Rotas junto com cada consulta (um municipio ou lote). DOM de mentira e servidor simulado ("Google falso" e contador
// de mentira): sem navegador, sem rede e sem consumir consulta nenhuma.
import test from 'node:test';
import assert from 'node:assert/strict';
import { abrirPagina, textoVisivel, normalizar } from './suporte-dom.js';

const assentar = async () => { for (let i = 0; i < 20; i += 1) await new Promise((r) => setImmediate(r)); };
const texto = (pagina, id) => normalizar(textoVisivel(pagina.elemento(id), 'simplificada'));
const municipio = (n) => ({ codigoIbge: String(2300000 + n), nome: `Ficticio ${n}`, uf: 'CE' });
const M = municipio(1);
/** Texto da linha do municipio no painel "Rotas até a capital". */
const linha = (pagina, m = M) => normalizar(textoVisivel(pagina.elemento('rotas-corpo').filhos.find((tr) => tr.textContent.includes(m.nome)), 'simplificada'));

/** Servidor falso com contador proprio: conta antes de "chamar", como o real. */
function servidorFalso({ situacao = 'pronto', restantes = 300, resposta = {} } = {}) {
  const s = { restantes, chamadas: [] };
  s.responder = (url, opcoes) => {
    if (url === '/api/rotas-google/estado') {
      return { corpo: { situacao: s.restantes === 0 && situacao === 'pronto' ? 'limite-atingido' : situacao, limiteMensal: 300, maximoPorLote: 30, intervaloMinimoSegundos: 7.5, contador: { situacao: 'ok', contagem: 300 - s.restantes, restantes: s.restantes }, cotasDoGoogle: { porDia: 100, porMinuto: 100 } } };
    }
    if (url === '/api/rotas-google/verificar-lote') {
      const { codigos } = JSON.parse(opcoes.body);
      if (codigos.length > s.restantes) return { status: 429, corpo: { erro: `O lote tem ${codigos.length}, mas restam só ${s.restantes}.`, codigo: 'LOTE_MAIOR_QUE_O_SALDO' } };
      return { corpo: { quantidade: codigos.length, restantes: s.restantes, limite: 300 } };
    }
    if (url.startsWith('/api/rotas-google/consulta/')) {
      const codigo = url.split('/').at(-1);
      s.chamadas.push(codigo);
      s.restantes -= 1;
      return { corpo: { codigoIbge: codigo, status: 'ok', distanciaKm: 123.4, capital: { nome: 'Fortaleza', uf: 'CE' }, consultadoEm: '2026-12-23T12:00:00.000Z', consumo: { contagem: 300 - s.restantes, restantes: s.restantes }, ...resposta } };
    }
    if (url.startsWith('/api/consulta?')) return { corpo: { codigoIbge: M.codigoIbge, municipio: M, geradoEm: '2026-12-23T12:00:00.000Z', duracaoMs: 1, blocos: [{ id: 'cauc', titulo: 'CAUC', status: 'ok', campos: [], detalhes: [] }, { id: 'pendencias', titulo: 'Pendências', status: 'pendente', campos: [], detalhes: [] }] } };
    return undefined;
  };
  return s;
}

async function abrir(opcoes) {
  const s = servidorFalso(opcoes);
  const pagina = await abrirPagina({ responder: s.responder });
  await assentar();
  pagina.contexto.__m = M;
  pagina.contexto.__grupo = Array.from({ length: 5 }, (_, i) => municipio(i + 1));
  return { s, pagina };
}

test('consultar um municipio consulta a rota uma unica vez, sem outro clique; uma nova consulta iniciada pela pessoa consulta de novo', async () => {
  const { s, pagina } = await abrir();
  pagina.executar("consultarMunicipio(__m, 'busca-estado')");
  await assentar();
  assert.deepEqual(s.chamadas, [M.codigoIbge]);
  assert.match(linha(pagina), /Fortaleza \(CE\) 123,4 km OK/);
  assert.doesNotMatch(texto(pagina, 'resultado'), /123,4|Rota até a capital/, 'a rota fica só no painel');

  pagina.executar("consultarMunicipio(__m, 'busca-estado')");
  await assentar();
  assert.equal(s.chamadas.length, 2, 'nada é reaproveitado para evitar a chamada');
  assert.match(linha(pagina), /123,4 km/);
});

test('lote: uma consulta por municipio, em serie; o resultado aparece no painel de rotas', async () => {
  const { s, pagina } = await abrir();
  pagina.executar('rotasJuntoComAConsulta(__grupo)');
  pagina.executar('rotasJuntoComAConsulta(__grupo)');
  await assentar();
  assert.equal(s.chamadas.length, 5);
  assert.equal(new Set(s.chamadas).size, 5);
  assert.match(linha(pagina), /123,4 km/);
  assert.match(texto(pagina, 'rotas-estado'), /Concluído: 5/);
});

test('o botao "Consultar selecionados" do lote dispara as rotas do grupo', async () => {
  const s = servidorFalso();
  const pagina = await abrirPagina({
    responder: (url, opcoes) => {
      if (url === '/api/selecao') return { corpo: { municipios: [M, municipio(2)], podeGravar: true, semPrefeitura: [] } };
      if (url === '/api/lotes' && opcoes.method === 'POST') return { corpo: { id: 'x', estado: 'concluido', total: 2, concluidos: 2, emAndamento: 0, comAlgumaFonteIndisponivel: 0, arquivosNacionais: null, itens: [M, municipio(2)].map((m) => ({ ...m, estado: 'concluido', fontes: {} })) } };
      return s.responder(url, opcoes);
    },
  });
  await assentar();
  assert.equal(s.chamadas.length, 0, 'abrir a pagina e selecionar nao consulta');
  pagina.elemento('lote-iniciar').disparar('click');
  await assentar();
  assert.deepEqual(s.chamadas, [M.codigoIbge, municipio(2).codigoIbge]);
  assert.match(texto(pagina, 'rotas-corpo'), /123,4 km/);
  assert.doesNotMatch(texto(pagina, 'lote-corpo'), /123,4/, 'a tabela do lote não repete a rota');
});

for (const [nome, opcoes, motivo] of [
  ['desligada', { situacao: 'desligado' }, /está desligada/],
  ['sem chave', { situacao: 'sem-chave' }, /chave do Google não está configurada/],
  ['limite atingido', { restantes: 0 }, /limite de 300 consultas deste mês foi atingido/],
  ['lote maior que o saldo', { restantes: 3 }, /restam só 3/],
]) {
  test(`rotas ${nome}: nenhuma chamada e "não consultado" com o motivo, sem distancia`, async () => {
    const { s, pagina } = await abrir(opcoes);
    pagina.executar('rotasJuntoComAConsulta(__grupo)');
    await assentar();
    assert.equal(s.chamadas.length, 0);
    const celula = linha(pagina);
    assert.match(celula, /não consultado/);
    assert.match(celula, motivo);
    assert.doesNotMatch(celula, /km/);
  });
}

test('cota do Google recusada: para na primeira, sem repetir e sem gastar as demais', async () => {
  const { s, pagina } = await abrir({ resposta: { status: 'indisponivel', codigo: 'COTA', motivo: 'Cota do Google atingida.' } });
  pagina.executar('rotasJuntoComAConsulta(__grupo)');
  await assentar();
  assert.equal(s.chamadas.length, 1);
  const celula = linha(pagina, municipio(2));
  assert.match(celula, /não consultado.*Cota do Google atingida/);
});

test('cancelar no meio: o que ja saiu aparece, o resto fica "não consultado" e nada mais e chamado', async () => {
  const s = servidorFalso();
  let liberar;
  const pagina = await abrirPagina({
    responder: async (url, opcoes) => {
      if (url.startsWith('/api/rotas-google/consulta/')) await new Promise((r) => { liberar = r; });
      return s.responder(url, opcoes);
    },
  });
  pagina.contexto.__grupo = [municipio(1), municipio(2), municipio(3)];
  pagina.executar('rotasJuntoComAConsulta(__grupo)');
  await assentar();
  pagina.executar('rotasCancelarConsulta()');
  liberar();
  await assentar();
  assert.equal(s.chamadas.length, 1);
  assert.match(texto(pagina, 'rotas-estado'), /Cancelado: 1/);
  assert.match(linha(pagina, municipio(3)), /não consultado.*cancelada/);
});
