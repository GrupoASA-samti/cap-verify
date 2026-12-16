// BUSCA DE DADOS PESSOAIS nas conferencias manuais (Kit LGPD, Fase 5, versao inicial), no PROJETO (npm).
//
//   npm.cmd run dados-pessoais:buscar
//
// Somente leitura das conferencias; grava um relatorio JSON novo na pasta de exportacoes. O termo e pedido no terminal, nunca
// como argumento. Sem rede, sem .env e sem tocar em nada alem do relatorio. No pacote instalado, o comando equivalente e o
// buscar-dados-pessoais.cmd (usa o Node do proprio pacote, sem npm). Detalhes: docs/kit-lgpd-produto.md (Fase 5).
import { ErroDeCaminhos, pastaDasExportacoes, pastaDosDados } from '../src/app/caminhos.js';
import { executarBusca } from '../src/app/busca-dados-pessoais-cli.js';
import { lerVersaoDoApp } from '../src/app/versao.js';

try {
  const resultado = await executarBusca({
    pastaDosDados: pastaDosDados(),
    pastaDasExportacoes: pastaDasExportacoes(),
    entrada: process.stdin,
    saida: process.stdout,
    argumentos: process.argv.slice(2),
    versao: lerVersaoDoApp(),
  });
  process.exitCode = resultado.codigo;
} catch (erro) {
  if (!(erro instanceof ErroDeCaminhos)) throw erro;
  console.error(erro.message);
  process.exitCode = 2;
}
