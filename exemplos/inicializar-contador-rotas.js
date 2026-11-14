// CONFIGURACAO INICIAL do contador mensal de consultas ao Google (rotas).
//
// Cria o contador em ZERO, uma unica vez, e SO enquanto o recurso esta DESLIGADO (GOOGLE_ROTAS_ATIVO diferente de "sim").
// Depois de ligado, o aplicativo nunca cria o contador sozinho: se ele sumir ou estiver invalido (e nao houver copia
// valida), as consultas ao Google ficam bloqueadas.
//
//   npm.cmd run rotas:iniciar-contador
//
// Nao faz nenhuma chamada ao Google e nao precisa de chave.
import { carregarEnv } from '../src/app/env.js';
import { recursoLigado } from '../src/app/rotas-google.js';
import { criarContador, ErroDeContador, LIMITE_MENSAL, NOME_DO_ARQUIVO } from '../src/app/rotas-contador.js';
import { pastaDosDadosManuais } from '../src/app/manual-servico.js';

carregarEnv();
if (recursoLigado(process.env.GOOGLE_ROTAS_ATIVO)) {
  console.error('O recurso esta LIGADO (GOOGLE_ROTAS_ATIVO=sim). A configuracao inicial so pode ser feita com o recurso desligado.');
  console.error('Nada foi criado nem alterado. Se o contador sumiu, as consultas ficam bloqueadas de proposito: veja docs/app-web-etapa-06.md.');
  process.exit(1);
}

const pasta = pastaDosDadosManuais();
try {
  const resultado = await criarContador({ pasta }).inicializar();
  const mensagens = {
    criado: `Contador criado em zero (limite de ${LIMITE_MENSAL} consultas por mes, horario do Pacifico).`,
    restaurado: 'O contador nao existia, mas havia copia valida: foi RESTAURADO da copia (nao foi zerado).',
    'ja-existe': 'O contador ja existe: nada foi alterado.',
  };
  console.log(mensagens[resultado]);
  console.log(`Arquivo: ${pasta}\\${NOME_DO_ARQUIVO}`);
  console.log('O recurso continua DESLIGADO. Para ligar, so depois de confirmar as cotas no Google Cloud, veja docs/app-web-etapa-06.md.');
} catch (erro) {
  if (erro instanceof ErroDeContador) {
    console.error(`Nao foi possivel inicializar o contador: ${erro.message}`);
    process.exit(1);
  }
  throw erro;
}
