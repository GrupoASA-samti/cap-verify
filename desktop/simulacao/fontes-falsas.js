/**
 * PROTOTIPO (etapa 3): respostas FICTICIAS para as fontes que o app consulta. Nada aqui e dado real: o municipio, o codigo
 * (2399999 nao existe no IBGE), os valores e os arquivos sao inventados para o ensaio.
 *
 * `responderSimulado(url, metodo)` devolve { status, cabecalhos, corpo } para as URLs previstas e `null` para QUALQUER outra
 * (o chamador deve recusar). Os formatos sao os que os conectores reais esperam; os conectores nao sao alterados.
 */

export const MUNICIPIO_FICTICIO = Object.freeze({ codigoIbge: '2399999', nome: 'Município Fictício de Teste', uf: 'CE', ufNome: 'Ceará' });
export const TOTAL_DE_MUNICIPIOS_FICTICIOS = 5100; // a lista precisa passar do minimo que o app exige (5.000)

const IBGE = 'https://servicodados.ibge.gov.br';
const SICONFI = 'https://apidatalake.tesouro.gov.br/ords/siconfi/tt/rgf';
const TESOURO = 'https://www.tesourotransparente.gov.br';
const DATASET_CAPAG = '9ff93162-409e-48b5-91d9-cf645a47fdfc';
const DATASET_CAUC = '72b5f371-0c35-4613-8076-c99c821a6410';
export const URL_DA_PLANILHA = `${TESOURO}/ckan/dataset/${DATASET_CAPAG}/resource/ficticio/download/capag-ficticia.xlsx`;
export const URL_DO_CSV = `${TESOURO}/ckan/dataset/${DATASET_CAUC}/resource/ficticio/download/cauc-ficticio.csv`;

const json = (corpo) => ({ status: 200, cabecalhos: { 'content-type': 'application/json' }, corpo: JSON.stringify(corpo) });

function municipioNoFormatoDoIbge(id, nome, sigla, ufNome) {
  return { id, nome, 'regiao-imediata': { 'regiao-intermediaria': { UF: { sigla, nome: ufNome } } } };
}

function listaDeMunicipios() {
  const m = MUNICIPIO_FICTICIO;
  const lista = [municipioNoFormatoDoIbge(Number(m.codigoIbge), m.nome, m.uf, m.ufNome)];
  for (let i = 1; i < TOTAL_DE_MUNICIPIOS_FICTICIOS; i += 1) {
    lista.push(municipioNoFormatoDoIbge(9900000 + i, `Cidade de Exemplo ${i}`, 'ZZ', 'Unidade Fictícia'));
  }
  return lista;
}

function linhasDoRgf(parametros) {
  const periodo = parametros.get('nr_periodo');
  const tipo = parametros.get('in_periodicidade') === 'S' ? 'Semestre' : 'Quadrimestre';
  const coluna = `Até o ${periodo}º ${tipo}`;
  if (parametros.get('no_anexo') === 'RGF-Anexo 01') {
    return [{ conta: 'DESPESA TOTAL COM PESSOAL - DTP (fictícia)', coluna: '% sobre a RCL Ajustada', valor: 41.5 }];
  }
  return [
    { conta: 'DÍVIDA CONSOLIDADA LÍQUIDA (DCL) (III) (fictícia)', coluna, valor: -1000 },
    { conta: 'RECEITA CORRENTE LÍQUIDA - RCL (IV) (fictícia)', coluna, valor: 100000 },
    { conta: '% da DCL sobre a RCL AJUSTADA (III/VI) (fictício)', coluna, valor: -1.1 },
  ];
}

const recursosDoCapag = () => ({
  success: true,
  result: {
    resources: [{
      id: 'ficticio', name: 'CAPAG Municípios (FICTÍCIO) 01/09/2026', description: 'Dados fictícios. Ano-base 2025.',
      format: 'XLSX', url: URL_DA_PLANILHA, last_modified: '2026-09-01T00:00:00',
    }],
  },
});
const recursosDoCauc = () => ({
  success: true,
  result: {
    resources: [{
      id: 'ficticio', name: 'Relatório da situação dos municípios no CAUC (FICTÍCIO)', format: 'CSV', url: URL_DO_CSV,
      last_modified: '2026-12-01T00:00:00',
    }],
  },
});

function csvDoCauc() {
  const m = MUNICIPIO_FICTICIO;
  return [
    '"Data da Pesquisa: 01/12/2026"',
    '"Tipo de Ente: Municípios"',
    '"Abrangência: CNPJ principal dos Entes Federados (FICTÍCIO)"',
    '"UF";"Nome do Ente Federado";"Código IBGE";"Código SIAFI";"Região";"População";"Fonte";"1.1";"1.2";"1.3"',
    `"${m.uf}";"${m.nome}";"${m.codigoIbge}";"9999";"NE";"12345";;"30/12/27";"!";"Desabilitado"`,
    '"Código do Itens";"Exigência"',
    '"1.1";"Requisito fictício"',
  ].join('\r\n');
}

let planilha = null;
async function planilhaDoCapag() {
  if (!planilha) {
    const { default: escrever } = await import('write-excel-file/node');
    const m = MUNICIPIO_FICTICIO;
    const linha = (valores) => valores.map((value) => ({ value, type: String }));
    planilha = await escrever([{
      sheet: 'Prévia da CAPAG',
      data: [linha(['Código Município Completo', 'Nome_Município', 'UF', 'CAPAG']), linha([m.codigoIbge, m.nome, m.uf, 'B'])],
    }]).toBuffer();
  }
  return planilha;
}

/**
 * @param {URL} url
 * @param {string} metodo
 * @returns {Promise<{status:number, cabecalhos:object, corpo:string|Buffer}|null>} null = chamada NAO simulada
 */
export async function responderSimulado(url, metodo) {
  if (metodo !== 'GET' || url.username || url.password || url.port) return null;
  const caminho = `${url.origin}${decodeURIComponent(url.pathname)}`;
  const codigo = MUNICIPIO_FICTICIO.codigoIbge;

  if (caminho === `${IBGE}/api/v1/localidades/municipios`) return json(listaDeMunicipios());
  if (caminho === `${IBGE}/api/v1/localidades/municipios/${codigo}`) {
    return json(municipioNoFormatoDoIbge(Number(codigo), MUNICIPIO_FICTICIO.nome, MUNICIPIO_FICTICIO.uf, MUNICIPIO_FICTICIO.ufNome));
  }
  if (caminho === `${IBGE}/api/v3/agregados/6579/periodos`) return json([{ id: '2026' }]);
  if (caminho === `${IBGE}/api/v3/agregados/6579/periodos/2026/variaveis/allxp` && url.searchParams.get('localidades') === `N6[${codigo}]`) {
    return json([{ resultados: [{ series: [{ serie: { 2026: '12345' } }] }] }]);
  }
  if (caminho === `${IBGE}/api/v1/pesquisas/21/periodos/2025/indicadores/165612|28144/resultados/${codigo.slice(0, 6)}`) {
    const componente = (id, valor) => ({ id, res: [{ localidade: codigo.slice(0, 6), res: { 2025: valor } }] });
    return json([componente(28144, '1000000'), componente(165612, '800000')]);
  }
  if (caminho === SICONFI && url.searchParams.get('id_ente') === codigo) return json({ items: linhasDoRgf(url.searchParams) });
  if (caminho === `${TESOURO}/ckan/api/3/action/package_show`) {
    if (url.searchParams.get('id') === DATASET_CAPAG) return json(recursosDoCapag());
    if (url.searchParams.get('id') === DATASET_CAUC) return json(recursosDoCauc());
    return null;
  }
  if (url.href === URL_DA_PLANILHA) {
    return { status: 200, cabecalhos: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }, corpo: await planilhaDoCapag() };
  }
  // Transferegov (registro de irregularidade): o ensaio simula a tela FORA DO AR. O app mostra a falha, sem dado inventado.
  if (url.origin === 'https://discricionarias.transferegov.sistema.gov.br') return { status: 503, cabecalhos: {}, corpo: 'indisponível (ensaio)' };
  if (url.href === URL_DO_CSV) return { status: 200, cabecalhos: { 'content-type': 'text/csv' }, corpo: Buffer.from(csvDoCauc(), 'latin1') };
  return null;
}
