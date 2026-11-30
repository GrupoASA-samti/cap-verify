/**
 * Servico da conferencia manual do Transferegov (etapa 5): as regras da API, sem HTTP.
 * O servidor so traduz requisicoes em chamadas a este servico (assim ele e testavel sem rede).
 *
 * Nada aqui consulta o Transferegov nem qualquer servico externo: so le e grava o
 * armazenamento local e consulta a lista de municipios (ja em cache).
 */

import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { ESTADOS, ROTULOS_DOS_ESTADOS, LIMITES, validarEntrada, dataLocalIso, diasEntre } from './manual-modelo.js';
import { ErroDeArmazenamento, ErroDeLimiteDeRevisoes, ErroDeVersao } from './manual-armazenamento.js';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const PASTA_PADRAO_DOS_DADOS = path.join(RAIZ, 'dados');
export const MAXIMO_DE_CODIGOS_POR_CONSULTA = 100;
export const MAXIMO_DE_REVISOES_NA_RESPOSTA = 50;

/** Pasta dos dados manuais: DADOS_DIR (caminho absoluto, usado nos testes) ou dados/ do projeto. */
export function pastaDosDadosManuais() {
  const configurada = process.env.DADOS_DIR;
  return configurada && path.isAbsolute(configurada) ? configurada : PASTA_PADRAO_DOS_DADOS;
}

export class ErroManual extends Error {
  constructor(status, mensagem, extra = {}) {
    super(mensagem);
    this.name = 'ErroManual';
    this.status = status;
    this.extra = extra;
  }
}

/** Ultima revisao que e um registro (a conferencia vigente) ou null se nao ha ou se foi retirada. */
export function revisaoVigente(registro) {
  const ultima = registro?.historico?.at(-1);
  return ultima && ultima.acao === 'registrar' ? ultima : null;
}

/**
 * Resumo para selos, tabela do lote e exportacao. Sem registro (ou retirado) = "nao_conferido":
 * a ausencia de dado NUNCA aparece como "sem irregularidade".
 * `conferenciaAntiga` e so um lembrete visual: nao muda o estado nem presume regularidade.
 */
export function resumoDe(registro, hojeIso = dataLocalIso()) {
  const vigente = revisaoVigente(registro);
  const base = { versao: registro?.versao ?? 0 };
  if (!vigente) {
    return { ...base, situacao: ESTADOS.NAO_CONFERIDO, rotulo: ROTULOS_DOS_ESTADOS.nao_conferido, quantidadeOcorrencias: null, dataConferencia: null, responsavel: null, registradoEm: null, diasDesdeConferencia: null, conferenciaAntiga: false };
  }
  const d = vigente.dados;
  const dias = diasEntre(d.dataConferencia, hojeIso);
  return {
    ...base,
    situacao: d.situacao,
    rotulo: ROTULOS_DOS_ESTADOS[d.situacao],
    quantidadeOcorrencias: d.quantidadeOcorrencias,
    dataConferencia: d.dataConferencia,
    responsavel: d.responsavel,
    registradoEm: vigente.registradoEm,
    diasDesdeConferencia: dias,
    conferenciaAntiga: dias > LIMITES.diasParaConferenciaAntiga,
  };
}

/**
 * @param {object} config
 * @param {ReturnType<import('./manual-armazenamento.js').criarArmazenamento>} config.armazenamento
 * @param {() => Promise<{ itens: Array<{ codigoIbge: string, nome: string, uf: string }> }>} config.obterMunicipios
 * @param {Record<string, string>} config.semPrefeitura  codigos (chaves) que nao tem prefeitura
 */
export function criarServicoManual({ armazenamento, obterMunicipios, semPrefeitura = {}, hoje = () => dataLocalIso() }) {
  const traduzir = (erro) => {
    if (erro instanceof ErroManual) return erro;
    // Limite de revisoes: a tela recebe um codigo proprio para mostrar o aviso certo (nada foi apagado).
    if (erro instanceof ErroDeLimiteDeRevisoes) return new ErroManual(erro.status, erro.message, { codigo: erro.codigo, limite: erro.limite });
    if (erro instanceof ErroDeArmazenamento) return new ErroManual(erro.status, erro.message);
    return erro;
  };

  async function validarCodigo(codigo) {
    if (typeof codigo !== 'string' || !/^\d{7}$/.test(codigo)) throw new ErroManual(400, 'Código IBGE inválido (use 7 dígitos).');
    if (Object.hasOwn(semPrefeitura, codigo)) throw new ErroManual(400, `O código ${codigo} é uma unidade sem prefeitura: não há conferência do Transferegov para ela.`);
    let lista;
    try {
      lista = (await obterMunicipios()).itens;
    } catch (erro) {
      throw new ErroManual(503, erro.message);
    }
    const municipio = lista.find((m) => m.codigoIbge === codigo);
    if (!municipio) throw new ErroManual(404, `O código ${codigo} não existe na lista de municípios do IBGE.`);
    return municipio;
  }

  async function montarRegistro(municipio, registro) {
    const resumo = resumoDe(registro, hoje());
    const vigente = revisaoVigente(registro);
    const historico = [...registro.historico].reverse().slice(0, MAXIMO_DE_REVISOES_NA_RESPOSTA);
    return {
      codigoIbge: municipio.codigoIbge,
      nome: municipio.nome,
      uf: municipio.uf,
      versao: registro.versao,
      situacao: resumo.situacao,
      rotulo: resumo.rotulo,
      atual: vigente ? vigente.dados : null,
      atualizadoEm: registro.historico.at(-1)?.registradoEm ?? null,
      resumo,
      historico, // da mais recente para a mais antiga
      totalDeRevisoes: registro.historico.length,
      revisoesOmitidas: Math.max(0, registro.historico.length - historico.length),
    };
  }

  return {
    async estado() {
      try {
        const e = await armazenamento.estado();
        return {
          ...e,
          limiteDeDiasParaConferenciaAntiga: LIMITES.diasParaConferenciaAntiga,
          limites: { ...LIMITES },
          rotulos: ROTULOS_DOS_ESTADOS,
        };
      } catch (erro) {
        throw traduzir(erro);
      }
    },

    /** Selos: { resumos: { codigo: resumo } } (sem registro = nao conferido). So confere o formato dos codigos. */
    async resumos(codigos) {
      if (!Array.isArray(codigos) || codigos.length === 0) throw new ErroManual(400, 'Informe ao menos um código IBGE.');
      if (codigos.length > MAXIMO_DE_CODIGOS_POR_CONSULTA) throw new ErroManual(400, `No máximo ${MAXIMO_DE_CODIGOS_POR_CONSULTA} códigos por consulta.`);
      for (const c of codigos) if (typeof c !== 'string' || !/^\d{7}$/.test(c)) throw new ErroManual(400, `Código IBGE inválido: ${String(c).slice(0, 20)}.`);
      try {
        const registros = await armazenamento.obterRegistros(codigos);
        const hojeIso = hoje();
        return { resumos: Object.fromEntries([...new Set(codigos)].map((c) => [c, resumoDe(registros[c], hojeIso)])) };
      } catch (erro) {
        throw traduzir(erro);
      }
    },

    async obter(codigo) {
      const municipio = await validarCodigo(codigo);
      try {
        return await montarRegistro(municipio, await armazenamento.obterRegistro(codigo));
      } catch (erro) {
        throw traduzir(erro);
      }
    },

    /** PUT: corpo { versaoEsperada, dados }. Devolve { registro, avisos }. */
    async salvar(codigo, corpo) {
      const municipio = await validarCodigo(codigo);
      if (corpo === null || typeof corpo !== 'object' || Array.isArray(corpo)) throw new ErroManual(400, 'O corpo deve ser um objeto com "versaoEsperada" e "dados".');
      for (const chave of Object.keys(corpo)) if (chave !== 'versaoEsperada' && chave !== 'dados') throw new ErroManual(400, `Campo desconhecido no corpo: ${chave.slice(0, 40)}.`);
      if (!Number.isInteger(corpo.versaoEsperada) || corpo.versaoEsperada < 0) throw new ErroManual(400, '"versaoEsperada" deve ser um número inteiro (0 para um município sem registro).');

      const validacao = validarEntrada(corpo.dados, { hojeIso: hoje() });
      if (!validacao.ok) throw new ErroManual(422, 'Dados inválidos. Corrija os campos indicados.', { erros: validacao.erros });

      try {
        await armazenamento.salvar(codigo, validacao.valor, corpo.versaoEsperada);
        return { registro: await montarRegistro(municipio, await armazenamento.obterRegistro(codigo)), avisos: validacao.avisos };
      } catch (erro) {
        if (erro instanceof ErroDeVersao) {
          const atual = await montarRegistro(municipio, await armazenamento.obterRegistro(codigo)).catch(() => null);
          throw new ErroManual(409, erro.message, { versaoAtual: erro.versaoAtual, registroAtual: atual });
        }
        throw traduzir(erro);
      }
    },

    /**
     * Para a exportacao: { [codigo]: { situacao, versao, registradoEm, dados } } so dos municipios com conferencia vigente.
     * Se o armazenamento estiver bloqueado, FALHA (503): mostrar "nao conferido" por engano seria enganoso.
     */
    async atuaisParaExportacao(codigos) {
      try {
        const registros = await armazenamento.obterRegistros(codigos);
        const saida = {};
        for (const codigo of codigos) {
          const vigente = revisaoVigente(registros[codigo]);
          if (vigente) saida[codigo] = { situacao: vigente.dados.situacao, versao: registros[codigo].versao, registradoEm: vigente.registradoEm, dados: vigente.dados };
        }
        return saida;
      } catch (erro) {
        const traduzido = traduzir(erro);
        if (traduzido instanceof ErroManual && traduzido.status === 503) {
          throw new ErroManual(503, `${traduzido.message} A exportação não foi gerada para não mostrar "não conferido" por engano.`);
        }
        throw traduzido;
      }
    },
  };
}
