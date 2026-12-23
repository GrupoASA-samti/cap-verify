/**
 * Aviso de arquivos em QUARENTENA com mais de 90 dias (Kit LGPD, Fase 4, decisao 2). SO informativo.
 *
 * O que e a quarentena: quando um arquivo de dados esta invalido e ha copia valida, o aplicativo o RENOMEIA
 * (nunca apaga) para a raiz da pasta de dados (dados/ ou DADOS_DIR), com a data da quarentena no nome:
 *   - conferencias manuais: transferegov-manual.corrompido-AAAAMMDD-HHMMSS-mmm.json  (UTC; so de versoes anteriores, que gravavam conferencias)
 *   - contador do Google:   rotas-google-contador.corrompido-<milissegundos>.json      (rotas-contador.js)
 *
 * Este modulo so LISTA esses nomes com `readdir`: nao abre, nao le, nao faz stat, nao move, nao restaura, nao
 * altera e nao apaga nenhum arquivo. A data usada e a do NOME (a da quarentena): renomear preserva a data de
 * modificacao antiga do arquivo, entao ela nao serve. "Antigo" = MAIS de 90 dias; exatamente 90 dias ainda
 * esta no prazo. A exclusao aguarda a revisao juridica e NAO existe aqui.
 */

import { readdir } from 'node:fs/promises';

export const PRAZO_DE_AVISO_DA_QUARENTENA_EM_DIAS = 90;
const UM_DIA_EM_MS = 24 * 60 * 60 * 1000;

const PADRAO_DAS_CONFERENCIAS = /^transferegov-manual\.corrompido-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})-(\d{3})\.json$/;
const PADRAO_DO_CONTADOR = /^rotas-google-contador\.corrompido-(\d{13})\.json$/;

/** Data da quarentena lida do nome, ou null se o nome nao for de quarentena (ou a data for impossivel). */
export function dataDaQuarentenaPeloNome(nome) {
  const c = PADRAO_DAS_CONFERENCIAS.exec(nome);
  if (c) {
    const [ano, mes, dia, hora, minuto, segundo, ms] = c.slice(1).map(Number);
    const data = new Date(Date.UTC(ano, mes - 1, dia, hora, minuto, segundo, ms));
    const confere = data.getUTCFullYear() === ano && data.getUTCMonth() === mes - 1 && data.getUTCDate() === dia &&
      data.getUTCHours() === hora && data.getUTCMinutes() === minuto && data.getUTCSeconds() === segundo;
    return confere ? { origem: 'conferencias', data } : null;
  }
  const r = PADRAO_DO_CONTADOR.exec(nome);
  if (r) {
    const data = new Date(Number(r[1]));
    return Number.isNaN(data.getTime()) ? null : { origem: 'contador', data };
  }
  return null;
}

/**
 * @param {string} pasta  pasta dos dados (dados/ ou DADOS_DIR)
 * @param {{ agora?: Date }} [opcoes]
 * @returns {Promise<{ prazoEmDias: number, total: number, antigos: number, arquivos: Array<{ nome: string, origem: 'conferencias'|'contador', quarentenaEm: string, idadeEmDias: number, antigo: boolean }> }>}
 */
export async function listarQuarentena(pasta, { agora = new Date() } = {}) {
  const vazio = { prazoEmDias: PRAZO_DE_AVISO_DA_QUARENTENA_EM_DIAS, total: 0, antigos: 0, arquivos: [] };
  let entradas;
  try {
    entradas = await readdir(pasta, { withFileTypes: true });
  } catch (erro) {
    if (erro.code === 'ENOENT') return vazio;
    throw erro;
  }
  const limiteMs = PRAZO_DE_AVISO_DA_QUARENTENA_EM_DIAS * UM_DIA_EM_MS;
  const arquivos = [];
  for (const entrada of entradas) {
    if (!entrada.isFile()) continue; // so arquivos comuns da raiz (pastas e atalhos ficam de fora)
    const info = dataDaQuarentenaPeloNome(entrada.name);
    if (!info) continue;
    const idadeMs = agora.getTime() - info.data.getTime();
    arquivos.push({
      nome: entrada.name,
      origem: info.origem,
      quarentenaEm: info.data.toISOString(),
      idadeEmDias: Math.max(0, Math.floor(idadeMs / UM_DIA_EM_MS)),
      antigo: idadeMs > limiteMs,
    });
  }
  arquivos.sort((a, b) => a.quarentenaEm.localeCompare(b.quarentenaEm) || a.nome.localeCompare(b.nome));
  return { ...vazio, total: arquivos.length, antigos: arquivos.filter((a) => a.antigo).length, arquivos };
}
