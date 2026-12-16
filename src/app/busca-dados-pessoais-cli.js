/**
 * Ferramenta LOCAL de linha de comando da busca de dados pessoais (Kit LGPD, Fase 5, versao inicial). Sem rota HTTP e sem tela.
 *
 * Esta e a camada do terminal: pergunta o termo, chama o miolo (busca-dados-pessoais.js) e diz o resultado. As pastas e os fluxos
 * de entrada e saida vem de quem chama, para os testes usarem pastas temporarias. Importar este arquivo nao faz nada.
 *
 *   - O termo e pedido AQUI, no terminal. Ele nunca e aceito como argumento do comando (iria para o historico do terminal e para
 *     a lista de processos): qualquer argumento recusa a execucao sem fazer nada.
 *   - O termo nunca e repetido na saida e NAO E GRAVADO em lugar nenhum: nem em log, nem no nome do arquivo, nem em campo do
 *     relatorio, nem em historico de buscas (nao existe). So os campos que casaram vao para o relatorio, e eles podem conte-lo.
 *   - So le as conferencias e grava UM arquivo novo (o relatorio) na pasta de exportacoes. Nao altera nem apaga nada.
 *   - As mensagens sao fixas (nunca o texto bruto de um erro: pode trazer caminho ou trecho de dado).
 *
 * Codigos de saida: 0 busca concluida e relatorio gravado; 1 cancelada (nada digitado); 2 uso ou termo invalido;
 * 3 as conferencias nao puderam ser pesquisadas; 4 falha ao gravar o relatorio.
 */

import { createInterface } from 'node:readline';
import { comCodigoDoErro } from './registro-seguro.js';
import {
  AVISOS_DO_RELATORIO, LIMITES_DO_TERMO, gravarRelatorio, lerConferencias, listarNaoPesquisados, montarRelatorio, pesquisarRegistros, validarTermo,
} from './busca-dados-pessoais.js';

export const CODIGOS_DA_BUSCA = Object.freeze({ concluida: 0, cancelada: 1, usoInvalido: 2, conferenciasNaoPesquisadas: 3, falhaAoGravar: 4 });

export const MENSAGENS = Object.freeze({
  argumentos:
    'Este comando não aceita argumentos: o termo é pedido aqui, no terminal, para não ficar no histórico de comandos. Nada foi lido nem gravado.',
  cancelada: 'Nenhum termo foi informado. A busca foi cancelada. Nada foi lido nem gravado.',
  ausente: 'O arquivo das conferências manuais não existe nesta instalação. A busca NÃO foi feita e nenhum relatório foi gravado. Isso não prova ausência de dados.',
  ilegivel: 'O arquivo das conferências manuais não pôde ser lido. A busca NÃO foi feita e nenhum relatório foi gravado. Nada foi alterado.',
  invalido:
    'O arquivo das conferências manuais não passou na verificação do aplicativo (formato ou integridade). A busca NÃO foi feita e nenhum relatório foi gravado. ' +
    'Nada foi alterado: o aplicativo trata esse arquivo quando for aberto.',
  naoGravou: 'Não foi possível gravar o relatório. A busca foi feita, mas nenhum arquivo foi criado. Nada foi alterado.',
  cabecalho: 'Busca de dados pessoais nas conferências manuais (somente leitura)',
});

const AVISO_INICIAL = [
  'Esta ferramenta procura um nome ou outro dado nas conferências manuais desta instalação e grava um relatório em JSON na pasta de exportações.',
  '- Ela só lê: não altera, não apaga e não anonimiza nenhum registro.',
  '- Ela NÃO comprova a identidade de quem pediu a busca nem de quem a executa (o aplicativo não tem login).',
  '- Pode haver falsos positivos e falsos negativos, e um resultado vazio não prova ausência de dados.',
  '- Não pesquisa cópias de recuperação, quarentena nem planilhas (só lista nomes e datas) e não cobre cópias externas.',
  '- Não é resposta a pedido de titular nem parecer de conformidade jurídica.',
];

/** Le UMA linha da entrada. Devolve null se a entrada acabar antes de uma linha. */
function lerUmaLinha(entrada) {
  return new Promise((resolver) => {
    const leitor = createInterface({ input: entrada, terminal: false, crlfDelay: Infinity });
    let respondeu = false;
    leitor.once('line', (linha) => {
      respondeu = true;
      leitor.close();
      resolver(linha);
    });
    leitor.once('close', () => { if (!respondeu) resolver(null); });
  });
}

/**
 * @param {object} opcoes
 * @param {string} opcoes.pastaDosDados  pasta dos dados (so leitura)
 * @param {string} opcoes.pastaDasExportacoes  onde o relatorio e gravado
 * @param {import('node:stream').Readable} opcoes.entrada  de onde vem o termo (o terminal)
 * @param {{ write: (texto: string) => unknown }} opcoes.saida  onde as mensagens vao
 * @param {string[]} [opcoes.argumentos]  argumentos da linha de comando (qualquer um recusa)
 * @param {() => Date} [opcoes.agora]
 * @param {string} [opcoes.versao]  versao do aplicativo
 * @returns {Promise<{ codigo: number, relatorio?: { nome: string, caminho: string, bytes: number }, totalDeAchados?: number }>}
 */
export async function executarBusca({ pastaDosDados, pastaDasExportacoes, entrada, saida, argumentos = [], agora = () => new Date(), versao = '' }) {
  const dizer = (texto = '') => saida.write(`${texto}\n`);

  if (argumentos.length > 0) {
    dizer(MENSAGENS.argumentos);
    return { codigo: CODIGOS_DA_BUSCA.usoInvalido };
  }

  dizer(MENSAGENS.cabecalho);
  dizer();
  for (const linha of AVISO_INICIAL) dizer(linha);
  dizer();
  saida.write(`Termo a procurar (${LIMITES_DO_TERMO.min} a ${LIMITES_DO_TERMO.max} caracteres; só Enter cancela): `);
  const digitado = await lerUmaLinha(entrada);
  if (digitado === null || digitado.trim() === '') {
    dizer();
    dizer(MENSAGENS.cancelada);
    return { codigo: CODIGOS_DA_BUSCA.cancelada };
  }
  const termo = validarTermo(digitado);
  if (!termo.ok) {
    dizer(termo.motivo);
    dizer('Nada foi lido nem gravado.');
    return { codigo: CODIGOS_DA_BUSCA.usoInvalido };
  }

  const leitura = await lerConferencias(pastaDosDados);
  if (leitura.estado !== 'lido') {
    dizer(MENSAGENS[leitura.estado]);
    return { codigo: CODIGOS_DA_BUSCA.conferenciasNaoPesquisadas };
  }

  const momento = agora();
  const pesquisa = pesquisarRegistros(leitura.registros, termo.normalizado);
  const naoPesquisados = await listarNaoPesquisados({ pastaDosDados, pastaDasExportacoes, agora: momento });
  const relatorio = montarRelatorio({ agora: momento, versaoDoAplicativo: versao, leitura, pesquisa, naoPesquisados }); // o termo NAO vai para o relatorio

  let gravado;
  try {
    gravado = await gravarRelatorio(relatorio, { pasta: pastaDasExportacoes, agora: momento });
  } catch (erro) {
    dizer(comCodigoDoErro(MENSAGENS.naoGravou, erro));
    return { codigo: CODIGOS_DA_BUSCA.falhaAoGravar };
  }

  const { totalDeAchados, porCategoria } = relatorio.resultado;
  dizer();
  dizer(`Busca concluída em ${relatorio.fontePesquisada.revisoesPesquisadas} revisão(ões) de ${relatorio.fontePesquisada.municipiosComRegistro} município(s).`);
  dizer(`Achados: ${totalDeAchados} (como responsável: ${porCategoria.responsavel}; em texto livre: ${porCategoria.textoLivre}).`);
  if (totalDeAchados === 0) dizer(AVISOS_DO_RELATORIO.resultadoVazio);
  const grupos = Object.values(naoPesquisados);
  dizer(`NÃO pesquisados (só nomes e datas listados no relatório): ${grupos.reduce((soma, g) => soma + g.total, 0)} arquivo(s).`);
  if (grupos.some((g) => g.listagem === 'falhou')) dizer('Atenção: uma das listagens de arquivos não pesquisados falhou e está incompleta no relatório.');
  dizer();
  dizer('Relatório gravado em (caminho completo):');
  dizer(gravado.caminho);
  dizer('O termo digitado não foi gravado. O relatório pode conter dados pessoais (os campos que casaram): guarde-o com acesso restrito. O aplicativo não o abre nem o apaga sozinho.');
  return { codigo: CODIGOS_DA_BUSCA.concluida, relatorio: gravado, totalDeAchados };
}
