// Testes do CONTEUDO da exportacao (sem rede, sem disco, sem a biblioteca): abas, colunas, status, motivos,
// valores ausentes, pendencias e protecao contra formulas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { montarPlanilhas, neutralizarTexto, NOMES_DAS_ABAS } from '../../src/app/exportar-excel.js';
import {
  cenarioBase, cenarioMalicioso, aba, linhasDeDados, valores, cabecalho, celulaDe, todasAsCelulas,
} from './cenarios-de-exportacao.js';

const montar = async () => {
  const { lote, resultados } = await cenarioBase();
  return { lote, resultados, ...montarPlanilhas(lote, resultados, { agora: new Date('2026-11-07T15:00:00Z'), versaoDoApp: '0.1.0' }) };
};
const linhaDe = (a, codigo, coluna = 'Código IBGE') => linhasDeDados(a).find((l) => celulaDe(a, l, coluna)?.value === codigo);
const colunaDoResumo = (res, codigo, titulo) => {
  const a = aba(res.abas, NOMES_DAS_ABAS.resumo);
  return celulaDe(a, linhaDe(a, codigo), titulo);
};

test('o arquivo tem as 7 abas combinadas, na ordem, com nomes validos para o Excel', async () => {
  const { abas } = await montar();
  assert.deepEqual(abas.map((a) => a.sheet), ['Resumo', 'Detalhes', 'CAUC itens', 'Transferegov (manual)', 'Transferegov ocorrências', 'Rotas', 'Fontes e notas']);
  for (const { sheet } of abas) {
    assert.ok(sheet.length <= 31, `nome longo demais: ${sheet}`);
    assert.ok(!/[\[\]:*?/\\]/.test(sheet), `caracter proibido em: ${sheet}`);
  }
});

test('o cabecalho de cada aba bate com o numero de colunas e com as larguras', async () => {
  const { abas } = await montar();
  for (const a of abas.filter((x) => x.sheet !== 'Fontes e notas')) {
    assert.equal(a.columns.length, a.data[0].length, `${a.sheet}: larguras`);
    for (const linha of a.data) assert.equal(linha.length, a.data[0].length, `${a.sheet}: linha com numero diferente de colunas`);
    assert.equal(a.stickyRowsCount, 1);
  }
});

test('Resumo: uma linha por municipio do lote, com colunas separadas por fonte e um status por fonte', async () => {
  const { abas } = await montar();
  const resumo = aba(abas, 'Resumo');
  assert.equal(linhasDeDados(resumo).length, 5);
  const titulos = cabecalho(resumo);
  for (const fonte of ['IBGE', 'Siconfi', 'CAPAG', 'CAUC']) assert.ok(titulos.includes(`${fonte} — Status`), `falta o status de ${fonte}`);
  for (const t of ['IBGE — População estimada (hab.)', 'Siconfi — DCL/RCL calculado (%)', 'Siconfi — DCL/RCL ajustada, linha oficial (%)',
    'CAPAG — Classificação', 'CAPAG — Referência do arquivo', 'CAPAG — Ano-base', 'CAUC — Itens sem comprovação ("!")',
    'Transferegov (manual) — Situação', 'Transferegov (manual) — Ocorrências informadas (qtd.)', 'Transferegov (manual) — Data da conferência',
    'Transferegov (manual) — Responsável', 'Transferegov (manual) — Aviso', 'Rotas — Status']) assert.ok(titulos.includes(t), `falta a coluna: ${t}`);
});

test('Resumo: valores de Taua vindos de cada fonte, sem arredondar nem misturar', async () => {
  const res = await montar();
  const v = (t) => colunaDoResumo(res, '2313302', t)?.value ?? null;
  assert.equal(v('IBGE — População estimada (hab.)'), 65035);
  assert.equal(v('Siconfi — Despesa com pessoal (% da RCL ajustada)'), 38.02);
  assert.equal(v('Siconfi — DCL/RCL calculado (%)'), -11.495842558413246);
  assert.equal(v('Siconfi — DCL/RCL ajustada, linha oficial (%)'), -12.3);
  assert.equal(v('Siconfi — Período (despesa com pessoal)'), '2026, 2º quadrimestre');
  assert.equal(v('CAPAG — Classificação'), 'B');
  assert.equal(v('CAPAG — Referência do arquivo'), '01/09/2026');
  assert.equal(v('CAPAG — Ano-base'), 2025);
  assert.equal(v('CAUC — Itens com data de validade'), 26);
  assert.equal(v('CAUC — Itens sem comprovação ("!")'), 1);
  assert.equal(v('CAUC — Itens desabilitados'), 1);
  assert.equal(v('CAUC — Itens com validade já passada na data da pesquisa'), 1);
  assert.ok(v('CAUC — Data da pesquisa') instanceof Date);
  // Sem conferencia manual registrada: "nao conferido" e celulas VAZIAS (nunca "sem ocorrencia" nem zero).
  assert.equal(v('Transferegov (manual) — Situação'), 'não conferido');
  assert.equal(v('Transferegov (manual) — Ocorrências informadas (qtd.)'), null);
  assert.equal(v('Transferegov (manual) — Data da conferência'), null);
  assert.equal(v('Transferegov (manual) — Responsável'), null);
  assert.equal(v('Rotas — Status'), 'não exportado: consulta disponível só na tela');
  assert.equal(colunaDoResumo(res, '3550308', 'Rotas — Status')?.value, 'não se aplica (o município é a própria capital)');
  for (const fonte of ['IBGE', 'Siconfi', 'CAPAG', 'CAUC']) assert.equal(v(`${fonte} — Status`), 'ok');
});

test('Resumo: fonte indisponivel fica com celulas VAZIAS (nunca zero) e as outras fontes seguem normais', async () => {
  const res = await montar();
  // Boa Esperanca do Norte: o CAPAG nao tem o municipio.
  const v = (t) => colunaDoResumo(res, '5101837', t)?.value ?? null;
  assert.equal(v('CAPAG — Status'), 'indisponível');
  assert.equal(v('CAPAG — Classificação'), null);
  assert.equal(v('CAPAG — Referência do arquivo'), null);
  assert.equal(v('CAPAG — Ano-base'), null);
  assert.equal(v('Fontes indisponíveis ou parciais'), 'IBGE (parcial); CAPAG', 'sem dado de 2025 do indicador A o IBGE fica parcial');
  assert.equal(v('CAUC — Status'), 'ok');
  assert.equal(v('IBGE — População estimada (hab.)'), 65035);
  assert.equal(v('IBGE — Status'), 'parcial');
  // Sobral: o Siconfi caiu inteiro.
  const s = (t) => colunaDoResumo(res, '2312908', t)?.value ?? null;
  assert.equal(s('Siconfi — Status'), 'indisponível');
  for (const t of ['Siconfi — Despesa com pessoal (% da RCL ajustada)', 'Siconfi — DCL/RCL calculado (%)', 'Siconfi — DCL/RCL ajustada, linha oficial (%)']) {
    assert.equal(s(t), null, t);
  }
  assert.equal(s('CAPAG — Classificação'), 'B');
});

test('Resumo: municipio com erro e municipio cancelado aparecem com o status, sem valores', async () => {
  const res = await montar();
  const erro = (t) => colunaDoResumo(res, '3550308', t)?.value ?? null;
  assert.equal(erro('Situação no lote'), 'erro');
  assert.match(erro('Observação do lote'), /queda de rede simulada/);
  for (const fonte of ['IBGE', 'Siconfi', 'CAPAG', 'CAUC']) assert.equal(erro(`${fonte} — Status`), 'erro');
  assert.equal(erro('IBGE — População estimada (hab.)'), null);
  assert.equal(erro('CAPAG — Classificação'), null);
  const cancelado = (t) => colunaDoResumo(res, '2304400', t)?.value ?? null;
  assert.equal(cancelado('Situação no lote'), 'cancelado');
  assert.match(cancelado('Observação do lote'), /cancelado antes/);
  for (const fonte of ['IBGE', 'Siconfi', 'CAPAG', 'CAUC']) assert.equal(cancelado(`${fonte} — Status`), 'cancelado');
});

const COL_A = 'IBGE — Transferências correntes (% das receitas correntes brutas realizadas) — calculado';
const COL_A_REF = 'IBGE — Transferências correntes — referência';
const COL_A_NUM = 'IBGE — Transferências correntes — numerador (R$)';
const COL_A_DEN = 'IBGE — Transferências correntes — denominador: total das receitas correntes (R$)';

test('Resumo, indicador A: Taua 2025 = 86,2% calculado, com referencia, numerador e denominador; a coluna antiga "pendente" nao existe mais', async () => {
  const res = await montar();
  const resumo = aba(res.abas, 'Resumo');
  const titulos = cabecalho(resumo);
  for (const t of [COL_A, COL_A_REF, COL_A_NUM, COL_A_DEN]) assert.ok(titulos.includes(t), `falta a coluna: ${t}`);
  assert.equal(titulos.some((t) => /pendente de definição/.test(t)), false);
  assert.equal(titulos.some((t) => /fontes externas/i.test(t)), false, 'o indicador B segue sem coluna');
  const v = (codigo, t) => colunaDoResumo(res, codigo, t)?.value ?? null;
  assert.equal(v('2313302', COL_A), 86.2);
  assert.equal(v('2313302', COL_A_NUM), 412518643.81);
  assert.equal(v('2313302', COL_A_DEN), 478576619.3);
  assert.match(v('2313302', COL_A_REF), /2025; calculado a partir dos componentes oficiais do IBGE/);
  // O percentual e numerico (nao texto), com 2 casas e o numerador/denominador com separador de milhar.
  const cel = (codigo, t) => colunaDoResumo(res, codigo, t);
  assert.equal(cel('2313302', COL_A).type, Number);
  assert.equal(cel('2313302', COL_A).format, '0.00');
  assert.equal(cel('2313302', COL_A_NUM).format, '#,##0.00');
});

test('Resumo, indicador A: sem dado de 2025 a celula fica VAZIA (nunca zero, nunca o valor de 2024); erro e cancelado tambem', async () => {
  const res = await montar();
  const v = (codigo, t) => colunaDoResumo(res, codigo, t)?.value ?? null;
  for (const t of [COL_A, COL_A_NUM, COL_A_DEN]) {
    assert.equal(v('5101837', t), null, `Boa Esperanca: ${t}`);
    assert.equal(v('3550308', t), null, `erro: ${t}`);
    assert.equal(v('2304400', t), null, `cancelado: ${t}`);
  }
  assert.match(v('5101837', COL_A_REF), /^2025;/, 'a referencia mostra o ano pedido');
  // Em Sobral (so o Siconfi caiu) o indicador A segue normal: uma fonte nao afeta a outra.
  assert.equal(v('2312908', COL_A), 86.2);
});

test('Detalhes: uma linha por campo, com fonte, status, motivo, referencia, coleta e URL; sem valor quando nao ha status ok', async () => {
  const { abas } = await montar();
  const d = aba(abas, 'Detalhes');
  const linhas = linhasDeDados(d);
  const doMunicipio = (codigo) => linhas.filter((l) => celulaDe(d, l, 'Código IBGE').value === codigo);
  assert.equal(doMunicipio('2313302').length, 13, 'IBGE 4 (populacao, % transferencias, numerador, denominador) + Siconfi 3 + CAPAG 1 + CAUC 1 + pendencias 2 + conferencia manual 2');
  assert.equal(doMunicipio('5101837').length, 13);
  assert.equal(doMunicipio('2312908').length, 11, 'Siconfi inteiro vira UMA linha "(fonte inteira)"');
  assert.equal(doMunicipio('3550308').length, 3, '1 linha de erro + conferencia manual 2');
  assert.equal(doMunicipio('2304400').length, 3);
  assert.equal(linhas.length, 43);

  const v = (l, t) => celulaDe(d, l, t)?.value ?? null;
  const campo = (codigo, rotulo) => doMunicipio(codigo).find((l) => v(l, 'Campo') === rotulo);

  const pop = campo('2313302', 'População estimada');
  assert.equal(v(pop, 'Valor'), 65035);
  assert.equal(v(pop, 'Unidade'), 'habitantes');
  assert.equal(v(pop, 'Status'), 'ok');
  assert.equal(v(pop, 'Referência'), '2026 (data de referência 01/07/2026)');
  assert.equal(v(pop, 'Coleta (UTC, ISO 8601)'), '2026-11-07T12:09:37.142Z');
  assert.equal(v(pop, 'URL de origem'), null, 'so URLs https entram; "http://" foi descartada');

  // Indicador A: rotulo oficial, ano, metodo, fonte (com a formula), URL e coleta; mais numerador e denominador.
  const rotuloA = 'Transferências correntes (Percentual em relação às receitas correntes brutas realizadas)';
  const a = campo('2313302', rotuloA);
  assert.equal(v(a, 'Valor'), 86.2);
  assert.equal(v(a, 'Unidade'), '%');
  assert.equal(v(a, 'Status'), 'ok');
  assert.match(v(a, 'Referência'), /2025; calculado a partir dos componentes oficiais do IBGE/);
  assert.match(v(a, 'Descrição da fonte'), /Finanças públicas \(pesquisa 21\).*transferências correntes brutas realizadas ÷ total das receitas correntes brutas realizadas × 100/);
  assert.equal(v(a, 'Coleta (UTC, ISO 8601)'), '2026-11-07T12:09:37.142Z');
  assert.match(v(a, 'URL de origem'), /^https:\/\/servicodados\.ibge\.gov\.br\/api\/v1\/pesquisas\/21\/periodos\/2025\/indicadores\/165612\|28144\/resultados\/231330$/);
  const numerador = campo('2313302', 'Transferências correntes — numerador (R$)');
  const denominador = campo('2313302', 'Total das receitas correntes — denominador (R$)');
  assert.equal(v(numerador, 'Valor'), 412518643.81);
  assert.equal(v(denominador, 'Valor'), 478576619.3);
  assert.equal(v(numerador, 'Unidade'), 'R$');
  assert.match(v(numerador, 'Referência'), /indicador 165612/);
  assert.match(v(denominador, 'Referência'), /indicador 28144/);
  assert.equal(celulaDe(d, numerador, 'Valor').format, '#,##0.00');
  // Sem dado de 2025: indisponivel, valor vazio e o motivo explica que nao houve troca de ano.
  const semDado = campo('5101837', rotuloA);
  assert.equal(v(semDado, 'Status'), 'indisponível');
  assert.equal(v(semDado, 'Valor'), null);
  assert.match(v(semDado, 'Motivo (se indisponível ou pendente)'), /sem dado de 2025.*Não houve substituição por outro ano/);
  assert.equal(v(campo('5101837', 'Transferências correntes — numerador (R$)'), 'Valor'), null);

  const capag = campo('2313302', 'Classificação CAPAG');
  assert.match(v(capag, 'URL de origem'), /^https:\/\//);
  assert.match(v(capag, 'Descrição da fonte'), /Capacidade de Pagamento/);

  const ausente = campo('5101837', 'Classificação CAPAG');
  assert.equal(v(ausente, 'Valor'), null);
  assert.equal(v(ausente, 'Status'), 'indisponível');
  assert.match(v(ausente, 'Motivo (se indisponível ou pendente)'), /5101837/);

  const inteira = doMunicipio('2312908').find((l) => v(l, 'Campo') === '(fonte inteira)');
  assert.equal(v(inteira, 'Fonte'), 'Siconfi (RGF)');
  assert.equal(v(inteira, 'Status'), 'indisponível');
  assert.match(v(inteira, 'Motivo (se indisponível ou pendente)'), /Siconfi fora do ar/);

  assert.match(v(doMunicipio('3550308')[0], 'Motivo (se indisponível ou pendente)'), /queda de rede simulada/);
  assert.equal(v(doMunicipio('2304400')[0], 'Status'), 'cancelado');

  // Conferencia manual sem registro: pendente, sem valor, e a ausencia nao vira "sem irregularidade".
  const situacaoManual = campo('2313302', 'Situação da conferência');
  assert.equal(v(situacaoManual, 'Fonte'), 'Transferegov (conferência manual)');
  assert.equal(v(situacaoManual, 'Status'), 'pendente');
  assert.equal(v(situacaoManual, 'Valor'), null);
  assert.match(v(situacaoManual, 'Motivo (se indisponível ou pendente)'), /não significa ausência de irregularidade/);
  assert.equal(v(campo('2313302', 'Quantidade de ocorrências informada'), 'Valor'), null, 'nunca zero sem confirmacao');

  // Nenhuma linha sem status ok tem valor.
  for (const l of linhas) if (v(l, 'Status') !== 'ok') assert.equal(v(l, 'Valor'), null);
});

test('Detalhes: cada fonte aparece na sua propria linha, sem mistura', async () => {
  const { abas } = await montar();
  const d = aba(abas, 'Detalhes');
  const porFonte = {};
  for (const l of linhasDeDados(d)) {
    const fonte = celulaDe(d, l, 'Fonte').value;
    const campo = celulaDe(d, l, 'Campo')?.value;
    (porFonte[fonte] ??= new Set()).add(campo);
  }
  assert.ok(porFonte.IBGE.has('População estimada') && !porFonte.IBGE.has('Classificação CAPAG'));
  assert.ok(porFonte['CAPAG (Tesouro Nacional)'].has('Classificação CAPAG') && porFonte['CAPAG (Tesouro Nacional)'].size === 1);
  assert.ok(porFonte['CAUC (Tesouro Nacional)'].size === 1);
  assert.ok(porFonte['Siconfi (RGF)'].has('DCL/RCL — calculado (DCL ÷ RCL × 100)'));
  assert.ok(porFonte['Siconfi (RGF)'].has('DCL/RCL ajustada — extraído da linha oficial'));
});

test('CAUC itens: 28 linhas por municipio com CAUC, valor original preservado e tipos de valor', async () => {
  const { abas } = await montar();
  const a = aba(abas, 'CAUC itens');
  const linhas = linhasDeDados(a);
  const doMunicipio = (codigo) => linhas.filter((l) => celulaDe(a, l, 'Código IBGE').value === codigo);
  assert.equal(doMunicipio('2313302').length, 28);
  assert.equal(doMunicipio('5101837').length, 28);
  assert.equal(doMunicipio('2312908').length, 28);
  assert.equal(doMunicipio('3550308').length, 1);
  assert.equal(doMunicipio('2304400').length, 1);
  assert.equal(linhas.length, 28 * 3 + 2);

  const v = (l, t) => celulaDe(a, l, t)?.value ?? null;
  const item = (codigo, n) => doMunicipio(codigo).find((l) => v(l, 'Item do extrato') === n);
  assert.equal(v(item('2313302', '1.2'), 'Valor original no CAUC'), '!');
  assert.equal(v(item('2313302', '1.2'), 'Tipo de valor'), 'sem comprovação ("!")');
  assert.equal(v(item('2313302', '1.2'), 'Data de validade'), null);
  assert.equal(v(item('2313302', '1.3'), 'Valor original no CAUC'), 'Desabilitado');
  assert.equal(v(item('2313302', '1.3'), 'Tipo de valor'), 'desabilitado');
  assert.equal(v(item('2313302', '1.4'), 'Validade já passada na data da pesquisa'), 'Sim');
  assert.equal(v(item('2313302', '1.1'), 'Validade já passada na data da pesquisa'), 'Não');
  assert.ok(v(item('2313302', '1.1'), 'Data de validade') instanceof Date);
  assert.equal(v(item('2313302', '1.1'), 'Data de validade').toISOString(), '2027-01-30T00:00:00.000Z');
  assert.equal(v(item('2313302', '1.1'), 'Grupo'), 'I - Obrigacoes de Adimplencia Financeira');
  assert.equal(v(item('2313302', '1.1'), 'Tipo de valor'), 'data de validade');
  assert.match(v(item('2313302', '1.1'), 'URL do arquivo'), /^https:\/\//);

  // Sem dados do CAUC: uma linha com o motivo, sem itens inventados.
  const semDados = doMunicipio('3550308')[0];
  assert.equal(v(semDados, 'Item do extrato'), '(todos)');
  assert.equal(v(semDados, 'Tipo de valor'), 'indisponível');
  assert.match(v(semDados, 'Motivo (se indisponível)'), /queda de rede simulada/);
});

test('CAUC itens: o arquivo nao conclui regular ou irregular', async () => {
  const { abas } = await montar();
  const texto = todasAsCelulas(abas).map((c) => String(c.value)).join('\n').toLowerCase();
  assert.ok(!/\bregular\b|\birregular\b/.test(texto.replace(/não conclui "regular" ou "irregular"/g, '')),
    'nenhuma celula deve declarar o municipio regular ou irregular');
});

test('Transferegov (manual) sem nenhum registro: 1 linha por municipio, "não conferido", tudo vazio, sem dados do CAUC', async () => {
  const { abas } = await montar();
  const a = aba(abas, 'Transferegov (manual)');
  const linhas = linhasDeDados(a);
  assert.equal(linhas.length, 5);
  for (const l of linhas) {
    assert.equal(celulaDe(a, l, 'Situação da conferência').value, 'não conferido');
    for (const t of ['Ocorrências informadas (qtd.)', 'Ocorrências listadas (aba ao lado)', 'Fonte ou página consultada', 'URL da fonte', 'Data da conferência',
      'Responsável (autodeclarado)', 'Motivo de não ter confirmado', 'Observações', 'Registrado em (UTC, ISO 8601)', 'Versão do registro', 'Aviso']) {
      assert.equal(celulaDe(a, l, t), null, `${t}: vazia (nunca zero)`);
    }
    assert.match(celulaDe(a, l, 'Nota').value, /não significa ausência de irregularidade/);
    assert.match(celulaDe(a, l, 'Nota').value, /CAUC não preenche esta lacuna/);
  }
  // Nada do CAUC (nem de nenhuma outra fonte) invade esta aba.
  const texto = a.data.flat().filter(Boolean).map((c) => String(c.value)).join('\n');
  assert.ok(!/28 itens|Desabilitado|sem comprovação|data de validade/.test(texto));
  // Sem registros, a aba de ocorrencias fica so com o cabecalho.
  assert.equal(linhasDeDados(aba(abas, 'Transferegov ocorrências')).length, 0);
});

// ------------------------------------------------ Transferegov com conferencias manuais registradas
const manual = (situacao, extra = {}, meta = {}) => ({
  situacao,
  versao: meta.versao ?? 1,
  registradoEm: '2026-11-06T13:00:00.000Z',
  dados: {
    situacao, quantidadeOcorrencias: null, ocorrencias: [], fonteConsultada: 'Portal Transferegov — consulta de convênios',
    urlDaFonte: 'https://www.transferegov.gestao.gov.br/consulta', dataConferencia: '2026-11-06', responsavel: 'Ana Souza',
    motivoNaoConfirmado: null, observacoes: null, ...extra,
  },
});

const montarComManuais = async (manuais, extras = {}) => {
  const { lote, resultados } = await cenarioBase();
  return { lote, resultados, ...montarPlanilhas(lote, resultados, { agora: new Date('2026-11-07T15:00:00Z'), manuais, ...extras }) };
};

const MANUAIS_DE_EXEMPLO = {
  // Taua: com 2 ocorrencias listadas; conferencia de 67 dias (antiga).
  2313302: manual('conferido_com_ocorrencia', {
    quantidadeOcorrencias: 2, dataConferencia: '2026-09-01',
    ocorrencias: [
      { tipo: 'Prestação de contas', descricao: 'Pendente desde 2025', dataInicio: '2025-03-10', dataFim: null, situacaoDaOcorrencia: 'vigente' },
      { tipo: 'Regularidade fiscal', descricao: 'Regularizada', dataInicio: '2024-01-05', dataFim: '2024-06-30', situacaoDaOcorrencia: 'encerrada' },
    ],
  }, { versao: 3 }),
  // Sobral: conferido sem ocorrencia (zero so por confirmacao explicita).
  2312908: manual('conferido_sem_ocorrencia', { quantidadeOcorrencias: 0 }),
  // Boa Esperanca do Norte: nao foi possivel confirmar.
  5101837: manual('nao_foi_possivel_confirmar', { motivoNaoConfirmado: 'Portal fora do ar na data', fonteConsultada: null, urlDaFonte: null }),
};

test('Transferegov (manual) com registros: cada estado aparece com seus dados, e o zero so existe para "sem ocorrência"', async () => {
  const { abas } = await montarComManuais(MANUAIS_DE_EXEMPLO);
  const a = aba(abas, 'Transferegov (manual)');
  const l = (codigo) => linhaDe(a, codigo);
  const v = (codigo, t) => celulaDe(a, l(codigo), t)?.value ?? null;

  assert.equal(v('2313302', 'Situação da conferência'), 'conferido com ocorrência');
  assert.equal(v('2313302', 'Ocorrências informadas (qtd.)'), 2);
  assert.equal(v('2313302', 'Ocorrências listadas (aba ao lado)'), 2);
  assert.equal(v('2313302', 'Responsável (autodeclarado)'), 'Ana Souza');
  assert.equal(v('2313302', 'URL da fonte'), 'https://www.transferegov.gestao.gov.br/consulta');
  assert.equal(v('2313302', 'Data da conferência').toISOString(), '2026-09-01T00:00:00.000Z');
  assert.equal(v('2313302', 'Versão do registro'), 3);
  assert.equal(v('2313302', 'Registrado em (UTC, ISO 8601)'), '2026-11-06T13:00:00.000Z');
  assert.match(v('2313302', 'Nota'), /Informado manualmente.*não consultou o Transferegov/);

  assert.equal(v('2312908', 'Situação da conferência'), 'conferido sem ocorrência');
  assert.equal(v('2312908', 'Ocorrências informadas (qtd.)'), 0, 'zero explicito, por confirmacao');
  assert.equal(v('2312908', 'Ocorrências listadas (aba ao lado)'), 0);

  assert.equal(v('5101837', 'Situação da conferência'), 'não foi possível confirmar');
  assert.equal(v('5101837', 'Ocorrências informadas (qtd.)'), null, 'sem confirmacao nao ha numero');
  assert.equal(v('5101837', 'Motivo de não ter confirmado'), 'Portal fora do ar na data');
  assert.equal(v('5101837', 'URL da fonte'), null);

  // Municipios sem registro continuam "nao conferido" e vazios.
  for (const codigo of ['3550308', '2304400']) {
    assert.equal(v(codigo, 'Situação da conferência'), 'não conferido');
    assert.equal(v(codigo, 'Ocorrências informadas (qtd.)'), null);
  }
});

test('Transferegov: aviso de conferência antiga (> 30 dias) é só texto e não muda o estado', async () => {
  const { abas } = await montarComManuais(MANUAIS_DE_EXEMPLO);
  const a = aba(abas, 'Transferegov (manual)');
  const v = (codigo, t) => celulaDe(a, linhaDe(a, codigo), t)?.value ?? null;
  assert.match(v('2313302', 'Aviso'), /há 67 dias/);
  assert.match(v('2313302', 'Aviso'), /não altera o estado nem indica regularidade ou irregularidade/);
  assert.equal(v('2313302', 'Situação da conferência'), 'conferido com ocorrência', 'o estado nao muda');
  assert.equal(v('2312908', 'Aviso'), null, 'conferencia de 1 dia: sem aviso');

  // Exatamente 30 dias NAO e antiga; 31 e.
  const trinta = await montarComManuais({ 2313302: manual('conferido_sem_ocorrencia', { quantidadeOcorrencias: 0, dataConferencia: '2026-10-08' }) });
  assert.equal(celulaDe(aba(trinta.abas, 'Transferegov (manual)'), linhaDe(aba(trinta.abas, 'Transferegov (manual)'), '2313302'), 'Aviso'), null);
  const trintaEUm = await montarComManuais({ 2313302: manual('conferido_sem_ocorrencia', { quantidadeOcorrencias: 0, dataConferencia: '2026-10-07' }) });
  const t31 = aba(trintaEUm.abas, 'Transferegov (manual)');
  assert.match(celulaDe(t31, linhaDe(t31, '2313302'), 'Aviso').value, /há 31 dias/);

  const resumo = aba(abas, 'Resumo');
  assert.match(celulaDe(resumo, linhaDe(resumo, '2313302'), 'Transferegov (manual) — Aviso').value, /há 67 dias/);
});

test('Transferegov ocorrências: uma linha por ocorrência listada, só de quem tem ocorrências', async () => {
  const { abas } = await montarComManuais(MANUAIS_DE_EXEMPLO);
  const a = aba(abas, 'Transferegov ocorrências');
  const linhas = linhasDeDados(a);
  assert.equal(linhas.length, 2);
  const v = (l, t) => celulaDe(a, l, t)?.value ?? null;
  assert.deepEqual(linhas.map((l) => v(l, 'Código IBGE')), ['2313302', '2313302']);
  assert.deepEqual(linhas.map((l) => v(l, 'Nº')), [1, 2]);
  assert.equal(v(linhas[0], 'Tipo'), 'Prestação de contas');
  assert.equal(v(linhas[0], 'Situação da ocorrência'), 'vigente');
  assert.equal(v(linhas[0], 'Data de início').toISOString(), '2025-03-10T00:00:00.000Z');
  assert.equal(v(linhas[0], 'Data de fim'), null, 'sem data de fim: vazia');
  assert.equal(v(linhas[1], 'Data de fim').toISOString(), '2024-06-30T00:00:00.000Z');
  assert.equal(v(linhas[1], 'Situação da ocorrência'), 'encerrada');
  assert.equal(v(linhas[0], 'Situação da conferência'), 'conferido com ocorrência');
  assert.equal(v(linhas[0], 'Responsável (autodeclarado)'), 'Ana Souza');
});

test('Resumo e Detalhes refletem a conferência manual sem misturar com as outras fontes', async () => {
  const { abas } = await montarComManuais(MANUAIS_DE_EXEMPLO);
  const resumo = aba(abas, 'Resumo');
  const r = (codigo, t) => celulaDe(resumo, linhaDe(resumo, codigo), t)?.value ?? null;
  assert.equal(r('2313302', 'Transferegov (manual) — Situação'), 'conferido com ocorrência');
  assert.equal(r('2313302', 'Transferegov (manual) — Ocorrências informadas (qtd.)'), 2);
  assert.equal(r('2313302', 'Transferegov (manual) — Responsável'), 'Ana Souza');
  assert.equal(r('2312908', 'Transferegov (manual) — Ocorrências informadas (qtd.)'), 0);
  assert.equal(r('5101837', 'Transferegov (manual) — Ocorrências informadas (qtd.)'), null);
  // O CAUC continua com as suas colunas e nao muda por causa da conferencia manual.
  assert.equal(r('2313302', 'CAUC — Itens sem comprovação ("!")'), 1);
  assert.equal(r('2313302', 'CAUC — Status'), 'ok');

  const d = aba(abas, 'Detalhes');
  const manualDe = (codigo, campo) => linhasDeDados(d).find((x) => celulaDe(d, x, 'Código IBGE').value === codigo && celulaDe(d, x, 'Campo').value === campo);
  const situacao = manualDe('2313302', 'Situação da conferência');
  assert.equal(celulaDe(d, situacao, 'Valor').value, 'conferido com ocorrência');
  assert.equal(celulaDe(d, situacao, 'Status').value, 'ok');
  assert.equal(celulaDe(d, situacao, 'URL de origem').value, 'https://www.transferegov.gestao.gov.br/consulta');
  assert.equal(celulaDe(d, manualDe('2313302', 'Quantidade de ocorrências informada'), 'Valor').value, 2);
  assert.equal(celulaDe(d, manualDe('2312908', 'Quantidade de ocorrências informada'), 'Valor').value, 0);
  assert.equal(celulaDe(d, manualDe('5101837', 'Quantidade de ocorrências informada'), 'Valor'), null);
  assert.match(celulaDe(d, manualDe('5101837', 'Situação da conferência'), 'Motivo (se indisponível ou pendente)').value, /Portal fora do ar na data/);
});

test('Fontes e notas explica a conferência manual: origem, contagens por situação e aviso de conferência antiga', async () => {
  const { abas } = await montarComManuais(MANUAIS_DE_EXEMPLO);
  const a = aba(abas, 'Fontes e notas');
  const texto = a.data.flat().filter(Boolean).map((c) => String(c.value)).join('\n');
  for (const trecho of [
    'Conferência manual do Transferegov', 'dados/transferegov-manual.json', 'autodeclarado: o aplicativo não tem login',
    'não conferido: 2; conferido sem ocorrência: 1; conferido com ocorrência: 1; não foi possível confirmar: 1',
    '1 município(s) com conferência de mais de 30 dias', 'não altera o estado e não indica regularidade nem irregularidade',
    'este aplicativo não consulta o Transferegov',
    'não registrar dados pessoais de terceiros nem dados sensíveis desnecessários', 'não bloqueia o preenchimento',
  ]) assert.ok(texto.includes(trecho), `falta: ${trecho}`);
});

test('texto malicioso nos campos manuais sai neutralizado e como texto (nunca fórmula)', async () => {
  const perigoso = {
    2313302: manual('conferido_com_ocorrencia', {
      quantidadeOcorrencias: 1, responsavel: '=HYPERLINK("http://evil.example","x")', fonteConsultada: '@SUM(1,2)', observacoes: '+cmd|calc',
      ocorrencias: [{ tipo: '-2+3', descricao: '\t=1+1', dataInicio: null, dataFim: null, situacaoDaOcorrencia: 'desconhecida' }],
    }),
    5101837: manual('nao_foi_possivel_confirmar', { motivoNaoConfirmado: '=1+1', fonteConsultada: null, urlDaFonte: 'javascript:alert(1)' }),
  };
  const { abas } = await montarComManuais(perigoso);
  const t = aba(abas, 'Transferegov (manual)');
  const v = (codigo, titulo) => celulaDe(t, linhaDe(t, codigo), titulo)?.value ?? null;
  assert.equal(v('2313302', 'Responsável (autodeclarado)'), `'=HYPERLINK("http://evil.example","x")`);
  assert.equal(v('2313302', 'Fonte ou página consultada'), "'@SUM(1,2)");
  assert.equal(v('2313302', 'Observações'), "'+cmd|calc");
  assert.equal(v('5101837', 'Motivo de não ter confirmado'), "'=1+1");
  assert.equal(v('5101837', 'URL da fonte'), null, 'URL que nao e https nao entra');
  const o = aba(abas, 'Transferegov ocorrências');
  assert.equal(celulaDe(o, linhasDeDados(o)[0], 'Tipo').value, "'-2+3");
  assert.equal(celulaDe(o, linhasDeDados(o)[0], 'Descrição').value, "'\t=1+1");
  for (const c of todasAsCelulas(abas)) {
    assert.notEqual(c.type, 'Formula');
    if (typeof c.value === 'string') {
      assert.equal(c.type, String);
      assert.ok(!/^[ \t\r]*[=+\-@]/.test(c.value) && !/^[\t\r]/.test(c.value), `texto perigoso: ${JSON.stringify(c.value.slice(0, 50))}`);
    }
  }
});

test('montarPlanilhas não altera os registros manuais recebidos e ignora "manuais" ausente', async () => {
  const antes = JSON.stringify(MANUAIS_DE_EXEMPLO);
  await montarComManuais(MANUAIS_DE_EXEMPLO);
  assert.equal(JSON.stringify(MANUAIS_DE_EXEMPLO), antes);
  const { abas } = await montarComManuais(undefined);
  assert.equal(linhasDeDados(aba(abas, 'Transferegov (manual)')).length, 5);
});

test('Rotas: 1 linha por municipio, SEM nenhum valor do Google (distancia sempre vazia), com a explicacao dos termos', async () => {
  const { abas } = await montar();
  const a = aba(abas, 'Rotas');
  const linhas = linhasDeDados(a);
  assert.equal(linhas.length, 5);
  const v = (l, t) => celulaDe(a, l, t)?.value ?? null;
  for (const l of linhas) {
    assert.equal(celulaDe(a, l, 'Distância rodoviária até a capital (km)'), null, 'distancia sempre vazia (nunca zero)');
    assert.match(v(l, 'Explicação'), /somente na tela/);
    assert.match(v(l, 'Explicação'), /não permitem guardar nem exportar/);
    assert.match(v(l, 'Explicação'), /vazia de propósito/);
  }
  const por = (codigo) => linhas.find((l) => v(l, 'Código IBGE') === codigo);
  // Taua (CE) -> Fortaleza (capital do CE, lista fixa do IBGE)
  assert.equal(v(por('2313302'), 'Capital de destino'), 'Fortaleza');
  assert.equal(v(por('2313302'), 'Código IBGE da capital'), '2304400');
  assert.equal(v(por('2313302'), 'Situação'), 'não exportado: consulta disponível só na tela');
  assert.equal(v(por('5101837'), 'Capital de destino'), 'Cuiabá');
  // Capitais: "nao se aplica", nunca zero km
  assert.equal(v(por('2304400'), 'Situação'), 'não se aplica (o município é a própria capital)');
  assert.equal(v(por('3550308'), 'Situação'), 'não se aplica (o município é a própria capital)');
  // Nada numerico na aba (so texto): nenhum valor de distancia, duracao ou coordenada
  for (const l of linhas) for (const c of l) if (c) assert.equal(typeof c.value, 'string');
  const texto = a.data.flat().filter(Boolean).map((c) => String(c.value)).join('\n');
  assert.doesNotMatch(texto, /\d+[.,]\d+ ?km|duração|-?\d+\.\d{4,}/i);
});

test('Excel nao tem nenhum caminho para valores do Google: o modulo nao importa o conector do Google e nenhum texto traz distancia de rota', async () => {
  const { readFile } = await import('node:fs/promises');
  for (const arquivo of ['exportar-excel.js', 'lote.js', 'consolidar.js']) {
    const fonte = await readFile(new URL(`../../src/app/${arquivo}`, import.meta.url), 'utf8');
    assert.doesNotMatch(fonte, /google-rotas|rotas-google|calcularDistancia|distanceMeters|distanciaKm/, arquivo);
  }
  const { abas } = await montar();
  const a = aba(abas, 'Fontes e notas');
  const texto = a.data.flat().filter(Boolean).map((c) => String(c.value)).join('\n');
  assert.match(texto, /Os termos do Google Maps Platform não permitem guardar nem exportar esses valores/);
  assert.match(texto, /não necessariamente o endereço da prefeitura/);
});

test('Fontes e notas: lote, contagens, fontes usadas e avisos', async () => {
  const { abas } = await montar();
  const a = aba(abas, 'Fontes e notas');
  const texto = a.data.flat().filter(Boolean).map((c) => String(c.value)).join('\n');
  for (const trecho of [
    'abc123def456', 'cancelado', '2026-11-07T15:00:00.000Z', 'Nenhum. O arquivo é gerado localmente',
    'Capag Municípios 2026 - 01/09/2026', '01/09/2026 / 2025', 'Relatório da situação dos municípios no CAUC', '07/11/2026',
    'não substituem o extrato diário', 'NÃO conclui "regular" ou "irregular"', 'Não indica irregularidade nem inadimplência',
    'nunca zero', 'Brasília (5300108) e Fernando de Noronha (2605459) não são consultadas', 'Consulta de prefeituras (versão 0.1.0)',
    'queda de rede simulada no municipio',
  ]) assert.ok(texto.includes(trecho), `falta na aba de notas: ${trecho}`);
  const linhaDe = (rotulo) => a.data.find((l) => l[0]?.value === rotulo);
  // Indicador A explicado (calculado, componentes, formula, ano) e indicador B pendente e independente.
  const notaA = linhaDe('IBGE — Transferências correntes (indicador A)')[1].value;
  for (const trecho of [
    'Transferências correntes (Percentual em relação às receitas correntes brutas realizadas)', 'ano 2025', 'CALCULADO aqui',
    'não fornece o percentual pronto para 2025', '÷ total das receitas correntes brutas realizadas × 100', 'indicador 165612', 'indicador 28144',
    'Siconfi/Finbra (Tesouro Nacional)', 'não se usa o valor de outro ano', '6 dígitos',
  ]) assert.ok(notaA.includes(trecho), `falta na nota do indicador A: ${trecho}`);
  const notaB = linhaDe('IBGE — indicador B')[1].value;
  assert.match(notaB, /Percentual das receitas oriundas de fontes externas/);
  assert.match(notaB, /PENDENTE e independente do indicador A/);
  assert.match(notaB, /não é preenchido com o valor do A/);
  assert.equal(linhaDe('Municípios no lote')[1].value, '5');
  assert.equal(linhaDe('Consultados com sucesso')[1].value, '3');
  assert.equal(linhaDe('Com erro')[1].value, '1');
  assert.equal(linhaDe('Cancelados antes de serem consultados')[1].value, '1');
});

// ------------------------------------------------------------------- seguranca
test('nenhuma celula de nenhuma aba e do tipo Formula; todo texto tem tipo texto e formato "@"', async () => {
  const { abas } = await montar();
  const celulas = todasAsCelulas(abas);
  assert.ok(celulas.length > 500);
  for (const c of celulas) {
    assert.notEqual(c.type, 'Formula');
    if (typeof c.value === 'string') {
      assert.equal(c.type, String, `texto sem tipo explicito: ${c.value.slice(0, 40)}`);
      assert.equal(c.format, '@');
    }
  }
});

test('texto malicioso (nome, UF, motivo e erro) sai neutralizado, com apostrofo na frente', async () => {
  const { lote, resultados, nome, motivo } = await cenarioMalicioso();
  const { abas } = montarPlanilhas(lote, resultados);
  const resumo = aba(abas, 'Resumo');
  const l = linhasDeDados(resumo)[0];
  assert.equal(celulaDe(resumo, l, 'Município').value, `'${nome}`);
  assert.equal(celulaDe(resumo, l, 'UF').value, "'+1");
  const l2 = linhasDeDados(resumo)[1];
  assert.equal(celulaDe(resumo, l2, 'Município').value, "' =1+1", 'espacos antes do sinal tambem');
  assert.equal(celulaDe(resumo, l2, 'UF').value, "'\t=cmd", 'comecar com TAB tambem');

  const d = aba(abas, 'Detalhes');
  const motivos = linhasDeDados(d).map((x) => celulaDe(d, x, 'Motivo (se indisponível ou pendente)')?.value).filter(Boolean);
  assert.ok(motivos.some((m) => m === `'${motivo}`), 'o motivo da fonte (que comeca com @) foi neutralizado');

  // Varredura geral: nenhum texto comeca com = + - @ TAB CR (mesmo apos espacos).
  for (const c of todasAsCelulas(abas)) {
    if (typeof c.value === 'string') assert.ok(!/^[ \t\r]*[=+\-@]/.test(c.value) && !/^[\t\r]/.test(c.value), `texto perigoso: ${JSON.stringify(c.value.slice(0, 50))}`);
  }
});

test('neutralizarTexto: casos de borda', () => {
  assert.equal(neutralizarTexto('=1+1'), "'=1+1");
  assert.equal(neutralizarTexto('+55'), "'+55");
  assert.equal(neutralizarTexto('-5'), "'-5");
  assert.equal(neutralizarTexto('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(neutralizarTexto('  =1+1'), "'  =1+1");
  assert.equal(neutralizarTexto('\t1'), "'\t1");
  assert.equal(neutralizarTexto('\rX'), "'\rX");
  assert.equal(neutralizarTexto('Tauá'), 'Tauá');
  assert.equal(neutralizarTexto('a=b'), 'a=b', 'so o INICIO importa');
  assert.equal(neutralizarTexto('—'), '—', 'travessao nao e sinal de formula');
  assert.equal(neutralizarTexto(''), '');
  assert.equal(neutralizarTexto(null), null);
  assert.equal(neutralizarTexto(undefined), null);
  assert.equal(neutralizarTexto(2026), '2026');
  assert.equal(neutralizarTexto('a\u0000b\u0007c'), 'abc', 'caracteres de controle sao removidos');
  assert.equal(neutralizarTexto('linha1\nlinha2'), 'linha1\nlinha2', 'quebra de linha e mantida');
});

test('texto acima do limite do Excel (32.767 caracteres) e cortado e marcado', async () => {
  const longo = 'x'.repeat(40_000);
  const cortado = neutralizarTexto(longo);
  assert.ok(cortado.length <= 32767);
  assert.ok(cortado.endsWith('[texto truncado]'));
  const { lote, resultados } = await cenarioMalicioso();
  lote.itens[1].erro = longo;
  const { abas } = montarPlanilhas(lote, resultados);
  for (const c of todasAsCelulas(abas)) if (typeof c.value === 'string') assert.ok(c.value.length <= 32767);
});

test('montarPlanilhas nao altera o lote nem os resultados recebidos', async () => {
  const { lote, resultados } = await cenarioBase();
  const antes = JSON.stringify({ lote, resultados });
  montarPlanilhas(lote, resultados);
  assert.equal(JSON.stringify({ lote, resultados }), antes);
});
