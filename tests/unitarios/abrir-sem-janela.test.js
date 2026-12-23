/**
 * Abrir sem janela preta (desktop/portatil/lancar.js: abrirSemJanela). Filhos FALSOS (node -e): nao abre janela do Edge, nao
 * sobe o aplicativo e usa so pastas temporarias.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { ARQUIVO_DE_REGISTRO, AVISO_DE_QUEDA, abrirSemJanela } from '../../desktop/portatil/lancar.js';
import { CODIGOS, executarPrototipo } from '../../desktop/ciclo.js';

async function abrir(t, script) {
  const base = await mkdtemp(path.join(os.tmpdir(), 'sem-janela-'));
  t.after(() => rm(base, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  const mensagens = [];
  const appDados = path.join(base, 'dados-do-usuario');
  const codigo = await abrirSemJanela({
    env: { ...process.env, APP_DADOS: appDados }, raizDoPacote: path.join(base, 'pacote'), argumentos: ['-e', script], log: (m) => mensagens.push(m),
  });
  return { codigo, mensagens, registro: path.join(appDados, ARQUIVO_DE_REGISTRO) };
}

test('devolve 0 quando o filho avisa que a janela abriu, sem esperar ele terminar', async (t) => {
  // O filho so termina 3 s depois de avisar: quem abriu nao pode ficar preso a ele.
  const inicio = Date.now();
  const r = await abrir(t, "process.send({ texto: 'abrindo' }); process.send({ pronto: true }); setTimeout(() => {}, 3000)");
  assert.equal(r.codigo, CODIGOS.ok);
  assert.deepEqual(r.mensagens, ['abrindo']);
  assert.ok(Date.now() - inicio < 2500);
  await new Promise((fim) => setTimeout(fim, 3000)); // o filho falso sai antes de a pasta temporaria ser apagada
});

test('falha antes de abrir: repassa o codigo, mostra onde esta o registro e guarda o erro do Node nele', async (t) => {
  const r = await abrir(t, "process.send({ texto: 'já está aberto' }, () => { console.error('detalhe da falha'); process.exit(3); })");
  assert.equal(r.codigo, 3);
  assert.equal(r.mensagens[0], 'já está aberto');
  assert.ok(r.mensagens.at(-1).includes(r.registro));
  assert.match(await readFile(r.registro, 'utf8'), /detalhe da falha/);
});

test('filho que sai com 0 sem abrir a janela conta como falha', async (t) => {
  const r = await abrir(t, '');
  assert.notEqual(r.codigo, CODIGOS.ok);
});

// Ciclo com Edge e servidor falsos, sem processos: o perfil "em uso" e decidido pelo teste.
async function ciclo(t, { abrirEdge, estaEmUso, ...opcoes }) {
  const base = await mkdtemp(path.join(os.tmpdir(), 'sem-janela-ciclo-'));
  t.after(() => rm(base, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  const filho = Object.assign(new EventEmitter(), { exitCode: null, signalCode: null });
  return executarPrototipo({
    localizar: () => 'C:\\falso\\msedge.exe', nomeTrava: `\\\\.\\pipe\\cp-sem-janela-${process.pid}-${Date.now()}`, baseTemporaria: base,
    intervaloMs: 10, graciaMs: 150, estabilidadeMs: 20, estaEmUso, abrirEdge: (executavel, argumentos) => abrirEdge(argumentos, filho),
    iniciarServidor: async () => ({ filho, porta: 1, pid: 1, url: 'http://127.0.0.1:1/', fechar: async () => true }),
    ...opcoes,
  });
}
const edgeFalso = () => Object.assign(new EventEmitter(), { pid: 1, kill() { this.emit('exit'); } });

test('a janela só é dada como aberta quando o Edge usa o perfil', async (t) => {
  let avisos = 0;
  let emUso = false;
  await ciclo(t, {
    estaEmUso: async () => emUso, aoAbrirJanela: () => { avisos += 1; },
    abrirEdge: () => {
      const edge = edgeFalso();
      setTimeout(() => { emUso = true; }, 30);
      setTimeout(() => { emUso = false; edge.emit('exit'); }, 90);
      return edge;
    },
  });
  assert.equal(avisos, 1);
});

test('Edge que sai sem abrir a janela não fecha a janela preta', async (t) => {
  let avisos = 0;
  const r = await ciclo(t, {
    estaEmUso: async () => false, aoAbrirJanela: () => { avisos += 1; },
    abrirEdge: () => { const edge = edgeFalso(); setTimeout(() => edge.emit('exit'), 20); return edge; },
  });
  assert.equal(avisos, 0);
  assert.equal(r.codigo, CODIGOS.fechamentoNaoConfirmado);
});

test('servidor que cai com a janela aberta: abre o aviso, não mata a janela e espera a pessoa fechar', async (t) => {
  let emUso = true;
  let primeiro;
  let pagina = '';
  const registro = [];
  const r = await ciclo(t, {
    avisoDeQueda: AVISO_DE_QUEDA, estaEmUso: async () => emUso, log: (m) => registro.push(m),
    abrirEdge: (argumentos, servidor) => {
      if (!primeiro) {
        primeiro = Object.assign(edgeFalso(), { kill: () => assert.fail('a janela não pode ser morta') });
        setTimeout(() => { servidor.exitCode = 1; servidor.emit('exit', 1); }, 50);
        return primeiro;
      }
      pagina = readFileSync(fileURLToPath(argumentos[0].slice('--app='.length)), 'utf8');
      setTimeout(() => { emUso = false; primeiro.emit('exit'); }, 80);
      return edgeFalso();
    },
  });
  assert.match(pagina, /O aplicativo parou/);
  assert.match(pagina, /%LOCALAPPDATA%\\ConsultaPrefeituras\\registro\\aplicativo\.log/);
  assert.equal(r.codigo, CODIGOS.servidor);
  assert.equal(r.fechamentoConfirmado, true);
  assert.equal(r.temporariosRemovidos, true);
  assert.match(registro.join('\n'), /O servidor caiu \(código 1\)/);
});
