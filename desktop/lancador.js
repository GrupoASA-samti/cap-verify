/**
 * Lancador do PROTOTIPO (etapa 2): `node desktop/lancador.js`. Abre uma janela dedicada do Microsoft Edge com uma pagina
 * FALSA, e encerra tudo quando a janela e fechada. Nao e o aplicativo e nao usa dados reais. Ver desktop/ciclo.js.
 * Codigos de saida: ver CODIGOS em ciclo.js.
 */

import { executarPrototipo, CODIGOS } from './ciclo.js';

if (process.platform !== 'win32') {
  console.error('Este protótipo é só para Windows com Microsoft Edge.');
  process.exitCode = CODIGOS.erroDeConfiguracao;
} else {
  const interrupcao = new AbortController();
  // Ctrl+C, fechar o console (SIGHUP) e Ctrl+Break: fecham a janela aberta por nos e limpam tudo.
  for (const nome of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(nome, () => interrupcao.abort());
  const resultado = await executarPrototipo({ sinal: interrupcao.signal, log: (mensagem) => console.log(mensagem) });
  console.log(`RESULTADO ${JSON.stringify(resultado)}`);
  process.exitCode = resultado.codigo;
}
