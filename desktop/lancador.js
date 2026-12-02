/**
 * Lancador do PROTOTIPO: `node desktop/lancador.js`. Abre uma janela dedicada do Microsoft Edge e encerra tudo quando a
 * janela e fechada. Etapa 3 (padrao): o aplicativo REAL, isolado em pastas temporarias, com as fontes SIMULADAS e o Google
 * desligado (simulacao/). Com `--servidor-de-teste`: a pagina falsa da etapa 2. Nunca usa dados reais. Ver desktop/ciclo.js.
 * Codigos de saida: ver CODIGOS em ciclo.js.
 */

import { executarPrototipo, CODIGOS } from './ciclo.js';
import { iniciarAppSimulado } from './simulacao/app-simulado.js';

if (process.platform !== 'win32') {
  console.error('Este protótipo é só para Windows com Microsoft Edge.');
  process.exitCode = CODIGOS.erroDeConfiguracao;
} else {
  const interrupcao = new AbortController();
  // Ctrl+C, fechar o console (SIGHUP) e Ctrl+Break: fecham a janela aberta por nos e limpam tudo.
  for (const nome of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(nome, () => interrupcao.abort());
  const opcoes = { sinal: interrupcao.signal, log: (mensagem) => console.log(mensagem) };
  if (!process.argv.includes('--servidor-de-teste')) {
    console.log('ENSAIO: aplicativo real com fontes SIMULADAS e dados FICTÍCIOS, em pastas temporárias. Google desligado.');
    opcoes.iniciarServidor = ({ env, appDados, base }) => iniciarAppSimulado({ env, appDados, base });
  }
  const resultado = await executarPrototipo(opcoes);
  console.log(`RESULTADO ${JSON.stringify(resultado)}`);
  process.exitCode = resultado.codigo;
}
