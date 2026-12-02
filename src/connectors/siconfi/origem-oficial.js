/**
 * Requisicoes do conector Siconfi SO para a origem oficial da API do Siconfi (Tesouro), com redirecionamentos
 * conferidos.
 *
 * Regras (estritas, sem curinga):
 *   - so `https:`; host EXATO `apidatalake.tesouro.gov.br` (nao "qualquer subdominio de gov.br" nem de tesouro.gov.br);
 *     porta padrao; sem usuario/senha na URL; sem espacos ou caracteres de controle;
 *   - caminho EXATO `/ords/siconfi/tt/rgf` (o unico endpoint que este conector usa; os parametros vao na query);
 *   - redirecionamentos NAO sao seguidos automaticamente (`redirect: 'manual'`): cada destino passa pela mesma
 *     validacao ANTES da requisicao seguinte, no maximo 3 saltos. Destino fora da regra (outro dominio, dominio
 *     parecido, localhost, rede privada, http, outra porta, outro endpoint) = erro, e a requisicao para ele NAO e feita.
 *
 * Evidencia: o endereco-base e fixo no codigo (rgf.js, conforme a documentacao oficial
 * https://apidatalake.tesouro.gov.br/docs/siconfi/), e a conferencia real de Taua (06/11/2026) partiu dele. Se houve
 * redirecionamento nessa consulta, ele nao ficou registrado (o fetch padrao seguia sozinho). Nenhum fluxo legitimo
 * conhecido precisa de outra origem; se a API passar a redirecionar para fora desta regra, a consulta falha com o
 * motivo, e o novo destino so pode ser incluido de proposito, com evidencia.
 *
 * Este modulo nao importa nenhum outro conector.
 */

export const HOST_OFICIAL = 'apidatalake.tesouro.gov.br';
/** Termina em "/" = prefixo; sem "/" no fim = caminho exato. */
export const CAMINHOS_PERMITIDOS = Object.freeze(['/ords/siconfi/tt/rgf']);
export const MAXIMO_DE_REDIRECIONAMENTOS = 3;
const NOME_DA_ORIGEM = 'a API do Siconfi (apidatalake.tesouro.gov.br)';

export class ErroDeOrigemNaoPermitida extends Error {
  constructor(motivo, url) {
    super(`Endereço recusado (${motivo}): ${descreverSemSegredo(url)}. Só ${NOME_DA_ORIGEM} é permitida.`);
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

function caminhoPermitido(pathname) {
  return CAMINHOS_PERMITIDOS.some((p) => (p.endsWith('/') ? pathname.startsWith(p) : pathname === p));
}

/** Devolve o objeto URL se for da origem oficial e do caminho permitido; senao, lanca ErroDeOrigemNaoPermitida. */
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
  if (!caminhoPermitido(u.pathname)) throw new ErroDeOrigemNaoPermitida('caminho não permitido', texto);
  return u;
}

/**
 * fetch so para a origem oficial, seguindo redirecionamentos SO depois de validar cada destino.
 * @param {string} url
 * @param {{ fetch?: typeof fetch, signal?: AbortSignal, headers?: object }} [opcoes]
 */
export async function buscarNaOrigemOficial(url, { fetch: fetchFn = globalThis.fetch, signal, headers } = {}) {
  let atual = validarUrlOficial(url);
  const extras = { ...(signal ? { signal } : {}), ...(headers ? { headers } : {}) };
  for (let saltos = 0; saltos <= MAXIMO_DE_REDIRECIONAMENTOS; saltos++) {
    const resposta = await fetchFn(atual.href, { ...extras, redirect: 'manual' });
    if (resposta?.type === 'opaqueredirect') throw new ErroDeOrigemNaoPermitida('redirecionamento sem destino verificável', atual.href);
    const status = resposta?.status;
    if (!(status >= 300 && status <= 399) || status === 304) return resposta;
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
