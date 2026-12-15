/**
 * Configuracao POR CLIENTE dos limites das rotas (Google), lida do ambiente (.env pelo mecanismo ja existente).
 *
 * Esta funcao so le numeros e calcula: nao abre arquivo, nao faz rede, nao registra nada e nao conhece a chave do Google.
 * A leitura do .env continua em `env.js` (lista fixa de chaves); aqui se interpreta o que ele colocou no ambiente.
 *
 * Variaveis (todas opcionais; AUSENTE = padrao de sempre, que nao muda nada):
 *   GOOGLE_ROTAS_LIMITE_MENSAL           limite LOCAL deste computador por mes. 1 a 300; padrao 300. Nunca passa de 300.
 *                                        O contador e independente em cada computador: nao limita o total da empresa.
 *   GOOGLE_ROTAS_INSTALACOES_ATIVAS      quantos computadores da empresa usam a MESMA chave ao mesmo tempo. 1 a 100; padrao 10.
 *                                        Valor INFORMADO pelo cliente: o aplicativo nao enxerga os outros computadores.
 *   GOOGLE_ROTAS_COTA_POR_MINUTO         cota por minuto do PROJETO do Google, como o cliente a configurou. 1 a 10000; padrao 100.
 *                                        Valor INFORMADO: nao e verificado nem controlado pelo aplicativo.
 *   GOOGLE_ROTAS_COTA_DIARIA_INFORMADA   cota diaria do PROJETO, SO PARA EXIBICAO. 1 a 1000000; padrao 100. Informada, nao
 *                                        verificada nem controlada; o aplicativo nao ve o uso dos outros computadores.
 *
 * Intervalo entre consultas (nao e configuravel diretamente), em segundos:  60 x instalacoes ativas / (0,8 x cota por minuto).
 * Em milissegundos isso e  75.000 x instalacoes / cota  (arredondado para cima). Piso de 7.500 ms: se a formula der menos,
 * vale o piso. Teto de 10 minutos: acima disso a configuracao e recusada (a tela ficaria parada esperando a vez).
 *
 * VALOR INVALIDO NUNCA CAI NO PADRAO: a configuracao fica invalida, com o motivo de cada variavel (so o nome e a regra, nunca
 * o valor digitado), e as rotas ficam bloqueadas ate corrigir (ver rotas-google.js). Variavel definida e vazia tambem e invalida.
 * Aceita so inteiro em algarismos, sem sinal, sem zeros a esquerda, sem decimais, expoente ou separadores.
 */

export const LIMITE_MENSAL_MAXIMO = 300;
export const PISO_DO_INTERVALO_EM_MS = 7_500;
export const TETO_DO_INTERVALO_EM_MS = 600_000;

export const VARIAVEIS = Object.freeze({
  limiteMensal: 'GOOGLE_ROTAS_LIMITE_MENSAL',
  instalacoesAtivas: 'GOOGLE_ROTAS_INSTALACOES_ATIVAS',
  cotaPorMinuto: 'GOOGLE_ROTAS_COTA_POR_MINUTO',
  cotaDiariaInformada: 'GOOGLE_ROTAS_COTA_DIARIA_INFORMADA',
});

export const PADROES = Object.freeze({ limiteMensal: 300, instalacoesAtivas: 10, cotaPorMinuto: 100, cotaDiariaInformada: 100 });

export const FAIXAS = Object.freeze({
  limiteMensal: Object.freeze([1, LIMITE_MENSAL_MAXIMO]),
  instalacoesAtivas: Object.freeze([1, 100]),
  cotaPorMinuto: Object.freeze([1, 10_000]),
  cotaDiariaInformada: Object.freeze([1, 1_000_000]),
});

const REGRA_DE_INTEIRO = /^[1-9][0-9]{0,6}$/;

/** Mensagem FIXA (sem o valor digitado) para uma variavel invalida. */
export function motivoDaFaixa(campo) {
  const [minimo, maximo] = FAIXAS[campo];
  const aMais = campo === 'limiteMensal' ? ` O limite local nunca passa de ${LIMITE_MENSAL_MAXIMO} por computador.` : '';
  return `deve ser um número inteiro de ${minimo} a ${maximo}, só com algarismos (sem sinal, decimais, zeros à esquerda nem separadores).${aMais}`;
}

/**
 * @param {Record<string, string|undefined>} [env]  normalmente process.env, depois de carregarEnv()
 * @returns {{
 *   valida: true, problemas: [], limiteMensal: number, instalacoesAtivas: number, cotaPorMinuto: number, cotaDiariaInformada: number,
 *   origens: Record<string, 'padrao'|'informado'>, intervaloCalculadoMs: number, intervaloMinimoMs: number, peloPiso: boolean,
 *   pisoMs: number, limiteMaximo: number
 * } | { valida: false, problemas: Array<{ variavel: string, motivo: string }> }}
 */
export function lerConfiguracaoDasRotas(env = process.env) {
  const valores = {};
  const origens = {};
  const problemas = [];
  for (const campo of Object.keys(VARIAVEIS)) {
    const bruto = env?.[VARIAVEIS[campo]];
    if (bruto === undefined) { // ausente: o padrao de sempre
      valores[campo] = PADROES[campo];
      origens[campo] = 'padrao';
      continue;
    }
    const texto = String(bruto).trim();
    const [minimo, maximo] = FAIXAS[campo];
    const numero = REGRA_DE_INTEIRO.test(texto) ? Number(texto) : NaN;
    if (!Number.isInteger(numero) || numero < minimo || numero > maximo) {
      problemas.push({ variavel: VARIAVEIS[campo], motivo: motivoDaFaixa(campo) });
      continue;
    }
    valores[campo] = numero;
    origens[campo] = 'informado';
  }

  let intervaloCalculadoMs = null;
  if (problemas.length === 0) {
    // 60 s x instalacoes / (0,8 x cota) = 75 s x instalacoes / cota. Em ms, so com inteiros.
    intervaloCalculadoMs = Math.ceil((75_000 * valores.instalacoesAtivas) / valores.cotaPorMinuto);
    if (intervaloCalculadoMs > TETO_DO_INTERVALO_EM_MS) {
      problemas.push({
        variavel: `${VARIAVEIS.instalacoesAtivas} e ${VARIAVEIS.cotaPorMinuto}`,
        motivo: `com estes dois valores o intervalo entre consultas passaria de ${TETO_DO_INTERVALO_EM_MS / 60_000} minutos. Reduza as instalações ativas ou revise a cota por minuto.`,
      });
    }
  }
  if (problemas.length > 0) return { valida: false, problemas };

  return {
    valida: true,
    problemas: [],
    ...valores,
    origens,
    intervaloCalculadoMs,
    intervaloMinimoMs: Math.max(PISO_DO_INTERVALO_EM_MS, intervaloCalculadoMs),
    peloPiso: intervaloCalculadoMs < PISO_DO_INTERVALO_EM_MS,
    pisoMs: PISO_DO_INTERVALO_EM_MS,
    limiteMaximo: LIMITE_MENSAL_MAXIMO,
  };
}

/** Texto unico (so nomes de variaveis e regras) para a tela, o log e os erros. */
export function descreverProblemas(configuracao) {
  return configuracao.problemas.map((p) => `${p.variavel}: ${p.motivo}`).join(' ');
}
