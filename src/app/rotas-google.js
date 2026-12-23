/**
 * Consulta TEMPORARIA de distancia ate a capital pelo Google Maps (Routes API). So aparece na tela.
 *
 * REGRAS (decisoes do usuario, 09/11/2026; termos do Google conferidos em 06-09/11/2026):
 *   - DESLIGADO por padrao. Liga so com GOOGLE_ROTAS_ATIVO=sim no .env, e o usuario so liga depois de
 *     confirmar no console do Google a cota diaria (100) e a por minuto (100), a franquia disponivel e a
 *     conta de faturamento. (Cotas informadas pelo usuario em 28/11/2026; antes eram 60 por dia e 20 por minuto.) Este codigo nao liga nada sozinho.
 *   - SEM ESTADO: nao ha cache, historico, arquivo, JSON, log, mapa de resultados nem nada em memoria alem
 *     do instante da ultima chamada (para respeitar o ritmo). O resultado vai so ao navegador de quem pediu
 *     e se perde ao recarregar a pagina. Nao entra no lote, nem em /api/lotes, nem no Excel.
 *   - Limite mensal LOCAL de ate 300 tentativas (Pacifico; padrao 300, o cliente pode reduzir, nunca aumentar), contado e
 *     gravado ANTES de cada chamada, sem repeticao automatica. Lote maior que o saldo e recusado por inteiro. O contador e
 *     independente em cada computador: nao limita o total da empresa.
 *   - Limites por cliente (15/12/2026, rotas-configuracao.js): limite mensal, instalacoes ativas, cota por minuto (o intervalo
 *     sai da formula, com piso de 7,5 s) e cota diaria SO PARA EXIBICAO. Valores informados, nao verificados. Configuracao
 *     INVALIDA = rotas bloqueadas (CONFIGURACAO_INVALIDA) antes de ler o contador, sem consumir nada e sem cair no padrao.
 *   - Cada empresa usa o PROPRIO projeto e conta de faturamento do Google; todos os computadores dela usam a
 *     MESMA chave da empresa. As cotas (100/dia e 100/min) sao do PROJETO, compartilhadas por todos esses
 *     computadores: nao se separam por computador nem por chave. Cada computador e independente (dados, fila e
 *     contador local de 300/mes proprios).
 *   - Ritmo (decisao do usuario): no maximo 1 chamada a cada 7,5 s POR COMPUTADOR (8 por minuto), uma de cada
 *     vez (fila: nunca duas chamadas simultaneas nesta instalacao). Premissa: ate 10 instalacoes ativas por
 *     empresa no mesmo projeto = 80/min, com margem sob a cota compartilhada de 100/min. O ritmo NAO controla
 *     a cota diaria compartilhada (100/dia): ela deve ser acompanhada no Google Cloud (docs/app-web-etapa-06.md).
 *   - A cota DIARIA do projeto (100) pode bloquear chamadas mesmo quando este computador ainda tem saldo no
 *     limite mensal local; a tentativa recusada pelo Google ja foi contada aqui (conta antes de chamar).
 *   - A chave vive so aqui (no servidor); nunca e devolvida, nem registrada.
 *   - Pontos: sede municipal e capital do IBGE (Localidades do Brasil 2022), sempre por CODIGO.
 *
 * Limitacoes que a tela mostra: o ponto e a sede da localidade (IBGE), nao necessariamente o endereco da
 * prefeitura; a distancia pode variar conforme a rota que o Google calcular e ao longo do tempo; e a rota de
 * carro sem transito em tempo real.
 */

import { ErroDeContador } from './rotas-contador.js';
import { pontoValido } from '../connectors/google-rotas/index.js';
import { capitalDaUf, distanciaEmLinhaRetaEmMetros, FONTE as FONTE_DOS_PONTOS, DATUM } from '../connectors/localidades-ibge/index.js';
import { descreverProblemas, lerConfiguracaoDasRotas, PISO_DO_INTERVALO_EM_MS } from './rotas-configuracao.js';

// PADROES (sem configuracao do cliente). Cotas do projeto do Google da empresa (informadas em 28/11/2026), compartilhadas por
// todos os computadores dela (nao se separam por computador nem por chave). So aparecem na tela: o aplicativo nao consegue
// conferi-las. Cada cliente pode informar as dele em rotas-configuracao.js (.env); a ausencia de configuracao usa estes valores.
export const COTA_DIARIA_DO_GOOGLE = 100;
export const COTA_POR_MINUTO_DO_GOOGLE = 100;
// PISO do intervalo por computador (decisao do usuario): 7,5 s = 8 por minuto. O intervalo em uso sai da formula
// 60 x instalacoes ativas / (0,8 x cota por minuto), nunca abaixo deste piso (padrao: 10 instalacoes e 100/min = 7,5 s).
// Nao protege a cota diaria compartilhada.
export const INTERVALO_MINIMO_ENTRE_CHAMADAS_EM_MS = PISO_DO_INTERVALO_EM_MS;
export const MAXIMO_POR_LOTE = 30;
export const PROVEDOR = 'Google Maps (Routes API)';
export const CRITERIO = 'Rota de carro (DRIVE), sem trânsito em tempo real (TRAFFIC_UNAWARE)';
const FATOR_MINIMO_SOBRE_LINHA_RETA = 0.95;

export class ErroRotas extends Error {
  constructor(status, codigo, mensagem, extra = {}) {
    super(mensagem);
    this.name = 'ErroRotas';
    this.status = status;
    this.codigo = codigo;
    this.extra = extra;
  }
}

/** true so para o texto "sim" (qualquer caixa). Qualquer outra coisa = desligado. */
export const recursoLigado = (valor) => String(valor ?? '').trim().toLowerCase() === 'sim';

/**
 * @param {object} config
 * @param {{ ativo: boolean, chave?: string }} config.configuracao
 * @param {ReturnType<import('./rotas-contador.js').criarContador>} config.contador
 * @param {() => Promise<object>} config.obterLocalidades
 * @param {(p: object) => Promise<object>} config.calcularDistancia  conector do Google (UMA chamada por vez)
 * @param {() => Promise<{ itens: Array<{ codigoIbge: string, nome: string, uf: string }> }>} config.obterMunicipios
 * @param {Record<string, string>} [config.semPrefeitura]
 * @param {ReturnType<typeof lerConfiguracaoDasRotas>} [config.configuracaoDeRotas]  limites do cliente (rotas-configuracao.js);
 *   ausente = padroes de sempre. INVALIDA = nenhuma consulta e nenhuma contagem: o contador nem e lido.
 */
export function criarServicoRotasGoogle({
  configuracao,
  contador,
  obterLocalidades,
  calcularDistancia,
  obterMunicipios,
  semPrefeitura = {},
  agora = () => new Date(),
  esperar = (ms) => new Promise((r) => setTimeout(r, ms)),
  configuracaoDeRotas = lerConfiguracaoDasRotas({}),
  intervaloMinimoMs = configuracaoDeRotas.valida ? configuracaoDeRotas.intervaloMinimoMs : INTERVALO_MINIMO_ENTRE_CHAMADAS_EM_MS,
}) {
  const { ativo } = configuracao;
  const chave = configuracao.chave; // so aqui dentro; nunca sai
  let ultimaChamadaEm = 0; // unico "estado": o instante da ultima chamada (ritmo)
  let fila = Promise.resolve();
  const serializar = (tarefa) => {
    const r = fila.then(tarefa, tarefa);
    fila = r.catch(() => {});
    return r;
  };

  async function municipioValido(codigo) {
    if (typeof codigo !== 'string' || !/^\d{7}$/.test(codigo)) throw new ErroRotas(400, 'CODIGO_INVALIDO', 'Código IBGE inválido (use 7 dígitos).');
    if (Object.hasOwn(semPrefeitura, codigo)) throw new ErroRotas(400, 'SEM_PREFEITURA', `O código ${codigo} é uma unidade sem prefeitura.`);
    let lista;
    try {
      lista = (await obterMunicipios()).itens;
    } catch {
      throw new ErroRotas(503, 'LISTA_INDISPONIVEL', 'A lista de municípios do IBGE está indisponível.');
    }
    const m = lista.find((x) => x.codigoIbge === codigo);
    if (!m) throw new ErroRotas(404, 'NAO_ENCONTRADO', `O código ${codigo} não existe na lista de municípios do IBGE.`);
    return m;
  }

  const exigirLigado = () => {
    if (!ativo) throw new ErroRotas(403, 'DESLIGADO', 'A consulta de rotas pelo Google está desligada.');
    // Configuracao dos limites invalida: bloqueia ANTES de qualquer leitura ou gravacao do contador e de qualquer chamada.
    // Nunca cai no padrao em silencio.
    if (!configuracaoDeRotas.valida) {
      throw new ErroRotas(503, 'CONFIGURACAO_INVALIDA', `A configuração dos limites das rotas é inválida; nenhuma consulta foi feita nem contada. ${descreverProblemas(configuracaoDeRotas)}`, { problemas: configuracaoDeRotas.problemas });
    }
    if (typeof chave !== 'string' || chave.length < 10) throw new ErroRotas(503, 'SEM_CHAVE', 'A chave de API do Google não está configurada no servidor.');
  };

  const deContador = (erro) => {
    if (!(erro instanceof ErroDeContador)) return erro;
    return new ErroRotas(erro.codigo === 'LIMITE' ? 429 : 503, `CONTADOR_${erro.codigo}`, erro.message);
  };

  const base = (m, extra) => ({
    codigoIbge: m.codigoIbge,
    municipio: { nome: m.nome, uf: m.uf },
    provedor: PROVEDOR,
    criterio: CRITERIO,
    ...extra,
  });

  return {
    async estado() {
      const configValida = configuracaoDeRotas.valida;
      // Configuracao invalida: o contador nem e lido (nada e consumido nem consultado) e nao ha limite a mostrar.
      const contagem = configValida ? await contador.estado() : null;
      let situacao = 'pronto';
      if (!ativo) situacao = 'desligado';
      else if (!configValida) situacao = 'configuracao-invalida';
      else if (typeof chave !== 'string' || chave.length < 10) situacao = 'sem-chave';
      else if (contagem.situacao !== 'ok') situacao = 'bloqueado';
      else if (contagem.restantes === 0) situacao = 'limite-atingido';
      return {
        situacao,
        ativo,
        chaveConfigurada: typeof chave === 'string' && chave.length >= 10, // so verdadeiro/falso: nunca a chave
        limiteMensal: configValida ? contador.limite : null, // o que o contador de fato aplica (limite LOCAL deste computador)
        contador: contagem,
        cotasDoGoogle: configValida ? {
          porDia: configuracaoDeRotas.cotaDiariaInformada,
          porMinuto: configuracaoDeRotas.cotaPorMinuto,
          nota: 'Valores informados pelo cliente (ou os padrões de 100 e 100); o aplicativo não os verifica nem os controla e não consegue conferi-los no Google Cloud. São do projeto do Google da empresa e compartilhadas por todos os computadores dela: não se separam por computador nem por chave. O limite mensal do aplicativo é deste computador; a cota diária do projeto pode bloquear consultas mesmo com saldo mensal aqui. Um não substitui o outro. O aplicativo não vê o uso dos outros computadores.',
        } : null,
        intervaloMinimoSegundos: configValida ? intervaloMinimoMs / 1000 : null,
        // Parametros ativos (so numeros e rotulos; nunca a chave). Na tela, so na visualizacao detalhada.
        configuracao: configuracaoDeRotas,
        maximoPorLote: MAXIMO_POR_LOTE,
      };
    },

    /** Confere o lote ANTES de qualquer chamada: lote maior que o saldo e recusado por inteiro. */
    async verificarLote(codigos) {
      exigirLigado();
      if (!Array.isArray(codigos) || codigos.length === 0) throw new ErroRotas(400, 'LOTE_VAZIO', 'Informe ao menos um município.');
      const unicos = [...new Set(codigos)];
      if (unicos.length > MAXIMO_POR_LOTE) throw new ErroRotas(400, 'LOTE_GRANDE', `No máximo ${MAXIMO_POR_LOTE} municípios por vez.`);
      for (const c of unicos) await municipioValido(c);
      const e = await contador.estado();
      if (e.situacao !== 'ok') throw new ErroRotas(503, `CONTADOR_${e.codigo ?? 'BLOQUEADO'}`, e.motivo ?? 'O contador de consultas está indisponível.');
      if (unicos.length > e.restantes) {
        throw new ErroRotas(429, 'LOTE_MAIOR_QUE_O_SALDO', `O lote tem ${unicos.length} município(s), mas restam só ${e.restantes} consulta(s) neste mês (limite de ${e.limite}). O lote foi recusado por inteiro; nada foi consultado.`, { restantes: e.restantes, limite: e.limite, reinicioEm: e.reinicioEm });
      }
      return { ok: true, quantidade: unicos.length, restantes: e.restantes, limite: e.limite, reinicioEm: e.reinicioEm };
    },

    /** Uma consulta. Nunca guarda o resultado. */
    consultar(codigo) {
      return serializar(async () => {
        exigirLigado(); // desligado por padrao: nada de E/S antes disto
        const m = await municipioValido(codigo);

        const capital = capitalDaUf(m.uf);
        if (!capital) {
          return base(m, { status: 'indisponivel', codigo: 'SEM_CAPITAL', motivo: 'Não há capital estadual cadastrada para esta UF.', contabilizada: false });
        }
        if (capital.codigoIbge === m.codigoIbge) {
          return base(m, { status: 'nao_se_aplica', capital: { ...capital, uf: m.uf }, motivo: 'O município é a própria capital do estado: não há rota a calcular.', contabilizada: false });
        }

        let localidades;
        try {
          localidades = await obterLocalidades();
        } catch {
          return base(m, { status: 'indisponivel', capital: { ...capital, uf: m.uf }, codigo: 'SEM_COORDENADAS', motivo: 'A tabela de coordenadas do IBGE incluída no programa não pôde ser lida. Nenhuma consulta ao Google foi feita.', contabilizada: false });
        }
        const sede = localidades.sedes?.[m.codigoIbge];
        const pontoDaCapital = localidades.capitais?.[m.uf];
        if (!pontoValido(sede) || !pontoValido(pontoDaCapital) || sede.uf !== m.uf || pontoDaCapital.codigoIbge !== capital.codigoIbge) {
          return base(m, { status: 'indisponivel', capital: { ...capital, uf: m.uf }, codigo: 'SEM_COORDENADAS', motivo: 'Este município não tem coordenada na tabela do IBGE (Censo 2022) incluída no programa. Nenhuma consulta ao Google foi feita.', contabilizada: false });
        }

        // Ritmo: intervalo minimo desde o inicio da ultima chamada (7,5 s; 8 por minuto neste computador). Isto roda dentro
        // da fila (serializar), entao as consultas desta instalacao nunca sao simultaneas.
        const decorrido = agora().getTime() - ultimaChamadaEm;
        if (ultimaChamadaEm > 0 && decorrido < intervaloMinimoMs) await esperar(intervaloMinimoMs - decorrido);

        // CONTA ANTES DE CHAMAR. Se nao der para contar e gravar, NAO chama o Google.
        let consumo;
        try {
          consumo = await contador.reservar(1);
        } catch (erro) {
          throw deContador(erro);
        }

        ultimaChamadaEm = agora().getTime();
        const comum = { capital: { ...capital, uf: m.uf }, consultadoEm: agora().toISOString(), contabilizada: true, consumo: { contagem: consumo.contagem, restantes: consumo.restantes, limite: consumo.limite } };
        let r;
        try {
          r = await calcularDistancia({ origem: sede, destino: pontoDaCapital, chave });
        } catch {
          // A tentativa ja foi contada. Mensagem generica: nada do erro (que poderia ter detalhes) e repassado.
          return base(m, { ...comum, status: 'indisponivel', codigo: 'ERRO_INTERNO', motivo: 'Erro inesperado ao consultar o Google. A tentativa foi contada.' });
        }
        if (r.status !== 'ok') return base(m, { ...comum, status: 'indisponivel', codigo: r.codigo, motivo: r.motivo });

        const linhaReta = distanciaEmLinhaRetaEmMetros(sede, pontoDaCapital);
        if (r.distanciaMetros < linhaReta * FATOR_MINIMO_SOBRE_LINHA_RETA) {
          return base(m, { ...comum, status: 'indisponivel', codigo: 'RESULTADO_IMPLAUSIVEL', motivo: 'O resultado do Google é menor que a distância em linha reta entre os pontos do IBGE e não foi usado.' });
        }
        return base(m, {
          ...comum,
          status: 'ok',
          distanciaKm: Math.round(r.distanciaMetros / 100) / 10,
          referencia: 'Cálculo do Google Maps na data da consulta; pontos do IBGE (Localidades do Brasil 2022).',
          pontos: { fonte: FONTE_DOS_PONTOS, datum: DATUM, observacao: 'O ponto representa a sede da localidade segundo o IBGE, não necessariamente o endereço da prefeitura.' },
        });
      });
    },
  };
}
