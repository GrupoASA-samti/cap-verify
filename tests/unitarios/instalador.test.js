// Etapa 5a: instalacao por usuario (desktop/portatil/instalacao.js). TUDO em pastas temporarias (desktop/.tmp/), com um
// LOCALAPPDATA FALSO e pacotes FALSOS. Nao instala nada de verdade, nao inicia o aplicativo, nao abre janela e nao usa a rede.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readdir, readFile, rename, rm, rmdir, stat, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BASE_TEMPORARIA_PADRAO, adquirirTrava } from '../../desktop/ciclo.js';
import { CODIGOS_DA_INSTALACAO as C, instalar } from '../../desktop/portatil/instalacao.js';

const SO_WINDOWS = { skip: process.platform !== 'win32' && 'instalação só para Windows' };
const RAIZ = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
const temporarias = [];
after(async () => {
  for (const p of temporarias) await rm(p, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  await rmdir(BASE_TEMPORARIA_PADRAO).catch(() => {});
});

const hash = (dados) => createHash('sha256').update(dados).digest('hex');
let contador = 0;
const travaDeTeste = () => `\\\\.\\pipe\\cp-inst-${process.pid}-${Date.now()}-${contador += 1}`;

async function gravar(raiz, arquivos) {
  for (const [relativo, conteudo] of Object.entries(arquivos)) {
    const alvo = path.join(raiz, relativo);
    await mkdir(path.dirname(alvo), { recursive: true });
    await writeFile(alvo, conteudo);
  }
}

/** Todos os arquivos de uma pasta, com conteudo (hash) e data de modificacao. */
async function retrato(pasta, relativo = '') {
  const linhas = [];
  for (const entrada of await readdir(path.join(pasta, relativo), { withFileTypes: true })) {
    const caminho = relativo ? `${relativo}/${entrada.name}` : entrada.name;
    if (entrada.isDirectory()) linhas.push(...await retrato(pasta, caminho));
    else linhas.push(`${caminho} ${hash(await readFile(path.join(pasta, caminho)))} ${(await stat(path.join(pasta, caminho))).mtimeMs}`);
  }
  return linhas.sort();
}

async function pacoteFalso(base, versao, nome = `pacote-${versao}`) {
  const pasta = path.join(base, nome);
  const arquivos = {
    'iniciar.cmd': `iniciar ${versao}`, 'instalar.cmd': `instalar ${versao}`, 'LEIA-ME.txt': `leia-me ${versao}`,
    'runtime/node.exe': `node falso ${versao}`, 'app/desktop/portatil/iniciar.js': `// ${versao}`, 'app/src/app/server.js': `// servidor ${versao}`,
  };
  await gravar(pasta, arquivos);
  const lista = Object.entries(arquivos).map(([caminho, texto]) => ({ caminho, bytes: Buffer.byteLength(texto), sha256: hash(texto) }));
  await writeFile(path.join(pasta, 'manifesto.json'), JSON.stringify({ versao, arquivos: lista }));
  return pasta;
}

async function cenario() {
  await mkdir(BASE_TEMPORARIA_PADRAO, { recursive: true });
  const base = await mkdtemp(path.join(BASE_TEMPORARIA_PADRAO, 'inst-'));
  temporarias.push(base);
  const local = path.join(base, 'localappdata');
  const dados = path.join(local, 'ConsultaPrefeituras');
  await gravar(dados, {
    '.env': 'FALSO=1', 'dados/transferegov-manual.json': '{"falso":true}', 'exportacoes/consulta.xlsx': 'planilha falsa',
    'preferencias/selecao-municipios.json': '{}', 'cache/municipios.json': '[]',
  });
  const programa = path.join(local, 'Programs', 'ConsultaPrefeituras');
  const logs = [];
  const antes = await retrato(dados);
  return {
    base, local, dados, programa, atual: path.join(programa, 'atual'), logs,
    rodar: (origem, opcoes = {}) => instalar({ origem, env: { LOCALAPPDATA: local }, nomeTrava: travaDeTeste(), log: (m) => logs.push(m), ...opcoes }),
    dadosIntactos: async () => assert.deepEqual(await retrato(dados), antes, 'a pasta de dados não pode mudar'),
  };
}
const conteudos = async (pasta) => (await retrato(pasta)).map((linha) => linha.split(' ').slice(0, 2).join(' '));
const nomes = (pasta) => readdir(pasta).then((l) => l.sort(), () => []);

test('primeira instalação: copia só o que o manifesto lista, sem temporário e sem tocar nos dados', SO_WINDOWS, async () => {
  const c = await cenario();
  const pacote = await pacoteFalso(c.base, '0.2.0');
  const esperado = await conteudos(pacote);
  await gravar(pacote, { '.env': 'CHAVE=falsa', 'notas.txt': 'não faz parte do pacote' });
  const r = await c.rodar(pacote);
  assert.equal(r.codigo, C.ok, c.logs.join('\n'));
  assert.equal(r.destino, c.atual);
  assert.equal(r.anterior, null);
  assert.deepEqual(await conteudos(c.atual), esperado);
  assert.deepEqual(await nomes(c.programa), ['atual']);
  assert.match(c.logs.join(' '), /dados e exportações não foram lidos nem alterados/);
  await c.dadosIntactos();
});

test('atualização: a nova entra em atual e a anterior fica guardada inteira, uma por atualização', SO_WINDOWS, async () => {
  const c = await cenario();
  const v1 = await pacoteFalso(c.base, '0.2.0');
  const v2 = await pacoteFalso(c.base, '0.3.0');
  const agora = () => new Date('2026-12-07T12:00:00Z');
  assert.equal((await c.rodar(v1)).codigo, C.ok);
  const r = await c.rodar(v2, { agora });
  assert.equal(r.codigo, C.ok, c.logs.join('\n'));
  assert.equal(path.basename(r.anterior), 'anterior-0.2.0-20261207-120000');
  assert.deepEqual(await conteudos(c.atual), await conteudos(v2));
  assert.deepEqual(await conteudos(r.anterior), await conteudos(v1));
  // Mesma data e mesma versao anterior: nunca sobrescreve a copia guardada.
  await c.rodar(v1, { agora });
  const terceira = await c.rodar(v2, { agora });
  assert.equal(path.basename(terceira.anterior), 'anterior-0.2.0-20261207-120000-2');
  assert.deepEqual(await nomes(c.programa), [
    'anterior-0.2.0-20261207-120000', 'anterior-0.2.0-20261207-120000-2', 'anterior-0.3.0-20261207-120000', 'atual',
  ]);
  await c.dadosIntactos();
});

test('falha de validação (pacote alterado, incompleto ou cópia corrompida): a versão instalada fica como estava', SO_WINDOWS, async () => {
  const c = await cenario();
  const v1 = await pacoteFalso(c.base, '0.2.0');
  assert.equal((await c.rodar(v1)).codigo, C.ok);
  const instalada = await retrato(c.atual);

  const alterado = await pacoteFalso(c.base, '0.3.0', 'alterado');
  await writeFile(path.join(alterado, 'runtime', 'node.exe'), 'outro conteúdo');
  const incompleto = await pacoteFalso(c.base, '0.3.0', 'incompleto');
  await rm(path.join(incompleto, 'app', 'src', 'app', 'server.js'));
  const bom = await pacoteFalso(c.base, '0.3.0', 'bom');
  const corromper = async (de, para, modo) => {
    await copyFile(de, para, modo);
    if (para.endsWith('iniciar.cmd')) await writeFile(para, 'corrompido na cópia');
  };
  for (const [origem, opcoes] of [[alterado, {}], [incompleto, {}], [bom, { copiar: corromper }]]) {
    const r = await c.rodar(origem, opcoes);
    assert.equal(r.codigo, C.pacoteInvalido, c.logs.join('\n'));
    assert.deepEqual(await retrato(c.atual), instalada);
    assert.deepEqual(await nomes(c.programa), ['atual'], 'nem anterior nem temporário');
  }
  await c.dadosIntactos();
});

test('manifesto ausente, ilegível ou com caminho perigoso é recusado antes de criar qualquer coisa', SO_WINDOWS, async () => {
  const c = await cenario();
  const base = { caminho: 'iniciar.cmd', bytes: 1, sha256: 'a'.repeat(64) };
  const casos = ['{', JSON.stringify({ arquivos: [] }), JSON.stringify({ versao: '1' })];
  for (const caminho of ['../fora.txt', 'C:/x.txt', '/x.txt', 'a\\b.txt', 'app/../../x', 'app/x.', 'iniciar.cmd', 'manifesto.json']) {
    casos.push(JSON.stringify({ versao: '1', arquivos: [base, { ...base, caminho }] }));
  }
  casos.push(JSON.stringify({ versao: '../1', arquivos: [base] }), JSON.stringify({ versao: '1', arquivos: [base] }));
  for (const [i, texto] of casos.entries()) {
    const pacote = path.join(c.base, `ruim-${i}`);
    await gravar(pacote, { 'manifesto.json': texto });
    assert.equal((await c.rodar(pacote)).codigo, C.pacoteInvalido, texto);
  }
  assert.equal((await c.rodar(path.join(c.base, 'nao-existe'))).codigo, C.pacoteInvalido);
  assert.deepEqual(await nomes(path.join(c.local, 'Programs')), []);
  await c.dadosIntactos();
});

test('com o aplicativo aberto (trava ocupada) recusa sem criar nem mover nada; fechado, instala', SO_WINDOWS, async () => {
  const c = await cenario();
  const v1 = await pacoteFalso(c.base, '0.2.0');
  const v2 = await pacoteFalso(c.base, '0.3.0');
  const nomeTrava = travaDeTeste();
  const aberto = await adquirirTrava(nomeTrava);
  try {
    assert.equal((await c.rodar(v1, { nomeTrava })).codigo, C.aplicativoAberto);
    assert.deepEqual(await nomes(path.join(c.local, 'Programs')), []);
  } finally {
    await aberto.liberar();
  }
  assert.equal((await c.rodar(v1, { nomeTrava })).codigo, C.ok);
  const instalada = await retrato(c.atual);
  const deNovo = await adquirirTrava(nomeTrava);
  try {
    assert.equal((await c.rodar(v2, { nomeTrava })).codigo, C.aplicativoAberto);
    assert.deepEqual(await retrato(c.atual), instalada);
    assert.deepEqual(await nomes(c.programa), ['atual']);
  } finally {
    await deNovo.liberar();
  }
  assert.match(c.logs.join(' '), /Feche a janela/);
  await c.dadosIntactos();
});

test('a trava do instalador é a do aplicativo e é solta no fim, com sucesso ou falha', SO_WINDOWS, async () => {
  for (const arquivo of ['instalacao.js', 'lancar.js']) {
    assert.match(await readFile(path.join(RAIZ, 'desktop', 'portatil', arquivo), 'utf8'), /nomeTrava = nomeDaTravaDoAplicativo\(\)/, arquivo);
  }
  const c = await cenario();
  const nomeTrava = travaDeTeste();
  await c.rodar(await pacoteFalso(c.base, '0.2.0'), { nomeTrava });
  await c.rodar(path.join(c.base, 'nao-existe'), { nomeTrava });
  await c.rodar(await pacoteFalso(c.base, '0.3.0'), { nomeTrava, renomear: async () => { throw new Error('falha simulada'); } });
  const trava = await adquirirTrava(nomeTrava);
  assert.ok(trava, 'a trava tem de estar livre');
  await trava.liberar();
});

const falhar = (quando) => async (de, para) => {
  if (quando(path.basename(de), path.basename(para))) throw Object.assign(new Error('bloqueio simulado'), { code: 'EPERM' });
  await rename(de, para);
};

test('rollback: falha ao colocar a nova, ou conferência final ruim, restaura a anterior', SO_WINDOWS, async () => {
  const c = await cenario();
  const v1 = await pacoteFalso(c.base, '0.2.0');
  const v2 = await pacoteFalso(c.base, '0.3.0');
  assert.equal((await c.rodar(v1)).codigo, C.ok);
  const instalada = await retrato(c.atual);
  const estragarDepois = async (de, para) => {
    await rename(de, para);
    if (path.basename(de).startsWith('instalando-')) await rm(path.join(para, 'runtime', 'node.exe'));
  };
  for (const renomear of [falhar((de) => de.startsWith('instalando-')), estragarDepois, falhar((de) => de === 'atual')]) {
    const r = await c.rodar(v2, { renomear });
    assert.equal(r.codigo, C.falha, c.logs.join('\n'));
    assert.equal(r.anterior, null);
    assert.deepEqual(await retrato(c.atual), instalada);
    assert.deepEqual(await nomes(c.programa), ['atual']);
  }
  assert.match(c.logs.join(' '), /A versão anterior foi restaurada/);
  await c.dadosIntactos();
});

test('se nem a restauração for possível, a versão anterior continua guardada e a mensagem diz onde', SO_WINDOWS, async () => {
  const c = await cenario();
  const v1 = await pacoteFalso(c.base, '0.2.0');
  assert.equal((await c.rodar(v1)).codigo, C.ok);
  const renomear = falhar((de, para) => para === 'atual');
  const r = await c.rodar(await pacoteFalso(c.base, '0.3.0'), { renomear });
  assert.equal(r.codigo, C.restauracaoFalhou, c.logs.join('\n'));
  assert.deepEqual(await conteudos(r.anterior), await conteudos(v1));
  assert.ok(c.logs.join(' ').includes(r.anterior));
  assert.deepEqual(await nomes(c.programa), [path.basename(r.anterior)]);
  await c.dadosIntactos();
});

test('primeira instalação que falha não deixa nada instalado', SO_WINDOWS, async () => {
  const c = await cenario();
  const r = await c.rodar(await pacoteFalso(c.base, '0.2.0'), { renomear: falhar(() => true) });
  assert.equal(r.codigo, C.falha);
  assert.deepEqual(await nomes(c.programa), []);
  await c.dadosIntactos();
});

test('recusa configuração perigosa: sem LOCALAPPDATA, dados misturados ao programa ou ao pacote, e a própria pasta instalada', SO_WINDOWS, async () => {
  const c = await cenario();
  const pacote = await pacoteFalso(c.base, '0.2.0');
  const dentroDosDados = await pacoteFalso(c.dados, '0.2.0', 'pacote-nos-dados');
  const recusar = async (origem, env) => assert.equal((await c.rodar(origem, { env })).codigo, C.configuracao, JSON.stringify(env));
  await recusar(pacote, {});
  await recusar(pacote, { LOCALAPPDATA: 'relativo' });
  await recusar(pacote, { LOCALAPPDATA: c.local, APP_DADOS: 'relativa' });
  await recusar(pacote, { LOCALAPPDATA: c.local, APP_DADOS: path.join(c.programa, 'atual', 'meus-dados') });
  await recusar(pacote, { LOCALAPPDATA: c.local, APP_DADOS: path.join(c.local, 'Programs') });
  await recusar(dentroDosDados, { LOCALAPPDATA: c.local });
  assert.deepEqual(await nomes(path.join(c.local, 'Programs')), []);

  assert.equal((await c.rodar(pacote)).codigo, C.ok);
  const instalada = await retrato(c.atual);
  await recusar(c.atual, { LOCALAPPDATA: c.local });
  assert.deepEqual(await retrato(c.atual), instalada);
});

test('uma junção no lugar da pasta do programa ou de atual é recusada, e o alvo dela não é tocado', SO_WINDOWS, async () => {
  for (const onde of ['programa', 'atual']) {
    const c = await cenario();
    await mkdir(onde === 'programa' ? path.dirname(c.programa) : c.programa, { recursive: true });
    await symlink(c.dados, c[onde], 'junction');
    const r = await c.rodar(await pacoteFalso(c.base, '0.2.0'));
    assert.equal(r.codigo, C.configuracao, onde);
    await c.dadosIntactos();
    await rmdir(c[onde]); // remove so a juncao, antes da limpeza
  }
});

test('o instalador não usa outro processo, shell, PowerShell nem rede', async () => {
  for (const arquivo of ['instalacao.js', 'instalar.js']) {
    const fonte = (await readFile(path.join(RAIZ, 'desktop', 'portatil', arquivo), 'utf8')).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.doesNotMatch(fonte, /child_process|spawn|execFile|powershell|taskkill|tasklist|wmic|node:http|node:net|\bfetch\(/i, arquivo);
  }
});
