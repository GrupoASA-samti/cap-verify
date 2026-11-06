import { buscarRecursosCaucMunicipios } from './ckan.js';
import {
  decodificarTexto,
  lerCsv,
  localizarTabela,
  lerPreambulo,
  lerDataCauc,
  separarDadosELegenda,
} from './csv.js';
import { ITENS_DO_EXTRATO, SIGNIFICADO_DOS_VALORES, grupoDoItem } from './itens.js';

const FONTE =
  'Tesouro Transparente - CKAN, dataset "CAUC", recurso "Relatorio da situacao dos municipios no CAUC" (CSV)';

// Codigo de UF do IBGE (2 primeiros digitos do codigo do municipio) -> sigla.
const UF_POR_PREFIXO = {
  11: 'RO', 12: 'AC', 13: 'AM', 14: 'RR', 15: 'PA', 16: 'AP', 17: 'TO',
  21: 'MA', 22: 'PI', 23: 'CE', 24: 'RN', 25: 'PB', 26: 'PE', 27: 'AL', 28: 'SE', 29: 'BA',
  31: 'MG', 32: 'ES', 33: 'RJ', 35: 'SP',
  41: 'PR', 42: 'SC', 43: 'RS',
  50: 'MS', 51: 'MT', 52: 'GO', 53: 'DF',
};

function normalizar(texto) {
  return String(texto ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .trim();
}

function codigoComSeteDigitos(valor) {
  const digitos = String(valor ?? '').replace(/\D/g, '');
  return digitos ? digitos.padStart(7, '0') : '';
}

/**
 * Interpreta o valor bruto de UM item do extrato. Nao decide se o ente esta
 * "regular" ou "irregular": so classifica o TIPO de valor, conforme os
 * metadados oficiais (data de validade, "!" ou "Desabilitado"), e devolve o
 * valor original junto.
 */
export function interpretarValorDoItem(valorOriginal, dataDaPesquisaIso) {
  const bruto = String(valorOriginal ?? '').trim();

  if (bruto === '') {
    return { situacao: 'vazio', dataDeValidade: null, validadeJaPassada: null };
  }
  if (bruto === '!') {
    return { situacao: 'sem-comprovacao', dataDeValidade: null, validadeJaPassada: null };
  }
  if (normalizar(bruto) === 'DESABILITADO') {
    return { situacao: 'desabilitado', dataDeValidade: null, validadeJaPassada: null };
  }

  const data = lerDataCauc(bruto);
  if (data) {
    return {
      situacao: 'data-de-validade',
      dataDeValidade: data.iso,
      // Comparacao factual com a data da pesquisa (datas ISO comparam como
      // texto). Nao e interpretacao juridica de regularidade.
      validadeJaPassada: dataDaPesquisaIso ? data.iso < dataDaPesquisaIso : null,
    };
  }

  return { situacao: 'valor-nao-reconhecido', dataDeValidade: null, validadeJaPassada: null };
}

/**
 * Consulta a situacao de um municipio no CAUC (Servico Auxiliar de
 * Informacoes para Transferencias Voluntarias), a partir do conjunto de
 * dados abertos oficial do Tesouro Transparente (CKAN).
 *
 * Mantido ISOLADO de CAPAG, Siconfi, IBGE e Transferegov - nenhum desses
 * conectores e importado aqui, e nada daqui preenche lacunas deles (nem o
 * contrario). A populacao que aparece no CSV do CAUC e devolvida como
 * `populacaoCauc`, so informativa: NAO substitui a populacao do conector
 * IBGE.
 *
 * Cada item do extrato (1.1 ... 5.7) e devolvido com o valor ORIGINAL do CSV
 * e a classificacao do tipo de valor segundo os metadados oficiais. O
 * conector nao calcula "regular/irregular", nao agrega nota nem mistura os
 * itens com outras fontes.
 *
 * @param {string|number} codigoIbge
 * @param {{ nomeEsperado?: string|null, ufEsperada?: string|null }} [opcoes]
 */
export async function buscarSituacaoCauc(codigoIbge, opcoes = {}) {
  const dataColeta = new Date().toISOString();
  const codigo = codigoComSeteDigitos(codigoIbge);

  const indisponivel = (motivo, extra = {}) => ({
    status: 'indisponivel',
    codigoIbge: codigo || null,
    motivo,
    fonte: FONTE,
    dataColeta,
    ...extra,
  });

  if (codigo.length !== 7) {
    return indisponivel(`Codigo IBGE invalido: "${codigoIbge}" (esperado: 7 digitos).`);
  }

  let descoberta;
  try {
    descoberta = await buscarRecursosCaucMunicipios();
  } catch (erro) {
    return indisponivel(`Nao foi possivel descobrir o recurso CAUC no CKAN: ${erro.message}`);
  }

  const { recursoDados, recursoMetadados } = descoberta;
  const origem = {
    nomeDoRecurso: recursoDados.name ?? null,
    dataArquivo: recursoDados.last_modified || recursoDados.created || null,
    formatoRecurso: recursoDados.format ?? null,
    urlRecurso: recursoDados.url ?? null,
    urlMetadados: recursoMetadados?.url ?? null,
  };

  let buffer;
  try {
    const resposta = await fetch(recursoDados.url);
    if (!resposta.ok) {
      return indisponivel(
        `Falha ao baixar o CSV do CAUC (HTTP ${resposta.status}). URL: ${recursoDados.url}`,
        origem
      );
    }
    buffer = Buffer.from(await resposta.arrayBuffer());
  } catch (erro) {
    return indisponivel(`Erro de rede ao baixar o CSV do CAUC: ${erro.message}`, origem);
  }

  const { texto, codificacao } = decodificarTexto(buffer);
  const linhas = lerCsv(texto, ';');
  const tabela = localizarTabela(linhas);

  if (!tabela.ok) {
    return indisponivel(tabela.motivo, {
      ...origem,
      diagnostico: { codificacao, primeirasLinhas: tabela.primeirasLinhas },
    });
  }

  const preambulo = lerPreambulo(tabela.preambulo);
  const { colunas } = tabela;
  const iso = preambulo.dataDaPesquisa?.iso ?? null;

  const itensDoMetadadoAusentesNoCsv = Object.keys(ITENS_DO_EXTRATO).filter(
    (item) => !colunas.itens.some((c) => c.item === item)
  );

  const { dados, outras, codigosDeItemNaLegenda } = separarDadosELegenda(
    tabela.linhasDeDados,
    colunas.codigoIbge
  );

  const diagnosticoBase = {
    codificacao,
    linhaDoCabecalho: tabela.indiceDoCabecalho + 1,
    totalDeLinhasDeDados: dados.length,
    linhasDepoisDoCabecalhoForaDaTabela: outras.length,
    observacaoLinhasForaDaTabela:
      'Linhas sem codigo IBGE de 7 digitos depois do cabecalho (no arquivo real, a legenda "Codigo do Itens / Exigencia"). Nao sao dados de municipios.',
    preambulo: tabela.preambulo,
    colunasNaoReconhecidas: colunas.naoReconhecidas,
    itensDoMetadadoAusentesNoCsv,
    // Itens da legenda sem coluna no CSV. Codigos "pai" (ex.: 3.4, que so
    // agrupa 3.4.1 e 3.4.2) nao contam.
    itensDaLegendaSemColunaNoCsv: codigosDeItemNaLegenda.filter(
      (c) =>
        !colunas.itens.some((i) => i.item === c) &&
        !codigosDeItemNaLegenda.some((outro) => outro.startsWith(`${c}.`))
    ),
  };

  const candidatas = dados.filter(
    (l) => codigoComSeteDigitos(l[colunas.codigoIbge]) === codigo
  );

  if (candidatas.length !== 1) {
    return indisponivel(
      candidatas.length === 0
        ? `Municipio ${codigo} nao encontrado no CSV do CAUC.`
        : `Municipio ${codigo} aparece em ${candidatas.length} linhas do CSV do CAUC; nao escolhi nenhuma.`,
      { ...origem, diagnostico: { ...diagnosticoBase, linhasEncontradas: candidatas.length } }
    );
  }

  const linha = candidatas[0];
  const nome = String(linha[colunas.nome] ?? '').trim();
  const uf = String(linha[colunas.uf] ?? '').trim();
  const ufDoPrefixo = UF_POR_PREFIXO[Number(codigo.slice(0, 2))] ?? null;

  const confirmacao = {
    codigoIbgeConfere: true,
    nomePreenchido: nome !== '',
    ufDoPrefixoDoCodigo: ufDoPrefixo,
    ufCoerenteComOCodigo: ufDoPrefixo !== null && normalizar(uf) === ufDoPrefixo,
    nomeConfereComOEsperado: opcoes.nomeEsperado
      ? normalizar(nome) === normalizar(opcoes.nomeEsperado)
      : null,
    ufConfereComAEsperada: opcoes.ufEsperada ? normalizar(uf) === normalizar(opcoes.ufEsperada) : null,
  };

  const falhas = [];
  if (!confirmacao.nomePreenchido) falhas.push('o nome do ente esta vazio na linha encontrada');
  if (!confirmacao.ufCoerenteComOCodigo) {
    falhas.push(`a UF "${uf}" nao e coerente com o prefixo do codigo (${ufDoPrefixo ?? 'desconhecido'})`);
  }
  if (confirmacao.nomeConfereComOEsperado === false) {
    falhas.push(`o nome "${nome}" difere do esperado "${opcoes.nomeEsperado}"`);
  }
  if (confirmacao.ufConfereComAEsperada === false) {
    falhas.push(`a UF "${uf}" difere da esperada "${opcoes.ufEsperada}"`);
  }
  if (falhas.length > 0) {
    return indisponivel(`Linha do municipio nao confirmada: ${falhas.join('; ')}.`, {
      ...origem,
      diagnostico: { ...diagnosticoBase, municipioNaPlanilha: { codigoIbge: codigo, nome, uf }, confirmacao },
    });
  }

  const itens = colunas.itens.map(({ indice, item }) => {
    const valorOriginal = String(linha[indice] ?? '').trim();
    return {
      item,
      grupo: grupoDoItem(item),
      descricao: ITENS_DO_EXTRATO[item],
      valorOriginal,
      ...interpretarValorDoItem(valorOriginal, iso),
    };
  });

  const contar = (situacao) => itens.filter((i) => i.situacao === situacao).length;

  return {
    status: 'ok',
    codigoIbge: codigo,
    nome,
    uf,
    codigoSiafi: String(linha[colunas.codigoSiafi] ?? '').trim() || null,
    regiao: String(linha[colunas.regiao] ?? '').trim() || null,
    populacaoCauc: String(linha[colunas.populacao] ?? '').trim() || null,
    populacaoCaucObservacao:
      'Populacao informada no proprio CSV do CAUC, so informativa. Nao substitui a populacao estimada do IBGE.',
    fontePopulacaoCauc: String(linha[colunas.fonte] ?? '').trim() || null,
    dataDaPesquisa: preambulo.dataDaPesquisa?.iso ?? null,
    dataDaPesquisaTexto: preambulo.dataDaPesquisaTexto,
    tipoDeEnte: preambulo.tipoDeEnte,
    abrangencia: preambulo.abrangencia,
    significadoDosValores: SIGNIFICADO_DOS_VALORES,
    resumo: {
      totalDeItens: itens.length,
      comDataDeValidade: contar('data-de-validade'),
      semComprovacao: contar('sem-comprovacao'),
      desabilitados: contar('desabilitado'),
      vazios: contar('vazio'),
      valoresNaoReconhecidos: contar('valor-nao-reconhecido'),
    },
    itens,
    ...origem,
    fonte: FONTE,
    dataColeta,
    diagnostico: {
      ...diagnosticoBase,
      municipioNaPlanilha: { codigoIbge: codigo, nome, uf },
      confirmacaoDoMunicipio: confirmacao,
    },
  };
}

export { buscarRecursosCaucMunicipios };
