/**
 * PROTOTIPO (etapa 2 do plano de instalacao): ciclo de vida de uma janela dedicada do Microsoft Edge com um servidor local.
 *
 * SEM DADOS REAIS. O servidor e injetavel: o padrao e o de TESTE (servidor-teste.js, pagina falsa); a etapa 3 passa o
 * servidor real do projeto isolado, com fontes simuladas (simulacao/app-simulado.js). Nada neste arquivo le .env, dados/ ou
 * exportacoes/.
 *
 * Fica fora de src/ de proposito: usa node:child_process e node:net, que o teste de telemetria proibe em src/. Sem
 * dependencias. So Windows e so Edge.
 *
 * Sequencia: achar o Edge -> pegar a trava de instancia unica -> criar pastas TEMPORARIAS (APP_DADOS e perfil do Edge) ->
 * subir o servidor de teste -> abrir a janela (--app) -> esperar o processo do Edge sair -> CONFERIR que nenhum processo
 * com aquele perfil continua -> encerrar o servidor -> apagar as pastas temporarias -> soltar a trava.
 *
 * "Janela fechada" nunca e presumido: so e declarado depois que o processo aberto saiu E a lista de processos do Edge com o
 * perfil temporario (unico) ficou vazia. Se isso nao acontecer, o resultado diz "nao confirmado".
 */

import { spawn, execFile } from 'node:child_process';
import net from 'node:net';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, rmdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

export const PASTA_DO_DESKTOP = path.dirname(fileURLToPath(import.meta.url));
/** Temporarios do prototipo. Fica na pasta do projeto (ignorada pelo Git): o %TEMP% do Windows fica dentro de %LOCALAPPDATA%. */
export const BASE_TEMPORARIA_PADRAO = path.join(PASTA_DO_DESKTOP, '.tmp');
export const CODIGOS = Object.freeze({
  ok: 0, erroDeConfiguracao: 1, edgeAusente: 2, jaAberto: 3, servidor: 4, fechamentoNaoConfirmado: 5, limpeza: 6,
});

export const MENSAGEM_SEM_EDGE =
  'O Microsoft Edge (msedge.exe) não foi encontrado neste computador. Este protótipo é específico para o Edge: instale o Edge ou ' +
  'avise quem mantém o aplicativo. Nada foi criado e nenhum servidor foi iniciado.';

// ------------------------------------------------------------------------------------------------ Edge
/** Caminho do msedge.exe nos locais padrao de instalacao, ou null. So confere se o arquivo existe. */
export function localizarEdge({ env = process.env, existe = existsSync } = {}) {
  const raizes = [env['ProgramFiles(x86)'], env.ProgramFiles, env.ProgramW6432, env.LOCALAPPDATA].filter(Boolean);
  const candidatos = raizes.map((raiz) => path.join(raiz, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
  return candidatos.find((c) => existe(c)) ?? null;
}

/** Aviso mostrado antes de abrir a janela: o bloqueio de rede pedido ao Edge nao e uma garantia. */
export const AVISO_DE_REDE_DO_EDGE =
  'Aviso de rede: durante a validação do protótipo (02/12/2026) foram observadas duas conexões TCP atribuídas ao processo do Edge para um IP na porta 443; destino, protocolo, conteúdo e causa não foram determinados.';

/**
 * Argumentos do Edge para o prototipo: janela em modo de aplicativo e perfil proprio. `--disable-background-mode` para o Edge
 * nao continuar rodando depois de a ultima janela fechar.
 *
 * REDE: as opcoes pedem ao Edge que nao saia do computador (proxy inexistente, resolucao de nomes bloqueada, sem atualizacao,
 * sincronizacao e afins; o 127.0.0.1 nao passa por proxy). NAO SAO UMA GARANTIA de "sem rede": na validacao manual de
 * 02/12/2026, com elas, foram observadas duas conexoes TCP atribuidas ao processo do Microsoft Edge, para um IP na porta 443.
 * Destino, protocolo, conteudo e causa nao foram determinados; como o prototipo iniciou o Edge, nao se afirma que eram
 * independentes desse lancamento. O usuario decidiu aceitar que o processo do Edge faca conexoes externas.
 */
export function argumentosDoEdge({ url, perfil }) {
  const alvo = new URL(url);
  if (alvo.protocol !== 'http:' || alvo.hostname !== '127.0.0.1') throw new Error('o protótipo só abre http://127.0.0.1');
  if (!path.isAbsolute(perfil)) throw new Error('o perfil do Edge precisa ser um caminho absoluto');
  return [
    `--app=${alvo.href}`,
    `--user-data-dir=${perfil}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-mode',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-default-apps',
    '--disable-extensions',
    '--disable-sync',
    '--disable-domain-reliability',
    '--no-pings',
    '--proxy-server=http://127.0.0.1:9',
    '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1',
    '--window-size=900,700',
  ];
}

/** PIDs de msedge.exe cuja linha de comando cita ESTE perfil (unico por execucao). Nunca casa com o Edge do dia a dia. */
export function listarProcessosDoPerfil(perfil) {
  const comando =
    "Get-CimInstance Win32_Process -Filter \"Name='msedge.exe'\" | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($env:CP_PERFIL) } | ForEach-Object { $_.ProcessId }";
  return new Promise((resolve, reject) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', comando],
      { env: { ...process.env, CP_PERFIL: perfil }, windowsHide: true, timeout: 20_000 },
      (erro, saida) => {
        if (erro) return reject(new Error('não foi possível listar os processos do Edge'));
        resolve(String(saida).split(/\r?\n/).map((l) => Number(l.trim())).filter((n) => Number.isInteger(n) && n > 0));
      });
  });
}

/** Encerra (com a arvore de filhos) os PIDs informados. So e usado com processos que o proprio prototipo abriu. */
export async function encerrarProcessos(pids) {
  for (const pid of pids) {
    await new Promise((resolve) => execFile('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => resolve()));
  }
}

// ------------------------------------------------------------------------------------------------ trava de instancia unica
/** Nome da trava: um "named pipe" do Windows, proprio de cada usuario. O Windows o solta sozinho se o processo morrer. */
export function nomeDaTravaPadrao(identidade = os.userInfo().username) {
  const marca = createHash('sha256').update(String(identidade).toLowerCase()).digest('hex').slice(0, 16);
  return `\\\\.\\pipe\\consulta-prefeituras-prototipo-${marca}`;
}

/**
 * Tenta pegar a trava. Devolve { liberar() } ou null se outra instancia a detem. Nao ha arquivo de trava: nada fica "preso"
 * depois de uma queda, e nao ha PID antigo para interpretar.
 */
export function adquirirTrava(nome) {
  return new Promise((resolve, reject) => {
    const servidor = net.createServer((conexao) => conexao.destroy());
    servidor.once('error', (erro) => {
      if (erro.code === 'EADDRINUSE' || erro.code === 'EACCES') resolve(null);
      else reject(erro);
    });
    servidor.listen(nome, () => resolve({ liberar: () => new Promise((fim) => servidor.close(() => fim())) }));
  });
}

// ------------------------------------------------------------------------------------------------ servidor de teste
const VARIAVEIS_QUE_NAO_VAO_PARA_O_SERVIDOR = ['DADOS_DIR', 'EXPORT_DIR', 'CACHE_DIR', 'ENV_FILE', 'GOOGLE_MAPS_ROUTES_API_KEY', 'GOOGLE_ROTAS_ATIVO', 'NODE_OPTIONS'];

/**
 * Ambiente do processo do servidor: APP_DADOS temporaria e SEM as variaveis que a venceriam (DADOS_DIR etc., que poderiam
 * apontar para dados reais), sem chave do Google e sem NODE_OPTIONS. (No Windows os nomes nao diferenciam maiusculas.)
 */
export function ambienteDoServidor(env, appDados) {
  const bloqueadas = new Set(VARIAVEIS_QUE_NAO_VAO_PARA_O_SERVIDOR.map((n) => n.toUpperCase()).concat('APP_DADOS'));
  const limpo = Object.fromEntries(Object.entries(env).filter(([nome]) => !bloqueadas.has(nome.toUpperCase())));
  return { ...limpo, APP_DADOS: appDados };
}

const esperarSaida = (filho) => (filho.exitCode !== null || filho.signalCode !== null
  ? Promise.resolve()
  : new Promise((resolve) => filho.once('exit', () => resolve())));
const comPrazo = (promessa, ms) => {
  let temporizador;
  return Promise.race([promessa.then(() => true), new Promise((r) => { temporizador = setTimeout(() => r(false), ms); })])
    .finally(() => clearTimeout(temporizador));
};

/**
 * Sobe o servidor de teste como processo separado, numa porta livre escolhida pelo sistema (porta 0) em 127.0.0.1.
 * O pipe de entrada e a "corda de vida": se este processo morrer, o servidor ve o fim do pipe e se encerra sozinho.
 */
export function iniciarServidorDeTeste({ env, aoRelatorio = () => {}, prazoMs = 15_000 }) {
  const filho = spawn(process.execPath, [path.join(PASTA_DO_DESKTOP, 'servidor-teste.js')], { env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  let erros = '';
  filho.stderr.on('data', (d) => { erros = (erros + d).slice(-500); });
  filho.stdin.on('error', () => {}); // o servidor ja saiu
  const fechar = async () => {
    try { filho.stdin.end(); } catch { /* ja fechado */ }
    if (await comPrazo(esperarSaida(filho), 5_000)) return true;
    filho.kill();
    return comPrazo(esperarSaida(filho), 5_000);
  };
  return new Promise((resolve, reject) => {
    const temporizador = setTimeout(() => { filho.kill(); reject(new Error('o servidor de teste não ficou pronto a tempo')); }, prazoMs);
    filho.once('exit', (codigo) => { clearTimeout(temporizador); reject(new Error(`o servidor de teste saiu antes de ficar pronto (código ${codigo}). ${erros.trim()}`)); });
    filho.once('error', (erro) => { clearTimeout(temporizador); reject(erro); });
    createInterface({ input: filho.stdout }).on('line', (linha) => {
      let mensagem;
      try { mensagem = JSON.parse(linha); } catch { return; }
      if (mensagem.tipo === 'pronto') {
        clearTimeout(temporizador);
        resolve({ filho, porta: mensagem.porta, pid: filho.pid, url: `http://127.0.0.1:${mensagem.porta}/`, fechar });
      } else if (mensagem.tipo === 'relatorio') aoRelatorio(mensagem);
    });
  });
}

// ------------------------------------------------------------------------------------------------ o ciclo
const dentroDe = (pasta, alvo) => {
  const relativo = path.relative(path.resolve(pasta), path.resolve(alvo));
  return relativo === '' || (!relativo.startsWith('..') && !path.isAbsolute(relativo));
};
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));

/** Espera a lista de processos do perfil ficar vazia. Devolve os PIDs que restaram ([] = confirmado). Lanca se nao der para listar. */
async function esperarSemProcessos(listar, perfil, graciaMs, intervaloMs) {
  const limite = Date.now() + graciaMs;
  for (;;) {
    const restantes = await listar(perfil);
    if (restantes.length === 0 || Date.now() >= limite) return restantes;
    await pausa(intervaloMs);
  }
}

/**
 * Executa o prototipo do comeco ao fim. As dependencias sao injetaveis para os testes (que NAO abrem janela).
 * @returns {Promise<object>} relatorio do ciclo; `codigo` segue CODIGOS
 */
export async function executarPrototipo({
  localizar = () => localizarEdge(),
  abrirEdge = (executavel, argumentos) => spawn(executavel, argumentos, { stdio: 'ignore' }),
  listarProcessos = listarProcessosDoPerfil,
  encerrar = encerrarProcessos,
  iniciarServidor = ({ env: ambiente, aoRelatorio }) => iniciarServidorDeTeste({ env: ambiente, aoRelatorio }),
  nomeTrava = nomeDaTravaPadrao(),
  baseTemporaria = BASE_TEMPORARIA_PADRAO,
  env = process.env,
  log = () => {},
  sinal = undefined,
  graciaMs = 15_000,
  intervaloMs = 500,
} = {}) {
  const r = {
    codigo: CODIGOS.ok, porta: null, perfil: null, base: null, pidDoServidor: null, pidDoEdge: null, relatorioDaPagina: null,
    fechamentoConfirmado: false, interrompido: false, processosRestantes: [], servidorEncerrado: null, temporariosRemovidos: null,
    travaLiberada: null, tempoDeJanelaMs: null,
  };
  if (env.LOCALAPPDATA && dentroDe(env.LOCALAPPDATA, baseTemporaria)) {
    log('A pasta temporária do protótipo não pode ficar dentro de %LOCALAPPDATA%. Nada foi criado.');
    return { ...r, codigo: CODIGOS.erroDeConfiguracao };
  }
  const executavel = localizar();
  if (!executavel) {
    log(MENSAGEM_SEM_EDGE);
    return { ...r, codigo: CODIGOS.edgeAusente };
  }
  const trava = await adquirirTrava(nomeTrava);
  if (!trava) {
    log('O protótipo já está aberto neste usuário. Feche a janela existente antes de abrir outra. Nada foi criado.');
    return { ...r, codigo: CODIGOS.jaAberto };
  }

  let servidor = null;
  let edge = null;
  let edgeSaiu = null;
  try {
    await mkdir(baseTemporaria, { recursive: true });
    r.base = await mkdtemp(path.join(baseTemporaria, 'execucao-'));
    const appDados = path.join(r.base, 'app-dados');
    r.perfil = path.join(r.base, 'perfil-edge');

    try {
      servidor = await iniciarServidor({
        env: ambienteDoServidor(env, appDados),
        appDados,
        base: r.base,
        aoRelatorio: (m) => { r.relatorioDaPagina = m; log(`A página abriu: modo de exibição "${m.modoDeExibicao}".`); },
      });
    } catch (erro) {
      log(`Não foi possível iniciar o servidor: ${erro.message}`);
      r.codigo = CODIGOS.servidor;
      return r;
    }
    r.porta = servidor.porta;
    r.pidDoServidor = servidor.pid;
    log(`${servidor.nome ?? 'Servidor de teste'} em ${servidor.url} (PID ${servidor.pid}).`);

    const inicio = Date.now();
    log(AVISO_DE_REDE_DO_EDGE);
    edge = abrirEdge(executavel, argumentosDoEdge({ url: servidor.url, perfil: r.perfil }));
    r.pidDoEdge = edge.pid ?? null;
    edgeSaiu = new Promise((resolve) => {
      edge.once('exit', () => resolve('edge-saiu'));
      edge.once('error', () => resolve('edge-erro'));
    });
    log(`Janela do Edge aberta (PID ${r.pidDoEdge}). Feche a janela para encerrar.`);

    const interrompido = new Promise((resolve) => {
      if (!sinal) return;
      if (sinal.aborted) resolve('interrompido');
      else sinal.addEventListener('abort', () => resolve('interrompido'), { once: true });
    });
    const motivo = await Promise.race([edgeSaiu, interrompido, esperarSaida(servidor.filho).then(() => 'servidor-saiu')]);
    r.tempoDeJanelaMs = Date.now() - inicio;

    if (motivo === 'edge-erro') {
      log('O Edge não pôde ser iniciado.');
      r.codigo = CODIGOS.edgeAusente;
      return r;
    }
    if (motivo !== 'edge-saiu') {
      // Interrupcao (Ctrl+C, console fechado) ou queda do servidor: fecha a janela que NOS abrimos.
      r.interrompido = motivo === 'interrompido';
      if (motivo === 'servidor-saiu') { r.codigo = CODIGOS.servidor; log('O servidor caiu: fechando a janela.'); }
      const abertos = await listarProcessos(r.perfil);
      await encerrar([...new Set([r.pidDoEdge, ...abertos].filter(Boolean))]);
    }

    // Confirmacao: nenhum processo do Edge com o perfil temporario pode continuar.
    try {
      const restantes = await esperarSemProcessos(listarProcessos, r.perfil, graciaMs, intervaloMs);
      if (restantes.length === 0) {
        r.fechamentoConfirmado = true;
        log('Janela fechada: nenhum processo do Edge com o perfil temporário continua em execução.');
      } else {
        r.processosRestantes = restantes;
        r.codigo = CODIGOS.fechamentoNaoConfirmado;
        log(`NÃO CONFIRMADO: o processo aberto saiu, mas o Edge continuou com o perfil temporário (PIDs ${restantes.join(', ')}). Encerrando esses processos do protótipo.`);
        await encerrar(restantes);
      }
    } catch (erro) {
      r.codigo = CODIGOS.fechamentoNaoConfirmado;
      log(`NÃO CONFIRMADO: ${erro.message}.`);
    }
    return r;
  } finally {
    if (servidor) {
      r.servidorEncerrado = await servidor.fechar();
      if (servidor.resumo) r.isolamento = servidor.resumo(); // o que o isolamento registrou (so no servidor real simulado)
      if (!r.servidorEncerrado && r.codigo === CODIGOS.ok) r.codigo = CODIGOS.limpeza;
    }
    if (r.base) {
      try {
        await rm(r.base, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
        r.temporariosRemovidos = true;
        await rmdir(baseTemporaria).catch(() => {}); // so apaga a pasta .tmp se estiver vazia
      } catch {
        r.temporariosRemovidos = false;
        if (r.codigo === CODIGOS.ok) r.codigo = CODIGOS.limpeza;
        log(`Não foi possível apagar a pasta temporária: ${r.base}`);
      }
    }
    await trava.liberar();
    r.travaLiberada = true;
  }
}
