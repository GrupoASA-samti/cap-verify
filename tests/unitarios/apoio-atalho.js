// Apoio dos testes do instalar-e-abrir.cmd (nao e um arquivo de teste e nao vai no pacote). Simula a resposta do Windows sobre a
// Area de trabalho e as falhas de gravacao do atalho, a partir de variaveis do ambiente FALSO do teste. Nunca consulta o registro real.
import { writeFile } from 'node:fs/promises';
import { localizarAreaDeTrabalho } from '../../desktop/portatil/area-de-trabalho.js';

/** Os bytes que `reg export` produziria para um valor "Desktop" do tipo REG_EXPAND_SZ. */
export function regFalso(valor) {
  const hex = [...Buffer.from(`${valor}\0`, 'utf16le')].map((b) => b.toString(16).padStart(2, '0')).join(',');
  return Buffer.from([
    '﻿Windows Registry Editor Version 5.00', '',
    '[HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders]',
    `"Desktop"=hex(2):${hex}`, '',
  ].join('\r\n'), 'utf16le');
}

/** `localizar` e `gravar` para injetar em atalho.js. REG_VALOR vazio = o Windows nao deixou consultar. */
export function opcoesFalsas(ambiente = process.env) {
  const exportar = async () => {
    if (!ambiente.REG_VALOR) throw new Error('não foi possível saber onde fica a Área de trabalho: o Windows não deixou consultar (simulado)');
    return regFalso(ambiente.REG_VALOR);
  };
  const falha = ambiente.FALHA_DO_ATALHO ?? '';
  return {
    localizar: ({ env }) => localizarAreaDeTrabalho({ env, exportar }),
    gravar: async (caminho, bytes, opcoes) => {
      if (falha === 'erro') throw new Error('falha simulada');
      if (falha === 'some') return; // como um antivirus que remove o arquivo logo em seguida
      if (falha.startsWith('bloqueia:') && caminho.includes(falha.slice(9))) throw Object.assign(new Error('negado'), { code: 'EPERM' });
      return writeFile(caminho, bytes, opcoes);
    },
  };
}
