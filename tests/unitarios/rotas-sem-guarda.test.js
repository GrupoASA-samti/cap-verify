// Sem cache de rotas: o resultado vive so na pagina aberta, para exibicao. Recarregar nao consulta nada; fechar com rota na
// tela pergunta antes. DOM de mentira e servidor simulado ("Google falso"): sem rede e sem consumir consulta nenhuma.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { abrirPagina, textoVisivel, normalizar } from './suporte-dom.js';

const assentar = async () => { for (let i = 0; i < 30; i += 1) await new Promise((r) => setImmediate(r)); };
const ler = (caminho) => readFile(new URL(`../../${caminho}`, import.meta.url), 'utf8');
const M = { codigoIbge: '2313302', nome: 'Tauá', uf: 'CE' };

function servidor() {
  const s = { chamadas: 0, restantes: 300 };
  s.responder = (url) => {
    if (url === '/api/selecao') return { corpo: { municipios: [M], podeGravar: true, semPrefeitura: [] } };
    if (url === '/api/rotas-google/estado') return { corpo: { situacao: s.restantes ? 'pronto' : 'limite-atingido', limiteMensal: 300, maximoPorLote: 30, contador: { situacao: 'ok', contagem: 300 - s.restantes, restantes: s.restantes }, cotasDoGoogle: { porDia: 100, porMinuto: 100 } } };
    if (url === '/api/rotas-google/verificar-lote') return { corpo: { quantidade: 1, restantes: s.restantes, limite: 300 } };
    if (url.startsWith('/api/rotas-google/consulta/')) {
      s.chamadas += 1;
      return { corpo: { codigoIbge: M.codigoIbge, status: 'ok', distanciaKm: 343.5, capital: { nome: 'Fortaleza', uf: 'CE' }, consultadoEm: '2026-12-23T12:00:00.000Z' } };
    }
    if (url === '/api/lotes') return { corpo: { atual: { id: 'x', estado: 'concluido', total: 1, concluidos: 1, emAndamento: 0, comAlgumaFonteIndisponivel: 0, arquivosNacionais: null, itens: [{ ...M, estado: 'concluido', fontes: {} }] } } };
    return undefined;
  };
  return s;
}

/** Abre uma pagina e devolve tambem a pergunta do navegador ao atualizar ou fechar. */
async function abrir(s) {
  const pagina = await abrirPagina({ responder: s.responder });
  const ouvintes = [];
  pagina.contexto.window.addEventListener = (tipo, funcao) => ouvintes.push(funcao);
  pagina.executar(/window\.addEventListener\?\.\('beforeunload'[\s\S]*?\n\}\);/.exec(await ler('src/app/public/app.js'))[0]);
  await assentar();
  const pergunta = () => {
    let impedido = false;
    ouvintes[0]({ preventDefault() { impedido = true; } });
    return impedido;
  };
  const consultar = async () => {
    pagina.contexto.__m = M;
    pagina.executar('rotasJuntoComAConsulta([__m])');
    await assentar();
  };
  const texto = (id) => normalizar(textoVisivel(pagina.elemento(id), 'simplificada'));
  return { pagina, pergunta, consultar, texto };
}

test('com rota na tela há aviso e o navegador pergunta antes; sem rota, não', async () => {
  const s = servidor();
  const p = await abrir(s);
  assert.equal(p.pergunta(), false);
  assert.equal(p.pagina.elemento('rotas-perda').hidden, true);
  await p.consultar();
  assert.equal(p.pergunta(), true);
  assert.equal(p.pagina.elemento('rotas-perda').hidden, false);
  assert.match(p.texto('rotas-perda'), /ao atualizar ou fechar, ele é apagado.*pode consumir outra chamada/);
  p.pagina.executar('rotasLimparResultados()');
  assert.equal(p.pergunta(), false, 'tela limpa');
});

test('recarregar não consulta rota nenhuma nem mostra o valor anterior, mesmo com o lote restaurado', async (t) => {
  const s = servidor();
  const antes = await abrir(s);
  await antes.consultar();
  const depois = await abrir(s);
  assert.equal(s.chamadas, 1);
  assert.match(depois.texto('lote-corpo'), /Tauá/, 'o lote voltou');
  assert.doesNotMatch(depois.texto('lote-corpo') + depois.texto('rotas-corpo'), /343,5/);
  assert.ok(!depois.pagina.pedidos.some((r) => r.url.startsWith('/api/rotas-google/consulta/') || r.url.includes('verificar-lote')));
  assert.equal(depois.pergunta(), false);
  assert.deepEqual(antes.pagina.armazenamento.chamadas.filter(([op]) => op === 'setItem'), []);
  assert.ok(!antes.pagina.pedidos.some((r) => r.url.includes('343')), 'o valor não vai em URL');
  t.diagnostic(`consultar, recarregar: ${s.chamadas} chamada simulada`);
});

test('consultar de novo chama de novo; com o limite atingido, o valor já exibido fica e nada é chamado', async (t) => {
  const s = servidor();
  const p = await abrir(s);
  await p.consultar();
  await p.consultar();
  assert.equal(s.chamadas, 2);
  s.restantes = 0;
  await p.consultar();
  assert.equal(s.chamadas, 2);
  assert.match(p.texto('rotas-corpo'), /343,5 km/);
  t.diagnostic(`duas consultas e uma recusada pelo limite: ${s.chamadas} chamadas simuladas`);
});

test('não resta caminho de cache de resultado de rota', async () => {
  const servico = await ler('src/app/rotas-google.js');
  const app = await ler('src/app/server.js');
  const pagina = (await ler('src/app/public/rotas.js')) + (await ler('src/app/public/app.js'));
  assert.doesNotMatch(servico, /new Map\(|emMemoria|resultados\s*\(\)|resultados:/);
  assert.match(app, /\(estado\|verificar-lote\|consulta/, 'sem rota que devolva resultados guardados');
  assert.doesNotMatch(app, /rotas-google\/resultados|servicoRotasGoogle\.resultados/);
  assert.doesNotMatch(pagina, /rotas-google\/resultados|rotasRestaurar/);
  assert.match(app, /'Cache-Control': 'no-store'/, 'o navegador também não guarda as respostas');
});
