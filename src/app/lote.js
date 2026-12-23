/**
 * Consulta em LOTE dos municipios selecionados, com progresso (etapa 3).
 *
 * - So roda quando o usuario pede, e so para os codigos enviados (maximo
 *   `maximo` por lote). Nada e consultado automaticamente para "todos".
 * - `concorrencia` municipios por vez (padrao 2), com `intervaloEntreIniciosMs`
 *   (300 ms) entre o inicio de um municipio e o do seguinte, para nao
 *   sobrecarregar as APIs. CAPAG e CAUC usam o arquivo nacional em cache
 *   (baixado uma vez; ver cache-fontes.js).
 * - Cada municipio e isolado: o resultado de um (mesmo com erro) nunca
 *   interrompe os demais, e dentro de cada municipio cada fonte e isolada
 *   (ver consolidar.js).
 * - Registro de Irregularidade do Transferegov: entra numa fila a parte (irregularidades-fila.js, um municipio por vez),
 *   que corre em paralelo. O lote NAO espera por ela: as quatro fontes terminam mesmo que o
 *   Transferegov falhe ou demore.
 * - Um lote por vez. O lote pode ser cancelado: municipios que ainda nao
 *   comecaram ficam "cancelado"; os que ja estavam em andamento terminam.
 * - Tudo em memoria; guarda os ultimos `maxLotesGuardados` lotes. Nada e
 *   gravado em disco.
 */

import { comCodigoDoErro } from './registro-seguro.js';
import { resumirIrregularidades } from './irregularidades-resumo.js';

export const LIMITES_PADRAO = {
  maximo: 30,
  concorrencia: 2,
  intervaloEntreIniciosMs: 300,
  maxLotesGuardados: 5,
};

export class ErroDeLote extends Error {
  constructor(mensagem, status = 400) {
    super(mensagem);
    this.name = 'ErroDeLote';
    this.status = status;
  }
}

const dormir = (ms) => new Promise((resolver) => setTimeout(resolver, ms));

/**
 * @param {object} config
 * @param {(codigoIbge: string) => Promise<object>} config.consultar  devolve o resultado do municipio (consolidar.js)
 * @param {(codigoIbge: string) => ({ nome: string, uf: string, semPrefeitura?: boolean } | null)} config.resolverMunicipio
 * @param {() => object} [config.estadoDosArquivos]  informacao dos caches para a tela
 * @param {ReturnType<import('./irregularidades-fila.js').criarFilaDeIrregularidades>} [config.irregularidades]  sem ela, o lote nao consulta o Transferegov
 */
export function criarGerenciadorDeLotes({
  consultar,
  resolverMunicipio,
  estadoDosArquivos = () => null,
  irregularidades = null,
  limites = {},
  agora = () => Date.now(),
  esperar = dormir,
  gerarId = () => Math.random().toString(16).slice(2, 10) + Date.now().toString(16).slice(-4),
}) {
  const cfg = { ...LIMITES_PADRAO, ...limites };
  const lotes = new Map(); // id -> { dados, resultados: Map, cancelar: boolean }

  const iso = (t) => new Date(t).toISOString();

  function resumoDasFontes(resultado) {
    const fontes = {};
    for (const bloco of resultado?.blocos ?? []) {
      // A frase simples vale tambem quando so alguns campos falharam e o bloco nao tem motivo proprio.
      const frases = bloco.mensagem ? [bloco.mensagem] : [...new Set((bloco.campos ?? []).filter((c) => c.status === 'indisponivel').map((c) => c.mensagem).filter(Boolean))];
      fontes[bloco.id] = { status: bloco.status, motivo: bloco.motivo ?? null, ...(frases.length ? { mensagem: frases.join(' ') } : {}) };
    }
    return fontes;
  }

  function snapshot(lote) {
    const d = lote.dados;
    const itens = d.itens.map((i) => ({ ...i }));
    return {
      id: d.id,
      estado: d.estado,
      criadoEm: d.criadoEm,
      concluidoEm: d.concluidoEm,
      total: d.itens.length,
      concluidos: d.itens.filter((i) => ['concluido', 'erro', 'cancelado'].includes(i.estado)).length,
      emAndamento: d.itens.filter((i) => i.estado === 'consultando').length,
      comAlgumaFonteIndisponivel: d.itens.filter((i) => Object.values(i.fontes ?? {}).some((f) => f.status === 'indisponivel')).length,
      transferegovPendentes: d.itens.filter((i) => ['na-fila', 'consultando'].includes(i.transferegov?.estado)).length,
      limites: { maximo: cfg.maximo, concorrencia: cfg.concorrencia, intervaloEntreIniciosMs: cfg.intervaloEntreIniciosMs },
      arquivosNacionais: estadoDosArquivos(),
      itens,
    };
  }

  const ativo = () => [...lotes.values()].find((l) => l.dados.estado === 'em-andamento') ?? null;

  /** Poe os municipios do lote na fila do Transferegov. Nao e esperado por ninguem: o item e atualizado quando chega. */
  function consultarTransferegov(lote) {
    irregularidades.novaRodada();
    for (const item of lote.dados.itens) {
      item.transferegov = { estado: 'na-fila', resumo: null };
      irregularidades
        .pedir({ codigoIbge: item.codigoIbge, nome: item.nome, uf: item.uf }, { lote: lote.dados.id, aoIniciar: () => { item.transferegov = { estado: 'consultando', resumo: null }; } })
        .then((resultado) => {
          if (!resultado) item.transferegov = { estado: 'cancelado', resumo: null };
          else {
            const resumo = resumirIrregularidades(resultado);
            lote.irregularidades.set(item.codigoIbge, { ...resultado, resumo });
            item.transferegov = { estado: 'concluido', resumo };
          }
        });
    }
  }

  function validar(codigos) {
    if (!Array.isArray(codigos) || codigos.length === 0) {
      throw new ErroDeLote('Informe a lista de codigos IBGE (ao menos 1).');
    }
    const unicos = [];
    const vistos = new Set();
    for (const c of codigos) {
      if (typeof c !== 'string' || !/^\d{7}$/.test(c)) {
        throw new ErroDeLote(`Codigo IBGE invalido: ${JSON.stringify(c)?.slice(0, 40)} (esperado: 7 digitos).`);
      }
      if (!vistos.has(c)) {
        vistos.add(c);
        unicos.push(c);
      }
    }
    if (unicos.length > cfg.maximo) {
      throw new ErroDeLote(`Lote muito grande: ${unicos.length} municipios (maximo ${cfg.maximo} por lote). Divida a selecao.`);
    }
    const itens = [];
    for (const c of unicos) {
      const m = resolverMunicipio(c);
      if (!m) throw new ErroDeLote(`Codigo ${c} nao existe na lista de municipios do IBGE.`);
      if (m.semPrefeitura) throw new ErroDeLote(`${m.nome} (${m.uf}, ${c}) nao tem prefeitura e nao pode ser consultado em lote.`);
      itens.push({
        codigoIbge: c,
        nome: m.nome,
        uf: m.uf,
        estado: 'aguardando',
        iniciadoEm: null,
        concluidoEm: null,
        duracaoMs: null,
        fontes: {},
        erro: null,
      });
    }
    return itens;
  }

  async function executar(lote) {
    const d = lote.dados;
    let proximoIndice = 0;
    let ultimoInicioReal = -Infinity;

    async function trabalhador() {
      for (;;) {
        const indice = proximoIndice++;
        if (indice >= d.itens.length) return;
        const item = d.itens[indice];

        if (lote.cancelar) {
          item.estado = 'cancelado';
          continue;
        }

        // Espaca o inicio dos municipios: entre o inicio REAL de um e o do seguinte passa, no
        // minimo, o intervalo configurado, mesmo que um temporizador atrase. A conferencia e o
        // registro do inicio acontecem sem nenhum "await" no meio, entao dois trabalhadores nunca
        // passam juntos.
        for (;;) {
          const falta = ultimoInicioReal + cfg.intervaloEntreIniciosMs - agora();
          if (falta <= 0) break;
          await esperar(falta);
          if (lote.cancelar) break;
        }
        if (lote.cancelar) {
          item.estado = 'cancelado';
          continue;
        }
        ultimoInicioReal = agora();

        item.estado = 'consultando';
        item.iniciadoEm = iso(agora());
        const t0 = agora();
        try {
          const resultado = await consultar(item.codigoIbge);
          lote.resultados.set(item.codigoIbge, resultado);
          item.fontes = resumoDasFontes(resultado);
          item.estado = 'concluido';
        } catch (erro) {
          item.estado = 'erro';
          item.erro = erro?.message ?? String(erro);
        } finally {
          item.duracaoMs = agora() - t0;
          item.concluidoEm = iso(agora());
        }
      }
    }

    const trabalhadores = Array.from({ length: Math.min(cfg.concorrencia, d.itens.length) }, () => trabalhador());
    await Promise.all(trabalhadores);

    // "cancelado" so se algum municipio deixou de ser consultado; se o pedido de
    // cancelamento chegou depois de todos terem comecado, o lote conta como concluido.
    d.estado = d.itens.some((i) => i.estado === 'cancelado') ? 'cancelado' : 'concluido';
    d.concluidoEm = iso(agora());
  }

  function descartarAntigos() {
    const ids = [...lotes.keys()];
    while (lotes.size > cfg.maxLotesGuardados) {
      const antigo = ids.shift();
      if (lotes.get(antigo)?.dados.estado === 'em-andamento') break;
      lotes.delete(antigo);
    }
  }

  return {
    /** Valida e inicia um lote. Devolve o snapshot inicial; o processamento segue em segundo plano. */
    criar(codigos) {
      if (ativo()) throw new ErroDeLote('Ja ha um lote em andamento. Aguarde terminar ou cancele.', 409);
      const itens = validar(codigos);
      if (irregularidades) for (const id of lotes.keys()) irregularidades.cancelarLote(id); // o lote novo toma o lugar do anterior
      const lote = {
        dados: { id: gerarId(), estado: 'em-andamento', criadoEm: iso(agora()), concluidoEm: null, itens },
        resultados: new Map(),
        irregularidades: new Map(),
        cancelar: false,
        termino: null,
      };
      lotes.set(lote.dados.id, lote);
      descartarAntigos();
      if (irregularidades) consultarTransferegov(lote);
      lote.termino = executar(lote).catch((erro) => {
        lote.dados.estado = 'concluido';
        lote.dados.concluidoEm = iso(agora());
        console.error(comCodigoDoErro('Erro inesperado no lote. Os detalhes não são registrados.', erro)); // mensagem fixa: nunca o texto do erro
      });
      return snapshot(lote);
    },
    obter(id) {
      const lote = lotes.get(id);
      return lote ? snapshot(lote) : null;
    },
    /** Resultado completo de um municipio do lote (ou null), com o que houver do Transferegov. */
    obterResultado(id, codigo) {
      const lote = lotes.get(id);
      const resultado = lote?.resultados.get(codigo);
      if (!resultado) return null;
      const item = lote.dados.itens.find((i) => i.codigoIbge === codigo);
      return item.transferegov ? { ...resultado, transferegov: { estado: item.transferegov.estado, dados: lote.irregularidades.get(codigo) ?? null } } : resultado;
    },
    /** Todos os resultados completos do lote, por codigo IBGE (ou null se o lote nao existe). */
    obterResultados(id) {
      const lote = lotes.get(id);
      return lote ? Object.fromEntries(lote.resultados) : null;
    },
    /** Uma consulta avulsa bem-sucedida tambem vale para o lote que tem o municipio. Falha nunca substitui nada. */
    atualizarIrregularidade(codigo, dados) {
      if (dados.status === 'indisponivel') return;
      for (const lote of lotes.values()) {
        const item = lote.dados.itens.find((i) => i.codigoIbge === codigo && i.transferegov);
        if (!item) continue;
        lote.irregularidades.set(codigo, dados);
        item.transferegov = { estado: 'concluido', resumo: dados.resumo };
      }
    },
    cancelar(id) {
      const lote = lotes.get(id);
      if (!lote) return null;
      if (lote.dados.estado === 'em-andamento') lote.cancelar = true;
      irregularidades?.cancelarLote(id);
      // O item cancelado muda quando a promessa da fila resolve; marca ja, para a resposta deste pedido sair certa.
      for (const item of lote.dados.itens) if (item.transferegov?.estado === 'na-fila') item.transferegov = { estado: 'cancelado', resumo: null };
      return snapshot(lote);
    },
    /** Lote em andamento ou, se nao houver, o mais recente. */
    atual() {
      const a = ativo();
      if (a) return snapshot(a);
      const ultimo = [...lotes.values()].at(-1);
      return ultimo ? snapshot(ultimo) : null;
    },
    limites: () => ({ ...cfg }),
    /** Aguarda o termino de um lote (uso em testes). */
    aguardar(id) {
      return lotes.get(id)?.termino ?? Promise.resolve();
    },
  };
}
