/**
 * Leitor minimo de ZIP (so em memoria), sem dependencias: usa apenas `node:zlib` (Node 18+).
 *
 * Suporta os metodos 0 (armazenado) e 8 (deflate), que sao os do arquivo do IBGE. Confere tamanho e
 * CRC-32 de cada entrada lida. Nada e extraido para o disco: o chamador pede as entradas por nome exato
 * (nenhum caminho vindo do arquivo e usado para gravar nada). Recusa ZIP64, criptografia e entradas
 * grandes demais (protecao contra "zip bomb").
 */

import { inflateRawSync } from 'node:zlib';

export class ErroDeZip extends Error {
  constructor(mensagem) {
    super(mensagem);
    this.name = 'ErroDeZip';
  }
}

const TABELA_CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

/** CRC-32 (o mesmo do ZIP). */
export function crc32(buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) c = TABELA_CRC[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const ASSINATURA_FIM = 0x06054b50;
const ASSINATURA_CENTRAL = 0x02014b50;
const ASSINATURA_LOCAL = 0x04034b50;

/**
 * Le as entradas pedidas.
 * @param {Buffer} zip
 * @param {{ nomes: string[], maximoDescompactadoEmBytes?: number }} opcoes  nomes EXATOS das entradas (sem pasta)
 * @returns {Map<string, Buffer>} so as entradas encontradas; falta de uma entrada pedida e erro
 */
export function lerEntradasDoZip(zip, { nomes, maximoDescompactadoEmBytes = 300 * 1024 * 1024 }) {
  if (!Buffer.isBuffer(zip) || zip.length < 22) throw new ErroDeZip('Arquivo ZIP vazio ou pequeno demais.');

  // Registro de fim do diretorio central: procura de tras para frente (comentario de ate 65.535 bytes).
  let fim = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 65_535); i--) {
    if (zip.readUInt32LE(i) === ASSINATURA_FIM) {
      fim = i;
      break;
    }
  }
  if (fim < 0) throw new ErroDeZip('Fim do diretorio central do ZIP nao encontrado (arquivo cortado ou nao e ZIP).');

  const totalDeEntradas = zip.readUInt16LE(fim + 10);
  const tamanhoDoCentral = zip.readUInt32LE(fim + 12);
  const inicioDoCentral = zip.readUInt32LE(fim + 16);
  if (totalDeEntradas === 0xffff || tamanhoDoCentral === 0xffffffff || inicioDoCentral === 0xffffffff) {
    throw new ErroDeZip('ZIP64 nao e suportado.');
  }
  if (inicioDoCentral + tamanhoDoCentral > zip.length) throw new ErroDeZip('Diretorio central do ZIP fora do arquivo.');

  const entradas = new Map();
  let o = inicioDoCentral;
  for (let n = 0; n < totalDeEntradas; n++) {
    if (o + 46 > zip.length || zip.readUInt32LE(o) !== ASSINATURA_CENTRAL) throw new ErroDeZip('Diretorio central do ZIP corrompido.');
    const flags = zip.readUInt16LE(o + 8);
    const metodo = zip.readUInt16LE(o + 10);
    const crc = zip.readUInt32LE(o + 16);
    const tamanhoComprimido = zip.readUInt32LE(o + 20);
    const tamanhoReal = zip.readUInt32LE(o + 24);
    const tamanhoDoNome = zip.readUInt16LE(o + 28);
    const tamanhoDoExtra = zip.readUInt16LE(o + 30);
    const tamanhoDoComentario = zip.readUInt16LE(o + 32);
    const deslocamentoLocal = zip.readUInt32LE(o + 42);
    const nome = zip.toString('utf8', o + 46, o + 46 + tamanhoDoNome);
    o += 46 + tamanhoDoNome + tamanhoDoExtra + tamanhoDoComentario;
    entradas.set(nome, { flags, metodo, crc, tamanhoComprimido, tamanhoReal, deslocamentoLocal });
  }

  const saida = new Map();
  let totalDescompactado = 0;
  for (const nome of nomes) {
    const e = entradas.get(nome);
    if (!e) throw new ErroDeZip(`O ZIP nao tem a entrada esperada "${nome}".`);
    if (e.flags & 0x1) throw new ErroDeZip(`A entrada "${nome}" esta criptografada.`);
    if (e.tamanhoReal === 0xffffffff || e.tamanhoComprimido === 0xffffffff) throw new ErroDeZip('ZIP64 nao e suportado.');
    totalDescompactado += e.tamanhoReal;
    if (totalDescompactado > maximoDescompactadoEmBytes) throw new ErroDeZip('O conteudo descompactado do ZIP passa do limite permitido.');

    const l = e.deslocamentoLocal;
    if (l + 30 > zip.length || zip.readUInt32LE(l) !== ASSINATURA_LOCAL) throw new ErroDeZip(`Cabecalho local da entrada "${nome}" invalido.`);
    const inicioDosDados = l + 30 + zip.readUInt16LE(l + 26) + zip.readUInt16LE(l + 28);
    if (inicioDosDados + e.tamanhoComprimido > zip.length) throw new ErroDeZip(`Dados da entrada "${nome}" passam do fim do arquivo.`);
    const comprimido = zip.subarray(inicioDosDados, inicioDosDados + e.tamanhoComprimido);

    let dados;
    if (e.metodo === 0) dados = Buffer.from(comprimido);
    else if (e.metodo === 8) {
      try {
        dados = inflateRawSync(comprimido, { maxOutputLength: e.tamanhoReal + 1 });
      } catch (erro) {
        throw new ErroDeZip(`Falha ao descompactar "${nome}": ${erro.code ?? 'erro de deflate'}.`);
      }
    } else throw new ErroDeZip(`Metodo de compressao ${e.metodo} nao suportado em "${nome}".`);

    if (dados.length !== e.tamanhoReal) throw new ErroDeZip(`Tamanho de "${nome}" nao confere com o diretorio central.`);
    if (crc32(dados) !== e.crc) throw new ErroDeZip(`CRC-32 de "${nome}" nao confere (arquivo corrompido).`);
    saida.set(nome, dados);
  }
  return saida;
}
