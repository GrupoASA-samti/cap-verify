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
 * Sequencia: achar o Edge -> pegar a trava de instancia unica -> criar pastas TEMPORARIAS (perfil do Edge e, no prototipo,
 * APP_DADOS) -> subir o servidor -> abrir a janela (--app) -> acompanhar o processo aberto e o perfil -> encerrar o servidor ->
 * apagar as pastas temporarias -> soltar a trava.
 *
 * "Janela fechada" nunca e presumido: so e declarado quando (1) o processo do Edge que foi aberto saiu E (2) o perfil
 * temporario, visto em uso durante a sessao, deixou de estar em uso (ver perfilEmUso). Se isso nao acontecer, o resultado diz
 * "nao confirmado". NENHUM comando, shell ou outro executavel e usado para consultar ou encerrar processos: os unicos
 * processos iniciados sao o servidor (Node) e o Edge, e so esses dois sao encerrados, pela referencia que o Node tem deles.
 */

import { spawn } from 'node:child_process';
import net from 'node:net';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, rmdir, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const PASTA_DO_DESKTOP = path.dirname(fileURLToPath(import.meta.url));
/** Temporarios do prototipo. Fica na pasta do projeto (ignorada pelo Git): o %TEMP% do Windows fica dentro de %LOCALAPPDATA%. */
export const BASE_TEMPORARIA_PADRAO = path.join(PASTA_DO_DESKTOP, '.tmp');
export const CODIGOS = Object.freeze({
  ok: 0, erroDeConfiguracao: 1, edgeAusente: 2, jaAberto: 3, servidor: 4, fechamentoNaoConfirmado: 5, limpeza: 6,
  servidorAnteriorAtivo: 7,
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

/**
 * O perfil do Edge esta em uso? O navegador mantem o arquivo `lockfile` na pasta do perfil enquanto roda, e o Windows o apaga
 * quando ele termina (detalhe interno do Chromium, observado no Edge em 02/12/2026; nao e uma interface documentada). E so um
 * `stat` do Node. Qualquer erro que nao seja "nao existe" conta como EM USO: fechado nunca e presumido.
 */
export async function perfilEmUso(perfil, consultar = stat) {
  try {
    await consultar(path.join(perfil, 'lockfile'));
    return true;
  } catch (erro) {
    return erro.code !== 'ENOENT';
  }
}

// ------------------------------------------------------------------------------------------------ trava de instancia unica
/** Nome da trava: um "named pipe" do Windows, proprio de cada usuario. O Windows o solta sozinho se o processo morrer. */
export function nomeDaTravaPadrao(identidade = os.userInfo().username, prefixo = 'consulta-prefeituras-prototipo') {
  const marca = createHash('sha256').update(String(identidade).toLowerCase()).digest('hex').slice(0, 16);
  return `\\\\.\\pipe\\${prefixo}-${marca}`;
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

// ------------------------------------------------------------------------------------------------ trava do SERVIDOR
/**
 * A trava de instancia unica acima e do processo do INICIADOR e some quando ele termina. Para o caso de um servidor continuar vivo
 * depois do iniciador (saida nao confirmada), o proprio PROCESSO DO SERVIDOR segura uma segunda trava nomeada, ate morrer
 * (desktop/portatil/corda-de-vida.js, carregado dentro dele): o Windows a solta quando esse processo termina, por qualquer
 * motivo. O iniciador e o instalador conferem se ela esta livre ANTES de abrir ou de substituir a instalacao.
 * Nome: o da trava do aplicativo + este sufixo (o corda-de-vida.js so aceita nomes de pipe terminados nele).
 */
export const SUFIXO_DA_TRAVA_DO_SERVIDOR = '-servidor';
/** Variavel pela qual o iniciador diz ao servidor o nome da trava dele (copia do mesmo texto em corda-de-vida.js; um teste confere). */
export const VARIAVEL_DA_TRAVA_DO_SERVIDOR = 'TRAVA_DO_SERVIDOR';
export const nomeDaTravaDoServidor = (nomeDaTravaDoApp) => `${nomeDaTravaDoApp}${SUFIXO_DA_TRAVA_DO_SERVIDOR}`;

/**
 * A trava do servidor esta LIVRE (nenhum servidor vivo a segura)? Pega e solta na hora; so serve para conferir. Qualquer erro, ou a
 * trava ocupada (inclusive "sem permissao"), conta como NAO livre: na duvida, nao abre.
 */
export async function travaDoServidorLivre(nome, adquirir = adquirirTrava) {
  try {
    const trava = await adquirir(nome);
    if (!trava) return false;
    await trava.liberar();
    return true;
  } catch {
    return false;
  }
}

// ------------------------------------------------------------------------------------------------ servidor de teste
const VARIAVEIS_QUE_NAO_VAO_PARA_O_SERVIDOR = ['TRAVA_DO_SERVIDOR', 'CODIGO_DE_ENTRADA_DO_APP', 'DADOS_DIR', 'EXPORT_DIR', 'CACHE_DIR', 'PREFERENCIAS_DIR', 'ENV_FILE', 'GOOGLE_MAPS_ROUTES_API_KEY', 'GOOGLE_ROTAS_ATIVO', 'NODE_OPTIONS'];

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

/** Quanto o iniciador espera o servidor encerrar por conta propria (o servidor espera ate 10 s + 2 s; o limite dele e 13 s). */
export const ESPERA_ORDENADA_MS = 15_000;
/** Depois de `kill()` (so no processo que o proprio iniciador abriu): quanto esperar a saida. */
export const ESPERA_FORCADA_MS = 5_000;
/** Servidor sem saida confirmada: espera extra (com a trava de instancia unica mantida) antes de o iniciador terminar. */
export const ESPERA_PELO_SERVIDOR_MS = 60_000;
/** Codigos de saida do servidor (iguais aos de src/app/encerramento.js e corda-de-vida.js; um teste confere). */
export const SAIDAS_DO_SERVIDOR = Object.freeze({ ordenado: 0, prazoEsgotado: 3, limiteMaximo: 4 });

/**
 * Encerramento do servidor que ESTE iniciador abriu (so ele, pela referencia que o Node tem do processo):
 *   1. fecha o pipe de entrada: pede o encerramento ordenado (para de aceitar pedidos, deixa os em andamento terminarem);
 *   2. espera o processo sair por conta propria (`ordenadoMs`);
 *   3. so se ele nao sair, `kill()` no proprio processo e espera mais `forcadoMs`.
 * `fechar()` devolve true somente quando o PROCESSO saiu. `modo()` diz como foi: 'ordenado', 'operacoes-interrompidas' (o prazo
 * do servidor acabou), 'limite-maximo' (o limite da corda de vida), 'saida-inesperada' (saiu com outro codigo), 'forcado'
 * (precisou de kill) ou 'nao-confirmado' (nem o kill fez o processo sair no prazo). Nenhum comando, shell nem consulta de processos.
 */
export function criarFechamentoDoServidor(filho, { ordenadoMs = ESPERA_ORDENADA_MS, forcadoMs = ESPERA_FORCADA_MS } = {}) {
  let modo = null;
  const modoDaSaida = () => {
    if (filho.exitCode === SAIDAS_DO_SERVIDOR.ordenado) return 'ordenado';
    if (filho.exitCode === SAIDAS_DO_SERVIDOR.prazoEsgotado) return 'operacoes-interrompidas';
    if (filho.exitCode === SAIDAS_DO_SERVIDOR.limiteMaximo) return 'limite-maximo';
    return 'saida-inesperada';
  };
  const fechar = async () => {
    try { filho.stdin.end(); } catch { /* ja fechado */ }
    if (await comPrazo(esperarSaida(filho), ordenadoMs)) { modo = modoDaSaida(); return true; }
    filho.kill();
    const saiu = await comPrazo(esperarSaida(filho), forcadoMs);
    modo = saiu ? 'forcado' : 'nao-confirmado';
    return saiu;
  };
  return { fechar, modo: () => modo };
}

/**
 * Sobe o servidor de teste como processo separado, numa porta livre escolhida pelo sistema (porta 0) em 127.0.0.1.
 * O pipe de entrada e a "corda de vida": se este processo morrer, o servidor ve o fim do pipe e se encerra sozinho.
 */
export function iniciarServidorDeTeste({ env, aoRelatorio = () => {}, prazoMs = 15_000 }) {
  const filho = spawn(process.execPath, [path.join(PASTA_DO_DESKTOP, 'servidor-teste.js')], { env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  let erros = '';
  filho.stderr.on('data', (d) => { erros = (erros + d).slice(-500); });
  filho.stdin.on('error', () => {}); // o servidor ja saiu
  const { fechar, modo } = criarFechamentoDoServidor(filho);
  return new Promise((resolve, reject) => {
    const temporizador = setTimeout(() => { filho.kill(); reject(new Error('o servidor de teste não ficou pronto a tempo')); }, prazoMs);
    filho.once('exit', (codigo) => { clearTimeout(temporizador); reject(new Error(`o servidor de teste saiu antes de ficar pronto (código ${codigo}). ${erros.trim()}`)); });
    filho.once('error', (erro) => { clearTimeout(temporizador); reject(erro); });
    createInterface({ input: filho.stdout }).on('line', (linha) => {
      let mensagem;
      try { mensagem = JSON.parse(linha); } catch { return; }
      if (mensagem.tipo === 'pronto') {
        clearTimeout(temporizador);
        resolve({ filho, porta: mensagem.porta, pid: filho.pid, url: `http://127.0.0.1:${mensagem.porta}/`, fechar, modo });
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

/**
 * Acompanha a janela ate haver uma conclusao:
 *   'fechada'        o processo aberto saiu e o perfil, antes visto em uso, ficou livre por `estabilidadeMs`;
 *   'sem-sinal'      o processo saiu e o perfil nunca foi visto em uso (nada a confirmar);
 *   'processo-preso' o perfil foi liberado, mas o processo aberto continua depois de `graciaMs`;
 *   'prazo'          (so depois de um pedido de encerramento) nao houve conclusao no prazo;
 *   null             o acompanhamento foi cancelado.
 * Se o processo aberto sair com o perfil AINDA em uso (o Edge repassou a janela a outro processo), a janela segue aberta e o
 * acompanhamento continua, sem prazo.
 */
async function acompanharJanela({ r, edgeSaiu, estaEmUso, estado, graciaMs, intervaloMs, estabilidadeMs, log, aoAbrirJanela }) {
  let livreDesde = null;
  let saiuDesde = null;
  let avisou = false;
  for (;;) {
    if (estado.cancelado) return null;
    const emUso = await estaEmUso(r.perfil);
    const agora = Date.now();
    r.perfilEmUso = emUso;
    if (emUso) {
      if (!r.sinalDoPerfilVisto) aoAbrirJanela?.();
      r.sinalDoPerfilVisto = true;
      livreDesde = null;
    } else livreDesde ??= agora;
    const saiu = edgeSaiu();
    if (saiu) saiuDesde ??= agora;
    const livreHa = livreDesde === null ? 0 : agora - livreDesde;
    if (saiu && r.sinalDoPerfilVisto && !emUso && livreHa >= estabilidadeMs) return 'fechada';
    if (saiu && !r.sinalDoPerfilVisto && agora - saiuDesde >= graciaMs) return 'sem-sinal';
    if (!saiu && r.sinalDoPerfilVisto && !emUso && livreHa >= graciaMs) return 'processo-preso';
    if (estado.limite !== null && agora >= estado.limite) return 'prazo';
    if (saiu && emUso && !avisou && agora - saiuDesde >= graciaMs) {
      log('O processo aberto saiu, mas o perfil temporário continua em uso: a janela segue aberta. Aguardando o fechamento.');
      avisou = true;
    }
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
  estaEmUso = perfilEmUso,
  iniciarServidor = ({ env: ambiente, aoRelatorio }) => iniciarServidorDeTeste({ env: ambiente, aoRelatorio }),
  nomeTrava = nomeDaTravaPadrao(),
  baseTemporaria = BASE_TEMPORARIA_PADRAO,
  env = process.env,
  log = () => {},
  sinal = undefined,
  graciaMs = 15_000,
  intervaloMs = 500,
  estabilidadeMs = 2_000,
  // Usadas pelo pacote portatil (desktop/portatil/): APP_DADOS permanente, temporarios dentro dela e textos do aplicativo.
  appDados: appDadosPermanente = null,
  proibirEmLocalAppData = true,
  nomeDoPrograma = 'protótipo',
  mensagemSemEdge = MENSAGEM_SEM_EDGE,
  // Servidor sem saida confirmada: quanto esperar, SEGURANDO a trava de instancia unica, e como desistir (2o Ctrl+C).
  esperaPeloServidorMs = ESPERA_PELO_SERVIDOR_MS,
  sinalDeDesistencia = undefined,
  // Nome da trava que o PROPRIO SERVIDOR segura enquanto vive (null = nao confere; o pacote sempre informa).
  nomeTravaDoServidor = null,
  // Chamado quando o Edge passa a usar o perfil, ou seja, a janela abriu de fato (o pacote usa para fechar a janela preta).
  aoAbrirJanela = undefined,
  // Recebe o texto bruto de uma falha do servidor. So o modo visivel o mostra: ele pode ter caminhos, entao nunca vai ao registro.
  detalhar = () => {},
  // Pagina (HTML fixo) mostrada se o servidor cair com a janela ja aberta; sem ela, a janela e so fechada.
  avisoDeQueda = null,
} = {}) {
  const desistencia = new Promise((resolve) => {
    if (!sinalDeDesistencia) return;
    if (sinalDeDesistencia.aborted) resolve();
    else sinalDeDesistencia.addEventListener('abort', () => resolve(), { once: true });
  });
  const r = {
    codigo: CODIGOS.ok, porta: null, perfil: null, base: null, pidDoServidor: null, pidDoEdge: null, relatorioDaPagina: null,
    fechamentoConfirmado: false, interrompido: false, sinalDoPerfilVisto: false, processoDoEdgeSaiu: false, perfilEmUso: false,
    servidorEncerrado: null, encerramentoDoServidor: null, travaMantidaEmEspera: false, esperaPeloServidorMs: null, temporariosRemovidos: null, travaLiberada: null, tempoDeJanelaMs: null,
  };
  if (proibirEmLocalAppData && env.LOCALAPPDATA && dentroDe(env.LOCALAPPDATA, baseTemporaria)) {
    log('A pasta temporária do protótipo não pode ficar dentro de %LOCALAPPDATA%. Nada foi criado.');
    return { ...r, codigo: CODIGOS.erroDeConfiguracao };
  }
  const executavel = localizar();
  if (!executavel) {
    log(mensagemSemEdge);
    return { ...r, codigo: CODIGOS.edgeAusente };
  }
  const trava = await adquirirTrava(nomeTrava);
  if (!trava) {
    log(`O ${nomeDoPrograma} já está aberto neste usuário. Feche a janela existente antes de abrir outra. Nada foi criado.`);
    return { ...r, codigo: CODIGOS.jaAberto };
  }
  // A trava acima nao basta: um servidor de uma execucao anterior pode estar vivo mesmo depois de o iniciador dele ter terminado
  // (saida nao confirmada). Esse servidor segura a propria trava; se estiver ocupada, nao abre nada. Como esta trava do iniciador
  // ja esta presa, ninguem mais consegue entrar entre esta conferencia e a subida do novo servidor.
  if (nomeTravaDoServidor && !(await travaDoServidorLivre(nomeTravaDoServidor))) {
    log(`Um servidor do ${nomeDoPrograma} de uma execução anterior ainda está ativo (a trava dele está ocupada). Nada foi criado e nada foi aberto. ` +
      'Feche o "node.exe" aberto pelo aplicativo anterior (Gerenciador de Tarefas) e abra de novo.');
    await trava.liberar();
    return { ...r, codigo: CODIGOS.servidorAnteriorAtivo };
  }

  // Nome curto da pasta temporaria (ex.: tmp\execucao-ab12): o caminho completo traz o nome do usuario do Windows.
  const naBase = () => path.relative(path.dirname(baseTemporaria), r.base);
  let servidor = null;
  let edge = null;
  const estado = { cancelado: false, limite: null };
  try {
    await mkdir(baseTemporaria, { recursive: true });
    r.base = await mkdtemp(path.join(baseTemporaria, 'execucao-'));
    const appDados = appDadosPermanente ?? path.join(r.base, 'app-dados');
    r.perfil = path.join(r.base, 'perfil-edge');

    try {
      servidor = await iniciarServidor({
        env: ambienteDoServidor(env, appDados),
        appDados,
        base: r.base,
        travaDoServidor: nomeTravaDoServidor,
        aoRelatorio: (m) => { r.relatorioDaPagina = m; log(`A página abriu: modo de exibição "${m.modoDeExibicao}".`); },
      });
    } catch (erro) {
      log(`Não foi possível iniciar o servidor: ${erro.message}`);
      if (erro.detalhe) detalhar(erro.detalhe);
      r.codigo = CODIGOS.servidor;
      return r;
    }
    r.porta = servidor.porta;
    r.pidDoServidor = servidor.pid;
    log(`${servidor.nome ?? 'Servidor de teste'} em ${servidor.url} (PID ${servidor.pid}).`);

    const inicio = Date.now();
    log(AVISO_DE_REDE_DO_EDGE);
    // `urlDeAbertura` (so no pacote) leva o codigo de entrada da sessao: vai para o Edge e NUNCA para o registro, que usa `url`.
    try {
      edge = abrirEdge(executavel, argumentosDoEdge({ url: servidor.urlDeAbertura ?? servidor.url, perfil: r.perfil }));
    } catch {
      // Um erro de spawn pode trazer os argumentos, e com eles o codigo de entrada: nao e registrado nem repassado.
      log('O Edge não pôde ser iniciado.');
      r.codigo = CODIGOS.edgeAusente;
      return r;
    }
    r.pidDoEdge = edge.pid ?? null;
    const erroDoEdge = new Promise((resolve) => {
      edge.once('error', () => resolve('edge-erro'));
    });
    edge.once('exit', () => { r.processoDoEdgeSaiu = true; });
    log(`Janela do Edge aberta (PID ${r.pidDoEdge}). Feche a janela para encerrar.`);

    const interrompido = new Promise((resolve) => {
      if (!sinal) return;
      if (sinal.aborted) resolve('interrompido');
      else sinal.addEventListener('abort', () => resolve('interrompido'), { once: true });
    });
    const janela = acompanharJanela({ r, edgeSaiu: () => r.processoDoEdgeSaiu, estaEmUso, estado, graciaMs, intervaloMs, estabilidadeMs, log, aoAbrirJanela });
    let motivo = await Promise.race([janela, erroDoEdge, interrompido, esperarSaida(servidor.filho).then(() => 'servidor-saiu')]);
    r.tempoDeJanelaMs = Date.now() - inicio;

    if (motivo === 'edge-erro') {
      log('O Edge não pôde ser iniciado.');
      r.codigo = CODIGOS.edgeAusente;
      return r;
    }
    if (motivo === 'servidor-saiu') {
      r.codigo = CODIGOS.servidor;
      log(`O servidor caiu (código ${servidor.filho.exitCode ?? 'desconhecido'}).`);
      // Sem janela preta, fechar a janela em silencio nao explica nada: abre o aviso no mesmo Edge e espera a pessoa fechar.
      if (avisoDeQueda && r.sinalDoPerfilVisto && r.perfilEmUso) {
        try {
          const pagina = path.join(r.base, 'aplicativo-parou.html');
          await writeFile(pagina, avisoDeQueda);
          const argumentos = argumentosDoEdge({ url: servidor.url, perfil: r.perfil });
          argumentos[0] = `--app=${pathToFileURL(pagina).href}`;
          abrirEdge(executavel, argumentos).on?.('error', () => {});
          log('Aviso aberto na tela. Feche as janelas do aplicativo para encerrar.');
          motivo = await Promise.race([janela, interrompido]);
        } catch {
          log('Não foi possível abrir o aviso na tela.');
        }
      }
    }
    if (motivo === 'interrompido' || motivo === 'servidor-saiu') {
      // Interrupcao (Ctrl+C, console fechado) ou queda do servidor: encerra SOMENTE o processo do Edge que nos abrimos.
      r.interrompido = motivo === 'interrompido';
      estado.limite = Date.now() + graciaMs;
      edge.kill?.();
      motivo = await janela;
    }

    if (motivo === 'fechada') {
      r.fechamentoConfirmado = true;
      log('Janela fechada: o processo aberto saiu e o perfil temporário deixou de estar em uso.');
    } else {
      r.codigo = CODIGOS.fechamentoNaoConfirmado;
      if (motivo === 'processo-preso') {
        log('NÃO CONFIRMADO: o perfil temporário foi liberado, mas o processo aberto continua. Encerrando somente esse processo.');
        edge.kill?.();
      } else if (motivo === 'sem-sinal') {
        log('NÃO CONFIRMADO: o processo aberto saiu sem que o perfil temporário fosse visto em uso. Se a janela ainda estiver aberta, feche-a.');
      } else {
        log(`NÃO CONFIRMADO: o ${nomeDoPrograma} não conseguiu confirmar o fechamento da janela. Se ela ainda estiver aberta, feche-a.`);
      }
    }
    return r;
  } finally {
    // A trava de instancia unica e do proprio aplicativo e e SEMPRE solta no fim, mesmo que algo abaixo falhe.
    try {
      if (servidor) {
        // Encerramento ORDENADO: o servidor para de aceitar pedidos, deixa os em andamento terminarem e sai (ver
        // criarFechamentoDoServidor). So se nao sair no prazo e que o proprio processo que abrimos e encerrado.
        try {
          r.servidorEncerrado = await servidor.fechar();
        } catch {
          r.servidorEncerrado = false;
        }
        r.encerramentoDoServidor = servidor.modo?.() ?? null;
        if (servidor.resumo) { try { r.isolamento = servidor.resumo(); } catch { /* o resumo e so informativo */ } } // o que o isolamento registrou (so no servidor real simulado)
        if (!r.servidorEncerrado) {
          log('NÃO CONFIRMADO: o servidor do aplicativo não confirmou o encerramento. Se ele continuar rodando, feche-o pelo Gerenciador de Tarefas (o processo "node.exe" aberto por este aplicativo).');
          // A trava de instancia unica NAO e solta enquanto o servidor pode estar vivo: uma segunda instancia (ou o instalador, que
          // usa a mesma trava) poderia abrir e mexer nos mesmos dados com o servidor anterior ainda ativo. A trava e deste processo:
          // ela se solta quando ele termina (o Windows a solta sozinho), entao so se pode SEGURA-LA enquanto este processo espera.
          const filho = servidor.filho;
          if (filho && esperaPeloServidorMs > 0) {
            r.travaMantidaEmEspera = true;
            log('A trava de instância única continua MANTIDA: outra instância não pode abrir enquanto o servidor anterior pode estar ativo. ' +
              'Aguardando a saída dele (repita Ctrl+C para desistir da espera).');
            const inicioDaEspera = Date.now();
            await comPrazo(Promise.race([esperarSaida(filho), desistencia]), esperaPeloServidorMs);
            r.esperaPeloServidorMs = Date.now() - inicioDaEspera;
            if (filho.exitCode !== null || filho.signalCode !== null) {
              r.servidorEncerrado = true;
              r.encerramentoDoServidor = 'saiu-durante-a-espera';
              log('O servidor terminou durante a espera: encerramento confirmado.');
            } else {
              log('NÃO CONFIRMADO: o servidor continua sem confirmar a saída. A trava só será solta porque este aplicativo vai terminar (o Windows a solta junto com o processo); ' +
                'o servidor pode continuar ativo: feche o "node.exe" aberto por este aplicativo antes de abrir ou instalar de novo.');
            }
          }
          if (!r.servidorEncerrado && r.codigo === CODIGOS.ok) r.codigo = CODIGOS.limpeza;
        } else if (r.encerramentoDoServidor === 'forcado') {
          log('O servidor não encerrou por conta própria no prazo e foi encerrado à força (somente o processo que este aplicativo abriu).');
        } else if (r.encerramentoDoServidor === 'operacoes-interrompidas' || r.encerramentoDoServidor === 'limite-maximo') {
          log('O servidor encerrou, mas o prazo para as operações em andamento acabou e elas foram interrompidas.');
        }
      }
      estado.cancelado = true;
      if (edge) r.perfilEmUso = await estaEmUso(r.perfil);
      if (r.base && r.perfilEmUso) {
        // Nao se apaga um perfil que ainda esta em uso.
        r.temporariosRemovidos = false;
        log(`A pasta temporária não foi apagada porque o perfil do Edge ainda está em uso: ${naBase()}`);
      } else if (r.base && r.servidorEncerrado === false) {
        // Tambem nao se apaga a pasta enquanto o servidor pode estar rodando e usando-a.
        r.temporariosRemovidos = false;
        log(`A pasta temporária não foi apagada porque o servidor não confirmou o encerramento: ${naBase()}`);
      } else if (r.base) {
        try {
          await rm(r.base, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
          r.temporariosRemovidos = true;
          await rmdir(baseTemporaria).catch(() => {}); // so apaga a pasta .tmp se estiver vazia
        } catch {
          r.temporariosRemovidos = false;
          if (r.codigo === CODIGOS.ok) r.codigo = CODIGOS.limpeza;
          log(`Não foi possível apagar a pasta temporária: ${naBase()}`);
        }
      }
    } finally {
      await trava.liberar();
      r.travaLiberada = true;
    }
  }
}
