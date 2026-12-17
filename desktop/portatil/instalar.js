/**
 * Ponto de entrada da instalacao: instala ou atualiza o PROGRAMA deste pacote para o usuario atual. Chamado por instalar.cmd (so o
 * programa) e, com --com-atalho, por instalar-e-abrir.cmd (os atalhos fazem parte da instalacao: se falharem, ela e desfeita).
 * Nao abre o aplicativo, nao inicia servidor e nao acessa a rede. Ver instalacao.js e atalho.js.
 */

import path from 'node:path';
import { instalarComAtalho } from './atalho.js';
import { CODIGOS_DA_INSTALACAO, instalar } from './instalacao.js';
import { RAIZ_DO_APP } from './lancar.js';

if (process.platform !== 'win32') {
  console.error('Este instalador é só para Windows.');
  process.exitCode = CODIGOS_DA_INSTALACAO.configuracao;
} else {
  const opcoes = { origem: path.dirname(RAIZ_DO_APP), log: (mensagem) => console.log(mensagem) };
  const resultado = process.argv.includes('--com-atalho') ? await instalarComAtalho(opcoes) : await instalar(opcoes);
  process.exitCode = resultado.codigo;
}
