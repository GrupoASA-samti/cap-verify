// Avisos da selecao de municipios: o nome e o caminho do arquivo so aparecem na visualizacao detalhada. Os textos vem do
// armazenamento REAL, em pastas temporarias com arquivos ficticios (nunca a pasta preferencias/ de verdade), e a pagina
// roda num DOM de mentira com o servidor simulado: nenhuma rede, nenhum servidor e nenhum dado real.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { NOME_DO_ARQUIVO, criarArmazenamentoDaSelecao } from '../../src/app/selecao-armazenamento.js';
import { SEM_PREFEITURA } from '../../src/app/municipios.js';
import { abrirPagina, textoVisivel, normalizar } from './suporte-dom.js';

const SIMPLIFICADA = 'simplificada';
const DETALHADA = 'detalhada';
const ARQUIVOS_NO_TEXTO = /preferencias|selecao-municipios|corrompido|\.json/;

const temporarias = [];
after(async () => { for (const p of temporarias) await rm(p, { recursive: true, force: true }); });

const respirar = async () => { for (let i = 0; i < 8; i += 1) await new Promise((r) => setImmediate(r)); };
const falha = (codigo) => async () => { throw Object.assign(new Error(`falha simulada ${codigo}`), { code: codigo }); };
const ver = (no, modo) => normalizar(textoVisivel(no, modo));

/** Carrega a selecao do armazenamento real, numa pasta temporaria com um arquivo ficticio, e devolve o que ele responde. */
async function carregarDeVerdade(texto, operacoes = {}) {
  const base = await mkdtemp(path.join(tmpdir(), 'selecao-aviso-'));
  temporarias.push(base);
  const pasta = path.join(base, 'preferencias');
  await mkdir(pasta, { recursive: true });
  await writeFile(path.join(pasta, NOME_DO_ARQUIVO), texto, 'utf8');
  const guarda = criarArmazenamentoDaSelecao({ pasta, semPrefeitura: SEM_PREFEITURA, operacoes });
  return { guarda, resposta: await guarda.carregar() };
}

async function abrirComAviso(aviso) {
  const pagina = await abrirPagina({
    responder: (url, opcoes) => (url === '/api/selecao' && (opcoes.method ?? 'GET') === 'GET'
      ? { corpo: { municipios: [], existe: true, gravavel: false, aviso, semPrefeitura: [] } }
      : undefined),
  });
  await respirar();
  return pagina;
}

test('arquivo inválido guardado à parte: explicação sem o nome na simplificada; mensagem completa na detalhada', async () => {
  const { resposta } = await carregarDeVerdade('{"versao":1,');
  assert.match(resposta.aviso, /Ele foi guardado como preferencias\\selecao-municipios\.corrompido-/, 'o texto do servidor é o de sempre');
  const aviso = (await abrirComAviso(resposta.aviso)).elemento('sel-aviso');
  assert.equal(ver(aviso, DETALHADA), normalizar(resposta.aviso));
  const simples = ver(aviso, SIMPLIFICADA);
  assert.doesNotMatch(simples, ARQUIVOS_NO_TEXTO);
  assert.match(simples, /^O arquivo da seleção estava inválido \(.+\)\. Ele foi guardado à parte, para análise, e a seleção começou vazia\.$/);
});

test('versão desconhecida, arquivo ilegível e quarentena que falhou: sem nome nem caminho na simplificada', async () => {
  const casos = [
    [await carregarDeVerdade('{"versao":2,"municipios":[]}'), /^O arquivo da seleção está num formato de versão desconhecida\. Ele não foi alterado/],
    [await carregarDeVerdade('{"versao":1,"municipios":[]}', { readFile: falha('EACCES') }), /^Não foi possível ler o arquivo da seleção \(EACCES\)\. Ele não foi alterado/],
    [await carregarDeVerdade('corrompido{', { copyFile: falha('EACCES') }), /^O arquivo da seleção está inválido e não foi possível guardá-lo em quarentena \(EACCES\)\. Ele não foi alterado/],
  ];
  for (const [{ resposta }, esperado] of casos) {
    assert.match(resposta.aviso, /preferencias\\selecao-municipios\.json/, 'o texto do servidor cita o arquivo');
    const aviso = (await abrirComAviso(resposta.aviso)).elemento('sel-aviso');
    assert.equal(ver(aviso, DETALHADA), normalizar(resposta.aviso));
    const simples = ver(aviso, SIMPLIFICADA);
    assert.doesNotMatch(simples, ARQUIVOS_NO_TEXTO, simples);
    assert.match(simples, esperado);
  }
});

test('a falha ao gravar, que cita o arquivo no texto do servidor, também some na simplificada', async () => {
  const { guarda } = await carregarDeVerdade('{"versao":1,"municipios":[]}', { readFile: falha('EACCES') });
  const erro = await guarda.salvar([]).then(() => null, (e) => e);
  assert.ok(erro, 'a gravação é recusada');
  const pagina = await abrirComAviso(null);
  pagina.contexto.__texto = `A seleção NÃO foi salva. ${erro.message} Ela continua nesta janela, e o que estava guardado não foi substituído.`;
  pagina.executar('avisarSelecao(__texto)');
  const aviso = pagina.elemento('sel-aviso');
  assert.match(ver(aviso, DETALHADA), /preferencias\\selecao-municipios\.json: EACCES/);
  const simples = ver(aviso, SIMPLIFICADA);
  assert.doesNotMatch(simples, ARQUIVOS_NO_TEXTO);
  assert.match(simples, /^A seleção NÃO foi salva\. Não foi possível ler o arquivo da seleção \(EACCES\)\./);
});

test('aviso sem nome de arquivo continua um texto só, igual nos dois modos, e sem aviso a área fica escondida', async () => {
  const pagina = await abrirComAviso('Formato de versão desconhecida.');
  const aviso = pagina.elemento('sel-aviso');
  assert.equal(aviso.querySelectorAll('span').length, 0);
  assert.equal(ver(aviso, SIMPLIFICADA), 'Formato de versão desconhecida.');
  assert.equal(ver(aviso, DETALHADA), 'Formato de versão desconhecida.');

  const semAviso = await abrirComAviso(null);
  assert.equal(semAviso.elemento('sel-aviso').hidden, true);
});

test('só apresentação: o texto do servidor, a quarentena e a recuperação do arquivo não mudaram', async () => {
  const servidor = await readFile(new URL('../../src/app/selecao-armazenamento.js', import.meta.url), 'utf8');
  assert.match(servidor, /Ele foi guardado como preferencias\\\\\$\{nome\} e a seleção começou vazia\./);
  assert.match(servidor, /const ARQUIVO_NA_TELA = `preferencias\\\\\$\{NOME_DO_ARQUIVO\}`;/);
  const app = await readFile(new URL('../../src/app/public/app.js', import.meta.url), 'utf8');
  const funcao = /function semNomeDoArquivoDaSelecao\(texto\) \{[\s\S]*?\n\}/.exec(app)?.[0] ?? '';
  assert.ok(funcao, 'função encontrada');
  assert.doesNotMatch(funcao, /fetch\(|method:|localStorage/);
});
