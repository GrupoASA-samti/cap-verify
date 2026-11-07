// Teste COM REDE: lote pequeno (3 municipios, depois 2). Nao roda em `npm test`; rode com `npm.cmd run test:rede`.
// Confere que os arquivos nacionais de CAPAG e CAUC sao baixados UMA vez para o lote todo, que um municipio
// fora da planilha do CAPAG nao atrapalha os outros, e que uma falha forcada numa fonte nao interrompe nada.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { consultarTudo } from '../../src/app/consolidar.js';
import { limparCaches, estadoDosCaches } from '../../src/app/cache-fontes.js';
import { criarGerenciadorDeLotes } from '../../src/app/lote.js';

const MUNICIPIOS = {
  2313302: { nome: 'Tauá', uf: 'CE' },
  2312908: { nome: 'Sobral', uf: 'CE' },
  5101837: { nome: 'Boa Esperança do Norte', uf: 'MT' },
};

// Conta as requisicoes de rede por tipo, sem alterar o comportamento.
const fetchOriginal = globalThis.fetch;
const contagem = { total: 0, arquivoCapag: 0, arquivoCauc: 0, ckan: 0, siconfi: 0, ibge: 0, porUrl: [] };
let falharSiconfiDe = null; // codigo cujo Siconfi deve falhar (simulacao de queda)

globalThis.fetch = async (entrada, ...resto) => {
  const url = String(entrada?.url ?? entrada);
  contagem.total++;
  contagem.porUrl.push(url);
  if (/\.xlsx(\?|$)/i.test(url)) contagem.arquivoCapag++;
  else if (/tesourotransparente\.gov\.br\/ckan\/dataset\/.*\.csv/i.test(url)) contagem.arquivoCauc++;
  else if (/ckan\/api/.test(url)) contagem.ckan++;
  else if (/apidatalake/.test(url)) contagem.siconfi++;
  else if (/servicodados\.ibge/.test(url)) contagem.ibge++;
  if (falharSiconfiDe && /apidatalake/.test(url) && url.includes(`id_ente=${falharSiconfiDe}`)) {
    throw new TypeError('fetch failed (falha simulada no Siconfi)');
  }
  return fetchOriginal(entrada, ...resto);
};
after(() => { globalThis.fetch = fetchOriginal; });

const novoGerenciador = () =>
  criarGerenciadorDeLotes({
    consultar: consultarTudo,
    resolverMunicipio: (c) => MUNICIPIOS[c] ?? null,
    estadoDosArquivos: estadoDosCaches,
  });

const status = (g, id, codigo, fonte) => g.obterResultado(id, codigo).blocos.find((b) => b.id === fonte).status;

test('lote de 3 municipios: cada arquivo nacional e baixado uma vez e uma fonte ausente nao afeta as outras', { timeout: 300_000 }, async () => {
  limparCaches();
  const g = novoGerenciador();
  const t0 = Date.now();
  const l = g.criar(['2313302', '2312908', '5101837']);
  await g.aguardar(l.id);
  const fim = g.obter(l.id);
  console.log(`   lote de 3 municipios concluido em ${((Date.now() - t0) / 1000).toFixed(1)} s; requisicoes: ${contagem.total} (IBGE ${contagem.ibge}, Siconfi ${contagem.siconfi}, CKAN ${contagem.ckan}, arquivo CAPAG ${contagem.arquivoCapag}, arquivo CAUC ${contagem.arquivoCauc})`);

  assert.equal(fim.estado, 'concluido');
  assert.equal(fim.concluidos, 3);
  assert.deepEqual(fim.itens.map((i) => i.estado), ['concluido', 'concluido', 'concluido'], JSON.stringify(fim.itens.map((i) => i.erro)));

  // Os dois arquivos nacionais: 1 download cada, para os 3 municipios
  assert.equal(contagem.arquivoCapag, 1, 'planilha do CAPAG baixada uma unica vez');
  assert.equal(contagem.arquivoCauc, 1, 'CSV do CAUC baixado uma unica vez');
  assert.equal(estadoDosCaches().capag.cargasDeRede, 1);
  assert.equal(estadoDosCaches().cauc.cargasDeRede, 1);

  // Taua: valores ja conferidos
  const taua = g.obterResultado(l.id, '2313302');
  const classif = taua.blocos.find((b) => b.id === 'capag').campos[0].valor;
  assert.equal(classif, 'B');
  assert.match(taua.blocos.find((b) => b.id === 'cauc').campos[0].valor, /^28 itens/);

  // Sobral: todas as fontes respondem
  for (const fonte of ['ibge', 'capag', 'cauc']) assert.equal(status(g, l.id, '2312908', fonte), 'ok', `Sobral/${fonte}`);

  // Boa Esperanca do Norte: o CAPAG nao tem o municipio ainda (indisponivel, com motivo, sem valor), o resto segue
  const boa = g.obterResultado(l.id, '5101837');
  const capagBoa = boa.blocos.find((b) => b.id === 'capag');
  assert.equal(capagBoa.status, 'indisponivel');
  assert.equal(capagBoa.campos[0].valor, null);
  assert.match(capagBoa.campos[0].motivo, /5101837/);
  assert.equal(status(g, l.id, '5101837', 'ibge'), 'ok');
  assert.equal(status(g, l.id, '5101837', 'cauc'), 'ok');
  assert.equal(fim.comAlgumaFonteIndisponivel >= 1, true);
});

test('falha forcada no Siconfi de um municipio: so aquela celula fica indisponivel e o lote termina', { timeout: 300_000 }, async () => {
  const g = novoGerenciador(); // os arquivos nacionais ja estao em cache do teste anterior
  const baixadosAntes = contagem.arquivoCapag + contagem.arquivoCauc;
  falharSiconfiDe = '2312908';
  try {
    const l = g.criar(['2313302', '2312908']);
    await g.aguardar(l.id);
    const fim = g.obter(l.id);
    assert.equal(fim.estado, 'concluido');
    assert.deepEqual(fim.itens.map((i) => i.estado), ['concluido', 'concluido']);
    assert.equal(status(g, l.id, '2312908', 'siconfi'), 'indisponivel', 'Siconfi de Sobral falhou (simulado)');
    assert.match(g.obterResultado(l.id, '2312908').blocos.find((b) => b.id === 'siconfi').campos[0].motivo, /fetch failed|Nao foi possivel|falha/i);
    for (const fonte of ['ibge', 'capag', 'cauc']) assert.equal(status(g, l.id, '2312908', fonte), 'ok', `Sobral/${fonte} segue ok`);
    for (const fonte of ['ibge', 'siconfi', 'capag', 'cauc']) assert.equal(status(g, l.id, '2313302', fonte), 'ok', `Taua/${fonte} nao foi afetada`);
    assert.equal(contagem.arquivoCapag + contagem.arquivoCauc, baixadosAntes, 'nenhum arquivo nacional foi baixado de novo');
    assert.equal(fim.itens[1].fontes.cauc.status, 'ok');
  } finally {
    falharSiconfiDe = null;
  }
});
