/**
 * Lista de municipios (IBGE) em cache, para a busca da interface.
 *
 * - Fonte: API de Localidades do IBGE, pela funcao listarMunicipios() do
 *   conector IBGE (usada como esta, sem alteracao).
 * - Cache em dois niveis: memoria e arquivo (cache/municipios.json, fora do
 *   Git). Validade de 7 dias, contada pela data de coleta registrada.
 * - Se a lista estiver vencida e o IBGE nao responder, usa a copia antiga e
 *   marca "desatualizado: true" com o motivo - nunca inventa dados.
 * - Valida a resposta antes de gravar (quantidade minima, codigo de 7 digitos,
 *   UF presente) para nao guardar uma lista quebrada.
 * - Esta camada so le a lista e busca por nome/UF/codigo; nao consulta dados
 *   fiscais.
 */

import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import path from 'node:path';
import { listarMunicipios } from '../connectors/ibge/index.js';
import { pastaDoCache } from './caminhos.js';
import { comCodigoDoErro } from './registro-seguro.js';

// A pasta do cache vem de caminhos.js (CACHE_DIR, senao <APP_DADOS>/cache, senao cache/ do projeto) e e lida a cada uso.
export const NOME_DO_ARQUIVO_DE_CACHE = 'municipios.json';
const arquivoDoCache = () => path.join(pastaDoCache(), NOME_DO_ARQUIVO_DE_CACHE);

const VALIDADE_MS = 7 * 24 * 60 * 60 * 1000;
const TEMPO_LIMITE_DO_IBGE_MS = 30_000;
const MINIMO_ESPERADO_DE_MUNICIPIOS = 5000;
export const LIMITE_PADRAO = 20;
export const LIMITE_MAXIMO = 50;

/**
 * Unidades do IBGE que NAO tem prefeitura. Lista explicita e fixa (nunca
 * deduzida por UF nem por presenca em outras fontes):
 *   - 5300108 Brasilia (DF): o Distrito Federal nao se divide em municipios
 *     (Constituicao Federal, art. 32); o Governo do DF acumula as funcoes de
 *     estado e de municipio.
 *   - 2605459 Fernando de Noronha (PE): distrito estadual administrado por
 *     Pernambuco (IBGE, Divisao Territorial do Brasil - "Hoje Fernando de
 *     Noronha e um Distrito Estadual, administrado por Pernambuco").
 * A API de Localidades e a tabela SIDRA 6579 trazem as duas como localidades
 * (5.571 no total = 5.569 municipios + estas duas); CAUC e CAPAG nao as trazem
 * como municipios. Elas continuam aparecendo na busca, marcadas como "Sem
 * prefeitura", mas nao podem ser adicionadas a selecao.
 * Decisao do usuario em 06/11/2026; conferencia em docs/app-web-etapa-02.md.
 */
export const SEM_PREFEITURA = {
  5300108: 'O Distrito Federal não se divide em municípios (Constituição, art. 32). Brasília é governada pelo Governo do Distrito Federal, que acumula as funções de estado e de município: não há prefeitura.',
  2605459: 'Distrito estadual administrado pelo Estado de Pernambuco (IBGE, Divisão Territorial do Brasil): não tem prefeitura nem prefeito.',
};

let emMemoria = null;
let carregando = null;

/** Minusculas, sem acento, e qualquer simbolo vira espaco ("Embu-Guacu" -> "embu guacu"). */
export function normalizar(texto) {
  return String(texto ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function preparar(dados) {
  return {
    ...dados,
    itens: dados.itens.map((m) => ({ ...m, _nome: normalizar(m.nome) })),
  };
}

function ehValido(dados) {
  return (
    dados &&
    Array.isArray(dados.itens) &&
    dados.itens.length >= MINIMO_ESPERADO_DE_MUNICIPIOS &&
    dados.itens.every((m) => /^\d{7}$/.test(m.codigoIbge) && m.nome && /^[A-Z]{2}$/.test(m.uf))
  );
}

function estaFresco(dados) {
  const t = Date.parse(dados?.geradoEm);
  return Number.isFinite(t) && Date.now() - t < VALIDADE_MS;
}

async function lerArquivo() {
  try {
    const dados = JSON.parse(await readFile(arquivoDoCache(), 'utf8'));
    return ehValido(dados) ? dados : null;
  } catch {
    return null;
  }
}

async function gravarArquivo(dados) {
  const arquivo = arquivoDoCache();
  await mkdir(path.dirname(arquivo), { recursive: true });
  const temporario = `${arquivo}.tmp`;
  await writeFile(temporario, JSON.stringify(dados), 'utf8');
  await rename(temporario, arquivo);
}

async function baixar() {
  let temporizador;
  const limite = new Promise((_, rejeitar) => {
    temporizador = setTimeout(
      () => rejeitar(new Error(`tempo limite de ${TEMPO_LIMITE_DO_IBGE_MS / 1000}s excedido ao consultar o IBGE`)),
      TEMPO_LIMITE_DO_IBGE_MS
    );
  });
  try {
    const lista = await Promise.race([listarMunicipios(), limite]);
    const dados = {
      geradoEm: lista[0]?.dataColeta ?? new Date().toISOString(),
      fonte: lista[0]?.fonte ?? 'IBGE - API de Localidades',
      urlOrigem: lista[0]?.urlOrigem ?? null,
      itens: lista
        .filter((m) => m.uf)
        .map((m) => ({ codigoIbge: m.codigoIbge, nome: m.nome, uf: m.uf.sigla, ufNome: m.uf.nome })),
    };
    if (!ehValido(dados)) {
      throw new Error('a resposta do IBGE nao tem o formato esperado (poucos municipios ou campos ausentes)');
    }
    return dados;
  } finally {
    clearTimeout(temporizador);
  }
}

function resposta(dados, origem, extra = {}) {
  const semPrefeitura = dados.itens
    .filter((m) => Object.hasOwn(SEM_PREFEITURA, m.codigoIbge))
    .map((m) => ({
      codigoIbge: m.codigoIbge,
      nome: m.nome,
      uf: m.uf,
      motivo: SEM_PREFEITURA[m.codigoIbge],
    }));
  return {
    itens: dados.itens,
    meta: {
      fonte: dados.fonte,
      urlOrigem: dados.urlOrigem,
      dataColeta: dados.geradoEm,
      origem,
      total: dados.itens.length, // registros do IBGE (inclui as unidades sem prefeitura)
      totalComPrefeitura: dados.itens.length - semPrefeitura.length,
      semPrefeitura,
      desatualizado: false,
      ...extra,
    },
  };
}

async function carregar() {
  const doArquivo = await lerArquivo();
  if (doArquivo && estaFresco(doArquivo)) {
    emMemoria = preparar(doArquivo);
    return resposta(emMemoria, 'arquivo');
  }
  try {
    const novo = await baixar();
    try {
      await gravarArquivo(novo);
    } catch (erro) {
      console.error(comCodigoDoErro('Aviso: não foi possível gravar o cache da lista de municípios. A lista segue só em memória.', erro)); // fixa: a mensagem do erro traz o caminho
    }
    emMemoria = preparar(novo);
    return resposta(emMemoria, 'api');
  } catch (erro) {
    const antigo = emMemoria ?? (doArquivo ? preparar(doArquivo) : null);
    if (antigo) {
      emMemoria = antigo;
      return resposta(antigo, 'cache-antigo', {
        desatualizado: true,
        motivoDesatualizado: `Nao foi possivel atualizar a lista no IBGE: ${erro.message}`,
      });
    }
    throw new Error(`Lista de municipios indisponivel (sem cache e sem resposta do IBGE): ${erro.message}`);
  }
}

/** Esquece a lista em memoria (so para testes): a proxima consulta le o arquivo do cache ou baixa de novo. */
export function limparCacheEmMemoria() {
  emMemoria = null;
  carregando = null;
}

/** Devolve { itens, meta }. Concorrentes compartilham a mesma carga. */
export async function obterMunicipios() {
  if (emMemoria && estaFresco(emMemoria)) return resposta(emMemoria, 'memoria');
  if (!carregando) carregando = carregar().finally(() => (carregando = null));
  return carregando;
}

/** Siglas e nomes das UFs presentes na lista, em ordem alfabetica da sigla. */
export function listarUfs(itens) {
  const mapa = new Map();
  for (const m of itens) if (!mapa.has(m.uf)) mapa.set(m.uf, m.ufNome);
  return [...mapa.entries()].map(([sigla, nome]) => ({ sigla, nome })).sort((a, b) => a.sigla.localeCompare(b.sigla));
}

function publico(m) {
  const base = { codigoIbge: m.codigoIbge, nome: m.nome, uf: m.uf, ufNome: m.ufNome };
  if (Object.hasOwn(SEM_PREFEITURA, m.codigoIbge)) {
    return { ...base, semPrefeitura: true, motivoSemPrefeitura: SEM_PREFEITURA[m.codigoIbge] };
  }
  return { ...base, semPrefeitura: false };
}

/**
 * Busca por nome (todas as palavras, sem acento e sem diferenca de
 * maiusculas), por codigo IBGE (prefixo de digitos) e/ou por UF.
 * Sem texto e sem UF, nao devolve itens (evita despejar a lista inteira).
 * Ordem: nome igual > nome comeca com > nome contem; depois alfabetica.
 */
export function buscar(itens, { busca = '', uf = '', limite = LIMITE_PADRAO } = {}) {
  const qNome = normalizar(busca);
  const soDigitos = /^\d+$/.test(String(busca).trim());
  const ufNorm = String(uf).trim().toUpperCase();
  const tamanho = Math.min(Math.max(Number(limite) || LIMITE_PADRAO, 1), LIMITE_MAXIMO);

  if (!qNome && !ufNorm) return { total: 0, itens: [], consultaVazia: true };

  const palavras = qNome.split(' ').filter(Boolean);
  const candidatos = [];
  for (const m of itens) {
    if (ufNorm && m.uf !== ufNorm) continue;
    let pontos = 0;
    if (soDigitos) {
      if (!m.codigoIbge.startsWith(String(busca).trim())) continue;
      pontos = m.codigoIbge === String(busca).trim() ? 3 : 1;
    } else if (palavras.length > 0) {
      if (!palavras.every((p) => m._nome.includes(p))) continue;
      pontos = m._nome === qNome ? 3 : m._nome.startsWith(qNome) ? 2 : 1;
    }
    candidatos.push({ m, pontos });
  }

  candidatos.sort(
    (a, b) =>
      b.pontos - a.pontos ||
      a.m.nome.localeCompare(b.m.nome, 'pt-BR') ||
      a.m.uf.localeCompare(b.m.uf)
  );

  return { total: candidatos.length, itens: candidatos.slice(0, tamanho).map((c) => publico(c.m)), consultaVazia: false };
}

/** Aquece o cache sem bloquear nem derrubar o servidor. */
export function aquecerCache() {
  obterMunicipios()
    .then(({ meta }) => console.log(`Lista de municipios pronta: ${meta.total} (origem: ${meta.origem}, coleta ${meta.dataColeta}).`))
    .catch((erro) => console.error(comCodigoDoErro('Aviso: não foi possível preparar a lista de municípios agora. Ela será tentada de novo quando for pedida.', erro)));
}
