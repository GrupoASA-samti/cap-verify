/**
 * LEITURA das conferencias manuais antigas do Transferegov (funcionalidade retirada em 22/12/2026). O aplicativo nao grava,
 * altera nem apaga esses registros, e o servidor nao carrega este modulo: so a busca de dados pessoais (linha de comando)
 * le o arquivo que ainda exista em <dados>/transferegov-manual.json, para localizar dados de uma pessoa.
 */

import { createHash } from 'node:crypto';
import { ESTADOS, LIMITES, validarEntrada } from './manual-modelo.js';

export const FORMATO_DO_ARQUIVO = 1;
export const NOME_DO_ARQUIVO = 'transferegov-manual.json';
export const NOME_DA_PASTA_DE_COPIAS = 'copias';

export const calcularHash = (registros) => createHash('sha256').update(JSON.stringify(registros)).digest('hex');

/** Valida o texto de um arquivo de dados. Devolve { ok, registros } ou { ok: false, motivo }. */
export function validarConteudo(texto) {
  let dados;
  try {
    dados = JSON.parse(texto);
  } catch (erro) {
    return { ok: false, motivo: `JSON inválido (${erro.message.slice(0, 60)})` };
  }
  if (dados === null || typeof dados !== 'object' || Array.isArray(dados)) return { ok: false, motivo: 'conteúdo não é um objeto' };
  if (dados.formato !== FORMATO_DO_ARQUIVO) return { ok: false, motivo: `formato não suportado (${JSON.stringify(dados.formato)})` };
  const registros = dados.registros;
  if (registros === null || typeof registros !== 'object' || Array.isArray(registros)) return { ok: false, motivo: 'registros ausentes' };
  if (dados.verificacao?.algoritmo !== 'sha256' || typeof dados.verificacao?.valor !== 'string') return { ok: false, motivo: 'verificação ausente' };
  if (dados.verificacao.valor !== calcularHash(registros)) return { ok: false, motivo: 'a verificação (hash) não confere: arquivo alterado ou corrompido' };

  for (const [codigo, registro] of Object.entries(registros)) {
    if (!/^\d{7}$/.test(codigo)) return { ok: false, motivo: `código inválido: ${codigo.slice(0, 20)}` };
    const historico = registro?.historico;
    if (!Number.isInteger(registro?.versao) || !Array.isArray(historico) || historico.length !== registro.versao || historico.length === 0) {
      return { ok: false, motivo: `registro ${codigo} com versão ou histórico inconsistente` };
    }
    if (historico.length > LIMITES.revisoesMaximas) return { ok: false, motivo: `registro ${codigo} com revisões demais` };
    for (const [i, entrada] of historico.entries()) {
      if (entrada?.versao !== i + 1 || typeof entrada.registradoEm !== 'string' || Number.isNaN(Date.parse(entrada.registradoEm))) {
        return { ok: false, motivo: `registro ${codigo}, revisão ${i + 1} inválida` };
      }
      if (entrada.acao === 'retirar') {
        if (entrada.dados !== null) return { ok: false, motivo: `registro ${codigo}, revisão ${i + 1}: retirada com dados` };
        continue;
      }
      if (entrada.acao !== 'registrar' || entrada.dados === null || typeof entrada.dados !== 'object' || entrada.dados.situacao === ESTADOS.NAO_CONFERIDO) {
        return { ok: false, motivo: `registro ${codigo}, revisão ${i + 1}: ação ou dados inválidos` };
      }
      // Releitura: os dados gravados precisam passar pelas mesmas regras (sem a trava de "data no futuro").
      const releitura = validarEntrada(entrada.dados, { hojeIso: '9999-12-31', anoMaximoDeOcorrencia: 9999 });
      if (!releitura.ok) return { ok: false, motivo: `registro ${codigo}, revisão ${i + 1}: dados inválidos (${releitura.erros[0].campo})` };
    }
  }
  return { ok: true, registros };
}
