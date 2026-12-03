/**
 * Selecao de municipios guardada neste computador: um arquivo proprio, <pasta>/selecao-municipios.json, na pasta de
 * preferencias (ver caminhos.js), separado de dados/ e exportacoes/.
 *
 * Conteudo, e SO isto: { "versao": 1, "municipios": [{ codigoIbge, nome, uf, ufNome }] } (ate 100). Nenhum resultado de
 * consulta, responsavel ou valor das rotas do Google.
 *
 * Regras:
 *  - arquivo ausente = selecao vazia (nada e criado ao ler); lista vazia e gravada como lista vazia;
 *  - gravacao atomica (temporario + troca) e uma operacao por vez; se falhar, o arquivo anterior continua inteiro;
 *  - conteudo corrompido: copia para quarentena SEM sobrescrever copia existente, e so entao o original sai do lugar;
 *  - versao desconhecida ou arquivo ilegivel: nao e alterado e a gravacao fica bloqueada;
 *  - antes de gravar, o arquivo atual e examinado de novo (o que nao puder ser examinado com seguranca nao e sobrescrito).
 *
 * Nao importa os modulos das conferencias manuais nem das exportacoes. Nao faz chamada de rede.
 */

import { randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, mkdir, open, readFile, readdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';

export const NOME_DO_ARQUIVO = 'selecao-municipios.json';
export const VERSAO_DO_FORMATO = 1;
export const MAXIMO_DE_MUNICIPIOS = 100;
export const TAMANHO_MAXIMO_DO_ARQUIVO = 128 * 1024;

/** Como o arquivo e citado nas mensagens (sem o caminho completo). */
const ARQUIVO_NA_TELA = `preferencias\\${NOME_DO_ARQUIVO}`;
const CAMPOS = Object.freeze(['codigoIbge', 'nome', 'uf', 'ufNome']);
const CODIGOS_DE_ERRO_TRANSITORIOS = new Set(['EPERM', 'EBUSY', 'EACCES']);

export class ErroDeSelecao extends Error {
  constructor(mensagem, status, codigo) {
    super(mensagem);
    this.name = 'ErroDeSelecao';
    this.status = status;
    this.codigo = codigo;
  }
}

const objetoSimples = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
// eslint-disable-next-line no-control-regex
const textoSimples = (v, minimo, maximo) => typeof v === 'string' && v.length >= minimo && v.length <= maximo && !/[\u0000-\u001f\u007f]/.test(v);

/**
 * Confere a lista inteira. Qualquer item fora da regra invalida tudo (nada e descartado em silencio). As unidades sem
 * prefeitura sao separadas em `semPrefeitura`, para quem chama decidir (recusar na gravacao, avisar na leitura).
 * @returns {{ municipios: object[], semPrefeitura: object[] }}
 */
export function validarMunicipios(lista, unidadesSemPrefeitura = {}) {
  const invalida = (motivo) => new ErroDeSelecao(`Seleção inválida: ${motivo}.`, 400, 'SELECAO_INVALIDA');
  if (!Array.isArray(lista)) throw invalida('a lista de municípios não é uma lista');
  if (lista.length > MAXIMO_DE_MUNICIPIOS) throw invalida(`mais de ${MAXIMO_DE_MUNICIPIOS} municípios`);
  const vistos = new Set();
  const municipios = [];
  const semPrefeitura = [];
  for (const m of lista) {
    if (!objetoSimples(m)) throw invalida('item que não é um município');
    if (Object.keys(m).some((campo) => !CAMPOS.includes(campo))) throw invalida('item com campo não previsto');
    if (typeof m.codigoIbge !== 'string' || !/^\d{7}$/.test(m.codigoIbge)) throw invalida('código IBGE deve ter 7 dígitos');
    if (!textoSimples(m.nome, 1, 100)) throw invalida('nome do município');
    if (typeof m.uf !== 'string' || !/^[A-Z]{2}$/.test(m.uf)) throw invalida('sigla da UF');
    if (!textoSimples(m.ufNome, 0, 50)) throw invalida('nome da UF');
    if (vistos.has(m.codigoIbge)) throw invalida('município repetido');
    vistos.add(m.codigoIbge);
    const copia = { codigoIbge: m.codigoIbge, nome: m.nome, uf: m.uf, ufNome: m.ufNome };
    (Object.hasOwn(unidadesSemPrefeitura, m.codigoIbge) ? semPrefeitura : municipios).push(copia);
  }
  return { municipios, semPrefeitura };
}

/** O que ha no texto do arquivo: 'ok', 'corrompido' ou 'versao-desconhecida'. */
export function interpretarArquivo(texto, unidadesSemPrefeitura = {}) {
  const corrompido = (motivo) => ({ tipo: 'corrompido', motivo });
  let dados;
  try {
    dados = JSON.parse(texto.replace(/^﻿/, ''));
  } catch {
    return corrompido('não é um JSON válido');
  }
  if (!objetoSimples(dados) || !Object.hasOwn(dados, 'versao')) return corrompido('sem a versão do formato');
  if (dados.versao !== VERSAO_DO_FORMATO) return { tipo: 'versao-desconhecida' };
  if (Object.keys(dados).some((chave) => chave !== 'versao' && chave !== 'municipios')) return corrompido('campo não previsto');
  try {
    return { tipo: 'ok', ...validarMunicipios(dados.municipios, unidadesSemPrefeitura) };
  } catch (erro) {
    return corrompido(erro.message.replace(/^Seleção inválida: |\.$/g, ''));
  }
}

/**
 * @param {object} config
 * @param {string} config.pasta  pasta de preferencias
 * @param {object} [config.semPrefeitura]  unidades que nunca entram na selecao (chave = codigo)
 * @param {object} [config.operacoes]  funcoes de arquivo (troque nos testes para simular falhas)
 */
export function criarArmazenamentoDaSelecao({
  pasta,
  semPrefeitura = {},
  operacoes = {},
  agora = () => Date.now(),
  esperar = (ms) => new Promise((resolver) => setTimeout(resolver, ms)),
  tentativasDeRenomear = 10,
  esperaEntreTentativasMs = 40,
}) {
  const fs = { copyFile, mkdir, open, readFile, readdir, rename, rm, stat, ...operacoes };
  const caminho = path.join(pasta, NOME_DO_ARQUIVO);
  let avisoDeQuarentena = null;
  let temporariosConferidos = false;

  let cauda = Promise.resolve();
  const serializar = (funcao) => {
    const execucao = cauda.then(() => funcao());
    cauda = execucao.catch(() => {});
    return execucao;
  };

  async function examinar() {
    let texto;
    try {
      const info = await fs.stat(caminho);
      if (!info.isFile()) return { tipo: 'ilegivel', codigo: 'não é um arquivo' };
      if (info.size > TAMANHO_MAXIMO_DO_ARQUIVO) return { tipo: 'corrompido', motivo: 'grande demais' };
      texto = await fs.readFile(caminho, 'utf8');
    } catch (erro) {
      if (erro.code === 'ENOENT') return { tipo: 'ausente' };
      return { tipo: 'ilegivel', codigo: erro.code ?? 'erro de leitura' };
    }
    return interpretarArquivo(texto, semPrefeitura);
  }

  const marcaDeTempo = () => new Date(agora()).toISOString().replace(/[-:]/g, '').replace('T', '-').replace('.', '-').replace('Z', '');

  /** Guarda uma copia (sem sobrescrever nenhuma) e so depois tira o original. Se algo falhar, o original fica. */
  async function porEmQuarentena() {
    const base = `selecao-municipios.corrompido-${marcaDeTempo()}`;
    for (let n = 0; n < 50; n++) {
      const nome = `${base}${n ? `_${n}` : ''}.json`;
      const destino = path.join(pasta, nome);
      try {
        await fs.copyFile(caminho, destino, constants.COPYFILE_EXCL);
      } catch (erro) {
        if (erro.code === 'EEXIST') continue;
        throw erro;
      }
      try {
        await fs.rm(caminho);
      } catch (erro) {
        await fs.rm(destino, { force: true }).catch(() => {}); // a copia recem-criada; o original continua no lugar
        throw erro;
      }
      return nome;
    }
    throw new Error('não há nome livre para a cópia');
  }

  const avisoDaCopia = (motivo, nome) =>
    `O arquivo da seleção estava inválido (${motivo}). Ele foi guardado como preferencias\\${nome} e a seleção começou vazia.`;

  async function removerTemporariosAntigos() {
    if (temporariosConferidos) return;
    temporariosConferidos = true;
    try {
      for (const nome of await fs.readdir(pasta)) {
        if (!nome.startsWith('.tmp-selecao-')) continue;
        const info = await fs.stat(path.join(pasta, nome)).catch(() => null);
        if (info && agora() - info.mtimeMs > 60_000) await fs.rm(path.join(pasta, nome), { force: true });
      }
    } catch {
      // a pasta ainda nao existe
    }
  }

  async function gravar(municipios) {
    await fs.mkdir(pasta, { recursive: true });
    const temporario = path.join(pasta, `.tmp-selecao-${process.pid}-${randomBytes(6).toString('hex')}`);
    try {
      const arquivo = await fs.open(temporario, 'wx');
      try {
        await arquivo.writeFile(`${JSON.stringify({ versao: VERSAO_DO_FORMATO, municipios }, null, 1)}\n`, 'utf8');
        await arquivo.sync();
      } finally {
        await arquivo.close();
      }
      for (let tentativa = 1; ; tentativa++) {
        try {
          await fs.rename(temporario, caminho);
          return;
        } catch (erro) {
          if (!CODIGOS_DE_ERRO_TRANSITORIOS.has(erro.code) || tentativa >= tentativasDeRenomear) throw erro;
          await esperar(esperaEntreTentativasMs * tentativa);
        }
      }
    } catch (erro) {
      await fs.rm(temporario, { force: true }).catch(() => {});
      throw erro;
    }
  }

  const AVISO_DE_VERSAO = `O arquivo da seleção (${ARQUIVO_NA_TELA}) está num formato de versão desconhecida. Ele não foi alterado, e a seleção feita nesta janela não será salva. Use a versão do aplicativo que o criou ou mova o arquivo para outro lugar.`;
  const avisoDeLeitura = (codigo) => `Não foi possível ler o arquivo da seleção (${ARQUIVO_NA_TELA}: ${codigo}). Ele não foi alterado, e a seleção feita nesta janela não será salva. Depois de resolver, feche e abra o aplicativo.`;

  return {
    /** @returns {Promise<{ municipios: object[], existe: boolean, gravavel: boolean, aviso: string|null }>} */
    carregar: () => serializar(async () => {
      await removerTemporariosAntigos();
      const atual = await examinar();
      if (atual.tipo === 'ausente') return { municipios: [], existe: false, gravavel: true, aviso: avisoDeQuarentena };
      if (atual.tipo === 'ok') {
        const retiradas = atual.semPrefeitura.length;
        const aviso = retiradas ? `${retiradas} unidade(s) sem prefeitura da seleção salva não foram carregadas.` : avisoDeQuarentena;
        return { municipios: atual.municipios, existe: true, gravavel: true, aviso };
      }
      if (atual.tipo === 'versao-desconhecida') return { municipios: [], existe: true, gravavel: false, aviso: AVISO_DE_VERSAO };
      if (atual.tipo === 'ilegivel') return { municipios: [], existe: true, gravavel: false, aviso: avisoDeLeitura(atual.codigo) };
      try {
        avisoDeQuarentena = avisoDaCopia(atual.motivo, await porEmQuarentena());
      } catch (erro) {
        return {
          municipios: [], existe: true, gravavel: false,
          aviso: `O arquivo da seleção (${ARQUIVO_NA_TELA}) está inválido e não foi possível guardá-lo em quarentena (${erro.code ?? erro.message}). Ele não foi alterado, e a seleção feita nesta janela não será salva.`,
        };
      }
      return { municipios: [], existe: false, gravavel: true, aviso: avisoDeQuarentena };
    }),

    /** Grava a lista inteira. A validacao e feita antes de entrar na fila, para a ordem de chegada valer. */
    async salvar(lista) {
      const { municipios, semPrefeitura: recusadas } = validarMunicipios(lista, semPrefeitura);
      if (recusadas.length > 0) {
        throw new ErroDeSelecao(`${recusadas.map((m) => m.nome).join(', ')}: unidade sem prefeitura não pode ser selecionada.`, 400, 'SEM_PREFEITURA');
      }
      return serializar(async () => {
        const atual = await examinar();
        if (atual.tipo === 'versao-desconhecida') throw new ErroDeSelecao(AVISO_DE_VERSAO, 409, 'VERSAO_DESCONHECIDA');
        if (atual.tipo === 'ilegivel') throw new ErroDeSelecao(avisoDeLeitura(atual.codigo), 503, 'LEITURA');
        let aviso = null;
        try {
          if (atual.tipo === 'corrompido') aviso = avisoDaCopia(atual.motivo, await porEmQuarentena()).replace('e a seleção começou vazia', 'e a seleção desta janela foi gravada no lugar');
          await gravar(municipios);
        } catch (erro) {
          throw new ErroDeSelecao(`Não foi possível gravar o arquivo da seleção (${erro.code ?? erro.message}).`, 503, 'GRAVACAO');
        }
        avisoDeQuarentena = null;
        return { total: municipios.length, aviso };
      });
    },
  };
}
