/**
 * Fila UNICA das consultas ao Registro de Irregularidade do Transferegov (lote e municipio avulso). Tudo em memoria.
 *
 * Limite, para nao sobrecarregar uma tela publica que leva cerca de 20 s por municipio:
 * - UMA consulta por vez no aplicativo inteiro, com PAUSA_MS entre o fim de uma e o inicio da seguinte;
 * - o pedido de um municipio avulso passa a frente do lote; o mesmo municipio pedido de novo na fila nao duplica;
 * - resultado `ok`/`parcial` e reaproveitado por VALIDADE_MS (a data da coleta vai junto); falha nunca e reaproveitada;
 * - depois de FALHAS_SEGUIDAS consultas sem resposta, o que o lote ainda esperava e devolvido como nao consultado.
 */

export const PAUSA_MS = 3_000;
export const VALIDADE_MS = 15 * 60_000;
export const FALHAS_SEGUIDAS = 3;
export const MOTIVO_DA_PARADA = `Não consultado: o Transferegov não respondeu em ${FALHAS_SEGUIDAS} consultas seguidas e a fila foi interrompida para não insistir. Tente mais tarde.`;

const dormir = (ms) => new Promise((resolver) => setTimeout(resolver, ms));

/**
 * @param {object} config
 * @param {(municipio: {codigoIbge:string,nome:string,uf:string}) => Promise<object>} config.consultar  o conector
 */
export function criarFilaDeIrregularidades({ consultar, agora = Date.now, esperar = dormir, pausaMs = PAUSA_MS, validadeMs = VALIDADE_MS }) {
  const fila = []; // { municipio, esperas: [{ lote, resolver, aoIniciar }] }
  const guardados = new Map(); // codigo -> { resultado, em }
  let atual = null; // { tarefa, promessa }
  let rodando = false;
  let falhas = 0;
  let ultimoFim = -Infinity;

  function guardado(codigo) {
    const g = guardados.get(codigo);
    return g && agora() - g.em < validadeMs ? g.resultado : null;
  }

  async function consultarSemLancar(municipio) {
    try {
      return await consultar(municipio);
    } catch {
      return { status: 'indisponivel', motivo: 'Não foi possível consultar o Transferegov.', registros: null, municipio, coletadoEm: new Date(agora()).toISOString() };
    }
  }

  function interromperOLote() {
    for (let i = fila.length - 1; i >= 0; i -= 1) {
      const tarefa = fila[i];
      const doLote = tarefa.esperas.filter((e) => e.lote);
      tarefa.esperas = tarefa.esperas.filter((e) => !e.lote);
      if (tarefa.esperas.length === 0) fila.splice(i, 1);
      for (const e of doLote) e.resolver({ status: 'indisponivel', naoConsultado: true, motivo: MOTIVO_DA_PARADA, registros: null, municipio: tarefa.municipio });
    }
  }

  async function rodar() {
    if (rodando) return;
    rodando = true;
    try {
      while (fila.length) {
        const falta = ultimoFim + pausaMs - agora();
        if (falta > 0) await esperar(falta);
        const tarefa = fila.shift(); // pode ter sido cancelada durante a pausa
        if (!tarefa) break;
        for (const e of tarefa.esperas) e.aoIniciar?.();
        const promessa = consultarSemLancar(tarefa.municipio);
        atual = { tarefa, promessa };
        const resultado = await promessa;
        atual = null;
        ultimoFim = agora();
        if (resultado.status === 'indisponivel') falhas += 1;
        else {
          falhas = 0;
          guardados.set(tarefa.municipio.codigoIbge, { resultado, em: agora() });
        }
        for (const e of tarefa.esperas) e.resolver(resultado);
        if (falhas >= FALHAS_SEGUIDAS) interromperOLote();
      }
    } finally {
      rodando = false;
    }
  }

  return {
    /**
     * @returns {Promise<object|null>} o resultado do conector; null se o lote que esperava foi cancelado.
     * `lote` = id do lote (nulo para o pedido avulso, que tem prioridade); `novo` ignora o resultado guardado.
     */
    pedir(municipio, { lote = null, novo = false, aoIniciar } = {}) {
      const codigo = municipio.codigoIbge;
      const pronto = novo ? null : guardado(codigo);
      if (pronto) return Promise.resolve(pronto);
      return new Promise((resolver) => {
        const espera = { lote, resolver, aoIniciar };
        if (atual?.tarefa.municipio.codigoIbge === codigo) {
          atual.tarefa.esperas.push(espera);
          aoIniciar?.();
          return;
        }
        let tarefa = fila.find((t) => t.municipio.codigoIbge === codigo);
        if (tarefa) tarefa.esperas.push(espera);
        else {
          tarefa = { municipio, esperas: [espera] };
          fila.push(tarefa);
        }
        if (!lote) { // avulso: a frente do lote, na ordem em que os avulsos chegaram
          fila.splice(fila.indexOf(tarefa), 1);
          const primeiroDoLote = fila.findIndex((t) => t.esperas.every((e) => e.lote));
          fila.splice(primeiroDoLote < 0 ? fila.length : primeiroDoLote, 0, tarefa);
        }
        rodar();
      });
    },
    /** Um novo lote e um pedido novo da pessoa: volta a tentar mesmo depois de uma parada. */
    novaRodada() {
      falhas = 0;
    },
    /** Tira da fila o que so o lote esperava. A consulta ja em andamento termina. */
    cancelarLote(id) {
      for (let i = fila.length - 1; i >= 0; i -= 1) {
        const tarefa = fila[i];
        const dele = tarefa.esperas.filter((e) => e.lote === id);
        tarefa.esperas = tarefa.esperas.filter((e) => e.lote !== id);
        if (tarefa.esperas.length === 0) fila.splice(i, 1);
        for (const e of dele) e.resolver(null);
      }
    },
    /** Encerramento: ninguem mais comeca; quem esperava na fila recebe null. */
    esvaziar() {
      for (const tarefa of fila.splice(0)) for (const e of tarefa.esperas) e.resolver(null);
    },
    /** Promessa da consulta em andamento (para o encerramento esperar), ou null. */
    emCurso: () => atual?.promessa ?? null,
  };
}
