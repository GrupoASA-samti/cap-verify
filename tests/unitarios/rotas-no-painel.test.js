// Toda rota aparece dentro do painel "Rotas até a capital", inclusive a de um municipio consultado depois e sozinho.
// DOM de mentira e servidor simulado ("Google falso"): sem rede e sem consumir consulta nenhuma.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { abrirPagina, textoVisivel, normalizar } from './suporte-dom.js';

const assentar = async () => { for (let i = 0; i < 40; i += 1) await new Promise((r) => setImmediate(r)); };
const municipio = (codigoIbge, nome) => ({ codigoIbge, nome, uf: 'CE' });
const TAUA = municipio('2313302', 'Tauá');
const SOBRAL = municipio('2312908', 'Sobral');
const CRATO = municipio('2304202', 'Crato');
const KM = { 2313302: 343.5, 2312908: 246.2, 2304202: 505.1 };
const TODOS = [TAUA, SOBRAL, CRATO];
const OUTROS_LUGARES = ['resultado', 'lote-corpo', 'lote-detalhe', 'selecionados'];

async function abrir(selecao) {
  const chamadas = [];
  const pagina = await abrirPagina({
    responder: (url, opcoes) => {
      if (url === '/api/selecao') return { corpo: { municipios: selecao, podeGravar: true, semPrefeitura: [] } };
      if (url === '/api/lotes' && opcoes.method === 'POST') return { corpo: { id: 'x', estado: 'concluido', total: selecao.length, concluidos: selecao.length, emAndamento: 0, comAlgumaFonteIndisponivel: 0, arquivosNacionais: null, itens: selecao.map((m) => ({ ...m, estado: 'concluido', fontes: {} })) } };
      if (url === '/api/rotas-google/estado') return { corpo: { situacao: 'pronto', limiteMensal: 300, maximoPorLote: 30, contador: { situacao: 'ok', contagem: 0, restantes: 300 }, cotasDoGoogle: { porDia: 100, porMinuto: 100 } } };
      if (url === '/api/rotas-google/verificar-lote') return { corpo: { quantidade: 1, restantes: 300, limite: 300 } };
      if (url.startsWith('/api/rotas-google/consulta/')) {
        const codigo = url.split('/').at(-1);
        chamadas.push(codigo);
        return { corpo: { codigoIbge: codigo, status: 'ok', distanciaKm: KM[codigo], capital: { nome: 'Fortaleza', uf: 'CE' }, consultadoEm: '2026-12-23T12:00:00.000Z' } };
      }
      if (url.startsWith('/api/consulta?')) {
        const m = TODOS.find((x) => url.endsWith(x.codigoIbge));
        return { corpo: { codigoIbge: m.codigoIbge, municipio: m, geradoEm: '2026-12-23T12:00:00.000Z', duracaoMs: 1, blocos: [{ id: 'cauc', titulo: 'CAUC', status: 'ok', campos: [], detalhes: [] }] } };
      }
      return undefined;
    },
  });
  await assentar();
  const consultarSozinho = async (m) => {
    pagina.contexto.__m = m;
    pagina.executar("consultarMunicipio(__m, 'busca-estado')");
    await assentar();
  };
  const linhas = () => pagina.elemento('rotas-corpo').filhos.map((tr) => normalizar(textoVisivel(tr, 'simplificada')));
  const foraDoPainel = () => OUTROS_LUGARES.map((id) => normalizar(textoVisivel(pagina.elemento(id), 'simplificada'))).join(' ');
  return { pagina, chamadas, consultarSozinho, linhas, foraDoPainel };
}
const conferirLinhas = (linhas, municipios) => {
  assert.equal(linhas.length, municipios.length);
  municipios.forEach((m, i) => assert.match(linhas[i], new RegExp(`^${m.nome} CE Fortaleza \\(CE\\) ${String(KM[m.codigoIbge]).replace('.', ',')} km`)));
};

test('dois em lote e um terceiro sozinho: os três ficam no painel, nenhum fora dele, e só três chamadas', async (t) => {
  const p = await abrir([TAUA, SOBRAL]);
  p.pagina.elemento('lote-iniciar').disparar('click');
  await assentar();
  conferirLinhas(p.linhas(), [TAUA, SOBRAL]);
  await p.consultarSozinho(CRATO);
  conferirLinhas(p.linhas(), [TAUA, SOBRAL, CRATO]);
  assert.match(p.foraDoPainel(), /Crato — CE/, 'o resultado das outras fontes continua aparecendo');
  assert.doesNotMatch(p.foraDoPainel(), /343,5|246,2|505,1|Rota até a capital|Distância de carro/);
  assert.deepEqual(p.chamadas, [TAUA.codigoIbge, SOBRAL.codigoIbge, CRATO.codigoIbge]);
  t.diagnostic(`dois em lote e um sozinho: ${p.chamadas.length} chamadas simuladas`);
});

test('três consultas isoladas, sem seleção: ficam no painel na ordem em que foram feitas', async (t) => {
  const p = await abrir([]);
  for (const m of [TAUA, SOBRAL, CRATO]) await p.consultarSozinho(m);
  conferirLinhas(p.linhas(), [TAUA, SOBRAL, CRATO]);
  assert.equal(p.pagina.elemento('rotas-tabela').hidden, false);
  await p.consultarSozinho(TAUA);
  conferirLinhas(p.linhas(), [TAUA, SOBRAL, CRATO]);
  assert.equal(p.chamadas.length, 4, 'uma por consulta iniciada pela pessoa');
  p.pagina.executar('rotasLimparResultados()');
  assert.deepEqual(p.linhas(), []);
  t.diagnostic(`três isoladas e uma repetida: ${p.chamadas.length} chamadas simuladas`);
});

test('no HTML, as linhas de rota ficam dentro do painel, e nenhum outro trecho da página desenha rota', async () => {
  const html = await readFile(new URL('../../src/app/public/index.html', import.meta.url), 'utf8');
  const painel = html.slice(html.indexOf('id="rotas-painel"'), html.indexOf('id="resultado"'));
  assert.match(painel, /<tbody id="rotas-corpo">/);
  assert.equal((html.match(/<th>[^<]*Rota até a capital/g) ?? []).length, 0, 'sem coluna de rota na tabela do lote');
  const app = await readFile(new URL('../../src/app/public/app.js', import.meta.url), 'utf8');
  assert.doesNotMatch(app, /rotasBloco|rotasCelula/);
});
