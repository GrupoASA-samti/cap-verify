/**
 * Busca de dados pessoais de UMA pessoa nas conferencias manuais desta instalacao (Kit LGPD, Fase 5, versao inicial).
 *
 * E uma ferramenta local de linha de comando (ver busca-dados-pessoais-cli.js); nao ha rota HTTP nem tela. Este modulo e o
 * miolo: nao pergunta nada, nao imprime nada e nao conhece o terminal.
 *
 * O QUE FAZ
 *   - Le (so leitura) o arquivo ATUAL das conferencias (transferegov-manual.json) e o confere pela mesma verificacao do
 *     aplicativo. Pesquisa TODAS as revisoes de todos os municipios, em duas categorias separadas:
 *       * "responsavel": o nome do responsavel de cada revisao;
 *       * "textoLivre": motivo da alteracao, fonte consultada, endereco (URL), motivo de nao ter confirmado, observacoes e
 *         tipo e descricao de cada ocorrencia.
 *   - O resultado traz SO os campos que casaram e a identificacao minima da revisao (codigo IBGE, versao, data e hora e acao):
 *     nunca a revisao inteira.
 *   - Lista, SO por nome e data, o que NAO foi pesquisado: copias de recuperacao, arquivos em quarentena e planilhas Excel.
 *     Esses arquivos nao sao abertos nem lidos (readdir e stat; a quarentena e a data do proprio nome).
 *   - Grava o relatorio em JSON na pasta de exportacoes, com nome unico (modo exclusivo, nunca sobrescreve).
 *
 * O QUE NAO FAZ
 *   - Nao altera, move, apaga, restaura nem anonimiza nenhum arquivo de dados (isso e a Fase 6). A unica coisa criada e o relatorio.
 *   - Nao usa rede, nao le .env e NAO GRAVA O TERMO em lugar nenhum: nem no relatorio (so os campos que casaram, que podem conte-lo),
 *     nem no nome do arquivo, nem em log, nem em historico de buscas (nao existe). Ele so existe na memoria durante a execucao.
 *   - Nao comprova a identidade de quem pede nem de quem opera a busca (o aplicativo nao tem login), nao garante achar tudo e nao
 *     e resposta a titular nem parecer de conformidade juridica. Os avisos acima vao dentro do relatorio.
 */

import { createHash } from 'node:crypto';
import { open, readFile, readdir, rm, stat, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { NOME_DO_ARQUIVO, NOME_DA_PASTA_DE_COPIAS, validarConteudo } from './manual-armazenamento.js';
import { TIPO_DA_PLANILHA, TIPO_DO_RELATORIO_DE_BUSCA, listarExportacoes, nomeBaseDoRelatorio, NOME_DE_RELATORIO_VALIDO } from './exportacoes.js';
import { listarQuarentena } from './quarentena.js';

export const FORMATO_DO_RELATORIO = 1;
export const TIPO_DO_RELATORIO = 'relatorio-de-busca-de-dados-pessoais';
export const LIMITES_DO_TERMO = Object.freeze({ min: 2, max: 80 });

/** Rotulo das duas categorias do resultado (chaves de `resultado.achados`). */
export const CATEGORIAS = Object.freeze({ RESPONSAVEL: 'responsavel', TEXTO_LIVRE: 'textoLivre' });

/** Regra da busca, em texto fixo (vai no relatorio no lugar do termo, que NAO e gravado). */
const REGRA_DA_BUSCA =
  `termo de ${LIMITES_DO_TERMO.min} a ${LIMITES_DO_TERMO.max} caracteres, procurado como trecho, sem diferenciar maiúsculas, acentos nem espaços repetidos; ` +
  'o termo não é gravado neste relatório';

/** Unico texto do resultado quando nada casou (o aviso `resultadoVazio` continua entre os avisos fixos). */
export const MENSAGEM_SEM_RESULTADO = 'Nenhum resultado foi encontrado.';

const MAXIMO_DE_TENTATIVAS_DE_NOME = 99;
const PADRAO_DAS_COPIAS = /^transferegov-manual_.*\.json$/;
const CONTROLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/;

/**
 * Textos fixos que vao dentro do relatorio. Ficam aqui, escritos no codigo, para que o relatorio nunca dependa de dado do
 * disco. Nao afirmam conformidade juridica.
 */
export const AVISOS_DO_RELATORIO = Object.freeze({
  identidade:
    'O aplicativo não tem login: esta busca NÃO comprova a identidade de quem fez o pedido nem de quem a executou, e não comprova que o termo ' +
    'pesquisado pertence à pessoa que pediu. Quem executou a busca não é registrado.',
  metodo:
    'A busca procura o termo como TRECHO de texto, sem diferenciar maiúsculas, acentos nem espaços repetidos. Pontuação e abreviações não são tratadas ' +
    '(por exemplo, um CPF digitado com pontos não casa com o mesmo CPF sem pontos).',
  falsosResultados:
    'Pode haver FALSOS POSITIVOS (homônimos, nomes parecidos, trechos comuns) e FALSOS NEGATIVOS (apelidos, grafias diferentes, erros de digitação, ' +
    'dados em outro formato). Cada achado precisa ser conferido por uma pessoa.',
  resultadoVazio:
    'Nenhum achado NÃO prova ausência de dados: só significa que o termo não apareceu nos campos pesquisados do arquivo atual de conferências, ' +
    'da forma como foi digitado.',
  naoPesquisado:
    'NÃO foram pesquisados, e o conteúdo deles não foi aberto: cópias de recuperação, arquivos em quarentena, planilhas Excel exportadas e ' +
    'relatórios de buscas anteriores. Só os nomes e as datas estão listados em "naoPesquisados". Esses arquivos podem conter o mesmo dado.',
  copiasExternas:
    'Esta busca não cobre cópias externas: planilhas baixadas, enviadas por e-mail ou abertas no Excel, cópias de segurança do Windows ou de outros ' +
    'programas, e qualquer arquivo fora das pastas do aplicativo.',
  naoEResposta:
    'Este arquivo é um relatório técnico de busca. Não é resposta a pedido de titular, nem parecer ou declaração de conformidade jurídica. ' +
    'Prazos, quem pode pedir, o que responder e o que corrigir são decisões fora do aplicativo.',
  dadosPessoais:
    'Este relatório pode conter dados pessoais (os campos que casaram, copiados exatamente como foram gravados; o termo pesquisado não é gravado). Ele fica na pasta de ' +
    'exportações, o aplicativo não o abre nem o apaga sozinho, e o acesso a ele deve ser restrito.',
  formulas:
    'Os textos estão no relatório exatamente como foram gravados. Se algum dia este conteúdo for colado ou importado numa planilha, um texto que ' +
    'comece com = + - @ pode ser interpretado como fórmula: importe-o como texto.',
});

// ----------------------------------------------------------------------------------------------- termo e normalizacao

/** Minusculas, sem acentos, espacos repetidos viram um so, pontas aparadas. */
export function normalizarParaBusca(texto) {
  return String(texto).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * Valida o termo digitado: 2 a 80 caracteres (depois de aparar e juntar espacos repetidos), sem caracteres de controle.
 * As mensagens sao fixas e NUNCA repetem o termo.
 * @returns {{ ok: true, termo: string, normalizado: string } | { ok: false, motivo: string }}
 */
export function validarTermo(bruto) {
  if (typeof bruto !== 'string') return { ok: false, motivo: 'Nenhum termo foi informado.' };
  const termo = bruto.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (termo === '') return { ok: false, motivo: 'Nenhum termo foi informado.' };
  if (CONTROLE.test(termo)) return { ok: false, motivo: 'O termo tem caracteres de controle, que não são aceitos.' };
  const tamanho = [...termo].length;
  if (tamanho < LIMITES_DO_TERMO.min) return { ok: false, motivo: `O termo deve ter pelo menos ${LIMITES_DO_TERMO.min} caracteres.` };
  if (tamanho > LIMITES_DO_TERMO.max) return { ok: false, motivo: `O termo deve ter no máximo ${LIMITES_DO_TERMO.max} caracteres.` };
  const normalizado = normalizarParaBusca(termo);
  if ([...normalizado].length < LIMITES_DO_TERMO.min) return { ok: false, motivo: `O termo deve ter pelo menos ${LIMITES_DO_TERMO.min} caracteres além de acentos e sinais.` };
  return { ok: true, termo, normalizado };
}

// ----------------------------------------------------------------------------------------------- leitura das conferencias

/**
 * Le o arquivo ATUAL das conferencias (so leitura) e o confere pela verificacao do aplicativo (hash, formato e regras de cada
 * revisao). Nunca altera, move nem coloca o arquivo em quarentena: se estiver invalido, a busca NAO e feita.
 *
 * @returns {Promise<{ estado: 'lido', registros: object, bytes: number, sha256: string } | { estado: 'ausente' | 'ilegivel' | 'invalido', codigoDoErro?: string }>}
 */
export async function lerConferencias(pastaDosDados) {
  let conteudo;
  try {
    conteudo = await readFile(path.join(pastaDosDados, NOME_DO_ARQUIVO));
  } catch (erro) {
    if (erro?.code === 'ENOENT') return { estado: 'ausente' };
    return { estado: 'ilegivel', codigoDoErro: /^[A-Z][A-Z0-9_]{1,39}$/.test(erro?.code ?? '') ? erro.code : undefined };
  }
  // O motivo da verificacao nao e repassado: pode trazer trecho do proprio arquivo.
  const conferencia = validarConteudo(conteudo.toString('utf8'));
  if (!conferencia.ok) return { estado: 'invalido' };
  return { estado: 'lido', registros: conferencia.registros, bytes: conteudo.length, sha256: createHash('sha256').update(conteudo).digest('hex') };
}

// ----------------------------------------------------------------------------------------------- pesquisa

/** Campos de texto livre de uma revisao: [nome do campo, valor]. So os que existem e sao texto. */
function camposDeTextoLivre(entrada) {
  const dados = entrada.dados ?? null;
  const campos = [['motivoDaAlteracao', entrada.motivoDaAlteracao]];
  if (dados) {
    campos.push(['fonteConsultada', dados.fonteConsultada], ['urlDaFonte', dados.urlDaFonte], ['motivoNaoConfirmado', dados.motivoNaoConfirmado], ['observacoes', dados.observacoes]);
    (Array.isArray(dados.ocorrencias) ? dados.ocorrencias : []).forEach((o, i) => {
      campos.push([`ocorrencias[${i}].tipo`, o?.tipo], [`ocorrencias[${i}].descricao`, o?.descricao]);
    });
  }
  return campos.filter(([, valor]) => typeof valor === 'string' && valor !== '');
}

/**
 * Pesquisa o termo normalizado em TODAS as revisoes. Devolve so os campos que casaram, com a identificacao minima da revisao.
 * @param {Record<string, { historico: object[] }>} registros  (ja conferidos por lerConferencias)
 * @param {string} normalizado  termo ja normalizado (validarTermo)
 */
export function pesquisarRegistros(registros, normalizado) {
  const achados = { [CATEGORIAS.RESPONSAVEL]: [], [CATEGORIAS.TEXTO_LIVRE]: [] };
  let revisoesPesquisadas = 0;
  const casa = (valor) => normalizarParaBusca(valor).includes(normalizado);
  for (const codigo of Object.keys(registros).sort()) {
    for (const entrada of registros[codigo].historico) {
      revisoesPesquisadas += 1;
      const base = { codigoIbge: codigo, versao: entrada.versao, registradoEm: entrada.registradoEm, acao: entrada.acao };
      // Responsavel: o da revisao e, so se for diferente dele, o que esta dentro dos dados (normalmente sao o mesmo texto).
      const responsaveis = [['responsavel', entrada.responsavel]];
      if (typeof entrada.dados?.responsavel === 'string' && entrada.dados.responsavel !== entrada.responsavel) responsaveis.push(['dados.responsavel', entrada.dados.responsavel]);
      for (const [campo, valor] of responsaveis) {
        if (typeof valor === 'string' && casa(valor)) achados[CATEGORIAS.RESPONSAVEL].push({ ...base, campo, valor });
      }
      for (const [campo, valor] of camposDeTextoLivre(entrada)) {
        if (casa(valor)) achados[CATEGORIAS.TEXTO_LIVRE].push({ ...base, campo, valor });
      }
    }
  }
  return { achados, revisoesPesquisadas };
}

// ----------------------------------------------------------------------------------------------- o que NAO foi pesquisado

async function tentar(listagem) {
  try {
    return { listagem: 'completa', ...(await listagem()) };
  } catch (erro) {
    return { listagem: 'falhou', codigoDoErro: /^[A-Z][A-Z0-9_]{1,39}$/.test(erro?.code ?? '') ? erro.code : undefined, total: 0, arquivos: [] };
  }
}

/** So nomes e datas (data de modificacao do arquivo). Nao abre nenhum arquivo. */
async function listarCopias(pastaDosDados) {
  const pasta = path.join(pastaDosDados, NOME_DA_PASTA_DE_COPIAS);
  let entradas;
  try {
    entradas = await readdir(pasta, { withFileTypes: true });
  } catch (erro) {
    if (erro?.code === 'ENOENT') return { total: 0, arquivos: [] };
    throw erro;
  }
  const arquivos = [];
  for (const entrada of entradas) {
    if (!entrada.isFile() || !PADRAO_DAS_COPIAS.test(entrada.name)) continue;
    try {
      arquivos.push({ nome: entrada.name, data: new Date((await stat(path.join(pasta, entrada.name))).mtimeMs).toISOString() });
    } catch {
      // sumiu entre a listagem e o stat
    }
  }
  arquivos.sort((a, b) => a.data.localeCompare(b.data) || a.nome.localeCompare(b.nome));
  return { total: arquivos.length, arquivos };
}

/**
 * Lista, SO por nome e data, o que a busca nao pesquisa. Cada grupo e marcado `pesquisado: false`.
 * @param {{ pastaDosDados: string, pastaDasExportacoes: string, agora?: Date }} opcoes
 */
export async function listarNaoPesquisados({ pastaDosDados, pastaDasExportacoes, agora = new Date() }) {
  const marca = (grupo, descricao, significadoDaData) => ({ pesquisado: false, situacao: 'NÃO PESQUISADO: conteúdo não aberto', descricao, significadoDaData, ...grupo });
  const exportacoes = await tentar(async () => {
    const lista = await listarExportacoes(pastaDasExportacoes, { agora });
    return { lista };
  });
  const daLista = (tipo) => {
    const arquivos = (exportacoes.lista?.arquivos ?? []).filter((a) => a.tipo === tipo).map((a) => ({ nome: a.nome, data: a.modificadoEm }));
    return { ...(exportacoes.listagem === 'falhou' ? { listagem: 'falhou', codigoDoErro: exportacoes.codigoDoErro } : { listagem: 'completa' }), total: arquivos.length, arquivos };
  };
  const copias = await tentar(() => listarCopias(pastaDosDados));
  const quarentena = await tentar(async () => {
    const lista = await listarQuarentena(pastaDosDados, { agora });
    // So as da conferencia manual: a quarentena do contador do Google nao tem dado pessoal.
    const arquivos = lista.arquivos.filter((a) => a.origem === 'conferencias').map((a) => ({ nome: a.nome, data: a.quarentenaEm }));
    return { total: arquivos.length, arquivos };
  });
  return {
    copiasDeRecuperacao: marca(copias, 'Cópias das conferências guardadas após cada gravação (pasta dados/copias).', 'data de modificação do arquivo'),
    quarentena: marca(quarentena, 'Arquivos de conferências guardados em quarentena por estarem inválidos (dados/transferegov-manual.corrompido-*).', 'data da quarentena, lida do nome do arquivo'),
    planilhasExcel: marca(daLista(TIPO_DA_PLANILHA), 'Planilhas Excel exportadas (pasta de exportações). O conteúdo traz responsável e observações.', 'data de modificação do arquivo'),
    relatoriosDeBuscasAnteriores: marca(daLista(TIPO_DO_RELATORIO_DE_BUSCA), 'Relatórios de buscas de dados pessoais feitas antes desta (pasta de exportações). Cada um traz os campos que casaram.', 'data de modificação do arquivo'),
  };
}

// ----------------------------------------------------------------------------------------------- relatorio

/**
 * Monta o relatorio. Contem: a data, a fonte pesquisada, a contagem, os campos que casaram (so eles) com a identificacao minima
 * da revisao, a lista do que nao foi pesquisado e os avisos fixos. NAO recebe nem grava o termo buscado, nem em campo proprio
 * nem normalizado (decisao do usuario em 15/12/2026, para nao criar mais uma copia de dado pessoal): o valor de um campo que
 * casou pode, naturalmente, conter o texto pesquisado. Sem achados, o resultado diz apenas que nenhum resultado foi encontrado.
 * Nao leva caminho de pasta, nome de usuario nem a revisao inteira.
 */
export function montarRelatorio({ agora = new Date(), versaoDoAplicativo = '', leitura, pesquisa, naoPesquisados }) {
  const porCategoria = {
    [CATEGORIAS.RESPONSAVEL]: pesquisa.achados[CATEGORIAS.RESPONSAVEL].length,
    [CATEGORIAS.TEXTO_LIVRE]: pesquisa.achados[CATEGORIAS.TEXTO_LIVRE].length,
  };
  const totalDeAchados = porCategoria[CATEGORIAS.RESPONSAVEL] + porCategoria[CATEGORIAS.TEXTO_LIVRE];
  return {
    formato: FORMATO_DO_RELATORIO,
    tipo: TIPO_DO_RELATORIO,
    geradoEm: agora.toISOString(),
    versaoDoAplicativo,
    regraDaBusca: REGRA_DA_BUSCA,
    avisos: { ...AVISOS_DO_RELATORIO },
    fontePesquisada: {
      arquivo: NOME_DO_ARQUIVO,
      descricao: 'Arquivo atual das conferências manuais do Transferegov (situação vigente e histórico completo de revisões).',
      verificacaoDoAplicativo: 'conferida (formato e hash SHA-256 dos registros; é só verificação de corrupção acidental, não prova que o arquivo não foi alterado)',
      bytes: leitura.bytes,
      sha256DoArquivo: leitura.sha256,
      municipiosComRegistro: Object.keys(leitura.registros).length,
      revisoesPesquisadas: pesquisa.revisoesPesquisadas,
      camposPesquisados: {
        [CATEGORIAS.RESPONSAVEL]: ['responsavel (de cada revisão)', 'dados.responsavel (só se for diferente do anterior)'],
        [CATEGORIAS.TEXTO_LIVRE]: ['motivoDaAlteracao', 'fonteConsultada', 'urlDaFonte', 'motivoNaoConfirmado', 'observacoes', 'ocorrencias[].tipo', 'ocorrencias[].descricao'],
      },
    },
    resultado: totalDeAchados === 0
      ? { totalDeAchados, porCategoria, mensagem: MENSAGEM_SEM_RESULTADO }
      : {
        totalDeAchados,
        porCategoria,
        observacao: 'Cada achado traz só o campo que casou e a identificação mínima da revisão (código IBGE, versão, data e hora, ação). A revisão inteira não é exportada.',
        achados: pesquisa.achados,
      },
    naoPesquisados,
  };
}

/**
 * Grava o relatorio (JSON) na pasta de exportacoes, SEM sobrescrever nada: modo exclusivo ("wx"), com "_2", "_3"... se o nome
 * existir. Se a gravacao falhar depois de criar o arquivo, remove SO esse arquivo parcial, criado agora. Nao toca em mais nada.
 * @returns {Promise<{ nome: string, caminho: string, bytes: number }>}
 */
export async function gravarRelatorio(relatorio, { pasta, agora = new Date() }) {
  const texto = `${JSON.stringify(relatorio, null, 2)}\n`;
  const dados = Buffer.from(texto, 'utf8');
  const nomeBase = nomeBaseDoRelatorio(agora);
  await mkdir(pasta, { recursive: true });
  for (let tentativa = 1; tentativa <= MAXIMO_DE_TENTATIVAS_DE_NOME; tentativa++) {
    const nome = tentativa === 1 ? `${nomeBase}.json` : `${nomeBase}_${tentativa}.json`;
    if (!NOME_DE_RELATORIO_VALIDO.test(nome)) throw new Error('Nome de relatório inválido.');
    const caminho = path.join(pasta, nome);
    let arquivo;
    try {
      arquivo = await open(caminho, 'wx'); // falha com EEXIST se ja existir
    } catch (erro) {
      if (erro?.code === 'EEXIST') continue;
      throw erro;
    }
    try {
      try {
        await arquivo.writeFile(dados);
        await arquivo.sync();
      } finally {
        await arquivo.close();
      }
    } catch (erro) {
      await rm(caminho, { force: true }).catch(() => {}); // so o arquivo parcial que acabamos de criar
      throw erro;
    }
    return { nome, caminho, bytes: dados.length };
  }
  throw new Error(`Não foi possível criar um nome livre para o relatório (${MAXIMO_DE_TENTATIVAS_DE_NOME} tentativas).`);
}
