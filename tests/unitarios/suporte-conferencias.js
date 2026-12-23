// Apoio de teste (nao e um teste): grava um arquivo de conferencias ANTIGO e ficticio, no formato que o aplicativo usava.
// O aplicativo so LE esse formato (manual-leitura.js); quem grava aqui e so o teste, em pasta temporaria.
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { FORMATO_DO_ARQUIVO, NOME_DO_ARQUIVO, calcularHash } from '../../src/app/manual-leitura.js';

export function criarArmazenamento({ pasta }) {
  const arquivo = path.join(pasta, NOME_DO_ARQUIVO);
  return {
    async salvar(codigo, valor) {
      const registros = await readFile(arquivo, 'utf8').then((t) => JSON.parse(t).registros, () => ({}));
      const historico = registros[codigo]?.historico ?? [];
      const versao = historico.length + 1;
      const { acao, responsavel, motivoDaAlteracao = null, dados } = valor;
      registros[codigo] = { versao, historico: [...historico, { versao, registradoEm: new Date().toISOString(), acao, responsavel, motivoDaAlteracao, dados }] };
      await writeFile(arquivo, JSON.stringify({ formato: FORMATO_DO_ARQUIVO, verificacao: { algoritmo: 'sha256', valor: calcularHash(registros) }, registros }, null, 2));
    },
  };
}
