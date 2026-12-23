// Gera src/connectors/localidades-ibge/tabela-2022.js (coordenadas das sedes e capitais). NAO usa rede:
//   node exemplos/gerar-tabela-localidades.js <Localidades_Brasil_shp.zip baixado a mao do IBGE>
// Tambem aceita o localidades-ibge-2022.json que versoes antigas do aplicativo guardavam em cache/.
import { createHash } from 'node:crypto';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { extrairSedesECapitais } from '../src/connectors/localidades-ibge/localidades.js';

const origem = process.argv[2];
if (!origem) {
  console.error('Uso: node exemplos/gerar-tabela-localidades.js <arquivo .zip do IBGE ou cache .json antigo>');
  process.exit(1);
}

const bytes = await readFile(origem);
let dados;
if (origem.toLowerCase().endsWith('.json')) {
  dados = JSON.parse(bytes);
} else {
  const { mtime } = await stat(origem);
  dados = {
    ...extrairSedesECapitais(bytes),
    fonte: {
      nome: 'IBGE - Localidades do Brasil 2022 (Censo Demográfico 2022)',
      url: 'https://geoftp.ibge.gov.br/organizacao_do_territorio/estrutura_territorial/localidades/Localidades_do_Brasil/2022/Localidades_Brasil_shp.zip',
      datum: 'SIRGAS 2000 (EPSG:4674)',
      baixadoEm: mtime.toISOString(),
      ultimaModificacaoHttp: null,
      sha256DoZip: createHash('sha256').update(bytes).digest('hex'),
      tamanhoDoZipEmBytes: bytes.length,
    },
  };
}

const { nome, url, datum, baixadoEm, ultimaModificacaoHttp, sha256DoZip, tamanhoDoZipEmBytes } = dados.fonte;
const proveniencia = { nome, url, datum, baixadoEm, ultimaModificacaoHttp, sha256DoZip, tamanhoDoZipEmBytes };
const linha = (p) => [p.nome, p.uf, p.latitude, p.longitude];
const bloco = (nomeDaConstante, pontos) => [
  `export const ${nomeDaConstante} = {`,
  ...Object.keys(pontos).sort().map((k) => `  '${k}': ${JSON.stringify(pontos[k])},`),
  '};',
].join('\n');
const sedes = Object.fromEntries(Object.entries(dados.sedes).map(([codigo, p]) => [codigo, linha(p)]));
const capitais = Object.fromEntries(Object.entries(dados.capitais).map(([uf, p]) => [uf, [p.codigoIbge, ...linha(p)]]));

await writeFile(new URL('../src/connectors/localidades-ibge/tabela-2022.js', import.meta.url), [
  '// TABELA GERADA por exemplos/gerar-tabela-localidades.js. NAO EDITAR A MAO.',
  '// Dado publico de referencia do IBGE (Censo 2022). Nao contem resultado de consulta nenhuma.',
  `export const PROVENIENCIA = Object.freeze(${JSON.stringify(proveniencia, null, 2)});`,
  '',
  '// codigo IBGE de 7 digitos: [nome, UF, latitude, longitude] da sede municipal',
  bloco('SEDES', sedes),
  '',
  '// UF: [codigo IBGE, nome, UF, latitude, longitude] da capital estadual',
  bloco('CAPITAIS', capitais),
  '',
  `export const CAPITAL_FEDERAL = ${JSON.stringify(dados.capitalFederal)};`,
  '',
].join('\n'));
console.log(`Tabela gravada: ${Object.keys(sedes).length} sedes e ${Object.keys(capitais).length} capitais estaduais.`);
