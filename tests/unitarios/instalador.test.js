// Etapa 5a: instalacao por usuario (desktop/portatil/instalacao.js). TUDO em pastas temporarias (desktop/.tmp/), com um
// LOCALAPPDATA FALSO e pacotes FALSOS. Nao instala nada de verdade, nao inicia o aplicativo, nao abre janela e nao usa a rede.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, link, mkdir, mkdtemp, readdir, readFile, rename, rm, rmdir, stat, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BASE_TEMPORARIA_PADRAO, adquirirTrava } from '../../desktop/ciclo.js';
import { CODIGOS_DA_INSTALACAO as C, instalar } from '../../desktop/portatil/instalacao.js';
import { instalarEAbrirCmd } from '../../desktop/portatil/instalar-e-abrir.js';
import { bytesDoAtalho, criarAtalhos, locaisDoAtalho, NOME_DO_ATALHO } from '../../desktop/portatil/atalho.js';
import { CHAVE, CHAVE_DA_PAGINA_DE_CODIGO, lerValor, localizarAreaDeTrabalho, resolverCaminho, textoDoReg } from '../../desktop/portatil/area-de-trabalho.js';
import { regFalso, respostaDoReg } from './apoio-atalho.js';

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

// ------------------------------------------------------------------------------------------ instalar-e-abrir.cmd
// O .cmd roda de verdade, no cmd.exe, com o instalador de verdade, mas: LOCALAPPDATA FALSO, trava de teste, um msedge.exe que e
// so um arquivo vazio e um iniciar.js / iniciar.cmd FALSOS, que anotam a chamada em vez de abrir o aplicativo.
let nodeDeTeste = null;
async function copiaDoNode() {
  if (!nodeDeTeste) {
    await mkdir(BASE_TEMPORARIA_PADRAO, { recursive: true });
    const pasta = await mkdtemp(path.join(BASE_TEMPORARIA_PADRAO, 'inst-node-'));
    temporarias.push(pasta);
    nodeDeTeste = path.join(pasta, 'node.exe');
    await copyFile(process.execPath, nodeDeTeste);
  }
  return nodeDeTeste;
}

async function pacoteQueRoda(pasta, versao) {
  const atalho = pathToFileURL(path.join(RAIZ, 'desktop', 'portatil', 'atalho.js')).href;
  const apoio = pathToFileURL(path.join(RAIZ, 'tests', 'unitarios', 'apoio-atalho.js')).href;
  const arquivos = {
    'iniciar.cmd': ['@echo off', `>>"%REGISTRO%" echo abrir ${versao}`, 'exit /b %CODIGO_DO_APP%', ''].join('\r\n'),
    'app/src/app/server.js': `// servidor ${versao}`,
    'app/desktop/portatil/iniciar.js': [
      "import { appendFileSync, renameSync } from 'node:fs';",
      "appendFileSync(process.env.REGISTRO, (process.argv.includes('--verificar') ? 'verificar' : 'sem --verificar') + '\\r\\n');",
      // Simula o antivirus tirando o executavel do lugar depois da conferencia: o passo seguinte nem consegue iniciar.
      // Outro processo (ex.: antivirus) pode segurar o node.exe por um instante (EBUSY): insiste por ate 10 s antes de desistir.
      "for (let i = 0; process.env.TIRAR_O_NODE; i += 1) {",
      "  try { renameSync(process.execPath, process.execPath + '.fora'); break; }",
      "  catch (e) { if (!['EBUSY', 'EPERM'].includes(e.code) || i >= 100) throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100); }",
      "}",
      'process.exitCode = Number(process.env.CODIGO_DA_VERIFICACAO);',
    ].join('\n'),
    'app/desktop/portatil/atalho.js': '// os scripts deste pacote falso usam o atalho.js do projeto',
    'app/desktop/portatil/area-de-trabalho.js': '// idem, com a consulta ao Windows simulada',
    'app/desktop/portatil/criar-atalho.js': [
      "import { appendFileSync } from 'node:fs';",
      `import { criarAtalhos } from '${atalho}';`,
      `import { opcoesFalsas } from '${apoio}';`,
      'const r = await criarAtalhos({ ...opcoesFalsas(), log: (m) => console.log(m) });',
      "appendFileSync(process.env.REGISTRO, 'atalho ' + r.atalhos.length + '\\r\\n');",
      'process.exitCode = r.codigo;',
    ].join('\n'),
    'app/desktop/portatil/instalar.js': [
      "import { appendFileSync } from 'node:fs';",
      "import path from 'node:path';",
      "import { fileURLToPath } from 'node:url';",
      `import { instalarComAtalho } from '${atalho}';`,
      `import { opcoesFalsas } from '${apoio}';`,
      "appendFileSync(process.env.REGISTRO, (process.argv.includes('--com-atalho') ? 'instalar' : 'instalar SEM atalho') + '\\r\\n');",
      'if (process.env.CODIGO_FORCADO) process.exitCode = Number(process.env.CODIGO_FORCADO);',
      'else {',
      "  const origem = path.resolve(fileURLToPath(new URL('../../../', import.meta.url)));",
      '  const r = await instalarComAtalho({ ...opcoesFalsas(), origem, env: { ...process.env }, nomeTrava: process.env.TRAVA_DE_TESTE, log: (m) => console.log(m) });',
      '  process.exitCode = r.codigo;',
      '}',
    ].join('\n'),
  };
  await gravar(pasta, arquivos);
  await mkdir(path.join(pasta, 'runtime'), { recursive: true });
  await link(await copiaDoNode(), path.join(pasta, 'runtime', 'node.exe'));
  const lista = [];
  for (const caminho of [...Object.keys(arquivos), 'runtime/node.exe']) {
    const conteudo = await readFile(path.join(pasta, caminho));
    lista.push({ caminho, bytes: conteudo.length, sha256: hash(conteudo) });
  }
  await writeFile(path.join(pasta, 'manifesto.json'), JSON.stringify({ versao, arquivos: lista }));
  await writeFile(path.join(pasta, 'instalar-e-abrir.cmd'), instalarEAbrirCmd());
  return pasta;
}

async function cenarioDoCmd() {
  const c = await cenario();
  const comEdge = path.join(c.base, 'arquivos de programas (x86)');
  await gravar(comEdge, { 'Microsoft/Edge/Application/msedge.exe': '' });
  const registro = path.join(c.base, 'registro.txt');
  const nomeTrava = travaDeTeste();
  // USERPROFILE e APPDATA sempre falsos: o Windows entrega os reais a um processo filho que nao os receba. A consulta sobre a
  // Area de trabalho e sempre simulada (apoio-atalho.js); o valor configurado vem de REG_VALOR.
  const perfil = path.join(c.base, 'perfil');
  const roaming = path.join(perfil, 'AppData', 'Roaming');
  const pastasDoAtalho = locaisDoAtalho({ APPDATA: roaming }, path.join(perfil, 'Desktop')).map((l) => l.pasta);
  for (const pasta of pastasDoAtalho) await mkdir(pasta, { recursive: true });
  const atalhos = pastasDoAtalho.map((pasta) => path.join(pasta, `${NOME_DO_ATALHO}.lnk`));
  const executar = async (cmd, { edge = comEdge, extra = {} } = {}) => {
    await writeFile(registro, '');
    // Ambiente minimo e explicito: nada do ambiente real alem do necessario para o cmd.exe e o Node rodarem.
    const env = {
      SystemRoot: process.env.SystemRoot, ComSpec: process.env.ComSpec, TEMP: c.base, TMP: c.base,
      LOCALAPPDATA: c.local, APPDATA: roaming, USERPROFILE: perfil, 'ProgramFiles(x86)': edge, ProgramFiles: edge, ProgramW6432: edge,
      REGISTRO: registro, TRAVA_DE_TESTE: nomeTrava, CODIGO_DA_VERIFICACAO: '0', CODIGO_DO_APP: '0',
      REG_VALOR: '%USERPROFILE%\\Desktop', ...extra,
    };
    const resultado = await new Promise((resolve, reject) => {
      const filho = spawn(process.env.ComSpec, ['/d', '/s', '/c', `""${cmd}""`], { env, cwd: c.base, windowsVerbatimArguments: true, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      let saida = '';
      filho.stdout.on('data', (d) => { saida += d; });
      filho.stderr.on('data', (d) => { saida += d; });
      filho.once('error', reject);
      filho.once('close', (codigo) => resolve({ codigo, saida }));
    });
    const passos = (await readFile(registro, 'utf8')).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    return { ...resultado, passos };
  };
  return { ...c, nomeTrava, executar, atalhos, semEdge: path.join(c.base, 'sem-edge') };
}
const LENTO = { ...SO_WINDOWS, timeout: 180_000 };

test('instalar-e-abrir: instala por cima, guarda a anterior e abre; no segundo clique só abre', LENTO, async () => {
  const c = await cenarioDoCmd();
  const antiga = await pacoteFalso(c.base, '0.2.0');
  assert.equal((await c.rodar(antiga)).codigo, C.ok);
  // Espacos, acento, parenteses e "&" no caminho: o .cmd acha o pacote pela propria pasta.
  const pacote = await pacoteQueRoda(path.join(c.base, 'área de trabalho (cópia) & cia'), '0.3.0');
  const cmd = path.join(pacote, 'instalar-e-abrir.cmd');

  const primeira = await c.executar(cmd);
  assert.deepEqual(primeira.passos, ['verificar', 'instalar', 'abrir 0.3.0'], primeira.saida);
  assert.equal(primeira.codigo, 0, primeira.saida);
  const pastas = await nomes(c.programa);
  assert.equal(pastas.length, 2, pastas.join(', '));
  assert.match(pastas[0], /^anterior-0\.2\.0-/);
  assert.equal(pastas[1], 'atual');
  assert.deepEqual(await conteudos(path.join(c.programa, pastas[0])), await conteudos(antiga));
  assert.equal(JSON.parse(await readFile(path.join(c.atual, 'manifesto.json'), 'utf8')).versao, '0.3.0');

  const instalada = await retrato(c.atual);
  const segunda = await c.executar(cmd);
  assert.deepEqual(segunda.passos, ['verificar', 'atalho 2', 'abrir 0.3.0'], segunda.saida);
  assert.match(segunda.saida, /ja esta instalada/);
  assert.deepEqual(await nomes(c.programa), pastas, 'nenhuma anterior-* nova');
  assert.deepEqual(await retrato(c.atual), instalada);
  await c.dadosIntactos();
});

test('instalar-e-abrir: se o instalador recusa ou falha, o aplicativo não é aberto e a versão instalada não muda', LENTO, async () => {
  const c = await cenarioDoCmd();
  assert.equal((await c.rodar(await pacoteFalso(c.base, '0.2.0'))).codigo, C.ok);
  const instalada = await retrato(c.atual);
  const pacote = await pacoteQueRoda(path.join(c.base, 'pacote-novo'), '0.3.0');
  const cmd = path.join(pacote, 'instalar-e-abrir.cmd');

  const aberto = await adquirirTrava(c.nomeTrava);
  try {
    const r = await c.executar(cmd);
    assert.deepEqual(r.passos, ['verificar', 'instalar'], r.saida);
    assert.equal(r.codigo, C.aplicativoAberto, r.saida);
    assert.match(r.saida, /a instalacao nao terminou \(codigo 3\)/);
    assert.match(r.saida, /O aplicativo nao foi aberto/);
  } finally {
    await aberto.liberar();
  }
  for (const codigo of [1, 2, 4]) {
    const r = await c.executar(cmd, { extra: { CODIGO_FORCADO: String(codigo) } });
    assert.deepEqual(r.passos, ['verificar', 'instalar'], r.saida);
    assert.equal(r.codigo, codigo, r.saida);
  }
  const grave = await c.executar(cmd, { extra: { CODIGO_FORCADO: '5' } });
  assert.deepEqual(grave.passos, ['verificar', 'instalar']);
  assert.equal(grave.codigo, C.restauracaoFalhou);
  assert.match(grave.saida, /NAO APAGUE NENHUMA PASTA/);

  assert.deepEqual(await retrato(c.atual), instalada);
  assert.deepEqual(await nomes(c.programa), ['atual']);
  await c.dadosIntactos();
});

test('instalar-e-abrir: pré-requisito não atendido para antes de instalar qualquer coisa', LENTO, async () => {
  const c = await cenarioDoCmd();
  const pacote = await pacoteQueRoda(path.join(c.base, 'pacote'), '0.3.0');
  const cmd = path.join(pacote, 'instalar-e-abrir.cmd');

  const naoRoda = await c.executar(cmd, { extra: { CODIGO_DA_VERIFICACAO: '1' } });
  assert.deepEqual(naoRoda.passos, ['verificar'], naoRoda.saida);
  assert.equal(naoRoda.codigo, 2);
  assert.match(naoRoda.saida, /nao rodou ou nao passou na conferencia/);
  assert.match(naoRoda.saida, /nao tente contornar/);

  const semEdge = await c.executar(cmd, { edge: c.semEdge });
  assert.deepEqual(semEdge.passos, ['verificar'], semEdge.saida);
  assert.equal(semEdge.codigo, 1);
  assert.match(semEdge.saida, /Microsoft Edge nao foi encontrado/);

  // Nao o node.exe: o Windows pode manter travado por um instante um executavel que acabou de rodar.
  await rm(path.join(pacote, 'app', 'desktop', 'portatil', 'instalar.js'));
  const incompleto = await c.executar(cmd);
  assert.deepEqual(incompleto.passos, []);
  assert.equal(incompleto.codigo, 2);
  assert.match(incompleto.saida, /faltam arquivos do pacote/);

  assert.deepEqual(await nomes(path.join(c.local, 'Programs')), []);
  await c.dadosIntactos();
});

test('instalar-e-abrir: instalador que diz ter terminado sem deixar o aplicativo não leva a abrir nada', LENTO, async () => {
  const c = await cenarioDoCmd();
  const pacote = await pacoteQueRoda(path.join(c.base, 'pacote'), '0.3.0');
  const r = await c.executar(path.join(pacote, 'instalar-e-abrir.cmd'), { extra: { CODIGO_FORCADO: '0' } });
  assert.deepEqual(r.passos, ['verificar', 'instalar'], r.saida);
  assert.equal(r.codigo, 4);
  assert.match(r.saida, /o aplicativo instalado nao foi encontrado/);
});

test('instalar-e-abrir: funciona ao lado da pasta do pacote e devolve o código de saída do aplicativo', LENTO, async () => {
  const c = await cenarioDoCmd();
  const fora = path.join(c.base, 'pasta com espaço');
  await pacoteQueRoda(path.join(fora, 'ConsultaPrefeituras-portatil-0.3.0-win-x64'), '0.3.0');
  const cmd = path.join(fora, 'atalho.cmd');
  await writeFile(cmd, instalarEAbrirCmd('ConsultaPrefeituras-portatil-0.3.0-win-x64'));
  const r = await c.executar(cmd, { extra: { CODIGO_DO_APP: '6' } });
  assert.deepEqual(r.passos, ['verificar', 'instalar', 'abrir 0.3.0'], r.saida);
  assert.equal(r.codigo, 6);
  await c.dadosIntactos();
});

test('instalar-e-abrir: sem PowerShell, administrador, rede, caminho fixo, dados nem comandos que copiem ou apaguem', () => {
  const texto = instalarEAbrirCmd();
  const comandos = texto.split('\r\n').filter((l) => !/^echo/.test(l)).join('\n');
  assert.doesNotMatch(texto, /powershell|pwsh|runas|Zone\.Identifier|Unblock/i);
  assert.doesNotMatch(comandos, /\b(del|erase|rd|rmdir|copy|xcopy|robocopy|move|ren|rename|reg|curl|bitsadmin|certutil|taskkill|tasklist|wmic|icacls|attrib)\b/i);
  assert.doesNotMatch(texto, /https?:|\.env|exportacoes|\\dados|[A-Za-z]:\\|Users\\/i);
  assert.doesNotMatch(texto, /[^\x09\x0a\x0d\x20-\x7e]/, 'só ASCII');
  assert.doesNotMatch(texto, /[^\r]\n/, 'só CRLF');
  assert.throws(() => instalarEAbrirCmd('..\\fora'), /subpasta inválida/);
  assert.throws(() => instalarEAbrirCmd('a" & b'), /subpasta inválida/);
});

// Politica: bloqueio ou falha => o aplicativo NAO e iniciado e NAO fica instalacao parcial. O iniciar.cmd destes pacotes falsos
// anota "abrir" quando e chamado.
const naoIniciou = (r, rotulo) => {
  assert.ok(!r.passos.some((p) => p.startsWith('abrir')), `${rotulo}: o aplicativo foi iniciado\n${r.saida}`);
  assert.notEqual(r.codigo, 0, rotulo);
  assert.doesNotMatch(r.saida, /Abrindo o aplicativo/, rotulo);
};
const nadaInstalado = async (c, rotulo) => assert.deepEqual(await nomes(path.join(c.local, 'Programs')), [], `${rotulo}: ficou instalação parcial`);
const semAtalhos = async (c, rotulo) => {
  for (const atalho of c.atalhos) await assert.rejects(stat(atalho), { code: 'ENOENT' }, `${rotulo}: sobrou atalho`);
};

test('instalar-e-abrir: Área de trabalho padrão => atalho nela, instala e abre', LENTO, async () => {
  const c = await cenarioDoCmd();
  const pacote = await pacoteQueRoda(path.join(c.base, 'pacote'), '0.3.1');
  const r = await c.executar(path.join(pacote, 'instalar-e-abrir.cmd'));
  assert.deepEqual(r.passos, ['verificar', 'instalar', 'abrir 0.3.1'], r.saida);
  assert.equal(r.codigo, 0, r.saida);
  const esperado = bytesDoAtalho(path.join(c.atual, 'iniciar.cmd'));
  for (const atalho of c.atalhos) assert.deepEqual(await readFile(atalho), esperado);
  await c.dadosIntactos();
});

for (const [rotulo, configurar] of [
  ['OneDrive da empresa, com acento e espaços', (c) => ({ pasta: path.join(c.base, 'perfil', 'OneDrive - Empresa Fictícia', 'Área de Trabalho'), extra: { REG_VALOR: '%USERPROFILE%\\OneDrive - Empresa Fictícia\\Área de Trabalho' } })],
  ['variável do OneDrive', (c) => ({ pasta: path.join(c.base, 'od', 'Desktop'), extra: { REG_VALOR: '%OneDriveCommercial%\\Desktop', OneDriveCommercial: path.join(c.base, 'od') } })],
  ['caminho fixo fora do perfil', (c) => ({ pasta: path.join(c.base, 'redirecionadas', 'maria', 'Mesa'), extra: { REG_VALOR: path.join(c.base, 'redirecionadas', 'maria', 'Mesa') } })],
]) {
  test(`instalar-e-abrir: Área de trabalho redirecionada (${rotulo}) => atalho na pasta configurada, e nada em %USERPROFILE%\\Desktop`, LENTO, async () => {
    const c = await cenarioDoCmd();
    const { pasta, extra } = configurar(c);
    await mkdir(pasta, { recursive: true });
    const pacote = await pacoteQueRoda(path.join(c.base, 'pacote'), '0.3.1');
    const cmd = path.join(pacote, 'instalar-e-abrir.cmd');
    const r = await c.executar(cmd, { extra });
    assert.deepEqual(r.passos, ['verificar', 'instalar', 'abrir 0.3.1'], r.saida);
    assert.deepEqual(await nomes(pasta), [`${NOME_DO_ATALHO}.lnk`]);
    assert.deepEqual(await readFile(path.join(pasta, `${NOME_DO_ATALHO}.lnk`)), bytesDoAtalho(path.join(c.atual, 'iniciar.cmd')));
    // %USERPROFILE%\Desktop existe neste cenario, de proposito: nao pode receber nada.
    assert.deepEqual(await nomes(path.dirname(c.atalhos[1])), []);
    const denovo = await c.executar(cmd, { extra });
    assert.deepEqual(denovo.passos, ['verificar', 'atalho 2', 'abrir 0.3.1'], denovo.saida);
    await c.dadosIntactos();
  });
}

for (const [rotulo, extra, motivo] of [
  ['a pasta configurada não existe', (c) => ({ REG_VALOR: path.join(c.base, 'onedrive-desconectado', 'Desktop') }), /a pasta n.o est. dispon.vel/],
  ['o Windows não deixa consultar', () => ({ REG_VALOR: '' }), /o Windows n.o deixou consultar/],
  ['o caminho usa uma variável que não existe', () => ({ REG_VALOR: '%OneDriveCommercial%\\Desktop' }), /a vari.vel %OneDriveCommercial%, que n.o existe/],
  ['o caminho configurado não é absoluto', () => ({ REG_VALOR: 'Desktop' }), /o caminho configurado n.o . v.lido/],
]) {
  test(`instalar-e-abrir: Área de trabalho indisponível (${rotulo}) => nada instalado, nenhum atalho, aplicativo não iniciado`, LENTO, async () => {
    const c = await cenarioDoCmd();
    const pacote = await pacoteQueRoda(path.join(c.base, 'pacote'), '0.3.1');
    const r = await c.executar(path.join(pacote, 'instalar-e-abrir.cmd'), { extra: extra(c) });
    naoIniciou(r, rotulo);
    assert.deepEqual(r.passos, ['verificar', 'instalar'], r.saida);
    assert.equal(r.codigo, 6, r.saida);
    assert.match(r.saida, motivo);
    assert.match(r.saida, /Nada foi instalado nem alterado/);
    await nadaInstalado(c, rotulo);
    // Sem caminho alternativo: %USERPROFILE%\Desktop existe e continua vazia, e o Menu Iniciar tambem.
    await semAtalhos(c, rotulo);
    await c.dadosIntactos();
  });
}

for (const [rotulo, falha, motivo] of [
  ['gravação recusada no primeiro local', 'bloqueia:Start Menu', /Menu Iniciar\): o Windows n.o deixou criar \(EPERM\)/],
  ['gravação recusada só no segundo local', 'bloqueia:\\Desktop\\Consulta', /de trabalho\): o Windows n.o deixou criar \(EPERM\)/],
  ['atalho removido logo depois de gravado', 'some', /logo depois de gravado/],
  ['erro inesperado ao gravar o atalho', 'erro', /falha simulada/],
]) {
  test(`instalar-e-abrir: ${rotulo} => a instalação é desfeita e o aplicativo não é iniciado`, LENTO, async () => {
    const c = await cenarioDoCmd();
    const pacote = await pacoteQueRoda(path.join(c.base, 'pacote'), '0.3.1');
    const cmd = path.join(pacote, 'instalar-e-abrir.cmd');

    const r = await c.executar(cmd, { extra: { FALHA_DO_ATALHO: falha } });
    naoIniciou(r, rotulo);
    assert.equal(r.codigo, 6, r.saida);
    assert.match(r.saida, motivo);
    assert.match(r.saida, /PAROU: o atalho do aplicativo nao pode ser criado e conferido. O aplicativo nao foi aberto/);
    await nadaInstalado(c, rotulo);
    await semAtalhos(c, rotulo);

    const denovo = await c.executar(cmd, { extra: { FALHA_DO_ATALHO: falha } });
    naoIniciou(denovo, `${rotulo}, segundo clique`);
    await nadaInstalado(c, `${rotulo}, segundo clique`);

    // Controle: sem a falha, o MESMO pacote instala e abre. Prova que era a falha que impedia.
    const semFalha = await c.executar(cmd);
    assert.deepEqual(semFalha.passos, ['verificar', 'instalar', 'abrir 0.3.1'], semFalha.saida);
    await c.dadosIntactos();
  });
}

test('instalar-e-abrir: atualização em que o atalho falha => a versão anterior volta, idêntica, sem sobras', LENTO, async () => {
  const c = await cenarioDoCmd();
  assert.equal((await c.rodar(await pacoteFalso(c.base, '0.3.0'))).codigo, C.ok);
  const anterior = await retrato(c.atual);
  const pacote = await pacoteQueRoda(path.join(c.base, 'pacote'), '0.3.1');
  const r = await c.executar(path.join(pacote, 'instalar-e-abrir.cmd'), { extra: { FALHA_DO_ATALHO: 'bloqueia:\\Desktop\\Consulta' } });
  naoIniciou(r, 'atualização');
  assert.equal(r.codigo, 6, r.saida);
  assert.match(r.saida, /A vers.o anterior foi restaurada/);
  assert.deepEqual(await nomes(c.programa), ['atual'], 'sem anterior-* e sem instalando-*');
  assert.deepEqual(await retrato(c.atual), anterior);
  await semAtalhos(c, 'atualização');
  await c.dadosIntactos();
});

test('instalar-e-abrir: versão já instalada e atalho bloqueado => não abre e não mexe na instalação', LENTO, async () => {
  const c = await cenarioDoCmd();
  const pacote = await pacoteQueRoda(path.join(c.base, 'pacote'), '0.3.1');
  const cmd = path.join(pacote, 'instalar-e-abrir.cmd');
  assert.equal((await c.executar(cmd)).codigo, 0);
  const instalada = await retrato(c.atual);
  await rm(c.atalhos[1]);
  const r = await c.executar(cmd, { extra: { FALHA_DO_ATALHO: 'bloqueia:\\Desktop\\Consulta' } });
  naoIniciou(r, 'já instalada');
  assert.deepEqual(r.passos, ['verificar', 'atalho 0'], r.saida);
  assert.equal(r.codigo, 6, r.saida);
  assert.match(r.saida, /ja estava instalada antes deste clique e nao foi alterada/);
  assert.deepEqual(await retrato(c.atual), instalada);
});

test('instalar-e-abrir: arquivo alheio com o nome do atalho => nada instalado, arquivo intacto, aplicativo não iniciado', LENTO, async () => {
  const c = await cenarioDoCmd();
  await writeFile(c.atalhos[1], 'atalho de outra coisa');
  const pacote = await pacoteQueRoda(path.join(c.base, 'pacote'), '0.3.1');
  const r = await c.executar(path.join(pacote, 'instalar-e-abrir.cmd'));
  naoIniciou(r, 'arquivo alheio');
  assert.equal(r.codigo, 6, r.saida);
  assert.equal(await readFile(c.atalhos[1], 'utf8'), 'atalho de outra coisa');
  await assert.rejects(stat(c.atalhos[0]), { code: 'ENOENT' });
  await nadaInstalado(c, 'arquivo alheio');
});

test('instalar-e-abrir: executável tirado do lugar antes de conferir o atalho => para e o aplicativo não é iniciado', LENTO, async () => {
  const c = await cenarioDoCmd();
  const pacote = await pacoteQueRoda(path.join(c.base, 'pacote'), '0.3.1');
  const cmd = path.join(pacote, 'instalar-e-abrir.cmd');
  assert.equal((await c.executar(cmd)).codigo, 0);
  const r = await c.executar(cmd, { extra: { TIRAR_O_NODE: '1' } });
  assert.deepEqual(r.passos, ['verificar'], r.saida);
  naoIniciou(r, 'executável ausente');
  assert.equal(r.codigo, 6, r.saida);
});

for (const arquivo of ['atalho.js', 'area-de-trabalho.js', 'criar-atalho.js']) {
  test(`instalar-e-abrir: pacote sem o ${arquivo} => para antes de instalar e o aplicativo não é iniciado`, LENTO, async () => {
    const c = await cenarioDoCmd();
    const pacote = await pacoteQueRoda(path.join(c.base, 'pacote'), '0.3.1');
    await rm(path.join(pacote, 'app', 'desktop', 'portatil', arquivo));
    const r = await c.executar(path.join(pacote, 'instalar-e-abrir.cmd'));
    assert.deepEqual(r.passos, []);
    naoIniciou(r, arquivo);
    assert.equal(r.codigo, 2, r.saida);
    await nadaInstalado(c, arquivo);
  });
}

// ------------------------------------------------------------------------------------------ atalhos do usuario
async function cenarioDoAtalho({ pastas = ['Area', 'Menu'] } = {}) {
  const c = await cenario();
  const env = { LOCALAPPDATA: c.local, APPDATA: path.join(c.base, 'roaming') };
  const [menu, area] = locaisDoAtalho(env, path.join(c.base, 'area')).map((l) => l.pasta);
  if (pastas.includes('Menu')) await mkdir(menu, { recursive: true });
  if (pastas.includes('Area')) await mkdir(area, { recursive: true });
  const nome = `${NOME_DO_ATALHO}.lnk`;
  const mensagens = [];
  return { ...c, env, menu, area, mensagens, noMenu: path.join(menu, nome), naArea: path.join(area, nome),
    criar: (extra = {}) => criarAtalhos({ env, localizar: async () => area, log: (m) => mensagens.push(m), ...extra }) };
}

test('atalho: cria no Menu Iniciar e na Área de trabalho, apontando para o iniciar.cmd instalado; repetir não muda nada', SO_WINDOWS, async () => {
  const c = await cenarioDoAtalho();
  assert.equal((await c.rodar(await pacoteFalso(c.base, '0.3.1'))).codigo, C.ok);
  const r = await c.criar();
  assert.deepEqual(r, { codigo: 0, atalhos: [c.noMenu, c.naArea] });
  const bytes = await readFile(c.naArea);
  assert.deepEqual(bytes, bytesDoAtalho(path.join(c.atual, 'iniciar.cmd')));
  assert.ok(bytes.includes(Buffer.from(path.join(c.atual, 'iniciar.cmd'), 'utf16le')));
  const antes = [(await stat(c.noMenu)).mtimeMs, (await stat(c.naArea)).mtimeMs];
  assert.deepEqual(await c.criar(), r);
  assert.deepEqual([(await stat(c.noMenu)).mtimeMs, (await stat(c.naArea)).mtimeMs], antes);
  await c.dadosIntactos();
});

test('atalho: pasta inexistente ou arquivo alheio com o mesmo nome => falha sem gravar nada', SO_WINDOWS, async () => {
  const semArea = await cenarioDoAtalho({ pastas: ['Menu'] });
  assert.equal((await semArea.rodar(await pacoteFalso(semArea.base, '0.3.1'))).codigo, C.ok);
  assert.deepEqual(await semArea.criar(), { codigo: 1, atalhos: [] });
  assert.deepEqual(await readdir(semArea.menu), []);
  await assert.rejects(stat(semArea.area), { code: 'ENOENT' });

  const c = await cenarioDoAtalho();
  assert.equal((await c.rodar(await pacoteFalso(c.base, '0.3.1'))).codigo, C.ok);
  await writeFile(c.naArea, 'de outra pessoa');
  assert.deepEqual(await c.criar(), { codigo: 1, atalhos: [] });
  assert.equal(await readFile(c.naArea, 'utf8'), 'de outra pessoa');
  assert.deepEqual(await readdir(c.menu), []);
  assert.match(c.mensagens.join('\n'), /já existe outro arquivo/);
});

test('atalho: sem o aplicativo instalado não cria nada; na primeira recusa para, sem tentar o outro local', SO_WINDOWS, async () => {
  const c = await cenarioDoAtalho();
  assert.deepEqual(await c.criar(), { codigo: 1, atalhos: [] });
  assert.deepEqual(await readdir(c.area), []);
  assert.equal((await c.rodar(await pacoteFalso(c.base, '0.3.1'))).codigo, C.ok);
  const tentativas = [];
  const r = await c.criar({ gravar: async (caminho) => { tentativas.push(caminho); throw Object.assign(new Error('negado'), { code: 'EPERM' }); } });
  assert.deepEqual(r, { codigo: 1, atalhos: [] });
  assert.deepEqual(tentativas, [c.noMenu]);
  assert.match(c.mensagens.join('\n'), /não deixou criar \(EPERM\).*não tente contornar/);
});

test('atalho: recusa no segundo local desfaz o primeiro; atalho que some depois de gravado é falha', SO_WINDOWS, async () => {
  const c = await cenarioDoAtalho();
  assert.equal((await c.rodar(await pacoteFalso(c.base, '0.3.1'))).codigo, C.ok);
  const recusaNaArea = async (caminho, bytes, opcoes) => {
    if (caminho === c.naArea) throw Object.assign(new Error('negado'), { code: 'EPERM' });
    return writeFile(caminho, bytes, opcoes);
  };
  assert.deepEqual(await c.criar({ gravar: recusaNaArea }), { codigo: 1, atalhos: [] });
  assert.deepEqual([await readdir(c.menu), await readdir(c.area)], [[], []]);
  assert.deepEqual(await c.criar({ gravar: async () => {} }), { codigo: 1, atalhos: [] });
  assert.match(c.mensagens.join('\n'), /logo depois de gravado/);
});

test('atalho: o Windows abre o .lnk gerado, inclusive com espaço, "&" e acento no caminho (alvo falso)', LENTO, async () => {
  const c = await cenario();
  for (const nome of ['simples', 'área (cópia) & cia']) {
    const pasta = path.join(c.base, nome, 'atual');
    await gravar(pasta, { 'iniciar.cmd': '@echo off\r\n>"%~dp0marca.txt" echo abriu\r\nexit\r\n' });
    const atalho = path.join(c.base, nome, 'teste.lnk');
    await writeFile(atalho, bytesDoAtalho(path.join(pasta, 'iniciar.cmd')));
    const codigo = await new Promise((resolve) => {
      const filho = spawn(process.env.ComSpec, ['/d', '/s', '/c', `"start "" /min /wait "${atalho}""`], { windowsVerbatimArguments: true, windowsHide: true, stdio: 'ignore' });
      const prazo = setTimeout(() => { filho.kill(); resolve('tempo esgotado'); }, 30_000);
      filho.once('exit', (saida) => { clearTimeout(prazo); resolve(saida); });
    });
    assert.equal(codigo, 0, nome);
    assert.equal((await readFile(path.join(pasta, 'marca.txt'), 'utf8')).trim(), 'abriu', nome);
  }
  assert.throws(() => bytesDoAtalho('\\\\servidor\\pasta\\iniciar.cmd'), /disco local/);
});

// ------------------------------------------------------------------------------------------ onde fica a Area de trabalho
const ENV_DO_REG = Object.freeze({ SystemRoot: 'C:\\Windows', USERPROFILE: 'C:\\Users\\joao', OneDriveCommercial: 'D:\\OneDrive - Órgão' });
const REG_EXE = 'C:\\Windows\\System32\\reg.exe';
const achar = (valor, opcoes) => localizarAreaDeTrabalho({ env: ENV_DO_REG, executar: regFalso(valor, opcoes) });

test('área de trabalho: lê o caminho padrão e os redirecionados (OneDrive, variável, rede), com acento', async () => {
  assert.equal(await achar('%USERPROFILE%\\Desktop'), 'C:\\Users\\joao\\Desktop');
  assert.equal(await achar('%userprofile%\\OneDrive - Empresa\\Área de Trabalho'), 'C:\\Users\\joao\\OneDrive - Empresa\\Área de Trabalho');
  assert.equal(await achar('C:\\Users\\joão\\OneDrive - Fundação\\Área de Trabalho'), 'C:\\Users\\joão\\OneDrive - Fundação\\Área de Trabalho');
  assert.equal(await achar('%OneDriveCommercial%\\Desktop'), 'D:\\OneDrive - Órgão\\Desktop');
  assert.equal(await achar('\\\\servidor\\usuarios\\joao\\Desktop'), '\\\\servidor\\usuarios\\joao\\Desktop');
});

test('área de trabalho: os bytes com acento são lidos pela página de código que o Windows informa', async () => {
  // Bytes escritos à mão (não dependem da tabela do módulo): "Área ção Ó" nas páginas 850 e 437, e em UTF-8.
  const pagina = (numero) => regFalso('', { pagina: numero });
  const em850 = Buffer.from([0xb5, 0x72, 0x65, 0x61, 0x20, 0x87, 0xc6, 0x6f, 0x20, 0xe0]);
  assert.equal(await textoDoReg(ENV_DO_REG, em850, pagina('850')), 'Área ção Ó');
  assert.equal(await textoDoReg(ENV_DO_REG, Buffer.from([0x82, 0xa0, 0xa1]), pagina('437')), 'éáí');
  assert.equal(await textoDoReg(ENV_DO_REG, Buffer.from('Área ção Ó', 'utf8'), pagina('65001')), 'Área ção Ó');
  await assert.rejects(textoDoReg(ENV_DO_REG, em850, pagina('65001')), /formato esperado/);
  await assert.rejects(textoDoReg(ENV_DO_REG, em850, pagina('932')), /página de código do Windows \(932\) não é reconhecida/);
});

test('área de trabalho: resposta inválida é erro, nunca um caminho presumido', async () => {
  const cabecalho = 'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders';
  const linha = '    Desktop    REG_SZ    E:\\Mesa';
  assert.equal(lerValor(`\r\n${cabecalho}\r\n${linha}\r\n\r\n`, CHAVE, 'Desktop'), 'E:\\Mesa');
  for (const resposta of [
    '', 'ERRO: o sistema não encontrou a chave', `${cabecalho}\r\n`, linha,
    `HKEY_CURRENT_USER\\Outra\r\n${linha}`, `${cabecalho}\\Sub\r\n${linha}`,
    `${cabecalho}\r\n    Personal    REG_SZ    E:\\Mesa`, `${cabecalho}\r\n${linha}\r\n${linha}`, `${cabecalho}\r\n${linha}\r\nsobra`,
  ]) assert.throws(() => lerValor(resposta, CHAVE, 'Desktop'), /formato esperado/, JSON.stringify(resposta));
  assert.throws(() => lerValor(`${cabecalho}\r\n    Desktop    REG_DWORD    0x1`, CHAVE, 'Desktop'), /não é um texto/);
  // Caractere que a página 850 não tem chega como "?": para, em vez de procurar outra pasta.
  await assert.rejects(achar('C:\\Users\\joao\\Ω\\Desktop'), /não é válido/);
  assert.throws(() => resolverCaminho('%NaoExiste%\\Desktop', ENV_DO_REG), /variável %NaoExiste%/);
  for (const valor of ['', 'Desktop', '..\\Desktop', 'C:Desktop', '\\\\?\\C:\\Desktop', 'C:\\Desk"top']) {
    await assert.rejects(achar(valor), /não é válido/, valor);
  }
});

test('área de trabalho: só reg query do valor Desktop (e da página de código, se houver acento), sem arquivo', async () => {
  const semAcento = [];
  await achar('%USERPROFILE%\\Desktop', { chamadas: semAcento });
  assert.deepEqual(semAcento, [[REG_EXE, ['query', CHAVE, '/v', 'Desktop']]]);
  const comAcento = [];
  await achar('%USERPROFILE%\\Área de Trabalho', { chamadas: comAcento });
  assert.deepEqual(comAcento, [[REG_EXE, ['query', CHAVE, '/v', 'Desktop']], [REG_EXE, ['query', CHAVE_DA_PAGINA_DE_CODIGO, '/v', 'OEMCP']]]);

  const opcoesUsadas = [];
  await localizarAreaDeTrabalho({ env: ENV_DO_REG, executar: (exe, args, opcoes, fim) => { opcoesUsadas.push(opcoes); fim(null, respostaDoReg(CHAVE, 'Desktop', 'C:\\Mesa')); } });
  assert.deepEqual(opcoesUsadas, [{ windowsHide: true, timeout: 15_000, encoding: 'buffer' }]);

  // Sem arquivo temporário: o módulo nem importa acesso a disco.
  const fonte = await readFile(path.join(RAIZ, 'desktop', 'portatil', 'area-de-trabalho.js'), 'utf8');
  assert.deepEqual([...fonte.matchAll(/^import .* from '([^']+)';/gm)].map((m) => m[1]), ['node:child_process', 'node:path']);

  let tentativas = 0;
  const bloqueado = (exe, args, opcoes, fim) => { tentativas += 1; fim(Object.assign(new Error('bloqueado'), { code: 1 })); };
  await assert.rejects(localizarAreaDeTrabalho({ env: ENV_DO_REG, executar: bloqueado }), /o Windows não deixou consultar/);
  assert.equal(tentativas, 1, 'sem segunda tentativa nem outro meio');
  await assert.rejects(localizarAreaDeTrabalho({ env: {}, executar: bloqueado }), /pasta do Windows/);
});
