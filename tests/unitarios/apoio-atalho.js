// Apoio dos testes do instalar-e-abrir.cmd (nao e um arquivo de teste e nao vai no pacote). Simula a resposta do Windows sobre a
// Area de trabalho e as falhas de gravacao do atalho, a partir de variaveis do ambiente FALSO do teste. Nunca consulta o registro real.
import { writeFile } from 'node:fs/promises';
import { CHAVE, CHAVE_DA_PAGINA_DE_CODIGO, PAGINAS, localizarAreaDeTrabalho } from '../../desktop/portatil/area-de-trabalho.js';

/** Texto em bytes da pagina 850, como o reg.exe entrega; o que nao existe nela vira "?". */
export const bytes850 = (texto) => Buffer.from(Array.from(texto, (c) => {
  if (c.codePointAt(0) < 0x80) return c.codePointAt(0);
  const i = PAGINAS[850].indexOf(c);
  return i < 0 ? 0x3f : 0x80 + i;
}));

/** A resposta do `reg query ... /v <nome>`. */
export const respostaDoReg = (chave, nome, dado, tipo = 'REG_EXPAND_SZ') =>
  bytes850(`\r\n${chave.replace('HKCU', 'HKEY_CURRENT_USER').replace('HKLM', 'HKEY_LOCAL_MACHINE')}\r\n    ${nome}    ${tipo}    ${dado}\r\n\r\n`);

/** Um `execFile` falso: responde o valor Desktop e a pagina de codigo. Guarda as chamadas. */
export function regFalso(desktop, { pagina = '850', chamadas = [] } = {}) {
  return (executavel, argumentos, opcoes, fim) => {
    chamadas.push([executavel, argumentos]);
    fim(null, argumentos[1] === CHAVE ? respostaDoReg(CHAVE, 'Desktop', desktop) : respostaDoReg(CHAVE_DA_PAGINA_DE_CODIGO, 'OEMCP', pagina, 'REG_SZ'));
  };
}

/** `localizar` e `gravar` para injetar em atalho.js. REG_VALOR vazio = o Windows nao deixou consultar. */
export function opcoesFalsas(ambiente = process.env) {
  const executar = (...argumentos) => {
    if (!ambiente.REG_VALOR) return argumentos.at(-1)(Object.assign(new Error('simulado'), { code: 1 }));
    return regFalso(ambiente.REG_VALOR)(...argumentos);
  };
  const falha = ambiente.FALHA_DO_ATALHO ?? '';
  return {
    localizar: ({ env }) => localizarAreaDeTrabalho({ env, executar }),
    gravar: async (caminho, bytes, opcoes) => {
      if (falha === 'erro') throw new Error('falha simulada');
      if (falha === 'some') return; // como um antivirus que remove o arquivo logo em seguida
      if (falha.startsWith('bloqueia:') && caminho.includes(falha.slice(9))) throw Object.assign(new Error('negado'), { code: 'EPERM' });
      return writeFile(caminho, bytes, opcoes);
    },
  };
}
