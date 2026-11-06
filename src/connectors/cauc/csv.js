/**
 * Leitura do CSV "Relatorio da situacao dos municipios no CAUC".
 *
 * Estrutura observada no arquivo real (06/11/2026) e coerente com os
 * metadados oficiais:
 *   - linhas 1 a 3: "Data da Pesquisa: dd/mm/aaaa", "Tipo de Ente: ...",
 *     "Abrangencia: CNPJ principal dos Entes Federados";
 *   - depois, o cabecalho: UF; Nome do Ente Federado; Codigo IBGE; Codigo
 *     SIAFI; Regiao; Populacao; Fonte; 1.1; 1.2; ...; 5.7;
 *   - separador ";", campos entre aspas duplas;
 *   - NAO e UTF-8: o arquivo real vem em Windows-1252/Latin-1 (acentos como
 *     bytes unicos). O conector tenta UTF-8 estrito e, se falhar, usa
 *     Windows-1252, registrando qual foi usada.
 *
 * O cabecalho e localizado pelo CONTEUDO (a linha cujas primeiras colunas,
 * sem acento e em maiusculas, sao UF / NOME DO ENTE FEDERADO / CODIGO IBGE),
 * sem presumir numero de linha nem posicao de coluna.
 */

import { ITENS_DO_EXTRATO } from './itens.js';

export function decodificarTexto(buffer) {
  try {
    const texto = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    return { texto: texto.replace(/^﻿/, ''), codificacao: 'utf-8' };
  } catch {
    return { texto: new TextDecoder('windows-1252').decode(buffer), codificacao: 'windows-1252' };
  }
}

/** Parser CSV simples (separador configuravel, aspas duplas, "" como aspas literais). */
export function lerCsv(texto, separador = ';') {
  const linhas = [];
  let campo = '';
  let linha = [];
  let dentroDeAspas = false;

  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (dentroDeAspas) {
      if (c === '"') {
        if (texto[i + 1] === '"') {
          campo += '"';
          i++;
        } else {
          dentroDeAspas = false;
        }
      } else {
        campo += c;
      }
    } else if (c === '"') {
      dentroDeAspas = true;
    } else if (c === separador) {
      linha.push(campo);
      campo = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && texto[i + 1] === '\n') i++;
      linha.push(campo);
      linhas.push(linha);
      linha = [];
      campo = '';
    } else {
      campo += c;
    }
  }
  if (campo !== '' || linha.length > 0) {
    linha.push(campo);
    linhas.push(linha);
  }
  return linhas.filter((l) => !(l.length === 1 && l[0].trim() === ''));
}

function normalizar(texto) {
  return String(texto ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** "dd/mm/aa" ou "dd/mm/aaaa" -> { iso, dataBr } ou null. Ano de 2 digitos = 2000 + aa. */
export function lerDataCauc(valor) {
  const m = /^(\d{2})\/(\d{2})\/(\d{2}|\d{4})$/.exec(String(valor ?? '').trim());
  if (!m) return null;
  const dia = Number(m[1]);
  const mes = Number(m[2]);
  const ano = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  const d = new Date(Date.UTC(ano, mes - 1, dia));
  if (d.getUTCFullYear() !== ano || d.getUTCMonth() !== mes - 1 || d.getUTCDate() !== dia) return null;
  const iso = `${String(ano).padStart(4, '0')}-${m[2]}-${m[1]}`;
  return {
    iso,
    dataBr: `${m[1]}/${m[2]}/${String(ano).padStart(4, '0')}`,
    anoInterpretadoDeDoisDigitos: m[3].length === 2,
  };
}

/**
 * Localiza o cabecalho e as linhas de dados.
 * @returns {{ ok: true, cabecalho: string[], indiceDoCabecalho: number, linhasDeDados: string[][],
 *   preambulo: string[], colunas: object } | { ok: false, motivo: string, primeirasLinhas: string[][] }}
 */
export function localizarTabela(linhas) {
  const indice = linhas.findIndex((l) => {
    const n = l.map(normalizar);
    return n[0] === 'UF' && n[1] === 'NOME DO ENTE FEDERADO' && n[2] === 'CODIGO IBGE';
  });

  if (indice === -1) {
    return {
      ok: false,
      motivo:
        'Nao encontrei a linha de cabecalho (UF; Nome do Ente Federado; Codigo IBGE; ...) no CSV do CAUC.',
      primeirasLinhas: linhas.slice(0, 6),
    };
  }

  const cabecalho = linhas[indice].map((c) => c.trim());
  const posicao = (rotuloNormalizado) =>
    cabecalho.findIndex((c) => normalizar(c) === rotuloNormalizado);

  const colunas = {
    uf: posicao('UF'),
    nome: posicao('NOME DO ENTE FEDERADO'),
    codigoIbge: posicao('CODIGO IBGE'),
    codigoSiafi: posicao('CODIGO SIAFI'),
    regiao: posicao('REGIAO'),
    populacao: posicao('POPULACAO'),
    fonte: posicao('FONTE'),
  };

  const itens = [];
  const naoReconhecidas = [];
  cabecalho.forEach((rotulo, i) => {
    if (Object.values(colunas).includes(i)) return;
    if (Object.prototype.hasOwnProperty.call(ITENS_DO_EXTRATO, rotulo)) {
      itens.push({ indice: i, item: rotulo });
    } else {
      naoReconhecidas.push({ indice: i, rotulo });
    }
  });

  const obrigatorias = ['uf', 'nome', 'codigoIbge'];
  const faltando = obrigatorias.filter((k) => colunas[k] === -1);
  if (faltando.length > 0) {
    return {
      ok: false,
      motivo: `Cabecalho do CSV do CAUC sem as colunas esperadas: ${faltando.join(', ')}.`,
      primeirasLinhas: linhas.slice(indice, indice + 3),
    };
  }

  return {
    ok: true,
    cabecalho,
    indiceDoCabecalho: indice,
    preambulo: linhas.slice(0, indice).map((l) => l.join(';')),
    linhasDeDados: linhas.slice(indice + 1),
    colunas: { ...colunas, itens, naoReconhecidas },
  };
}

/**
 * Separa as linhas de DADOS (as que tem um codigo IBGE de 7 digitos) das
 * demais linhas depois do cabecalho (no arquivo real, uma legenda "Codigo do
 * Itens; Exigencia" no fim). Devolve tambem os codigos de item da legenda.
 */
export function separarDadosELegenda(linhasDepoisDoCabecalho, indiceDoCodigo) {
  const dados = [];
  const outras = [];
  for (const l of linhasDepoisDoCabecalho) {
    if (/^\d{7}$/.test(String(l[indiceDoCodigo] ?? '').trim())) dados.push(l);
    else outras.push(l);
  }
  const codigosDeItemNaLegenda = outras
    .map((l) => String(l[0] ?? '').trim())
    .filter((c) => /^\d+(\.\d+)+$/.test(c));
  return { dados, outras, codigosDeItemNaLegenda };
}

/** Le "Data da Pesquisa: dd/mm/aaaa", "Tipo de Ente: X", "Abrangencia: X" do preambulo. */
export function lerPreambulo(preambulo) {
  const achar = (prefixo) => {
    const linha = preambulo.find((l) => normalizar(l).startsWith(normalizar(prefixo)));
    return linha ? linha.slice(linha.indexOf(':') + 1).trim() : null;
  };
  const dataTexto = achar('Data da Pesquisa');
  return {
    dataDaPesquisa: dataTexto ? lerDataCauc(dataTexto) : null,
    dataDaPesquisaTexto: dataTexto,
    tipoDeEnte: achar('Tipo de Ente'),
    abrangencia: achar('Abrang'),
  };
}
