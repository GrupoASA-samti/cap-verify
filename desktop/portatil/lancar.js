/**
 * PACOTE PORTATIL (etapa 4): ciclo de vida do aplicativo empacotado. Vai DENTRO do pacote (app/desktop/portatil/) e roda com o
 * Node embutido (runtime/node.exe). Ponto de entrada: iniciar.js.
 *
 * - Dados, exportacoes, cache e .env ficam FORA do pacote, numa raiz APP_DADOS por usuario: a variavel APP_DADOS, se definida
 *   (caminho absoluto), senao %LOCALAPPDATA%\ConsultaPrefeituras. Uma raiz dentro do pacote e recusada.
 * - O servidor e o do projeto (src/app/server.js), so em 127.0.0.1 e numa porta livre, com o token de sessao por execucao ligado
 *   (src/app/sessao-local.js): so atende a janela aberta aqui.
 * - A janela e a do Microsoft Edge em modo de aplicativo, com perfil TEMPORARIO em <APP_DADOS>/tmp, apagado ao fechar.
 *
 * Sem dependencias. So Windows.
 */

import { spawn } from 'node:child_process';
import { closeSync, mkdirSync, openSync, statSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  CODIGOS, VARIAVEL_DA_TRAVA_DO_SERVIDOR, criarFechamentoDoServidor, executarPrototipo, nomeDaTravaDoServidor, nomeDaTravaPadrao,
} from '../ciclo.js';
import { raizDosDadosDoApp } from '../../src/app/caminhos.js';
import { comCodigoDoErro } from '../../src/app/registro-seguro.js';
import { CAMINHO_DE_ENTRADA, VARIAVEL_DO_CODIGO_DE_ENTRADA, gerarCodigoDeEntrada } from '../../src/app/sessao-local.js';

/** Pasta `app/` do pacote (onde ficam src/, desktop/, node_modules/ e package.json). */
export const RAIZ_DO_APP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const NOME_DA_PASTA_DE_DADOS = 'ConsultaPrefeituras';
export const PREFIXO_DA_TRAVA = 'consulta-prefeituras';
/** A trava de instancia unica do aplicativo. O instalador usa a MESMA para recusar instalar com o aplicativo aberto. */
export const nomeDaTravaDoAplicativo = () => nomeDaTravaPadrao(undefined, PREFIXO_DA_TRAVA);

export const MENSAGEM_SEM_EDGE_NO_PACOTE =
  'O Microsoft Edge (msedge.exe) não foi encontrado neste computador. O aplicativo usa uma janela do Edge: instale o Edge e abra de novo. ' +
  'Nada foi criado e nenhum servidor foi iniciado.';

const dentroDe = (pasta, alvo) => {
  const relativo = path.relative(path.resolve(pasta).toLowerCase(), path.resolve(alvo).toLowerCase());
  return relativo === '' || (!relativo.startsWith('..') && !path.isAbsolute(relativo));
};

/** O que a pessoa ve se o servidor cair com a janela aberta. Texto fixo: nada da falha nem das consultas entra aqui. */
export const AVISO_DE_QUEDA = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>O aplicativo parou</title>
<body style="font:16px/1.5 'Segoe UI',sans-serif;max-width:36em;margin:2em auto;padding:0 1em">
<h1>O aplicativo parou</h1>
<p>Houve uma falha e não é mais possível consultar nem salvar.</p>
<p>Se precisar de algo que está na outra janela, copie ou anote agora. Depois feche as janelas e abra de novo pelo atalho.</p>
<p>Se repetir, avise quem cuida do aplicativo e envie este arquivo (cole o caminho na barra do Explorador de Arquivos):<br>
<code>%LOCALAPPDATA%\\ConsultaPrefeituras\\registro\\aplicativo.log</code></p>`;

/** A raiz de dados do usuario. Lanca erro (com mensagem para a tela) se nao der para decidir com seguranca. */
export function pastaDeDadosDoUsuario(env, raizDoPacote) {
  let raiz = raizDosDadosDoApp(env); // APP_DADOS relativa e erro
  if (!raiz) {
    if (!env.LOCALAPPDATA || !path.isAbsolute(env.LOCALAPPDATA)) {
      throw new Error('Não foi possível descobrir a pasta de dados do usuário (LOCALAPPDATA ausente). Nada foi criado.');
    }
    raiz = path.join(env.LOCALAPPDATA, NOME_DA_PASTA_DE_DADOS);
  }
  if (dentroDe(raizDoPacote, raiz)) {
    throw new Error('A pasta de dados não pode ficar dentro da pasta do aplicativo (atualizar o aplicativo apagaria os dados). Nada foi criado.');
  }
  return path.resolve(raiz);
}

function portaLivre() {
  return new Promise((resolve, reject) => {
    const sonda = net.createServer();
    sonda.once('error', reject);
    sonda.listen(0, '127.0.0.1', () => {
      const { port } = sonda.address();
      sonda.close(() => resolve(port));
    });
  });
}

/**
 * Sobe o servidor do pacote. `preCarregar`, `ambienteExtra` e `aoEvento` existem para o TESTE do pacote (isolamento e fontes
 * simuladas); o iniciador entregue ao usuario nao os usa e nao ha variavel nem argumento que os ligue.
 * `sessao`: liga o token de sessao por execucao. O codigo de entrada e sorteado aqui, vai ao servidor pelo ambiente e volta SO em
 * `urlDeAbertura` (o endereco para a janela); `url` continua sem ele e e o que pode ir para o registro.
 */
export async function iniciarServidorDoPacote({
  env, executavel = process.execPath, raizDoApp = RAIZ_DO_APP, porta = null, preCarregar = [], ambienteExtra = {}, aoEvento = () => {},
  prazoMs = 30_000, travaDoServidor = null, sessao = false,
}) {
  const escolhida = porta ?? (await portaLivre());
  const corda = pathToFileURL(path.join(raizDoApp, 'desktop', 'portatil', 'corda-de-vida.js')).href;
  const argumentos = [corda, ...preCarregar].flatMap((modulo) => ['--import', modulo]).concat(path.join('src', 'app', 'server.js'));
  const codigoDeEntrada = sessao ? gerarCodigoDeEntrada() : null;
  // O codigo so pode vir daqui: um valor herdado do ambiente e retirado (no Windows os nomes nao diferenciam maiusculas).
  const herdado = Object.fromEntries(Object.entries({ ...env, ...ambienteExtra }).filter(([nome]) => nome.toUpperCase() !== VARIAVEL_DO_CODIGO_DE_ENTRADA));
  const filho = spawn(executavel, argumentos, {
    // O servidor segura a PROPRIA trava nomeada enquanto viver (corda-de-vida.js); ver a trava do servidor em ../ciclo.js.
    cwd: raizDoApp, env: { ...herdado, ...(travaDoServidor ? { [VARIAVEL_DA_TRAVA_DO_SERVIDOR]: travaDoServidor } : {}), ...(codigoDeEntrada ? { [VARIAVEL_DO_CODIGO_DE_ENTRADA]: codigoDeEntrada } : {}), PORT: String(escolhida) }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
  });
  let erros = '';
  filho.stderr.on('data', (d) => { erros = (erros + d).slice(-800); });
  filho.stdin.on('error', () => {});
  // Encerramento ORDENADO: fecha o pipe (o servidor para de aceitar pedidos e deixa os em andamento terminarem) e so depois do
  // prazo encerra o proprio processo que abrimos. Ver criarFechamentoDoServidor em ../ciclo.js.
  const { fechar, modo } = criarFechamentoDoServidor(filho);
  return new Promise((resolve, reject) => {
    const temporizador = setTimeout(() => { filho.kill(); reject(new Error('o servidor não ficou pronto a tempo.')); }, prazoMs);
    filho.once('error', (erro) => { clearTimeout(temporizador); reject(new Error(comCodigoDoErro('o processo do servidor não pôde ser iniciado.', erro))); });
    // A saida de erro do servidor vai a parte (`detalhe`): pode ter caminhos e nao entra no registro.
    filho.once('exit', (codigo) => { clearTimeout(temporizador); reject(Object.assign(new Error(`o servidor saiu antes de ficar pronto (código ${codigo}).`), { detalhe: erros.trim() })); });
    createInterface({ input: filho.stdout }).on('line', (linha) => {
      aoEvento(linha);
      if (!linha.startsWith('{') && linha.includes(`http://127.0.0.1:${escolhida}`)) {
        clearTimeout(temporizador);
        resolve({
          filho, pid: filho.pid, porta: escolhida, url: `http://127.0.0.1:${escolhida}/`, nome: 'Servidor do aplicativo', fechar, modo,
          ...(codigoDeEntrada ? { urlDeAbertura: `http://127.0.0.1:${escolhida}${CAMINHO_DE_ENTRADA}?c=${codigoDeEntrada}` } : {}),
        });
      }
    });
  });
}

/** Registro das execucoes sem janela preta: so mensagens do iniciador e falhas do Node; nunca resultados de consulta. */
export const ARQUIVO_DE_REGISTRO = path.join('registro', 'aplicativo.log');
const TAMANHO_MAXIMO_DO_REGISTRO = 200_000; // passou disso, o proximo inicio comeca o arquivo de novo

/**
 * Abre o aplicativo num processo SEM CONSOLE. Devolve o codigo para o iniciar.cmd: 0 quando a janela do Edge foi aberta (a
 * janela preta pode fechar) ou o codigo da falha (ela fica aberta). Ate la as mensagens aparecem na janela preta; depois, so no
 * registro. Os processos continuam visiveis no Gerenciador de Tarefas: nada e escondido do Windows nem do antivirus.
 */
export function abrirSemJanela({ env, raizDoPacote, argumentos, executavel = process.execPath, log }) {
  let registro;
  let saida;
  try {
    registro = path.join(pastaDeDadosDoUsuario(env, raizDoPacote), ARQUIVO_DE_REGISTRO);
    mkdirSync(path.dirname(registro), { recursive: true });
    const tamanho = statSync(registro, { throwIfNoEntry: false })?.size ?? 0;
    saida = openSync(registro, tamanho > TAMANHO_MAXIMO_DO_REGISTRO ? 'w' : 'a');
  } catch (erro) {
    log(erro.message);
    return Promise.resolve(CODIGOS.erroDeConfiguracao);
  }
  let filho;
  try {
    filho = spawn(executavel, argumentos, { env, detached: true, windowsHide: true, stdio: ['ignore', 'ignore', saida, 'ipc'] });
  } catch (erro) { // ex.: antivirus ou politica recusando o processo: a janela preta fica, com o motivo
    log(comCodigoDoErro('O aplicativo não abriu: o Windows recusou iniciar o processo.', erro));
    return Promise.resolve(CODIGOS.servidor);
  } finally {
    closeSync(saida);
  }
  return new Promise((resolve) => {
    const falhou = (codigo) => {
      log(`O aplicativo não abriu. Detalhes em: ${registro}`);
      resolve(codigo || CODIGOS.servidor);
    };
    filho.on('message', (m) => {
      if (m?.texto) log(m.texto);
      if (!m?.pronto) return;
      filho.removeAllListeners('close');
      filho.disconnect();
      filho.unref();
      resolve(CODIGOS.ok);
    });
    filho.once('error', () => falhou());
    filho.once('close', falhou);
  });
}

/**
 * Executa o aplicativo empacotado do comeco ao fim. As dependencias sao injetaveis para os testes.
 * @returns {Promise<object>} relatorio do ciclo (ver executarPrototipo); `codigo` segue CODIGOS
 */
export async function executarPortatil({
  env = process.env, raizDoPacote = path.dirname(RAIZ_DO_APP),
  iniciarServidor = ({ env: ambiente, travaDoServidor }) => iniciarServidorDoPacote({ env: ambiente, travaDoServidor, sessao: true }),
  nomeTrava = nomeDaTravaDoAplicativo(), nomeTravaDoServidor = nomeDaTravaDoServidor(nomeTrava), log = () => {}, ...opcoes
} = {}) {
  let appDados;
  try {
    appDados = pastaDeDadosDoUsuario(env, raizDoPacote);
  } catch (erro) {
    log(erro.message);
    return { codigo: CODIGOS.erroDeConfiguracao };
  }
  return executarPrototipo({
    ...opcoes,
    env,
    log,
    nomeTrava,
    nomeTravaDoServidor,
    iniciarServidor,
    appDados,
    baseTemporaria: path.join(appDados, 'tmp'),
    proibirEmLocalAppData: false,
    nomeDoPrograma: 'aplicativo',
    avisoDeQueda: AVISO_DE_QUEDA,
    mensagemSemEdge: MENSAGEM_SEM_EDGE_NO_PACOTE,
  });
}
