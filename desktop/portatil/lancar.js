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
import net from 'node:net';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  CODIGOS, VARIAVEL_DA_TRAVA_DO_SERVIDOR, criarFechamentoDoServidor, executarPrototipo, nomeDaTravaDoServidor, nomeDaTravaPadrao,
} from '../ciclo.js';
import { raizDosDadosDoApp } from '../../src/app/caminhos.js';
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
    filho.once('error', (erro) => { clearTimeout(temporizador); reject(erro); });
    filho.once('exit', (codigo) => { clearTimeout(temporizador); reject(new Error(`o servidor saiu antes de ficar pronto (código ${codigo}). ${erros.trim()}`.trim())); });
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
    mensagemSemEdge: MENSAGEM_SEM_EDGE_NO_PACOTE,
  });
}
