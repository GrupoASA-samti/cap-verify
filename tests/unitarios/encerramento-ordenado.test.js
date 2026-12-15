// Encerramento ORDENADO do servidor (15/12/2026). TESTES ESCRITOS, NAO EXECUTADOS (pendentes).
// Cobre: (1) o modulo src/app/encerramento.js com um servidor HTTP de verdade em 127.0.0.1 (ciclo normal, pedido em andamento,
// prazo esgotado, tarefas em segundo plano, recusa com 503); (2) a corda de vida com stdin/processo FALSOS; (3) o lado do
// iniciador (criarFechamentoDoServidor, dos dois arquivos que o tem) com processos filhos FALSOS; (4) o ciclo do iniciador com
// servidor e Edge FALSOS (encerramento nao confirmado: NAO CONFIRMADO, pasta em uso nao apagada, trava solta); (5) um ensaio com
// um processo Node de verdade que so usa encerramento.js (nao importa src/app/server.js, que iniciaria o servidor).
// Nenhuma janela real, nenhum Edge, nenhuma rede fora de 127.0.0.1, nenhum dado real, nenhum PowerShell.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, rmdir, writeFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  CODIGOS_DE_SAIDA, EVENTO_DE_ENCERRAMENTO, LIMITE_MAXIMO_MS, MENSAGEM_ENCERRANDO, PRAZO_PADRAO_MS, ESPERA_DAS_CONEXOES_MS,
  criarCordaDeVida, criarEncerramentoOrdenado,
} from '../../src/app/encerramento.js';
import {
  BASE_TEMPORARIA_PADRAO, CODIGOS, ESPERA_ORDENADA_MS, SAIDAS_DO_SERVIDOR, SUFIXO_DA_TRAVA_DO_SERVIDOR, VARIAVEL_DA_TRAVA_DO_SERVIDOR, adquirirTrava,
  ambienteDoServidor, criarFechamentoDoServidor as fechamentoDoCiclo, executarPrototipo, nomeDaTravaDoServidor, travaDoServidorLivre,
} from '../../desktop/ciclo.js';
import { CODIGOS_DA_INSTALACAO, instalar } from '../../desktop/portatil/instalacao.js';
import { criarFechamentoDoServidor as fechamentoDoSimulado } from '../../desktop/simulacao/app-simulado.js';

const SO_WINDOWS = { skip: process.platform !== 'win32' && 'ciclo do iniciador só para Windows' };
const RAIZ = fileURLToPath(new URL('../../', import.meta.url));
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const lerFonte = async (relativo) => (await readFile(path.join(RAIZ, relativo), 'utf8')).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

const servidores = [];
const temporarias = [];
after(async () => {
  for (const s of servidores) { try { s.closeAllConnections?.(); s.close(); } catch { /* ja fechado */ } }
  for (const p of temporarias) await rm(p, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  await rmdir(BASE_TEMPORARIA_PADRAO).catch(() => {});
});

/** Pedido novo por conexao nova (sem reaproveitar conexao). */
const pedir = (porta, caminho = '/') => new Promise((resolve, reject) => {
  const req = http.get({ host: '127.0.0.1', port: porta, path: caminho, agent: false }, (res) => {
    let texto = '';
    res.on('data', (d) => { texto += d; });
    res.on('end', () => resolve({ status: res.statusCode, texto }));
    res.on('error', reject);
  });
  req.on('error', reject);
});

/** Sobe um servidor HTTP real em 127.0.0.1 (porta livre) com o encerramento ordenado ligado. */
async function subir({ resposta = (req, res) => res.end('ok'), ...opcoes } = {}) {
  const saidas = [];
  const servidor = http.createServer((req, res) => {
    if (enc.recusar(req, res)) return;
    resposta(req, res);
  });
  const enc = criarEncerramentoOrdenado({ servidor, aoTerminar: (codigo) => saidas.push(codigo), esperaDasConexoesMs: 1_000, ...opcoes });
  await new Promise((resolve) => servidor.listen(0, '127.0.0.1', resolve));
  servidores.push(servidor);
  return { servidor, enc, saidas, porta: servidor.address().port };
}

// ------------------------------------------------------------------------------------------ 1. o modulo do servidor
test('ciclo normal: sem operações em andamento, para de aceitar, sai com código 0 e a porta fica fechada', async () => {
  const { enc, saidas, porta } = await subir();
  assert.equal((await pedir(porta)).texto, 'ok');
  assert.equal(enc.encerrando(), false);

  const resultado = await enc.encerrar();
  assert.equal(enc.encerrando(), true);
  assert.equal(resultado.ordenado, true);
  assert.equal(resultado.operacoesInterrompidas, 0);
  assert.deepEqual(saidas, [CODIGOS_DE_SAIDA.ordenado]);
  await assert.rejects(pedir(porta), (erro) => erro.code === 'ECONNREFUSED');
});

test('ordem: o pedido de cancelamento (antes) vem antes de a porta ser fechada', async () => {
  const ordem = [];
  const { servidor, enc } = await subir({ antes: () => { ordem.push('antes'); } });
  const fecharOriginal = servidor.close.bind(servidor);
  servidor.close = (retorno) => { ordem.push('fechar-porta'); return fecharOriginal(retorno); };
  await enc.encerrar();
  assert.deepEqual(ordem, ['antes', 'fechar-porta']);
});

test('chamar encerrar() de novo não repete nada: mesma promessa e uma única saída', async () => {
  const { enc, saidas } = await subir();
  const a = enc.encerrar();
  const b = enc.encerrar();
  assert.equal(a, b);
  await a;
  await enc.encerrar();
  assert.deepEqual(saidas, [0]);
});

test('requisição em andamento: o encerramento ESPERA ela terminar, a resposta chega inteira e só então o processo sai', async () => {
  let liberar;
  const segura = new Promise((resolve) => { liberar = resolve; });
  let chegou;
  const chegada = new Promise((resolve) => { chegou = resolve; });
  const { enc, saidas, porta } = await subir({
    resposta: async (req, res) => { chegou(); await segura; res.end('terminou'); },
  });

  const pedido = pedir(porta);
  await chegada;
  assert.equal(enc.ativas(), 1);

  let terminado = false;
  const fim = enc.encerrar().then((r) => { terminado = true; return r; });
  await pausa(250);
  assert.equal(terminado, false, 'não pode sair com um pedido em andamento');
  assert.deepEqual(saidas, []);
  await assert.rejects(pedir(porta), (erro) => erro.code === 'ECONNREFUSED'); // já não aceita pedido novo

  liberar();
  const resposta = await pedido;
  assert.equal(resposta.status, 200);
  assert.equal(resposta.texto, 'terminou');
  const resultado = await fim;
  assert.equal(resultado.ordenado, true);
  assert.equal(resultado.operacoesInterrompidas, 0);
  assert.deepEqual(saidas, [CODIGOS_DE_SAIDA.ordenado]);
});

test('prazo esgotado: o pedido que não termina é interrompido, a saída tem código 3 e o resultado conta quantos', async () => {
  let chegou;
  const chegada = new Promise((resolve) => { chegou = resolve; });
  const { enc, saidas, porta } = await subir({ prazoMs: 250, resposta: () => { chegou(); /* nunca responde */ } });

  const desfecho = pedir(porta).then(() => 'respondeu', (erro) => erro);
  await chegada;
  const resultado = await enc.encerrar();
  assert.equal(resultado.ordenado, false);
  assert.equal(resultado.operacoesInterrompidas, 1);
  assert.deepEqual(saidas, [CODIGOS_DE_SAIDA.prazoEsgotado]);
  const erro = await desfecho;
  assert.notEqual(erro, 'respondeu');
  assert.ok(['ECONNRESET', 'ECONNABORTED'].includes(erro.code) || /socket hang up/.test(erro.message), String(erro.message));
});

test('depois de iniciado o encerramento, um pedido que chega numa conexão já aberta recebe 503 (Connection: close), sem ser atendido', async () => {
  const { enc } = await subir();
  const falso = () => {
    const chamadas = { status: null, cabecalhos: null, corpo: null };
    return { chamadas, writeHead(s, h) { chamadas.status = s; chamadas.cabecalhos = h; }, end(c) { chamadas.corpo = c; } };
  };
  const antes = falso();
  assert.equal(enc.recusar({}, antes), false);
  assert.equal(antes.chamadas.status, null, 'antes do encerramento não toca na resposta');

  await enc.encerrar();
  const durante = falso();
  assert.equal(enc.recusar({}, durante), true);
  assert.equal(durante.chamadas.status, 503);
  assert.equal(durante.chamadas.cabecalhos.Connection, 'close');
  assert.deepEqual(JSON.parse(durante.chamadas.corpo), { erro: MENSAGEM_ENCERRANDO });
  assert.doesNotMatch(durante.chamadas.corpo, /[A-Z]:\\|node_modules|server\.js/); // mensagem fixa
});

test('tarefas em segundo plano (consultas de um lote): espera as que terminam e ignora a que falha', async () => {
  let terminou = false;
  const { enc, saidas } = await subir({
    tarefas: () => [pausa(200).then(() => { terminou = true; }), Promise.reject(new Error('falha de uma consulta'))],
  });
  const resultado = await enc.encerrar();
  assert.equal(terminou, true, 'esperou a tarefa que terminava');
  assert.equal(resultado.ordenado, true);
  assert.deepEqual(saidas, [0]);
});

test('tarefa que não termina no prazo: código 3 e o resultado informa quantas ficaram pendentes', async () => {
  const { enc, saidas } = await subir({ prazoMs: 150, tarefas: () => [new Promise(() => {})] });
  const resultado = await enc.encerrar();
  assert.equal(resultado.ordenado, false);
  assert.equal(resultado.tarefasPendentes, 1);
  assert.deepEqual(saidas, [CODIGOS_DE_SAIDA.prazoEsgotado]);
});

test('falha ao cancelar (antes) ou ao listar tarefas não impede o encerramento', async () => {
  const { enc, saidas } = await subir({ antes: () => { throw new Error('x'); }, tarefas: () => { throw new Error('y'); } });
  const resultado = await enc.encerrar();
  assert.equal(resultado.ordenado, true);
  assert.deepEqual(saidas, [0]);
});

test('configuração inválida é recusada na criação (sem servidor ou com prazo inválido)', () => {
  assert.throws(() => criarEncerramentoOrdenado({}), TypeError);
  const servidor = http.createServer();
  assert.throws(() => criarEncerramentoOrdenado({ servidor, prazoMs: 0 }), RangeError);
  assert.throws(() => criarEncerramentoOrdenado({ servidor, prazoMs: Number.NaN }), RangeError);
});

test('os prazos se encaixam: o do servidor + conexões < limite máximo da corda < espera do iniciador', () => {
  assert.ok(PRAZO_PADRAO_MS + ESPERA_DAS_CONEXOES_MS < LIMITE_MAXIMO_MS);
  assert.ok(LIMITE_MAXIMO_MS < ESPERA_ORDENADA_MS);
});

// ------------------------------------------------------------------------------------------ 2. corda de vida (processo falso)
function stdinFalso() {
  const entrada = new EventEmitter();
  entrada.retomado = false;
  entrada.resume = () => { entrada.retomado = true; };
  return entrada;
}
function processoFalso({ comEvento }) {
  const processo = new EventEmitter();
  processo.saidas = [];
  processo.pedidosDeEncerramento = 0;
  processo.exit = (codigo) => { processo.saidas.push(codigo); };
  if (comEvento) processo.on(EVENTO_DE_ENCERRAMENTO, () => { processo.pedidosDeEncerramento += 1; });
  return processo;
}

test('corda de vida COM o evento registrado: só pede o encerramento ordenado e agenda o limite máximo', () => {
  const stdin = stdinFalso();
  const processo = processoFalso({ comEvento: true });
  const agendados = [];
  criarCordaDeVida({ stdin, processo, agendar: (funcao, ms) => { const t = { funcao, ms, unref() { t.desreferenciado = true; } }; agendados.push(t); return t; } });
  assert.equal(stdin.retomado, true);

  stdin.emit('end');
  stdin.emit('close'); // o pipe avisa mais de uma vez: só vale a primeira
  stdin.emit('error', new Error('x'));
  assert.equal(processo.pedidosDeEncerramento, 1);
  assert.deepEqual(processo.saidas, [], 'não sai na hora: espera o servidor encerrar');
  assert.equal(agendados.length, 1);
  assert.equal(agendados[0].ms, LIMITE_MAXIMO_MS);
  assert.equal(agendados[0].desreferenciado, true, 'o limite não mantém o processo vivo');

  agendados[0].funcao(); // o limite chegou e o servidor não terminou
  assert.deepEqual(processo.saidas, [CODIGOS_DE_SAIDA.limiteMaximo]);
});

test('corda de vida SEM o evento (outro servidor): sai na hora, como sempre, sem limite', () => {
  const stdin = stdinFalso();
  const processo = processoFalso({ comEvento: false });
  let agendou = false;
  criarCordaDeVida({ stdin, processo, agendar: () => { agendou = true; } });
  stdin.emit('close');
  stdin.emit('end');
  assert.deepEqual(processo.saidas, [0]);
  assert.equal(agendou, false);
});

// ------------------------------------------------------------------------------------------ 3. iniciador: fechar o servidor
function filhoFalso({ saiAoFecharOPipe = null, saiAoKill = null } = {}) {
  const filho = new EventEmitter();
  filho.exitCode = null;
  filho.signalCode = null;
  filho.pedidosDeEncerramento = 0;
  filho.kills = 0;
  const sair = (codigo) => { filho.exitCode = codigo; filho.emit('exit', codigo, null); };
  filho.stdin = { end() { filho.pedidosDeEncerramento += 1; if (saiAoFecharOPipe !== null) setTimeout(() => sair(saiAoFecharOPipe), 20); } };
  filho.kill = () => { filho.kills += 1; if (saiAoKill !== null) setTimeout(() => sair(saiAoKill), 20); };
  return filho;
}

for (const [nome, criar] of [['ciclo.js', fechamentoDoCiclo], ['app-simulado.js', fechamentoDoSimulado]]) {
  test(`iniciador (${nome}): o servidor sai sozinho depois do pedido: NÃO há kill e o modo é "ordenado"`, async () => {
    const filho = filhoFalso({ saiAoFecharOPipe: 0 });
    const { fechar, modo } = criar(filho, { ordenadoMs: 500, forcadoMs: 100 });
    assert.equal(modo(), null);
    assert.equal(await fechar(), true);
    assert.equal(filho.pedidosDeEncerramento, 1);
    assert.equal(filho.kills, 0);
    assert.equal(modo(), 'ordenado');
  });

  test(`iniciador (${nome}): códigos de saída 3 e 4 viram "operacoes-interrompidas" e "limite-maximo", sem kill`, async () => {
    for (const [codigo, esperado] of [[3, 'operacoes-interrompidas'], [4, 'limite-maximo'], [7, 'saida-inesperada']]) {
      const filho = filhoFalso({ saiAoFecharOPipe: codigo });
      const { fechar, modo } = criar(filho, { ordenadoMs: 500, forcadoMs: 100 });
      assert.equal(await fechar(), true);
      assert.equal(filho.kills, 0);
      assert.equal(modo(), esperado);
    }
  });

  test(`iniciador (${nome}): se o servidor não sai no prazo, encerra SÓ esse processo (kill) e o modo é "forcado"`, async () => {
    const filho = filhoFalso({ saiAoKill: null });
    const { fechar, modo } = criar(filho, { ordenadoMs: 80, forcadoMs: 300 });
    const original = filho.kill;
    filho.kill = () => { original(); setTimeout(() => { filho.exitCode = null; filho.signalCode = 'SIGTERM'; filho.emit('exit', null, 'SIGTERM'); }, 20); };
    assert.equal(await fechar(), true);
    assert.equal(filho.kills, 1);
    assert.equal(modo(), 'forcado');
  });

  test(`iniciador (${nome}): se nem o kill faz o processo sair, NÃO confirma (false, "nao-confirmado")`, async () => {
    const filho = filhoFalso();
    const { fechar, modo } = criar(filho, { ordenadoMs: 60, forcadoMs: 60 });
    assert.equal(await fechar(), false);
    assert.equal(filho.kills, 1);
    assert.equal(modo(), 'nao-confirmado');
  });
}

test('os códigos de saída e os prazos são os mesmos no servidor, no iniciador e no isolamento do ensaio', async () => {
  assert.deepEqual({ ...SAIDAS_DO_SERVIDOR }, { ...CODIGOS_DE_SAIDA });
  const isolamento = await lerFonte('desktop/simulacao/isolamento.js');
  assert.ok(isolamento.includes(`'${EVENTO_DE_ENCERRAMENTO}'`), 'isolamento: mesmo texto do evento');
  assert.ok(isolamento.includes(`process.exit(${CODIGOS_DE_SAIDA.limiteMaximo})`), 'isolamento: mesmo código do limite máximo');
  assert.equal(LIMITE_MAXIMO_MS, 13_000);
  assert.ok(isolamento.includes('13_000'), 'isolamento: mesmo limite máximo');
  const simulado = await lerFonte('desktop/simulacao/app-simulado.js');
  assert.ok(simulado.includes(`exitCode === ${CODIGOS_DE_SAIDA.prazoEsgotado}`) && simulado.includes(`exitCode === ${CODIGOS_DE_SAIDA.limiteMaximo}`));
  assert.ok(simulado.includes('ordenadoMs = 15_000') && ESPERA_ORDENADA_MS === 15_000);
});

// ------------------------------------------------------------------------------------------ 4. ciclo do iniciador (servidor e Edge falsos)
async function baseDeTeste() {
  await mkdir(BASE_TEMPORARIA_PADRAO, { recursive: true });
  const base = await mkdtemp(path.join(BASE_TEMPORARIA_PADRAO, 'encerramento-'));
  temporarias.push(base);
  return base;
}
const travaDeTeste = () => `\\\\.\\pipe\\cp-encerramento-${process.pid}-${Math.random().toString(16).slice(2)}`;

/** Edge FALSO: mantém o `lockfile` do perfil enquanto "roda". `aoAbrir` roda 150 ms depois; `naoLibera`: o kill não libera o perfil. */
function edgeFalso(aoAbrir, { naoLibera = false } = {}) {
  const aberturas = [];
  const abrir = (executavel, argumentos) => {
    const perfil = argumentos.find((a) => a.startsWith('--user-data-dir=')).slice('--user-data-dir='.length);
    const trava = path.join(perfil, 'lockfile');
    mkdirSync(perfil, { recursive: true });
    writeFileSync(trava, '');
    const processo = new EventEmitter();
    processo.pid = 4_000_000_000 - aberturas.length; // PID inexistente
    processo.trava = trava;
    processo.encerramentos = 0;
    processo.kill = () => {
      processo.encerramentos += 1;
      if (!naoLibera) rmSync(trava, { force: true });
      setImmediate(() => processo.emit('exit', null));
    };
    aberturas.push({ processo });
    setTimeout(() => aoAbrir({ processo }), 150);
    return processo;
  };
  return { abrir, aberturas };
}
const fecharJanela = ({ processo }) => { rmSync(processo.trava, { force: true }); processo.emit('exit', 0); };

/** Servidor FALSO que o ciclo recebe no lugar do real: `fechar` é o que o teste quer observar. */
function servidorFalso({ fechar, modo = () => null, filho = null }) {
  const processo = filho ?? new EventEmitter();
  if (!filho) { processo.exitCode = null; processo.signalCode = null; }
  return { filho: processo, porta: 1, pid: filho?.pid ?? 4_000_000_001, url: 'http://127.0.0.1:1/', nome: 'Servidor falso', fechar, modo };
}
async function opcoesDoCiclo(extra = {}) {
  const logs = [];
  const nomeTrava = travaDeTeste();
  return {
    logs,
    nomeTrava,
    opcoes: {
      localizar: () => 'C:\\falso\\msedge.exe', nomeTrava, baseTemporaria: await baseDeTeste(), log: (m) => logs.push(m),
      graciaMs: 400, intervaloMs: 40, estabilidadeMs: 150, ...extra,
    },
  };
}

test('ciclo normal do iniciador: a janela fecha, o servidor é encerrado COM a trava ainda presa, depois os temporários e a trava', SO_WINDOWS, async () => {
  const edge = edgeFalso(fecharJanela);
  const { opcoes, logs, nomeTrava } = await opcoesDoCiclo();
  const observado = {};
  const servidor = servidorFalso({
    modo: () => 'ordenado',
    fechar: async () => {
      observado.travaPresa = (await adquirirTrava(nomeTrava)) === null; // ainda é nossa
      observado.baseExiste = existsSync(opcoes.baseTemporaria) && existsSync(path.join(opcoes.baseTemporaria, observado.pasta ?? ''));
      return true;
    },
  });
  const r = await executarPrototipo({ ...opcoes, abrirEdge: edge.abrir, iniciarServidor: ({ base }) => { observado.pasta = path.basename(base); return servidor; } });
  assert.equal(r.codigo, CODIGOS.ok, logs.join('\n'));
  assert.equal(r.fechamentoConfirmado, true);
  assert.equal(r.servidorEncerrado, true);
  assert.equal(r.encerramentoDoServidor, 'ordenado');
  assert.equal(observado.travaPresa, true);
  assert.equal(observado.baseExiste, true);
  assert.equal(r.temporariosRemovidos, true);
  assert.equal(r.travaLiberada, true);
  assert.doesNotMatch(logs.join('\n'), /NÃO CONFIRMADO/);
  const outra = await adquirirTrava(nomeTrava); // agora a trava foi solta
  assert.notEqual(outra, null);
  await outra.liberar();
});

/**
 * Durante a espera pelo servidor que não confirmou a saída, tenta abrir uma SEGUNDA instância (pegar a mesma trava) e guarda o
 * resultado em `observado.segundaInstancia`. Roda 100 ms depois da linha do registro que anuncia que a trava foi mantida.
 */
function vigiarASegundaInstancia(logs, nomeTrava, observado) {
  return (mensagem) => {
    logs.push(mensagem);
    if (/trava de instância única continua MANTIDA/.test(mensagem)) {
      setTimeout(async () => {
        const trava = await adquirirTrava(nomeTrava);
        observado.segundaInstancia = trava === null ? 'recusada' : 'ABRIU';
        if (trava) await trava.liberar();
      }, 100);
    }
  };
}

test('encerramento NÃO CONFIRMADO do servidor: a trava é MANTIDA na espera (segunda instância recusada), a pasta não é apagada e o código é o de limpeza', SO_WINDOWS, async () => {
  const edge = edgeFalso(fecharJanela);
  const { opcoes, logs, nomeTrava } = await opcoesDoCiclo({ esperaPeloServidorMs: 400 });
  const observado = {};
  const r = await executarPrototipo({
    ...opcoes, log: vigiarASegundaInstancia(logs, nomeTrava, observado), abrirEdge: edge.abrir,
    iniciarServidor: () => servidorFalso({ fechar: async () => false, modo: () => 'nao-confirmado' }),
  });
  assert.equal(observado.segundaInstancia, 'recusada', 'uma segunda instância NÃO pode abrir enquanto o servidor pode estar ativo');
  assert.equal(r.travaMantidaEmEspera, true);
  assert.ok(r.esperaPeloServidorMs >= 350, `esperou o prazo inteiro: ${r.esperaPeloServidorMs}`);
  assert.equal(r.fechamentoConfirmado, true, 'a janela foi fechada; o que não se confirmou foi o servidor');
  assert.equal(r.servidorEncerrado, false);
  assert.equal(r.encerramentoDoServidor, 'nao-confirmado');
  assert.equal(r.codigo, CODIGOS.limpeza);
  const texto = logs.join('\n');
  assert.match(texto, /NÃO CONFIRMADO: o servidor do aplicativo não confirmou o encerramento/);
  assert.match(texto, /NÃO CONFIRMADO: o servidor continua sem confirmar a saída/);
  assert.match(texto, /o servidor pode continuar ativo/);
  assert.match(texto, /não foi apagada porque o servidor não confirmou/);
  assert.equal(r.temporariosRemovidos, false);
  assert.equal(existsSync(r.base), true, 'a pasta que o servidor pode estar usando não é apagada');
  // Só ao FIM (o iniciador vai terminar e a trava é dele), depois da espera, ela é solta.
  assert.equal(r.travaLiberada, true);
  const outra = await adquirirTrava(nomeTrava);
  assert.notEqual(outra, null);
  await outra.liberar();
});

test('o servidor termina durante a espera: o encerramento passa a ser confirmado, a pasta é apagada e o código é ok', SO_WINDOWS, async () => {
  const edge = edgeFalso(fecharJanela);
  const { opcoes, logs, nomeTrava } = await opcoesDoCiclo({ esperaPeloServidorMs: 3_000 });
  const observado = {};
  const r = await executarPrototipo({
    ...opcoes, log: vigiarASegundaInstancia(logs, nomeTrava, observado), abrirEdge: edge.abrir,
    iniciarServidor: () => {
      const servidor = servidorFalso({ fechar: async () => false, modo: () => 'nao-confirmado' });
      setTimeout(() => { servidor.filho.exitCode = 0; servidor.filho.emit('exit', 0, null); }, 800); // sai bem depois do fechar()
      return servidor;
    },
  });
  assert.equal(observado.segundaInstancia, 'recusada', 'enquanto não saiu, a trava segue mantida');
  assert.equal(r.travaMantidaEmEspera, true);
  assert.ok(r.esperaPeloServidorMs < 2_500, 'não esperou o prazo todo: o servidor saiu');
  assert.equal(r.servidorEncerrado, true);
  assert.equal(r.encerramentoDoServidor, 'saiu-durante-a-espera');
  assert.equal(r.codigo, CODIGOS.ok, logs.join('\n'));
  assert.match(logs.join('\n'), /O servidor terminou durante a espera: encerramento confirmado/);
  assert.equal(r.temporariosRemovidos, true);
  assert.equal(r.travaLiberada, true);
});

test('desistir da espera (segundo Ctrl+C): encerra a espera na hora, continua NÃO CONFIRMADO e a pasta fica', SO_WINDOWS, async () => {
  const edge = edgeFalso(fecharJanela);
  const desistencia = new AbortController();
  const { opcoes, logs } = await opcoesDoCiclo({ esperaPeloServidorMs: 30_000, sinalDeDesistencia: desistencia.signal });
  const r = await executarPrototipo({
    ...opcoes, abrirEdge: edge.abrir,
    log: (m) => { logs.push(m); if (/continua MANTIDA/.test(m)) setTimeout(() => desistencia.abort(), 100); },
    iniciarServidor: () => servidorFalso({ fechar: async () => false }),
  });
  assert.ok(r.esperaPeloServidorMs < 5_000, `desistiu cedo: ${r.esperaPeloServidorMs}`);
  assert.equal(r.servidorEncerrado, false);
  assert.equal(r.codigo, CODIGOS.limpeza);
  assert.equal(r.temporariosRemovidos, false);
  assert.equal(existsSync(r.base), true);
  assert.equal(r.travaLiberada, true);
});

test('servidor que SAIU (fechar() devolve true): não há espera extra e a trava segue o fluxo normal', SO_WINDOWS, async () => {
  const edge = edgeFalso(fecharJanela);
  const { opcoes, logs } = await opcoesDoCiclo({ esperaPeloServidorMs: 30_000 });
  const r = await executarPrototipo({ ...opcoes, abrirEdge: edge.abrir, iniciarServidor: () => servidorFalso({ fechar: async () => true, modo: () => 'ordenado' }) });
  assert.equal(r.travaMantidaEmEspera, false);
  assert.equal(r.esperaPeloServidorMs, null);
  assert.equal(r.codigo, CODIGOS.ok, logs.join('\n'));
});

test('se fechar() do servidor lançar um erro, vale como NÃO CONFIRMADO e a trava ainda é solta ao fim', SO_WINDOWS, async () => {
  const edge = edgeFalso(fecharJanela);
  const { opcoes, logs } = await opcoesDoCiclo({ esperaPeloServidorMs: 150 });
  const r = await executarPrototipo({
    ...opcoes, abrirEdge: edge.abrir,
    iniciarServidor: () => servidorFalso({ fechar: async () => { throw new Error('falha qualquer'); } }),
  });
  assert.equal(r.servidorEncerrado, false);
  assert.equal(r.codigo, CODIGOS.limpeza);
  assert.match(logs.join('\n'), /NÃO CONFIRMADO: o servidor/);
  assert.doesNotMatch(logs.join('\n'), /falha qualquer/, 'o texto do erro não vai para o registro');
  assert.equal(r.travaLiberada, true);
});

test('janela NÃO confirmada (perfil em uso) e servidor NÃO confirmado: nada é apagado, os dois avisos aparecem e a trava é solta', SO_WINDOWS, async () => {
  const controle = new AbortController();
  const edge = edgeFalso(() => controle.abort(), { naoLibera: true });
  const { opcoes, logs } = await opcoesDoCiclo({ sinal: controle.signal, esperaPeloServidorMs: 150 });
  const r = await executarPrototipo({
    ...opcoes, abrirEdge: edge.abrir,
    iniciarServidor: () => servidorFalso({ fechar: async () => false }),
  });
  assert.equal(r.codigo, CODIGOS.fechamentoNaoConfirmado);
  assert.equal(r.fechamentoConfirmado, false);
  assert.equal(r.perfilEmUso, true);
  assert.equal(r.temporariosRemovidos, false);
  assert.equal(existsSync(r.perfil), true);
  const texto = logs.join('\n');
  assert.match(texto, /NÃO CONFIRMADO: o protótipo não conseguiu confirmar o fechamento da janela/);
  assert.match(texto, /NÃO CONFIRMADO: o servidor/);
  assert.match(texto, /não foi apagada porque o perfil do Edge ainda está em uso/);
  assert.equal(r.travaLiberada, true);
});

test('servidor encerrado à força ou com operações interrompidas: o ciclo segue ok, mas o registro diz o que houve', SO_WINDOWS, async () => {
  for (const [modo, padrao] of [['forcado', /encerrado à força \(somente o processo que este aplicativo abriu\)/], ['operacoes-interrompidas', /operações em andamento acabou e elas foram interrompidas/]]) {
    const edge = edgeFalso(fecharJanela);
    const { opcoes, logs } = await opcoesDoCiclo();
    const r = await executarPrototipo({ ...opcoes, abrirEdge: edge.abrir, iniciarServidor: () => servidorFalso({ fechar: async () => true, modo: () => modo }) });
    assert.equal(r.codigo, CODIGOS.ok, logs.join('\n'));
    assert.equal(r.encerramentoDoServidor, modo);
    assert.match(logs.join('\n'), padrao);
    assert.doesNotMatch(logs.join('\n'), /NÃO CONFIRMADO/);
    assert.equal(r.temporariosRemovidos, true);
  }
});

// ------------------------------------------------------------------------------------------ 5. processo Node de verdade (só encerramento.js)
test('ensaio com processo real: ao fechar o pipe, o pedido lento termina, a porta fecha e o processo sai com código 0', async () => {
  const base = await baseDeTeste();
  const url = (relativo) => pathToFileURL(path.join(RAIZ, relativo)).href;
  const script = path.join(base, 'servidor-ensaio.mjs');
  await writeFile(script, `
    import http from 'node:http';
    import { criarEncerramentoOrdenado, EVENTO_DE_ENCERRAMENTO } from ${JSON.stringify(url('src/app/encerramento.js'))};
    import ${JSON.stringify(url('desktop/portatil/corda-de-vida.js'))};
    const servidor = http.createServer((req, res) => {
      if (encerramento.recusar(req, res)) return;
      if (req.url === '/lenta') { setTimeout(() => res.end('lenta-ok'), 700); return; }
      res.end('rapida');
    });
    const encerramento = criarEncerramentoOrdenado({ servidor, prazoMs: 5000 });
    process.on(EVENTO_DE_ENCERRAMENTO, () => { encerramento.encerrar(); });
    servidor.listen(0, '127.0.0.1', () => process.stdout.write(JSON.stringify({ porta: servidor.address().port }) + '\\n'));
  `, 'utf8');

  const filho = spawn(process.execPath, [script], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  const saiu = new Promise((resolve) => filho.once('exit', (codigo, sinal) => resolve({ codigo, sinal })));
  try {
    const porta = await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('o servidor do ensaio não subiu')), 10_000);
      createInterface({ input: filho.stdout }).once('line', (linha) => { clearTimeout(t); resolve(JSON.parse(linha).porta); });
    });
    assert.equal((await pedir(porta, '/rapida')).texto, 'rapida');

    const lenta = pedir(porta, '/lenta');
    await pausa(200);
    filho.stdin.end(); // a janela foi fechada: o pipe de entrada fecha
    const resposta = await lenta;
    assert.equal(resposta.texto, 'lenta-ok', 'o pedido em andamento terminou');
    const { codigo } = await saiu;
    assert.equal(codigo, CODIGOS_DE_SAIDA.ordenado);
    await assert.rejects(pedir(porta), (erro) => erro.code === 'ECONNREFUSED');
  } finally {
    if (filho.exitCode === null && filho.signalCode === null) filho.kill(); // só o processo que este teste abriu
  }
});

// ------------------------------------------------------------------------------------------ 6. estático
test('encerramento.js e a corda de vida: sem processos, comandos, rede nem registro; o servidor usa o encerramento antes de tudo', async () => {
  for (const arquivo of ['src/app/encerramento.js', 'desktop/portatil/corda-de-vida.js']) {
    const fonte = await lerFonte(arquivo);
    assert.doesNotMatch(fonte, /powershell|pwsh|taskkill|tasklist|wmic|Win32_Process|cmd\.exe|child_process|execFile|\bexec(Sync)?\(|spawn\(|shell:\s*true/i, arquivo);
    // encerramento.js nao usa rede nenhuma; a corda de vida usa SO node:net, para a trava (pipe nomeado local) do servidor.
    const proibidos = arquivo.endsWith('encerramento.js') ? /node:(net|http|https|dns|dgram|tls)/ : /node:(http|https|dns|dgram|tls)/;
    assert.doesNotMatch(fonte, proibidos, arquivo);
    assert.doesNotMatch(fonte, /\bfetch\(|console\./, arquivo);
  }
  const encerramento = await lerFonte('src/app/encerramento.js');
  assert.doesNotMatch(encerramento, /^import /m, 'sem dependências');
  assert.equal([...encerramento.matchAll(/process\.exit\(/g)].length, 1, 'só a saída padrão (aoTerminar)');

  const servidor = await lerFonte('src/app/server.js');
  assert.match(servidor, /import \{ criarEncerramentoOrdenado, EVENTO_DE_ENCERRAMENTO \} from '\.\/encerramento\.js';/);
  assert.match(servidor, /process\.on\(EVENTO_DE_ENCERRAMENTO, \(\) => \{ encerramento\.encerrar\(\); \}\);/);
  const iniciodoTratador = servidor.indexOf('http.createServer(async (req, res) => {');
  assert.ok(iniciodoTratador > 0);
  const recusa = servidor.indexOf('encerramento.recusar(req, res)', iniciodoTratador);
  assert.ok(recusa > iniciodoTratador && recusa < servidor.indexOf('hostPermitido(req.headers.host)', iniciodoTratador), 'a recusa vem antes de qualquer outra coisa');
  assert.match(servidor, /gerenciadorDeLotes\.cancelar\(lote\.id\)/);
  assert.doesNotMatch(servidor, /process\.on\('SIG/, 'sem tratadores de sinal novos');
});

test('o iniciador não usa PowerShell, WMI nem consulta processos para fechar o servidor', async () => {
  for (const arquivo of ['desktop/ciclo.js', 'desktop/portatil/lancar.js', 'desktop/simulacao/app-simulado.js']) {
    const fonte = await lerFonte(arquivo);
    assert.doesNotMatch(fonte, /powershell|pwsh|taskkill|tasklist|wmic|Win32_Process|cmd\.exe|execFile|\bexec(Sync)?\(|shell:\s*true/i, arquivo);
  }
  assert.match(await lerFonte('desktop/portatil/lancar.js'), /criarFechamentoDoServidor\(filho\)/);
});

// ------------------------------------------------------------------------------------------ 7. trava do SERVIDOR (sobrevive ao iniciador)
// Depois do timeout do iniciador a trava DELE some; a do PROPRIO servidor (um pipe nomeado que ele segura enquanto vive) continua, e a
// segunda instancia e o instalador a conferem. Servidores de verdade aqui sao processos Node de ensaio (corda-de-vida.js + um script
// que so imprime "pronto" e espera); nenhum e o servidor do aplicativo, nenhum Edge e nenhuma rede.
const CORDA = pathToFileURL(path.join(RAIZ, 'desktop', 'portatil', 'corda-de-vida.js')).href;
let sequencia = 0;
const nomeDeTravaDoServidor = () => `\\\\.\\pipe\\cp-srv-${process.pid}-${Date.now()}-${sequencia += 1}-servidor`;
const vivoOuNao = (filho) => filho.exitCode === null && filho.signalCode === null;
async function esperarAte(condicao, ms = 8_000) {
  const limite = Date.now() + ms;
  while (Date.now() < limite) { if (await condicao()) return true; await pausa(60); }
  return false;
}

/** Sobe um "servidor" de ensaio (Node + corda-de-vida.js). `nome` vai na variavel TRAVA_DO_SERVIDOR (ou nenhuma, se undefined). */
function subirServidorDeEnsaio(nome) {
  const ambiente = { ...process.env };
  delete ambiente.TRAVA_DO_SERVIDOR;
  if (nome !== undefined) ambiente.TRAVA_DO_SERVIDOR = nome;
  const filho = spawn(process.execPath, ['--import', CORDA, '-e', 'console.log("pronto"); setInterval(() => {}, 1000)'], {
    env: ambiente, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
  });
  let erros = '';
  filho.stderr.on('data', (d) => { erros += d; });
  filho.stdin.on('error', () => {});
  const saiu = new Promise((resolve) => filho.once('exit', (codigo) => resolve(codigo)));
  const pronto = new Promise((resolve) => {
    createInterface({ input: filho.stdout }).on('line', (linha) => { if (linha === 'pronto') resolve(true); });
    filho.once('exit', () => resolve(false));
  });
  filhosDeEnsaio.push(filho);
  return { filho, saiu, pronto, erros: () => erros };
}
const filhosDeEnsaio = [];
after(() => { for (const f of filhosDeEnsaio) { if (vivoOuNao(f)) f.kill(); } }); // so os processos que ESTE teste abriu

test('o servidor segura a PRÓPRIA trava enquanto vive e a solta quando sai (nada fica preso)', SO_WINDOWS, async () => {
  const nome = nomeDeTravaDoServidor();
  assert.equal(await travaDoServidorLivre(nome), true, 'livre antes de existir');
  const s = subirServidorDeEnsaio(nome);
  assert.equal(await s.pronto, true, s.erros());
  assert.equal(await travaDoServidorLivre(nome), false, 'ocupada enquanto o servidor vive');
  assert.equal(await adquirirTrava(nome), null);
  s.filho.stdin.end(); // a janela fechou: a corda de vida encerra o processo
  assert.equal(await s.saiu, 0);
  assert.equal(await esperarAte(() => travaDoServidorLivre(nome)), true, 'solta depois que o processo saiu');
});

test('morte ABRUPTA do servidor (kill, sem limpeza): o Windows solta a trava sozinho', SO_WINDOWS, async () => {
  const nome = nomeDeTravaDoServidor();
  const s = subirServidorDeEnsaio(nome);
  assert.equal(await s.pronto, true, s.erros());
  assert.equal(await travaDoServidorLivre(nome), false);
  s.filho.kill();
  await s.saiu;
  assert.equal(await esperarAte(() => travaDoServidorLivre(nome)), true);
});

test('um segundo servidor com a mesma trava NÃO inicia (código 5, sem "pronto") e o primeiro segue segurando', SO_WINDOWS, async () => {
  const nome = nomeDeTravaDoServidor();
  const primeiro = subirServidorDeEnsaio(nome);
  assert.equal(await primeiro.pronto, true, primeiro.erros());
  const segundo = subirServidorDeEnsaio(nome);
  assert.equal(await segundo.pronto, false, 'o segundo não pode chegar a rodar o código do servidor');
  assert.equal(await segundo.saiu, 5);
  assert.match(segundo.erros(), /servidor anterior ainda está ativo/);
  assert.equal(vivoOuNao(primeiro.filho), true);
  assert.equal(await travaDoServidorLivre(nome), false);
  primeiro.filho.stdin.end();
  await primeiro.saiu;
});

test('nome de trava inválido (não é pipe local terminado em "-servidor"): o servidor não inicia (código 6)', SO_WINDOWS, async () => {
  for (const nome of ['abc', '\\\\.\\pipe\\sem-sufixo', '\\\\.\\pipe\\..\\x-servidor', '127.0.0.1:80-servidor', '\\\\servidor-remoto\\pipe\\x-servidor']) {
    const s = subirServidorDeEnsaio(nome);
    assert.equal(await s.pronto, false, nome);
    assert.equal(await s.saiu, 6, nome);
    assert.match(s.erros(), /nome inválido/);
  }
});

test('sem a variável da trava (execução fora do iniciador) não há trava: nada muda para quem não a usa', SO_WINDOWS, async () => {
  const s = subirServidorDeEnsaio(undefined);
  assert.equal(await s.pronto, true, s.erros());
  s.filho.stdin.end();
  assert.equal(await s.saiu, 0);
});

test('travaDoServidorLivre: ocupada, erro ou sem permissão contam como NÃO livre; só "livre" libera e devolve true', async () => {
  let liberou = 0;
  assert.equal(await travaDoServidorLivre('x', async () => ({ liberar: async () => { liberou += 1; } })), true);
  assert.equal(liberou, 1, 'pega e solta na hora');
  assert.equal(await travaDoServidorLivre('x', async () => null), false);
  assert.equal(await travaDoServidorLivre('x', async () => { throw new Error('qualquer erro'); }), false);
});

test('o nome da trava do servidor deriva do da trava do aplicativo, e o texto da variável é o mesmo no iniciador e no servidor', async () => {
  assert.equal(nomeDaTravaDoServidor('\\\\.\\pipe\\a-1'), '\\\\.\\pipe\\a-1-servidor');
  assert.equal(VARIAVEL_DA_TRAVA_DO_SERVIDOR, 'TRAVA_DO_SERVIDOR');
  const corda = await lerFonte('desktop/portatil/corda-de-vida.js');
  assert.ok(corda.includes(`VARIAVEL_DA_TRAVA_DO_SERVIDOR = '${VARIAVEL_DA_TRAVA_DO_SERVIDOR}'`));
  assert.ok(corda.includes(String.raw`-servidor$/`) && SUFIXO_DA_TRAVA_DO_SERVIDOR === '-servidor');
  assert.match(corda, /from 'node:net'/);
  assert.doesNotMatch(corda, /child_process|spawn\(|\.connect\(|\.listen\(\s*\d|127\.0\.0\.1|0\.0\.0\.0/, 'só pipe nomeado local');
  const lancar = await lerFonte('desktop/portatil/lancar.js');
  assert.match(lancar, /nomeTravaDoServidor = nomeDaTravaDoServidor\(nomeTrava\)/);
  assert.match(lancar, /\[VARIAVEL_DA_TRAVA_DO_SERVIDOR\]: travaDoServidor/);
  assert.match(await lerFonte('desktop/portatil/instalacao.js'), /travaDoServidorLivre\(nomeTravaDoServidor\)/);
});

test('o iniciador não deixa a variável da trava vir do ambiente do usuário (só ele a define)', () => {
  const ambiente = ambienteDoServidor({ TRAVA_DO_SERVIDOR: '\\\\.\\pipe\\x-servidor', OUTRA: '1' }, 'C:\\tmp\\app');
  assert.equal(Object.keys(ambiente).some((n) => n.toUpperCase() === 'TRAVA_DO_SERVIDOR'), false);
  assert.equal(ambiente.OUTRA, '1');
});

test('DEPOIS do timeout do iniciador, com o servidor antigo vivo: a trava do iniciador some, mas uma 2ª instância NÃO abre; abre quando o antigo sai', SO_WINDOWS, async () => {
  const primeira = await opcoesDoCiclo({ esperaPeloServidorMs: 300 });
  const nomeDoServidor = nomeDaTravaDoServidor(primeira.nomeTrava);
  const observado = {};

  // 1ª execução: o servidor é um processo de ensaio de verdade que NÃO sai quando o iniciador pede (fechar devolve false).
  const r1 = await executarPrototipo({
    ...primeira.opcoes, abrirEdge: edgeFalso(fecharJanela).abrir, nomeTravaDoServidor: nomeDoServidor,
    iniciarServidor: async ({ travaDoServidor }) => {
      assert.equal(travaDoServidor, nomeDoServidor, 'o iniciador entrega o nome da trava ao servidor');
      observado.orfao = subirServidorDeEnsaio(travaDoServidor);
      assert.equal(await observado.orfao.pronto, true, observado.orfao.erros());
      return servidorFalso({ filho: observado.orfao.filho, fechar: async () => false, modo: () => 'nao-confirmado' });
    },
  });
  assert.equal(r1.servidorEncerrado, false);
  assert.equal(r1.travaMantidaEmEspera, true);
  assert.equal(r1.travaLiberada, true, 'o iniciador terminou: a trava DELE foi solta');
  assert.equal(vivoOuNao(observado.orfao.filho), true, 'o servidor antigo continua vivo');
  const dele = await adquirirTrava(primeira.nomeTrava);
  assert.notEqual(dele, null, 'a trava do iniciador de fato está livre');
  await dele.liberar();

  // 2ª instância (mesma trava do aplicativo): recusada por causa da trava do SERVIDOR; nada criado, nada aberto.
  const segunda = await opcoesDoCiclo();
  const r2 = await executarPrototipo({
    ...segunda.opcoes, nomeTrava: primeira.nomeTrava, nomeTravaDoServidor: nomeDoServidor,
    abrirEdge: () => assert.fail('a janela não pode abrir com um servidor antigo vivo'),
    iniciarServidor: () => assert.fail('um novo servidor não pode iniciar com um antigo vivo'),
  });
  assert.equal(r2.codigo, CODIGOS.servidorAnteriorAtivo);
  assert.equal(r2.base, null);
  assert.deepEqual(await readdir(segunda.opcoes.baseTemporaria), []);
  assert.match(segunda.logs.join('\n'), /servidor do protótipo de uma execução anterior ainda está ativo/);
  const livre = await adquirirTrava(primeira.nomeTrava);
  assert.notEqual(livre, null, 'a recusa não deixa a trava do iniciador presa');
  await livre.liberar();

  // Quando o servidor antigo sai, a trava dele some e uma nova instância abre normalmente.
  observado.orfao.filho.stdin.end();
  await observado.orfao.saiu;
  assert.equal(await esperarAte(() => travaDoServidorLivre(nomeDoServidor)), true);
  const terceira = await opcoesDoCiclo();
  const r3 = await executarPrototipo({
    ...terceira.opcoes, nomeTrava: primeira.nomeTrava, nomeTravaDoServidor: nomeDoServidor, abrirEdge: edgeFalso(fecharJanela).abrir,
    iniciarServidor: () => servidorFalso({ fechar: async () => true, modo: () => 'ordenado' }),
  });
  assert.equal(r3.codigo, CODIGOS.ok, terceira.logs.join('\n'));
});

test('o INSTALADOR também fica bloqueado enquanto o servidor antigo estiver vivo (mesmo sem a trava do iniciador) e instala quando ele sai', SO_WINDOWS, async () => {
  const base = await baseDeTeste();
  const local = path.join(base, 'localappdata');
  const origem = path.join(base, 'pacote-1.0.0');
  const hash = (texto) => createHash('sha256').update(texto).digest('hex');
  const arquivos = {
    'iniciar.cmd': 'iniciar', 'runtime/node.exe': 'node falso', 'app/desktop/portatil/iniciar.js': '// i', 'app/src/app/server.js': '// s',
  };
  for (const [relativo, texto] of Object.entries(arquivos)) {
    await mkdir(path.dirname(path.join(origem, relativo)), { recursive: true });
    await writeFile(path.join(origem, relativo), texto);
  }
  await writeFile(path.join(origem, 'manifesto.json'), JSON.stringify({
    versao: '1.0.0', arquivos: Object.entries(arquivos).map(([caminho, texto]) => ({ caminho, bytes: Buffer.byteLength(texto), sha256: hash(texto) })),
  }));

  const nomeTrava = travaDeTeste();
  const nomeDoServidor = nomeDaTravaDoServidor(nomeTrava);
  const orfao = subirServidorDeEnsaio(nomeDoServidor);
  assert.equal(await orfao.pronto, true, orfao.erros());
  const logs = [];

  // A trava do aplicativo (do iniciador) está LIVRE; só o servidor antigo segura a dele.
  const recusada = await instalar({ origem, env: { LOCALAPPDATA: local }, nomeTrava, log: (m) => logs.push(m) });
  assert.equal(recusada.codigo, CODIGOS_DA_INSTALACAO.aplicativoAberto);
  assert.match(logs.join('\n'), /servidor do aplicativo ainda ativo/);
  assert.equal(existsSync(path.join(local, 'Programs')), false, 'nada foi criado nem copiado');
  const livre = await adquirirTrava(nomeTrava);
  assert.notEqual(livre, null, 'a recusa não deixa a trava do aplicativo presa');
  await livre.liberar();

  orfao.filho.stdin.end();
  await orfao.saiu;
  assert.equal(await esperarAte(() => travaDoServidorLivre(nomeDoServidor)), true);
  const feita = await instalar({ origem, env: { LOCALAPPDATA: local }, nomeTrava, log: (m) => logs.push(m) });
  assert.equal(feita.codigo, CODIGOS_DA_INSTALACAO.ok, logs.join('\n'));
  assert.equal(existsSync(path.join(local, 'Programs', 'ConsultaPrefeituras', 'atual', 'manifesto.json')), true);
});
