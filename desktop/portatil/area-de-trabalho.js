/**
 * ONDE FICA A AREA DE TRABALHO DESTE USUARIO. Vai DENTRO do pacote; usado por atalho.js.
 *
 * O caminho nao e presumido (com o OneDrive ou com redirecionamento de pastas ele nao e %USERPROFILE%\Desktop): e o valor "Desktop"
 * configurado no Windows, na chave "User Shell Folders" do usuario. A leitura e feita com o reg.exe do proprio Windows, so com
 * `query` de UM valor: nao grava no registro, nao cria arquivo (a resposta fica na memoria) e nao precisa de administrador.
 *
 * O reg.exe responde na pagina de codigo OEM do Windows (850 no Windows em portugues), nao em UTF-8. So quando a resposta tem
 * acento, um segundo `reg query` le o numero dessa pagina (valor OEMCP), para "Área de Trabalho" nao virar outro caminho.
 *
 * Se o valor nao puder ser lido ou entendido com seguranca (reg.exe bloqueado, valor ausente, formato ou pagina de codigo
 * desconhecidos, variavel desconhecida, caminho que nao e absoluto), lanca erro. NAO ha segundo meio nem caminho presumido:
 * quem chama para a instalacao.
 */

import { execFile } from 'node:child_process';
import path from 'node:path';

export const CHAVE = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders';
export const CHAVE_DA_PAGINA_DE_CODIGO = 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Nls\\CodePage';

/** Os caracteres dos bytes 0x80 a 0xFF nas paginas OEM reconhecidas. Outra pagina (fora a 65001) = erro. */
export const PAGINAS = Object.freeze({
  437: 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0',
  850: 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´\u00ad±‗¾¶§÷¸°¨·¹³²■\u00a0',
});

const indisponivel = (motivo) => new Error(`não foi possível saber onde fica a Área de trabalho: ${motivo}`);

/** `reg query` de um unico valor; devolve os bytes da resposta. `executar` e injetavel para os testes. */
function consultarValor(env, chave, nome, executar) {
  return new Promise((resolve, reject) => {
    executar(path.win32.join(env.SystemRoot, 'System32', 'reg.exe'), ['query', chave, '/v', nome], { windowsHide: true, timeout: 15_000, encoding: 'buffer' },
      (erro, saida) => (erro ? reject(indisponivel(`o Windows não deixou consultar (reg.exe: ${erro.code ?? erro.message})`)) : resolve(saida)));
  });
}

/** O dado do valor `nome`. A resposta precisa ser exatamente a chave pedida e UMA linha com esse valor, do tipo texto. */
export function lerValor(resposta, chave, nome) {
  const linhas = resposta.split(/\r?\n/).filter((linha) => linha.trim() !== '');
  const cabecalho = chave.replace(/^HKCU/, 'HKEY_CURRENT_USER').replace(/^HKLM/, 'HKEY_LOCAL_MACHINE').toLowerCase();
  const achado = linhas.length === 2 && linhas[0].trim().toLowerCase() === cabecalho
    && new RegExp(`^ {4}${nome} {4}(REG_[A-Z_]+) {4}(.*)$`, 'i').exec(linhas[1]);
  if (!achado) throw indisponivel('a resposta do Windows não está no formato esperado');
  if (!/^REG_(SZ|EXPAND_SZ)$/i.test(achado[1])) throw indisponivel('o valor configurado não é um texto');
  return achado[2];
}

/** Os bytes do reg.exe como texto. Sem acento, nao ha o que decidir; com acento, depende da pagina de codigo do Windows. */
export async function textoDoReg(env, bytes, executar = execFile) {
  if (bytes.every((byte) => byte < 0x80)) return bytes.toString('latin1');
  const resposta = await consultarValor(env, CHAVE_DA_PAGINA_DE_CODIGO, 'OEMCP', executar);
  const pagina = lerValor(resposta.toString('latin1'), CHAVE_DA_PAGINA_DE_CODIGO, 'OEMCP').trim();
  if (pagina === '65001') {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      throw indisponivel('a resposta do Windows não está no formato esperado');
    }
  }
  if (!Object.hasOwn(PAGINAS, pagina)) throw indisponivel(`o caminho tem acentos e a página de código do Windows (${pagina}) não é reconhecida`);
  return Array.from(bytes, (byte) => (byte < 0x80 ? String.fromCharCode(byte) : PAGINAS[pagina][byte - 0x80])).join('');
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

/** @returns {Promise<string>} a pasta da Area de trabalho configurada para este usuario. Nao confere se ela existe. */
export async function localizarAreaDeTrabalho({ env = process.env, executar = execFile } = {}) {
  if (!env.SystemRoot) throw indisponivel('a pasta do Windows não foi encontrada');
  const bytes = await consultarValor(env, CHAVE, 'Desktop', executar);
  return resolverCaminho(lerValor(await textoDoReg(env, bytes, executar), CHAVE, 'Desktop'), env);
}
