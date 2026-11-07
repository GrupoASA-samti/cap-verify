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

test('o arquivo tem as 6 abas combinadas, na ordem, com nomes validos para o Excel', async () => {
  const { abas } = await montar();
  assert.deepEqual(abas.map((a) => a.sheet), ['Resumo', 'Detalhes', 'CAUC itens', 'Transferegov (manual)', 'Rotas (pendente)', 'Fontes e notas']);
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
    'Transferegov — Status', 'Rotas — Status']) assert.ok(titulos.includes(t), `falta a coluna: ${t}`);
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
  assert.equal(v('Transferegov — Status'), 'pendente — conferência manual');
  assert.equal(v('Rotas — Status'), 'pendente');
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
  assert.equal(v('Fontes indisponíveis ou parciais'), 'CAPAG');
  assert.equal(v('CAUC — Status'), 'ok');
  assert.equal(v('IBGE — População estimada (hab.)'), 65035);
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

test('Resumo: a coluna de % de transferencias correntes fica sempre vazia (pendente de definicao)', async () => {
  const { abas } = await montar();
  const resumo = aba(abas, 'Resumo');
  const i = cabecalho(resumo).findIndex((t) => t.startsWith('IBGE — % transferências correntes'));
  assert.ok(i >= 0);
  assert.ok(linhasDeDados(resumo).every((l) => l[i] === null));
});

test('Detalhes: uma linha por campo, com fonte, status, motivo, referencia, coleta e URL; sem valor quando nao ha status ok', async () => {
  const { abas } = await montar();
  const d = aba(abas, 'Detalhes');
  const linhas = linhasDeDados(d);
  const doMunicipio = (codigo) => linhas.filter((l) => celulaDe(d, l, 'Código IBGE').value === codigo);
  assert.equal(doMunicipio('2313302').length, 9, 'IBGE 2 + Siconfi 3 + CAPAG 1 + CAUC 1 + pendencias 2');
  assert.equal(doMunicipio('5101837').length, 9);
  assert.equal(doMunicipio('2312908').length, 7, 'Siconfi inteiro vira UMA linha "(fonte inteira)"');
  assert.equal(doMunicipio('3550308').length, 1);
  assert.equal(doMunicipio('2304400').length, 1);
  assert.equal(linhas.length, 27);

  const v = (l, t) => celulaDe(d, l, t)?.value ?? null;
  const campo = (codigo, rotulo) => doMunicipio(codigo).find((l) => v(l, 'Campo') === rotulo);

  const pop = campo('2313302', 'População estimada');
  assert.equal(v(pop, 'Valor'), 65035);
  assert.equal(v(pop, 'Unidade'), 'habitantes');
  assert.equal(v(pop, 'Status'), 'ok');
  assert.equal(v(pop, 'Referência'), '2026 (data de referência 01/07/2026)');
  assert.equal(v(pop, 'Coleta (UTC, ISO 8601)'), '2026-11-07T12:09:37.142Z');
  assert.equal(v(pop, 'URL de origem'), null, 'so URLs https entram; "http://" foi descartada');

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

test('Transferegov (manual): 3 linhas por municipio, tudo pendente, campos manuais VAZIOS e destacados, sem dados do CAUC', async () => {
  const { abas } = await montar();
  const a = aba(abas, 'Transferegov (manual)');
  const linhas = linhasDeDados(a);
  assert.equal(linhas.length, 5 * 3);
  const manuais = ['Valor informado manualmente', 'Fonte do dado manual (obrigatória se preencher)', 'Data da conferência', 'Responsável', 'Observações'];
  for (const l of linhas) {
    assert.equal(celulaDe(a, l, 'Status').value, 'pendente — conferência manual');
    for (const t of manuais) {
      const c = celulaDe(a, l, t);
      assert.ok(c, `${t}: a celula existe (destacada)`);
      assert.equal(c.value, null, `${t}: vazia`);
      assert.ok(c.backgroundColor, `${t}: destacada`);
    }
    assert.match(celulaDe(a, l, 'Motivo da pendência').value, /Nenhuma API ou arquivo aberto do Transferegov/);
    assert.match(celulaDe(a, l, 'Como conferir').value, /O CAUC não preenche esta lacuna/);
  }
  const campos = new Set(linhas.map((l) => celulaDe(a, l, 'Campo').value));
  assert.deepEqual([...campos].sort(), [
    'Irregularidades/inadimplências — datas (início e fim)',
    'Irregularidades/inadimplências — quantidade de ocorrências',
    'Irregularidades/inadimplências — situação',
  ]);
  // Nada do CAUC (nem de nenhuma outra fonte) invade esta aba.
  const texto = a.data.flat().filter(Boolean).map((c) => String(c.value)).join('\n');
  assert.ok(!/28 itens|Desabilitado|sem comprovação|data de validade/.test(texto));
});

test('Rotas (pendente): 2 linhas por municipio, tudo pendente e sem nenhum valor estimado', async () => {
  const { abas } = await montar();
  const a = aba(abas, 'Rotas (pendente)');
  const linhas = linhasDeDados(a);
  assert.equal(linhas.length, 5 * 2);
  for (const l of linhas) {
    assert.equal(celulaDe(a, l, 'Status').value, 'pendente');
    for (const t of ['Valor', 'Capital de destino', 'Provedor de rotas', 'Data do cálculo']) assert.equal(celulaDe(a, l, t), null, t);
    assert.match(celulaDe(a, l, 'Motivo da pendência').value, /Ainda não implementado/);
  }
  assert.deepEqual(
    [...new Set(linhas.map((l) => celulaDe(a, l, 'Campo').value))].sort(),
    ['Distância rodoviária até a capital do estado (km)', 'Duração do trajeto até a capital (minutos)']
  );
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
