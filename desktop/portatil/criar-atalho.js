/**
 * Ponto de entrada chamado pelo instalar-e-abrir.cmd, depois de o aplicativo estar instalado: cria os atalhos deste usuario.
 * Nao instala, nao abre o aplicativo e nao acessa a rede. Ver atalho.js.
 */

import { criarAtalhos } from './atalho.js';

const resultado = await criarAtalhos({ log: (mensagem) => console.log(mensagem) });
process.exitCode = resultado.codigo;
