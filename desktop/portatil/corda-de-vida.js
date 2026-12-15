/**
 * PACOTE PORTATIL (etapa 4): carregado com `node --import` antes do servidor. O pipe de entrada e a "corda de vida": se o
 * iniciador terminar ou morrer, o servidor ve o fim do pipe e se encerra. Nao fica servidor escondido.
 *
 * ENCERRAMENTO ORDENADO (15/12/2026): a logica esta em src/app/encerramento.js (`criarCordaDeVida`, testavel sem processo real).
 * Se o servidor registrou o evento de encerramento, o fim do pipe so PEDE o encerramento (parar de aceitar pedidos, deixar os em
 * andamento terminarem e sair por conta propria), com um limite maximo; sem o evento, sai na hora, como antes. Nenhum comando,
 * shell nem outro processo: so o proprio processo se encerra.
 *
 * TRAVA DO SERVIDOR (15/12/2026): se o iniciador deu o nome de uma trava (variavel TRAVA_DO_SERVIDOR), ESTE processo a segura
 * enquanto viver: um "named pipe" do Windows, que o sistema solta quando o processo termina, por qualquer motivo (inclusive a forca).
 * Assim, mesmo que o iniciador termine antes do servidor (saida nao confirmada), uma segunda instancia e o instalador veem a trava
 * ocupada e nao abrem nem substituem nada. Se a trava ja estiver ocupada (outro servidor vivo), este servidor NAO inicia. O
 * canal e so local (pipe nomeado; nenhuma rede) e a variavel so aceita nomes de pipe terminados em "-servidor". Fica aqui, fora de
 * src/, porque o teste de telemetria proibe node:net em src/.
 */

import net from 'node:net';
import { isMainThread } from 'node:worker_threads';
import { criarCordaDeVida } from '../../src/app/encerramento.js';

/** O mesmo texto de VARIAVEL_DA_TRAVA_DO_SERVIDOR em ../ciclo.js (um teste confere). Nao importa ../ciclo.js: ele inicia nada, mas e do iniciador. */
const VARIAVEL_DA_TRAVA_DO_SERVIDOR = 'TRAVA_DO_SERVIDOR';
const NOME_VALIDO = /^\\\\\.\\pipe\\[A-Za-z0-9._-]+-servidor$/;
/** Codigos de saida antes de o servidor iniciar (o iniciador os ve como "saiu antes de ficar pronto"). */
const SAIDA_TRAVA_OCUPADA = 5;
const SAIDA_NOME_INVALIDO = 6;

async function segurarATravaDoServidor() {
  const nome = process.env[VARIAVEL_DA_TRAVA_DO_SERVIDOR];
  if (nome === undefined || nome === '') return; // sem nome: nao ha trava (execucao fora do iniciador)
  if (!NOME_VALIDO.test(nome)) {
    process.stderr.write('Trava do servidor: nome inválido. O servidor não inicia.\n');
    process.exit(SAIDA_NOME_INVALIDO);
  }
  const trava = net.createServer((conexao) => conexao.destroy());
  trava.on('error', () => {}); // depois de ouvir, um erro nao pode derrubar o servidor por aqui
  const situacao = await new Promise((resolve) => {
    trava.once('error', (erro) => resolve(erro.code ?? 'ERRO'));
    trava.listen(nome, () => resolve('ok'));
  });
  if (situacao !== 'ok') {
    process.stderr.write('Trava do servidor: um servidor anterior ainda está ativo (ou a trava não pôde ser tomada). Este servidor não inicia.\n');
    process.exit(SAIDA_TRAVA_OCUPADA);
  }
  trava.unref(); // segura o nome enquanto o processo viver, sem mante-lo vivo sozinha
}

if (isMainThread) {
  criarCordaDeVida();
  await segurarATravaDoServidor();
}
