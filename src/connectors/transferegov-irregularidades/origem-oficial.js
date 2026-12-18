/**
 * Destinos permitidos da consulta ao "Registro de Irregularidade" do Transferegov (acesso livre).
 *
 * Sao DOIS hosts oficiais porque o acesso livre passa pelo provedor de identidade do proprio Transferegov (troca SAML
 * de convidado, sem usuario nem senha digitados). Regras estritas, sem curinga: so https, host e caminho EXATOS, porta
 * padrao, sem usuario/senha na URL. O conector nao segue redirecionamento automatico: cada destino (inclusive o dos
 * formularios que a pagina envia sozinha) passa por `validarUrlOficial` ANTES da requisicao.
 *
 * Este modulo nao importa nenhum outro conector.
 */

export const URL_PUBLICA = 'https://discricionarias.transferegov.sistema.gov.br/voluntarias/ForwardAction.do?modulo=&path=irregularidadeTribunal/listarIrreguralidadeTribunal.jsf&Usr=guest&Pwd=guest';
export const URL_DA_LISTA = 'https://discricionarias.transferegov.sistema.gov.br/voluntarias/irregularidadeTribunal/listarIrreguralidadeTribunal.jsf';
export const URL_DO_PROVEDOR = 'https://idp.transferegov.sistema.gov.br/idp/';

const PERMITIDOS = new Set(
  [URL_PUBLICA, URL_DA_LISTA, URL_DO_PROVEDOR, 'https://discricionarias.transferegov.sistema.gov.br/voluntarias/']
    .map((u) => new URL(u))
    .map((u) => u.hostname + u.pathname)
);

export class ErroDeOrigemNaoPermitida extends Error {
  constructor() {
    super('Endereço recusado: fora dos destinos oficiais permitidos do Transferegov.');
    this.name = 'ErroDeOrigemNaoPermitida';
  }
}

/** Devolve o objeto URL se o destino for permitido; senao, lanca (a mensagem nao repete o endereco recusado). */
export function validarUrlOficial(url) {
  let u;
  try {
    u = new URL(String(url));
  } catch {
    throw new ErroDeOrigemNaoPermitida();
  }
  if (u.protocol !== 'https:' || u.port !== '' || u.username || u.password || !PERMITIDOS.has(u.hostname + u.pathname)) {
    throw new ErroDeOrigemNaoPermitida();
  }
  return u;
}
