/**
 * Itens (requisitos fiscais) do extrato do CAUC para municipios.
 *
 * Fonte: "Metadados CAUC Municipios" (PDF oficial do dataset CAUC no
 * Tesouro Transparente, 3 paginas, secao "Descricao das colunas e dados"),
 * lido em 06/11/2026. O texto abaixo repete os titulos oficiais de cada
 * item (sem acentos nas palavras compostas apenas quando o PDF nao os
 * trazia de forma legivel).
 *
 * O codigo de cada item (1.1, 1.2, ..., 5.7) e o proprio rotulo da coluna
 * no CSV. O conector usa SOMENTE as colunas cujo rotulo no CSV real e um
 * destes codigos; qualquer outra coluna aparece em
 * diagnostico.colunasNaoReconhecidas, e qualquer codigo deste quadro que
 * nao exista no CSV aparece em diagnostico.itensDoMetadadoAusentesNoCsv.
 */
export const ITENS_DO_EXTRATO = {
  '1.1': 'Regularidade quanto a Tributos, a Contribuicoes Previdenciarias Federais e a Divida Ativa da Uniao',
  '1.2': 'Regularidade no pagamento de precatorios judiciais',
  '1.3': 'Regularidade quanto a Contribuicoes para o FGTS',
  '1.4': 'Regularidade em relacao a Adimplencia Financeira em Emprestimos e Financiamentos concedidos pela Uniao',
  '1.5': 'Regularidade perante o Poder Publico Federal',
  '2.1.1': 'Regularidade quanto a Prestacao de Contas de Recursos Federais recebidos anteriormente - SIAFI/Subsistema Transferencias',
  '2.1.2': 'Regularidade quanto a Prestacao de Contas de Recursos Federais recebidos anteriormente - Transferegov',
  '3.1.1': 'Relatorio de Gestao Fiscal (RGF) - Publicacao do Relatorio de Gestao Fiscal',
  '3.1.2': 'Relatorio de Gestao Fiscal (RGF) - Encaminhamento do Relatorio de Gestao Fiscal ao SICONFI',
  '3.2.1': 'Relatorio Resumido de Execucao Orcamentaria (RREO) - Publicacao do RREO',
  '3.2.2': 'Relatorio Resumido de Execucao Orcamentaria (RREO) - Encaminhamento do RREO ao Siconfi',
  '3.2.3': 'Relatorio Resumido de Execucao Orcamentaria (RREO) - Encaminhamento do Anexo 8 do RREO ao Siope',
  '3.2.4': 'Relatorio Resumido de Execucao Orcamentaria (RREO) - Encaminhamento do Anexo 12 do RREO ao Siops',
  '3.3': 'Encaminhamento das Contas Anuais',
  '3.4.1': 'Encaminhamento da Matriz de Saldos Contabeis - Matriz de Saldos Contabeis Mensal',
  '3.4.2': 'Encaminhamento da Matriz de Saldos Contabeis - Matriz de Saldos Contabeis de Encerramento',
  '3.5': 'Encaminhamento de Informacoes para o Cadastro da Divida Publica (CDP)',
  '3.6': 'Transparencia da execucao orcamentaria e financeira em meio eletronico de acesso publico',
  '3.7': 'Adocao de Sistema Integrado de Administracao Financeira e Controle (Siafic)',
  '4.1': 'Exercicio da Plena Competencia Tributaria',
  '4.2': 'Regularidade Previdenciaria',
  '5.1': 'Aplicacao Minima de recursos em Educacao',
  '5.2': 'Aplicacao Minima de recursos em Saude',
  '5.3': 'Limite de Despesas com Parcerias Publico-Privadas (PPP)',
  '5.4': 'Limite de operacoes de credito, inclusive por antecipacao de receita',
  '5.5': 'Regularidade na aplicacao minima do Fundeb para pagamento de profissionais da educacao basica',
  '5.6': 'Regularidade na aplicacao minima da complementacao da Uniao ao Fundeb em despesas de capital',
  '5.7': 'Regularidade na aplicacao de 50% da complementacao VAAT do Fundeb na educacao infantil',
};

/**
 * Grupos (secoes I a V) do extrato, conforme a legenda "Codigo do Itens /
 * Exigencia" que o proprio CSV traz no fim do arquivo (lida em 06/11/2026).
 * O grupo de um item e o primeiro numero do seu codigo.
 */
export const GRUPOS_DO_EXTRATO = {
  1: 'I - Obrigacoes de Adimplencia Financeira',
  2: 'II - Adimplemento na Prestacao de Contas de Convenios',
  3: 'III - Obrigacoes de Transparencia',
  4: 'IV - Adimplemento de Obrigacoes Constitucionais ou Legais',
  5: 'V - Cumprimento de Limites Constitucionais e Legais',
};

export function grupoDoItem(item) {
  return GRUPOS_DO_EXTRATO[Number(String(item).split('.')[0])] ?? null;
}

/**
 * Significado dos valores de cada item, conforme os metadados oficiais
 * (secao "Observacoes e comentarios adicionais", colunas H a AI):
 *   - uma data = a "data de validade" da informacao de cumprimento do
 *     requisito fiscal (e assim que o cumprimento e apresentado);
 *   - "!" = nao foi possivel ao CAUC obter a informacao de comprovacao de
 *     cumprimento do requisito fiscal;
 *   - "Desabilitado" = a informacao do item nao esta disponivel na data da
 *     consulta (vale para todos os entes).
 */
export const SIGNIFICADO_DOS_VALORES = {
  dataDeValidade:
    'O cumprimento do requisito e apresentado pela data de validade da respectiva informacao (dd/mm/aa no CSV).',
  semComprovacao:
    'Valor "!": nao foi possivel ao CAUC obter a informacao de comprovacao de cumprimento do requisito fiscal.',
  desabilitado:
    'Valor "Desabilitado": a informacao do item nao esta disponivel na data da consulta (vale para todos os entes).',
};
