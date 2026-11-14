// Testes do conector das coordenadas do IBGE (Localidades do Brasil 2022): ZIP, shapefile, extracao de sedes e
// capitais, travas de contagem e cache. Tudo com dados de TESTE em memoria; nenhuma rede.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { crc32, lerEntradasDoZip, ErroDeZip } from '../../src/connectors/localidades-ibge/zip.js';
import { lerPontos, lerDbf, ErroDeShapefile } from '../../src/connectors/localidades-ibge/shapefile.js';
import { extrairSedesECapitais, ErroDeLocalidades, CONTAGENS_ESPERADAS } from '../../src/connectors/localidades-ibge/localidades.js';
import {
  obterLocalidades, limparCacheDeMemoria, distanciaEmLinhaRetaEmMetros, URL_DO_ARQUIVO, CAPITAIS_ESTADUAIS, capitalDaUf, ehCapitalEstadual,
} from '../../src/connectors/localidades-ibge/index.js';
import { montarZipDeLocalidades, construirZip, CONTAGENS_DE_TESTE } from './suporte-localidades.js';

const pastas = [];
afterEach(async () => {
  limparCacheDeMemoria();
  for (const p of pastas.splice(0)) await rm(p, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const novaPasta = async () => { const p = await mkdtemp(path.join(tmpdir(), 'localidades-teste-')); pastas.push(p); return p; };
const extrair = (opcoes) => extrairSedesECapitais(montarZipDeLocalidades(opcoes), { contagens: CONTAGENS_DE_TESTE });

// ------------------------------------------------------------------ capitais
test('lista fixa: 26 capitais estaduais, codigos de 7 digitos unicos, sem Brasilia', () => {
  const lista = Object.entries(CAPITAIS_ESTADUAIS);
  assert.equal(lista.length, 26);
  assert.equal(new Set(lista.map(([, c]) => c.codigoIbge)).size, 26);
  for (const [uf, c] of lista) assert.match(c.codigoIbge, /^\d{7}$/, uf);
  assert.equal(capitalDaUf('DF'), null);
  assert.equal(capitalDaUf('CE').nome, 'Fortaleza');
  assert.equal(capitalDaUf('XX'), null);
  assert.equal(capitalDaUf('__proto__'), null);
  assert.equal(ehCapitalEstadual('2304400'), true);
  assert.equal(ehCapitalEstadual('2313302'), false);
  assert.equal(ehCapitalEstadual('5300108'), false, 'Brasilia nao e capital estadual (e a capital federal)');
});

// ----------------------------------------------------------------------- zip
test('crc32 bate com o valor conhecido ("123456789" = CBF43926)', () => {
  assert.equal(crc32(Buffer.from('123456789')).toString(16), 'cbf43926');
  assert.equal(crc32(Buffer.alloc(0)), 0);
});

test('ZIP: le entradas deflate e armazenadas, e confere o CRC', () => {
  const zip = construirZip([['a.txt', Buffer.from('conteudo de teste '.repeat(50)), 8], ['b.bin', Buffer.from([1, 2, 3, 4]), 0]]);
  const e = lerEntradasDoZip(zip, { nomes: ['a.txt', 'b.bin'] });
  assert.equal(e.get('a.txt').toString(), 'conteudo de teste '.repeat(50));
  assert.deepEqual([...e.get('b.bin')], [1, 2, 3, 4]);
});

test('ZIP: arquivo cortado, lixo, entrada ausente, CRC errado e limite de tamanho viram erro', () => {
  const zip = construirZip([['a.txt', Buffer.from('abc'.repeat(100)), 8]]);
  assert.throws(() => lerEntradasDoZip(zip.subarray(0, zip.length - 10), { nomes: ['a.txt'] }), ErroDeZip);
  assert.throws(() => lerEntradasDoZip(Buffer.from('isto nao e um zip'.repeat(5)), { nomes: ['a.txt'] }), ErroDeZip);
  assert.throws(() => lerEntradasDoZip(Buffer.alloc(5), { nomes: ['a.txt'] }), ErroDeZip);
  assert.throws(() => lerEntradasDoZip(zip, { nomes: ['outra.txt'] }), /nao tem a entrada esperada/);
  assert.throws(() => lerEntradasDoZip(zip, { nomes: ['a.txt'], maximoDescompactadoEmBytes: 10 }), /limite permitido/);
  const adulterado = Buffer.from(zip);
  adulterado[30 + 'a.txt'.length + 1] ^= 0xff; // estraga um byte dos dados comprimidos (logo depois do cabecalho local)
  assert.throws(() => lerEntradasDoZip(adulterado, { nomes: ['a.txt'] }), ErroDeZip);
  const crcErrado = Buffer.from(construirZip([['a.txt', Buffer.from('abc'), 0]]));
  crcErrado[crcErrado.indexOf(Buffer.from('abc'))] = 0x58; // altera o dado armazenado sem mexer no CRC
  assert.throws(() => lerEntradasDoZip(crcErrado, { nomes: ['a.txt'] }), /CRC-32/);
});

test('ZIP: criptografia, ZIP64 e metodo desconhecido sao recusados; o nome da entrada nunca vira caminho', () => {
  const zip = Buffer.from(construirZip([['a.txt', Buffer.from('abc'), 0]]));
  const central = zip.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  const criptografado = Buffer.from(zip);
  criptografado.writeUInt16LE(1, central + 8);
  assert.throws(() => lerEntradasDoZip(criptografado, { nomes: ['a.txt'] }), /criptografada/);
  const metodo = Buffer.from(zip);
  metodo.writeUInt16LE(99, central + 10);
  assert.throws(() => lerEntradasDoZip(metodo, { nomes: ['a.txt'] }), /nao suportado/);
  const grande = Buffer.from(zip);
  grande.writeUInt32LE(0xffffffff, central + 24);
  assert.throws(() => lerEntradasDoZip(grande, { nomes: ['a.txt'] }), /ZIP64/);
  // Entrada com nome malicioso so e lida se for pedida por esse nome exato (e nada e gravado em disco).
  const mal = construirZip([['../../fora.txt', Buffer.from('x'), 0]]);
  assert.deepEqual([...lerEntradasDoZip(mal, { nomes: ['../../fora.txt'] }).keys()], ['../../fora.txt']);
});

// ----------------------------------------------------------------- shapefile
test('shapefile: assinatura, tipo de geometria e tamanho sao conferidos', () => {
  const zip = montarZipDeLocalidades();
  const { shp, dbf } = (() => {
    const e = lerEntradasDoZip(zip, { nomes: ['BR_localidades_2022.shp', 'BR_localidades_2022.dbf'] });
    return { shp: e.get('BR_localidades_2022.shp'), dbf: e.get('BR_localidades_2022.dbf') };
  })();
  assert.ok(lerPontos(shp).length > 30);
  const semAssinatura = Buffer.from(shp); semAssinatura.writeInt32BE(1234, 0);
  assert.throws(() => lerPontos(semAssinatura), ErroDeShapefile);
  const poligono = Buffer.from(shp); poligono.writeInt32LE(5, 32);
  assert.throws(() => lerPontos(poligono), /nao suportada/);
  assert.throws(() => lerPontos(shp.subarray(0, shp.length - 28)), /nao confere/);
  assert.throws(() => lerPontos(Buffer.alloc(10)), ErroDeShapefile);
  assert.throws(() => lerDbf(dbf, ['CD_MUN', 'CAMPO_INEXISTENTE']), /ausentes/);
  assert.throws(() => lerDbf(dbf, ['CD_MUN'], { codificacao: 'ISO-8859-1' }), /nao suportada/);
  assert.throws(() => lerDbf(dbf.subarray(0, 200), ['CD_MUN']), ErroDeShapefile);
  const invalido = Buffer.from(dbf);
  const pos = invalido.indexOf(Buffer.from('Fortaleza'));
  invalido[pos] = 0xff; // byte invalido em UTF-8
  assert.throws(() => lerDbf(invalido, ['NM_MUN', 'NM_LOCALID']), /nao e UTF-8/);
});

// ------------------------------------------------------------------ extracao
test('extrai sedes e capitais por CODIGO IBGE, com a coordenada da geometria (6 casas), nao a do .dbf (4 casas)', () => {
  const r = extrair();
  assert.equal(Object.keys(r.sedes).length, CONTAGENS_DE_TESTE.sedes);
  assert.equal(Object.keys(r.capitais).length, 26);
  assert.equal(r.capitalFederal.codigoIbge, '5300108');
  const taua = r.sedes['2313302'];
  assert.deepEqual([taua.nome, taua.uf, taua.latitude, taua.longitude], ['Tauá', 'CE', -6.001725, -40.294825]);
  assert.equal(r.capitais.CE.codigoIbge, '2304400');
  assert.equal(r.capitais.CE.nome, 'Fortaleza');
  // A capital tambem tem a sua "Sede Municipal" (mesma coordenada), como no arquivo real.
  assert.deepEqual([r.sedes['2304400'].latitude, r.sedes['2304400'].longitude], [r.capitais.CE.latitude, r.capitais.CE.longitude]);
  // Outras localidades (povoado, vila) nao entram.
  assert.ok(!Object.values(r.sedes).some((s) => /Povoado|Vila de Teste/.test(s.nome)));
});

test('a associacao e por codigo, nao por nome: "Bom Jesus de Goias" aparece como "Bom Jesus" e continua achada pelo codigo', () => {
  const r = extrair();
  assert.equal(r.sedes['5203500'].nome, 'Bom Jesus');
  assert.equal(r.sedes['5203500'].uf, 'GO');
});

test('Brasilia (Capital Federal) e Fernando de Noronha (sem sede) NAO estao entre as sedes municipais', () => {
  const r = extrair();
  assert.equal(Object.hasOwn(r.sedes, '5300108'), false);
  assert.equal(Object.hasOwn(r.sedes, '2605459'), false);
});

test('contagens inesperadas (arquivo com layout diferente) viram erro, nunca escolha silenciosa', () => {
  assert.throws(() => extrairSedesECapitais(montarZipDeLocalidades(), { contagens: { ...CONTAGENS_DE_TESTE, sedes: 99 } }), /Contagens inesperadas/);
  assert.throws(() => extrairSedesECapitais(montarZipDeLocalidades()), /Contagens inesperadas/, 'com as contagens reais (5.569), o arquivo de teste nao passa');
  assert.equal(CONTAGENS_ESPERADAS.sedes, 5569);
  assert.equal(CONTAGENS_ESPERADAS.capitaisEstaduais, 26);
  assert.equal(CONTAGENS_ESPERADAS.capitaisFederais, 1);
});

test('defeitos nos dados sao recusados com diagnostico', () => {
  const comAjuste = (ajustar) => () => extrair({ ajustar });
  // sede duplicada
  assert.throws(comAjuste((l) => [...l, { ...l.find((x) => x.CD_MUN === '2313302' && x.SCT_LOCALI === 'Sede Municipal') }]), /mais de uma "Sede Municipal"/);
  // capital estadual duplicada
  assert.throws(comAjuste((l) => [...l, { ...l.find((x) => x.SCT_LOCALI === 'Capital Estadual' && x.SIGLA_UF === 'CE') }]), /mais de uma "Capital Estadual"/);
  // codigo com menos de 7 digitos
  assert.throws(comAjuste((l) => l.map((x) => (x.CD_MUN === '2313302' ? { ...x, CD_MUN: '231330' } : x))), /nao tem 7 digitos/);
  // codigo que nao pertence a UF
  assert.throws(comAjuste((l) => l.map((x) => (x.CD_MUN === '2313302' && x.SCT_LOCALI === 'Sede Municipal' ? { ...x, CD_UF: '35' } : x))), /nao pertence a UF/);
  // CD_LOCALID diferente de CD_MUN numa sede
  assert.throws(comAjuste((l) => l.map((x) => (x.CD_MUN === '2313302' && x.SCT_LOCALI === 'Sede Municipal' ? { ...x, CD_LOCALID: '999' } : x))), /CD_LOCALID/);
  // coordenada fora do Brasil (geometria e .dbf coerentes entre si)
  assert.throws(comAjuste((l) => l.map((x) => (x.CD_MUN === '2313302' && x.SCT_LOCALI === 'Sede Municipal' ? { ...x, _ponto: [10, 50], LAT_LOCALI: '50.0000', LONG_LOCAL: '10.0000' } : x))), /fora do Brasil/);
  // geometria diferente da latitude/longitude do .dbf
  assert.throws(comAjuste((l) => l.map((x) => (x.CD_MUN === '2313302' && x.SCT_LOCALI === 'Sede Municipal' ? { ...x, _ponto: [-40.5, -6.5] } : x))), /nao bate/);
  // capital da lista fixa ausente do arquivo
  assert.throws(
    () => extrairSedesECapitais(montarZipDeLocalidades({ ajustar: (l) => l.filter((x) => !(x.SIGLA_UF === 'CE' && x.SCT_LOCALI === 'Capital Estadual')) }), { contagens: { ...CONTAGENS_DE_TESTE, capitaisEstaduais: 25 } }),
    /capital de CE/
  );
  // capital com codigo diferente da lista fixa
  assert.throws(comAjuste((l) => l.map((x) => (x.SCT_LOCALI === 'Capital Estadual' && x.SIGLA_UF === 'CE' ? { ...x, CD_MUN: '2300000', CD_LOCALID: '2300000' } : x))), /difere da lista fixa/);
  // codificacao diferente de UTF-8
  assert.throws(() => extrair({ cpg: 'ISO-8859-1' }), /nao suportada/);
  // .shp com menos pontos que o .dbf
  assert.throws(() => extrair({ ajustar: (l) => l.map((x, i) => (i === 0 ? { ...x, _ponto: null } : x)) }), /sem geometria/);
});

test('registro de ponto vazio no .shp e tratado como "sem geometria" (erro), nao como coordenada zero', () => {
  assert.throws(
    () => extrairSedesECapitais(montarZipDeLocalidades({ ajustar: (l) => l.map((x) => (x.CD_MUN === '2313302' && x.SCT_LOCALI === 'Sede Municipal' ? { ...x, _ponto: [Number.NaN, Number.NaN] } : x)) }), { contagens: CONTAGENS_DE_TESTE }),
    /fora do Brasil/
  );
});

// ---------------------------------------------------------------- distancia
test('distancia em linha reta (so para conferir plausibilidade): Taua-Fortaleza fica entre 250 e 330 km', () => {
  const r = extrair();
  const d = distanciaEmLinhaRetaEmMetros(r.sedes['2313302'], r.capitais.CE) / 1000;
  assert.ok(d > 250 && d < 330, `distancia em linha reta ${d.toFixed(1)} km`);
  assert.equal(distanciaEmLinhaRetaEmMetros(r.capitais.CE, r.capitais.CE), 0);
});

// -------------------------------------------------------------------- cache
function fetchSimulado(zip, { status = 200, falhar = false } = {}) {
  const chamadas = [];
  const f = async (url, opcoes) => {
    chamadas.push({ url, opcoes });
    if (falhar) throw new Error('rede caiu');
    return {
      ok: status === 200, status,
      headers: { get: (n) => ({ 'last-modified': 'Wed, 19 Nov 2025 19:15:00 GMT', 'content-length': String(zip.length) })[n.toLowerCase()] ?? null },
      arrayBuffer: async () => zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.length),
    };
  };
  f.chamadas = chamadas;
  return f;
}

test('obterLocalidades baixa uma vez, guarda so dados do IBGE em cache/ e reaproveita (memoria e disco)', async () => {
  const pasta = await novaPasta();
  const zip = montarZipDeLocalidades();
  const f = fetchSimulado(zip);
  const agora = () => new Date('2026-11-09T12:00:00Z');
  const a = await obterLocalidades({ fetch: f, pastaDoCache: pasta, agora, contagens: CONTAGENS_DE_TESTE });
  assert.equal(f.chamadas.length, 1);
  assert.equal(f.chamadas[0].url, URL_DO_ARQUIVO);
  assert.equal(a.fonte.url, URL_DO_ARQUIVO);
  assert.match(a.fonte.sha256DoZip, /^[0-9a-f]{64}$/);
  assert.equal(a.fonte.tamanhoDoZipEmBytes, zip.length);
  assert.equal(a.fonte.datum, 'SIRGAS 2000 (EPSG:4674)');
  assert.equal(a.fonte.desatualizado, false);
  assert.equal(a.sedes['2313302'].nome, 'Tauá');

  await obterLocalidades({ fetch: f, pastaDoCache: pasta, agora, contagens: CONTAGENS_DE_TESTE });
  assert.equal(f.chamadas.length, 1, 'memoria');
  limparCacheDeMemoria();
  const c = await obterLocalidades({ fetch: f, pastaDoCache: pasta, agora, contagens: CONTAGENS_DE_TESTE });
  assert.equal(f.chamadas.length, 1, 'disco');
  assert.equal(c.sedes['2313302'].latitude, -6.001725);

  assert.deepEqual(await readdir(pasta), ['localidades-ibge-2022.json']);
  const texto = await readFile(path.join(pasta, 'localidades-ibge-2022.json'), 'utf8');
  assert.doesNotMatch(texto, /google|routes|X-Goog|AIza/i, 'o cache do IBGE nao tem nada do Google');
});

test('cache vencido (30 dias) baixa de novo; se o IBGE falhar, usa a copia antiga marcada como desatualizada', async () => {
  const pasta = await novaPasta();
  const zip = montarZipDeLocalidades();
  const f1 = fetchSimulado(zip);
  await obterLocalidades({ fetch: f1, pastaDoCache: pasta, agora: () => new Date('2026-11-09T12:00:00Z'), contagens: CONTAGENS_DE_TESTE });
  limparCacheDeMemoria();
  const depois = () => new Date('2026-12-15T12:00:00Z');
  const f2 = fetchSimulado(zip);
  await obterLocalidades({ fetch: f2, pastaDoCache: pasta, agora: depois, contagens: CONTAGENS_DE_TESTE });
  assert.equal(f2.chamadas.length, 1, 'venceu: baixou de novo');

  limparCacheDeMemoria();
  const muitoDepois = () => new Date('2027-02-20T12:00:00Z');
  const f3 = fetchSimulado(zip, { falhar: true });
  const antiga = await obterLocalidades({ fetch: f3, pastaDoCache: pasta, agora: muitoDepois, contagens: CONTAGENS_DE_TESTE });
  assert.equal(antiga.fonte.desatualizado, true);
  assert.match(antiga.fonte.motivoDesatualizado, /Nao foi possivel baixar/);
  assert.equal(antiga.sedes['2313302'].nome, 'Tauá');
});

test('sem cache e com falha (rede, HTTP 500, ZIP ruim, arquivo grande demais): erro claro, sem coordenada inventada', async () => {
  const zip = montarZipDeLocalidades();
  for (const [descricao, f, padrao] of [
    ['rede', fetchSimulado(zip, { falhar: true }), /Nao foi possivel baixar/],
    ['http 500', fetchSimulado(zip, { status: 500 }), /HTTP 500/],
    ['zip ruim', fetchSimulado(Buffer.from('nao e zip'.repeat(10))), ErroDeZip],
  ]) {
    limparCacheDeMemoria();
    const pasta = await novaPasta();
    await assert.rejects(obterLocalidades({ fetch: f, pastaDoCache: pasta, contagens: CONTAGENS_DE_TESTE }), (e) => (padrao instanceof RegExp ? padrao.test(e.message) : e instanceof padrao || e instanceof ErroDeLocalidades), descricao);
    assert.deepEqual(await readdir(pasta), [], `${descricao}: nada gravado`);
  }
  limparCacheDeMemoria();
  const grande = { ok: true, status: 200, headers: { get: (n) => (n.toLowerCase() === 'content-length' ? String(80 * 1024 * 1024) : null) }, arrayBuffer: async () => new ArrayBuffer(0) };
  await assert.rejects(obterLocalidades({ fetch: async () => grande, pastaDoCache: await novaPasta(), contagens: CONTAGENS_DE_TESTE }), /maior que o limite/);
});

test('cache em disco corrompido ou de formato antigo e ignorado (baixa de novo)', async () => {
  const pasta = await novaPasta();
  await writeFile(path.join(pasta, 'localidades-ibge-2022.json'), '{ corrompido');
  const f = fetchSimulado(montarZipDeLocalidades());
  const r = await obterLocalidades({ fetch: f, pastaDoCache: pasta, contagens: CONTAGENS_DE_TESTE });
  assert.equal(f.chamadas.length, 1);
  assert.equal(r.sedes['2312908'].nome, 'Sobral');
});

test('o conector nao importa outros conectores nem usa o Google', async () => {
  for (const arquivo of ['index.js', 'localidades.js', 'zip.js', 'shapefile.js', 'capitais.js']) {
    const fonte = await readFile(new URL(`../../src/connectors/localidades-ibge/${arquivo}`, import.meta.url), 'utf8');
    assert.doesNotMatch(fonte, /from '\.\.\/(ibge|siconfi|capag|cauc|google-rotas)/, arquivo);
    assert.doesNotMatch(fonte, /googleapis|X-Goog|google-rotas/i, arquivo);
  }
});
