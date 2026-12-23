// Kit LGPD, Fase 5 (versao inicial): busca de dados pessoais de uma pessoa nas conferencias manuais, so leitura.
// Testes escritos em 15/12/2026. Executados em 16/12/2026, sem rede: 33 de 33 sozinhos e, depois, na suite inteira (candidato 0.3.0).
//
// Tudo com dados FICTICIOS em pastas temporarias do sistema: nunca a pasta dados/ nem exportacoes/ reais, sem .env, sem rede,
// sem servidor e sem abrir o aplicativo. Os testes que iniciam um processo Node usam so os scripts de entrada da busca, com
// as pastas temporarias e o terminal simulado por um pipe.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { NOME_DA_PASTA_DE_COPIAS, NOME_DO_ARQUIVO } from '../../src/app/manual-leitura.js';
import { criarArmazenamento } from './suporte-conferencias.js';
import { validarEntrada } from '../../src/app/manual-modelo.js';
import {
  AVISOS_DO_RELATORIO, CATEGORIAS, LIMITES_DO_TERMO, gravarRelatorio, lerConferencias, listarNaoPesquisados, montarRelatorio, normalizarParaBusca,
  pesquisarRegistros, validarTermo,
} from '../../src/app/busca-dados-pessoais.js';
import { CODIGOS_DA_BUSCA, MENSAGENS, executarBusca } from '../../src/app/busca-dados-pessoais-cli.js';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const lerFonte = (relativo) => readFile(path.join(RAIZ, relativo), 'utf8');
const bases = [];
after(async () => { for (const b of bases) await rm(b, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

// ------------------------------------------------------------------------------------------ dados ficticios
const MARCADOR_DE_CONTEUDO = 'CONTEUDO-FICTICIO-QUE-NAO-PODE-SER-LIDO';
const entrada = (extra = {}) => ({ situacao: 'conferido_sem_ocorrencia', fonteConsultada: 'Transferegov > Consulta', dataConferencia: '2026-11-06', responsavel: 'Ana Souza Teste', ...extra });
const valorDe = (extra) => { const r = validarEntrada(entrada(extra), { hojeIso: '2026-11-07' }); assert.ok(r.ok, JSON.stringify(r.erros)); return r.valor; };
const retirada = (extra) => { const r = validarEntrada({ situacao: 'nao_conferido', responsavel: 'Ana Souza Teste', motivoDaAlteracao: 'Engano de município', ...extra }, { hojeIso: '2026-11-07' }); assert.ok(r.ok, JSON.stringify(r.erros)); return r.valor; };

/** Pasta temporaria com dados/ (conferencias ficticias gravadas pelo proprio armazenamento) e sem exportacoes/. */
async function prepararDados({ comConferencias = true } = {}) {
  const base = await mkdtemp(path.join(tmpdir(), 'busca-dados-'));
  bases.push(base);
  const dados = path.join(base, 'dados');
  const exportacoes = path.join(base, 'exportacoes');
  await mkdir(dados);
  if (comConferencias) {
    const a = criarArmazenamento({ pasta: dados, esperar: async () => {} });
    // Municipio ficticio 2399999: tres revisoes (registrar, registrar com ocorrencia, retirar).
    await a.salvar('2399999', valorDe({ responsavel: 'José Árvore Teste', observacoes: 'Contato: Joana Dark Teste, telefone fictício' }), 0);
    await a.salvar('2399999', valorDe({
      situacao: 'conferido_com_ocorrencia', quantidadeOcorrencias: 1, responsavel: 'Maria Silva Teste',
      ocorrencias: [{ tipo: 'Convênio X', descricao: 'Citado: JOSE ARVORE TESTE na pendência' }],
    }), 1);
    await a.salvar('2399999', retirada({ responsavel: 'José Árvore Teste', motivoDaAlteracao: 'Engano com Árvore' }), 2);
    // Municipio ficticio 2399998: uma revisao com texto que parece formula.
    await a.salvar('2399998', valorDe({ responsavel: 'Carlos Outro Teste', observacoes: '=SOMA(1;1) árvore do Carlos' }), 0);
  }
  return { base, dados, exportacoes };
}

async function fotografia(pasta) {
  const saida = {};
  const andar = async (relativo) => {
    for (const item of await readdir(path.join(pasta, relativo), { withFileTypes: true })) {
      const caminho = relativo ? `${relativo}/${item.name}` : item.name;
      if (item.isDirectory()) { saida[`${caminho}/`] = 'pasta'; await andar(caminho); continue; }
      const dados = await readFile(path.join(pasta, caminho));
      saida[caminho] = { sha: createHash('sha256').update(dados).digest('hex'), mtimeMs: (await stat(path.join(pasta, caminho))).mtimeMs };
    }
  };
  await andar('');
  return saida;
}

const termoDe = (texto) => { const t = validarTermo(texto); assert.ok(t.ok); return t; };
const coletor = () => { const pedacos = []; return { write: (t) => { pedacos.push(String(t)); return true; }, texto: () => pedacos.join('') }; };
const digitando = (texto) => { const e = new PassThrough(); e.end(texto); return e; };

// ------------------------------------------------------------------------------------------ termo e normalizacao
test('normaliza sem diferença de maiúsculas, acentos ou espaços repetidos', () => {
  assert.equal(normalizarParaBusca('  JOSÉ   Árvore\tTeste '), 'jose arvore teste');
  assert.equal(normalizarParaBusca('Conceição'), 'conceicao');
  assert.equal(normalizarParaBusca('çãõ ÇÃÕ'), 'cao cao');
});

test('termo: aceita de 2 a 80 caracteres, depois de juntar espaços; recusa vazio, curto, longo e caracteres de controle', () => {
  assert.deepEqual(LIMITES_DO_TERMO, { min: 2, max: 80 });
  const ok = validarTermo('  José    Árvore ');
  assert.equal(ok.ok, true);
  assert.equal(ok.termo, 'José Árvore');
  assert.equal(ok.normalizado, 'jose arvore');
  assert.equal(validarTermo('ab').ok, true);
  assert.equal(validarTermo('a'.repeat(80)).ok, true);
  for (const ruim of [undefined, null, 42, '', '   ', 'a', ' a ', 'a'.repeat(81), 'ab\u0000cd', 'ab\u0007cd', '́́']) {
    assert.equal(validarTermo(ruim).ok, false, JSON.stringify(ruim));
  }
  // tabulacao e espacos repetidos sao so espaco em branco
  assert.equal(validarTermo('ab\tcd').termo, 'ab cd');
});

test('as mensagens de termo recusado nunca repetem o termo', () => {
  for (const ruim of ['x', 'SEGREDO\u0000TERMO', 'k'.repeat(90)]) {
    const r = validarTermo(ruim);
    assert.equal(r.ok, false);
    assert.doesNotMatch(r.motivo, /SEGREDO|TERMO|kkkk|\bx\b/);
  }
});

// ------------------------------------------------------------------------------------------ pesquisa
test('pesquisa todas as revisões, com responsável e texto livre em categorias SEPARADAS', async () => {
  const { dados } = await prepararDados();
  const leitura = await lerConferencias(dados);
  assert.equal(leitura.estado, 'lido');
  const r = pesquisarRegistros(leitura.registros, termoDe('  ÁRVORE ').normalizado);
  assert.equal(r.revisoesPesquisadas, 4);
  assert.deepEqual(Object.keys(r.achados), ['responsavel', 'textoLivre']);
  assert.deepEqual(r.achados.responsavel.map((a) => [a.codigoIbge, a.versao, a.campo]), [['2399999', 1, 'responsavel'], ['2399999', 3, 'responsavel']]);
  assert.deepEqual(
    r.achados.textoLivre.map((a) => [a.codigoIbge, a.versao, a.campo]),
    [['2399998', 1, 'observacoes'], ['2399999', 2, 'ocorrencias[0].descricao'], ['2399999', 3, 'motivoDaAlteracao']],
  );
  // a revisao que retirou a conferencia (sem dados) tambem foi pesquisada
  assert.equal(r.achados.responsavel.find((a) => a.versao === 3).acao, 'retirar');
});

test('cada achado traz só o campo que casou e a identificação mínima da revisão, nunca a revisão inteira', async () => {
  const { dados } = await prepararDados();
  const { registros } = await lerConferencias(dados);
  const r = pesquisarRegistros(registros, termoDe('arvore').normalizado);
  const todos = [...r.achados.responsavel, ...r.achados.textoLivre];
  assert.ok(todos.length > 0);
  for (const a of todos) {
    assert.deepEqual(Object.keys(a).sort(), ['acao', 'campo', 'codigoIbge', 'registradoEm', 'valor', 'versao']);
    assert.match(a.codigoIbge, /^\d{7}$/);
    assert.ok(!Number.isNaN(Date.parse(a.registradoEm)));
  }
  const texto = JSON.stringify(r);
  // Campos da mesma revisao que NAO casaram nao saem: nome da outra pessoa, fonte, data da conferencia, observacao nao casada.
  assert.doesNotMatch(texto, /Maria Silva|Carlos Outro|Joana Dark|Transferegov > Consulta|2026-11-06|Convênio X/);
  const valores = Object.fromEntries(todos.map((a) => [`${a.codigoIbge}/${a.versao}/${a.campo}`, a.valor]));
  assert.equal(valores['2399999/2/ocorrencias[0].descricao'], 'Citado: JOSE ARVORE TESTE na pendência', 'o campo vem exatamente como foi gravado');
});

test('não duplica o responsável (o da revisão e o de dentro dos dados são o mesmo texto)', async () => {
  const { dados } = await prepararDados();
  const { registros } = await lerConferencias(dados);
  const r = pesquisarRegistros(registros, termoDe('jose arvore').normalizado);
  assert.equal(r.achados.responsavel.length, 2);
  assert.ok(r.achados.responsavel.every((a) => a.campo === 'responsavel'));
});

test('encontra o tipo e a descrição das ocorrências, sem diferenciar maiúsculas nem acentos', async () => {
  const { dados } = await prepararDados();
  const { registros } = await lerConferencias(dados);
  const r = pesquisarRegistros(registros, termoDe('CONVENIO x').normalizado);
  assert.deepEqual(r.achados.textoLivre.map((a) => a.campo), ['ocorrencias[0].tipo']);
  assert.equal(r.achados.responsavel.length, 0);
});

test('sem achados: listas vazias, e as revisões pesquisadas continuam contadas', async () => {
  const { dados } = await prepararDados();
  const { registros } = await lerConferencias(dados);
  const r = pesquisarRegistros(registros, termoDe('ninguem com esse nome').normalizado);
  assert.deepEqual(r.achados, { responsavel: [], textoLivre: [] });
  assert.equal(r.revisoesPesquisadas, 4);
});

// ------------------------------------------------------------------------------------------ leitura (so leitura)
test('lê o arquivo atual sem alterá-lo (bytes, data e pasta ficam iguais) e informa o SHA-256 dele', async () => {
  const { dados } = await prepararDados();
  const antes = await fotografia(dados);
  const leitura = await lerConferencias(dados);
  assert.equal(leitura.estado, 'lido');
  assert.equal(leitura.sha256, createHash('sha256').update(await readFile(path.join(dados, NOME_DO_ARQUIVO))).digest('hex'));
  assert.equal(leitura.bytes, (await stat(path.join(dados, NOME_DO_ARQUIVO))).size);
  assert.deepEqual(await fotografia(dados), antes);
});

test('arquivo ausente, inválido (hash que não confere) e ilegível: nada é pesquisado nem alterado', async () => {
  const vazia = await prepararDados({ comConferencias: false });
  assert.deepEqual(await lerConferencias(vazia.dados), { estado: 'ausente' });

  const { dados } = await prepararDados();
  const caminho = path.join(dados, NOME_DO_ARQUIVO);
  const adulterado = (await readFile(caminho, 'utf8')).replace('José Árvore Teste', 'Outro Nome Teste');
  await writeFile(caminho, adulterado);
  const antes = await fotografia(dados);
  const invalido = await lerConferencias(dados);
  assert.deepEqual(invalido, { estado: 'invalido' }, 'sem motivo: ele poderia trazer trecho do arquivo');
  assert.deepEqual(await fotografia(dados), antes, 'não vai para quarentena nem é restaurado');

  const ilegivel = await prepararDados({ comConferencias: false });
  await mkdir(path.join(ilegivel.dados, NOME_DO_ARQUIVO)); // uma pasta com o nome do arquivo: a leitura falha
  assert.equal((await lerConferencias(ilegivel.dados)).estado, 'ilegivel');
});

// ------------------------------------------------------------------------------------------ o que nao foi pesquisado
test('lista só nomes e datas do que NÃO foi pesquisado, sem abrir o conteúdo, e marca cada grupo', async () => {
  // Sem conferencias: o armazenamento criaria copias reais de recuperacao e misturaria com as de teste.
  const { base, dados, exportacoes } = await prepararDados({ comConferencias: false });
  await mkdir(exportacoes);
  const AGORA = new Date('2026-12-15T12:00:00.000Z');
  const quando = new Date('2026-12-01T10:00:00.000Z');
  const criar = async (caminho, data = quando) => { await writeFile(caminho, MARCADOR_DE_CONTEUDO); await utimes(caminho, data, data); };
  await mkdir(path.join(dados, NOME_DA_PASTA_DE_COPIAS), { recursive: true });
  await criar(path.join(dados, NOME_DA_PASTA_DE_COPIAS, 'transferegov-manual_20261201-100000-000.json'));
  await criar(path.join(dados, NOME_DA_PASTA_DE_COPIAS, 'transferegov-manual_20261202-100000-000.json'));
  await criar(path.join(dados, NOME_DA_PASTA_DE_COPIAS, 'outra-coisa.json')); // nao e copia
  await criar(path.join(dados, 'transferegov-manual.corrompido-20260901-120000-000.json'));
  await criar(path.join(dados, 'rotas-google-contador.corrompido-1788000000000.json')); // contador: nao tem dado pessoal
  await criar(path.join(exportacoes, 'consulta-prefeituras_2026-11-20_100000_lote-abc123.xlsx'));
  await criar(path.join(exportacoes, 'busca-dados-pessoais_2026-11-25_090000.json'));
  await criar(path.join(exportacoes, 'anotacoes.txt')); // nao e exportacao

  const antes = await fotografia(base);
  const r = await listarNaoPesquisados({ pastaDosDados: dados, pastaDasExportacoes: exportacoes, agora: AGORA });
  assert.deepEqual(await fotografia(base), antes, 'só readdir e stat: nada muda');

  assert.deepEqual(Object.keys(r), ['copiasDeRecuperacao', 'quarentena', 'planilhasExcel', 'relatoriosDeBuscasAnteriores']);
  for (const grupo of Object.values(r)) {
    assert.equal(grupo.pesquisado, false);
    assert.match(grupo.situacao, /NÃO PESQUISADO/);
    assert.equal(grupo.listagem, 'completa');
    assert.equal(grupo.total, grupo.arquivos.length);
  }
  assert.deepEqual(r.copiasDeRecuperacao.arquivos.map((a) => a.nome), ['transferegov-manual_20261201-100000-000.json', 'transferegov-manual_20261202-100000-000.json']);
  assert.equal(r.copiasDeRecuperacao.arquivos[0].data, quando.toISOString());
  assert.deepEqual(r.quarentena.arquivos, [{ nome: 'transferegov-manual.corrompido-20260901-120000-000.json', data: '2026-09-01T12:00:00.000Z' }]);
  assert.deepEqual(r.planilhasExcel.arquivos.map((a) => a.nome), ['consulta-prefeituras_2026-11-20_100000_lote-abc123.xlsx']);
  assert.deepEqual(r.relatoriosDeBuscasAnteriores.arquivos.map((a) => a.nome), ['busca-dados-pessoais_2026-11-25_090000.json']);
  for (const grupo of Object.values(r)) for (const a of grupo.arquivos) assert.deepEqual(Object.keys(a).sort(), ['data', 'nome']);
  assert.doesNotMatch(JSON.stringify(r), new RegExp(MARCADOR_DE_CONTEUDO), 'o conteúdo desses arquivos nunca é lido');
});

test('pastas ausentes: grupos vazios, sem erro e sem criar nada', async () => {
  const { base, dados } = await prepararDados({ comConferencias: false });
  const antes = await fotografia(base);
  const r = await listarNaoPesquisados({ pastaDosDados: dados, pastaDasExportacoes: path.join(base, 'exportacoes') });
  for (const grupo of Object.values(r)) { assert.equal(grupo.total, 0); assert.equal(grupo.listagem, 'completa'); }
  assert.deepEqual(await fotografia(base), antes);
  assert.equal((await readdir(base)).includes('exportacoes'), false);
});

// ------------------------------------------------------------------------------------------ relatorio e gravacao
async function relatorioDeTeste(termo = 'árvore') {
  const { base, dados, exportacoes } = await prepararDados();
  const leitura = await lerConferencias(dados);
  const t = termoDe(termo);
  const pesquisa = pesquisarRegistros(leitura.registros, t.normalizado);
  const naoPesquisados = await listarNaoPesquisados({ pastaDosDados: dados, pastaDasExportacoes: exportacoes });
  const relatorio = montarRelatorio({ agora: new Date('2026-12-15T12:00:00.000Z'), versaoDoAplicativo: '0.2.0', leitura, pesquisa, naoPesquisados });
  return { base, dados, exportacoes, leitura, relatorio };
}

/** Todas as chaves de um objeto JSON, em qualquer nivel. */
const todasAsChaves = (valor, acumulado = []) => {
  if (Array.isArray(valor)) valor.forEach((v) => todasAsChaves(v, acumulado));
  else if (valor && typeof valor === 'object') for (const [k, v] of Object.entries(valor)) { acumulado.push(k); todasAsChaves(v, acumulado); }
  return acumulado;
};

/** Caminho relativo e conteudo (bytes como texto latin1, para procurar qualquer sequencia) de TODOS os arquivos de uma arvore. */
async function conteudoDaArvore(pasta, relativo = '') {
  const saida = [];
  for (const item of await readdir(path.join(pasta, relativo), { withFileTypes: true })) {
    const caminho = relativo ? `${relativo}/${item.name}` : item.name;
    if (item.isDirectory()) saida.push({ caminho: `${caminho}/`, conteudo: '' }, ...(await conteudoDaArvore(pasta, caminho)));
    else saida.push({ caminho, conteudo: (await readFile(path.join(pasta, caminho))).toString('latin1') });
  }
  return saida;
}

test('o relatório traz a data, a fonte pesquisada, a contagem, os achados por categoria e o que não foi pesquisado, e NÃO traz o termo', async () => {
  const { relatorio, leitura } = await relatorioDeTeste('  Árvore ');
  assert.equal(relatorio.formato, 1);
  assert.equal(relatorio.tipo, 'relatorio-de-busca-de-dados-pessoais');
  assert.equal(relatorio.geradoEm, '2026-12-15T12:00:00.000Z');
  assert.equal(relatorio.versaoDoAplicativo, '0.2.0');
  assert.equal('termo' in relatorio, false, 'sem campo separado com o termo buscado');
  assert.match(relatorio.regraDaBusca, /2 a 80 caracteres.*o termo não é gravado neste relatório/);
  assert.equal(relatorio.fontePesquisada.arquivo, 'transferegov-manual.json');
  assert.equal(relatorio.fontePesquisada.sha256DoArquivo, leitura.sha256);
  assert.equal(relatorio.fontePesquisada.municipiosComRegistro, 2);
  assert.equal(relatorio.fontePesquisada.revisoesPesquisadas, 4);
  assert.equal(relatorio.resultado.totalDeAchados, 5);
  assert.deepEqual(relatorio.resultado.porCategoria, { responsavel: 2, textoLivre: 3 });
  assert.equal(relatorio.resultado.achados.responsavel.length, 2);
  assert.equal(relatorio.resultado.achados.textoLivre.length, 3);
  assert.deepEqual(Object.keys(relatorio.naoPesquisados), ['copiasDeRecuperacao', 'quarentena', 'planilhasExcel', 'relatoriosDeBuscasAnteriores']);
  assert.deepEqual(CATEGORIAS, { RESPONSAVEL: 'responsavel', TEXTO_LIVRE: 'textoLivre' });
});

test('os avisos do relatório dizem o que a busca não faz e não afirmam conformidade jurídica', async () => {
  const { relatorio } = await relatorioDeTeste();
  assert.deepEqual(relatorio.avisos, { ...AVISOS_DO_RELATORIO });
  const a = relatorio.avisos;
  assert.match(a.identidade, /não tem login.*NÃO comprova a identidade de quem fez o pedido nem de quem a executou/);
  assert.match(a.falsosResultados, /FALSOS POSITIVOS.*FALSOS NEGATIVOS/);
  assert.match(a.resultadoVazio, /NÃO prova ausência de dados/);
  assert.match(a.naoPesquisado, /cópias de recuperação, arquivos em quarentena, planilhas Excel exportadas/);
  assert.match(a.copiasExternas, /não cobre cópias externas/);
  assert.match(a.naoEResposta, /Não é resposta a pedido de titular, nem parecer ou declaração de conformidade jurídica/);
  assert.match(a.dadosPessoais, /pode conter dados pessoais \(os campos que casaram.*o termo pesquisado não é gravado\)/);
  assert.match(a.formulas, /comece com = \+ - @ pode ser interpretado como fórmula/);
  assert.doesNotMatch(JSON.stringify(a), /está em conformidade|atende (a|à) LGPD|de acordo com a LGPD|garante|assegura/i);
});

test('grava só JSON em exportacoes/, com nome único e sem o termo; o JSON volta idêntico, inclusive texto que parece fórmula', async () => {
  const { exportacoes, relatorio } = await relatorioDeTeste('árvore');
  const agora = new Date(2026, 11, 15, 9, 8, 7); // hora local
  const gravado = await gravarRelatorio(relatorio, { pasta: exportacoes, agora });
  assert.equal(gravado.nome, 'busca-dados-pessoais_2026-12-15_090807.json');
  assert.equal(gravado.caminho, path.join(exportacoes, gravado.nome));
  assert.doesNotMatch(gravado.nome, /arvore|Árvore/i);
  assert.deepEqual(await readdir(exportacoes), [gravado.nome], 'só o relatório foi criado');
  const bytes = await readFile(gravado.caminho);
  assert.equal(gravado.bytes, bytes.length);
  const lido = JSON.parse(bytes.toString('utf8'));
  assert.deepEqual(lido, JSON.parse(JSON.stringify(relatorio)));
  const formula = lido.resultado.achados.textoLivre.find((a) => a.codigoIbge === '2399998');
  assert.equal(formula.valor, '=SOMA(1;1) árvore do Carlos', 'o texto vai exatamente como foi gravado (JSON não executa nada)');
});

test('nunca sobrescreve: nome já existente ganha _2, _3, e o arquivo anterior fica intacto', async () => {
  const { exportacoes, relatorio } = await relatorioDeTeste();
  await mkdir(exportacoes);
  const agora = new Date(2026, 11, 15, 9, 8, 7);
  const original = path.join(exportacoes, 'busca-dados-pessoais_2026-12-15_090807.json');
  await writeFile(original, 'ORIGINAL');
  const segundo = await gravarRelatorio(relatorio, { pasta: exportacoes, agora });
  const terceiro = await gravarRelatorio(relatorio, { pasta: exportacoes, agora });
  assert.equal(segundo.nome, 'busca-dados-pessoais_2026-12-15_090807_2.json');
  assert.equal(terceiro.nome, 'busca-dados-pessoais_2026-12-15_090807_3.json');
  assert.equal(await readFile(original, 'utf8'), 'ORIGINAL');
});

test('se não der para criar o arquivo, nada é criado e o erro sobe com o código técnico', async () => {
  const { base, relatorio } = await relatorioDeTeste();
  const arquivoNoLugarDaPasta = path.join(base, 'exportacoes-que-e-arquivo');
  await writeFile(arquivoNoLugarDaPasta, 'x');
  await assert.rejects(gravarRelatorio(relatorio, { pasta: arquivoNoLugarDaPasta }), (erro) => typeof erro.code === 'string');
  assert.equal(await readFile(arquivoNoLugarDaPasta, 'utf8'), 'x');
});

// ------------------------------------------------------------------------------------------ ferramenta (terminal)
async function rodar({ termo = 'Árvore\n', argumentos = [], dados, exportacoes, entrada: entradaDada }) {
  const saida = coletor();
  const resultado = await executarBusca({
    pastaDosDados: dados, pastaDasExportacoes: exportacoes, entrada: entradaDada ?? digitando(termo), saida, argumentos,
    agora: () => new Date(2026, 11, 15, 9, 8, 7), versao: '0.2.0',
  });
  return { resultado, saida: saida.texto() };
}

test('fluxo completo: pede o termo, pesquisa, grava UM relatório e mostra o caminho completo, sem repetir o termo', async () => {
  const { base, dados, exportacoes } = await prepararDados();
  const dadosAntes = await fotografia(dados);
  const { resultado, saida } = await rodar({ dados, exportacoes });
  assert.equal(resultado.codigo, CODIGOS_DA_BUSCA.concluida);
  assert.equal(resultado.totalDeAchados, 5);
  const esperado = path.join(exportacoes, 'busca-dados-pessoais_2026-12-15_090807.json');
  assert.equal(resultado.relatorio.caminho, esperado);
  assert.ok(saida.includes(esperado), 'o caminho completo aparece no terminal');
  assert.match(saida, /Termo a procurar \(2 a 80 caracteres; só Enter cancela\): /);
  assert.match(saida, /Achados: 5 \(como responsável: 2; em texto livre: 3\)/);
  assert.match(saida, /NÃO comprova a identidade/);
  assert.doesNotMatch(saida, /Árvore|arvore|ÁRVORE/i, 'o termo nunca é repetido na saída');
  assert.deepEqual(await readdir(exportacoes), ['busca-dados-pessoais_2026-12-15_090807.json']);
  assert.deepEqual(await fotografia(dados), dadosAntes, 'as conferências, cópias e quarentena não mudaram');
  assert.equal((await readdir(base)).sort().join(','), 'dados,exportacoes');
});

test('resultado vazio: o relatório só informa que nenhum resultado foi encontrado (sem listas, sem termo) e o terminal diz que isso não prova ausência de dados', async () => {
  const { dados, exportacoes } = await prepararDados();
  const { resultado, saida } = await rodar({ termo: 'pessoa que nao existe\n', dados, exportacoes });
  assert.equal(resultado.codigo, 0);
  assert.equal(resultado.totalDeAchados, 0);
  assert.match(saida, /Nenhum achado NÃO prova ausência de dados/);
  const lido = JSON.parse(await readFile(resultado.relatorio.caminho, 'utf8'));
  assert.deepEqual(lido.resultado, { totalDeAchados: 0, porCategoria: { responsavel: 0, textoLivre: 0 }, mensagem: 'Nenhum resultado foi encontrado.' });
  assert.equal('achados' in lido.resultado, false);
  assert.equal(lido.fontePesquisada.revisoesPesquisadas, 4, 'a data, a fonte e a contagem continuam no relatório');
  assert.ok(lido.geradoEm);
  assert.match(lido.avisos.resultadoVazio, /NÃO prova ausência de dados/);
  assert.doesNotMatch(JSON.stringify(lido), /pessoa que nao existe/);
});

// Regra: o termo buscado NAO e gravado em lugar nenhum. So os campos que casaram vao para o relatorio (e eles podem conte-lo).
test('o termo não é gravado: nem no relatório (sem campo próprio), nem no nome do arquivo, nem em outro arquivo ou histórico de buscas', async () => {
  const { base, dados, exportacoes } = await prepararDados();
  const MARCADOR = 'ZQXW-marcador-unico-do-termo';
  const antes = (await conteudoDaArvore(base)).map((a) => a.caminho);

  // 1) termo que NAO casa com nada: o marcador nao pode aparecer em NENHUM arquivo nem nome, nem na saida
  const vazio = await rodar({ termo: `${MARCADOR}\n`, dados, exportacoes });
  assert.equal(vazio.resultado.codigo, 0);
  assert.doesNotMatch(vazio.saida, /ZQXW/i);
  for (const { caminho, conteudo } of await conteudoDaArvore(base)) {
    assert.doesNotMatch(caminho, /zqxw/i, caminho);
    assert.doesNotMatch(conteudo, /zqxw/i, caminho);
  }

  // 2) termo que casa: o relatorio so tem os campos que casaram; o termo digitado (em caixa alta, que nao existe nos dados) nao aparece
  const comAchados = await rodar({ termo: '  ÁRVORE  \n', dados, exportacoes });
  assert.equal(comAchados.resultado.totalDeAchados, 5);
  const texto = await readFile(comAchados.resultado.relatorio.caminho, 'utf8');
  assert.doesNotMatch(texto, /ÁRVORE/, 'a forma digitada não é gravada');
  assert.doesNotMatch(comAchados.resultado.relatorio.nome, /arvore/i);
  const chaves = todasAsChaves(JSON.parse(texto));
  for (const proibida of ['termo', 'informado', 'normalizado', 'termoBuscado', 'busca']) assert.ok(!chaves.includes(proibida), `chave ${proibida}`);

  // 3) nenhum historico: alem do que ja existia, so os dois relatorios (e a pasta de exportacoes) foram criados
  const depois = (await conteudoDaArvore(base)).map((a) => a.caminho).filter((c) => !antes.includes(c)).sort();
  assert.deepEqual(depois, ['exportacoes/', 'exportacoes/busca-dados-pessoais_2026-12-15_090807.json', 'exportacoes/busca-dados-pessoais_2026-12-15_090807_2.json']);
});

test('o termo NÃO pode vir como argumento: qualquer argumento recusa a execução sem ler nem gravar nada e sem repeti-lo', async () => {
  const { base, dados, exportacoes } = await prepararDados();
  const antes = await fotografia(base);
  const { resultado, saida } = await rodar({ argumentos: ['Árvore'], dados, exportacoes });
  assert.equal(resultado.codigo, CODIGOS_DA_BUSCA.usoInvalido);
  assert.equal(saida.trim(), MENSAGENS.argumentos);
  assert.doesNotMatch(saida, /Árvore/);
  assert.deepEqual(await fotografia(base), antes);
  assert.equal((await readdir(base)).includes('exportacoes'), false);
});

test('Enter vazio ou entrada encerrada cancelam sem ler nem gravar nada', async () => {
  const { base, dados, exportacoes } = await prepararDados();
  const antes = await fotografia(base);
  for (const termo of ['\n', '   \n', '']) {
    const { resultado, saida } = await rodar({ termo, dados, exportacoes });
    assert.equal(resultado.codigo, CODIGOS_DA_BUSCA.cancelada, JSON.stringify(termo));
    assert.match(saida, /A busca foi cancelada\. Nada foi lido nem gravado\./);
  }
  assert.deepEqual(await fotografia(base), antes);
});

test('termo curto, longo ou com caracteres de controle: recusado sem ler nem gravar, sem repetir o termo', async () => {
  const { base, dados, exportacoes } = await prepararDados();
  const antes = await fotografia(base);
  for (const termo of ['a\n', `${'z'.repeat(81)}\n`, 'ab\u0007cd\n']) {
    const { resultado, saida } = await rodar({ termo, dados, exportacoes });
    assert.equal(resultado.codigo, CODIGOS_DA_BUSCA.usoInvalido);
    assert.match(saida, /Nada foi lido nem gravado\./);
    assert.doesNotMatch(saida, /zzzz|ab\u0007cd/);
  }
  assert.deepEqual(await fotografia(base), antes);
});

test('conferências ausentes ou inválidas: a busca NÃO é feita, nenhum relatório é gravado e nada é alterado', async () => {
  const vazia = await prepararDados({ comConferencias: false });
  let r = await rodar({ dados: vazia.dados, exportacoes: vazia.exportacoes });
  assert.equal(r.resultado.codigo, CODIGOS_DA_BUSCA.conferenciasNaoPesquisadas);
  assert.match(r.saida, /A busca NÃO foi feita e nenhum relatório foi gravado\. Isso não prova ausência de dados\./);
  assert.equal((await readdir(vazia.base)).includes('exportacoes'), false);

  const { base, dados, exportacoes } = await prepararDados();
  const caminho = path.join(dados, NOME_DO_ARQUIVO);
  await writeFile(caminho, (await readFile(caminho, 'utf8')).replace('Carlos Outro Teste', 'Alguem Teste'));
  const antes = await fotografia(base);
  r = await rodar({ dados, exportacoes });
  assert.equal(r.resultado.codigo, CODIGOS_DA_BUSCA.conferenciasNaoPesquisadas);
  assert.match(r.saida, /não passou na verificação do aplicativo/);
  assert.match(r.saida, /Nada foi alterado/);
  assert.doesNotMatch(r.saida, /Carlos|Alguem/);
  assert.deepEqual(await fotografia(base), antes, 'o arquivo inválido não é movido, restaurado nem apagado');
});

test('falha ao gravar o relatório: código 4, mensagem fixa com o código técnico e nada alterado', async () => {
  const { base, dados } = await prepararDados();
  const exportacoes = path.join(base, 'exportacoes-que-e-arquivo');
  await writeFile(exportacoes, 'x');
  const dadosAntes = await fotografia(dados);
  const { resultado, saida } = await rodar({ dados, exportacoes });
  assert.equal(resultado.codigo, CODIGOS_DA_BUSCA.falhaAoGravar);
  assert.match(saida, /Não foi possível gravar o relatório\. A busca foi feita, mas nenhum arquivo foi criado\. Nada foi alterado\. \(código [A-Z0-9_]+\)/);
  assert.doesNotMatch(saida, new RegExp(base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), 'nenhum caminho de erro vaza');
  assert.deepEqual(await fotografia(dados), dadosAntes);
  assert.equal(await readFile(exportacoes, 'utf8'), 'x');
});

// ------------------------------------------------------------------------------------------ scripts de entrada (processo Node real, pastas temporarias)
const ENV_LIMPO = () => {
  const env = { ...process.env };
  for (const nome of ['APP_DADOS', 'DADOS_DIR', 'EXPORT_DIR', 'CACHE_DIR', 'PREFERENCIAS_DIR', 'ENV_FILE', 'NODE_OPTIONS']) delete env[nome];
  return env;
};

function executar(script, { env, entrada: texto = '', argumentos = [] }) {
  return new Promise((resolver, rejeitar) => {
    const filho = spawn(process.execPath, [path.join(RAIZ, script), ...argumentos], { env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let saida = '';
    let erro = '';
    filho.stdout.on('data', (d) => { saida += d; });
    filho.stderr.on('data', (d) => { erro += d; });
    filho.once('error', rejeitar);
    filho.once('close', (codigo) => resolver({ codigo, saida, erro }));
    filho.stdin.end(texto);
  });
}

test('npm run dados-pessoais:buscar (exemplos/): usa DADOS_DIR e EXPORT_DIR e pede o termo no terminal', { timeout: 60_000 }, async () => {
  const { dados, exportacoes } = await prepararDados();
  const r = await executar('exemplos/buscar-dados-pessoais.js', { env: { ...ENV_LIMPO(), DADOS_DIR: dados, EXPORT_DIR: exportacoes }, entrada: 'Árvore\n' });
  assert.equal(r.codigo, 0, r.erro);
  const arquivos = await readdir(exportacoes);
  assert.equal(arquivos.length, 1);
  assert.match(arquivos[0], /^busca-dados-pessoais_\d{4}-\d{2}-\d{2}_\d{6}\.json$/);
  assert.ok(r.saida.includes(path.join(exportacoes, arquivos[0])));
  const recusado = await executar('exemplos/buscar-dados-pessoais.js', { env: { ...ENV_LIMPO(), DADOS_DIR: dados, EXPORT_DIR: exportacoes }, argumentos: ['Árvore'] });
  assert.equal(recusado.codigo, 2);
  assert.equal((await readdir(exportacoes)).length, 1, 'a execução recusada não gravou nada');
});

test('comando do pacote (desktop/portatil/): usa a raiz APP_DADOS, ignora DADOS_DIR/EXPORT_DIR e recusa argumentos', { timeout: 60_000 }, async () => {
  const certo = await prepararDados();
  const isca = await prepararDados({ comConferencias: false });
  await mkdir(isca.exportacoes);
  // APP_DADOS aponta para <base>/ : o aplicativo usa <base>/dados e <base>/exportacoes
  const env = { ...ENV_LIMPO(), APP_DADOS: certo.base, DADOS_DIR: isca.dados, EXPORT_DIR: isca.exportacoes };
  const r = await executar('desktop/portatil/buscar-dados-pessoais.js', { env, entrada: 'Árvore\n' });
  assert.equal(r.codigo, 0, r.erro);
  assert.equal((await readdir(certo.exportacoes)).length, 1);
  assert.deepEqual(await readdir(isca.exportacoes), [], 'a pasta isca não foi usada');
  const recusado = await executar('desktop/portatil/buscar-dados-pessoais.js', { env, argumentos: ['Árvore'] });
  assert.equal(recusado.codigo, 2);
  assert.equal((await readdir(certo.exportacoes)).length, 1);
});

test('comando do pacote: sem APP_DADOS usa %LOCALAPPDATA%\\ConsultaPrefeituras; raiz relativa é recusada', { timeout: 60_000 }, async () => {
  const local = await mkdtemp(path.join(tmpdir(), 'busca-local-'));
  bases.push(local);
  const raiz = path.join(local, 'ConsultaPrefeituras');
  await mkdir(path.join(raiz, 'dados'), { recursive: true });
  const a = criarArmazenamento({ pasta: path.join(raiz, 'dados'), esperar: async () => {} });
  await a.salvar('2399999', valorDe({ responsavel: 'José Árvore Teste' }), 0);
  const r = await executar('desktop/portatil/buscar-dados-pessoais.js', { env: { ...ENV_LIMPO(), LOCALAPPDATA: local }, entrada: 'arvore\n' });
  assert.equal(r.codigo, 0, r.erro);
  assert.equal((await readdir(path.join(raiz, 'exportacoes'))).length, 1);

  const relativa = await executar('desktop/portatil/buscar-dados-pessoais.js', { env: { ...ENV_LIMPO(), APP_DADOS: 'pasta-relativa' }, entrada: 'arvore\n' });
  assert.equal(relativa.codigo, 2);
  assert.match(relativa.erro, /APP_DADOS precisa ser um caminho absoluto/);
});

// ------------------------------------------------------------------------------------------ estatico
test('a busca só lê: não importa rede, processos, servidor nem .env, e só cria um arquivo novo (modo exclusivo)', async () => {
  const sem = (fonte) => fonte.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const nucleo = sem(await lerFonte('src/app/busca-dados-pessoais.js'));
  const terminal = sem(await lerFonte('src/app/busca-dados-pessoais-cli.js'));
  for (const [nome, fonte] of [['busca-dados-pessoais.js', nucleo], ['busca-dados-pessoais-cli.js', terminal]]) {
    assert.doesNotMatch(fonte, /node:(http|https|net|tls|dgram|dns|child_process)|\bfetch\(|require\(/, nome);
    assert.doesNotMatch(fonte, /\.env|env\.js|process\.env|process\.argv|console\./, nome);
    assert.doesNotMatch(fonte, /\b(rename|unlink|rmdir|copyFile|appendFile)\b/, `${nome}: não move, copia nem apaga`);
    assert.doesNotMatch(fonte, /(?<![.\w])writeFile\(/, `${nome}: só grava pelo arquivo aberto em modo exclusivo, nunca por writeFile solto`);
  }
  assert.match(nucleo, /open\(caminho, 'wx'\)/);
  // O unico rm remove o arquivo parcial recem-criado pelo proprio relatorio.
  assert.equal((nucleo.match(/\brm\(/g) ?? []).length, 1);
  assert.match(nucleo, /await rm\(caminho, \{ force: true \}\)/);
  assert.doesNotMatch(terminal, /\brm\(|node:fs/);
  // Importacoes do miolo: so modulos do aplicativo que ja so leem ou listam.
  assert.deepEqual([...nucleo.matchAll(/from '([^']+)'/g)].map((m) => m[1]).sort(), [
    './exportacoes.js', './manual-leitura.js', './quarentena.js', 'node:crypto', 'node:fs/promises', 'node:path',
  ]);
});

test('o termo não chega à gravação: montarRelatorio nem o recebe, e não há histórico de buscas, log nem arquivo além do relatório', async () => {
  const sem = (fonte) => fonte.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const nucleo = sem(await lerFonte('src/app/busca-dados-pessoais.js'));
  const terminal = sem(await lerFonte('src/app/busca-dados-pessoais-cli.js'));
  const montar = /export function montarRelatorio\([\s\S]*?\n\}/.exec(nucleo)?.[0] ?? '';
  assert.ok(montar, 'função encontrada');
  assert.match(montar, /^export function montarRelatorio\(\{ agora = new Date\(\), versaoDoAplicativo = '', leitura, pesquisa, naoPesquisados \}\)/, 'sem parâmetro de termo');
  assert.doesNotMatch(montar, /termo|normalizado|informado/i, 'o relatório não usa o termo');
  assert.match(terminal, /montarRelatorio\(\{ agora: momento, versaoDoAplicativo: versao, leitura, pesquisa, naoPesquisados \}\)/);
  // Unico arquivo aberto para escrita: o relatorio, em modo exclusivo. Nada de histórico, log ou arquivo temporário.
  assert.equal((nucleo.match(/\bopen\(/g) ?? []).length, 1);
  assert.doesNotMatch(nucleo + terminal, /console\.|appendFile|createWriteStream|historico-de-buscas|ultima-busca|localStorage|process\.env/);
  // O termo so e usado para pesquisar (normalizado, em memoria) e nunca e passado a gravarRelatorio.
  assert.match(terminal, /pesquisarRegistros\(leitura\.registros, termo\.normalizado\)/);
  assert.match(terminal, /gravarRelatorio\(relatorio, \{ pasta: pastaDasExportacoes, agora: momento \}\)/);
  // Nome do arquivo: so data e hora.
  const nome = /export function nomeBaseDoRelatorio[\s\S]*?\n\}/.exec(await lerFonte('src/app/exportacoes.js'))?.[0] ?? '';
  assert.match(nome, /return `busca-dados-pessoais_\$\{data\}_\$\{hora\}`;/);
  assert.doesNotMatch(nome, /termo|normalizado/i);
  // O servidor e o navegador (inclusive localStorage) nao conhecem a busca: o termo nao entra em registros do aplicativo.
  assert.doesNotMatch(await lerFonte('src/app/server.js'), /busca-dados-pessoais/);
});

test('o termo vem só do terminal: nenhum script de entrada o lê de argumento, variável de ambiente ou arquivo', async () => {
  for (const arquivo of ['exemplos/buscar-dados-pessoais.js', 'desktop/portatil/buscar-dados-pessoais.js']) {
    const fonte = await lerFonte(arquivo);
    assert.match(fonte, /argumentos: process\.argv\.slice\(2\)/, `${arquivo}: os argumentos só servem para recusar`);
    assert.doesNotMatch(fonte, /process\.argv\[|process\.env\.(TERMO|BUSCA)|readFile|\.env\b.*carregar|carregarEnv/, arquivo);
  }
  const terminal = await lerFonte('src/app/busca-dados-pessoais-cli.js');
  assert.match(terminal, /if \(argumentos\.length > 0\) \{\s*dizer\(MENSAGENS\.argumentos\);\s*return \{ codigo: CODIGOS_DA_BUSCA\.usoInvalido \};/);
  assert.match(terminal, /createInterface\(\{ input: entrada, terminal: false/);
  assert.match(await lerFonte('desktop/portatil/buscar-dados-pessoais.js'), /const ambiente = \{ APP_DADOS: raiz \};/);
});

test('não existe rota HTTP, tela nem chamada de navegador para a busca: o servidor e a página não a conhecem', async () => {
  const servidor = await lerFonte('src/app/server.js');
  assert.doesNotMatch(servidor, /busca-dados-pessoais|buscarDadosPessoais|dados-pessoais/);
  for (const arquivo of ['app.js', 'rotas.js', 'index.html']) {
    assert.doesNotMatch(await lerFonte(`src/app/public/${arquivo}`), /dados-pessoais\/|api\/busca|buscar-dados-pessoais/, arquivo);
  }
});

test('o npm script existe e o pacote traz o comando com o Node embutido', async () => {
  const pacote = JSON.parse(await lerFonte('package.json'));
  assert.equal(pacote.scripts['dados-pessoais:buscar'], 'node exemplos/buscar-dados-pessoais.js');
  // Sem numero fixo (muda a cada entrega): o que importa e o package-lock acompanhar o package.json.
  const trava = JSON.parse(await lerFonte('package-lock.json'));
  assert.match(pacote.version, /^\d+\.\d+\.\d+$/);
  assert.equal(trava.version, pacote.version, 'package-lock.json na mesma versão');
  assert.equal(trava.packages[''].version, pacote.version, 'raiz do package-lock.json na mesma versão');
  const gerador = await lerFonte('desktop/portatil/gerar-pacote.js');
  assert.match(gerador, /'desktop\/portatil\/buscar-dados-pessoais\.js'/);
  assert.match(gerador, /colocar\('buscar-dados-pessoais\.cmd', BUSCAR_DADOS_PESSOAIS_CMD\)/);
  assert.match(gerador, /"%~dp0runtime\\\\node\.exe" "%~dp0app\\\\desktop\\\\portatil\\\\buscar-dados-pessoais\.js" %\*/);
});
