// Testes do armazenamento local das conferencias manuais: persistencia, historico, concorrencia, travas,
// corrupcao, recuperacao e falhas injetadas. Usam pastas temporarias do sistema (nunca a pasta dados/ do projeto).
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, readdir, stat, mkdir, open as abrir, rename as renomear } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import {
  criarArmazenamento, ErroDeArmazenamento, ErroDeVersao, ErroDeLimiteDeRevisoes, CODIGO_LIMITE_DE_REVISOES, validarConteudo, calcularHash,
  NOME_DO_ARQUIVO, NOME_DA_TRAVA, NOME_DA_PASTA_DE_COPIAS, TAMANHO_DE_AVISO_EM_BYTES, DESCRICAO_DA_VERIFICACAO,
} from '../../src/app/manual-armazenamento.js';
import { validarEntrada, LIMITES } from '../../src/app/manual-modelo.js';

const pastas = [];
// maxRetries: no Windows, antivirus e indexador podem segurar um arquivo por instantes (ENOTEMPTY/EBUSY/EPERM).
afterEach(async () => { for (const p of pastas.splice(0)) await rm(p, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
const novaPasta = async () => { const p = await mkdtemp(path.join(tmpdir(), 'manual-teste-')); pastas.push(p); return p; };
const instantaneo = async () => {};
const abrirArmazenamento = (pasta, extra = {}) => criarArmazenamento({ pasta, esperar: instantaneo, ...extra });

const entrada = (extra = {}) => ({ situacao: 'conferido_sem_ocorrencia', fonteConsultada: 'Transferegov > Consulta', dataConferencia: '2026-11-06', responsavel: 'Ana Souza', ...extra });
const valorDe = (extra) => { const r = validarEntrada(entrada(extra), { hojeIso: '2026-11-07' }); assert.ok(r.ok, JSON.stringify(r.erros)); return r.valor; };
const comOcorrencia = () => valorDe({ situacao: 'conferido_com_ocorrencia', quantidadeOcorrencias: 1, ocorrencias: [{ tipo: 'Lei de Transparência', descricao: 'Pendência' }] });
const retirada = () => { const r = validarEntrada({ situacao: 'nao_conferido', responsavel: 'Ana Souza', motivoDaAlteracao: 'Engano de município' }, { hojeIso: '2026-11-07' }); assert.ok(r.ok); return r.valor; };

const arquivoDe = (pasta) => path.join(pasta, NOME_DO_ARQUIVO);
const lerBytes = (pasta) => readFile(arquivoDe(pasta));
const copiasDe = async (pasta) => (await readdir(path.join(pasta, NOME_DA_PASTA_DE_COPIAS)).catch(() => [])).sort();
const existe = (caminho) => stat(caminho).then(() => true, () => false);

/** Reescreve o arquivo de dados; com `recalcular`, refaz o hash (simula uma edicao "coerente"). */
async function editarArquivo(pasta, funcao, { recalcular = false } = {}) {
  const dados = JSON.parse(await readFile(arquivoDe(pasta), 'utf8'));
  funcao(dados);
  if (recalcular) dados.verificacao.valor = calcularHash(dados.registros);
  await writeFile(arquivoDe(pasta), JSON.stringify(dados, null, 1));
}

// ------------------------------------------------------------- primeiro uso
test('primeiro uso: sem arquivo e sem copias comeca vazio, pronto, e nao cria arquivo ate o primeiro registro', async () => {
  const pasta = await novaPasta();
  const a = abrirArmazenamento(pasta);
  await a.iniciar();
  const e = await a.estado();
  assert.equal(e.estado, 'pronto');
  assert.equal(e.aviso, null);
  assert.equal(e.copiasDisponiveis, 0);
  assert.deepEqual(await a.obterRegistro('2313302'), { versao: 0, historico: [] });
  assert.equal(await existe(arquivoDe(pasta)), false);
});

// -------------------------------------------------------- persistencia e historico
test('salvar grava o arquivo; apos "reiniciar" (nova instancia) o registro volta igual', async () => {
  const pasta = await novaPasta();
  const a = abrirArmazenamento(pasta);
  const salvo = await a.salvar('2313302', valorDe(), 0);
  assert.equal(salvo.versao, 1);
  assert.equal(salvo.historico.length, 1);

  const reiniciado = abrirArmazenamento(pasta);
  const lido = await reiniciado.obterRegistro('2313302');
  assert.deepEqual(lido, salvo);
  assert.equal(lido.historico[0].dados.situacao, 'conferido_sem_ocorrencia');
  assert.equal(lido.historico[0].dados.quantidadeOcorrencias, 0);
  assert.equal(lido.historico[0].responsavel, 'Ana Souza');
  assert.match(lido.historico[0].registradoEm, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal((await reiniciado.estado()).estado, 'pronto');
});

test('o arquivo e legivel, tem formato, verificacao SHA-256 conferivel e a descricao honesta do hash', async () => {
  const pasta = await novaPasta();
  await abrirArmazenamento(pasta).salvar('2313302', valorDe(), 0);
  const texto = await readFile(arquivoDe(pasta), 'utf8');
  const dados = JSON.parse(texto);
  assert.equal(dados.formato, 1);
  assert.equal(dados.verificacao.algoritmo, 'sha256');
  assert.equal(dados.verificacao.valor, calcularHash(dados.registros));
  assert.match(dados.verificacao.valor, /^[0-9a-f]{64}$/);
  assert.equal(dados.verificacao.descricao, DESCRICAO_DA_VERIFICACAO);
  assert.match(dados.verificacao.descricao, /corrupção acidental/);
  assert.match(dados.verificacao.descricao, /Não protege contra adulteração/);
  assert.ok(texto.includes('\n'), 'JSON indentado, legivel por humanos');
  assert.equal(validarConteudo(texto).ok, true);
});

test('o historico so cresce: cada revisao fica guardada, inclusive a retirada, e nada e apagado', async () => {
  const pasta = await novaPasta();
  const a = abrirArmazenamento(pasta);
  const r1 = await a.salvar('2313302', valorDe(), 0);
  const r2 = await a.salvar('2313302', comOcorrencia(), 1);
  const r3 = await a.salvar('2313302', retirada(), 2);
  assert.deepEqual([r1.versao, r2.versao, r3.versao], [1, 2, 3]);
  const final = await a.obterRegistro('2313302');
  assert.equal(final.historico.length, 3);
  assert.deepEqual(final.historico[0], r1.historico[0], 'a revisao 1 continua identica');
  assert.deepEqual(final.historico[1], r2.historico[1], 'a revisao 2 continua identica');
  assert.deepEqual(final.historico.map((h) => h.acao), ['registrar', 'registrar', 'retirar']);
  assert.equal(final.historico[2].dados, null);
  assert.equal(final.historico[2].motivoDaAlteracao, 'Engano de município');
  assert.deepEqual(final.historico.map((h) => h.versao), [1, 2, 3]);
});

test('registros de municipios diferentes nao interferem entre si', async () => {
  const pasta = await novaPasta();
  const a = abrirArmazenamento(pasta);
  await a.salvar('2313302', valorDe(), 0);
  await a.salvar('2312908', comOcorrencia(), 0);
  const registros = await a.obterRegistros(['2313302', '2312908', '5101837']);
  assert.deepEqual(Object.keys(registros).sort(), ['2312908', '2313302']);
  assert.equal(registros['2313302'].historico[0].dados.situacao, 'conferido_sem_ocorrencia');
  assert.equal(registros['2312908'].historico[0].dados.situacao, 'conferido_com_ocorrencia');
});

test('quem recebe o registro recebe uma COPIA: mexer nela nao altera o armazenamento', async () => {
  const pasta = await novaPasta();
  const a = abrirArmazenamento(pasta);
  await a.salvar('2313302', valorDe(), 0);
  const copia = await a.obterRegistro('2313302');
  copia.historico[0].dados.situacao = 'conferido_com_ocorrencia';
  copia.historico.push({ lixo: true });
  const de_novo = await a.obterRegistro('2313302');
  assert.equal(de_novo.historico.length, 1);
  assert.equal(de_novo.historico[0].dados.situacao, 'conferido_sem_ocorrencia');
});

// ------------------------------------------------------------ conflito de versao
test('conflito de versao: salvar com versao antiga lanca ErroDeVersao (409) e nao grava nada', async () => {
  const pasta = await novaPasta();
  const a = abrirArmazenamento(pasta);
  await a.salvar('2313302', valorDe(), 0);
  await a.salvar('2313302', comOcorrencia(), 1);
  const antes = await lerBytes(pasta);
  await assert.rejects(a.salvar('2313302', valorDe(), 1), (e) => e instanceof ErroDeVersao && e.status === 409 && e.versaoAtual === 2);
  await assert.rejects(a.salvar('2313302', valorDe(), 0), ErroDeVersao);
  await assert.rejects(a.salvar('2313302', valorDe(), 99), ErroDeVersao);
  assert.deepEqual(await lerBytes(pasta), antes, 'o arquivo ficou exatamente como estava');
  assert.equal((await a.obterRegistro('2313302')).versao, 2);
});

test('duas gravacoes simultaneas com a mesma versao esperada: uma vale, a outra recebe 409', async () => {
  const pasta = await novaPasta();
  const a = abrirArmazenamento(pasta);
  const resultados = await Promise.allSettled([a.salvar('2313302', valorDe({ observacoes: 'aba 1' }), 0), a.salvar('2313302', valorDe({ observacoes: 'aba 2' }), 0)]);
  assert.equal(resultados.filter((r) => r.status === 'fulfilled').length, 1);
  const rejeitada = resultados.find((r) => r.status === 'rejected');
  assert.ok(rejeitada.reason instanceof ErroDeVersao);
  const registro = await a.obterRegistro('2313302');
  assert.equal(registro.versao, 1);
  assert.equal(registro.historico.length, 1);
});

test('20 gravacoes simultaneas em municipios diferentes: nenhuma se perde', async () => {
  const pasta = await novaPasta();
  const a = abrirArmazenamento(pasta);
  const codigos = Array.from({ length: 20 }, (_, i) => String(2300000 + i));
  await Promise.all(codigos.map((c, i) => a.salvar(c, valorDe({ observacoes: `registro ${i}` }), 0)));
  const reaberto = abrirArmazenamento(pasta);
  const todos = await reaberto.obterRegistros(codigos);
  assert.equal(Object.keys(todos).length, 20);
  codigos.forEach((c, i) => assert.equal(todos[c].historico[0].dados.observacoes, `registro ${i}`));
  assert.equal(validarConteudo(await readFile(arquivoDe(pasta), 'utf8')).ok, true);
});

test('40 gravacoes seguidas e concorrentes no MESMO municipio, cada uma com a versao certa, formam um historico completo', async () => {
  const pasta = await novaPasta();
  const a = abrirArmazenamento(pasta);
  let versao = 0;
  for (let i = 0; i < 40; i++) { const r = await a.salvar('2313302', valorDe({ observacoes: `rev ${i}` }), versao); versao = r.versao; }
  const reg = await abrirArmazenamento(pasta).obterRegistro('2313302');
  assert.equal(reg.versao, 40);
  assert.deepEqual(reg.historico.map((h) => h.dados.observacoes), Array.from({ length: 40 }, (_, i) => `rev ${i}`));
});

// ------------------------------------------------------------ dois PROCESSOS de verdade
test('dois processos gravando ao mesmo tempo (com a trava de arquivo): nenhuma gravacao se perde', { timeout: 60_000 }, async () => {
  const pasta = await novaPasta();
  const modulo = pathToFileURL(path.resolve('src/app/manual-armazenamento.js')).href;
  const modelo = pathToFileURL(path.resolve('src/app/manual-modelo.js')).href;
  const script = `
    import { criarArmazenamento } from ${JSON.stringify(modulo)};
    import { validarEntrada } from ${JSON.stringify(modelo)};
    const [pasta, base] = process.argv.slice(1);
    const a = criarArmazenamento({ pasta });
    for (let i = 0; i < 12; i++) {
      const v = validarEntrada({ situacao: 'conferido_sem_ocorrencia', fonteConsultada: 'Fonte X', dataConferencia: '2026-11-06', responsavel: 'Processo ' + base, observacoes: 'item ' + i }, { hojeIso: '2026-11-07' }).valor;
      await a.salvar(String(Number(base) + i), v, 0);
    }
    console.log('terminou');
  `;
  const rodar = (base) => new Promise((resolver, rejeitar) => {
    const filho = spawn(process.execPath, ['--input-type=module', '-e', script, pasta, base], { stdio: ['ignore', 'pipe', 'pipe'] });
    let saida = ''; let erro = '';
    filho.stdout.on('data', (d) => (saida += d)); filho.stderr.on('data', (d) => (erro += d));
    filho.on('close', (codigo) => (codigo === 0 ? resolver(saida) : rejeitar(new Error(`processo ${base} saiu com ${codigo}: ${erro.slice(0, 500)}`))));
  });
  const saidas = await Promise.all([rodar('2300000'), rodar('2400000')]);
  assert.ok(saidas.every((s) => s.includes('terminou')));
  const todos = await abrirArmazenamento(pasta).obterRegistros([...Array.from({ length: 12 }, (_, i) => String(2300000 + i)), ...Array.from({ length: 12 }, (_, i) => String(2400000 + i))]);
  assert.equal(Object.keys(todos).length, 24, 'os 24 registros dos dois processos estao no arquivo');
  assert.equal(validarConteudo(await readFile(arquivoDe(pasta), 'utf8')).ok, true);
  assert.equal(await existe(path.join(pasta, NOME_DA_TRAVA)), false, 'a trava foi liberada');
});

// ---------------------------------------------------------------- copias
test('cada gravacao cria uma copia de recuperacao igual ao arquivo atual; so as N mais recentes ficam', async () => {
  const pasta = await novaPasta();
  const a = abrirArmazenamento(pasta, { maximoDeCopias: 5 });
  let versao = 0;
  for (let i = 0; i < 8; i++) { versao = (await a.salvar('2313302', valorDe({ observacoes: `v${i}` }), versao)).versao; }
  const copias = await copiasDe(pasta);
  assert.equal(copias.length, 5);
  const maisRecente = await readFile(path.join(pasta, NOME_DA_PASTA_DE_COPIAS, copias.at(-1)), 'utf8');
  assert.equal(maisRecente, await readFile(arquivoDe(pasta), 'utf8'), 'a copia mais recente e identica ao arquivo atual');
  const observacoes = [];
  for (const nome of copias) observacoes.push(JSON.parse(await readFile(path.join(pasta, NOME_DA_PASTA_DE_COPIAS, nome), 'utf8')).registros['2313302'].historico.at(-1).dados.observacoes);
  assert.deepEqual(observacoes, ['v3', 'v4', 'v5', 'v6', 'v7'], 'ficaram as 5 mais recentes');
  assert.equal((await a.estado()).copiasDisponiveis, 5);
});

test('copias no mesmo instante (relogio parado) recebem nomes diferentes e nenhuma e sobrescrita', async () => {
  const pasta = await novaPasta();
  const a = abrirArmazenamento(pasta, { agora: () => 1_800_000_000_000 });
  let versao = 0;
  for (let i = 0; i < 4; i++) versao = (await a.salvar('2313302', valorDe({ observacoes: `v${i}` }), versao)).versao;
  assert.equal((await copiasDe(pasta)).length, 4);
});

// ---------------------------------------------------------------- corrupcao
async function prepararComCopias() {
  const pasta = await novaPasta();
  const a = abrirArmazenamento(pasta);
  await a.salvar('2313302', valorDe({ observacoes: 'primeiro' }), 0);
  await a.salvar('2313302', comOcorrencia(), 1);
  await a.salvar('2312908', valorDe({ observacoes: 'outro municipio' }), 0);
  return pasta;
}

const casosDeCorrupcao = {
  'arquivo truncado pela metade': async (pasta) => { const b = await lerBytes(pasta); await writeFile(arquivoDe(pasta), b.subarray(0, Math.floor(b.length / 2))); },
  'arquivo vazio': async (pasta) => writeFile(arquivoDe(pasta), ''),
  'lixo no lugar do JSON': async (pasta) => writeFile(arquivoDe(pasta), 'isto nao e json \u0000\u0001'),
  'hash que nao confere (valor editado sem recalcular)': (pasta) => editarArquivo(pasta, (d) => { d.registros['2313302'].historico[0].dados.responsavel = 'Outra Pessoa'; }),
  'versao inconsistente com o historico': (pasta) => editarArquivo(pasta, (d) => { d.registros['2313302'].versao = 7; }, { recalcular: true }),
  'dados que violam as regras (hash refeito)': (pasta) => editarArquivo(pasta, (d) => { d.registros['2313302'].historico[0].dados.situacao = 'sem_irregularidade'; }, { recalcular: true }),
  'codigo IBGE invalido como chave (hash refeito)': (pasta) => editarArquivo(pasta, (d) => { d.registros['../../x'] = d.registros['2313302']; }, { recalcular: true }),
  'formato desconhecido': (pasta) => editarArquivo(pasta, (d) => { d.formato = 99; }),
};

for (const [nome, estragar] of Object.entries(casosDeCorrupcao)) {
  test(`corrupcao (${nome}): NAO sobrescreve, restaura da copia valida, poe o arquivo ruim em quarentena e avisa`, async () => {
    const pasta = await prepararComCopias();
    const esperado = await readFile(arquivoDe(pasta), 'utf8');
    await estragar(pasta);
    const estragado = await lerBytes(pasta);

    const a = abrirArmazenamento(pasta);
    await a.iniciar();
    const e = await a.estado();
    assert.equal(e.estado, 'pronto');
    assert.match(e.aviso, /restaurado da cópia de recuperação/i);
    assert.match(e.aviso, /podem ter sido perdidas/);
    assert.match(e.aviso, /quarentena/);

    assert.equal(await readFile(arquivoDe(pasta), 'utf8'), esperado, 'o arquivo voltou a ser o da copia (o ultimo estado salvo)');
    const quarentena = (await readdir(pasta)).filter((n) => n.startsWith('transferegov-manual.corrompido-'));
    assert.equal(quarentena.length, 1, 'o arquivo ruim foi guardado, nao apagado');
    assert.deepEqual(await readFile(path.join(pasta, quarentena[0])), estragado, 'a quarentena tem exatamente os bytes ruins');
    assert.equal((await a.obterRegistro('2313302')).versao, 2);
    assert.equal((await a.obterRegistro('2312908')).versao, 1);
  });
}

test('sem nenhuma copia valida: BLOQUEADO, arquivo intacto, leitura e edicao recusadas (nunca comeca vazio por cima)', async () => {
  const pasta = await prepararComCopias();
  await rm(path.join(pasta, NOME_DA_PASTA_DE_COPIAS), { recursive: true, force: true });
  await editarArquivo(pasta, (d) => { d.registros['2313302'].versao = 9; }); // hash nao confere
  const estragado = await lerBytes(pasta);

  const a = abrirArmazenamento(pasta);
  await a.iniciar();
  const e = await a.estado();
  assert.equal(e.estado, 'bloqueado');
  assert.match(e.motivo, /Nenhuma cópia de recuperação válida/);
  assert.match(e.motivo, /não foi alterado/);
  await assert.rejects(a.salvar('2313302', valorDe(), 2), (erro) => erro instanceof ErroDeArmazenamento && erro.status === 503);
  await assert.rejects(a.obterRegistro('2313302'), (erro) => erro instanceof ErroDeArmazenamento && erro.status === 503);
  await assert.rejects(a.obterRegistros(['2313302']), ErroDeArmazenamento);
  assert.deepEqual(await lerBytes(pasta), estragado, 'o arquivo continua exatamente como estava');
  assert.equal((await readdir(pasta)).filter((n) => n.includes('corrompido')).length, 0, 'nada foi movido');
});

test('copia mais recente tambem corrompida: usa a anterior que seja valida', async () => {
  const pasta = await prepararComCopias();
  const copias = await copiasDe(pasta);
  await writeFile(path.join(pasta, NOME_DA_PASTA_DE_COPIAS, copias.at(-1)), 'copia quebrada');
  await writeFile(arquivoDe(pasta), '{ quebrado');
  const a = abrirArmazenamento(pasta);
  await a.iniciar();
  assert.equal((await a.estado()).estado, 'pronto');
  // As copias guardam o estado APOS cada gravacao: a mais recente (3a) tinha os dois municipios; a anterior (2a) so o primeiro, na versao 2.
  assert.equal((await a.obterRegistro('2313302')).versao, 2, 'voltou para o estado da copia anterior');
  assert.equal((await a.obterRegistro('2312908')).versao, 0, 'o municipio gravado so na ultima copia nao existia na anterior');
});

test('arquivo AUSENTE mas com copias: restaura da copia (os dados ja existiram) e avisa', async () => {
  const pasta = await prepararComCopias();
  await rm(arquivoDe(pasta));
  const a = abrirArmazenamento(pasta);
  await a.iniciar();
  const e = await a.estado();
  assert.equal(e.estado, 'pronto');
  assert.match(e.aviso, /não foi encontrado/);
  assert.equal((await a.obterRegistro('2313302')).versao, 2);
  assert.equal(await existe(arquivoDe(pasta)), true);
});

test('arquivo alterado por fora DEPOIS de iniciar: a proxima leitura detecta e recupera', async () => {
  const pasta = await prepararComCopias();
  const a = abrirArmazenamento(pasta);
  assert.equal((await a.obterRegistro('2313302')).versao, 2);
  await writeFile(arquivoDe(pasta), '{ alguem editou e quebrou');
  assert.equal((await a.obterRegistro('2313302')).versao, 2, 'recuperou da copia');
  assert.match((await a.estado()).aviso, /restaurado/);
});

test('arquivo alterado por fora (valido e coerente): a leitura seguinte ve a mudanca de outra instancia', async () => {
  const pasta = await novaPasta();
  const a = abrirArmazenamento(pasta);
  await a.salvar('2313302', valorDe(), 0);
  const outra = abrirArmazenamento(pasta);
  await outra.salvar('2312908', valorDe({ observacoes: 'da outra instancia' }), 0);
  const visto = await a.obterRegistro('2312908');
  assert.equal(visto.versao, 1);
  assert.equal(visto.historico[0].dados.observacoes, 'da outra instancia');
});

test('LIMITE HONESTO: o hash detecta corrupcao acidental, mas NAO adulteracao feita por quem recalcula o hash', async () => {
  const pasta = await novaPasta();
  await abrirArmazenamento(pasta).salvar('2313302', valorDe(), 0);
  await editarArquivo(pasta, (d) => { d.registros['2313302'].historico[0].dados.observacoes = 'editado a mao, hash refeito'; }, { recalcular: true });
  const a = abrirArmazenamento(pasta);
  const reg = await a.obterRegistro('2313302');
  assert.equal(reg.historico[0].dados.observacoes, 'editado a mao, hash refeito', 'uma edicao coerente e valida e aceita: o hash nao e protecao contra adulteracao');
  assert.equal((await a.estado()).aviso, null);
});

test('validarConteudo: motivos legiveis para cada tipo de problema', () => {
  const base = { formato: 1, registros: {}, verificacao: { algoritmo: 'sha256', valor: calcularHash({}) } };
  assert.equal(validarConteudo(JSON.stringify(base)).ok, true);
  assert.match(validarConteudo('{').motivo, /JSON inválido/);
  assert.match(validarConteudo('[]').motivo, /não é um objeto/);
  assert.match(validarConteudo('null').motivo, /não é um objeto/);
  assert.match(validarConteudo(JSON.stringify({ ...base, formato: 2 })).motivo, /formato não suportado/);
  assert.match(validarConteudo(JSON.stringify({ ...base, registros: [] })).motivo, /registros ausentes/);
  assert.match(validarConteudo(JSON.stringify({ ...base, verificacao: undefined })).motivo, /verificação ausente/);
  assert.match(validarConteudo(JSON.stringify({ ...base, verificacao: { algoritmo: 'sha256', valor: 'x' } })).motivo, /\(hash\) não confere/);
});

// ---------------------------------------------------------------- falhas na gravacao
function operacoesComFalha(pasta, falha) {
  return {
    rename: async (origem, destino) => {
      if (destino === arquivoDe(pasta)) return falha(origem, destino);
      return renomear(origem, destino);
    },
  };
}
const temporarios = async (pasta) => (await readdir(pasta)).filter((n) => n.startsWith('.tmp-'));

test('falha no rename (disco cheio): o arquivo original fica intacto, o temporario e limpo, a memoria nao muda e o proximo salvar funciona', async () => {
  const pasta = await novaPasta();
  let falhar = true;
  const a = abrirArmazenamento(pasta, { operacoes: operacoesComFalha(pasta, (o, d) => { if (falhar) throw Object.assign(new Error('sem espaco'), { code: 'ENOSPC' }); return renomear(o, d); }) });
  await a.salvar('2313302', valorDe({ observacoes: 'bom' }), 0).then(() => { throw new Error('deveria falhar'); }, (e) => assert.equal(e.code, 'ENOSPC'));
  assert.equal(await existe(arquivoDe(pasta)), false, 'nenhum arquivo foi criado pela gravacao que falhou');
  assert.deepEqual(await temporarios(pasta), []);
  falhar = false;
  await a.salvar('2313302', valorDe({ observacoes: 'bom' }), 0);
  falhar = true;
  const antes = await lerBytes(pasta);
  await assert.rejects(a.salvar('2313302', valorDe({ observacoes: 'novo' }), 1), (e) => e.code === 'ENOSPC');
  assert.deepEqual(await lerBytes(pasta), antes, 'o arquivo anterior ficou intacto');
  assert.deepEqual(await temporarios(pasta), []);
  assert.equal((await a.obterRegistro('2313302')).versao, 1, 'a memoria continua na versao gravada');
  falhar = false;
  assert.equal((await a.salvar('2313302', valorDe({ observacoes: 'depois' }), 1)).versao, 2);
});

test('EPERM transitorio no rename (comum no Windows) e repetido e a gravacao conclui', async () => {
  const pasta = await novaPasta();
  let tentativas = 0;
  const esperas = [];
  const a = criarArmazenamento({
    pasta,
    esperar: async (ms) => { esperas.push(ms); },
    operacoes: operacoesComFalha(pasta, (o, d) => { tentativas++; if (tentativas <= 3) throw Object.assign(new Error('arquivo em uso'), { code: 'EPERM' }); return renomear(o, d); }),
  });
  const salvo = await a.salvar('2313302', valorDe(), 0);
  assert.equal(salvo.versao, 1);
  assert.equal(tentativas, 4);
  assert.deepEqual(esperas.slice(0, 3), [40, 80, 120], 'espera crescente entre as tentativas');
  assert.equal(validarConteudo(await readFile(arquivoDe(pasta), 'utf8')).ok, true);
});

test('EPERM que nao passa: apos as tentativas a gravacao falha e nada muda', async () => {
  const pasta = await novaPasta();
  await abrirArmazenamento(pasta).salvar('2313302', valorDe(), 0);
  const antes = await lerBytes(pasta);
  let tentativas = 0;
  const a = abrirArmazenamento(pasta, { tentativasDeRenomear: 4, operacoes: operacoesComFalha(pasta, () => { tentativas++; throw Object.assign(new Error('em uso'), { code: 'EPERM' }); }) });
  await assert.rejects(a.salvar('2313302', valorDe({ observacoes: 'x' }), 1), (e) => e.code === 'EPERM');
  assert.equal(tentativas, 4);
  assert.deepEqual(await lerBytes(pasta), antes);
  assert.deepEqual(await temporarios(pasta), []);
});

test('gravacao que sai errada no disco (conferencia pos-gravacao falha): o conteudo anterior e devolvido e ha erro', async () => {
  const pasta = await novaPasta();
  await abrirArmazenamento(pasta).salvar('2313302', valorDe({ observacoes: 'anterior' }), 0);
  const antes = await lerBytes(pasta);
  let sabotar = true;
  const a = abrirArmazenamento(pasta, {
    operacoes: operacoesComFalha(pasta, async (o, d) => {
      await renomear(o, d);
      if (sabotar) { sabotar = false; await writeFile(d, 'bytes trocados no disco'); } // simula escrita corrompida
    }),
  });
  await assert.rejects(a.salvar('2313302', valorDe({ observacoes: 'novo' }), 1), (e) => e instanceof ErroDeArmazenamento && e.status === 500 && /desfeita/.test(e.message));
  assert.deepEqual(await lerBytes(pasta), antes, 'o arquivo anterior foi restaurado byte a byte');
  assert.equal((await a.obterRegistro('2313302')).historico[0].dados.observacoes, 'anterior');
  assert.equal((await a.obterRegistro('2313302')).versao, 1);
});

test('falha ao criar a copia de recuperacao nao derruba a gravacao: so gera um aviso', async () => {
  const pasta = await novaPasta();
  const a = abrirArmazenamento(pasta, {
    operacoes: { open: async (caminho, flags) => { if (String(caminho).includes(NOME_DA_PASTA_DE_COPIAS)) throw Object.assign(new Error('sem permissao'), { code: 'EACCES' }); return abrir(caminho, flags); } },
  });
  const salvo = await a.salvar('2313302', valorDe(), 0);
  assert.equal(salvo.versao, 1);
  assert.match((await a.estado()).avisoDeCopia, /Não foi possível criar a cópia de recuperação/);
  assert.equal(validarConteudo(await readFile(arquivoDe(pasta), 'utf8')).ok, true);
});

// ---------------------------------------------------------------------- trava
test('trava de outro processo VIVO e recente: espera e, passado o tempo, falha sem gravar nada', async () => {
  const pasta = await novaPasta();
  await mkdir(pasta, { recursive: true });
  await abrirArmazenamento(pasta).salvar('2312908', valorDe(), 0);
  const antes = await lerBytes(pasta);
  await writeFile(path.join(pasta, NOME_DA_TRAVA), JSON.stringify({ pid: process.ppid, desde: new Date().toISOString(), ficha: 'de-outro' }));
  const a = criarArmazenamento({ pasta, esperaMaximaPelaTravaMs: 250, esperar: (ms) => new Promise((r) => setTimeout(r, ms)) });
  await assert.rejects(a.salvar('2313302', valorDe(), 0), (e) => e instanceof ErroDeArmazenamento && /Outra instância/.test(e.message));
  assert.deepEqual(await lerBytes(pasta), antes);
  assert.equal(await existe(path.join(pasta, NOME_DA_TRAVA)), true, 'a trava do outro processo nao foi removida');
});

test('trava de processo que nao existe mais: e recuperada e a gravacao conclui', async () => {
  const pasta = await novaPasta();
  await mkdir(pasta, { recursive: true });
  await writeFile(path.join(pasta, NOME_DA_TRAVA), JSON.stringify({ pid: 99_999_999, desde: new Date().toISOString(), ficha: 'morto' }));
  const salvo = await abrirArmazenamento(pasta).salvar('2313302', valorDe(), 0);
  assert.equal(salvo.versao, 1);
  assert.equal(await existe(path.join(pasta, NOME_DA_TRAVA)), false);
});

test('trava muito antiga (processo travado): e considerada obsoleta', async () => {
  const pasta = await novaPasta();
  await mkdir(pasta, { recursive: true });
  await writeFile(path.join(pasta, NOME_DA_TRAVA), JSON.stringify({ pid: process.ppid, desde: new Date(Date.now() - 3_600_000).toISOString(), ficha: 'antiga' }));
  assert.equal((await abrirArmazenamento(pasta).salvar('2313302', valorDe(), 0)).versao, 1);
});

test('trava ilegivel (escrita pela metade) e velha: e removida', async () => {
  const pasta = await novaPasta();
  await mkdir(pasta, { recursive: true });
  await writeFile(path.join(pasta, NOME_DA_TRAVA), '{ meio');
  const a = abrirArmazenamento(pasta, { agora: () => Date.now() + 10_000 });
  assert.equal((await a.salvar('2313302', valorDe(), 0)).versao, 1);
});

test('a trava e liberada depois de gravar, inclusive quando a gravacao falha', async () => {
  const pasta = await novaPasta();
  const a = abrirArmazenamento(pasta);
  await a.salvar('2313302', valorDe(), 0);
  assert.equal(await existe(path.join(pasta, NOME_DA_TRAVA)), false);
  await assert.rejects(a.salvar('2313302', valorDe(), 0), ErroDeVersao);
  assert.equal(await existe(path.join(pasta, NOME_DA_TRAVA)), false);
});

// -------------------------------------------------------------------- diversos
test('temporarios esquecidos (com mais de 1 minuto) sao removidos ao iniciar; os recentes ficam', async () => {
  const pasta = await novaPasta();
  await mkdir(pasta, { recursive: true });
  await writeFile(path.join(pasta, '.tmp-velho'), 'x');
  await writeFile(path.join(pasta, 'outro-arquivo.txt'), 'nao mexer');
  const a = abrirArmazenamento(pasta, { agora: () => Date.now() + 3_600_000 });
  await a.iniciar();
  assert.deepEqual(await temporarios(pasta), []);
  assert.equal(await existe(path.join(pasta, 'outro-arquivo.txt')), true);
  const b = await novaPasta();
  await writeFile(path.join(b, '.tmp-novo'), 'x');
  await abrirArmazenamento(b).iniciar();
  assert.deepEqual(await temporarios(b), ['.tmp-novo']);
});

test('limite de 1000 revisoes por municipio: a 1001a e recusada com 422 e o arquivo nao muda', async () => {
  const pasta = await novaPasta();
  await mkdir(pasta, { recursive: true });
  const historico = Array.from({ length: LIMITES.revisoesMaximas }, (_, i) => ({
    versao: i + 1, registradoEm: '2026-11-06T12:00:00.000Z', acao: 'registrar', responsavel: 'Ana Souza', motivoDaAlteracao: null, dados: valorDe({ observacoes: `r${i}` }).dados,
  }));
  const registros = { 2313302: { versao: LIMITES.revisoesMaximas, historico } };
  await writeFile(arquivoDe(pasta), JSON.stringify({ formato: 1, atualizadoEm: 'x', verificacao: { algoritmo: 'sha256', valor: calcularHash(registros), descricao: DESCRICAO_DA_VERIFICACAO }, registros }));
  const antes = await lerBytes(pasta);
  const a = abrirArmazenamento(pasta);
  const copiasAntes = await readdir(path.join(pasta, NOME_DA_PASTA_DE_COPIAS)).catch(() => []);
  let erro = null;
  await assert.rejects(a.salvar('2313302', valorDe(), LIMITES.revisoesMaximas), (e) => { erro = e; return e instanceof ErroDeArmazenamento && e.status === 422; });
  // Erro proprio, com mensagem clara: nada foi salvo, nada foi apagado, e e preciso decidir como seguir.
  assert.ok(erro instanceof ErroDeLimiteDeRevisoes);
  assert.equal(erro.codigo, CODIGO_LIMITE_DE_REVISOES);
  assert.equal(erro.limite, 1000);
  assert.match(erro.message, /limite de 1\.000 revisões/);
  assert.match(erro.message, /NÃO foi salva/);
  assert.match(erro.message, /histórico foi preservado/);
  assert.match(erro.message, /nenhuma revisão foi apagada/);
  assert.match(erro.message, /é preciso decidir como proceder/);
  // O bloqueio nao mexe em nada: arquivo identico, historico com as mesmas 1.000 revisoes e nenhuma copia nova.
  assert.deepEqual(await lerBytes(pasta), antes);
  assert.equal((await a.obterRegistro('2313302')).historico.length, LIMITES.revisoesMaximas);
  assert.deepEqual(await readdir(path.join(pasta, NOME_DA_PASTA_DE_COPIAS)).catch(() => []), copiasAntes);
  // Tentar de novo continua bloqueado (nada foi "liberado" pelo erro).
  await assert.rejects(a.salvar('2313302', valorDe(), LIMITES.revisoesMaximas), (e) => e instanceof ErroDeLimiteDeRevisoes);
  assert.equal((await a.salvar('2312908', valorDe(), 0)).versao, 1, 'outros municipios continuam podendo gravar');
});

test('aviso quando o arquivo passa de 5 MB', async () => {
  const pasta = await novaPasta();
  await abrirArmazenamento(pasta).salvar('2313302', valorDe(), 0);
  const alvo = arquivoDe(pasta);
  const grande = criarArmazenamento({ pasta, esperar: instantaneo, operacoes: { stat: async (caminho) => { const info = await stat(caminho); return caminho === alvo ? { ...info, size: TAMANHO_DE_AVISO_EM_BYTES + 1, mtimeMs: info.mtimeMs } : info; } } });
  assert.equal((await grande.estado()).avisoDeTamanho, true);
  assert.equal((await abrirArmazenamento(pasta).estado()).avisoDeTamanho, false);
});

test('a pasta e criada se nao existir e o primeiro registro funciona', async () => {
  const base = await novaPasta();
  const pasta = path.join(base, 'ainda', 'nao-existe', 'dados');
  const salvo = await abrirArmazenamento(pasta).salvar('2313302', valorDe(), 0);
  assert.equal(salvo.versao, 1);
  assert.equal(await existe(path.join(pasta, NOME_DO_ARQUIVO)), true);
});

test('o arquivo de dados guarda texto sem executar nada: conteudo com HTML e formulas e apenas texto', async () => {
  const pasta = await novaPasta();
  const a = abrirArmazenamento(pasta);
  await a.salvar('2313302', valorDe({ observacoes: '<script>alert(1)</script> =1+1 @SUM(A1)', responsavel: '=cmd|calc' }), 0);
  const reg = await abrirArmazenamento(pasta).obterRegistro('2313302');
  assert.equal(reg.historico[0].dados.observacoes, '<script>alert(1)</script> =1+1 @SUM(A1)');
  assert.equal(reg.historico[0].dados.responsavel, '=cmd|calc');
});
