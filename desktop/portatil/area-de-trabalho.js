/**
 * ONDE FICA A AREA DE TRABALHO DESTE USUARIO. Vai DENTRO do pacote; usado por atalho.js.
 *
 * O caminho nao e presumido (com o OneDrive ou com redirecionamento de pastas ele nao e %USERPROFILE%\Desktop): e o valor "Desktop"
 * configurado no Windows, na chave "User Shell Folders" do usuario. A leitura e feita com o reg.exe do proprio Windows, so com o
 * comando `export`: nao grava no registro, nao precisa de administrador e sai em UTF-16, entao acentos nao se perdem.
 *
 * Se o valor nao puder ser lido ou entendido com seguranca (reg.exe bloqueado, valor ausente, variavel desconhecida, caminho que
 * nao e absoluto), lanca erro. NAO ha segundo meio nem caminho presumido: quem chama para a instalacao.
 */

import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export const CHAVE = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders';
const SECAO = '[hkey_current_user\\software\\microsoft\\windows\\currentversion\\explorer\\user shell folders]';

const indisponivel = (motivo) => new Error(`não foi possível saber onde fica a Área de trabalho: ${motivo}`);

/** O valor "Desktop" de um arquivo gerado por `reg export`, ainda com as variaveis (%USERPROFILE%...). */
export function valorDesktop(bytes) {
  if (bytes.length < 2 || bytes[0] !== 0xff || bytes[1] !== 0xfe) throw indisponivel('a resposta do Windows não está no formato esperado');
  const linhas = bytes.toString('utf16le').slice(1).replace(/\\\r?\n[ \t]*/g, '').split(/\r?\n/);
  const inicio = linhas.findIndex((linha) => linha.trim().toLowerCase() === SECAO);
  if (inicio < 0) throw indisponivel('a resposta do Windows não traz a chave das pastas do usuário');
  const fim = linhas.findIndex((linha, i) => i > inicio && linha.startsWith('['));
  const achados = linhas.slice(inicio + 1, fim < 0 ? undefined : fim).map((linha) => /^"Desktop"=(.*)$/i.exec(linha)).filter(Boolean);
  if (achados.length !== 1) throw indisponivel('o Windows não informa uma Área de trabalho para este usuário');
  const bruto = achados[0][1].trim();
  const expansivel = /^hex\(2\):((?:[0-9a-f]{2})(?:,[0-9a-f]{2})*)$/i.exec(bruto);
  if (expansivel) return Buffer.from(expansivel[1].replace(/,/g, ''), 'hex').toString('utf16le').replace(/\0+$/, '');
  const simples = /^"((?:[^"\\]|\\.)*)"$/.exec(bruto);
  if (simples) return simples[1].replace(/\\(.)/g, '$1');
  throw indisponivel('o valor configurado não é um texto');
}

/** Expande as variaveis do valor e exige um caminho absoluto (disco ou compartilhamento de rede). */
export function resolverCaminho(valor, env) {
  const porNome = new Map(Object.entries(env).map(([nome, conteudo]) => [nome.toLowerCase(), conteudo]));
  const expandido = valor.replace(/%([^%]+)%/g, (_, nome) => {
    const conteudo = porNome.get(nome.toLowerCase());
    if (!conteudo) throw indisponivel(`o caminho configurado usa a variável %${nome}%, que não existe neste usuário`);
    return conteudo;
  });
  const absoluto = /^[A-Za-z]:\\/.test(expandido) || /^\\\\[^\\?.][^\\]*\\[^\\]+/.test(expandido);
  if (!absoluto || /[%"<>|*?\u0000-\u001f]/.test(expandido)) throw indisponivel(`o caminho configurado não é válido (${expandido || 'vazio'})`);
  return path.win32.normalize(expandido);
}

/** Roda `reg export` da chave para um arquivo temporario e devolve os bytes dele. `executar` e injetavel para os testes. */
export async function exportarComReg(env, executar = execFile) {
  if (!env.SystemRoot) throw indisponivel('a pasta do Windows não foi encontrada');
  const pasta = await mkdtemp(path.join(os.tmpdir(), 'consulta-prefeituras-'));
  const arquivo = path.join(pasta, 'pastas.reg');
  try {
    await new Promise((resolve, reject) => {
      executar(path.win32.join(env.SystemRoot, 'System32', 'reg.exe'), ['export', CHAVE, arquivo, '/y'], { windowsHide: true, timeout: 15_000 },
        (erro) => (erro ? reject(indisponivel(`o Windows não deixou consultar (reg.exe: ${erro.code ?? erro.message})`)) : resolve()));
    });
    return await readFile(arquivo).catch(() => { throw indisponivel('o reg.exe não entregou a resposta'); });
  } finally {
    await rm(pasta, { recursive: true, force: true }).catch(() => {});
  }
}

/** @returns {Promise<string>} a pasta da Area de trabalho configurada para este usuario. Nao confere se ela existe. */
export async function localizarAreaDeTrabalho({ env = process.env, exportar = exportarComReg } = {}) {
  return resolverCaminho(valorDesktop(await exportar(env)), env);
}
