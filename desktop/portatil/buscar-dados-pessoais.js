/**
 * PACOTE PORTATIL / INSTALADO: ponto de entrada de buscar-dados-pessoais.cmd (Kit LGPD, Fase 5, versao inicial). Roda com o Node
 * do proprio pacote (runtime/node.exe): nao precisa de npm nem de Node no computador.
 *
 * Usa as MESMAS pastas do aplicativo empacotado: a raiz APP_DADOS (variavel, se definida) ou %LOCALAPPDATA%\ConsultaPrefeituras,
 * com a mesma recusa de uma raiz dentro do pacote (ver pastaDeDadosUsuario em lancar.js). Somente leitura das conferencias;
 * grava um relatorio JSON novo em <raiz>\exportacoes. Nao abre o aplicativo, nao inicia servidor, nao usa rede, nao le .env e
 * nao usa PowerShell nem outros programas. O termo e pedido no terminal, nunca como argumento.
 */

import path from 'node:path';
import { ErroDeCaminhos, pastaDasExportacoes, pastaDosDados } from '../../src/app/caminhos.js';
import { executarBusca } from '../../src/app/busca-dados-pessoais-cli.js';
import { lerVersaoDoApp } from '../../src/app/versao.js';
import { RAIZ_DO_APP, pastaDeDadosDoUsuario } from './lancar.js';

try {
  const raiz = pastaDeDadosDoUsuario(process.env, path.dirname(RAIZ_DO_APP));
  // So a raiz decide as pastas (como no servidor do pacote): DADOS_DIR, EXPORT_DIR etc. do ambiente nao valem aqui.
  const ambiente = { APP_DADOS: raiz };
  const resultado = await executarBusca({
    pastaDosDados: pastaDosDados(ambiente),
    pastaDasExportacoes: pastaDasExportacoes(ambiente),
    entrada: process.stdin,
    saida: process.stdout,
    argumentos: process.argv.slice(2),
    versao: lerVersaoDoApp(),
  });
  process.exitCode = resultado.codigo;
} catch (erro) {
  // Mensagens de pastaDeDadosDoUsuario e de caminhos.js sao fixas (nao repetem valores).
  if (!(erro instanceof ErroDeCaminhos) && !/^(Não foi possível descobrir|A pasta de dados não pode)/.test(erro?.message ?? '')) throw erro;
  console.error(erro.message);
  process.exitCode = 2;
}
