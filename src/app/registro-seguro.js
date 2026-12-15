/**
 * Apoio aos REGISTROS internos (console do servidor): mensagens FIXAS, nunca o texto bruto de um erro.
 *
 * A mensagem de um erro pode trazer caminho de arquivo, nome de pasta, trecho de resposta de uma fonte, codigo de municipio ou
 * texto digitado. Por isso o registro diz so O QUE aconteceu (texto fixo escrito no codigo) e, no maximo, o CODIGO tecnico do
 * erro (ENOENT, EACCES, ECONNRESET...), aceito somente se tiver o formato de um codigo: letras maiusculas, algarismos e "_".
 *
 * O que a pessoa ve na tela (respostas da API, avisos, motivos) NAO passa por aqui e nao muda.
 * Este modulo nao grava nada, nao abre arquivo e nao usa rede.
 */

const FORMATO_DE_CODIGO = /^[A-Z][A-Z0-9_]{1,39}$/;

/** Codigo tecnico do erro (ex.: 'EACCES') se tiver o formato esperado; senao null. Nunca devolve a mensagem. */
export function codigoDoErro(erro) {
  let codigo;
  try {
    codigo = erro?.code;
  } catch {
    return null;
  }
  return typeof codigo === 'string' && FORMATO_DE_CODIGO.test(codigo) ? codigo : null;
}

/** `mensagemFixa` (escrita no codigo) + " (código X)" quando o erro tem um codigo tecnico seguro. */
export function comCodigoDoErro(mensagemFixa, erro) {
  const codigo = codigoDoErro(erro);
  return codigo ? `${mensagemFixa} (código ${codigo})` : mensagemFixa;
}
