// Testes do servico da conferencia manual (regras da API, sem HTTP e sem rede).
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { criarArmazenamento } from '../../src/app/manual-armazenamento.js';
import {
  criarServicoManual, ErroManual, resumoDe, revisaoVigente,
  MAXIMO_DE_CODIGOS_POR_CONSULTA, pastaDosDadosManuais, PASTA_PADRAO_DOS_DADOS,
} from '../../src/app/manual-servico.js';

const pastas = [];
afterEach(async () => { for (const p of pastas.splice(0)) await rm(p, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

const MUNICIPIOS = {
  itens: [
    { codigoIbge: '2313302', nome: 'Tauá', uf: 'CE' },
    { codigoIbge: '2312908', nome: 'Sobral', uf: 'CE' },
    { codigoIbge: '5300108', nome: 'Brasília', uf: 'DF' },
  ],
};

async function criar({ hoje = '2026-11-07', obterMunicipios = async () => MUNICIPIOS } = {}) {
  const pasta = await mkdtemp(path.join(tmpdir(), 'manual-servico-'));
  pastas.push(pasta);
  const armazenamento = criarArmazenamento({ pasta, esperar: async () => {} });
  const servico = criarServicoManual({
    armazenamento, obterMunicipios, semPrefeitura: { 5300108: 'Brasília' }, hoje: () => hoje,
  });
  return { pasta, armazenamento, servico };
}

const dados = (extra = {}) => ({
  situacao: 'conferido_sem_ocorrencia', fonteConsultada: 'Transferegov > Consulta', dataConferencia: '2026-11-06', responsavel: 'Ana Souza', ...extra,
});
const comOcorrencia = () => dados({
  situacao: 'conferido_com_ocorrencia', quantidadeOcorrencias: 2,
  ocorrencias: [{ tipo: 'Prestação de contas', descricao: 'Pendente', dataInicio: '2026-01-10', situacaoDaOcorrencia: 'vigente' }],
});
const erroDe = async (promessa) => promessa.then(() => null, (e) => e);

test('sem registro: "não conferido", versão 0, histórico vazio — nunca "sem ocorrência"', async () => {
  const { servico } = await criar();
  const r = await servico.obter('2313302');
  assert.equal(r.situacao, 'nao_conferido');
  assert.equal(r.rotulo, 'não conferido');
  assert.equal(r.versao, 0);
  assert.equal(r.atual, null);
  assert.deepEqual(r.historico, []);
  assert.equal(r.resumo.quantidadeOcorrencias, null);
  assert.equal(r.resumo.conferenciaAntiga, false);
});

test('registrar "conferido sem ocorrência" grava quantidade 0 só por confirmação explícita', async () => {
  const { servico } = await criar();
  const { registro, avisos } = await servico.salvar('2313302', { versaoEsperada: 0, dados: dados() });
  assert.equal(registro.situacao, 'conferido_sem_ocorrencia');
  assert.equal(registro.atual.quantidadeOcorrencias, 0);
  assert.equal(registro.versao, 1);
  assert.ok(Array.isArray(avisos));
});

test('os quatro estados são gravados e lidos de volta', async () => {
  const { servico } = await criar();
  let v = 0;
  const passos = [
    ['conferido_sem_ocorrencia', dados()],
    ['conferido_com_ocorrencia', comOcorrencia()],
    ['nao_foi_possivel_confirmar', { situacao: 'nao_foi_possivel_confirmar', motivoNaoConfirmado: 'Site fora do ar', dataConferencia: '2026-11-07', responsavel: 'Ana Souza' }],
    ['nao_conferido', { situacao: 'nao_conferido', responsavel: 'Ana Souza', motivoDaAlteracao: 'Engano de município' }],
  ];
  for (const [esperado, d] of passos) {
    const { registro } = await servico.salvar('2313302', { versaoEsperada: v, dados: d });
    assert.equal(registro.situacao, esperado);
    v = registro.versao;
  }
  const final = await servico.obter('2313302');
  assert.equal(final.totalDeRevisoes, 4);
  assert.equal(final.atual, null, 'depois de retirar, a conferência vigente some, mas o histórico fica');
  assert.deepEqual(final.historico.map((h) => h.acao), ['retirar', 'registrar', 'registrar', 'registrar']);
});

test('não foi possível confirmar guarda quantidade nula (nunca zero)', async () => {
  const { servico } = await criar();
  const { registro } = await servico.salvar('2313302', { versaoEsperada: 0, dados: { situacao: 'nao_foi_possivel_confirmar', motivoNaoConfirmado: 'Sem acesso', dataConferencia: '2026-11-07', responsavel: 'Ana Souza' } });
  assert.equal(registro.atual.quantidadeOcorrencias, null);
});

test('validação: dados inválidos → 422 com a lista de erros e nada é gravado', async () => {
  const { servico } = await criar();
  const e = await erroDe(servico.salvar('2313302', { versaoEsperada: 0, dados: dados({ responsavel: '' }) }));
  assert.ok(e instanceof ErroManual);
  assert.equal(e.status, 422);
  assert.ok(e.extra.erros.some((x) => x.campo === 'responsavel'));
  assert.equal((await servico.obter('2313302')).versao, 0);
});

test('validação: data futura e "sem ocorrência" com lista de ocorrências são recusados', async () => {
  const { servico } = await criar();
  const futura = await erroDe(servico.salvar('2313302', { versaoEsperada: 0, dados: dados({ dataConferencia: '2026-11-08' }) }));
  assert.equal(futura.status, 422);
  const incoerente = await erroDe(servico.salvar('2313302', { versaoEsperada: 0, dados: dados({ ocorrencias: [{ tipo: 'x', descricao: 'y' }] }) }));
  assert.equal(incoerente.status, 422);
});

test('corpo malformado → 400', async () => {
  const { servico } = await criar();
  for (const corpo of [null, [], 'texto', 5]) {
    assert.equal((await erroDe(servico.salvar('2313302', corpo))).status, 400);
  }
  assert.equal((await erroDe(servico.salvar('2313302', { dados: dados() }))).status, 400, 'sem versaoEsperada');
  assert.equal((await erroDe(servico.salvar('2313302', { versaoEsperada: '0', dados: dados() }))).status, 400, 'versão como texto');
  assert.equal((await erroDe(servico.salvar('2313302', { versaoEsperada: -1, dados: dados() }))).status, 400);
  assert.equal((await erroDe(servico.salvar('2313302', { versaoEsperada: 0, dados: dados(), extra: 1 }))).status, 400, 'campo desconhecido');
});

test('código inválido → 400; inexistente → 404; unidade sem prefeitura → 400', async () => {
  const { servico } = await criar();
  for (const c of ['abc', '123', '23133021', '', '2313302 ', '../x']) {
    assert.equal((await erroDe(servico.obter(c))).status, 400, `código ${JSON.stringify(c)}`);
  }
  assert.equal((await erroDe(servico.obter('1111111'))).status, 404);
  const sem = await erroDe(servico.salvar('5300108', { versaoEsperada: 0, dados: dados() }));
  assert.equal(sem.status, 400);
  assert.match(sem.message, /sem prefeitura/);
});

test('lista de municípios indisponível → 503', async () => {
  const { servico } = await criar({ obterMunicipios: async () => { throw new Error('IBGE fora do ar'); } });
  const e = await erroDe(servico.obter('2313302'));
  assert.equal(e.status, 503);
});

test('conflito de versão → 409 com a versão atual e o registro atual (sem sobrescrever)', async () => {
  const { servico } = await criar();
  await servico.salvar('2313302', { versaoEsperada: 0, dados: dados({ responsavel: 'Ana Souza' }) });
  const e = await erroDe(servico.salvar('2313302', { versaoEsperada: 0, dados: dados({ responsavel: 'Bruno Lima' }) }));
  assert.equal(e.status, 409);
  assert.equal(e.extra.versaoAtual, 1);
  assert.equal(e.extra.registroAtual.atual.responsavel, 'Ana Souza');
  assert.equal((await servico.obter('2313302')).totalDeRevisoes, 1);
});

test('duas gravações simultâneas com a mesma versão: uma vence, a outra recebe 409', async () => {
  const { servico } = await criar();
  const resultados = await Promise.allSettled([
    servico.salvar('2313302', { versaoEsperada: 0, dados: dados({ responsavel: 'Ana Souza' }) }),
    servico.salvar('2313302', { versaoEsperada: 0, dados: dados({ responsavel: 'Bruno Lima' }) }),
  ]);
  assert.equal(resultados.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(resultados.find((r) => r.status === 'rejected').reason.status, 409);
});

test('conferência antiga: só aviso visual (> 30 dias), sem alterar o estado', async () => {
  const { servico } = await criar({ hoje: '2026-11-07' });
  await servico.salvar('2313302', { versaoEsperada: 0, dados: dados({ dataConferencia: '2026-10-08' }) }); // 30 dias
  await servico.salvar('2312908', { versaoEsperada: 0, dados: dados({ dataConferencia: '2026-10-07' }) }); // 31 dias
  const { resumos } = await servico.resumos(['2313302', '2312908']);
  assert.equal(resumos['2313302'].diasDesdeConferencia, 30);
  assert.equal(resumos['2313302'].conferenciaAntiga, false);
  assert.equal(resumos['2312908'].diasDesdeConferencia, 31);
  assert.equal(resumos['2312908'].conferenciaAntiga, true);
  assert.equal(resumos['2312908'].situacao, 'conferido_sem_ocorrencia', 'o estado não muda por ser antigo');
  assert.equal(resumos['2312908'].quantidadeOcorrencias, 0);
});

test('conferência antiga também não altera o estado "com ocorrência" nem "não foi possível confirmar"', () => {
  const registro = (d) => ({ versao: 1, historico: [{ versao: 1, registradoEm: '2026-01-01T00:00:00.000Z', acao: 'registrar', dados: d }] });
  const a = resumoDe(registro({ situacao: 'conferido_com_ocorrencia', quantidadeOcorrencias: 1, dataConferencia: '2026-01-01', responsavel: 'x' }), '2026-11-07');
  const b = resumoDe(registro({ situacao: 'nao_foi_possivel_confirmar', quantidadeOcorrencias: null, dataConferencia: '2026-01-01', responsavel: 'x' }), '2026-11-07');
  assert.equal(a.conferenciaAntiga, true);
  assert.equal(a.situacao, 'conferido_com_ocorrencia');
  assert.equal(b.conferenciaAntiga, true);
  assert.equal(b.situacao, 'nao_foi_possivel_confirmar');
  assert.equal(b.quantidadeOcorrencias, null);
});

test('resumos: formato, limite e códigos repetidos', async () => {
  const { servico } = await criar();
  assert.equal((await erroDe(servico.resumos([]))).status, 400);
  assert.equal((await erroDe(servico.resumos('2313302'))).status, 400);
  assert.equal((await erroDe(servico.resumos(['2313302', 'x']))).status, 400);
  const muitos = Array.from({ length: MAXIMO_DE_CODIGOS_POR_CONSULTA + 1 }, (_, i) => String(1000000 + i));
  assert.equal((await erroDe(servico.resumos(muitos))).status, 400);
  const { resumos } = await servico.resumos(['2313302', '2313302']);
  assert.deepEqual(Object.keys(resumos), ['2313302']);
  assert.equal(resumos['2313302'].situacao, 'nao_conferido');
});

test('retirar conferência volta a "não conferido" mas preserva o histórico', async () => {
  const { servico } = await criar();
  await servico.salvar('2313302', { versaoEsperada: 0, dados: dados() });
  await servico.salvar('2313302', { versaoEsperada: 1, dados: { situacao: 'nao_conferido', responsavel: 'Ana Souza', motivoDaAlteracao: 'Município errado' } });
  const r = await servico.obter('2313302');
  assert.equal(r.situacao, 'nao_conferido');
  assert.equal(r.totalDeRevisoes, 2);
  assert.equal(r.historico[1].dados.situacao, 'conferido_sem_ocorrencia');
  assert.equal(revisaoVigente({ versao: 2, historico: r.historico.slice().reverse() }), null);
  const sem = await erroDe(servico.salvar('2313302', { versaoEsperada: 2, dados: { situacao: 'nao_conferido', responsavel: 'Ana Souza' } }));
  assert.equal(sem.status, 422, 'retirar exige o motivo');
});

test('atuaisParaExportacao devolve só os municípios com conferência vigente', async () => {
  const { servico } = await criar();
  await servico.salvar('2313302', { versaoEsperada: 0, dados: comOcorrencia() });
  await servico.salvar('2312908', { versaoEsperada: 0, dados: dados() });
  await servico.salvar('2312908', { versaoEsperada: 1, dados: { situacao: 'nao_conferido', responsavel: 'Ana Souza', motivoDaAlteracao: 'Engano' } });
  const atuais = await servico.atuaisParaExportacao(['2313302', '2312908', '2300000']);
  assert.deepEqual(Object.keys(atuais), ['2313302']);
  assert.equal(atuais['2313302'].situacao, 'conferido_com_ocorrencia');
  assert.equal(atuais['2313302'].dados.ocorrencias.length, 1);
});

test('armazenamento bloqueado: leitura e gravação falham (503) e a exportação não finge "não conferido"', async () => {
  const { pasta, servico } = await criar();
  const { writeFile, mkdir } = await import('node:fs/promises');
  await mkdir(pasta, { recursive: true });
  await writeFile(path.join(pasta, 'transferegov-manual.json'), '{ isto não é JSON');
  const e1 = await erroDe(servico.obter('2313302'));
  assert.equal(e1.status, 503);
  const e2 = await erroDe(servico.salvar('2313302', { versaoEsperada: 0, dados: dados() }));
  assert.equal(e2.status, 503);
  const e3 = await erroDe(servico.atuaisParaExportacao(['2313302']));
  assert.equal(e3.status, 503);
  assert.match(e3.message, /exportação não foi gerada/);
  const estado = await servico.estado();
  assert.equal(estado.estado, 'bloqueado');
  // o arquivo corrompido não foi sobrescrito
  const { readFile } = await import('node:fs/promises');
  assert.equal(await readFile(path.join(pasta, 'transferegov-manual.json'), 'utf8'), '{ isto não é JSON');
});

test('estado expõe limites e rótulos para a interface', async () => {
  const { servico } = await criar();
  const e = await servico.estado();
  assert.equal(e.estado, 'pronto');
  assert.equal(e.limiteDeDiasParaConferenciaAntiga, 30);
  assert.equal(e.rotulos.conferido_sem_ocorrencia, 'conferido sem ocorrência');
  assert.equal(e.limites.diasParaConferenciaAntiga, 30);
});

test('pasta dos dados: DADOS_DIR só vale se for caminho absoluto; padrão é dados/ do projeto', () => {
  const antes = process.env.DADOS_DIR;
  try {
    delete process.env.DADOS_DIR;
    assert.equal(pastaDosDadosManuais(), PASTA_PADRAO_DOS_DADOS);
    assert.ok(PASTA_PADRAO_DOS_DADOS.endsWith('dados'));
    process.env.DADOS_DIR = 'relativo/dados';
    assert.equal(pastaDosDadosManuais(), PASTA_PADRAO_DOS_DADOS);
    process.env.DADOS_DIR = path.join(tmpdir(), 'x-dados');
    assert.equal(pastaDosDadosManuais(), path.join(tmpdir(), 'x-dados'));
  } finally {
    if (antes === undefined) delete process.env.DADOS_DIR; else process.env.DADOS_DIR = antes;
  }
});

test('texto malicioso (HTML, fórmula) é guardado como texto e devolvido sem alteração de significado', async () => {
  const { servico } = await criar();
  const { registro } = await servico.salvar('2313302', { versaoEsperada: 0, dados: dados({ observacoes: '<img src=x onerror=alert(1)> =HYPERLINK("http://x")' }) });
  assert.equal(registro.atual.observacoes, '<img src=x onerror=alert(1)> =HYPERLINK("http://x")');
});

test('o serviço não importa conectores nem faz requisições de rede', async () => {
  const { readFile } = await import('node:fs/promises');
  for (const arquivo of ['manual-servico.js', 'manual-armazenamento.js', 'manual-modelo.js']) {
    const fonte = await readFile(new URL(`../../src/app/${arquivo}`, import.meta.url), 'utf8');
    assert.doesNotMatch(fonte, /connectors|fetch\(|node:https?|node:net|node:dns|transferegov\.gov|api\.transferegov/i, arquivo);
  }
});

// ------------------------------------------- limite de 1.000 revisoes (Fase 4, so o aviso)
test('limite de revisões: o serviço devolve 422 com código próprio e mensagem clara (registrar ou retirar)', async () => {
  const { ErroDeLimiteDeRevisoes } = await import('../../src/app/manual-armazenamento.js');
  const tentativas = [];
  const armazenamento = {
    salvar: async (codigo, valor, versao) => { tentativas.push({ codigo, acao: valor.acao, versao }); throw new ErroDeLimiteDeRevisoes(1000); },
    obterRegistro: async () => { throw new Error('não deveria ler o registro depois do bloqueio'); },
  };
  const servico = criarServicoManual({ armazenamento, obterMunicipios: async () => MUNICIPIOS, hoje: () => '2026-11-07' });
  for (const corpo of [
    { versaoEsperada: 1000, dados: dados() },
    { versaoEsperada: 1000, dados: { situacao: 'nao_conferido', responsavel: 'Ana Souza', motivoDaAlteracao: 'Conferência feita no município errado.' } },
  ]) {
    const e = await erroDe(servico.salvar('2313302', corpo));
    assert.ok(e instanceof ErroManual);
    assert.equal(e.status, 422);
    assert.equal(e.extra.codigo, 'LIMITE_DE_REVISOES');
    assert.equal(e.extra.limite, 1000);
    assert.equal(e.extra.erros, undefined, 'não é erro de campo: a tela não deve apontar campos');
    for (const trecho of [/limite de 1\.000 revisões/, /NÃO foi salva/, /histórico foi preservado/, /nenhuma revisão foi apagada/, /é preciso decidir como proceder/]) {
      assert.match(e.message, trecho);
    }
  }
  assert.deepEqual(tentativas.map((t) => t.acao), ['registrar', 'retirar']);
});

test('limite de revisões: a tela mostra o aviso próprio, diz que nada foi salvo e não apaga nada', async () => {
  const { readFile } = await import('node:fs/promises');
  const js = await readFile(new URL('../../src/app/public/manual.js', import.meta.url), 'utf8');
  const trecho = /if \(status === 422 && corpo\.codigo === 'LIMITE_DE_REVISOES'\) \{([\s\S]*?)\n    \}/.exec(js)?.[1] ?? '';
  assert.ok(trecho, 'tratamento próprio do limite de revisões');
  assert.match(trecho, /Limite de revisões atingido: a nova revisão não foi salva\./);
  assert.match(trecho, /corpo\.erro/, 'mostra a mensagem do servidor (histórico preservado, decidir como proceder)');
  assert.match(trecho, /Nada foi salvo/);
  assert.doesNotMatch(trecho, /fetch|DELETE|method/, 'o aviso não dispara nenhuma ação');
});
