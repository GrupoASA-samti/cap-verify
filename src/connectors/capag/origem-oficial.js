/**
 * Requisicoes do conector CAPAG SO para a origem oficial do Tesouro Transparente (CKAN), com redirecionamentos
 * conferidos. Fecha a lacuna registrada no teste "sem telemetria": a URL da planilha vem dos METADADOS do CKAN, entao
 * ela e validada antes de qualquer requisicao.
 *
 * Regras (estritas, sem curinga):
 *   - so `https:`; host EXATO `www.tesourotransparente.gov.br` (nao "qualquer subdominio de gov.br"); porta padrao;
 *     sem usuario/senha na URL; sem espacos ou caracteres de controle;
 *   - caminho so da API do CKAN (`/ckan/api/3/action/package_show`) ou dos recursos DESTE dataset
 *     (`/ckan/dataset/<id do CAPAG>/resource/...`);
 *   - redirecionamentos NAO sao seguidos automaticamente (`redirect: 'manual'`): cada destino passa pela mesma
 *     validacao, no maximo 3 saltos. Destino fora da regra (outro dominio, localhost, rede privada, http) = erro,
 *     e a requisicao para o destino recusado NAO e feita.
 * Evidencia (06/11/2026, validacao do CAPAG): a planilha real fica em
 * https://www.tesourotransparente.gov.br/ckan/dataset/9ff93162-.../resource/<id>/download/<arquivo>.xlsx (o
 * mesmo portal do CAUC, cujo download foi servido com HTTP 200 direto, sem redirecionamento).
 *
 * Este modulo nao importa nenhum outro conector.
 */

export const DATASET_ID = '9ff93162-409e-48b5-91d9-cf645a47fdfc';
export const HOST_OFICIAL = 'www.tesourotransparente.gov.br';
export const PREFIXOS_PERMITIDOS = Object.freeze([
  '/ckan/api/3/action/package_show',
  `/ckan/dataset/${DATASET_ID}/resource/`,
]);
export const MAXIMO_DE_REDIRECIONAMENTOS = 3;

export class ErroDeOrigemNaoPermitida extends Error {
  constructor(motivo, url) {
    super(`Endereço recusado (${motivo}): ${descreverSemSegredo(url)}. Só a origem oficial do Tesouro Transparente é permitida.`);
    this.name = 'ErroDeOrigemNaoPermitida';
    this.motivo = motivo;
  }
}

/** Mostra a URL sem usuario/senha e sem parametros (para mensagens de erro). */
function descreverSemSegredo(url) {
  try {
    const u = new URL(String(url));
    return `${u.protocol}//${u.host}${u.pathname}`;
  } catch {
    return 'endereço inválido';
  }
}

/** Devolve o objeto URL se for da origem oficial e de um caminho permitido; senao, lanca ErroDeOrigemNaoPermitida. */
export function validarUrlOficial(url) {
  if (typeof url !== 'string' && !(url instanceof URL)) throw new ErroDeOrigemNaoPermitida('não é um endereço', url);
  const texto = String(url);
  if (/[\s\u0000-\u001F\u007F]/.test(texto)) throw new ErroDeOrigemNaoPermitida('caracteres inválidos', texto);
  let u;
  try {
    u = new URL(texto);
  } catch {
    throw new ErroDeOrigemNaoPermitida('endereço inválido', texto);
  }
  if (u.protocol !== 'https:') throw new ErroDeOrigemNaoPermitida('só https é aceito', texto);
  if (u.username || u.password) throw new ErroDeOrigemNaoPermitida('credenciais na URL não são aceitas', texto);
  if (u.hostname !== HOST_OFICIAL) throw new ErroDeOrigemNaoPermitida('domínio não permitido', texto);
  if (u.port !== '') throw new ErroDeOrigemNaoPermitida('porta não permitida', texto);
  if (!PREFIXOS_PERMITIDOS.some((p) => u.pathname.startsWith(p))) throw new ErroDeOrigemNaoPermitida('caminho não permitido', texto);
  return u;
}

/**
 * fetch so para a origem oficial, seguindo redirecionamentos SO depois de validar cada destino.
 * @param {string} url
 * @param {{ fetch?: typeof fetch }} [opcoes]
 */
export async function buscarNaOrigemOficial(url, { fetch: fetchFn = globalThis.fetch } = {}) {
  let atual = validarUrlOficial(url);
  for (let saltos = 0; saltos <= MAXIMO_DE_REDIRECIONAMENTOS; saltos++) {
    const resposta = await fetchFn(atual.href, { redirect: 'manual' });
    if (resposta.type === 'opaqueredirect') throw new ErroDeOrigemNaoPermitida('redirecionamento sem destino verificável', atual.href);
    if (resposta.status < 300 || resposta.status > 399 || resposta.status === 304) return resposta;
    const destino = resposta.headers?.get?.('location');
    if (!destino) throw new ErroDeOrigemNaoPermitida('redirecionamento sem destino', atual.href);
    let proximo;
    try {
      proximo = new URL(destino, atual);
    } catch {
      throw new ErroDeOrigemNaoPermitida('redirecionamento para endereço inválido', atual.href);
    }
    atual = validarUrlOficial(proximo.href); // lanca se o destino sair da origem oficial: a requisicao NAO e feita
  }
  throw new ErroDeOrigemNaoPermitida(`mais de ${MAXIMO_DE_REDIRECIONAMENTOS} redirecionamentos`, atual.href);
}
