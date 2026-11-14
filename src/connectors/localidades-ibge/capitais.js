/**
 * As 26 capitais estaduais, por UF, com o codigo IBGE de 7 digitos.
 *
 * Lista FIXA (nunca deduzida). Foi conferida contra a subcategoria "Capital Estadual" do arquivo
 * "Localidades do Brasil 2022" do IBGE em 07/11/2026 (26 registros, um por UF) e e conferida de novo
 * a cada carga do arquivo (se divergir, o conector devolve erro em vez de escolher em silencio).
 * Brasilia (DF, 5300108) e a Capital Federal e nao tem prefeitura: nao entra aqui.
 */
export const CAPITAIS_ESTADUAIS = Object.freeze({
  RO: { codigoIbge: '1100205', nome: 'Porto Velho' },
  AC: { codigoIbge: '1200401', nome: 'Rio Branco' },
  AM: { codigoIbge: '1302603', nome: 'Manaus' },
  RR: { codigoIbge: '1400100', nome: 'Boa Vista' },
  PA: { codigoIbge: '1501402', nome: 'Belém' },
  AP: { codigoIbge: '1600303', nome: 'Macapá' },
  TO: { codigoIbge: '1721000', nome: 'Palmas' },
  MA: { codigoIbge: '2111300', nome: 'São Luís' },
  PI: { codigoIbge: '2211001', nome: 'Teresina' },
  CE: { codigoIbge: '2304400', nome: 'Fortaleza' },
  RN: { codigoIbge: '2408102', nome: 'Natal' },
  PB: { codigoIbge: '2507507', nome: 'João Pessoa' },
  PE: { codigoIbge: '2611606', nome: 'Recife' },
  AL: { codigoIbge: '2704302', nome: 'Maceió' },
  SE: { codigoIbge: '2800308', nome: 'Aracaju' },
  BA: { codigoIbge: '2927408', nome: 'Salvador' },
  MG: { codigoIbge: '3106200', nome: 'Belo Horizonte' },
  ES: { codigoIbge: '3205309', nome: 'Vitória' },
  RJ: { codigoIbge: '3304557', nome: 'Rio de Janeiro' },
  SP: { codigoIbge: '3550308', nome: 'São Paulo' },
  PR: { codigoIbge: '4106902', nome: 'Curitiba' },
  SC: { codigoIbge: '4205407', nome: 'Florianópolis' },
  RS: { codigoIbge: '4314902', nome: 'Porto Alegre' },
  MS: { codigoIbge: '5002704', nome: 'Campo Grande' },
  MT: { codigoIbge: '5103403', nome: 'Cuiabá' },
  GO: { codigoIbge: '5208707', nome: 'Goiânia' },
});

/** Capital estadual da UF ({ codigoIbge, nome }) ou null (DF e siglas desconhecidas). */
export function capitalDaUf(uf) {
  return Object.hasOwn(CAPITAIS_ESTADUAIS, uf) ? CAPITAIS_ESTADUAIS[uf] : null;
}

/** true se o codigo IBGE e de uma capital estadual. */
export function ehCapitalEstadual(codigoIbge) {
  return Object.values(CAPITAIS_ESTADUAIS).some((c) => c.codigoIbge === codigoIbge);
}
