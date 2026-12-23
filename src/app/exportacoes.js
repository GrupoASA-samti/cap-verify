/**
 * Pasta exportacoes/: o aplicativo NAO gera mais planilhas (resultados consultados nao sao gravados). Ela ainda pode ter
 * planilhas de versoes anteriores, que ficam como estao, e os relatorios da busca de dados pessoais. Aqui so se listam nome e
 * data, para o aviso dos arquivos com mais de 90 dias.
 */

import { stat, readdir } from 'node:fs/promises';
import path from 'node:path';
import { PADROES_SEM_APP_DADOS, pastaDasExportacoes as pastaConfiguradaDasExportacoes } from './caminhos.js';

/** O padrao de sempre (exportacoes/ do projeto), sem APP_DADOS nem EXPORT_DIR. A pasta em uso vem de pastaDasExportacoes(). */
export const PASTA_PADRAO_DAS_EXPORTACOES = PADROES_SEM_APP_DADOS.exportacoes;

export const NOME_VALIDO = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,120}\.xlsx$/;
/**
 * Relatorio da busca de dados pessoais de uma pessoa (Kit LGPD, Fase 5): JSON gravado em exportacoes/ pela ferramenta de linha
 * de comando. O nome NUNCA leva o termo buscado. A lista so o identifica pelo nome e pela data do arquivo.
 */
export const NOME_DE_RELATORIO_VALIDO = /^busca-dados-pessoais_\d{4}-\d{2}-\d{2}_\d{6}(?:_\d{1,3})?\.json$/;
export const TIPO_DA_PLANILHA = 'planilha';
export const TIPO_DO_RELATORIO_DE_BUSCA = 'relatorio-de-busca';

/** Pasta de exportacoes em uso: EXPORT_DIR (absoluto), senao <APP_DADOS>/exportacoes, senao a padrao (ver caminhos.js). */
export function pastaDasExportacoes() {
  return pastaConfiguradaDasExportacoes();
}

const doisDigitos = (n) => String(n).padStart(2, '0');

/** `busca-dados-pessoais_AAAA-MM-DD_HHMMSS` (sem extensao), na hora local. Nao leva o termo buscado. */
export function nomeBaseDoRelatorio(agora = new Date()) {
  const data = `${agora.getFullYear()}-${doisDigitos(agora.getMonth() + 1)}-${doisDigitos(agora.getDate())}`;
  const hora = `${doisDigitos(agora.getHours())}${doisDigitos(agora.getMinutes())}${doisDigitos(agora.getSeconds())}`;
  return `busca-dados-pessoais_${data}_${hora}`;
}

// ------------------------------------------------ aviso de exportacoes antigas
// Kit LGPD, Fase 4, decisao 1: depois de 90 dias o aplicativo LISTA e AVISA. E so informativo: nada aqui
// apaga, move ou abre arquivos (a exclusao manual aguarda a revisao juridica).
export const PRAZO_DE_AVISO_DAS_EXPORTACOES_EM_DIAS = 90;
const UM_DIA_EM_MS = 24 * 60 * 60 * 1000;

/**
 * Lista SO os metadados das exportacoes da pasta: nome e data do arquivo (data de modificacao, que e a da
 * criacao, porque o aplicativo nunca reescreve uma exportacao). Usa so `readdir` e `stat`: o conteudo dos
 * arquivos Excel nunca e aberto nem lido.
 * "Antiga" = MAIS de 90 dias. Exatamente 90 dias ainda esta dentro do prazo.
 *
 * @param {string} [pasta]
 * @param {{ agora?: Date }} [opcoes]
 * Alem das planilhas, identifica (SO pelo nome e pela data) os relatorios de busca de dados pessoais: cada item traz `tipo`
 * ('planilha' ou 'relatorio-de-busca'). Os relatorios entram em `total` e `antigas` como qualquer outro arquivo da pasta.
 *
 * @returns {Promise<{ prazoEmDias: number, total: number, antigas: number, arquivos: Array<{ nome: string, tipo: 'planilha'|'relatorio-de-busca', modificadoEm: string, idadeEmDias: number, antiga: boolean }> }>}
 */
export async function listarExportacoes(pasta = pastaDasExportacoes(), { agora = new Date() } = {}) {
  const limiteMs = PRAZO_DE_AVISO_DAS_EXPORTACOES_EM_DIAS * UM_DIA_EM_MS;
  let entradas;
  try {
    entradas = await readdir(pasta, { withFileTypes: true });
  } catch (erro) {
    if (erro.code === 'ENOENT') return { prazoEmDias: PRAZO_DE_AVISO_DAS_EXPORTACOES_EM_DIAS, total: 0, antigas: 0, arquivos: [] };
    throw erro;
  }
  const arquivos = [];
  for (const entrada of entradas) {
    // So arquivos comuns com nome de exportacao (o mesmo padrao do download) ou de relatorio de busca; pastas, atalhos e outros
    // arquivos ficam de fora.
    if (!entrada.isFile()) continue;
    const tipo = NOME_VALIDO.test(entrada.name) ? TIPO_DA_PLANILHA : NOME_DE_RELATORIO_VALIDO.test(entrada.name) ? TIPO_DO_RELATORIO_DE_BUSCA : null;
    if (tipo === null) continue;
    let info;
    try {
      info = await stat(path.join(pasta, entrada.name));
    } catch {
      continue; // sumiu entre a listagem e o stat
    }
    const idadeMs = agora.getTime() - info.mtimeMs;
    arquivos.push({
      nome: entrada.name,
      tipo,
      modificadoEm: new Date(info.mtimeMs).toISOString(),
      idadeEmDias: Math.max(0, Math.floor(idadeMs / UM_DIA_EM_MS)),
      antiga: idadeMs > limiteMs,
    });
  }
  arquivos.sort((a, b) => a.modificadoEm.localeCompare(b.modificadoEm) || a.nome.localeCompare(b.nome));
  return {
    prazoEmDias: PRAZO_DE_AVISO_DAS_EXPORTACOES_EM_DIAS,
    total: arquivos.length,
    antigas: arquivos.filter((a) => a.antiga).length,
    arquivos,
  };
}
