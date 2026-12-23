/**
 * PACOTE PORTATIL (etapa 4): ponto de entrada usado por iniciar.cmd.
 *   (sem argumentos)  abre o aplicativo numa janela do Edge, sem deixar janela preta: ela fecha quando o Edge abre. Tudo e
 *                     encerrado quando a janela do Edge e fechada. Se nao abrir, a janela preta fica com o motivo.
 *   --visivel         o mesmo, mantendo a janela preta aberta com as mensagens (para diagnostico).
 *   --verificar       so confere que o Node embutido carrega o aplicativo e as bibliotecas. Nao inicia servidor, nao abre
 *                     janela, nao acessa a rede e nao cria arquivos.
 */

import { existsSync } from 'node:fs';
import path from 'node:path';
import { CODIGOS } from '../ciclo.js';
import { fileURLToPath } from 'node:url';
import { RAIZ_DO_APP, abrirSemJanela, executarPortatil } from './lancar.js';
import { comCodigoDoErro } from '../../src/app/registro-seguro.js';

async function verificar() {
  for (const arquivo of ['src/app/server.js', 'src/app/public/index.html', 'package.json']) {
    if (!existsSync(path.join(RAIZ_DO_APP, arquivo))) throw new Error(`arquivo ausente no pacote: ${arquivo}`);
  }
  // Modulos sem efeito ao importar (server.js NAO: importar ja iniciaria o servidor).
  await import('../../src/app/consolidar.js');
  await import('read-excel-file/node');
  console.log(`VERIFICADO: Node ${process.version} (${process.arch}) carregou o aplicativo e as bibliotecas.`);
}

if (process.platform !== 'win32') {
  console.error('Este aplicativo é só para Windows com Microsoft Edge.');
  process.exitCode = CODIGOS.erroDeConfiguracao;
} else if (process.argv.includes('--verificar')) {
  try {
    await verificar();
  } catch (erro) {
    console.error(`FALHA na verificação: ${erro.message}`);
    process.exitCode = CODIGOS.erroDeConfiguracao;
  }
} else if (process.argv.includes('--visivel') || process.argv.includes('--em-segundo-plano')) {
  const semJanela = process.argv.includes('--em-segundo-plano');
  // Sem janela, o stderr e o arquivo de registro; enquanto a janela preta espera, a mensagem tambem vai para ela.
  const avisar = (mensagem) => { if (process.connected) process.send(mensagem, () => {}); };
  const log = semJanela
    ? (texto) => { process.stderr.write(`${new Date().toISOString()} ${texto}\n`); avisar({ texto }); }
    : (texto) => console.log(texto);
  const interrupcao = new AbortController();
  const desistencia = new AbortController();
  // Ctrl+C, fechar o console (SIGHUP) e Ctrl+Break: fecham a janela aberta por nos e limpam tudo. Um SEGUNDO sinal so serve para
  // desistir da espera pelo servidor que nao confirmou a saida (a trava de instancia unica fica mantida durante essa espera).
  for (const nome of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) {
    process.on(nome, () => { if (interrupcao.signal.aborted) desistencia.abort(); else interrupcao.abort(); });
  }
  // Falha nao prevista: o registro recebe so o texto fixo e o codigo tecnico, nunca a pilha do Node (que traz caminhos).
  const falhaInesperada = (erro) => {
    log(comCodigoDoErro('O aplicativo parou por uma falha não prevista.', erro));
    if (!semJanela) console.error(erro);
    process.exit(CODIGOS.servidor);
  };
  process.on('uncaughtException', falhaInesperada);
  try {
    const resultado = await executarPortatil({
      sinal: interrupcao.signal, sinalDeDesistencia: desistencia.signal, log, aoAbrirJanela: () => avisar({ pronto: true }),
      ...(semJanela ? {} : { detalhar: (texto) => console.log(texto) }),
    });
    process.exitCode = resultado.codigo;
  } catch (erro) {
    falhaInesperada(erro);
  }
} else {
  console.log('Abrindo o aplicativo. Esta janela fecha sozinha.');
  process.exitCode = await abrirSemJanela({
    env: process.env, raizDoPacote: path.dirname(RAIZ_DO_APP), argumentos: [fileURLToPath(import.meta.url), '--em-segundo-plano'],
    log: (mensagem) => console.log(mensagem),
  });
}
