/**
 * Cache em MEMORIA dos arquivos nacionais de CAPAG e CAUC (etapa 3).
 *
 * Esses dois conectores baixam um arquivo do Brasil inteiro. Aqui o arquivo e
 * baixado e lido UMA vez (o "contexto") e reaproveitado por todos os
 * municipios consultados, em lote ou um a um.
 *
 * Regras (ver docs/app-web-etapa-03.md):
 *   - So em memoria: nada do arquivo nacional e gravado em disco.
 *   - Validade: a cada `intervaloRevalidacaoMs` (15 min) consulta-se so os
 *     METADADOS do recurso no CKAN (barato). Enquanto o id e a data de
 *     atualizacao do recurso forem os mesmos, o arquivo e reaproveitado.
 *     Teto de `tetoMs` (24 h): depois disso o arquivo e baixado de novo.
 *   - Se a revalidacao falhar e houver copia dentro do teto, a copia e usada e
 *     o aviso vai junto (com a data real de coleta do arquivo).
 *   - Falha de rede ao carregar: ate 3 tentativas (esperas de 1 s e 3 s). Uma
 *     falha fica guardada por `cacheDeFalhaMs` (30 s) para um lote nao
 *     martelar o portal.
 *   - Carregamentos simultaneos compartilham a mesma execucao.
 *   - O contexto e congelado (Object.freeze, em profundidade): como e
 *     compartilhado, qualquer tentativa de altera-lo gera erro em vez de
 *     corromper outras consultas.
 *
 * `criarCacheDeContexto` recebe tudo por parametro para poder ser testado sem
 * rede; as duas instancias reais ficam no fim do arquivo.
 */

import {
  buscarRecursoCapagMaisRecente,
  carregarContextoCapag,
} from '../connectors/capag/index.js';
import {
  buscarRecursosCaucMunicipios,
  carregarContextoCauc,
} from '../connectors/cauc/index.js';

export const PADROES = {
  intervaloRevalidacaoMs: 15 * 60 * 1000,
  tetoMs: 24 * 60 * 60 * 1000,
  esperasEntreTentativasMs: [1000, 3000],
  cacheDeFalhaMs: 30 * 1000,
  tempoLimiteDeCargaMs: 180 * 1000,
  revalidarNovamenteAposFalhaMs: 60 * 1000,
};

/** Congela o objeto e tudo que ha dentro dele (objetos e arrays). */
export function congelarProfundo(valor) {
  if (valor === null || typeof valor !== 'object' || Object.isFrozen(valor)) return valor;
  Object.freeze(valor);
  for (const filho of Object.values(valor)) congelarProfundo(filho);
  return valor;
}

const dormir = (ms) => new Promise((resolver) => setTimeout(resolver, ms));

/**
 * @param {object} config
 * @param {string} config.nome                       rotulo para mensagens ("CAPAG", "CAUC")
 * @param {() => Promise<object>} config.carregar    parte pesada; lanca ou devolve contexto
 * @param {() => Promise<string>} config.assinaturaAtual   consulta leve; devolve a "assinatura" do recurso
 * @param {(contexto: object) => string} config.assinaturaDoContexto
 * @param {(contexto: object) => boolean} [config.contextoComFalha]   true se o contexto devolvido e uma falha
 * @param {(contexto: object) => boolean} [config.falhaDeRede]        true se essa falha vale nova tentativa
 */
export function criarCacheDeContexto({
  nome,
  carregar,
  assinaturaAtual,
  assinaturaDoContexto,
  contextoComFalha = () => false,
  falhaDeRede = () => false,
  agora = () => Date.now(),
  esperar = dormir,
  intervaloRevalidacaoMs = PADROES.intervaloRevalidacaoMs,
  tetoMs = PADROES.tetoMs,
  esperasEntreTentativasMs = PADROES.esperasEntreTentativasMs,
  cacheDeFalhaMs = PADROES.cacheDeFalhaMs,
  tempoLimiteDeCargaMs = PADROES.tempoLimiteDeCargaMs,
  revalidarNovamenteAposFalhaMs = PADROES.revalidarNovamenteAposFalhaMs,
}) {
  let entrada = null; // { contexto, assinatura, carregadoEm, revalidadoEm, proximaRevalidacaoEm }
  let falhaRecente = null; // { ate, erro?, contexto? }
  let emAndamento = null;
  let estatisticas = { cargasDeRede: 0, revalidacoes: 0, usosDoCache: 0, tentativasFalhas: 0 };

  const comTempoLimite = (promessa) => {
    let temporizador;
    const limite = new Promise((_, rejeitar) => {
      temporizador = setTimeout(
        () => rejeitar(new Error(`tempo limite de ${tempoLimiteDeCargaMs / 1000}s excedido ao carregar ${nome}`)),
        tempoLimiteDeCargaMs
      );
    });
    return Promise.race([promessa, limite]).finally(() => clearTimeout(temporizador));
  };

  /** Carrega com ate (1 + esperas.length) tentativas para falhas de rede. */
  async function carregarComTentativas() {
    const maximo = 1 + esperasEntreTentativasMs.length;
    let ultimoErro = null;
    let ultimoContextoComFalha = null;
    for (let tentativa = 1; tentativa <= maximo; tentativa++) {
      try {
        estatisticas.cargasDeRede++;
        const contexto = await comTempoLimite(carregar());
        if (!contextoComFalha(contexto)) return { contexto, tentativas: tentativa };
        ultimoContextoComFalha = contexto;
        ultimoErro = null;
        if (!falhaDeRede(contexto)) return { contexto, tentativas: tentativa, falhaEstrutural: true };
      } catch (erro) {
        ultimoErro = erro;
        ultimoContextoComFalha = null;
      }
      estatisticas.tentativasFalhas++;
      if (tentativa < maximo) await esperar(esperasEntreTentativasMs[tentativa - 1]);
    }
    if (ultimoContextoComFalha) return { contexto: ultimoContextoComFalha, tentativas: maximo, falhaEstrutural: true };
    const erro = new Error(`${ultimoErro?.message ?? 'falha desconhecida'} (${maximo} tentativas)`);
    erro.tentativas = maximo;
    throw erro;
  }

  function descrever(origem, extra = {}) {
    return {
      origem,
      coletadoEm: entrada.contexto.coletadoEm,
      idadeMs: agora() - entrada.carregadoEm,
      ...extra,
    };
  }

  async function atualizar() {
    const t = agora();
    // 1) Cache valido (dentro do intervalo e do teto): usa direto.
    if (entrada && t - entrada.carregadoEm < tetoMs && t < entrada.proximaRevalidacaoEm) {
      estatisticas.usosDoCache++;
      return { contexto: entrada.contexto, cache: descrever('cache') };
    }

    // 2) Hora de revalidar (ainda dentro do teto): so os metadados.
    if (entrada && t - entrada.carregadoEm < tetoMs) {
      try {
        estatisticas.revalidacoes++;
        const assinatura = await comTempoLimite(assinaturaAtual());
        if (assinatura === entrada.assinatura) {
          entrada.proximaRevalidacaoEm = agora() + intervaloRevalidacaoMs;
          estatisticas.usosDoCache++;
          return { contexto: entrada.contexto, cache: descrever('cache-revalidado') };
        }
        // mudou: cai para o carregamento abaixo
      } catch (erro) {
        entrada.proximaRevalidacaoEm = agora() + revalidarNovamenteAposFalhaMs;
        estatisticas.usosDoCache++;
        return {
          contexto: entrada.contexto,
          cache: descrever('cache-sem-revalidar', {
            aviso: `Nao foi possivel revalidar ${nome} no CKAN (${erro.message}); usando a copia coletada em ${entrada.contexto.coletadoEm}.`,
          }),
        };
      }
    }

    // 3) Falha recente guardada: nao tenta de novo ainda.
    if (falhaRecente && agora() < falhaRecente.ate) {
      if (falhaRecente.erro) throw falhaRecente.erro;
      return { contexto: falhaRecente.contexto, cache: { origem: 'falha-recente', coletadoEm: falhaRecente.contexto.coletadoEm, idadeMs: 0 } };
    }

    // 4) Carrega da rede.
    try {
      const { contexto, tentativas, falhaEstrutural } = await carregarComTentativas();
      if (falhaEstrutural) {
        falhaRecente = { ate: agora() + cacheDeFalhaMs, contexto };
        return { contexto, cache: { origem: 'rede', coletadoEm: contexto.coletadoEm, idadeMs: 0, tentativas } };
      }
      falhaRecente = null;
      const assinatura = assinaturaDoContexto(contexto);
      congelarProfundo(contexto);
      entrada = {
        contexto,
        assinatura,
        carregadoEm: agora(),
        proximaRevalidacaoEm: agora() + intervaloRevalidacaoMs,
      };
      return { contexto, cache: descrever('rede', { tentativas }) };
    } catch (erro) {
      // Havia uma versao anterior dentro do teto, mas a nova nao pode ser baixada:
      // usa a anterior, avisando (a data de coleta real vai junto).
      if (entrada && agora() - entrada.carregadoEm < tetoMs) {
        entrada.proximaRevalidacaoEm = agora() + revalidarNovamenteAposFalhaMs;
        estatisticas.usosDoCache++;
        return {
          contexto: entrada.contexto,
          cache: descrever('cache-sem-revalidar', {
            aviso: `Ha uma versao nova de ${nome} no CKAN, mas o download falhou (${erro.message}); usando a copia coletada em ${entrada.contexto.coletadoEm}.`,
          }),
        };
      }
      falhaRecente = { ate: agora() + cacheDeFalhaMs, erro };
      throw erro;
    }
  }

  return {
    /** Devolve `{ contexto, cache: { origem, coletadoEm, idadeMs, aviso?, tentativas? } }` ou lanca erro. */
    obter() {
      if (!emAndamento) emAndamento = atualizar().finally(() => (emAndamento = null));
      return emAndamento;
    },
    /** Estado para diagnostico/tela (sem os dados do arquivo). */
    estado() {
      return {
        nome,
        emCache: Boolean(entrada),
        coletadoEm: entrada?.contexto?.coletadoEm ?? null,
        idadeMs: entrada ? agora() - entrada.carregadoEm : null,
        assinatura: entrada?.assinatura ?? null,
        falhaRecente: falhaRecente?.erro ? falhaRecente.erro.message : falhaRecente ? 'arquivo sem a estrutura esperada' : null,
        ...estatisticas,
      };
    },
    limpar() {
      entrada = null;
      falhaRecente = null;
      estatisticas = { cargasDeRede: 0, revalidacoes: 0, usosDoCache: 0, tentativasFalhas: 0 };
    },
  };
}

const assinaturaDoRecurso = (recurso) => `${recurso?.id ?? '?'}|${recurso?.last_modified ?? recurso?.created ?? '?'}`;

const cacheCapag = criarCacheDeContexto({
  nome: 'CAPAG',
  carregar: carregarContextoCapag,
  assinaturaAtual: async () => assinaturaDoRecurso((await buscarRecursoCapagMaisRecente()).recurso),
  assinaturaDoContexto: (contexto) => assinaturaDoRecurso(contexto.recurso),
  // planilha.ok === false: o arquivo veio mas a biblioteca nao le (nao adianta repetir).
  contextoComFalha: (contexto) => contexto.planilha?.ok === false,
  falhaDeRede: () => false,
});

const cacheCauc = criarCacheDeContexto({
  nome: 'CAUC',
  carregar: carregarContextoCauc,
  assinaturaAtual: async () => assinaturaDoRecurso((await buscarRecursosCaucMunicipios()).recursoDados),
  assinaturaDoContexto: (contexto) => assinaturaDoRecurso(contexto.recurso),
  contextoComFalha: (contexto) => contexto.ok === false,
  falhaDeRede: (contexto) => contexto.falhaDeRede === true,
});

export const obterContextoCapag = () => cacheCapag.obter();
export const obterContextoCauc = () => cacheCauc.obter();
export const estadoDosCaches = () => ({ capag: cacheCapag.estado(), cauc: cacheCauc.estado() });
export const limparCaches = () => {
  cacheCapag.limpar();
  cacheCauc.limpar();
};
