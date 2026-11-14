/**
 * Leitor minimo de shapefile de PONTOS (.shp) e da tabela de atributos (.dbf), sem dependencias (Node 18+).
 *
 * So le o que o arquivo "Localidades do Brasil 2022" do IBGE usa: geometria tipo ponto (1) e campos de
 * texto/numero do dBASE III. Tudo em memoria. A coordenada vem da GEOMETRIA do .shp (6 casas decimais);
 * os campos de latitude/longitude do .dbf tem so 4 casas e servem apenas de conferencia cruzada.
 */

export class ErroDeShapefile extends Error {
  constructor(mensagem) {
    super(mensagem);
    this.name = 'ErroDeShapefile';
  }
}

/** Le o .shp e devolve [longitude, latitude] por registro (null se o registro for vazio). */
export function lerPontos(shp) {
  if (!Buffer.isBuffer(shp) || shp.length < 100) throw new ErroDeShapefile('Arquivo .shp vazio ou pequeno demais.');
  if (shp.readInt32BE(0) !== 9994) throw new ErroDeShapefile('Arquivo .shp com assinatura invalida.');
  const tipo = shp.readInt32LE(32);
  if (tipo !== 1) throw new ErroDeShapefile(`Geometria tipo ${tipo} nao suportada (so ponto, tipo 1).`);
  const tamanhoDeclarado = shp.readInt32BE(24) * 2;
  if (tamanhoDeclarado !== shp.length) throw new ErroDeShapefile('Tamanho do .shp nao confere com o cabecalho (arquivo cortado?).');

  const pontos = [];
  for (let o = 100; o < shp.length; ) {
    if (o + 12 > shp.length) throw new ErroDeShapefile('Registro do .shp cortado.');
    const tamanho = shp.readInt32BE(o + 4) * 2;
    const tipoDoRegistro = shp.readInt32LE(o + 8);
    if (tipoDoRegistro === 0) pontos.push(null);
    else if (tipoDoRegistro === 1) {
      if (o + 28 > shp.length) throw new ErroDeShapefile('Ponto do .shp cortado.');
      pontos.push([shp.readDoubleLE(o + 12), shp.readDoubleLE(o + 20)]);
    } else throw new ErroDeShapefile(`Registro com geometria tipo ${tipoDoRegistro} no meio dos pontos.`);
    o += 8 + tamanho;
  }
  return pontos;
}

/**
 * Le o .dbf e devolve um objeto por registro, so com os campos pedidos (poupa memoria).
 * @param {Buffer} dbf
 * @param {string[]} campos nomes dos campos desejados
 * @param {{ codificacao?: string }} [opcoes]  codificacao declarada no .cpg (so UTF-8 e aceita)
 */
export function lerDbf(dbf, campos, { codificacao = 'UTF-8' } = {}) {
  if (String(codificacao).trim().toUpperCase() !== 'UTF-8') throw new ErroDeShapefile(`Codificacao "${codificacao}" nao suportada (so UTF-8).`);
  if (!Buffer.isBuffer(dbf) || dbf.length < 33) throw new ErroDeShapefile('Arquivo .dbf vazio ou pequeno demais.');
  const registros = dbf.readUInt32LE(4);
  const tamanhoDoCabecalho = dbf.readUInt16LE(8);
  const tamanhoDoRegistro = dbf.readUInt16LE(10);
  if (dbf.length < tamanhoDoCabecalho + registros * tamanhoDoRegistro) throw new ErroDeShapefile('Arquivo .dbf cortado (menos registros do que o cabecalho declara).');

  const definicoes = [];
  for (let o = 32; o < tamanhoDoCabecalho && dbf[o] !== 0x0d; o += 32) {
    definicoes.push({ nome: dbf.toString('latin1', o, o + 11).replace(/\0.*$/s, ''), tamanho: dbf[o + 16] });
  }
  const faltando = campos.filter((c) => !definicoes.some((d) => d.nome === c));
  if (faltando.length > 0) throw new ErroDeShapefile(`Campos ausentes no .dbf: ${faltando.join(', ')}.`);

  // posicao de cada campo dentro do registro (o primeiro byte e a marca de apagado)
  let deslocamento = 1;
  const posicoes = new Map();
  for (const d of definicoes) {
    posicoes.set(d.nome, { inicio: deslocamento, tamanho: d.tamanho });
    deslocamento += d.tamanho;
  }
  if (deslocamento !== tamanhoDoRegistro) throw new ErroDeShapefile('Soma dos campos do .dbf nao confere com o tamanho do registro.');

  const decodificador = new TextDecoder('utf-8', { fatal: true });
  const saida = new Array(registros);
  for (let i = 0; i < registros; i++) {
    const base = tamanhoDoCabecalho + i * tamanhoDoRegistro;
    const r = { _apagado: dbf[base] === 0x2a };
    for (const c of campos) {
      const { inicio, tamanho } = posicoes.get(c);
      try {
        r[c] = decodificador.decode(dbf.subarray(base + inicio, base + inicio + tamanho)).trim();
      } catch {
        throw new ErroDeShapefile(`Texto invalido (nao e UTF-8) no campo ${c}, registro ${i + 1}.`);
      }
    }
    saida[i] = r;
  }
  return saida;
}
