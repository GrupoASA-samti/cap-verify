/**
 * O caminho real de "abrir sem janela preta", com processos de verdade: um processo-pai faz o papel do iniciar.cmd e TERMINA;
 * o aplicativo (servidor real do projeto, isolado e com fontes SIMULADAS) tem de continuar; fechar o Edge (falso) tem de
 * encerrar tudo. Nao abre janela, nao usa rede externa. Nao cobre o console do Windows nem o Edge de verdade.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { adquirirTrava, CODIGOS } from '../../desktop/ciclo.js';
import { ARQUIVO_DE_REGISTRO } from '../../desktop/portatil/lancar.js';

const RAIZ = fileURLToPath(new URL('../../', import.meta.url));
// APP_EM_TESTE = pasta app/ de um pacote: roda o teste com os arquivos DELE (e com o node.exe dele, se for usado para rodar).
const APP = process.env.APP_EM_TESTE ?? RAIZ;
const url = (raiz, ...partes) => JSON.stringify(pathToFileURL(path.join(raiz, ...partes)).href);
const pausa = (ms) => new Promise((ok) => setTimeout(ok, ms));
const vivo = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const situacao = (porta) => new Promise((ok) => {
  http.get({ host: '127.0.0.1', port: porta, path: '/', agent: false }, (r) => { r.resume(); ok(r.statusCode); }).on('error', () => ok(null));
});
async function ate(condicao, ms = 30_000) {
  for (const fim = Date.now() + ms; Date.now() < fim; await pausa(100)) if (await condicao()) return true;
  return false;
}

test('o processo que abriu sai, o servidor continua; fechar o Edge encerra tudo, sem sobrar processo', { skip: process.platform !== 'win32', timeout: 120_000 }, async (t) => {
  await mkdir(path.join(RAIZ, 'desktop', '.tmp'), { recursive: true });
  const base = await mkdtemp(path.join(RAIZ, 'desktop', '.tmp', 'oculto-'));
  const fechar = path.join(base, 'fechar-o-edge');
  t.after(async () => { // se algo falhar, o "Edge" falso fecha e o aplicativo se encerra pelo caminho normal
    await writeFile(fechar, '');
    await pausa(500);
    await rm(base, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  });
  const appDados = path.join(base, 'dados-do-usuario');
  const info = path.join(base, 'info.json');
  const trava = `\\\\.\\pipe\\cp-oculto-${process.pid}-${Date.now()}`;
  // "Edge" falso: processo de verdade, que mantem o lockfile no perfil ate o teste mandar fechar.
  const edge = "const fs=require('node:fs'),p=require('node:path');const[perfil,fechar]=process.argv.slice(1);fs.mkdirSync(perfil,{recursive:true});const l=p.join(perfil,'lockfile');fs.writeFileSync(l,'');setInterval(()=>{if(fs.existsSync(fechar)){fs.rmSync(l,{force:true});process.exit(0);}},100);";
  await writeFile(path.join(base, 'aplicativo.mjs'), `
    import { spawn } from 'node:child_process';
    import { writeFileSync } from 'node:fs';
    import { executarPortatil, iniciarServidorDoPacote } from ${url(APP, 'desktop', 'portatil', 'lancar.js')};
    const r = await executarPortatil({
      raizDoPacote: ${JSON.stringify(path.join(base, 'pacote'))}, nomeTrava: ${JSON.stringify(trava)}, intervaloMs: 50, estabilidadeMs: 200,
      log: (m) => process.stderr.write(m + '\\n'), aoAbrirJanela: () => process.send({ pronto: true }),
      localizar: () => 'C:\\\\falso\\\\msedge.exe',
      iniciarServidor: async ({ env, travaDoServidor }) => {
        const servidor = await iniciarServidorDoPacote({
          env, travaDoServidor, sessao: true, preCarregar: [${url(RAIZ, 'desktop', 'simulacao', 'isolamento.js')}],
          ambienteExtra: { ENV_FILE: ${JSON.stringify(path.join(base, 'inexistente.env'))}, GOOGLE_ROTAS_ATIVO: 'nao' },
        });
        writeFileSync(${JSON.stringify(info)}, JSON.stringify({ porta: servidor.porta, servidor: servidor.pid, aplicativo: process.pid }));
        return servidor;
      },
      abrirEdge: (executavel, argumentos) => spawn(process.execPath, ['-e', ${JSON.stringify(edge)}, argumentos.find((a) => a.startsWith('--user-data-dir=')).slice('--user-data-dir='.length), ${JSON.stringify(fechar)}], { stdio: 'ignore', windowsHide: true }),
    });
    process.exitCode = r.codigo;
  `);
  await writeFile(path.join(base, 'pai.mjs'), `
    import { abrirSemJanela } from ${url(APP, 'desktop', 'portatil', 'lancar.js')};
    process.exitCode = await abrirSemJanela({ env: process.env, raizDoPacote: ${JSON.stringify(path.join(base, 'pacote'))}, argumentos: [${JSON.stringify(path.join(base, 'aplicativo.mjs'))}], log: console.log });
  `);

  const pai = spawn(process.execPath, [path.join(base, 'pai.mjs')], { env: { ...process.env, APP_DADOS: appDados }, stdio: 'ignore', windowsHide: true });
  const codigoDoPai = await new Promise((ok) => pai.once('exit', ok));
  assert.equal(codigoDoPai, CODIGOS.ok);
  const { porta, servidor, aplicativo } = JSON.parse(await readFile(info, 'utf8'));
  await pausa(1_000);
  assert.equal(vivo(aplicativo), true, 'o aplicativo continua depois de o processo que o abriu sair');
  assert.equal(vivo(servidor), true);
  assert.equal(await situacao(porta), 401, 'o servidor responde (sem a sessão, recusa)');

  await writeFile(fechar, '');
  assert.equal(await ate(() => !vivo(servidor) && !vivo(aplicativo)), true, 'fechar o Edge encerra o servidor e o aplicativo');
  assert.equal(await situacao(porta), null);
  const livre = await adquirirTrava(trava);
  assert.ok(livre, 'a trava de instância única foi solta');
  await livre.liberar();
  assert.equal(existsSync(path.join(appDados, 'tmp')), false, 'temporários apagados');

  const registro = await readFile(path.join(appDados, ARQUIVO_DE_REGISTRO), 'utf8');
  assert.match(registro, /Janela fechada/);
  for (const proibido of ['entrar?c=', base, appDados, process.env.USERPROFILE]) assert.ok(!registro.includes(proibido), `fora do registro: ${proibido}`);
});

test('falha do servidor: o registro não recebe a saída de erro nem caminhos', { skip: process.platform !== 'win32', timeout: 60_000 }, async (t) => {
  const { executarPortatil, iniciarServidorDoPacote } = await import('../../desktop/portatil/lancar.js');
  await mkdir(path.join(RAIZ, 'desktop', '.tmp'), { recursive: true });
  const base = await mkdtemp(path.join(RAIZ, 'desktop', '.tmp', 'oculto-falha-'));
  t.after(() => rm(base, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const registro = [];
  const detalhes = [];
  const r = await executarPortatil({
    env: { ...process.env, APP_DADOS: path.join(base, 'dados') }, raizDoPacote: path.join(base, 'pacote'),
    nomeTrava: `\\\\.\\pipe\\cp-oculto-falha-${process.pid}-${Date.now()}`, localizar: () => 'C:\\falso\\msedge.exe',
    log: (m) => registro.push(m), detalhar: (d) => detalhes.push(d),
    // modulo inexistente: o Node do servidor sai imprimindo o caminho completo
    iniciarServidor: ({ env }) => iniciarServidorDoPacote({ env, preCarregar: [pathToFileURL(path.join(base, 'nao-existe.js')).href] }),
  });
  assert.equal(r.codigo, CODIGOS.servidor);
  assert.match(detalhes.join('\n'), /nao-existe/, 'o modo visível recebe o detalhe');
  assert.doesNotMatch(registro.join('\n'), /nao-existe|oculto-falha|Users/i);
});

// O iniciar.js de verdade, nos dois modos, com as pastas do Windows apontadas para um lugar SEM Edge: nada e aberto nem iniciado.
test('iniciar.js: sem Edge, o modo oculto mostra onde está o registro e --visivel mostra o motivo na tela', { skip: process.platform !== 'win32', timeout: 60_000 }, async (t) => {
  // fora do projeto: rodando do codigo-fonte, a "pasta do pacote" e a pasta acima do projeto, e os dados nao podem ficar nela
  const base = await mkdtemp(path.join(os.tmpdir(), 'oculto-iniciar-'));
  t.after(() => rm(base, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }));
  const trocadas = ['programfiles', 'programfiles(x86)', 'programw6432', 'localappdata', 'app_dados'];
  const env = {
    ...Object.fromEntries(Object.entries(process.env).filter(([nome]) => !trocadas.includes(nome.toLowerCase()))),
    ProgramFiles: base, 'ProgramFiles(x86)': base, ProgramW6432: base, LOCALAPPDATA: base, APP_DADOS: path.join(base, 'dados'),
  };
  const iniciar = (...argumentos) => new Promise((ok) => {
    const filho = spawn(process.execPath, [path.join(APP, 'desktop', 'portatil', 'iniciar.js'), ...argumentos], { env, windowsHide: true });
    let saida = '';
    filho.stdout.on('data', (d) => { saida += d; });
    filho.stderr.on('data', (d) => { saida += d; });
    filho.once('close', (codigo) => ok({ codigo, saida }));
  });
  const oculto = await iniciar();
  assert.equal(oculto.codigo, CODIGOS.edgeAusente, oculto.saida);
  assert.match(oculto.saida, /Edge.*não foi encontrado[\s\S]*O aplicativo não abriu\. Detalhes em: .*aplicativo\.log/);
  const registro = path.join(base, 'dados', ARQUIVO_DE_REGISTRO);
  assert.match(await readFile(registro, 'utf8'), /^\d{4}-\d\d-\d\dT[\d:.]+Z O Microsoft Edge/);
  const antes = await readFile(registro, 'utf8');
  const visivel = await iniciar('--visivel');
  assert.equal(visivel.codigo, CODIGOS.edgeAusente, visivel.saida);
  assert.match(visivel.saida, /Edge.*não foi encontrado/);
  assert.equal(await readFile(registro, 'utf8'), antes, 'o modo visível escreve na tela, não no registro');
});
