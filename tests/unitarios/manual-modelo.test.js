// Testes do modelo e da validacao da conferencia manual do Transferegov (puros, sem disco e sem rede).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ESTADOS, ROTULOS_DOS_ESTADOS, LIMITES, validarEntrada, validarUrlHttps, limparTexto, dataIsoValida, diasEntre, dataLocalIso,
} from '../../src/app/manual-modelo.js';

const HOJE = '2026-11-07';
const validar = (entrada) => validarEntrada(entrada, { hojeIso: HOJE });
const camposComErro = (r) => (r.ok ? [] : r.erros.map((e) => e.campo));

const semOcorrencia = (extra = {}) => ({
  situacao: 'conferido_sem_ocorrencia', fonteConsultada: 'Transferegov > Consulta de inadimplência', dataConferencia: '2026-11-06', responsavel: 'Ana Souza', ...extra,
});
const comOcorrencia = (extra = {}) => ({
  situacao: 'conferido_com_ocorrencia', quantidadeOcorrencias: 2, fonteConsultada: 'Transferegov > Consulta de inadimplência', dataConferencia: '2026-11-06', responsavel: 'Ana Souza',
  ocorrencias: [
    { tipo: 'Lei de Transparência', descricao: 'Pendência de publicação', dataInicio: '2026-03-01', dataFim: null, situacaoDaOcorrencia: 'vigente' },
    { tipo: 'Precatórios', descricao: 'Regularizado', dataInicio: '2025-01-10', dataFim: '2025-06-30', situacaoDaOcorrencia: 'encerrada' },
  ], ...extra,
});
const naoConfirmado = (extra = {}) => ({
  situacao: 'nao_foi_possivel_confirmar', motivoNaoConfirmado: 'O sistema pediu login e eu não tenho acesso.', dataConferencia: '2026-11-06', responsavel: 'Ana Souza', ...extra,
});
const retirar = (extra = {}) => ({ situacao: 'nao_conferido', responsavel: 'Ana Souza', motivoDaAlteracao: 'Conferência feita no município errado.', ...extra });

// ------------------------------------------------------------------ estados
test('os quatro estados existem, com rotulos em portugues', () => {
  assert.deepEqual(Object.values(ESTADOS).sort(), ['conferido_com_ocorrencia', 'conferido_sem_ocorrencia', 'nao_conferido', 'nao_foi_possivel_confirmar']);
  assert.deepEqual(ROTULOS_DOS_ESTADOS, {
    nao_conferido: 'não conferido', conferido_sem_ocorrencia: 'conferido sem ocorrência',
    conferido_com_ocorrencia: 'conferido com ocorrência', nao_foi_possivel_confirmar: 'não foi possível confirmar',
  });
});

test('CAMPO VAZIO NAO VIRA "SEM IRREGULARIDADE": omitir a situacao e erro', () => {
  for (const entrada of [{}, { responsavel: 'Ana Souza', dataConferencia: '2026-11-06' }, { situacao: null }, { situacao: '' }, { situacao: undefined, fonteConsultada: 'x' }]) {
    const r = validar(entrada);
    assert.equal(r.ok, false, JSON.stringify(entrada));
    assert.ok(camposComErro(r).includes('situacao'));
    assert.match(r.erros.find((e) => e.campo === 'situacao').mensagem, /não significa "sem irregularidade"/);
  }
});

test('situacao desconhecida, com outro tipo ou com maiusculas e recusada', () => {
  for (const s of ['sem_irregularidade', 'CONFERIDO_SEM_OCORRENCIA', 'ok', 1, true, [], {}]) {
    assert.ok(camposComErro(validar(semOcorrencia({ situacao: s }))).includes('situacao'), String(s));
  }
});

// ------------------------------------------------------- conferido sem ocorrencia
test('conferido sem ocorrencia: grava quantidade 0 SOMENTE por essa confirmacao explicita', () => {
  const r = validar(semOcorrencia());
  assert.equal(r.ok, true);
  assert.equal(r.valor.acao, 'registrar');
  assert.equal(r.valor.dados.quantidadeOcorrencias, 0);
  assert.deepEqual(r.valor.dados.ocorrencias, []);
  assert.equal(r.valor.dados.situacao, 'conferido_sem_ocorrencia');
  assert.equal(validar(semOcorrencia({ quantidadeOcorrencias: 0 })).valor.dados.quantidadeOcorrencias, 0);
});

test('conferido sem ocorrencia exige fonte, data da conferencia e responsavel', () => {
  for (const campo of ['fonteConsultada', 'dataConferencia', 'responsavel']) {
    const e = semOcorrencia();
    delete e[campo];
    assert.ok(camposComErro(validar(e)).includes(campo), `sem ${campo}`);
    assert.ok(camposComErro(validar({ ...e, [campo]: '   ' })).includes(campo), `${campo} so com espacos`);
  }
});

test('conferido sem ocorrencia proibe quantidade diferente de 0, lista de ocorrencias e motivo de nao confirmar', () => {
  assert.ok(camposComErro(validar(semOcorrencia({ quantidadeOcorrencias: 1 }))).includes('quantidadeOcorrencias'));
  assert.ok(camposComErro(validar(semOcorrencia({ ocorrencias: [{ tipo: 'x' }] }))).includes('ocorrencias'));
  assert.ok(camposComErro(validar(semOcorrencia({ motivoNaoConfirmado: 'qualquer coisa' }))).includes('motivoNaoConfirmado'));
});

// ------------------------------------------------------- conferido com ocorrencia
test('conferido com ocorrencia: quantidade e lista estruturada', () => {
  const r = validar(comOcorrencia());
  assert.equal(r.ok, true);
  assert.equal(r.valor.dados.quantidadeOcorrencias, 2);
  assert.equal(r.valor.dados.ocorrencias.length, 2);
  assert.deepEqual(r.valor.dados.ocorrencias[0], { tipo: 'Lei de Transparência', descricao: 'Pendência de publicação', dataInicio: '2026-03-01', dataFim: null, situacaoDaOcorrencia: 'vigente' });
  assert.deepEqual(r.avisos, []);
});

test('conferido com ocorrencia: so a quantidade, ou so a lista, ja basta; nenhum dos dois, nao', () => {
  assert.equal(validar(comOcorrencia({ ocorrencias: [] })).ok, true, 'so a quantidade (>= 1)');
  const soLista = validar(comOcorrencia({ quantidadeOcorrencias: undefined }));
  assert.equal(soLista.ok, true, 'so a lista');
  assert.equal(soLista.valor.dados.quantidadeOcorrencias, null, 'quantidade desconhecida continua desconhecida (nao vira 0)');
  const nenhum = validar(comOcorrencia({ quantidadeOcorrencias: undefined, ocorrencias: [] }));
  assert.equal(nenhum.ok, false);
  assert.ok(camposComErro(nenhum).includes('quantidadeOcorrencias'));
});

test('conferido com ocorrencia: quantidade 0 e contradicao', () => {
  assert.ok(camposComErro(validar(comOcorrencia({ quantidadeOcorrencias: 0 }))).includes('quantidadeOcorrencias'));
});

test('conferido com ocorrencia: quantidade diferente do numero de itens listados gera AVISO, nao erro', () => {
  const r = validar(comOcorrencia({ quantidadeOcorrencias: 5 }));
  assert.equal(r.ok, true);
  assert.equal(r.avisos.length, 1);
  assert.match(r.avisos[0], /quantidade informada \(5\).*\(2\)/);
});

test('conferido com ocorrencia exige fonte, data e responsavel', () => {
  for (const campo of ['fonteConsultada', 'dataConferencia', 'responsavel']) {
    const e = comOcorrencia();
    delete e[campo];
    assert.ok(camposComErro(validar(e)).includes(campo), campo);
  }
});

test('ocorrencia: precisa de tipo ou descricao; datas reais; fim nao antes do inicio; situacao valida', () => {
  const com = (oc) => validar(comOcorrencia({ ocorrencias: [oc], quantidadeOcorrencias: 1 }));
  assert.ok(camposComErro(com({})).includes('ocorrencias[0]'));
  assert.ok(camposComErro(com({ tipo: '  ', descricao: '' })).includes('ocorrencias[0]'));
  assert.equal(com({ tipo: 'x' }).ok, true);
  assert.equal(com({ descricao: 'so descricao' }).ok, true);
  assert.ok(camposComErro(com({ tipo: 'x', dataInicio: '2026-02-30' })).includes('ocorrencias[0].dataInicio'));
  assert.ok(camposComErro(com({ tipo: 'x', dataInicio: '10/03/2026' })).includes('ocorrencias[0].dataInicio'));
  assert.ok(camposComErro(com({ tipo: 'x', dataInicio: '1989-12-31' })).includes('ocorrencias[0].dataInicio'), 'antes de 1990');
  assert.ok(camposComErro(com({ tipo: 'x', dataInicio: '2030-01-01' })).includes('ocorrencias[0].dataInicio'), 'longe demais no futuro');
  assert.ok(camposComErro(com({ tipo: 'x', dataInicio: '2026-05-01', dataFim: '2026-04-30' })).includes('ocorrencias[0].dataFim'));
  assert.equal(com({ tipo: 'x', dataInicio: '2026-05-01', dataFim: '2026-05-01' }).ok, true);
  assert.ok(camposComErro(com({ tipo: 'x', situacaoDaOcorrencia: 'resolvida' })).includes('ocorrencias[0].situacaoDaOcorrencia'));
  assert.equal(com({ tipo: 'x' }).valor.dados.ocorrencias[0].situacaoDaOcorrencia, 'desconhecida', 'padrao: desconhecida');
  assert.ok(camposComErro(com({ tipo: 'x', extra: 1 })).includes('ocorrencias[0].extra'));
  assert.ok(camposComErro(validar(comOcorrencia({ ocorrencias: ['texto'] }))).includes('ocorrencias[0]'));
  assert.ok(camposComErro(validar(comOcorrencia({ ocorrencias: 'nao-e-lista' }))).includes('ocorrencias'));
});

test('ocorrencia vigente com data de fim gera aviso', () => {
  const r = validar(comOcorrencia({ ocorrencias: [{ tipo: 'x', dataInicio: '2026-01-01', dataFim: '2026-02-01', situacaoDaOcorrencia: 'vigente' }], quantidadeOcorrencias: 1 }));
  assert.equal(r.ok, true);
  assert.match(r.avisos[0], /vigente mas tem data de fim/);
});

test('no maximo 50 ocorrencias', () => {
  const lista = (n) => Array.from({ length: n }, (_, i) => ({ tipo: `T${i}` }));
  assert.equal(validar(comOcorrencia({ ocorrencias: lista(50), quantidadeOcorrencias: 50 })).ok, true);
  assert.ok(camposComErro(validar(comOcorrencia({ ocorrencias: lista(51) }))).includes('ocorrencias'));
});

// ------------------------------------------------- nao foi possivel confirmar
test('nao foi possivel confirmar: exige motivo, data e responsavel; proibe quantidade e ocorrencias', () => {
  const r = validar(naoConfirmado());
  assert.equal(r.ok, true);
  assert.equal(r.valor.dados.quantidadeOcorrencias, null);
  assert.deepEqual(r.valor.dados.ocorrencias, []);
  assert.match(r.valor.dados.motivoNaoConfirmado, /pediu login/);
  for (const campo of ['motivoNaoConfirmado', 'dataConferencia', 'responsavel']) {
    const e = naoConfirmado();
    delete e[campo];
    assert.ok(camposComErro(validar(e)).includes(campo), campo);
  }
  assert.ok(camposComErro(validar(naoConfirmado({ quantidadeOcorrencias: 0 }))).includes('quantidadeOcorrencias'));
  assert.ok(camposComErro(validar(naoConfirmado({ quantidadeOcorrencias: 3 }))).includes('quantidadeOcorrencias'));
  assert.ok(camposComErro(validar(naoConfirmado({ ocorrencias: [{ tipo: 'x' }] }))).includes('ocorrencias'));
  assert.equal(validar(naoConfirmado({ fonteConsultada: 'Transferegov (tela de login)' })).ok, true, 'fonte e opcional aqui');
});

// ---------------------------------------------------- retirar (voltar a nao conferido)
test('retirar a conferencia: exige responsavel e motivo e nao aceita nenhum dado de conferencia', () => {
  const r = validar(retirar());
  assert.equal(r.ok, true);
  assert.equal(r.valor.acao, 'retirar');
  assert.equal(r.valor.dados, null);
  assert.equal(r.valor.responsavel, 'Ana Souza');
  assert.match(r.valor.motivoDaAlteracao, /município errado/);
  assert.ok(camposComErro(validar({ situacao: 'nao_conferido' })).includes('responsavel'));
  assert.ok(camposComErro(validar({ situacao: 'nao_conferido', responsavel: 'Ana Souza' })).includes('motivoDaAlteracao'));
  for (const extra of [{ quantidadeOcorrencias: 0 }, { fonteConsultada: 'x' }, { dataConferencia: '2026-11-06' }, { observacoes: 'x' }, { ocorrencias: [{ tipo: 'x' }] }, { urlDaFonte: 'https://a.gov.br' }, { motivoNaoConfirmado: 'x' }]) {
    assert.equal(validar(retirar(extra)).ok, false, JSON.stringify(extra));
  }
});

test('o motivo da alteracao so existe ao retirar', () => {
  assert.ok(camposComErro(validar(semOcorrencia({ motivoDaAlteracao: 'x ok' }))).includes('motivoDaAlteracao'));
});

// ------------------------------------------------------------------- datas
test('data da conferencia: real, no formato AAAA-MM-DD e nunca no futuro', () => {
  for (const d of ['2026-02-30', '2026-13-01', '06/11/2026', '2026-1-1', '20261106', 'ontem', 20261106, true, '2026-11-08', '2999-01-01']) {
    assert.ok(camposComErro(validar(semOcorrencia({ dataConferencia: d }))).includes('dataConferencia'), String(d));
  }
  assert.equal(validar(semOcorrencia({ dataConferencia: HOJE })).ok, true, 'hoje vale');
  assert.equal(validar(semOcorrencia({ dataConferencia: '2020-02-29' })).ok, true, 'ano bissexto');
  assert.ok(camposComErro(validar(semOcorrencia({ dataConferencia: '2021-02-29' }))).includes('dataConferencia'), 'nao bissexto');
});

test('auxiliares de data', () => {
  assert.equal(dataIsoValida('2026-11-07'), true);
  assert.equal(dataIsoValida('2026-11-31'), false);
  assert.equal(diasEntre('2026-10-08', '2026-11-07'), 30);
  assert.equal(diasEntre('2026-11-07', '2026-11-07'), 0);
  assert.equal(diasEntre('2025-11-07', '2026-11-07'), 365);
  assert.match(dataLocalIso(new Date(2026, 10, 7)), /^2026-11-07$/);
  assert.equal(LIMITES.diasParaConferenciaAntiga, 30);
});

// ------------------------------------------------------------ esquema estrito
test('esquema estrito: campos desconhecidos, __proto__ e constructor sao recusados', () => {
  assert.ok(camposComErro(validar(semOcorrencia({ extra: 1 }))).includes('extra'));
  const proto = JSON.parse('{"situacao":"conferido_sem_ocorrencia","fonteConsultada":"Fonte X","dataConferencia":"2026-11-06","responsavel":"Ana Souza","__proto__":{"admin":true}}');
  assert.ok(camposComErro(validar(proto)).includes('__proto__'));
  assert.ok(camposComErro(validar(semOcorrencia({ constructor: 'x' }))).includes('constructor'));
  assert.equal({}.admin, undefined, 'o prototipo global nao foi poluido');
});

test('entrada que nao e objeto e recusada', () => {
  for (const e of [null, undefined, 'texto', 42, true, [], [1, 2]]) assert.equal(validar(e).ok, false, String(e));
});

test('tipos nao sao convertidos em silencio', () => {
  assert.ok(camposComErro(validar(semOcorrencia({ responsavel: 12345 }))).includes('responsavel'));
  assert.ok(camposComErro(validar(semOcorrencia({ fonteConsultada: ['a'] }))).includes('fonteConsultada'));
  assert.ok(camposComErro(validar(comOcorrencia({ quantidadeOcorrencias: '2' }))).includes('quantidadeOcorrencias'));
  assert.ok(camposComErro(validar(comOcorrencia({ quantidadeOcorrencias: 2.5 }))).includes('quantidadeOcorrencias'));
  assert.ok(camposComErro(validar(comOcorrencia({ quantidadeOcorrencias: -1 }))).includes('quantidadeOcorrencias'));
  assert.ok(camposComErro(validar(comOcorrencia({ quantidadeOcorrencias: 10_000 }))).includes('quantidadeOcorrencias'));
  assert.ok(camposComErro(validar(comOcorrencia({ quantidadeOcorrencias: NaN }))).includes('quantidadeOcorrencias'));
  assert.ok(camposComErro(validar(semOcorrencia({ observacoes: { a: 1 } }))).includes('observacoes'));
});

// ------------------------------------------------------------------ tamanhos
test('tamanhos minimos e maximos', () => {
  assert.ok(camposComErro(validar(semOcorrencia({ responsavel: 'A' }))).includes('responsavel'));
  assert.equal(validar(semOcorrencia({ responsavel: 'Al' })).ok, true);
  assert.equal(validar(semOcorrencia({ responsavel: 'x'.repeat(80) })).ok, true);
  assert.ok(camposComErro(validar(semOcorrencia({ responsavel: 'x'.repeat(81) }))).includes('responsavel'));
  assert.ok(camposComErro(validar(semOcorrencia({ fonteConsultada: 'ab' }))).includes('fonteConsultada'));
  assert.ok(camposComErro(validar(semOcorrencia({ fonteConsultada: 'x'.repeat(201) }))).includes('fonteConsultada'));
  assert.ok(camposComErro(validar(semOcorrencia({ observacoes: 'x'.repeat(2001) }))).includes('observacoes'));
  assert.equal(validar(semOcorrencia({ observacoes: 'x'.repeat(2000) })).ok, true);
  assert.ok(camposComErro(validar(comOcorrencia({ ocorrencias: [{ tipo: 'x'.repeat(81) }], quantidadeOcorrencias: 1 }))).includes('ocorrencias[0].tipo'));
  assert.ok(camposComErro(validar(comOcorrencia({ ocorrencias: [{ descricao: 'x'.repeat(1001) }], quantidadeOcorrencias: 1 }))).includes('ocorrencias[0].descricao'));
  assert.ok(camposComErro(validar(naoConfirmado({ motivoNaoConfirmado: 'ab' }))).includes('motivoNaoConfirmado'));
  assert.ok(camposComErro(validar(naoConfirmado({ motivoNaoConfirmado: 'x'.repeat(501) }))).includes('motivoNaoConfirmado'));
});

// ------------------------------------------------------------------ normalizacao
test('normalizacao de texto: NFC, controle removido, linha unica sem quebras e espacos repetidos', () => {
  assert.equal(limparTexto('Tauá'), 'Tauá');
  assert.equal(limparTexto('Tauá'.normalize('NFD')), 'Tauá'.normalize('NFC'));
  assert.equal(limparTexto('a\u0000b\u0007c\u001bd'), 'abcd');
  assert.equal(limparTexto('  um   dois\n\ttrês  '), 'um dois três');
  assert.equal(limparTexto('linha 1\r\nlinha 2', { multilinha: true }), 'linha 1\nlinha 2');
  assert.equal(limparTexto('a\n\n\n\n\nb', { multilinha: true }), 'a\n\nb');
  assert.equal(limparTexto('a\u202Eb\u200Bc'), 'abc', 'controles de direcao e largura zero removidos');
  const r = validar(semOcorrencia({ responsavel: '  Ana\n  Souza\u0000 ', observacoes: 'linha 1\r\nlinha 2\u0007' }));
  assert.equal(r.valor.dados.responsavel, 'Ana Souza');
  assert.equal(r.valor.dados.observacoes, 'linha 1\nlinha 2');
});

test('textos perigosos sao aceitos como TEXTO (a protecao esta na saida: tela e Excel)', () => {
  const r = validar(semOcorrencia({ observacoes: '<img src=x onerror=alert(1)> =HYPERLINK("http://x") @SUM(1) +1 -1' }));
  assert.equal(r.ok, true);
  assert.equal(r.valor.dados.observacoes, '<img src=x onerror=alert(1)> =HYPERLINK("http://x") @SUM(1) +1 -1');
});

// ------------------------------------------------------------------------- URL
test('URL: so https, com dominio, sem usuario e senha, sem espacos, ate 500 caracteres', () => {
  assert.equal(validarUrlHttps('https://www.gov.br/transferegov/pt-br'), 'https://www.gov.br/transferegov/pt-br');
  assert.equal(validarUrlHttps('https://exemplo.gov.br'), 'https://exemplo.gov.br/', 'normalizada pelo URL()');
  for (const ruim of ['http://exemplo.gov.br', 'javascript:alert(1)', 'data:text/html,<b>x</b>', 'file:///C:/x', 'ftp://a.gov.br', '//exemplo.gov.br',
    'https://usuario:senha@exemplo.gov.br', 'https://usuario@exemplo.gov.br', 'https://localhost', 'https://', 'exemplo.gov.br', 'https://a b.gov.br',
    'https://exemplo.gov.br/\nx', `https://exemplo.gov.br/${'a'.repeat(500)}`, '', null, undefined, 42, {}]) {
    assert.equal(validarUrlHttps(ruim), null, String(ruim).slice(0, 40));
  }
  assert.ok(camposComErro(validar(semOcorrencia({ urlDaFonte: 'http://exemplo.gov.br' }))).includes('urlDaFonte'));
  assert.ok(camposComErro(validar(semOcorrencia({ urlDaFonte: 'javascript:alert(1)' }))).includes('urlDaFonte'));
  assert.equal(validar(semOcorrencia({ urlDaFonte: 'https://www.gov.br/transferegov' })).valor.dados.urlDaFonte, 'https://www.gov.br/transferegov');
  assert.equal(validar(semOcorrencia({ urlDaFonte: '' })).valor.dados.urlDaFonte, null);
});

// -------------------------------------------------------- idempotencia (releitura)
test('os dados validados sao um ponto fixo: validar de novo o que foi gravado nao muda nada', () => {
  for (const entrada of [semOcorrencia({ urlDaFonte: 'https://www.gov.br/transferegov', observacoes: 'obs' }), comOcorrencia(), comOcorrencia({ quantidadeOcorrencias: undefined }), naoConfirmado()]) {
    const primeira = validar(entrada);
    assert.equal(primeira.ok, true);
    const segunda = validarEntrada(primeira.valor.dados, { hojeIso: '9999-12-31', anoMaximoDeOcorrencia: 9999 });
    assert.equal(segunda.ok, true, JSON.stringify(segunda.erros));
    assert.deepEqual(segunda.valor.dados, primeira.valor.dados);
  }
});

// ------------------------------------------- avisos de dados pessoais (Fase 1)
test('os avisos de dados pessoais so orientam: o validador NAO bloqueia nem altera texto livre que pareca dado pessoal', () => {
  const observacoes = 'Contato informado pela prefeitura: (88) 3437-0000, gabinete@exemplo.gov.br';
  const descricao = 'Pendência citada no ofício 12/2026';
  const r = validar(comOcorrencia({ observacoes, ocorrencias: [{ tipo: 'Lei de Transparência', descricao, dataInicio: '2026-03-01', dataFim: null, situacaoDaOcorrencia: 'vigente' }], quantidadeOcorrencias: 1 }));
  assert.equal(r.ok, true, JSON.stringify(r.erros));
  assert.equal(r.valor.dados.observacoes, observacoes);
  assert.equal(r.valor.dados.ocorrencias[0].descricao, descricao);
  const retirada = validar(retirar({ motivoDaAlteracao: 'Pedido de Maria (maria@exemplo.gov.br): município errado.' }));
  assert.equal(retirada.ok, true);
  assert.equal(retirada.valor.motivoDaAlteracao, 'Pedido de Maria (maria@exemplo.gov.br): município errado.');
});
