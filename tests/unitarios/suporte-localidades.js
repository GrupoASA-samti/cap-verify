// Apoio dos testes (nao e um teste): monta, em memoria, um ZIP no formato do arquivo "Localidades do Brasil 2022"
// do IBGE (.shp de pontos + .dbf + .cpg), com dados de TESTE. Nenhuma rede, nenhum disco.
import { deflateRawSync } from 'node:zlib';
import { crc32 } from '../../src/connectors/localidades-ibge/zip.js';
import { CAPITAIS_ESTADUAIS } from '../../src/connectors/localidades-ibge/capitais.js';

// Coordenadas das capitais (as do arquivo real do IBGE, arredondadas em 4 casas; aqui sao dados de teste).
const COORDENADAS_DAS_CAPITAIS = {
  RO: [-9.6462, -63.9599], AC: [-9.9724, -67.8101], AM: [-3.0922, -60.0604], RR: [2.8212, -60.673], PA: [-1.4554, -48.5051],
  AP: [0.0407, -51.0574], TO: [-10.1845, -48.3337], MA: [-2.5274, -44.3061], PI: [-5.0911, -42.8116], CE: [-3.7254, -38.5236],
  RN: [-5.8301, -35.2128], PB: [-7.1688, -34.8638], PE: [-8.0632, -34.8711], AL: [-9.6599, -35.7406], SE: [-10.9444, -37.069],
  BA: [-12.9742, -38.5124], MG: [-19.9237, -43.9363], ES: [-20.3212, -40.3393], RJ: [-22.9111, -43.2057], SP: [-23.5548, -46.579],
  PR: [-25.4133, -49.2679], SC: [-27.5975, -48.5497], RS: [-30.0282, -51.2286], MS: [-20.4626, -54.6086], MT: [-15.5676, -56.075],
  GO: [-16.6802, -49.2565],
};

export const MUNICIPIOS_COMUNS_DE_TESTE = [
  { codigoIbge: '2313302', nome: 'Tauá', uf: 'CE', latitude: -6.001725, longitude: -40.294825 },
  { codigoIbge: '2312908', nome: 'Sobral', uf: 'CE', latitude: -3.683912, longitude: -40.356301 },
  { codigoIbge: '5101837', nome: 'Boa Esperança do Norte', uf: 'MT', latitude: -13.510281, longitude: -55.149977 },
  { codigoIbge: '5203500', nome: 'Bom Jesus', uf: 'GO', latitude: -18.2203, longitude: -49.7388 }, // o IBGE-Localidades usa "Bom Jesus"
];

export const CONTAGENS_DE_TESTE = { sedes: 26 + MUNICIPIOS_COMUNS_DE_TESTE.length, capitaisEstaduais: 26, capitaisFederais: 1 };

const CAMPOS = [
  ['CD_UF', 'C', 2, 0], ['NM_UF', 'C', 50, 0], ['SIGLA_UF', 'C', 2, 0], ['CD_MUN', 'C', 7, 0], ['NM_MUN', 'C', 50, 0],
  ['CT_LOCALID', 'C', 50, 0], ['SCT_LOCALI', 'C', 100, 0], ['CD_LOCALID', 'C', 15, 0], ['NM_LOCALID', 'C', 150, 0],
  ['LAT_LOCALI', 'F', 8, 4], ['LONG_LOCAL', 'F', 8, 4],
];

function construirDbf(linhas) {
  const tamanhoDoRegistro = 1 + CAMPOS.reduce((s, c) => s + c[2], 0);
  const cabecalho = Buffer.alloc(32 + CAMPOS.length * 32 + 1);
  cabecalho[0] = 0x03;
  cabecalho.writeUInt32LE(linhas.length, 4);
  cabecalho.writeUInt16LE(cabecalho.length, 8);
  cabecalho.writeUInt16LE(tamanhoDoRegistro, 10);
  CAMPOS.forEach(([nome, tipo, tamanho, decimais], i) => {
    const o = 32 + i * 32;
    cabecalho.write(nome, o, 'latin1');
    cabecalho[o + 11] = tipo.charCodeAt(0);
    cabecalho[o + 16] = tamanho;
    cabecalho[o + 17] = decimais;
  });
  cabecalho[cabecalho.length - 1] = 0x0d;
  const corpo = Buffer.alloc(linhas.length * tamanhoDoRegistro, 0x20);
  linhas.forEach((l, i) => {
    let o = i * tamanhoDoRegistro + 1;
    for (const [nome, , tamanho] of CAMPOS) {
      Buffer.from(String(l[nome] ?? ''), 'utf8').copy(corpo, o, 0, tamanho);
      o += tamanho;
    }
  });
  return Buffer.concat([cabecalho, corpo, Buffer.from([0x1a])]);
}

function construirShp(pontos) {
  const registros = pontos.map((p, i) => {
    if (p === null) {
      // registro "nulo" (tipo 0): 4 bytes de conteudo
      const nulo = Buffer.alloc(8 + 4);
      nulo.writeInt32BE(i + 1, 0);
      nulo.writeInt32BE(2, 4);
      return nulo;
    }
    const r = Buffer.alloc(8 + 20);
    r.writeInt32BE(i + 1, 0);
    r.writeInt32BE(10, 4); // 20 bytes = 10 palavras de 16 bits
    r.writeInt32LE(1, 8);
    r.writeDoubleLE(p[0], 12);
    r.writeDoubleLE(p[1], 20);
    return r;
  });
  const cabecalho = Buffer.alloc(100);
  cabecalho.writeInt32BE(9994, 0);
  cabecalho.writeInt32BE((100 + registros.reduce((s, r) => s + r.length, 0)) / 2, 24);
  cabecalho.writeInt32LE(1000, 28);
  cabecalho.writeInt32LE(1, 32);
  return Buffer.concat([cabecalho, ...registros]);
}

/** ZIP de verdade (deflate + CRC-32 + diretorio central). `entradas`: [[nome, Buffer, metodo?], ...] */
export function construirZip(entradas) {
  const locais = [];
  const centrais = [];
  let deslocamento = 0;
  for (const [nome, dados, metodo = 8] of entradas) {
    const comprimido = metodo === 8 ? deflateRawSync(dados) : dados;
    const nomeB = Buffer.from(nome, 'utf8');
    const crc = crc32(dados);
    const local = Buffer.alloc(30 + nomeB.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(metodo, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comprimido.length, 18);
    local.writeUInt32LE(dados.length, 22);
    local.writeUInt16LE(nomeB.length, 26);
    nomeB.copy(local, 30);
    const central = Buffer.alloc(46 + nomeB.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(metodo, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(comprimido.length, 20);
    central.writeUInt32LE(dados.length, 24);
    central.writeUInt16LE(nomeB.length, 28);
    central.writeUInt32LE(deslocamento, 42);
    nomeB.copy(central, 46);
    locais.push(local, comprimido);
    centrais.push(central);
    deslocamento += local.length + comprimido.length;
  }
  const diretorio = Buffer.concat(centrais);
  const fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0);
  fim.writeUInt16LE(entradas.length, 8);
  fim.writeUInt16LE(entradas.length, 10);
  fim.writeUInt32LE(diretorio.length, 12);
  fim.writeUInt32LE(deslocamento, 16);
  return Buffer.concat([...locais, diretorio, fim]);
}

/**
 * ZIP de teste com as CONTAGENS REAIS (5.569 sedes, 26 capitais estaduais, 1 federal), para testes de servidor
 * que usam o conector sem ajustar as contagens. Os municipios gerados sao FICTICIOS (codigos 23xxxxx do CE,
 * fora dos reais usados nos testes); os de teste (Taua etc.) vem de MUNICIPIOS_COMUNS_DE_TESTE.
 */
export function montarZipDeLocalidadesCompleto() {
  const reservados = new Set([...MUNICIPIOS_COMUNS_DE_TESTE.map((m) => m.codigoIbge), '2304400']);
  const faltam = 5569 - 26 - MUNICIPIOS_COMUNS_DE_TESTE.length;
  const gerados = [];
  for (let k = 0; gerados.length < faltam; k++) {
    const codigoIbge = `23${String(90000 + k).padStart(5, '0')}`;
    if (reservados.has(codigoIbge)) continue;
    gerados.push({ codigoIbge, nome: `Municipio Ficticio ${k}`, uf: 'CE', latitude: -4 - (k % 100) * 0.01, longitude: -39 - (Math.floor(k / 100) % 50) * 0.01 });
  }
  return montarZipDeLocalidades({ comuns: [...MUNICIPIOS_COMUNS_DE_TESTE, ...gerados] });
}

/**
 * Monta o ZIP de teste. `ajustar(linhas)` recebe a lista de registros ({ ...campos, _ponto: [lon, lat] }) e pode
 * alterar, remover ou acrescentar registros para simular defeitos.
 */
export function montarZipDeLocalidades({ ajustar, comuns = MUNICIPIOS_COMUNS_DE_TESTE, cpg = 'UTF-8' } = {}) {
  const base = (m, subcategoria, nomeLocalidade = m.nome) => ({
    CD_UF: m.codigoIbge.slice(0, 2), NM_UF: m.uf, SIGLA_UF: m.uf, CD_MUN: m.codigoIbge, NM_MUN: m.nome, CT_LOCALID: 'Cidade',
    SCT_LOCALI: subcategoria, CD_LOCALID: m.codigoIbge, NM_LOCALID: nomeLocalidade,
    LAT_LOCALI: m.latitude.toFixed(4), LONG_LOCAL: m.longitude.toFixed(4), _ponto: [m.longitude, m.latitude],
  });
  let linhas = [];
  for (const [uf, c] of Object.entries(CAPITAIS_ESTADUAIS)) {
    const [latitude, longitude] = COORDENADAS_DAS_CAPITAIS[uf];
    const m = { codigoIbge: c.codigoIbge, nome: c.nome, uf, latitude, longitude };
    linhas.push(base(m, 'Capital Estadual'), base(m, 'Sede Municipal'));
  }
  linhas.push({ ...base({ codigoIbge: '5300108', nome: 'Brasília', uf: 'DF', latitude: -15.7843, longitude: -47.9081 }, 'Capital Federal') });
  for (const m of comuns) linhas.push(base(m, 'Sede Municipal', m.nome));
  // ruido: outras localidades (nao devem ser confundidas com sedes)
  linhas.push({ ...base({ codigoIbge: '2313302', nome: 'Tauá', uf: 'CE', latitude: -6.1, longitude: -40.4 }, ''), CT_LOCALID: 'Povoado', CD_LOCALID: '231330200001', NM_LOCALID: 'Povoado de Teste' });
  linhas.push({ ...base({ codigoIbge: '2312908', nome: 'Sobral', uf: 'CE', latitude: -3.7, longitude: -40.4 }, ''), CT_LOCALID: 'Vila', SCT_LOCALI: '', CD_LOCALID: '231290800002', NM_LOCALID: 'Vila de Teste' });
  if (ajustar) linhas = ajustar(linhas) ?? linhas;
  return construirZip([
    ['BR_localidades_2022.shp', construirShp(linhas.map((l) => l._ponto))],
    ['BR_localidades_2022.dbf', construirDbf(linhas)],
    ['BR_localidades_2022.cpg', Buffer.from(cpg)],
    ['BR_localidades_2022.prj', Buffer.from('GEOGCS["GCS_SIRGAS_2000"]')],
  ]);
}
