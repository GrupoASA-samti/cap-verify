// Armazenamento da selecao de municipios (<preferencias>/selecao-municipios.json). SO pastas temporarias e municipios
// ficticios ou publicos; nenhuma rede, nenhum servidor, nenhum dado real. As falhas de acesso sao simuladas trocando as
// funcoes de arquivo.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  ErroDeSelecao, MAXIMO_DE_MUNICIPIOS, NOME_DO_ARQUIVO, TAMANHO_MAXIMO_DO_ARQUIVO, criarArmazenamentoDaSelecao, validarMunicipios,
} from '../../src/app/selecao-armazenamento.js';
import { SEM_PREFEITURA } from '../../src/app/municipios.js';

const temporarias = [];
after(async () => { for (const p of temporarias) await rm(p, { recursive: true, force: true }); });

async function novaPasta() {
  const base = await mkdtemp(path.join(tmpdir(), 'selecao-'));
  temporarias.push(base);
  return path.join(base, 'preferencias'); // ainda nao existe
}
const novo = (pasta, extra = {}) => criarArmazenamentoDaSelecao({ pasta, semPrefeitura: SEM_PREFEITURA, ...extra });
const arquivoEm = (pasta) => path.join(pasta, NOME_DO_ARQUIVO);
const municipio = (n) => ({ codigoIbge: String(2300000 + n), nome: `Município fictício ${n}`, uf: 'CE', ufNome: 'Ceará' });
const A = municipio(1);
const B = municipio(2);
const conteudo = (municipios, versao = 1) => JSON.stringify({ versao, municipios });
async function plantar(pasta, texto) {
  await mkdir(pasta, { recursive: true });
  await writeFile(arquivoEm(pasta), texto, 'utf8');
}
const falha = (codigo) => async () => { throw Object.assign(new Error(`falha simulada ${codigo}`), { code: codigo }); };
const recusa = (status, codigo) => (erro) => erro instanceof ErroDeSelecao && erro.status === status && erro.codigo === codigo;

// ------------------------------------------------------------------------------------------ caso normal
test('arquivo ausente é seleção vazia e ler não cria nada', async () => {
  const pasta = await novaPasta();
  assert.deepEqual(await novo(pasta).carregar(), { municipios: [], existe: false, gravavel: true, aviso: null });
  assert.equal(existsSync(pasta), false);
});

test('grava só a versão do formato e os municípios (quatro campos) e outra instância lê de volta', async () => {
  const pasta = await novaPasta();
  assert.deepEqual(await novo(pasta).salvar([A, B]), { total: 2, aviso: null });
  assert.deepEqual(JSON.parse(await readFile(arquivoEm(pasta), 'utf8')), { versao: 1, municipios: [A, B] });
  assert.deepEqual(await readdir(pasta), [NOME_DO_ARQUIVO], 'sem temporário sobrando');
  assert.deepEqual(await novo(pasta).carregar(), { municipios: [A, B], existe: true, gravavel: true, aviso: null });
});

test('"remover todos" grava uma lista vazia (o arquivo continua existindo)', async () => {
  const pasta = await novaPasta();
  const guarda = novo(pasta);
  await guarda.salvar([A]);
  await guarda.salvar([]);
  assert.deepEqual(JSON.parse(await readFile(arquivoEm(pasta), 'utf8')), { versao: 1, municipios: [] });
  assert.equal((await novo(pasta).carregar()).existe, true);
});

test('não toca em nada fora da pasta de preferências (dados/ e exportacoes/ vizinhas ficam como estavam)', async () => {
  const pasta = await novaPasta();
  const base = path.dirname(pasta);
  for (const outra of ['dados', 'exportacoes']) {
    await mkdir(path.join(base, outra), { recursive: true });
    await writeFile(path.join(base, outra, 'fica.txt'), 'igual', 'utf8');
  }
  await novo(pasta).salvar([A]);
  assert.deepEqual((await readdir(base)).sort(), ['dados', 'exportacoes', 'preferencias']);
  for (const outra of ['dados', 'exportacoes']) assert.deepEqual(await readdir(path.join(base, outra)), ['fica.txt']);
});

// ------------------------------------------------------------------------------------------ validacao
test('lista inválida é recusada por inteiro e o arquivo anterior continua igual', async () => {
  const pasta = await novaPasta();
  const guarda = novo(pasta);
  await guarda.salvar([A]);
  const antes = await readFile(arquivoEm(pasta), 'utf8');
  const invalidas = {
    'não é lista': { codigoIbge: '2300001' },
    'item nulo': [null],
    'campo a mais (resultado de consulta)': [{ ...B, populacao: 1 }],
    'responsável': [{ ...B, responsavel: 'Pessoa' }],
    'distância do Google': [{ ...B, distanciaKm: 10 }],
    'código curto': [{ ...B, codigoIbge: '230' }],
    'código numérico': [{ ...B, codigoIbge: 2300002 }],
    'nome vazio': [{ ...B, nome: '' }],
    'nome longo': [{ ...B, nome: 'x'.repeat(101) }],
    'nome com quebra de linha': [{ ...B, nome: 'a\nb' }],
    'UF inválida': [{ ...B, uf: 'ceará' }],
    'ufNome ausente': [{ codigoIbge: B.codigoIbge, nome: B.nome, uf: B.uf }],
    'repetido': [A, A],
    'acima do limite': Array.from({ length: MAXIMO_DE_MUNICIPIOS + 1 }, (_, i) => municipio(i)),
  };
  for (const [nome, lista] of Object.entries(invalidas)) {
    await assert.rejects(guarda.salvar(lista), recusa(400, 'SELECAO_INVALIDA'), nome);
  }
  assert.equal(await readFile(arquivoEm(pasta), 'utf8'), antes);
  assert.equal(validarMunicipios(Array.from({ length: MAXIMO_DE_MUNICIPIOS }, (_, i) => municipio(i))).municipios.length, 100, 'o limite exato vale');
});

test('Brasília e Fernando de Noronha não podem ser gravados; num arquivo antigo, são deixados de fora com aviso', async () => {
  const pasta = await novaPasta();
  const guarda = novo(pasta);
  for (const [codigoIbge, nome, uf] of [['5300108', 'Brasília', 'DF'], ['2605459', 'Fernando de Noronha', 'PE']]) {
    await assert.rejects(guarda.salvar([A, { codigoIbge, nome, uf, ufNome: '' }]), recusa(400, 'SEM_PREFEITURA'), nome);
  }
  assert.equal(existsSync(arquivoEm(pasta)), false);
  await plantar(pasta, conteudo([A, { codigoIbge: '5300108', nome: 'Brasília', uf: 'DF', ufNome: '' }]));
  const r = await novo(pasta).carregar();
  assert.deepEqual(r.municipios, [A]);
  assert.match(r.aviso, /1 unidade\(s\) sem prefeitura/);
  assert.equal(r.gravavel, true);
});

// ------------------------------------------------------------------------------------------ corrupcao e versao
test('conteúdo corrompido vai para quarentena (cópia idêntica) e a seleção começa vazia, com aviso', async () => {
  const casos = {
    'não é JSON': '{"versao":1,',
    'sem versão': '{"municipios":[]}',
    'lista no topo': '[]',
    'campo extra no topo': '{"versao":1,"municipios":[],"extra":1}',
    'item inválido': conteudo([{ codigoIbge: '1' }]),
    'grande demais': ' '.repeat(TAMANHO_MAXIMO_DO_ARQUIVO + 1),
  };
  for (const [nome, texto] of Object.entries(casos)) {
    const pasta = await novaPasta();
    await plantar(pasta, texto);
    const guarda = novo(pasta);
    const r = await guarda.carregar();
    assert.deepEqual([r.municipios, r.existe, r.gravavel], [[], false, true], nome);
    assert.match(r.aviso, /estava inválido.*selecao-municipios\.corrompido-/, nome);
    const nomes = await readdir(pasta);
    assert.equal(nomes.length, 1, nome);
    assert.match(nomes[0], /^selecao-municipios\.corrompido-\d{8}-\d{6}-\d{3}\.json$/, nome);
    assert.equal(await readFile(path.join(pasta, nomes[0]), 'utf8'), texto, `${nome}: cópia idêntica`);
    assert.match((await guarda.carregar()).aviso, /estava inválido/, `${nome}: o aviso continua até uma gravação`);
    await guarda.salvar([A]);
    assert.equal((await guarda.carregar()).aviso, null, nome);
  }
});

test('a quarentena nunca sobrescreve uma cópia existente', async () => {
  const pasta = await novaPasta();
  const agora = () => Date.parse('2026-12-03T10:00:00.000Z');
  for (const texto of ['primeiro{', 'segundo{', 'terceiro{']) {
    await plantar(pasta, texto);
    await novo(pasta, { agora }).carregar();
  }
  const nomes = (await readdir(pasta)).sort();
  assert.deepEqual(nomes, [
    'selecao-municipios.corrompido-20261203-100000-000.json',
    'selecao-municipios.corrompido-20261203-100000-000_1.json',
    'selecao-municipios.corrompido-20261203-100000-000_2.json',
  ]);
  const textos = await Promise.all(nomes.map((n) => readFile(path.join(pasta, n), 'utf8')));
  assert.deepEqual(textos.sort(), ['primeiro{', 'segundo{', 'terceiro{']);
});

test('se a quarentena falhar, o original fica no lugar e a gravação não é liberada', async () => {
  for (const operacoes of [{ copyFile: falha('EACCES') }, { rm: falha('EPERM') }]) {
    const pasta = await novaPasta();
    await plantar(pasta, 'corrompido{');
    const guarda = novo(pasta, { operacoes });
    const r = await guarda.carregar();
    assert.deepEqual([r.municipios, r.gravavel], [[], false]);
    assert.match(r.aviso, /não foi possível guardá-lo em quarentena.*não foi alterado/);
    assert.equal(await readFile(arquivoEm(pasta), 'utf8'), 'corrompido{');
    await assert.rejects(guarda.salvar([A]), recusa(503, 'GRAVACAO'));
    assert.equal(await readFile(arquivoEm(pasta), 'utf8'), 'corrompido{');
  }
});

test('versão desconhecida permanece intacta e bloqueada para gravação, até alguém resolver', async () => {
  for (const texto of ['{"versao":2,"municipios":[],"novidade":true}', '{"versao":"1","municipios":[]}']) {
    const pasta = await novaPasta();
    await plantar(pasta, texto);
    const guarda = novo(pasta);
    const r = await guarda.carregar();
    assert.deepEqual([r.municipios, r.existe, r.gravavel], [[], true, false]);
    assert.match(r.aviso, /versão desconhecida.*não foi alterado/);
    await assert.rejects(guarda.salvar([A]), recusa(409, 'VERSAO_DESCONHECIDA'));
    await assert.rejects(guarda.salvar([]), recusa(409, 'VERSAO_DESCONHECIDA'));
    assert.equal(await readFile(arquivoEm(pasta), 'utf8'), texto);
    assert.deepEqual(await readdir(pasta), [NOME_DO_ARQUIVO], 'nem quarentena nem temporário');
    await rm(arquivoEm(pasta)); // "resolvido": o arquivo saiu
    assert.equal((await guarda.carregar()).gravavel, true);
    await guarda.salvar([A]);
  }
});

// ------------------------------------------------------------------------------------------ falhas de acesso
test('falha de leitura: o arquivo não é tocado, a gravação é recusada e há aviso', async () => {
  for (const operacoes of [{ readFile: falha('EACCES') }, { stat: falha('EPERM') }]) {
    const pasta = await novaPasta();
    await plantar(pasta, conteudo([A]));
    const guarda = novo(pasta, { operacoes });
    const r = await guarda.carregar();
    assert.deepEqual([r.municipios, r.existe, r.gravavel], [[], true, false]);
    assert.match(r.aviso, /Não foi possível ler o arquivo da seleção.*não foi alterado/);
    await assert.rejects(guarda.salvar([B]), recusa(503, 'LEITURA'));
    assert.equal(await readFile(arquivoEm(pasta), 'utf8'), conteudo([A]));
  }
});

test('uma pasta no lugar do arquivo é tratada como ilegível', async () => {
  const pasta = await novaPasta();
  await mkdir(arquivoEm(pasta), { recursive: true });
  const r = await novo(pasta).carregar();
  assert.equal(r.gravavel, false);
  await assert.rejects(novo(pasta).salvar([A]), recusa(503, 'LEITURA'));
});

test('falha ao gravar (abrir ou trocar o arquivo): o anterior continua inteiro e não sobra temporário', async () => {
  for (const operacoes of [{ open: falha('ENOSPC') }, { rename: falha('EPERM') }]) {
    const pasta = await novaPasta();
    await novo(pasta).salvar([A]);
    const antes = await readFile(arquivoEm(pasta), 'utf8');
    const guarda = novo(pasta, { operacoes, esperar: async () => {} });
    await assert.rejects(guarda.salvar([B]), recusa(503, 'GRAVACAO'));
    assert.equal(await readFile(arquivoEm(pasta), 'utf8'), antes);
    assert.deepEqual(await readdir(pasta), [NOME_DO_ARQUIVO]);
  }
});

test('falha passageira ao trocar o arquivo (EBUSY) é repetida e a gravação acontece', async () => {
  const pasta = await novaPasta();
  const { rename } = await import('node:fs/promises');
  let tentativas = 0;
  const guarda = novo(pasta, {
    esperar: async () => {},
    operacoes: { rename: async (de, para) => { tentativas += 1; if (tentativas < 3) await falha('EBUSY')(); return rename(de, para); } },
  });
  await guarda.salvar([A]);
  assert.equal(tentativas, 3);
  assert.deepEqual((await novo(pasta).carregar()).municipios, [A]);
});

test('depois de uma falha, a fila continua funcionando', async () => {
  const pasta = await novaPasta();
  const { rename } = await import('node:fs/promises');
  let primeira = true;
  const guarda = novo(pasta, { operacoes: { rename: async (de, para) => { if (primeira) { primeira = false; await falha('EIO')(); } return rename(de, para); } } });
  const [um, dois] = await Promise.allSettled([guarda.salvar([A]), guarda.salvar([B])]);
  assert.equal(um.status, 'rejected');
  assert.equal(dois.status, 'fulfilled');
  assert.deepEqual((await guarda.carregar()).municipios, [B]);
});

// ------------------------------------------------------------------------------------------ concorrencia e restos
test('gravações concorrentes são feitas em série, na ordem dos pedidos: vale a última', async () => {
  const pasta = await novaPasta();
  const { rename } = await import('node:fs/promises');
  let emAndamento = 0;
  let maximo = 0;
  let i = 0;
  const guarda = novo(pasta, {
    operacoes: {
      rename: async (de, para) => {
        emAndamento += 1;
        maximo = Math.max(maximo, emAndamento);
        await new Promise((r) => setTimeout(r, (i++ % 2) * 15)); // as primeiras demoram mais ou menos, alternado
        await rename(de, para);
        emAndamento -= 1;
      },
    },
  });
  const listas = Array.from({ length: 12 }, (_, n) => Array.from({ length: n + 1 }, (_, k) => municipio(k)));
  await Promise.all(listas.map((l) => guarda.salvar(l)));
  assert.equal(maximo, 1);
  assert.deepEqual((await guarda.carregar()).municipios, listas.at(-1));
  assert.deepEqual(await readdir(pasta), [NOME_DO_ARQUIVO]);
});

test('a leitura pedida durante uma gravação enxerga o resultado dela', async () => {
  const pasta = await novaPasta();
  const guarda = novo(pasta);
  const gravacao = guarda.salvar([A]);
  assert.deepEqual((await guarda.carregar()).municipios, [A]);
  await gravacao;
});

test('temporários antigos são removidos ao carregar; os recentes ficam', async () => {
  const pasta = await novaPasta();
  await plantar(pasta, conteudo([A]));
  const velho = path.join(pasta, '.tmp-selecao-1-aaaaaaaaaaaa');
  const recente = path.join(pasta, '.tmp-selecao-2-bbbbbbbbbbbb');
  await writeFile(velho, 'x');
  await writeFile(recente, 'y');
  const antigo = new Date(Date.now() - 10 * 60_000);
  await utimes(velho, antigo, antigo);
  await novo(pasta).carregar();
  assert.deepEqual((await readdir(pasta)).sort(), ['.tmp-selecao-2-bbbbbbbbbbbb', NOME_DO_ARQUIVO]);
});
