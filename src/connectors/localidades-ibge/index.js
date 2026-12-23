/**
 * Coordenadas das sedes municipais e das capitais (IBGE, "Localidades do Brasil" - Censo 2022).
 *
 * A tabela vem DENTRO do programa (tabela-2022.js, com a proveniencia): nada e baixado e nao ha copia alternativa. Codigo
 * fora da tabela = sem coordenada (quem usa mostra indisponivel). Datum SIRGAS 2000 (EPSG:4674). Este conector NAO importa
 * nenhum outro conector. Nada do Google passa por aqui.
 *
 * LIMITACOES (devem aparecer para a pessoa): o ponto representa a sede da localidade segundo o IBGE, nao
 * necessariamente o endereco da prefeitura. O significado exato do ponto e a precisao posicional nao
 * constam nos arquivos nem nas paginas que pudemos ler (06-09/11/2026).
 */

import { CAPITAIS, CAPITAL_FEDERAL, PROVENIENCIA, SEDES } from './tabela-2022.js';

export { CAPITAIS_ESTADUAIS, capitalDaUf, ehCapitalEstadual } from './capitais.js';
export const FONTE = PROVENIENCIA.nome;
export const DATUM = PROVENIENCIA.datum;

const ponto = (codigoIbge, nome, uf, latitude, longitude) => ({ codigoIbge, nome, uf, latitude, longitude });
const DADOS = {
  fonte: PROVENIENCIA,
  sedes: Object.fromEntries(Object.entries(SEDES).map(([codigo, p]) => [codigo, ponto(codigo, ...p)])),
  capitais: Object.fromEntries(Object.entries(CAPITAIS).map(([uf, p]) => [uf, ponto(...p)])),
  capitalFederal: CAPITAL_FEDERAL,
};

/** Devolve as coordenadas das sedes e capitais, com a proveniencia. */
export async function obterLocalidades() {
  return DADOS;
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
