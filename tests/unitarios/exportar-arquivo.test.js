// Testes do ARQUIVO .xlsx real: gera com a write-excel-file, le de volta com a read-excel-file e inspeciona o XML
// do ZIP. Tambem prova que a geracao funciona sem nenhuma chamada de rede.
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import http from 'node:http';
import https from 'node:https';
import readExcelFile from 'read-excel-file/node';
import { unzipSync, strFromU8 } from 'fflate';
import { montarPlanilhas, gerarBuffer } from '../../src/app/exportar-excel.js';
import { cenarioBase, cenarioMalicioso } from './cenarios-de-exportacao.js';

const AGORA = new Date('2026-11-07T15:00:00Z');

async function gerar(cenario, manuais) {
  const { abas, contagens } = montarPlanilhas(cenario.lote, cenario.resultados, { agora: AGORA, versaoDoApp: '0.1.0', manuais });
  return { abas, contagens, buffer: Buffer.from(await gerarBuffer(abas)) };
}
const folhas = (buffer) => {
  const arquivos = unzipSync(new Uint8Array(buffer));
  const xml = Object.fromEntries(Object.entries(arquivos).filter(([n]) => n.startsWith('xl/worksheets/sheet')).map(([n, v]) => [n, strFromU8(v)]));
  return { arquivos, xml, textos: arquivos['xl/sharedStrings.xml'] ? strFromU8(arquivos['xl/sharedStrings.xml']) : '' };
};

// Conferencias manuais de exemplo (Taua com 2 ocorrencias; Sobral sem ocorrencia; Boa Esperanca nao confirmada).
const registroManual = (situacao, extra = {}) => ({
  situacao, versao: 2, registradoEm: '2026-11-06T13:00:00.000Z',
  dados: {
    situacao, quantidadeOcorrencias: null, ocorrencias: [], fonteConsultada: 'Portal Transferegov', urlDaFonte: 'https://www.transferegov.gestao.gov.br/consulta',
    dataConferencia: '2026-11-06', responsavel: 'Ana Souza', motivoNaoConfirmado: null, observacoes: null, ...extra,
  },
});
const MANUAIS = () => ({
  2313302: registroManual('conferido_com_ocorrencia', {
    quantidadeOcorrencias: 2, observacoes: '=HYPERLINK("http://evil.example","x")',
    ocorrencias: [
      { tipo: 'Prestação de contas', descricao: '@SUM(1,2) pendente', dataInicio: '2025-03-10', dataFim: null, situacaoDaOcorrencia: 'vigente' },
      { tipo: '+cmd|calc', descricao: 'Encerrada', dataInicio: '2024-01-05', dataFim: '2024-06-30', situacaoDaOcorrencia: 'encerrada' },
    ],
  }),
  2312908: registroManual('conferido_sem_ocorrencia', { quantidadeOcorrencias: 0 }),
  5101837: registroManual('nao_foi_possivel_confirmar', { motivoNaoConfirmado: 'Portal fora do ar', fonteConsultada: null, urlDaFonte: null }),
});

test('com conferências manuais, o arquivo real lido de volta traz os dados nas abas certas, sem fórmulas', async () => {
  const { buffer, contagens } = await gerar(await cenarioBase(), MANUAIS());
  const lido = Object.fromEntries((await readExcelFile(buffer)).map((a) => [a.sheet, a.data]));
  assert.equal(lido['Transferegov (manual)'].length, contagens['Transferegov (manual)'] + 1);
  assert.equal(lido['Transferegov ocorrências'].length, 1 + 2);

  const t = lido['Transferegov (manual)'];
  const col = (titulo) => t[0].indexOf(titulo);
  const taua = t.find((l) => l[0] === '2313302');
  assert.equal(taua[col('Situação da conferência')], 'conferido com ocorrência');
  assert.equal(taua[col('Ocorrências informadas (qtd.)')], 2);
  assert.equal(taua[col('Ocorrências listadas (aba ao lado)')], 2);
  assert.equal(taua[col('Observações')], `'=HYPERLINK("http://evil.example","x")`, 'texto perigoso volta como texto, com apostrofo');
  assert.ok(taua[col('Data da conferência')] instanceof Date);
  const sobral = t.find((l) => l[0] === '2312908');
  assert.equal(sobral[col('Ocorrências informadas (qtd.)')], 0, 'zero explicito so para "sem ocorrencia"');
  const boa = t.find((l) => l[0] === '5101837');
  assert.equal(boa[col('Ocorrências informadas (qtd.)')], null);
  assert.equal(boa[col('Situação da conferência')], 'não foi possível confirmar');
  for (const codigo of ['3550308', '2304400']) {
    const l = t.find((x) => x[0] === codigo);
    assert.equal(l[col('Situação da conferência')], 'não conferido');
    assert.equal(l[col('Ocorrências informadas (qtd.)')], null);
  }

  const o = lido['Transferegov ocorrências'];
  assert.equal(o[1][o[0].indexOf('Tipo')], 'Prestação de contas');
  assert.equal(o[1][o[0].indexOf('Descrição')], "'@SUM(1,2) pendente");
  assert.equal(o[2][o[0].indexOf('Tipo')], "'+cmd|calc");
  assert.equal(o[2][o[0].indexOf('Data de fim')].toISOString(), '2024-06-30T00:00:00.000Z');
  assert.equal(o[1][o[0].indexOf('Data de fim')], null);

  const { xml } = folhas(buffer);
  assert.equal(Object.keys(xml).length, 7);
  for (const [nome, conteudo] of Object.entries(xml)) assert.ok(!/<f[ >\/]/.test(conteudo), `${nome} contem formula`);
});

test('o arquivo e um .xlsx valido: ZIP com as 7 abas, na ordem', async () => {
  const { buffer } = await gerar(await cenarioBase());
  assert.equal(buffer.subarray(0, 2).toString('latin1'), 'PK', 'assinatura de arquivo ZIP');
  const { arquivos } = folhas(buffer);
  assert.ok(arquivos['[Content_Types].xml'] && arquivos['xl/workbook.xml'] && arquivos['xl/styles.xml']);
  const abas = await readExcelFile(buffer);
  assert.deepEqual(abas.map((a) => a.sheet), ['Resumo', 'Detalhes', 'CAUC itens', 'Transferegov (manual)', 'Transferegov ocorrências', 'Rotas', 'Fontes e notas']);
});

test('lido de volta, o conteudo bate com o que foi montado (linhas e valores)', async () => {
  const cenario = await cenarioBase();
  const { buffer, contagens } = await gerar(cenario);
  const abas = await readExcelFile(buffer);
  const por = Object.fromEntries(abas.map((a) => [a.sheet, a.data]));

  // numero de linhas = cabecalho + dados
  for (const nome of ['Resumo', 'Detalhes', 'CAUC itens', 'Transferegov (manual)', 'Rotas']) {
    assert.equal(por[nome].length, contagens[nome] + 1, `${nome}: numero de linhas`);
  }
  assert.equal(por.Resumo.length, 1 + 5);
  assert.equal(por['CAUC itens'].length, 1 + 28 * 3 + 2);
  assert.equal(por['Transferegov (manual)'].length, 1 + 5, 'uma linha por municipio');
  assert.equal(por['Transferegov ocorrências'].length, 1, 'sem conferencias registradas: so o cabecalho');
  assert.equal(por.Rotas.length, 1 + 5, 'uma linha por municipio');

  const cab = por.Resumo[0];
  const col = (t) => cab.indexOf(t);
  const taua = por.Resumo.find((l) => l[0] === '2313302');
  assert.equal(taua[1], 'Tauá');
  assert.equal(taua[col('IBGE — População estimada (hab.)')], 65035);
  assert.equal(taua[col('Siconfi — Despesa com pessoal (% da RCL ajustada)')], 38.02);
  assert.equal(taua[col('Siconfi — DCL/RCL calculado (%)')], -11.495842558413246);
  assert.equal(taua[col('CAPAG — Classificação')], 'B');
  assert.equal(taua[col('CAPAG — Ano-base')], 2025);
  assert.ok(taua[col('CAUC — Data da pesquisa')] instanceof Date);
  assert.equal(taua[col('CAUC — Data da pesquisa')].toISOString(), '2026-11-07T00:00:00.000Z');

  // Codigo IBGE continua texto (nao vira numero) e celula ausente continua vazia (nunca zero).
  assert.equal(typeof taua[0], 'string');
  const boa = por.Resumo.find((l) => l[0] === '5101837');
  assert.equal(boa[col('CAPAG — Classificação')], null);
  assert.equal(boa[col('CAPAG — Ano-base')], null);
  assert.equal(boa[col('CAPAG — Status')], 'indisponível');
  const sp = por.Resumo.find((l) => l[0] === '3550308');
  assert.equal(sp[col('IBGE — População estimada (hab.)')], null);
  assert.equal(sp[col('Situação no lote')], 'erro');

  // Datas de validade do CAUC voltam como datas
  const caucItens = por['CAUC itens'];
  const iData = caucItens[0].indexOf('Data de validade');
  const primeiro = caucItens.find((l) => l[0] === '2313302' && l[3] === '1.1');
  assert.equal(primeiro[iData].toISOString(), '2027-01-30T00:00:00.000Z');
  const exclamacao = caucItens.find((l) => l[0] === '2313302' && l[3] === '1.2');
  assert.equal(exclamacao[caucItens[0].indexOf('Valor original no CAUC')], '!');
  assert.equal(exclamacao[iData], null);
});

test('sem conferencias registradas, o Transferegov volta "não conferido" e vazio, e as rotas voltam sem valor', async () => {
  const { buffer } = await gerar(await cenarioBase());
  const abas = Object.fromEntries((await readExcelFile(buffer)).map((a) => [a.sheet, a.data]));
  const t = abas['Transferegov (manual)'];
  const vazias = ['Ocorrências informadas (qtd.)', 'Ocorrências listadas (aba ao lado)', 'Fonte ou página consultada', 'Data da conferência', 'Responsável (autodeclarado)', 'Observações'].map((x) => t[0].indexOf(x));
  assert.ok(vazias.every((i) => i >= 0));
  const iSituacao = t[0].indexOf('Situação da conferência');
  for (const linha of t.slice(1)) {
    assert.equal(linha[iSituacao], 'não conferido');
    for (const i of vazias) assert.equal(linha[i], null);
  }
  const r = abas.Rotas;
  const iDistancia = r[0].indexOf('Distância rodoviária até a capital (km)');
  assert.ok(iDistancia >= 0);
  for (const linha of r.slice(1)) assert.equal(linha[iDistancia], null, 'nenhuma distancia do Google no arquivo');
  const iCapital = r[0].indexOf('Capital de destino');
  assert.equal(r.find((l) => l[0] === '2313302')[iCapital], 'Fortaleza');
});

test('XML: nao existe NENHUMA formula em nenhuma aba, nem quando o texto parece uma formula', async () => {
  const cenario = await cenarioMalicioso();
  const { buffer } = await gerar(cenario);
  const { xml, textos } = folhas(buffer);
  assert.equal(Object.keys(xml).length, 7);
  for (const [nome, conteudo] of Object.entries(xml)) {
    assert.ok(!/<f[ >\/]/.test(conteudo), `${nome} contem elemento de formula`);
    assert.ok(!/t="str"/.test(conteudo), `${nome} contem celula de resultado de formula`);
  }
  // O texto malicioso existe no arquivo, mas como TEXTO (tabela de textos) e com o apostrofo na frente.
  assert.ok(textos.includes("'=HYPERLINK("), 'texto malicioso gravado como texto, neutralizado');
  assert.ok(!/<si><t[^>]*>=HYPERLINK/.test(textos), 'nenhum texto comeca com = (sem apostrofo)');
  assert.ok(!/<si><t[^>]*>[+\-@]/.test(textos), 'nenhum texto comeca com + - @');
});

test('lido de volta, o texto malicioso e so texto, com apostrofo', async () => {
  const cenario = await cenarioMalicioso();
  const { buffer } = await gerar(cenario);
  const abas = Object.fromEntries((await readExcelFile(buffer)).map((a) => [a.sheet, a.data]));
  const linha = abas.Resumo[1];
  assert.equal(linha[1], `'${cenario.nome}`);
  assert.equal(linha[2], "'+1");
  for (const a of Object.values(abas)) {
    for (const l of a) for (const c of l) {
      if (typeof c === 'string') assert.ok(!/^[ \t\r]*[=+\-@]/.test(c), `texto perigoso: ${JSON.stringify(c.slice(0, 40))}`);
    }
  }
});

test('XML: cabecalho congelado e larguras definidas em todas as abas de dados', async () => {
  const { buffer } = await gerar(await cenarioBase(), MANUAIS());
  const { xml } = folhas(buffer);
  assert.equal(Object.keys(xml).length, 7);
  for (const [nome, conteudo] of Object.entries(xml)) {
    assert.ok(/<cols>/.test(conteudo), `${nome}: larguras de coluna`);
    // As 6 abas de dados congelam o cabecalho; "Fontes e notas" (sheet7) nao tem cabecalho unico e nao congela.
    if (nome !== 'xl/worksheets/sheet7.xml') assert.ok(/<pane [^>]*state="frozen"/.test(conteudo), `${nome}: painel congelado`);
    else assert.ok(!/<pane /.test(conteudo), 'a aba de notas nao congela painel');
  }
});

test('a geracao do arquivo nao faz NENHUMA chamada de rede', async () => {
  const cenario = await cenarioBase();
  const originais = { fetch: globalThis.fetch, connect: net.Socket.prototype.connect, http: http.request, https: https.request, httpGet: http.get, httpsGet: https.get };
  let tentativas = 0;
  const bloqueio = () => { tentativas++; throw new Error('chamada de rede bloqueada pelo teste'); };
  globalThis.fetch = bloqueio;
  net.Socket.prototype.connect = bloqueio;
  http.request = bloqueio; https.request = bloqueio; http.get = bloqueio; https.get = bloqueio;
  try {
    const { buffer } = await gerar(cenario);
    assert.ok(buffer.length > 3000);
  } finally {
    globalThis.fetch = originais.fetch;
    net.Socket.prototype.connect = originais.connect;
    http.request = originais.http; https.request = originais.https; http.get = originais.httpGet; https.get = originais.httpsGet;
  }
  assert.equal(tentativas, 0, 'a exportacao tentou usar a rede');
});

test('o arquivo gerado e deterministico quanto ao conteudo: duas geracoes leem igual', async () => {
  const cenario = await cenarioBase();
  const a = await readExcelFile((await gerar(cenario)).buffer);
  const b = await readExcelFile((await gerar(cenario)).buffer);
  assert.deepEqual(a, b);
});

test('tamanho razoavel para um lote de 30 municipios', async () => {
  const base = await cenarioBase();
  const itens = [];
  const resultados = {};
  for (let i = 0; i < 30; i++) {
    const codigo = String(2300000 + i);
    itens.push({ ...base.lote.itens[0], codigoIbge: codigo, nome: `Município ${i}` });
    resultados[codigo] = { ...base.resultados['2313302'], codigoIbge: codigo };
  }
  const lote = { ...base.lote, estado: 'concluido', total: 30, concluidos: 30, itens };
  const { buffer, contagens } = await gerar({ lote, resultados });
  assert.equal(contagens.Resumo, 30);
  assert.equal(contagens['CAUC itens'], 30 * 28);
  assert.ok(buffer.length < 1_000_000, `arquivo com ${buffer.length} bytes`);
});
