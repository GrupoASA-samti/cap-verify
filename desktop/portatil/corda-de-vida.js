/**
 * PACOTE PORTATIL (etapa 4): carregado com `node --import` antes do servidor. O pipe de entrada e a "corda de vida": se o
 * iniciador terminar ou morrer, o servidor ve o fim do pipe e se encerra. Nao fica servidor escondido.
 */

import { isMainThread } from 'node:worker_threads';

if (isMainThread) {
  const encerrar = () => process.exit(0);
  process.stdin.on('end', encerrar);
  process.stdin.on('close', encerrar);
  process.stdin.on('error', encerrar);
  process.stdin.resume();
}
