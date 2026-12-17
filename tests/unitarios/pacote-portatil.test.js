// Etapa 4 do plano do app instalavel: o pacote portatil (desktop/portatil/). Nenhum download, nenhuma janela do Edge (o Edge e
// FALSO), nenhum PowerShell e nenhuma chamada externa. O pacote montado aqui usa um "Node" FALSO (o de verdade e conferido por
// desktop/portatil/testar-pacote.js, fora desta suite). Temporarios em desktop/.tmp/ (fora do %LOCALAPPDATA%).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, rmdir, writeFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BASE_TEMPORARIA_PADRAO, CODIGOS, nomeDaTravaPadrao } from '../../desktop/ciclo.js';
import { conferirPacote, dependenciasDeProducao, listarArquivos } from '../../desktop/portatil/conferir-pacote.js';
import { NODE_EMBUTIDO, conferirChecksum, gerarPacote, licencaSuplementar } from '../../desktop/portatil/gerar-pacote.js';
import { instalarEAbrirCmd } from '../../desktop/portatil/instalar-e-abrir.js';
import { executarPortatil, iniciarServidorDoPacote, pastaDeDadosDoUsuario } from '../../desktop/portatil/lancar.js';

const SO_WINDOWS = { skip: process.platform !== 'win32' && 'pacote só para Windows' };
const RAIZ = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
const temporarias = [];
after(async () => {
  for (const p of temporarias) await rm(p, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  await rmdir(BASE_TEMPORARIA_PADRAO).catch(() => {});
});
async function baseDeTeste() {
  await mkdir(BASE_TEMPORARIA_PADRAO, { recursive: true });
  const base = await mkdtemp(path.join(BASE_TEMPORARIA_PADRAO, 'pac-'));
  temporarias.push(base);
  return base;
}
const hash = (dados) => createHash('sha256').update(dados).digest('hex');
const vivo = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

/** Downloads falsos (zip, SHASUMS256.txt) e uma extracao falsa, com o checksum coerente. */
async function downloadsFalsos(base) {
  const downloads = path.join(base, 'downloads');
  await mkdir(downloads, { recursive: true });
  const zip = Buffer.from('zip falso');
  const node = { versao: '0.0.0', zip: 'node-falso.zip', pasta: 'node-falso', sha256: hash(zip) };
  await writeFile(path.join(downloads, node.zip), zip);
  await writeFile(path.join(downloads, 'SHASUMS256.txt'), `${node.sha256}  ${node.zip}\n`);
  const chamadas = [];
  const extrair = async ({ destino, pasta }) => {
    chamadas.push(destino);
    await mkdir(path.join(destino, pasta), { recursive: true });
    await writeFile(path.join(destino, pasta, 'node.exe'), 'node falso');
    await writeFile(path.join(destino, pasta, 'LICENSE'), 'licença do Node (falsa)');
  };
  return { downloads, node, extrair, chamadas };
}

// ------------------------------------------------------------------------------------------ checksum
test('o checksum precisa constar uma vez no SHASUMS256.txt, bater com o arquivo e com o valor fixado', () => {
  const a = 'a'.repeat(64);
  const b = 'b'.repeat(64);
  const ok = { shasums: `${a}  x.zip\n${b}  y.zip\n`, nomeDoZip: 'x.zip', obtido: a, fixado: a };
  assert.equal(conferirChecksum(ok), a);
  assert.throws(() => conferirChecksum({ ...ok, obtido: b }), /NÃO corresponde/);
  assert.throws(() => conferirChecksum({ ...ok, fixado: b }), /valor fixado/);
  assert.throws(() => conferirChecksum({ ...ok, nomeDoZip: 'z.zip' }), /não confirmado/);
  assert.throws(() => conferirChecksum({ ...ok, shasums: `${a}  x.zip\n${a}  x.zip\n` }), /não confirmado/);
  assert.equal(NODE_EMBUTIDO.versao, '24.23.0');
  assert.match(NODE_EMBUTIDO.sha256, /^[0-9a-f]{64}$/);
});

test('com checksum errado ou downloads ausentes nada é extraído nem criado', async () => {
  const base = await baseDeTeste();
  const f = await downloadsFalsos(base);
  const saida = path.join(base, 'saida');
  await assert.rejects(gerarPacote({ saida, downloads: f.downloads, node: { ...f.node, sha256: '0'.repeat(64) }, extrair: f.extrair }), /valor fixado/);
  await assert.rejects(gerarPacote({ saida, downloads: path.join(base, 'vazio'), node: f.node, extrair: f.extrair }), /faltam/);
  assert.deepEqual(f.chamadas, []);
  assert.equal(existsSync(saida), false);
});

// ------------------------------------------------------------------------------------------ montagem e conteudo
test('o pacote leva só o necessário para produção, passa na verificação e não é sobrescrito', SO_WINDOWS, async () => {
  const base = await baseDeTeste();
  const f = await downloadsFalsos(base);
  const saida = path.join(base, 'saida');
  const r = await gerarPacote({ saida, downloads: f.downloads, node: f.node, extrair: f.extrair });
  const { arquivos } = await listarArquivos(r.destino);
  const dependencias = (await dependenciasDeProducao(RAIZ)).map((d) => d.nome);

  assert.deepEqual((await readdir(saida)), [path.basename(r.destino)], 'nenhum staging sobra');
  assert.deepEqual((await conferirPacote(r.destino, { dependencias })).problemas, []);
  assert.deepEqual((await readdir(path.join(r.destino, 'app', 'node_modules'))).sort(), [...dependencias].sort());
  assert.deepEqual(arquivos.filter((a) => a.startsWith('app/desktop/')), [
    'app/desktop/ciclo.js', 'app/desktop/portatil/area-de-trabalho.js', 'app/desktop/portatil/atalho.js', 'app/desktop/portatil/buscar-dados-pessoais.js', 'app/desktop/portatil/corda-de-vida.js',
    'app/desktop/portatil/criar-atalho.js', 'app/desktop/portatil/iniciar.js', 'app/desktop/portatil/instalacao.js', 'app/desktop/portatil/instalar.js', 'app/desktop/portatil/lancar.js',
  ]);
  assert.ok(!arquivos.some((a) => /(^|\/)(tests|docs|exemplos|simulacao)\/|\.env|\.xlsx$|CLAUDE\.md|servidor-teste/.test(a.replace(/^app\/node_modules\/.*/, ''))));
  assert.deepEqual(r.semArquivoDeLicenca, ['worker-f']);
  assert.match(await readFile(path.join(r.destino, 'licencas', 'DEPENDENCIAS.txt'), 'utf8'), /worker-f .* NÃO traz arquivo/);
  const manifesto = JSON.parse(await readFile(path.join(r.destino, 'manifesto.json'), 'utf8'));
  assert.equal(manifesto.node.sha256, f.node.sha256);
  assert.equal(manifesto.arquivos.length, arquivos.length - 1);
  await assert.rejects(gerarPacote({ saida, downloads: f.downloads, node: f.node, extrair: f.extrair }), /já existe/);
});

test('a verificação acusa .env, dados, exportações, cache, backups, .git, planilha, temporário, chave e arquivo alterado', SO_WINDOWS, async () => {
  const base = await baseDeTeste();
  const f = await downloadsFalsos(base);
  const r = await gerarPacote({ saida: path.join(base, 'saida'), downloads: f.downloads, node: f.node, extrair: f.extrair });
  const dependencias = (await dependenciasDeProducao(RAIZ)).map((d) => d.nome);
  const chaveFalsa = `AIza${'x'.repeat(35)}`;
  const intrusos = {
    'app/.env': 'A=1', 'app/dados/x.json': '{}', 'app/exportacoes/r.xlsx': 'x', 'app/cache/m.json': '{}', 'app/src/backups/a.js': '',
    'app/.git/config': '', 'app/src/x.tmp': '', 'app/node_modules/fflate/chave.js': `const k = '${chaveFalsa}';`,
    'app/node_modules/outra/index.js': '', 'notas.md': '',
    'app/preferencias/selecao-municipios.json': '{}', 'app/src/selecao-municipios.corrompido-20260101-000000-000.json': '{}',
  };
  for (const [relativo, conteudo] of Object.entries(intrusos)) {
    const alvo = path.join(r.destino, relativo);
    await mkdir(path.dirname(alvo), { recursive: true });
    await writeFile(alvo, conteudo);
  }
  await writeFile(path.join(r.destino, 'app', 'src', 'app', 'env.js'), '// alterado depois de gerado');
  const texto = (await conferirPacote(r.destino, { dependencias })).problemas.join('\n');
  for (const esperado of [
    /arquivo proibido: app\/\.env/, /pasta proibida: app\/dados/, /pasta proibida: app\/exportacoes/, /arquivo proibido: app\/exportacoes\/r\.xlsx/,
    /pasta proibida: app\/cache/, /pasta proibida: app\/src\/backups/, /pasta proibida: app\/\.git/, /arquivo proibido: app\/src\/x\.tmp/,
    /chave do Google: app\/node_modules\/fflate\/chave\.js/, /fora da lista permitida: app\/node_modules\/outra/, /fora da lista permitida: notas\.md/,
    /difere do manifesto: app\/src\/app\/env\.js/,
    /pasta proibida: app\/preferencias/, /arquivo proibido: app\/preferencias\/selecao-municipios\.json/,
    /arquivo proibido: app\/src\/selecao-municipios\.corrompido-/,
  ]) assert.match(texto, esperado);
});

test('o pacote gerado leva o armazenamento da seleção (código) e o LEIA-ME diz onde ela fica, sem nenhum arquivo de seleção', SO_WINDOWS, async () => {
  const base = await baseDeTeste();
  const f = await downloadsFalsos(base);
  const r = await gerarPacote({ saida: path.join(base, 'saida'), downloads: f.downloads, node: f.node, extrair: f.extrair });
  const { arquivos } = await listarArquivos(r.destino);
  assert.ok(arquivos.includes('app/src/app/selecao-armazenamento.js'));
  assert.ok(!arquivos.some((a) => /(^|\/)preferencias\/|selecao-municipios/.test(a)));
  const leiaMe = await readFile(path.join(r.destino, 'LEIA-ME.txt'), 'utf8');
  assert.match(leiaMe, /preferencias\\selecao-municipios\.json/);
  assert.doesNotMatch(leiaMe, /não é mantida depois de fechar/);
});

test('o pacote leva o comando da busca de dados pessoais, que usa o Node do pacote (sem npm) e o LEIA-ME o explica', SO_WINDOWS, async () => {
  const base = await baseDeTeste();
  const f = await downloadsFalsos(base);
  const r = await gerarPacote({ saida: path.join(base, 'saida'), downloads: f.downloads, node: f.node, extrair: f.extrair });
  const { arquivos } = await listarArquivos(r.destino);
  for (const caminho of ['buscar-dados-pessoais.cmd', 'app/desktop/portatil/buscar-dados-pessoais.js', 'app/src/app/busca-dados-pessoais.js', 'app/src/app/busca-dados-pessoais-cli.js']) {
    assert.ok(arquivos.includes(caminho), caminho);
  }
  const cmd = await readFile(path.join(r.destino, 'buscar-dados-pessoais.cmd'), 'utf8');
  assert.match(cmd, /"%~dp0runtime\\node\.exe" "%~dp0app\\desktop\\portatil\\buscar-dados-pessoais\.js" %\*/);
  assert.match(cmd, /\r\npause\r\n/, 'pausa sempre, para a pessoa ler o resultado');
  assert.doesNotMatch(cmd, /\bnpm\b|npx|powershell|wmic|tasklist|taskkill/i);
  const leiaMe = await readFile(path.join(r.destino, 'LEIA-ME.txt'), 'utf8');
  assert.match(leiaMe, /buscar-dados-pessoais\.cmd/);
  assert.match(leiaMe, /não precisa de npm/);
  assert.match(leiaMe, /NÃO comprova a identidade/);
  assert.match(leiaMe, /Não é resposta a titular nem parecer jurídico/);
  assert.match(leiaMe, /O termo digitado NÃO é gravado/);
  const manifesto = JSON.parse(await readFile(path.join(r.destino, 'manifesto.json'), 'utf8'));
  assert.ok(manifesto.arquivos.some((a) => a.caminho === 'buscar-dados-pessoais.cmd'), 'o manifesto (e portanto o instalador) inclui o comando');
  // O comando e obrigatorio: sem ele a verificacao do pacote acusa.
  const dependencias = (await dependenciasDeProducao(RAIZ)).map((d) => d.nome);
  await rm(path.join(r.destino, 'buscar-dados-pessoais.cmd'));
  assert.match((await conferirPacote(r.destino, { dependencias })).problemas.join('\n'), /arquivo obrigatório ausente: buscar-dados-pessoais\.cmd/);
});

test('o pacote leva o instalar-e-abrir.cmd, listado no manifesto, e o LEIA-ME manda começar por ele', SO_WINDOWS, async () => {
  const base = await baseDeTeste();
  const f = await downloadsFalsos(base);
  const r = await gerarPacote({ saida: path.join(base, 'saida'), downloads: f.downloads, node: f.node, extrair: f.extrair });
  assert.equal(await readFile(path.join(r.destino, 'instalar-e-abrir.cmd'), 'utf8'), instalarEAbrirCmd());
  const manifesto = JSON.parse(await readFile(path.join(r.destino, 'manifesto.json'), 'utf8'));
  for (const caminho of ['instalar-e-abrir.cmd', 'app/desktop/portatil/atalho.js', 'app/desktop/portatil/area-de-trabalho.js', 'app/desktop/portatil/criar-atalho.js']) {
    assert.ok(manifesto.arquivos.some((a) => a.caminho === caminho), caminho);
  }
  const leiaMe = await readFile(path.join(r.destino, 'LEIA-ME.txt'), 'utf8');
  assert.match(leiaMe, /2\. Dê dois cliques em instalar-e-abrir\.cmd, nesta pasta\./);
  assert.match(leiaMe, /Se algo falhar, ele para, explica e não abre o aplicativo/);
  assert.match(leiaMe, /cria o atalho "Consulta de Prefeituras"/);
  assert.match(leiaMe, /O atalho só abre o aplicativo: não reinstala nada/);
  assert.match(leiaMe, /Isso inclui o atalho não poder ser criado/);
  assert.match(leiaMe, /não o crie à mão e não abra o aplicativo por outro caminho/);
  assert.doesNotMatch(leiaMe, /criar à mão|COMO CRIAR O ATALHO|Sem o atalho, use/);
  assert.match(leiaMe, /Para instalar sem abrir: dê dois cliques em instalar\.cmd/);
  const dependencias = (await dependenciasDeProducao(RAIZ)).map((d) => d.nome);
  assert.deepEqual((await conferirPacote(r.destino, { dependencias })).problemas, []);
});

// ------------------------------------------------------------------------------------------ licenca do worker-f
const TEXTO_DA_LICENCA = 'worker-f-LICENCA-MIT-do-repositorio.txt';
const NOTA_DA_LICENCA = 'worker-f-PROVENIENCIA.txt';

test('o pacote leva o texto MIT do worker-f e a nota de proveniência em licencas/, sem tocar na biblioteca', SO_WINDOWS, async () => {
  const base = await baseDeTeste();
  const f = await downloadsFalsos(base);
  const r = await gerarPacote({ saida: path.join(base, 'saida'), downloads: f.downloads, node: f.node, extrair: f.extrair });
  const ler = (...partes) => readFile(path.join(...partes), 'utf8');
  for (const nome of [TEXTO_DA_LICENCA, NOTA_DA_LICENCA]) {
    assert.equal(await ler(r.destino, 'licencas', nome), await ler(RAIZ, 'desktop', 'portatil', 'licencas', nome), nome);
  }

  const texto = (await ler(r.destino, 'licencas', TEXTO_DA_LICENCA)).replace(/\s+/g, ' ');
  for (const trecho of [
    /^MIT License Copyright \(c\) 2018 gitlab\.com\/catamphetamine /, /Permission is hereby granted, free of charge/,
    /shall be included in all copies or substantial portions of the Software/, /THE SOFTWARE IS PROVIDED "AS IS"/, /DEALINGS IN THE SOFTWARE\. $/,
  ]) assert.match(texto, trecho);

  const nota = (await ler(r.destino, 'licencas', NOTA_DA_LICENCA)).replace(/\s+/g, ' ');
  for (const trecho of [
    /worker-f 0\.1\.20/, /NÃO faz parte daquele pacote/, /metadados npm da versão 0\.1\.20 declaram a licença MIT/,
    /tag v0\.1\.20 do repositório oficial não continha o arquivo LICENSE/, /obtido do ramo main do repositório oficial e foi criado depois daquela versão/,
    /NÃO é parecer jurídico/, /confirmada antes de qualquer distribuição comercial/,
  ]) assert.match(nota, trecho);

  assert.match(await ler(r.destino, 'licencas', 'DEPENDENCIAS.txt'), /worker-f 0\.1\.20 .*NÃO traz arquivo.*obtido à parte.*antes da distribuição comercial/);
  assert.match(await ler(r.destino, 'LEIA-ME.txt'), /licencas\\worker-f-PROVENIENCIA\.txt/);

  // A biblioteca no pacote é a instalada, sem arquivo acrescentado.
  const noPacote = (await listarArquivos(path.join(r.destino, 'app', 'node_modules', 'worker-f'))).arquivos;
  assert.deepEqual(noPacote, (await listarArquivos(path.join(RAIZ, 'node_modules', 'worker-f'))).arquivos);
  assert.ok(!noPacote.some((a) => /LICEN[CS]|COPYING|PROVENIENCIA/i.test(a)));

  const dependencias = (await dependenciasDeProducao(RAIZ)).map((d) => d.nome);
  for (const nome of [TEXTO_DA_LICENCA, NOTA_DA_LICENCA]) await rm(path.join(r.destino, 'licencas', nome));
  const problemas = (await conferirPacote(r.destino, { dependencias })).problemas.join('\n');
  assert.match(problemas, /licença de worker-f ausente: licencas\/worker-f-LICENCA-MIT-do-repositorio\.txt/);
  assert.match(problemas, /licença de worker-f ausente: licencas\/worker-f-PROVENIENCIA\.txt/);
});

test('a licença guardada vale só para o worker-f 0.1.20: outra versão interrompe a geração', async () => {
  assert.equal(licencaSuplementar({ nome: 'worker-f', versao: '0.1.20' }).texto, TEXTO_DA_LICENCA);
  assert.equal(licencaSuplementar({ nome: 'fflate', versao: '0.8.3' }), null);
  assert.throws(() => licencaSuplementar({ nome: 'worker-f', versao: '0.1.25' }), /vale só para a versão 0\.1\.20/);
  const travada = (await dependenciasDeProducao(RAIZ)).find((d) => d.nome === 'worker-f');
  assert.equal(travada.versao, '0.1.20');
});

// ------------------------------------------------------------------------------------------ pasta de dados e ciclo
test('a pasta de dados é por usuário, fora do pacote, e a configuração inválida é recusada', () => {
  const pacote = 'C:\\Apps\\Consulta';
  assert.equal(pastaDeDadosDoUsuario({ LOCALAPPDATA: 'C:\\U\\AppData\\Local' }, pacote), 'C:\\U\\AppData\\Local\\ConsultaPrefeituras');
  assert.equal(pastaDeDadosDoUsuario({ LOCALAPPDATA: 'C:\\U', APP_DADOS: 'D:\\meus' }, pacote), 'D:\\meus');
  assert.throws(() => pastaDeDadosDoUsuario({ APP_DADOS: 'relativa' }, pacote), /caminho absoluto/);
  assert.throws(() => pastaDeDadosDoUsuario({}, pacote), /LOCALAPPDATA ausente/);
  assert.throws(() => pastaDeDadosDoUsuario({ APP_DADOS: 'c:\\apps\\consulta\\dados' }, pacote), /dentro da pasta do aplicativo/);
  assert.notEqual(nomeDaTravaPadrao('u', 'consulta-prefeituras'), nomeDaTravaPadrao('u'));
});

test('o ciclo do pacote mantém a pasta de dados e apaga só os temporários', SO_WINDOWS, async () => {
  const base = await baseDeTeste();
  const appDados = path.join(base, 'local', 'ConsultaPrefeituras');
  const logs = [];
  const visto = {};
  const r = await executarPortatil({
    env: { LOCALAPPDATA: path.join(base, 'local') },
    raizDoPacote: path.join(base, 'pacote'),
    nomeTrava: `\\\\.\\pipe\\cp-pac-${process.pid}-${Date.now()}`,
    localizar: () => 'C:\\falso\\msedge.exe',
    intervaloMs: 40,
    estabilidadeMs: 120,
    log: (m) => logs.push(m),
    iniciarServidor: async ({ env, appDados: recebida }) => {
      Object.assign(visto, { env, recebida });
      await mkdir(path.join(recebida, 'dados'), { recursive: true });
      await writeFile(path.join(recebida, 'dados', 'fica.json'), '{}');
      const filho = new EventEmitter();
      filho.exitCode = null;
      filho.signalCode = null;
      return { filho, pid: 1, porta: 1, url: 'http://127.0.0.1:1/', nome: 'Servidor do aplicativo', fechar: async () => true };
    },
    abrirEdge: (executavel, argumentos) => {
      visto.perfil = argumentos.find((a) => a.startsWith('--user-data-dir=')).slice('--user-data-dir='.length);
      const trava = path.join(visto.perfil, 'lockfile');
      mkdirSync(visto.perfil, { recursive: true });
      writeFileSync(trava, '');
      const processo = new EventEmitter();
      processo.pid = 2;
      setTimeout(() => { rmSync(trava, { force: true }); processo.emit('exit', 0); }, 150);
      return processo;
    },
  });
  assert.equal(r.codigo, CODIGOS.ok, logs.join('\n'));
  assert.equal(visto.recebida, appDados);
  assert.equal(visto.env.APP_DADOS, appDados);
  assert.ok(visto.perfil.startsWith(path.join(appDados, 'tmp')));
  assert.equal(existsSync(path.join(appDados, 'tmp')), false);
  assert.equal(existsSync(path.join(appDados, 'dados', 'fica.json')), true);
  assert.doesNotMatch(logs.join(' ').replace(/durante a validação do protótipo/, ''), /protótipo/);
});

test('APP_DADOS inválida: o aplicativo não inicia nada', async () => {
  const logs = [];
  const r = await executarPortatil({ env: { APP_DADOS: 'x' }, log: (m) => logs.push(m), iniciarServidor: () => assert.fail('não deveria iniciar') });
  assert.equal(r.codigo, CODIGOS.erroDeConfiguracao);
  assert.match(logs.join(' '), /caminho absoluto/);
});

// ------------------------------------------------------------------------------------------ servidor e corda de vida
const pedir = (url) => new Promise((resolve, reject) => {
  http.get(url, { agent: false }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); }).on('error', reject);
});

test('o iniciador do pacote sobe o servidor numa porta livre e o encerra (isolado, sem rede)', SO_WINDOWS, async () => {
  const base = await baseDeTeste();
  const env = { ...process.env, APP_DADOS: path.join(base, 'app') };
  for (const nome of ['DADOS_DIR', 'EXPORT_DIR', 'CACHE_DIR', 'PREFERENCIAS_DIR', 'ENV_FILE', 'GOOGLE_MAPS_ROUTES_API_KEY', 'GOOGLE_ROTAS_ATIVO', 'NODE_OPTIONS']) delete env[nome];
  const linhas = [];
  const s = await iniciarServidorDoPacote({
    env,
    raizDoApp: RAIZ,
    preCarregar: [pathToFileURL(path.join(RAIZ, 'desktop', 'simulacao', 'isolamento.js')).href],
    ambienteExtra: { ENV_FILE: path.join(base, 'nao-existe.env'), GOOGLE_ROTAS_ATIVO: 'nao' },
    aoEvento: (l) => linhas.push(l),
  });
  try {
    assert.equal(await pedir(s.url), 200);
    assert.ok(linhas.some((l) => l.includes('isolamento-ativo')));
  } finally {
    assert.equal(await s.fechar(), true);
  }
  assert.equal(vivo(s.pid), false);
});

test('corda de vida: o processo se encerra quando o pipe de entrada fecha', { ...SO_WINDOWS, timeout: 30_000 }, async () => {
  const corda = pathToFileURL(path.join(RAIZ, 'desktop', 'portatil', 'corda-de-vida.js')).href;
  const filho = spawn(process.execPath, ['--import', corda, '-e', 'setInterval(() => {}, 1000); console.log("pronto")'], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
  const saiu = new Promise((resolve) => filho.once('exit', resolve));
  await new Promise((resolve) => filho.stdout.once('data', resolve));
  filho.stdin.end();
  assert.equal(await saiu, 0);
});

// ------------------------------------------------------------------------------------------ estatico
test('o código que vai no pacote não usa a simulação, não tem dependências nem endereço fora de 127.0.0.1', async () => {
  for (const arquivo of ['lancar.js', 'iniciar.js', 'corda-de-vida.js', 'instalacao.js', 'instalar.js', 'buscar-dados-pessoais.js']) {
    const fonte = (await readFile(path.join(RAIZ, 'desktop', 'portatil', arquivo), 'utf8')).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    for (const [, origem] of fonte.matchAll(/(?:from |import\()'([^']+)'/g)) {
      assert.ok(/^(node:|\.\.?\/)|^(read|write)-excel-file\/node$/.test(origem), `${arquivo}: import ${origem}`);
      assert.doesNotMatch(origem, /simulacao|servidor-teste/, arquivo);
    }
    for (const [url] of fonte.matchAll(/https?:\/\/[^'"`\s)]+/g)) assert.match(url, /^http:\/\/127\.0\.0\.1/, `${arquivo}: ${url}`);
    assert.doesNotMatch(fonte, /AIza|node:https|node:dns|\bfetch\(/, arquivo);
  }
});
