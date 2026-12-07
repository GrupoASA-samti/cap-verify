/**
 * Ponto de entrada de instalar.cmd (etapa 5a): instala ou atualiza o PROGRAMA deste pacote para o usuario atual.
 * Nao abre o aplicativo, nao inicia servidor e nao acessa a rede. Ver instalacao.js.
 */

import path from 'node:path';
import { CODIGOS_DA_INSTALACAO, instalar } from './instalacao.js';
import { RAIZ_DO_APP } from './lancar.js';

if (process.platform !== 'win32') {
  console.error('Este instalador é só para Windows.');
  process.exitCode = CODIGOS_DA_INSTALACAO.configuracao;
} else {
  const resultado = await instalar({ origem: path.dirname(RAIZ_DO_APP), log: (mensagem) => console.log(mensagem) });
  process.exitCode = resultado.codigo;
}
