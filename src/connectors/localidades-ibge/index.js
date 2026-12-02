/**
 * Conector das coordenadas das sedes municipais e das capitais (IBGE, "Localidades do Brasil" - Censo 2022).
 *
 * Fonte: https://geoftp.ibge.gov.br/organizacao_do_territorio/estrutura_territorial/localidades/Localidades_do_Brasil/2022/
 *        (Localidades_Brasil_shp.zip). Datum SIRGAS 2000 (EPSG:4674).
 *
 * Este conector NAO importa nenhum outro conector. Ele guarda em cache so DADOS DO IBGE (coordenadas
 * publicas): cache/localidades-ibge-2022.json (validade de 30 dias; copia antiga e usada, com aviso, se o
 * IBGE falhar). Nada do Google passa por aqui.
 *
 * LIMITACOES (devem aparecer para a pessoa): o ponto representa a sede da localidade segundo o IBGE, nao
 * necessariamente o endereco da prefeitura. O significado exato do ponto e a precisao posicional nao
 * constam nos arquivos nem nas paginas que pudemos ler (06-09/11/2026).
 */

import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extrairSedesECapitais, ErroDeLocalidades, CONTAGENS_ESPERADAS } from './localidades.js';
import { buscarNaOrigemOficial, ErroDeOrigemNaoPermitida } from './origem-oficial.js';

export { ErroDeLocalidades } from './localidades.js';
export { CAPITAIS_ESTADUAIS, capitalDaUf, ehCapitalEstadual } from './capitais.js';

export const URL_DO_ARQUIVO =
  'https://geoftp.ibge.gov.br/organizacao_do_territorio/estrutura_territorial/localidades/Localidades_do_Brasil/2022/Localidades_Brasil_shp.zip';
export const FONTE = 'IBGE - Localidades do Brasil 2022 (Censo Demográfico 2022)';
export const DATUM = 'SIRGAS 2000 (EPSG:4674)';
export const VALIDADE_DO_CACHE_EM_MS = 30 * 24 * 3600 * 1000;
export const TAMANHO_MAXIMO_DO_DOWNLOAD_EM_BYTES = 50 * 1024 * 1024;
const FORMATO_DO_CACHE = 1;

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const PASTA_PADRAO_DO_CACHE = path.join(RAIZ, 'cache');

const NOME_DO_CACHE = 'localidades-ibge-2022.json';
let emMemoria = null; // { dados, carregadoEm }

/** Limpa o cache de memoria (so para testes). */
export function limparCacheDeMemoria() {
  emMemoria = null;
}

async function baixar(fetchFn, url, timeoutMs) {
  const controle = new AbortController();
  const temporizador = setTimeout(() => controle.abort(), timeoutMs);
  try {
    // So o arquivo oficial do IBGE; redirecionamentos conferidos um a um (o fetch injetado continua valendo nos testes).
    const resposta = await buscarNaOrigemOficial(url, { fetch: fetchFn, signal: controle.signal, headers: { 'User-Agent': 'consulta-prefeituras-local/0.1' } });
    if (!resposta.ok) throw new ErroDeLocalidades(`O IBGE respondeu HTTP ${resposta.status} ao baixar o arquivo de localidades.`);
    const declarado = Number(resposta.headers?.get?.('content-length') ?? 0);
    if (declarado > TAMANHO_MAXIMO_DO_DOWNLOAD_EM_BYTES) throw new ErroDeLocalidades('O arquivo do IBGE e maior que o limite permitido.');
    const bytes = Buffer.from(await resposta.arrayBuffer());
    if (bytes.length > TAMANHO_MAXIMO_DO_DOWNLOAD_EM_BYTES) throw new ErroDeLocalidades('O arquivo do IBGE e maior que o limite permitido.');
    return { bytes, ultimaModificacao: resposta.headers?.get?.('last-modified') ?? null };
  } catch (erro) {
    if (erro instanceof ErroDeLocalidades) throw erro;
    if (erro instanceof ErroDeOrigemNaoPermitida) throw new ErroDeLocalidades(`Download do arquivo de localidades recusado por segurança. ${erro.message}`);
    throw new ErroDeLocalidades(`Nao foi possivel baixar o arquivo de localidades do IBGE (${erro?.name === 'AbortError' ? 'tempo esgotado' : 'erro de rede'}).`);
  } finally {
    clearTimeout(temporizador);
  }
}

async function lerCache(caminho) {
  try {
    const dados = JSON.parse(await readFile(caminho, 'utf8'));
    if (dados?.formato !== FORMATO_DO_CACHE || typeof dados.sedes !== 'object' || typeof dados.capitais !== 'object') return null;
    if (Object.keys(dados.sedes).length !== CONTAGENS_ESPERADAS.sedes && !dados.contagensDeTeste) return null;
    return dados;
  } catch {
    return null;
  }
}

async function gravarCache(caminho, dados) {
  await mkdir(path.dirname(caminho), { recursive: true });
  const temporario = `${caminho}.${process.pid}.tmp`;
  try {
    await writeFile(temporario, JSON.stringify(dados), 'utf8');
    await rename(temporario, caminho);
  } catch (erro) {
    await rm(temporario, { force: true }).catch(() => {});
    throw erro;
  }
}

/**
 * Devolve as coordenadas das sedes e capitais, com a proveniencia.
 * @param {{ fetch?: typeof fetch, pastaDoCache?: string, agora?: () => Date, url?: string, timeoutMs?: number,
 *           contagens?: object, usarCacheEmDisco?: boolean }} [opcoes]
 * @returns {Promise<{ sedes: object, capitais: object, capitalFederal: object, fonte: object }>}
 */
export async function obterLocalidades({
  fetch: fetchFn = globalThis.fetch,
  pastaDoCache = PASTA_PADRAO_DO_CACHE,
  agora = () => new Date(),
  url = URL_DO_ARQUIVO,
  timeoutMs = 60_000,
  contagens = CONTAGENS_ESPERADAS,
  usarCacheEmDisco = true,
} = {}) {
  const agoraMs = agora().getTime();
  if (emMemoria && agoraMs - emMemoria.carregadoEm < VALIDADE_DO_CACHE_EM_MS) return emMemoria.dados;

  const caminho = path.join(pastaDoCache, NOME_DO_CACHE);
  const doDisco = usarCacheEmDisco ? await lerCache(caminho) : null;
  if (doDisco && agoraMs - Date.parse(doDisco.fonte?.baixadoEm ?? 0) < VALIDADE_DO_CACHE_EM_MS) {
    emMemoria = { dados: doDisco, carregadoEm: agoraMs };
    return doDisco;
  }

  try {
    const { bytes, ultimaModificacao } = await baixar(fetchFn, url, timeoutMs);
    const extraido = extrairSedesECapitais(bytes, { contagens });
    const dados = {
      formato: FORMATO_DO_CACHE,
      ...(contagens === CONTAGENS_ESPERADAS ? {} : { contagensDeTeste: true }),
      fonte: {
        nome: FONTE,
        url,
        datum: DATUM,
        baixadoEm: new Date(agoraMs).toISOString(),
        ultimaModificacaoHttp: ultimaModificacao,
        sha256DoZip: createHash('sha256').update(bytes).digest('hex'),
        tamanhoDoZipEmBytes: bytes.length,
        desatualizado: false,
      },
      sedes: extraido.sedes,
      capitais: extraido.capitais,
      capitalFederal: extraido.capitalFederal,
      contagens: extraido.contagens,
    };
    if (usarCacheEmDisco) await gravarCache(caminho, dados).catch(() => {}); // falha ao gravar cache nao impede o uso
    emMemoria = { dados, carregadoEm: agoraMs };
    return dados;
  } catch (erro) {
    // Falha: usa a copia antiga (se houver), marcada como desatualizada, em vez de inventar coordenada.
    if (doDisco) {
      const antiga = { ...doDisco, fonte: { ...doDisco.fonte, desatualizado: true, motivoDesatualizado: erro.message } };
      emMemoria = { dados: antiga, carregadoEm: agoraMs - VALIDADE_DO_CACHE_EM_MS + 5 * 60_000 }; // tenta de novo em 5 min
      return antiga;
    }
    throw erro instanceof ErroDeLocalidades ? erro : new ErroDeLocalidades(erro.message);
  }
}

/** Distancia em linha reta (haversine), em metros. So para conferir plausibilidade; nunca e mostrada como rota. */
export function distanciaEmLinhaRetaEmMetros(a, b) {
  const raio = 6_371_008.8;
  const rad = (g) => (g * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLon = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * raio * Math.asin(Math.sqrt(h));
}
