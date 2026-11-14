/**
 * Extrai as SEDES MUNICIPAIS e as CAPITAIS do arquivo "Localidades do Brasil 2022" (IBGE).
 *
 * Regras (tudo conferido com o arquivo real em 07/11/2026):
 *   - O codigo IBGE de 7 digitos (CD_MUN) esta em todos os registros: a associacao e SEMPRE por codigo,
 *     nunca por nome (ex.: "Bom Jesus de Goias" aparece como "Bom Jesus" no IBGE-Localidades).
 *   - Sede do municipio = o unico registro com SCT_LOCALI "Sede Municipal" daquele CD_MUN.
 *   - Capital estadual = o unico registro "Capital Estadual" da UF (aparece tambem como "Sede Municipal",
 *     com a mesma coordenada). Brasilia e a "Capital Federal" e nao entra.
 *   - Contagens esperadas: 5.569 sedes, 26 capitais estaduais, 1 capital federal. Se mudarem, ERRO
 *     (nunca escolhe em silencio).
 *   - A coordenada vem da geometria do .shp. Os campos LAT_LOCALI/LONG_LOCAL do .dbf (4 casas) so
 *     servem de conferencia cruzada.
 *
 * O ponto representa a sede da localidade segundo o IBGE; NAO e necessariamente o endereco da prefeitura.
 */

import { lerEntradasDoZip } from './zip.js';
import { lerPontos, lerDbf } from './shapefile.js';
import { CAPITAIS_ESTADUAIS } from './capitais.js';

export class ErroDeLocalidades extends Error {
  constructor(mensagem) {
    super(mensagem);
    this.name = 'ErroDeLocalidades';
  }
}

export const NOMES_NO_ZIP = Object.freeze({ shp: 'BR_localidades_2022.shp', dbf: 'BR_localidades_2022.dbf', cpg: 'BR_localidades_2022.cpg' });
export const CONTAGENS_ESPERADAS = Object.freeze({ sedes: 5569, capitaisEstaduais: 26, capitaisFederais: 1 });

const CAMPOS = ['CD_UF', 'SIGLA_UF', 'CD_MUN', 'NM_MUN', 'CT_LOCALID', 'SCT_LOCALI', 'CD_LOCALID', 'NM_LOCALID', 'LAT_LOCALI', 'LONG_LOCAL'];
// Caixa geografica do Brasil (com folga): fora dela, a coordenada e rejeitada.
const CAIXA = { latMin: -34, latMax: 6, lonMin: -74, lonMax: -28 };
const TOLERANCIA_ENTRE_SHP_E_DBF_EM_GRAUS = 0.001; // ~110 m (o .dbf tem so 4 casas decimais)

/**
 * @param {Buffer} zip  conteudo do Localidades_Brasil_shp.zip
 * @param {{ contagens?: { sedes: number, capitaisEstaduais: number, capitaisFederais: number } }} [opcoes]
 */
export function extrairSedesECapitais(zip, { contagens = CONTAGENS_ESPERADAS } = {}) {
  const entradas = lerEntradasDoZip(zip, { nomes: [NOMES_NO_ZIP.shp, NOMES_NO_ZIP.dbf, NOMES_NO_ZIP.cpg] });
  const pontos = lerPontos(entradas.get(NOMES_NO_ZIP.shp));
  const registros = lerDbf(entradas.get(NOMES_NO_ZIP.dbf), CAMPOS, { codificacao: entradas.get(NOMES_NO_ZIP.cpg).toString('utf8') });
  if (pontos.length !== registros.length) {
    throw new ErroDeLocalidades(`O .shp tem ${pontos.length} pontos e o .dbf tem ${registros.length} registros: arquivos incoerentes.`);
  }

  const sedes = {};
  const capitaisPorUf = {};
  const federais = [];
  let nSedes = 0;
  let nEstaduais = 0;

  registros.forEach((r, i) => {
    if (r._apagado || r.CT_LOCALID !== 'Cidade') return;
    const subcategoria = r.SCT_LOCALI;
    if (subcategoria !== 'Sede Municipal' && subcategoria !== 'Capital Estadual' && subcategoria !== 'Capital Federal') return;

    if (!/^\d{7}$/.test(r.CD_MUN)) throw new ErroDeLocalidades(`Registro ${i + 1}: CD_MUN "${r.CD_MUN}" nao tem 7 digitos.`);
    if (r.CD_MUN.slice(0, 2) !== r.CD_UF) throw new ErroDeLocalidades(`Registro ${i + 1}: o codigo ${r.CD_MUN} nao pertence a UF ${r.CD_UF}.`);
    if (r.CD_LOCALID !== r.CD_MUN) throw new ErroDeLocalidades(`Registro ${i + 1}: CD_LOCALID (${r.CD_LOCALID}) difere de CD_MUN (${r.CD_MUN}) numa sede.`);
    const ponto = pontos[i];
    if (!ponto) throw new ErroDeLocalidades(`Registro ${i + 1} (${r.CD_MUN}): sem geometria.`);
    const [lon, lat] = ponto;
    if (!(Number.isFinite(lat) && Number.isFinite(lon) && lat >= CAIXA.latMin && lat <= CAIXA.latMax && lon >= CAIXA.lonMin && lon <= CAIXA.lonMax)) {
      throw new ErroDeLocalidades(`Registro ${i + 1} (${r.CD_MUN}): coordenada fora do Brasil.`);
    }
    const latDbf = Number(r.LAT_LOCALI);
    const lonDbf = Number(r.LONG_LOCAL);
    if (!(Math.abs(latDbf - lat) <= TOLERANCIA_ENTRE_SHP_E_DBF_EM_GRAUS && Math.abs(lonDbf - lon) <= TOLERANCIA_ENTRE_SHP_E_DBF_EM_GRAUS)) {
      throw new ErroDeLocalidades(`Registro ${i + 1} (${r.CD_MUN}): a geometria do .shp nao bate com a latitude/longitude do .dbf.`);
    }

    const item = { codigoIbge: r.CD_MUN, nome: r.NM_LOCALID, uf: r.SIGLA_UF, latitude: lat, longitude: lon };
    if (subcategoria === 'Sede Municipal') {
      if (Object.hasOwn(sedes, r.CD_MUN)) throw new ErroDeLocalidades(`O municipio ${r.CD_MUN} tem mais de uma "Sede Municipal": ambiguo.`);
      sedes[r.CD_MUN] = item;
      nSedes++;
    } else if (subcategoria === 'Capital Estadual') {
      if (Object.hasOwn(capitaisPorUf, r.SIGLA_UF)) throw new ErroDeLocalidades(`A UF ${r.SIGLA_UF} tem mais de uma "Capital Estadual": ambiguo.`);
      capitaisPorUf[r.SIGLA_UF] = item;
      nEstaduais++;
    } else federais.push(item);
  });

  if (nSedes !== contagens.sedes || nEstaduais !== contagens.capitaisEstaduais || federais.length !== contagens.capitaisFederais) {
    throw new ErroDeLocalidades(
      `Contagens inesperadas no arquivo do IBGE: ${nSedes} sedes (esperado ${contagens.sedes}), ${nEstaduais} capitais estaduais ` +
        `(esperado ${contagens.capitaisEstaduais}), ${federais.length} capitais federais (esperado ${contagens.capitaisFederais}). O layout pode ter mudado.`
    );
  }

  // A lista fixa de capitais precisa bater com o arquivo (codigo e nome), e cada capital precisa ter tambem a sua "Sede Municipal".
  for (const [uf, fixa] of Object.entries(CAPITAIS_ESTADUAIS)) {
    const noArquivo = capitaisPorUf[uf];
    if (!noArquivo || noArquivo.codigoIbge !== fixa.codigoIbge || noArquivo.nome !== fixa.nome) {
      throw new ErroDeLocalidades(`A capital de ${uf} no arquivo do IBGE (${noArquivo?.codigoIbge ?? 'ausente'}) difere da lista fixa (${fixa.codigoIbge}).`);
    }
    const sede = sedes[fixa.codigoIbge];
    if (!sede || sede.latitude !== noArquivo.latitude || sede.longitude !== noArquivo.longitude) {
      throw new ErroDeLocalidades(`A capital ${fixa.codigoIbge} nao tem "Sede Municipal" com a mesma coordenada.`);
    }
  }

  return { sedes, capitais: capitaisPorUf, capitalFederal: federais[0], contagens: { sedes: nSedes, capitaisEstaduais: nEstaduais, capitaisFederais: federais.length } };
}
