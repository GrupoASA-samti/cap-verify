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
 * - Um lote por vez. O lote pode ser cancelado: municipios que ainda nao
 *   comecaram ficam "cancelado"; os que ja estavam em andamento terminam.
 * - Tudo em memoria; guarda os ultimos `maxLotesGuardados` lotes. Nada e
 *   gravado em disco.
 */

import { comCodigoDoErro } from './registro-seguro.js';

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
 */
export function criarGerenciadorDeLotes({
  consultar,
  resolverMunicipio,
  estadoDosArquivos = () => null,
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
    for (const bloco of resultado?.blocos ?? []) fontes[bloco.id] = { status: bloco.status, motivo: bloco.motivo ?? null };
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
      limites: { maximo: cfg.maximo, concorrencia: cfg.concorrencia, intervaloEntreIniciosMs: cfg.intervaloEntreIniciosMs },
      arquivosNacionais: estadoDosArquivos(),
      itens,
    };
  }

  const ativo = () => [...lotes.values()].find((l) => l.dados.estado === 'em-andamento') ?? null;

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
      const lote = {
        dados: { id: gerarId(), estado: 'em-andamento', criadoEm: iso(agora()), concluidoEm: null, itens },
        resultados: new Map(),
        cancelar: false,
        termino: null,
      };
      lotes.set(lote.dados.id, lote);
      descartarAntigos();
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
    /** Resultado completo de um municipio do lote (ou null). */
    obterResultado(id, codigo) {
      return lotes.get(id)?.resultados.get(codigo) ?? null;
    },
    /** Todos os resultados completos do lote, por codigo IBGE (ou null se o lote nao existe). */
    obterResultados(id) {
      const lote = lotes.get(id);
      return lote ? Object.fromEntries(lote.resultados) : null;
    },
    cancelar(id) {
      const lote = lotes.get(id);
      if (!lote) return null;
      if (lote.dados.estado === 'em-andamento') lote.cancelar = true;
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
