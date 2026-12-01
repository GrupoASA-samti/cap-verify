/**
 * Leitura da planilha CAPAG Municipios (XLSX) e extracao da
 * classificacao de um municipio especifico, a partir da aba "Previa da
 * CAPAG".
 *
 * Biblioteca: "read-excel-file" (9.x), interface de Node
 * ("read-excel-file/node"). A funcao padrao le TODAS as abas e devolve
 * `[{ sheet, data }]`; cada celula e string, numero, booleano, Date ou
 * null. Aceita Buffer. Nao le .xls legado (lanca InvalidInputError com
 * code "XLS_FILE_NOT_SUPPORTED", tratado em motivoDeErroDeLeitura).
 *
 * REVISAO 4 (ver docs/etapa-04-capag.md): a execucao real mostrou que a
 * aba tem DOIS blocos com a mesma estrutura (codigo, nome, UF, CAPAG em
 * colunas consecutivas): colunas A-D e colunas Y-AB, ambos com "B" para
 * Taua. A versao anterior tratava os dois como candidatos equivalentes e
 * ficava indisponivel. Agora:
 *
 *   - O bloco USADO e o documentado pelos metadados oficiais da aba
 *     "Previa da Capag": coluna A = Codigo Municipio Completo (codigo
 *     IBGE), B = Nome_Municipio, C = UF, D = CAPAG. Ele e reconhecido
 *     pela ESTRUTURA documentada (e a posicao inicial dela, coluna A) e
 *     pelos ROTULOS: antes de usa-lo, os cabecalhos reais das quatro
 *     colunas sao conferidos, um a um, contra os rotulos dos metadados
 *     (sem diferenca de maiusculas, acentos ou pontuacao). O resultado
 *     dessa conferencia vai em diagnostico.confirmacaoDoBlocoDocumentado.
 *   - Se algum rotulo de A-D nao corresponder aos metadados, o resultado
 *     e indisponivel - e NENHUM outro bloco e escolhido automaticamente.
 *   - Outros blocos com a mesma estrutura (como Y-AB) NAO causam
 *     ambiguidade: aparecem em diagnostico.blocosAdicionais, com o valor
 *     do municipio em cada um e se e igual ao do bloco documentado, mas
 *     nao sao usados.
 *
 * CONFIRMACAO DA LINHA DO MUNICIPIO (dentro do bloco documentado):
 *   - codigo IBGE: a linha e a unica cujo codigo (coluna A), tratado como
 *     TEXTO de 7 digitos mesmo que a celula seja numerica, e igual ao
 *     procurado;
 *   - UF: a celula da UF deve ser uma sigla valida e coerente com os dois
 *     primeiros digitos do codigo (codigo de UF do IBGE, ex.: 23 = CE);
 *   - nome: a celula do nome deve estar preenchida e, se o chamador
 *     informar `nomeEsperado` (e/ou `ufEsperada`), deve bater com ele
 *     (sem diferenca de maiusculas, acentos ou pontuacao).
 *   Qualquer falha nessas conferencias vira indisponivel.
 *
 * LOCALIZACAO DO CABECALHO (nenhum numero de linha fixo): a linha e
 * procurada pelo conteudo, nas primeiras MAX_LINHAS_PARA_PROCURAR_CABECALHO
 * linhas - uma linha (ou duas linhas consecutivas combinadas) com rotulo
 * de codigo IBGE e rotulo CAPAG.
 *
 * Observacao sobre letras de coluna: as letras (A, B, ... Y, AB) do
 * diagnostico sao calculadas a partir do indice na matriz devolvida pela
 * biblioteca, supondo que ela comece na coluna A. Isso concorda com o que
 * foi relatado (blocos A-D e Y-AB), mas nao foi verificado de forma
 * independente. A posicao documentada (A-D) e tratada como "as quatro
 * primeiras colunas da tabela".
 *
 * "ANO BASE": este modulo NAO trata ano-base. Ele e lido por index.js da
 * descricao do recurso no CKAN, nunca daqui e nunca do nome do arquivo.
 *
 * Descricao do parser: le o XLSX com "read-excel-file", procura o
 * cabecalho pelo conteudo, confere os rotulos do bloco documentado (A-D),
 * localiza a unica linha do municipio por codigo IBGE e devolve a
 * classificacao CAPAG com um diagnostico. O estado de validacao (o que foi
 * executado e quando) fica em docs/etapa-04-capag.md, nao neste comentario.
 */

import readExcelFile from 'read-excel-file/node';
import { buscarNaOrigemOficial } from './origem-oficial.js';

const MAX_LINHAS_PARA_PROCURAR_CABECALHO = 60;
const MAX_PALAVRAS_EM_ROTULO = 8;
const MAX_ROTULOS_NO_DIAGNOSTICO = 60;
const LINHAS_NA_AMOSTRA = 12;
const COLUNAS_NA_AMOSTRA = 16;
const TAMANHO_MAXIMO_DO_TEXTO_NA_AMOSTRA = 60;
const VALORES_ESPERADOS_DE_CLASSIFICACAO = new Set(['A', 'B', 'C', 'D', 'N D']);

// Bloco documentado pelos metadados oficiais da aba "Previa da Capag":
// colunas A a D, nesta ordem. So ele e usado; outros blocos com a mesma
// estrutura (ex.: Y a AB) sao apenas listados no diagnostico.
const INDICE_INICIAL_DO_BLOCO_DOCUMENTADO = 0; // coluna A
const BLOCO_DOCUMENTADO = [
  { papel: 'codigo', rotuloNosMetadados: 'Código Município Completo', normalizado: 'CODIGO MUNICIPIO COMPLETO' },
  { papel: 'nome', rotuloNosMetadados: 'Nome_Município', normalizado: 'NOME MUNICIPIO' },
  { papel: 'uf', rotuloNosMetadados: 'UF', normalizado: 'UF' },
  { papel: 'capag', rotuloNosMetadados: 'CAPAG', normalizado: 'CAPAG' },
];

// Codigo de UF do IBGE (dois primeiros digitos do codigo municipal) -> sigla.
const SIGLA_POR_CODIGO_DE_UF = {
  11: 'RO', 12: 'AC', 13: 'AM', 14: 'RR', 15: 'PA', 16: 'AP', 17: 'TO',
  21: 'MA', 22: 'PI', 23: 'CE', 24: 'RN', 25: 'PB', 26: 'PE', 27: 'AL', 28: 'SE', 29: 'BA',
  31: 'MG', 32: 'ES', 33: 'RJ', 35: 'SP',
  41: 'PR', 42: 'SC', 43: 'RS',
  50: 'MS', 51: 'MT', 52: 'GO', 53: 'DF',
};
const SIGLAS_VALIDAS = new Set(Object.values(SIGLA_POR_CODIGO_DE_UF));

/** Maiusculas, sem acento, so letras/numeros separados por um espaco. */
function normalizarRotulo(valor) {
  if (valor === null || valor === undefined) return '';
  return String(valor)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

function textoDaCelula(valor) {
  if (valor === null || valor === undefined) return '';
  return String(valor).trim();
}

/**
 * Converte o valor de uma celula de codigo IBGE para texto de 7
 * digitos, preservando zero a esquerda caso exista (defensivo - nenhum
 * codigo municipal valido comeca com zero). Numero: arredonda e completa
 * com zeros a esquerda. Texto puramente numerico: completa a esquerda.
 * Qualquer outra coisa: null.
 */
function normalizarCodigoIbge(valor) {
  if (valor === null || valor === undefined) return null;
  if (typeof valor === 'number') {
    if (!Number.isFinite(valor)) return null;
    return String(Math.round(valor)).padStart(7, '0');
  }
  if (typeof valor === 'string') {
    const texto = valor.trim();
    if (/^\d+$/.test(texto)) return texto.padStart(7, '0');
  }
  return null;
}

function letraDaColuna(indice) {
  let n = indice + 1;
  let letras = '';
  while (n > 0) {
    const resto = (n - 1) % 26;
    letras = String.fromCharCode(65 + resto) + letras;
    n = Math.floor((n - 1) / 26);
  }
  return letras;
}

function abreviarTexto(texto) {
  return texto.length > TAMANHO_MAXIMO_DO_TEXTO_NA_AMOSTRA
    ? `${texto.slice(0, TAMANHO_MAXIMO_DO_TEXTO_NA_AMOSTRA)}...`
    : texto;
}

function abreviarCelula(valor) {
  if (valor === null || valor === undefined) return null;
  if (typeof valor === 'number' || typeof valor === 'boolean') return valor;
  return abreviarTexto(String(valor));
}

function amostraDeLinhas(linhas) {
  return linhas
    .slice(0, LINHAS_NA_AMOSTRA)
    .map((linha) => (linha ?? []).slice(0, COLUNAS_NA_AMOSTRA).map(abreviarCelula));
}

/** Lista compacta "A: rotulo" das celulas preenchidas da linha de cabecalho. */
function rotulosDaLinhaDeCabecalho(celulas) {
  const lista = [];
  celulas.forEach((celula, indice) => {
    const texto = textoDaCelula(celula);
    if (texto) lista.push(`${letraDaColuna(indice)}: ${abreviarTexto(texto)}`);
  });
  return lista.slice(0, MAX_ROTULOS_NO_DIAGNOSTICO);
}

function ehRotuloDeCodigoIbge(palavras) {
  const temCodigo = palavras.includes('CODIGO') || palavras.includes('COD');
  const temMunicipioOuIbge =
    palavras.includes('MUNICIPIO') || palavras.includes('IBGE') || palavras.includes('MUN');
  return temCodigo && temMunicipioOuIbge;
}

/**
 * Separa as celulas de uma linha em candidatas a rotulo de codigo IBGE
 * e a rotulo CAPAG (exato ou iniciado em CAPAG). Usado para localizar a
 * linha de cabecalho.
 */
function classificarCelulasDaLinha(linha) {
  const codigoIbge = [];
  const capagExatos = [];
  const capagPorPrefixo = [];

  (linha ?? []).forEach((celula, indice) => {
    const rotulo = normalizarRotulo(celula);
    if (!rotulo) return;
    const palavras = rotulo.split(' ');
    if (palavras.length > MAX_PALAVRAS_EM_ROTULO) return;

    const candidata = { indice, letra: letraDaColuna(indice), rotulo: textoDaCelula(celula) };

    if (ehRotuloDeCodigoIbge(palavras)) codigoIbge.push(candidata);

    if (rotulo === 'CAPAG') {
      capagExatos.push(candidata);
    } else if (palavras[0] === 'CAPAG' && !palavras.includes('ANTES')) {
      capagPorPrefixo.push(candidata);
    }
  });

  return { codigoIbge, capagExatos, capagPorPrefixo };
}

function combinarLinhas(linhaA, linhaB) {
  const tamanho = Math.max(linhaA.length, linhaB.length);
  const combinada = [];
  for (let i = 0; i < tamanho; i += 1) {
    combinada.push([textoDaCelula(linhaA[i]), textoDaCelula(linhaB[i])].filter(Boolean).join(' '));
  }
  return combinada;
}

/**
 * Procura a linha de cabecalho pelo CONTEUDO, nunca pela posicao.
 * Ordem de tentativas: (1) linha unica com codigo IBGE + CAPAG exato;
 * (2) linha unica com codigo IBGE + CAPAG exato ou iniciado em CAPAG;
 * (3) e (4) os mesmos testes sobre duas linhas consecutivas combinadas.
 * Devolve tambem as celulas do cabecalho (a linha, ou a combinacao).
 */
function localizarCabecalho(linhas) {
  const limite = Math.min(linhas.length, MAX_LINHAS_PARA_PROCURAR_CABECALHO);
  const tentativas = [
    { emDuasLinhas: false, aceita: (c) => c.codigoIbge.length > 0 && c.capagExatos.length > 0 },
    {
      emDuasLinhas: false,
      aceita: (c) =>
        c.codigoIbge.length > 0 && c.capagExatos.length + c.capagPorPrefixo.length > 0,
    },
    { emDuasLinhas: true, aceita: (c) => c.codigoIbge.length > 0 && c.capagExatos.length > 0 },
    {
      emDuasLinhas: true,
      aceita: (c) =>
        c.codigoIbge.length > 0 && c.capagExatos.length + c.capagPorPrefixo.length > 0,
    },
  ];

  for (const tentativa of tentativas) {
    for (let i = 0; i < limite; i += 1) {
      const linhaAtual = linhas[i] ?? [];
      let celulas = linhaAtual;
      if (tentativa.emDuasLinhas) {
        if (!linhas[i + 1]) continue;
        celulas = combinarLinhas(linhaAtual, linhas[i + 1] ?? []);
      }
      const classificacao = classificarCelulasDaLinha(celulas);
      if (tentativa.aceita(classificacao)) {
        return {
          indiceDaLinha: i,
          emDuasLinhas: tentativa.emDuasLinhas,
          celulas,
          classificacao,
          indiceInicioDosDados: i + (tentativa.emDuasLinhas ? 2 : 1),
        };
      }
    }
  }
  return null;
}

/**
 * Confere, um a um, os cabecalhos reais das quatro colunas do bloco
 * documentado pelos metadados (A a D) contra os rotulos dos metadados:
 * "Codigo Municipio Completo", "Nome_Municipio", "UF" e "CAPAG". A
 * comparacao ignora maiusculas, acentos e pontuacao, mas exige o mesmo
 * texto - nao basta "parecer".
 */
function confirmarBlocoDocumentado(celulasDoCabecalho) {
  const colunas = BLOCO_DOCUMENTADO.map((esperado, deslocamento) => {
    const indice = INDICE_INICIAL_DO_BLOCO_DOCUMENTADO + deslocamento;
    const rotuloEncontrado = textoDaCelula(celulasDoCabecalho[indice]);
    return {
      papel: esperado.papel,
      indice,
      letra: letraDaColuna(indice),
      rotuloEncontrado,
      rotuloNosMetadados: esperado.rotuloNosMetadados,
      confere: normalizarRotulo(rotuloEncontrado) === esperado.normalizado,
    };
  });
  return { colunas, todosConferem: colunas.every((coluna) => coluna.confere) };
}

/**
 * Reconhece, na linha de cabecalho, TODOS os blocos com a estrutura
 * documentada nos metadados: quatro colunas consecutivas cujos rotulos
 * sao, em ordem, codigo IBGE, nome ("NOME"), "UF" e "CAPAG" exato, onde
 * quer que estejam. Serve para listar os blocos adicionais no
 * diagnostico; nenhum deles e usado.
 */
function localizarBlocosComEstruturaDocumentada(celulasDoCabecalho) {
  const rotulos = celulasDoCabecalho.map((celula) => normalizarRotulo(celula));
  const blocos = [];

  for (let c = 0; c + 3 < rotulos.length; c += 1) {
    if (!rotulos[c]) continue;
    const palavrasDoCodigo = rotulos[c].split(' ');
    if (palavrasDoCodigo.length > MAX_PALAVRAS_EM_ROTULO) continue;

    const ehCodigo = ehRotuloDeCodigoIbge(palavrasDoCodigo);
    const ehNome = rotulos[c + 1].split(' ').includes('NOME');
    const ehUf = rotulos[c + 2] === 'UF';
    const ehCapag = rotulos[c + 3] === 'CAPAG';

    if (ehCodigo && ehNome && ehUf && ehCapag) {
      blocos.push({ indiceCodigo: c, indiceNome: c + 1, indiceUf: c + 2, indiceCapag: c + 3 });
    }
  }

  return blocos;
}

function descreverBloco(bloco, celulasDoCabecalho) {
  const coluna = (indice) => ({
    indice,
    letra: letraDaColuna(indice),
    rotulo: textoDaCelula(celulasDoCabecalho[indice]),
  });
  return {
    codigo: coluna(bloco.indiceCodigo),
    nome: coluna(bloco.indiceNome),
    uf: coluna(bloco.indiceUf),
    capag: coluna(bloco.indiceCapag),
  };
}

/** Indices (na matriz inteira) das linhas de dados cujo codigo, na coluna dada, e o procurado. */
function encontrarLinhasDoCodigo(linhas, indiceInicioDosDados, indiceDaColunaDeCodigo, codigoProcurado) {
  const encontradas = [];
  for (let i = indiceInicioDosDados; i < linhas.length; i += 1) {
    if (normalizarCodigoIbge(linhas[i]?.[indiceDaColunaDeCodigo]) === codigoProcurado) {
      encontradas.push(i);
    }
  }
  return encontradas;
}

function motivoDeErroDeLeitura(erro) {
  if (erro?.code === 'XLS_FILE_NOT_SUPPORTED') {
    return (
      'O arquivo baixado e um .xls legado (formato binario), que a biblioteca read-excel-file ' +
      'nao le. Seria preciso um recurso .xlsx no dataset (ou salvar o arquivo como .xlsx). ' +
      'Nenhum recurso mais antigo foi usado no lugar.'
    );
  }
  const codigo = erro?.code ? ` (${erro.code})` : '';
  return `Falha ao ler a planilha com read-excel-file: ${erro?.name ?? 'Error'}${codigo}: ${erro?.message ?? erro}`;
}

/**
 * Baixa a planilha CAPAG de uma URL de recurso CKAN e a le com a biblioteca
 * (todas as abas). E a parte PESADA (download do arquivo nacional + leitura
 * do XLSX), separada para poder ser feita UMA vez e reaproveitada por varios
 * municipios (ver `opcoes.planilha` em extrairClassificacaoCapag).
 *
 * Devolve `{ ok: true, abas }` ou `{ ok: false, motivo }` (arquivo que a
 * biblioteca nao le). So LANCA erro se o download falhar (rede ou HTTP).
 * O resultado nao deve ser alterado por quem o recebe: ele pode ser
 * compartilhado entre consultas.
 *
 * @param {string} urlRecurso
 * @returns {Promise<{ ok: true, abas: Array<{ sheet: string, data: any[][] }> } | { ok: false, motivo: string }>}
 */
export async function lerPlanilhaCapag(urlRecurso) {
  // A URL vem dos metadados do CKAN: so e baixada se for da origem oficial (e os redirecionamentos tambem).
  const resposta = await buscarNaOrigemOficial(urlRecurso);

  if (!resposta.ok) {
    throw new Error(
      `Falha ao baixar a planilha CAPAG em ${urlRecurso} (HTTP ${resposta.status}).`
    );
  }

  const arquivo = Buffer.from(await resposta.arrayBuffer());

  try {
    return { ok: true, abas: await readExcelFile(arquivo) };
  } catch (erro) {
    return { ok: false, motivo: motivoDeErroDeLeitura(erro) };
  }
}

/**
 * Baixa a planilha CAPAG de uma URL de recurso CKAN e extrai a
 * classificacao do municipio pedido, na aba "Previa da CAPAG".
 *
 * Retorna sempre `{ status, classificacaoCapag?, motivo?, diagnostico }`.
 * Nunca escolhe aba, linha de cabecalho, bloco ou linha de municipio por
 * suposicao: se o bloco documentado (A-D) nao corresponder aos metadados,
 * ou qualquer conferencia falhar, o status e "indisponivel" com o motivo
 * e o diagnostico - e nenhum outro bloco e usado no lugar.
 *
 * Se `opcoes.planilha` (resultado de lerPlanilhaCapag) for informado, o
 * arquivo NAO e baixado nem lido de novo; o restante do processamento e
 * identico. Sem ele, o comportamento e o de sempre.
 *
 * @param {string} urlRecurso
 * @param {string|number} codigoIbge
 * @param {{ nomeEsperado?: string|null, ufEsperada?: string|null, planilha?: object }} [opcoes]
 *   Conferencias opcionais da linha do municipio (nome e UF esperados) e,
 *   opcionalmente, a planilha ja lida.
 */
export async function extrairClassificacaoCapag(urlRecurso, codigoIbge, opcoes = {}) {
  const nomeEsperado = opcoes?.nomeEsperado ?? null;
  const ufEsperada = opcoes?.ufEsperada ?? null;

  const planilha = opcoes?.planilha ?? (await lerPlanilhaCapag(urlRecurso));

  const diagnostico = {
    abasNoArquivo: [],
    abaUsada: null,
    linhasNaAba: null,
    linhaCabecalhoProvavel: null,
    cabecalhoEmDuasLinhas: false,
    cabecalhoReconhecido: [],
    confirmacaoDoBlocoDocumentado: null,
    blocoDosMetadados: null,
    rotulosReconhecidos: { codigoIbge: null, nome: null, uf: null, capag: null },
    municipioEncontrado: false,
    linhaDoMunicipio: null,
    municipioNaPlanilha: null,
    confirmacaoDoMunicipio: null,
  };

  const indisponivel = (motivo, linhasParaAmostra) => ({
    status: 'indisponivel',
    motivo,
    diagnostico: linhasParaAmostra
      ? { ...diagnostico, primeirasLinhas: amostraDeLinhas(linhasParaAmostra) }
      : diagnostico,
  });

  if (!planilha.ok) {
    return indisponivel(planilha.motivo, null);
  }
  const abas = planilha.abas;

  diagnostico.abasNoArquivo = abas.map((aba) => aba.sheet);

  // --- aba "Previa da CAPAG" ---

  const abasCandidatas = abas.filter((aba) => {
    const palavras = normalizarRotulo(aba.sheet).split(' ');
    return palavras.includes('PREVIA') && palavras.includes('CAPAG');
  });

  if (abasCandidatas.length !== 1) {
    return indisponivel(
      abasCandidatas.length === 0
        ? `Nenhuma aba "Previa da CAPAG" foi encontrada. Abas no arquivo: ${JSON.stringify(diagnostico.abasNoArquivo)}.`
        : `Mais de uma aba parece ser a "Previa da CAPAG" (${JSON.stringify(abasCandidatas.map((a) => a.sheet))}); ambiguo demais para escolher.`,
      null
    );
  }

  const aba = abasCandidatas[0];
  const linhas = Array.isArray(aba.data) ? aba.data : [];
  diagnostico.abaUsada = aba.sheet;
  diagnostico.linhasNaAba = linhas.length;

  if (linhas.length === 0) {
    return indisponivel(`A aba "${aba.sheet}" esta vazia.`, null);
  }

  // --- linha de cabecalho, localizada pelo conteudo ---

  const cabecalho = localizarCabecalho(linhas);

  if (!cabecalho) {
    return indisponivel(
      `Nao foi possivel localizar a linha de cabecalho da aba "${aba.sheet}" nas primeiras ` +
        `${Math.min(linhas.length, MAX_LINHAS_PARA_PROCURAR_CABECALHO)} linhas: procurei uma linha ` +
        '(ou duas linhas consecutivas combinadas) com um rotulo de codigo IBGE (ex.: "Codigo ' +
        'Municipio Completo") e um rotulo "CAPAG" ao mesmo tempo. Veja primeirasLinhas no diagnostico.',
      linhas
    );
  }

  const { classificacao, indiceDaLinha, indiceInicioDosDados, emDuasLinhas, celulas } = cabecalho;

  diagnostico.linhaCabecalhoProvavel = indiceDaLinha + 1;
  diagnostico.cabecalhoEmDuasLinhas = emDuasLinhas;
  diagnostico.cabecalhoReconhecido = rotulosDaLinhaDeCabecalho(celulas);

  const codigoProcurado = normalizarCodigoIbge(codigoIbge) ?? textoDaCelula(codigoIbge);

  // --- blocos com a estrutura documentada, onde quer que estejam ---

  const blocosComAEstrutura = localizarBlocosComEstruturaDocumentada(celulas);
  const blocosAdicionais = blocosComAEstrutura.filter(
    (bloco) => bloco.indiceCodigo !== INDICE_INICIAL_DO_BLOCO_DOCUMENTADO
  );

  // --- confirmacao dos cabecalhos reais do bloco documentado (A a D) ---

  const confirmacaoDoBloco = confirmarBlocoDocumentado(celulas);
  diagnostico.confirmacaoDoBlocoDocumentado = confirmacaoDoBloco.colunas;

  if (!confirmacaoDoBloco.todosConferem) {
    diagnostico.blocosComAEstruturaDocumentada = blocosComAEstrutura.map((bloco) =>
      descreverBloco(bloco, celulas)
    );
    const divergencias = confirmacaoDoBloco.colunas
      .filter((coluna) => !coluna.confere)
      .map(
        (coluna) =>
          `${coluna.letra}: encontrado "${coluna.rotuloEncontrado}", esperado "${coluna.rotuloNosMetadados}"`
      );
    const letrasDosOutros = blocosComAEstrutura.map((bloco) => {
      const d = descreverBloco(bloco, celulas);
      return `${d.codigo.letra}-${d.capag.letra}`;
    });
    return indisponivel(
      'O bloco documentado pelos metadados oficiais da aba "Previa da Capag" (colunas ' +
        `${letraDaColuna(INDICE_INICIAL_DO_BLOCO_DOCUMENTADO)} a ` +
        `${letraDaColuna(INDICE_INICIAL_DO_BLOCO_DOCUMENTADO + BLOCO_DOCUMENTADO.length - 1)}) nao ` +
        `corresponde ao cabecalho real (linha ${diagnostico.linhaCabecalhoProvavel}): ` +
        `${divergencias.join('; ')}. ` +
        (letrasDosOutros.length > 0
          ? `Foram reconhecidos blocos com a mesma estrutura em ${letrasDosOutros.join(', ')}, mas ` +
            'nenhum foi escolhido automaticamente.'
          : 'Nenhum outro bloco com a mesma estrutura foi reconhecido.'),
      null
    );
  }

  const bloco = {
    indiceCodigo: INDICE_INICIAL_DO_BLOCO_DOCUMENTADO,
    indiceNome: INDICE_INICIAL_DO_BLOCO_DOCUMENTADO + 1,
    indiceUf: INDICE_INICIAL_DO_BLOCO_DOCUMENTADO + 2,
    indiceCapag: INDICE_INICIAL_DO_BLOCO_DOCUMENTADO + 3,
  };
  const descricaoDoBloco = descreverBloco(bloco, celulas);
  diagnostico.blocoDosMetadados = descricaoDoBloco;
  diagnostico.rotulosReconhecidos = {
    codigoIbge: descricaoDoBloco.codigo.rotulo,
    nome: descricaoDoBloco.nome.rotulo,
    uf: descricaoDoBloco.uf.rotulo,
    capag: descricaoDoBloco.capag.rotulo,
  };

  // --- linha do municipio, na coluna de codigo DO BLOCO DOCUMENTADO ---

  const dados = linhas.slice(indiceInicioDosDados);
  diagnostico.totalDeLinhasDeDados = dados.length;

  const indicesDeLinha = encontrarLinhasDoCodigo(
    linhas,
    indiceInicioDosDados,
    bloco.indiceCodigo,
    codigoProcurado
  );

  if (indicesDeLinha.length === 0) {
    diagnostico.amostraDeCodigosDoBloco = dados
      .map((linha) => linha?.[bloco.indiceCodigo])
      .filter((valor) => valor !== null && valor !== undefined)
      .slice(0, 3);
    return indisponivel(
      `Bloco documentado confirmado (colunas ${descricaoDoBloco.codigo.letra} a ` +
        `${descricaoDoBloco.capag.letra}, cabecalho na linha ${diagnostico.linhaCabecalhoProvavel}), ` +
        `mas o codigo ${codigoProcurado} NAO foi encontrado na coluna "${descricaoDoBloco.codigo.rotulo}" ` +
        `(${dados.length} linhas de dados).`,
      null
    );
  }

  if (indicesDeLinha.length > 1) {
    diagnostico.linhasDoMunicipio = indicesDeLinha.map((i) => i + 1);
    return indisponivel(
      `O codigo ${codigoProcurado} aparece em ${indicesDeLinha.length} linhas da coluna ` +
        `"${descricaoDoBloco.codigo.rotulo}" (${diagnostico.linhasDoMunicipio.join(', ')}); ` +
        'ambiguo demais para escolher.',
      null
    );
  }

  const indiceDaLinhaDoMunicipio = indicesDeLinha[0];
  const linhaDoMunicipio = linhas[indiceDaLinhaDoMunicipio] ?? [];
  diagnostico.municipioEncontrado = true;
  diagnostico.linhaDoMunicipio = indiceDaLinhaDoMunicipio + 1;

  const valorDoBlocoDocumentado = textoDaCelula(linhaDoMunicipio[bloco.indiceCapag]);

  // --- blocos adicionais (ex.: Y-AB): so listados, nunca usados ---

  if (blocosAdicionais.length > 0) {
    diagnostico.blocosAdicionais = blocosAdicionais.map((adicional) => {
      const linhasDoAdicional = encontrarLinhasDoCodigo(
        linhas,
        indiceInicioDosDados,
        adicional.indiceCodigo,
        codigoProcurado
      );
      const linhaDoAdicional =
        linhasDoAdicional.length === 1 ? (linhas[linhasDoAdicional[0]] ?? []) : null;
      const valorCapag = linhaDoAdicional
        ? textoDaCelula(linhaDoAdicional[adicional.indiceCapag]) || null
        : null;
      return {
        ...descreverBloco(adicional, celulas),
        linhasDoMunicipio: linhasDoAdicional.map((i) => i + 1),
        nomeNaLinha: linhaDoAdicional
          ? textoDaCelula(linhaDoAdicional[adicional.indiceNome]) || null
          : null,
        ufNaLinha: linhaDoAdicional
          ? textoDaCelula(linhaDoAdicional[adicional.indiceUf]) || null
          : null,
        valorCapag,
        igualAoBlocoDocumentado:
          valorCapag === null ? null : valorCapag === valorDoBlocoDocumentado,
      };
    });
    diagnostico.observacaoBlocosAdicionais =
      'Blocos com a mesma estrutura (codigo, nome, UF e CAPAG em colunas consecutivas) alem do ' +
      'bloco documentado pelos metadados oficiais. Sao apenas listados: nao foram usados nem ' +
      'tratados como ambiguidade.';
  }

  // --- confirmacao da linha: codigo (ja), nome e UF ---

  const nomeNaPlanilha = textoDaCelula(linhaDoMunicipio[bloco.indiceNome]);
  const ufNaPlanilha = textoDaCelula(linhaDoMunicipio[bloco.indiceUf]).toUpperCase();
  const ufDoPrefixoDoCodigo = SIGLA_POR_CODIGO_DE_UF[Number(codigoProcurado.slice(0, 2))] ?? null;

  diagnostico.municipioNaPlanilha = {
    codigoIbge: codigoProcurado,
    nome: nomeNaPlanilha || null,
    uf: ufNaPlanilha || null,
  };

  const confirmacao = {
    codigoIbgeConfere: true,
    nomePreenchido: nomeNaPlanilha !== '',
    ufReconhecida: SIGLAS_VALIDAS.has(ufNaPlanilha),
    ufDoPrefixoDoCodigo,
    ufCoerenteComOCodigo: ufDoPrefixoDoCodigo !== null && ufNaPlanilha === ufDoPrefixoDoCodigo,
    nomeConfereComOEsperado:
      nomeEsperado === null
        ? null
        : normalizarRotulo(nomeEsperado) === normalizarRotulo(nomeNaPlanilha),
    ufConfereComAEsperada:
      ufEsperada === null ? null : textoDaCelula(ufEsperada).toUpperCase() === ufNaPlanilha,
  };
  diagnostico.confirmacaoDoMunicipio = confirmacao;

  const ondeNaPlanilha = `linha ${diagnostico.linhaDoMunicipio} da aba "${aba.sheet}"`;

  if (!confirmacao.nomePreenchido) {
    return indisponivel(
      `Codigo ${codigoProcurado} encontrado na ${ondeNaPlanilha}, mas a celula do nome ` +
        `("${descricaoDoBloco.nome.rotulo}") esta vazia; a linha nao foi confirmada.`,
      null
    );
  }

  if (!confirmacao.ufReconhecida || !confirmacao.ufCoerenteComOCodigo) {
    return indisponivel(
      `Codigo ${codigoProcurado} encontrado na ${ondeNaPlanilha}, mas a UF da linha ` +
        `("${ufNaPlanilha}") nao e coerente com o prefixo do codigo (UF pelo prefixo: ` +
        `${ufDoPrefixoDoCodigo ?? 'desconhecida'}); a linha nao foi confirmada.`,
      null
    );
  }

  if (confirmacao.nomeConfereComOEsperado === false) {
    return indisponivel(
      `Codigo ${codigoProcurado} encontrado na ${ondeNaPlanilha}, mas o nome da linha ` +
        `("${nomeNaPlanilha}") difere do nome esperado ("${nomeEsperado}"); a linha nao foi confirmada.`,
      null
    );
  }

  if (confirmacao.ufConfereComAEsperada === false) {
    return indisponivel(
      `Codigo ${codigoProcurado} encontrado na ${ondeNaPlanilha}, mas a UF da linha ` +
        `("${ufNaPlanilha}") difere da UF esperada ("${ufEsperada}"); a linha nao foi confirmada.`,
      null
    );
  }

  // --- classificacao: coluna CAPAG do bloco documentado ---

  const valorBruto = linhaDoMunicipio[bloco.indiceCapag];

  // Outras colunas rotuladas "CAPAG" fora do bloco documentado (inclusive
  // as dos blocos adicionais) nao sao ambiguidade: so sao listadas.
  const foraDoBloco = classificacao.capagExatos
    .filter((coluna) => coluna.indice !== bloco.indiceCapag)
    .map((coluna) => {
      const valor = linhaDoMunicipio[coluna.indice] ?? null;
      return {
        letra: coluna.letra,
        rotulo: coluna.rotulo,
        valor,
        igualAoValorDoBloco: valor === (valorBruto ?? null),
      };
    });
  if (foraDoBloco.length > 0) {
    diagnostico.colunasCapagForaDoBlocoDosMetadados = foraDoBloco;
    diagnostico.observacaoColunasForaDoBloco =
      'Estas colunas tambem tem o rotulo "CAPAG", mas ficam fora do bloco documentado pelos ' +
      'metadados oficiais (colunas A a D). Nao foram tratadas como ambiguidade; so a coluna CAPAG ' +
      'do bloco documentado foi usada.';
  }

  if (valorBruto === null || valorBruto === undefined || textoDaCelula(valorBruto) === '') {
    return indisponivel(
      `Municipio ${codigoProcurado} confirmado na ${ondeNaPlanilha}, mas a celula da coluna CAPAG ` +
        `do bloco documentado (${descricaoDoBloco.capag.letra}) esta vazia.`,
      null
    );
  }

  if (typeof valorBruto !== 'string') {
    return indisponivel(
      `Municipio ${codigoProcurado} confirmado na ${ondeNaPlanilha}, mas a celula da coluna CAPAG ` +
        `do bloco documentado (${descricaoDoBloco.capag.letra}) nao e texto (${typeof valorBruto}: ` +
        `${JSON.stringify(valorBruto)}).`,
      null
    );
  }

  const classificacaoCapag = valorBruto.trim();

  // "n.d." (nao determinado) e um valor legitimo publicado pela fonte; e
  // repassado como esta. Valores fora do conjunto esperado tambem sao
  // repassados, mas com aviso.
  if (!VALORES_ESPERADOS_DE_CLASSIFICACAO.has(normalizarRotulo(classificacaoCapag))) {
    diagnostico.aviso = `O valor "${classificacaoCapag}" esta fora do conjunto esperado (A, B, C, D, n.d.).`;
  }

  return { status: 'ok', classificacaoCapag, diagnostico };
}
