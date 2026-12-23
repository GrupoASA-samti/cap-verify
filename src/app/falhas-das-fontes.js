/**
 * Frase curta para a tela quando uma fonte nao entrega a informacao. Regra pura: nao consulta, nao repete e nao grava.
 *
 * So classifica o TIPO do erro e os textos fixos que os conectores deste aplicativo escrevem; na duvida, diz que nao foi
 * possivel identificar. O motivo tecnico nao muda: continua disponivel nos detalhes.
 */

const FONTES = {
  ibge: 'o IBGE',
  siconfi: 'o Siconfi',
  capag: 'o Tesouro (CAPAG)',
  cauc: 'o Tesouro (CAUC)',
  transferegov: 'o Transferegov',
};

const maiuscula = (s) => s[0].toUpperCase() + s.slice(1);

const formato = (n) => `${maiuscula(n)} respondeu num formato inesperado.`;
const naoLocalizado = () => 'O relatório foi encontrado no Siconfi, mas esta informação não foi localizada nele.';

// A ordem importa: recusa de endereco, arquivo sem linhas, "nao encontrado", calculo, tempo, conexao, resposta de erro,
// formato, informacao repetida ou nao confirmada e, por ultimo, o que respondeu sem o dado.
const REGRAS = [
  ['recusada', /Endereço recusado|recusada por segurança|[Rr]edirecionamentos? (sem destino|demais)/,
    () => 'A resposta veio de um endereço não oficial e foi recusada.'],
  ['formato', /\(0 linhas de dados\)|sem nenhuma linha de municipio/, formato],
  ['nao-encontrado', /Nenhum dado publicado foi encontrado/, (n, texto) => {
    const anos = [...texto.matchAll(/"anExercicio":(\d{4})/g)].map((m) => Number(m[1]));
    const periodos = anos.length ? ` (${Math.min(...anos)} a ${Math.max(...anos)})` : '';
    return `Não foi encontrado esse relatório no Siconfi para os períodos consultados${periodos}.`;
  }],
  ['nao-encontrado', /Nenhuma linha (com "|"% da DCL)/, naoLocalizado],
  // Faltou a linha de DCL ou de RCL: so e "nao localizada" se nenhuma das que faltaram tiver aparecido repetida.
  ['nao-encontrado', /faltou identificar(?!.*: [1-9]\d* encontrada)/, naoLocalizado],
  ['nao-encontrado', /NAO foi encontrado na coluna/, () => 'Este município não foi encontrado no arquivo da CAPAG.'],
  ['nao-encontrado', /celula da coluna CAPAG .* esta vazia/, () => 'O município está no arquivo, mas a CAPAG dele está em branco.'],
  ['nao-encontrado', /nao encontrado no CSV do CAUC/, () => 'Este município não foi encontrado no arquivo do CAUC.'],
  ['nao-encontrado', /Nenhum recurso de dados|encontrei 0\. Recursos/, (n) => `O arquivo com os dados não foi encontrado no portal d${n}.`],
  ['nao-encontrado', /não tem exatamente um .*\(encontrados: 0\)/, () => 'Não foi possível localizar este município na lista do Transferegov.'],
  ['calculo', /não é maior que zero|são maiores que o total|RCL retornada como zero/,
    () => 'A fonte trouxe números que não permitem calcular este indicador.'],
  ['tempo', /tempo esgotado\)|aborted due to timeout|tempo limite (de \d+s )?excedido|dentro do limite de tempo/i,
    (n) => `${maiuscula(n)} demorou demais para responder.`],
  ['conexao', /fetch failed|falha de rede|Erro de rede|ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|(^|: )terminated( \(|$)/,
    (n) => `Não foi possível conectar com ${n}.`],
  ['formato', /\(HTTP 2\d\d\)/, formato],
  ['servico', /HTTP \d{3}/, (n) => `${maiuscula(n)} respondeu com erro e não entregou a informação.`],
  ['formato', new RegExp([
    'is not valid JSON', 'Unexpected end of JSON input', 'JSON at position', 'não está em JSON', 'formato inesperado',
    'Resposta inesperada', 'estrutura da resposta pode ter mudado', '[Cc]abecalho', 'ler a planilha', '\\.xls legado',
    'Nenhuma aba', 'esta vazia\\.', 'nao e texto', 'valor nao numerico', 'não é um número válido', 'mapeamento de coluna',
    'sem o estado esperado', 'sem a lista de municípios', 'lista vazia',
  ].join('|')), formato],
  ['ambiguo', /ambiguo|Mais de uma aba|Esperava exatamente 1 recurso|aparece em \d+ linhas|mais de uma vez|mais de um valor|linhas correspondentes|faltou identificar|não tem exatamente um/,
    (n) => `${maiuscula(n)} trouxe mais de uma opção para a mesma informação, e o aplicativo não escolheu nenhuma.`],
  ['nao-confirmada', /nao (foi )?confirmada|não pôde ser confirmada/,
    (n) => `Não foi possível confirmar que a resposta d${n} é deste município.`],
  // So depois das falhas acima: aqui a fonte respondeu e o dado nao veio.
  ['nao-encontrado', /sem dado de (\d{4}) para calcular/,
    (n, texto) => `O IBGE não tem os dados de ${/sem dado de (\d{4})/.exec(texto)[1]} necessários para o percentual de transferências correntes.`],
  ['nao-encontrado', /nao retornou (populacao|nenhum periodo)|marcou a populacao|não devolveu a população/,
    () => 'O IBGE não devolveu essa informação para este município.'],
];

/**
 * @param {'ibge'|'siconfi'|'capag'|'cauc'|'transferegov'} fonte
 * @param {string|Error|null|undefined} motivoOuErro
 * @returns {{ causa: string, mensagem: string }}
 */
export function explicarFalha(fonte, motivoOuErro) {
  const nome = FONTES[fonte] ?? 'a fonte';
  const texto = String((typeof motivoOuErro === 'string' ? motivoOuErro : motivoOuErro?.message) ?? '');
  if (motivoOuErro?.name === 'TimeoutError') return { causa: 'tempo', mensagem: `${maiuscula(nome)} demorou demais para responder.` };
  if (motivoOuErro?.name === 'SyntaxError') return { causa: 'formato', mensagem: formato(nome) };
  for (const [causa, padrao, frase] of REGRAS) {
    if (padrao.test(texto)) return { causa, mensagem: frase(nome, texto) };
  }
  return { causa: 'desconhecida', mensagem: `Não foi possível identificar por que ${nome} não respondeu.` };
}
