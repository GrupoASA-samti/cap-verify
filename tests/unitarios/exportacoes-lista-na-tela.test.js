// Lista de exportacoes anteriores na tela. Roda os scripts reais da pagina num DOM de mentira (suporte-dom.js),
// com o servidor simulado: sem navegador, sem rede, sem servidor e sem planilhas reais.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { abrirPagina, lerPublico, textoVisivel, normalizar } from './suporte-dom.js';

const SIMPLIFICADA = 'simplificada';
const DETALHADA = 'detalhada';

const arquivo = (minuto) => ({
  nome: `consulta-prefeituras_2026-11-20_10${String(minuto).padStart(2, '0')}00_lote-abc123.xlsx`,
  modificadoEm: new Date(Date.UTC(2026, 10, 20, 10, minuto)).toISOString(),
  idadeEmDias: 1,
  antiga: false,
});
// Na ordem em que o servidor devolve: da mais antiga para a mais nova.
const arquivos = (quantos) => Array.from({ length: quantos }, (_, i) => arquivo(i));
const resposta = (lista) => ({ corpo: { prazoEmDias: 90, total: lista.length, antigas: 0, arquivos: lista } });

const esperar = () => new Promise((resolver) => setImmediate(resolver));

async function abrir(responder) {
  const pagina = await abrirPagina({ responder });
  await esperar();
  const itens = () => pagina.elemento('exportacoes-anteriores-lista').querySelectorAll('li');
  const area = () => pagina.elemento('exportacoes-anteriores');
  return { pagina, itens, area };
}

const comLista = (lista) => abrir((url) => (url === '/api/exportacoes' ? resposta(lista) : undefined));
const dataNaTela = (a) => new Date(a.modificadoEm).toLocaleString('pt-BR');
const ver = (no, modo) => normalizar(textoVisivel(no, modo));

test('a area vem recolhida e escondida no HTML, com o aviso de que Baixar cria outra copia', async () => {
  const html = await lerPublico('index.html');
  const abertura = /<details id="exportacoes-anteriores"[^>]*>/.exec(html)?.[0] ?? '';
  assert.match(abertura, /\shidden>/);
  assert.doesNotMatch(abertura, /\sopen\b/, 'recolhida por padrão');
  const area = html.slice(html.indexOf(abertura), html.indexOf('</details>', html.indexOf(abertura)));
  assert.match(area, /“Baixar” cria outra cópia da planilha, possivelmente fora da pasta acompanhada pelo aviso de 90 dias/);
  assert.doesNotMatch(area, /so-detalhado/, 'o aviso aparece nas duas visualizações');
  assert.doesNotMatch(area, /Downloads|AppData|pasta de transferências/i, 'não afirma onde o navegador salva');
});

test('sem exportacoes, a area continua escondida', async () => {
  const { itens, area } = await comLista([]);
  assert.equal(area().hidden, true);
  assert.equal(itens().length, 0);
});

test('mostra da mais nova para a mais antiga, com o total no titulo e sem sobra', async () => {
  const lista = arquivos(3);
  const { pagina, itens, area } = await comLista(lista);
  assert.equal(area().hidden, false);
  assert.equal(area().getAttribute('open'), null);
  assert.equal(pagina.elemento('exportacoes-anteriores-titulo').textContent, 'Exportações anteriores (3)');
  assert.deepEqual(itens().map((li) => li.querySelector('a').getAttribute('download')), [lista[2].nome, lista[1].nome, lista[0].nome]);
  assert.equal(pagina.elemento('exportacoes-anteriores-resto').textContent, '');
});

test('lista no maximo 20 e informa quantas outras existem', async () => {
  const lista = arquivos(25);
  const { pagina, itens } = await comLista(lista);
  assert.equal(itens().length, 20);
  assert.equal(itens()[0].querySelector('a').getAttribute('download'), lista[24].nome);
  assert.equal(itens()[19].querySelector('a').getAttribute('download'), lista[5].nome);
  assert.equal(pagina.elemento('exportacoes-anteriores-titulo').textContent, 'Exportações anteriores (25)');
  assert.equal(pagina.elemento('exportacoes-anteriores-resto').textContent, 'Há mais 5 exportação(ões) que não aparecem aqui.');
});

test('data e hora aparecem nos dois modos; o nome do arquivo, so no detalhado', async () => {
  const lista = arquivos(2);
  const { itens } = await comLista(lista);
  const [primeiro] = itens();
  assert.equal(ver(primeiro, SIMPLIFICADA), normalizar(`Gerada em ${dataNaTela(lista[1])} — Baixar`));
  assert.equal(ver(primeiro, DETALHADA), normalizar(`Gerada em ${dataNaTela(lista[1])} — Baixar ${lista[1].nome}`));
  // Nem o rótulo lido por leitor de tela leva o nome do arquivo.
  assert.equal(primeiro.querySelector('a').getAttribute('aria-label'), `Baixar a exportação gerada em ${dataNaTela(lista[1])}`);
});

test('aviso dos 90 dias: o nome do arquivo so aparece no detalhado; data e idade, nos dois modos', async () => {
  const antigas = [0, 1].map((i) => ({ ...arquivo(i), idadeEmDias: 200, antiga: true }));
  const { pagina } = await abrir((url) => (url === '/api/exportacoes'
    ? { corpo: { prazoEmDias: 90, total: 2, antigas: 2, arquivos: antigas } }
    : undefined));
  const aviso = pagina.elemento('exportacoes-antigas');
  const linhas = aviso.querySelectorAll('li');
  assert.equal(linhas.length, 2);
  antigas.forEach((a, i) => {
    const data = new Date(a.modificadoEm).toLocaleDateString('pt-BR');
    assert.equal(ver(linhas[i], SIMPLIFICADA), normalizar(`${data} (há 200 dias)`));
    assert.equal(ver(linhas[i], DETALHADA), normalizar(`${a.nome} — ${data} (há 200 dias)`));
  });
  assert.doesNotMatch(ver(aviso, SIMPLIFICADA), /\.xlsx/);
  assert.match(ver(aviso, SIMPLIFICADA), /2 exportação\(ões\) do Excel com mais de 90 dias/, 'o aviso continua visível');
});

test('mensagem apos exportar: o nome do arquivo so aparece no detalhado, e Baixar de novo continua', async () => {
  const gerado = arquivo(5);
  const { pagina } = await abrir((url, opcoes) => {
    if (url === '/api/exportacoes') return resposta([]);
    if (url === '/api/lotes/abc123/exportar' && opcoes.method === 'POST') {
      return { status: 201, corpo: { arquivo: gerado.nome, bytes: 2048, pasta: 'exportacoes', download: `/api/exportacoes/${gerado.nome}` } };
    }
    return undefined;
  });
  pagina.executar("ultimoLote = { id: 'abc123', estado: 'concluido', itens: [{ estado: 'concluido' }] }; exportarLote();");
  await esperar();
  await esperar();
  const mensagem = pagina.elemento('lote-exportacao');
  assert.equal(ver(mensagem, SIMPLIFICADA), 'Arquivo salvo em exportacoes (2 KB). Baixar de novo');
  assert.equal(ver(mensagem, DETALHADA), `Arquivo salvo em exportacoes\\${gerado.nome} (2 KB). Baixar de novo`);
  assert.equal(mensagem.querySelector('a').getAttribute('download'), gerado.nome);
});

test('Baixar usa a rota de download que ja existe, com o nome codificado', async () => {
  const especial = { ...arquivo(1), nome: 'a nome?#.xlsx' };
  const { itens } = await comLista([especial]);
  const link = itens()[0].querySelector('a');
  assert.equal(link.textContent, 'Baixar');
  assert.equal(link.getAttribute('href'), '/api/exportacoes/a%20nome%3F%23.xlsx');
  assert.equal(link.getAttribute('download'), especial.nome);
});

test('atualiza ao abrir a pagina e depois de exportar, sem fechar a area que estava aberta', async () => {
  let lista = arquivos(1);
  const { pagina, itens, area } = await abrir((url, opcoes) => {
    if (url === '/api/exportacoes') return resposta(lista);
    if (url === '/api/lotes/abc123/exportar' && opcoes.method === 'POST') {
      lista = arquivos(2);
      return { status: 201, corpo: { arquivo: lista[1].nome, bytes: 2048, pasta: 'exportacoes', download: `/api/exportacoes/${lista[1].nome}` } };
    }
    return undefined;
  });
  const pedidosDaLista = () => pagina.pedidos.filter((p) => p.url === '/api/exportacoes').length;
  assert.equal(pedidosDaLista(), 1);
  assert.equal(itens().length, 1);

  area().setAttribute('open', ''); // a pessoa abriu a área
  pagina.executar("ultimoLote = { id: 'abc123', estado: 'concluido', itens: [{ estado: 'concluido' }] }; exportarLote();");
  await esperar();
  await esperar();
  assert.equal(pedidosDaLista(), 2);
  assert.equal(itens().length, 2);
  assert.equal(area().getAttribute('open'), '');
});

test('se a lista nao puder ser carregada, a area fica escondida e a tela avisa', async () => {
  const { pagina, area } = await abrir((url) => (url === '/api/exportacoes' ? { status: 500, corpo: {} } : undefined));
  assert.equal(area().hidden, true);
  assert.match(ver(pagina.elemento('exportacoes-antigas'), SIMPLIFICADA), /A lista de exportações anteriores também não pôde ser carregada/);
});

test('so le: nenhum pedido alem de GET, nenhuma rota nova e nada de apagar, renomear ou abrir pasta', async () => {
  const { pagina } = await comLista(arquivos(2));
  assert.ok(pagina.pedidos.every((p) => p.metodo === 'GET'));
  const app = await lerPublico('app.js');
  const funcao = /function mostrarExportacoesAnteriores\(arquivos\) \{[\s\S]*?\n\}/.exec(app)?.[0] ?? '';
  assert.ok(funcao, 'função encontrada');
  assert.doesNotMatch(funcao, /fetch\(|'button'|method:|DELETE|apagar|excluir|renomear|abrirPasta/i);
  // As duas rotas usadas já existiam (lista e download); nenhuma foi criada para a lista.
  const servidor = await readFile(new URL('../../src/app/server.js', import.meta.url), 'utf8');
  assert.ok(servidor.includes("url.pathname === '/api/exportacoes'"));
  assert.ok(servidor.includes('/^\\/api\\/exportacoes\\/([^/]+)$/'));
  assert.doesNotMatch(servidor, /exportacoes-anteriores|DELETE/);
});
