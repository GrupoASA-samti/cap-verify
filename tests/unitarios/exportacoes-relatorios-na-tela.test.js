// Kit LGPD, Fase 5 (versao inicial): o aviso de exportacoes antigas tambem identifica os relatorios da busca de dados pessoais.
// Roda os scripts reais da pagina num DOM de mentira (suporte-dom.js), com o servidor simulado e dados FICTICIOS: sem navegador,
// sem rede, sem servidor e sem arquivos reais. Testes escritos em 15/12/2026. Este arquivo passou em 16/12/2026 (7 de 7).
// Continuam sem validacao: a suite inteira, o .cmd da busca num pacote real e a tela no navegador.
import test from 'node:test';
import assert from 'node:assert/strict';
import { abrirPagina, textoVisivel, normalizar } from './suporte-dom.js';

const SIMPLIFICADA = 'simplificada';
const DETALHADA = 'detalhada';
const esperar = () => new Promise((resolver) => setImmediate(resolver));

const planilha = (minuto, extra = {}) => ({
  nome: `consulta-prefeituras_2026-11-20_10${String(minuto).padStart(2, '0')}00_lote-abc123.xlsx`,
  tipo: 'planilha',
  modificadoEm: new Date(Date.UTC(2026, 10, 20, 10, minuto)).toISOString(),
  idadeEmDias: 1,
  antiga: false,
  ...extra,
});
const relatorio = (extra = {}) => ({
  nome: 'busca-dados-pessoais_2026-05-14_120000.json',
  tipo: 'relatorio-de-busca',
  modificadoEm: new Date(Date.UTC(2026, 4, 14, 12, 0)).toISOString(),
  idadeEmDias: 200,
  antiga: true,
  ...extra,
});
const resposta = (lista, antigas = lista.filter((a) => a.antiga).length) => ({ corpo: { prazoEmDias: 90, total: lista.length, antigas, arquivos: lista } });

async function abrir(lista) {
  const pagina = await abrirPagina({ responder: (url) => (url === '/api/exportacoes' ? resposta(lista) : undefined) });
  await esperar();
  return pagina;
}
const ver = (no, modo) => normalizar(textoVisivel(no, modo));
const data = (a) => new Date(a.modificadoEm).toLocaleDateString('pt-BR');

test('relatórios não entram na lista de exportações anteriores (não há download) e não contam no título', async () => {
  const lista = [planilha(0), relatorio({ antiga: false, idadeEmDias: 1 }), planilha(1)];
  const pagina = await abrir(lista);
  const itens = pagina.elemento('exportacoes-anteriores-lista').querySelectorAll('li');
  assert.equal(itens.length, 2);
  assert.equal(pagina.elemento('exportacoes-anteriores-titulo').textContent, 'Exportações anteriores (2)');
  const nomes = itens.map((li) => li.querySelector('a').getAttribute('download'));
  assert.ok(!nomes.some((n) => n.endsWith('.json')), 'nenhum link de download para relatório');
});

test('só relatórios na pasta: a lista de planilhas fica escondida', async () => {
  const pagina = await abrir([relatorio({ antiga: false, idadeEmDias: 1 })]);
  assert.equal(pagina.elemento('exportacoes-anteriores').hidden, true);
});

test('aviso dos 90 dias com relatório antigo: o tipo aparece nos dois modos; o nome do arquivo só no detalhado', async () => {
  const antiga = planilha(0, { idadeEmDias: 200, antiga: true });
  const rel = relatorio();
  const pagina = await abrir([antiga, rel]);
  const aviso = pagina.elemento('exportacoes-antigas');
  const linhas = aviso.querySelectorAll('li');
  assert.equal(linhas.length, 2);
  assert.equal(ver(linhas[0], SIMPLIFICADA), normalizar(`${data(antiga)} (há 200 dias)`), 'planilha: como sempre');
  assert.equal(ver(linhas[1], SIMPLIFICADA), normalizar(`Relatório de busca de dados pessoais — ${data(rel)} (há 200 dias)`));
  assert.equal(ver(linhas[1], DETALHADA), normalizar(`Relatório de busca de dados pessoais — ${rel.nome} — ${data(rel)} (há 200 dias)`));
  assert.doesNotMatch(ver(aviso, SIMPLIFICADA), /\.json|\.xlsx/);
});

test('aviso dos 90 dias com relatório: o resumo separa planilhas e relatórios e orienta o acesso restrito, sem oferecer exclusão', async () => {
  const pagina = await abrir([planilha(0, { idadeEmDias: 200, antiga: true }), planilha(1), relatorio()]);
  const aviso = pagina.elemento('exportacoes-antigas');
  const texto = ver(aviso, SIMPLIFICADA);
  assert.match(texto, /2 arquivo\(s\) com mais de 90 dias nesta pasta de exportações \(de 3 no total\): 1 planilha\(s\) do Excel e 1 relatório\(s\) de busca de dados pessoais\./);
  assert.match(texto, /Mantenha o acesso a eles restrito\. O aplicativo não abre esses arquivos e não os remove\./);
  assert.match(texto, /campos das conferências que casaram com a busca \(o termo pesquisado não é gravado\)/);
  assert.match(texto, /O aplicativo não apaga nada sozinho e ainda não oferece exclusão/);
  assert.equal(aviso.querySelectorAll('button').length, 0);
  assert.equal(aviso.querySelectorAll('a').length, 0, 'nenhum link: relatório não tem download');
});

test('sem relatório na pasta, o aviso continua exatamente o de sempre', async () => {
  const pagina = await abrir([planilha(0, { idadeEmDias: 200, antiga: true }), planilha(1, { idadeEmDias: 200, antiga: true })]);
  const aviso = pagina.elemento('exportacoes-antigas');
  assert.match(ver(aviso, SIMPLIFICADA), /2 exportação\(ões\) do Excel com mais de 90 dias nesta pasta \(de 2 no total\)\./);
  assert.doesNotMatch(ver(aviso, DETALHADA), /relatório/i);
});

test('relatórios recentes (nenhum antigo): a contagem por tipo só aparece no detalhado', async () => {
  const pagina = await abrir([planilha(0), relatorio({ antiga: false, idadeEmDias: 1 })]);
  const aviso = pagina.elemento('exportacoes-antigas');
  assert.equal(ver(aviso, SIMPLIFICADA), '');
  assert.match(ver(aviso, DETALHADA), /2 arquivo\(s\) na pasta de exportações \(1 planilha\(s\) do Excel e 1 relatório\(s\) de busca de dados pessoais\); nenhum com mais de 90 dias\./);
});

test('só leitura: nenhum pedido além de GET /api/exportacoes e nenhuma rota nova para relatórios', async () => {
  const pagina = await abrir([planilha(0), relatorio()]);
  assert.ok(pagina.pedidos.every((p) => p.metodo === 'GET'));
  assert.ok(pagina.pedidos.every((p) => !p.url.includes('busca') && !p.url.includes('.json')));
});
