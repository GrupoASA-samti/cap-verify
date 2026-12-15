/**
 * Encerramento ORDENADO do servidor local (endurecimento, 15/12/2026).
 *
 * Quando o iniciador fecha o pipe de entrada do servidor (a janela foi fechada), o servidor deve:
 *   1. PARAR de aceitar pedidos novos: o servidor deixa de ouvir a porta e um pedido que chegue numa conexao ja aberta recebe
 *      503 com `Connection: close`, sem tocar em nenhum dado;
 *   2. deixar as operacoes EM ANDAMENTO terminarem, ate um prazo: os pedidos HTTP ja recebidos (gravacoes das conferencias e da
 *      selecao, exportacao, consulta de rota) e as consultas em segundo plano (um lote em andamento recebe o pedido de
 *      cancelamento, que impede novos municipios, e as consultas ja iniciadas terminam);
 *   3. fechar as conexoes ociosas e sair com um codigo que diz como foi.
 *
 * O prazo e o limite do que o aplicativo espera: se estourar, as conexoes restantes sao fechadas, a saida usa o codigo
 * `prazoEsgotado` e o iniciador registra que operacoes foram interrompidas. Nada e presumido: o iniciador so declara o servidor
 * encerrado quando o PROCESSO sai.
 *
 * So mexe no `http.Server` que recebe. Nao usa processos, comandos, shell nem rede, e NAO REGISTRA NADA (nenhum console.*).
 * Quem aciona e `desktop/portatil/corda-de-vida.js` (ou o isolamento do ensaio), pelo evento `EVENTO_DE_ENCERRAMENTO` do
 * `process`; sem esse evento (por exemplo em `npm run web`) o comportamento de sempre nao muda.
 */

/** Nome do evento do `process` que pede o encerramento ordenado. O mesmo texto existe em desktop/ (verificado por teste). */
export const EVENTO_DE_ENCERRAMENTO = 'consulta-prefeituras:encerrar';
/**
 * Codigos de saida do servidor: 0 = tudo terminou; 3 = o prazo acabou e operacoes foram interrompidas; 4 = o servidor nao
 * terminou nem assim e a corda de vida saiu no limite maximo.
 */
export const CODIGOS_DE_SAIDA = Object.freeze({ ordenado: 0, prazoEsgotado: 3, limiteMaximo: 4 });
/** Maior que o prazo (10 s) mais a espera das conexoes (2 s); menor que a espera do iniciador (15 s, desktop/ciclo.js). */
export const LIMITE_MAXIMO_MS = 13_000;
export const PRAZO_PADRAO_MS = 10_000;
/** Depois de tudo terminar, quanto se espera as conexoes ociosas se fecharem antes de forcar. */
export const ESPERA_DAS_CONEXOES_MS = 2_000;

export const MENSAGEM_ENCERRANDO = 'O aplicativo está sendo encerrado. Nenhum pedido novo é aceito.';

const comPrazo = (promessa, ms) => new Promise((resolve) => {
  const temporizador = setTimeout(() => resolve(false), ms);
  promessa.then(() => { clearTimeout(temporizador); resolve(true); }, () => { clearTimeout(temporizador); resolve(true); });
});

/**
 * @param {object} opcoes
 * @param {import('node:http').Server} opcoes.servidor   o servidor do proprio aplicativo (o unico que e fechado)
 * @param {number} [opcoes.prazoMs]                      quanto esperar as operacoes em andamento
 * @param {() => void|Promise<void>} [opcoes.antes]      chamado primeiro (ex.: cancelar o lote em andamento)
 * @param {() => Promise<unknown>[]} [opcoes.tarefas]    operacoes fora de pedidos HTTP que se espera terminar
 * @param {(codigo: number) => void} [opcoes.aoTerminar] como sair (padrao: process.exit); injetavel para teste
 * @param {number} [opcoes.esperaDasConexoesMs]
 */
export function criarEncerramentoOrdenado({
  servidor,
  prazoMs = PRAZO_PADRAO_MS,
  antes = () => {},
  tarefas = () => [],
  aoTerminar = (codigo) => process.exit(codigo),
  esperaDasConexoesMs = ESPERA_DAS_CONEXOES_MS,
}) {
  if (!servidor || typeof servidor.close !== 'function') throw new TypeError('encerramento: servidor invalido');
  if (!Number.isFinite(prazoMs) || prazoMs <= 0) throw new RangeError('encerramento: prazo invalido');

  const ativas = new Set(); // respostas ainda nao concluidas
  let avisarQuandoVazio = null;
  let encerrando = false;
  let promessa = null;

  const fecharOciosas = () => { try { servidor.closeIdleConnections?.(); } catch { /* ja fechado */ } };

  // prependListener: a resposta e contada ANTES de o tratador do servidor rodar.
  servidor.prependListener('request', (req, res) => {
    ativas.add(res);
    res.once('close', () => {
      ativas.delete(res);
      if (ativas.size === 0 && avisarQuandoVazio) { const f = avisarQuandoVazio; avisarQuandoVazio = null; f(); }
      if (encerrando) fecharOciosas();
    });
  });

  /** Chamar no INICIO do tratador de pedidos: durante o encerramento, responde 503 e devolve true (o tratador deve parar). */
  function recusar(req, res) {
    if (!encerrando) return false;
    res.writeHead(503, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      Connection: 'close',
    });
    res.end(JSON.stringify({ erro: MENSAGEM_ENCERRANDO }));
    return true;
  }

  const esperarAtivas = () => (ativas.size === 0 ? Promise.resolve() : new Promise((resolve) => { avisarQuandoVazio = resolve; }));

  async function executar() {
    encerrando = true;
    try { await antes(); } catch { /* o cancelamento de lote e apenas um auxilio */ }

    // 1. para de aceitar: a porta e liberada; as conexoes abertas seguem ate terminarem.
    const fechou = new Promise((resolve) => {
      try { servidor.close(() => resolve()); } catch { resolve(); }
    });

    // 2. espera as operacoes em andamento, ate o prazo.
    let pendentes = [];
    try { pendentes = tarefas() ?? []; } catch { pendentes = []; }
    const trabalho = Promise.all([esperarAtivas(), Promise.allSettled(pendentes)]);
    const terminouNoPrazo = await comPrazo(trabalho, prazoMs);

    // 3. fecha as ociosas; so forca o que sobrar.
    fecharOciosas();
    const interrompidas = ativas.size;
    const conexoesFechadas = terminouNoPrazo ? await comPrazo(fechou, esperaDasConexoesMs) : false;
    const ordenado = terminouNoPrazo && conexoesFechadas;
    if (!ordenado) { try { servidor.closeAllConnections?.(); } catch { /* ja fechado */ } }

    const resultado = { ordenado, operacoesInterrompidas: terminouNoPrazo ? 0 : interrompidas, tarefasPendentes: terminouNoPrazo ? 0 : pendentes.length };
    aoTerminar(ordenado ? CODIGOS_DE_SAIDA.ordenado : CODIGOS_DE_SAIDA.prazoEsgotado);
    return resultado;
  }

  return {
    /** Inicia o encerramento (uma vez so; chamadas repetidas devolvem a mesma promessa). */
    encerrar() {
      promessa ??= executar();
      return promessa;
    },
    encerrando: () => encerrando,
    recusar,
    ativas: () => ativas.size,
  };
}

/**
 * Corda de vida do servidor (usada por desktop/portatil/corda-de-vida.js, carregado com `node --import`): quando o pipe de
 * entrada fecha (o iniciador terminou ou a janela foi fechada), pede o encerramento ORDENADO se o servidor registrou o evento
 * `EVENTO_DE_ENCERRAMENTO` no processo; sem o evento (outro servidor, ou queda antes de ele subir) sai na hora, como sempre. Com o
 * evento, ha um limite maximo: se o servidor nao terminar, o proprio processo sai com `CODIGOS_DE_SAIDA.limiteMaximo`.
 * Tudo injetavel (sem stdin nem process reais nos testes). So encerra o PROPRIO processo.
 * @returns {{ encerrar: () => void }}
 */
export function criarCordaDeVida({ stdin = process.stdin, processo = process, limiteMaximoMs = LIMITE_MAXIMO_MS, agendar = setTimeout } = {}) {
  let acionada = false;
  const encerrar = () => {
    if (acionada) return;
    acionada = true;
    if (processo.listenerCount(EVENTO_DE_ENCERRAMENTO) > 0) {
      const limite = agendar(() => processo.exit(CODIGOS_DE_SAIDA.limiteMaximo), limiteMaximoMs);
      limite?.unref?.(); // nao mantem o processo vivo: se tudo terminou, ele sai sozinho
      processo.emit(EVENTO_DE_ENCERRAMENTO);
    } else {
      processo.exit(CODIGOS_DE_SAIDA.ordenado);
    }
  };
  stdin.on('end', encerrar);
  stdin.on('close', encerrar);
  stdin.on('error', encerrar);
  stdin.resume();
  return { encerrar };
}
