/**
 * Numero da versao do aplicativo. FONTE UNICA: o "version" do package.json ao lado de src/ (no pacote portatil, o
 * app/package.json, que o gerador preenche a partir do mesmo numero). So leitura de arquivo local: sem rede.
 */

import { readFileSync } from 'node:fs';

// So numero de versao (ex.: 0.2.0 ou 1.0.0-teste.1): como vai para a pagina, qualquer outra coisa e ignorada.
const FORMATO_DA_VERSAO = /^\d{1,4}\.\d{1,4}\.\d{1,4}(?:-[0-9A-Za-z.-]{1,32})?$/;

/** Marcador no index.html onde o servidor escreve a versao. Sem substituicao, e so um comentario invisivel. */
export const MARCADOR_DA_VERSAO = '<!--versao-do-app-->';

/** @returns {string} a versao, ou '' se o arquivo faltar, for invalido ou o numero nao tiver o formato esperado. */
export function lerVersaoDoApp(arquivo = new URL('../../package.json', import.meta.url)) {
  try {
    const { version } = JSON.parse(readFileSync(arquivo, 'utf8'));
    return typeof version === 'string' && FORMATO_DA_VERSAO.test(version) ? version : '';
  } catch {
    return '';
  }
}

/** Pagina com a versao no lugar do marcador. Sem versao valida, o marcador some e nada e mostrado. */
export function inserirVersaoNaPagina(html, versao) {
  const texto = FORMATO_DA_VERSAO.test(versao) ? `<span class="versao-do-app">Versão ${versao}</span>` : '';
  return html.replace(MARCADOR_DA_VERSAO, texto);
}
