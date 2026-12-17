/**
 * ATALHOS POR USUARIO para o aplicativo instalado. Vai DENTRO do pacote. Dois usos, ambos pelo instalar-e-abrir.cmd: instalar COM
 * atalho (instalar.js --com-atalho) e, com a versao ja instalada, so garantir o atalho (criar-atalho.js).
 *
 * O .lnk e escrito aqui, byte a byte (formato [MS-SHLLINK]): sem PowerShell, Windows Script Host, administrador, rede ou
 * dependencia. O unico outro processo e a leitura do caminho da Area de trabalho, em area-de-trabalho.js. Aponta para o iniciar.cmd da pasta instalada, que e o mesmo caminho em todas as versoes: o atalho continua
 * valendo depois de atualizar e abri-lo nunca reinstala nada.
 *
 * So CRIA arquivo novo (modo exclusivo), no Menu Iniciar e na Area de trabalho do usuario. E tudo ou nada: pasta ausente, arquivo
 * alheio com o mesmo nome, gravacao recusada ou atalho que nao esta la depois de gravado = falha, e quem chama nao abre o
 * aplicativo. Na primeira recusa para: nao tenta o outro local nem outro meio, e desfaz o que esta mesma execucao tinha criado.
 * Numa instalacao ou atualizacao, os atalhos sao o ultimo passo dela: se falharem, o instalador desfaz a instalacao.
 */

import { readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { localizarAreaDeTrabalho } from './area-de-trabalho.js';
import { CODIGOS_DA_INSTALACAO, NOME_DA_PASTA_DO_PROGRAMA, NOME_DA_VERSAO_ATUAL, instalar } from './instalacao.js';

export const NOME_DO_ATALHO = 'Consulta de Prefeituras';

const utf16 = (texto) => Buffer.from(`${texto}\0`, 'utf16le');
const ansi = (texto) => Buffer.from(`${texto.replace(/[^\x20-\x7e]/g, '?')}\0`, 'latin1');

/** Cabecalho ShellLinkHeader: IDList, LinkInfo, nome, pasta de trabalho, textos em Unicode. Sem datas: os bytes sao sempre os mesmos. */
function cabecalho() {
  const b = Buffer.alloc(76);
  b.writeUInt32LE(0x4c, 0);
  Buffer.from('0114020000000000c000000000000046', 'hex').copy(b, 4);
  b.writeUInt32LE(0x97, 20);
  b.writeUInt32LE(0x20, 24); // arquivo comum
  b.writeUInt32LE(1, 60); // janela normal
  return b;
}

/** LinkTargetIDList: Este Computador > unidade > pastas > arquivo. O Windows nao abre o atalho so com o LinkInfo. */
function listaDoAlvo(alvo) {
  const item = (dados) => {
    const tamanho = Buffer.alloc(2);
    tamanho.writeUInt16LE(dados.length + 2);
    return Buffer.concat([tamanho, dados]);
  };
  const esteComputador = Buffer.from('1f50e04fd020ea3a6910a2d808002b30309d', 'hex');
  const unidade = Buffer.alloc(23);
  unidade[0] = 0x2f;
  unidade.write(alvo.slice(0, 3), 1, 'latin1');
  const partes = alvo.slice(3).split('\\');
  const itens = partes.map((nome, i) => {
    const arquivo = i === partes.length - 1;
    const inicio = Buffer.alloc(12);
    inicio[0] = arquivo ? 0x36 : 0x35;
    inicio.writeUInt16LE(arquivo ? 0x20 : 0x10, 10);
    return item(Buffer.concat([inicio, utf16(nome)]));
  });
  const lista = Buffer.concat([item(esteComputador), item(unidade), ...itens, Buffer.alloc(2)]);
  const tamanho = Buffer.alloc(2);
  tamanho.writeUInt16LE(lista.length);
  return Buffer.concat([tamanho, lista]);
}

function informacaoDoAlvo(alvo) {
  const volume = Buffer.alloc(17);
  volume.writeUInt32LE(17, 0);
  volume.writeUInt32LE(3, 4); // disco fixo
  volume.writeUInt32LE(16, 12);
  const partes = [volume, ansi(alvo), ansi(''), utf16(alvo), utf16('')];
  const posicoes = [];
  let fim = 0x24;
  for (const parte of partes) {
    posicoes.push(fim);
    fim += parte.length;
  }
  const inicio = Buffer.alloc(0x24);
  [fim, 0x24, 1, posicoes[0], posicoes[1], 0, posicoes[2], posicoes[3], posicoes[4]].forEach((valor, i) => inicio.writeUInt32LE(valor, i * 4));
  return Buffer.concat([inicio, ...partes]);
}

function texto(valor) {
  const b = Buffer.alloc(2 + valor.length * 2);
  b.writeUInt16LE(valor.length, 0);
  b.write(valor, 2, 'utf16le');
  return b;
}

/** Os bytes do .lnk para um alvo em disco local (C:\...). */
export function bytesDoAtalho(alvo) {
  if (!/^[A-Za-z]:\\[^\\]/.test(alvo)) throw new Error(`o alvo do atalho precisa estar num disco local: ${alvo}`);
  return Buffer.concat([
    cabecalho(), listaDoAlvo(alvo), informacaoDoAlvo(alvo), texto(NOME_DO_ATALHO), texto(path.win32.dirname(alvo)), Buffer.alloc(4),
  ]);
}

/** Os dois locais do atalho. `areaDeTrabalho` e o caminho configurado no Windows (ver area-de-trabalho.js). */
export function locaisDoAtalho(env, areaDeTrabalho) {
  return [
    { onde: 'Menu Iniciar', pasta: env.APPDATA && path.join(env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs') },
    { onde: 'Área de trabalho', pasta: areaDeTrabalho },
  ];
}

const ePasta = (caminho) => stat(caminho).then((s) => s.isDirectory(), () => false);

/**
 * Confere, SEM GRAVAR NADA, se os dois atalhos podem ser criados: acha a Area de trabalho, ve se as pastas existem e se o nome
 * esta livre (ou ja e o nosso atalho). `gravar` e `localizar` sao injetaveis para os testes.
 * @returns {Promise<null | { atalhos: string[], criar: () => Promise<boolean> }>} null = parar (o motivo foi para o log).
 *   `criar` grava os que faltam e confere os dois; devolve false (desfazendo o que criou) se algo der errado.
 */
export async function prepararAtalhos({ env = process.env, log = () => {}, gravar = writeFile, localizar = localizarAreaDeTrabalho } = {}) {
  const parar = (mensagem, valor = null) => {
    log(mensagem);
    return valor;
  };
  let alvo;
  let bytes;
  let areaDeTrabalho;
  try {
    if (!env.LOCALAPPDATA) throw new Error('LOCALAPPDATA ausente');
    alvo = path.join(env.LOCALAPPDATA, 'Programs', NOME_DA_PASTA_DO_PROGRAMA, NOME_DA_VERSAO_ATUAL, 'iniciar.cmd');
    bytes = bytesDoAtalho(alvo);
    areaDeTrabalho = await localizar({ env });
  } catch (erro) {
    return parar(`O atalho não pode ser criado: ${erro.message}. Se foi um bloqueio, não tente contornar: avise quem administra o computador.`);
  }
  const eONosso = (caminho) => readFile(caminho).then((conteudo) => conteudo.equals(bytes), () => false);

  const atalhos = [];
  const faltam = [];
  for (const { onde, pasta } of locaisDoAtalho(env, areaDeTrabalho)) {
    if (!pasta || !await ePasta(pasta)) return parar(`Atalho (${onde}): a pasta não está disponível${pasta ? ` (${pasta})` : ''}. Nada foi criado.`);
    const caminho = path.join(pasta, `${NOME_DO_ATALHO}.lnk`);
    atalhos.push(caminho);
    if (!await stat(caminho).then(() => true, (erro) => erro.code !== 'ENOENT')) faltam.push({ onde, caminho });
    else if (!await eONosso(caminho)) return parar(`Atalho (${onde}): já existe outro arquivo chamado "${NOME_DO_ATALHO}.lnk" em ${pasta}. Ele não foi alterado e nada foi criado.`);
  }

  const criar = async () => {
    const criados = [];
    const desfazer = async (mensagem) => {
      for (const criado of criados) {
        await rm(criado, { force: true }).catch(() => log(`Ficou um atalho já criado, que não pôde ser removido: ${criado}`));
      }
      return parar(`${mensagem} Se foi um bloqueio, não tente contornar: avise quem administra o computador.`, false);
    };
    if (!await stat(alvo).then((s) => s.isFile(), () => false)) return desfazer(`O atalho não foi criado: o aplicativo instalado não foi encontrado em ${alvo}.`);
    for (const { onde, caminho } of faltam) {
      try {
        await gravar(caminho, bytes, { flag: 'wx' });
        criados.push(caminho);
      } catch (erro) {
        return desfazer(`Atalho (${onde}): o Windows não deixou criar (${erro.code ?? erro.message}).`);
      }
      if (!await eONosso(caminho)) return desfazer(`Atalho (${onde}): o arquivo não está lá, ou está diferente, logo depois de gravado.`);
    }
    for (const caminho of atalhos) {
      if (!await eONosso(caminho)) return desfazer(`O atalho não confere: ${caminho}.`);
    }
    return parar(criados.length > 0 ? `Atalho "${NOME_DO_ATALHO}" criado e conferido.` : `Atalho "${NOME_DO_ATALHO}" já existia e foi conferido.`, true);
  };
  return { atalhos, criar };
}

/**
 * Com o aplicativo JA instalado: garante os dois atalhos, ou nenhum dos que faltavam.
 * @returns {Promise<{ codigo: number, atalhos: string[] }>} codigo 0 = os dois existem e sao nossos; 1 = parar
 */
export async function criarAtalhos(opcoes = {}) {
  const preparados = await prepararAtalhos(opcoes);
  if (!preparados || !await preparados.criar()) return { codigo: 1, atalhos: [] };
  return { codigo: 0, atalhos: preparados.atalhos };
}

/**
 * Instala (ou atualiza) com os atalhos como ultimo passo. Se nao da para cria-los, nada e instalado; se falham depois de a versao
 * nova estar no lugar, o instalador a tira e recoloca a anterior.
 * @returns {Promise<{ codigo: number, destino: string|null, anterior: string|null }>} `codigo` segue CODIGOS_DA_INSTALACAO
 */
export async function instalarComAtalho({ env = process.env, log = () => {}, gravar, localizar, ...opcoes }) {
  const preparados = await prepararAtalhos({ env, log, gravar, localizar });
  if (!preparados) {
    log('Nada foi instalado nem alterado.');
    return { codigo: CODIGOS_DA_INSTALACAO.semAtalho, destino: null, anterior: null };
  }
  return instalar({ ...opcoes, env, log, aoColocar: preparados.criar });
}
