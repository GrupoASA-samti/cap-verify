/**
 * PACOTE PORTATIL (etapa 4): ponto de entrada usado por iniciar.cmd.
 *   (sem argumentos)  abre o aplicativo numa janela do Edge e encerra tudo quando a janela e fechada.
 *   --verificar       so confere que o Node embutido carrega o aplicativo e as bibliotecas. Nao inicia servidor, nao abre
 *                     janela, nao acessa a rede e nao cria arquivos.
 */

import { existsSync } from 'node:fs';
import path from 'node:path';
import { CODIGOS } from '../ciclo.js';
import { RAIZ_DO_APP, executarPortatil } from './lancar.js';

async function verificar() {
  for (const arquivo of ['src/app/server.js', 'src/app/public/index.html', 'package.json']) {
    if (!existsSync(path.join(RAIZ_DO_APP, arquivo))) throw new Error(`arquivo ausente no pacote: ${arquivo}`);
  }
  // Modulos sem efeito ao importar (server.js NAO: importar ja iniciaria o servidor).
  await import('../../src/app/consolidar.js');
  await import('../../src/app/exportar-excel.js');
  await import('read-excel-file/node');
  await import('write-excel-file/node');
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
} else {
  const interrupcao = new AbortController();
  const desistencia = new AbortController();
  // Ctrl+C, fechar o console (SIGHUP) e Ctrl+Break: fecham a janela aberta por nos e limpam tudo. Um SEGUNDO sinal so serve para
  // desistir da espera pelo servidor que nao confirmou a saida (a trava de instancia unica fica mantida durante essa espera).
  for (const nome of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) {
    process.on(nome, () => { if (interrupcao.signal.aborted) desistencia.abort(); else interrupcao.abort(); });
  }
  const resultado = await executarPortatil({ sinal: interrupcao.signal, sinalDeDesistencia: desistencia.signal, log: (mensagem) => console.log(mensagem) });
  process.exitCode = resultado.codigo;
}
