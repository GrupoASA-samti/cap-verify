/**
 * Verificacao automatica do CONTEUDO do pacote portatil (nao vai dentro do pacote). Lista fechada do que pode existir; o que
 * nao esta nela e problema. Tambem procura arquivos proibidos, chave do Google no conteudo e diferencas para o manifesto.
 * Uso: node desktop/portatil/conferir-pacote.js <pasta do pacote>
 */

import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const OBRIGATORIOS = Object.freeze([
  'iniciar.cmd', 'LEIA-ME.txt', 'manifesto.json', 'runtime/node.exe', 'licencas/LICENSE-node.txt', 'licencas/DEPENDENCIAS.txt',
  'app/package.json', 'app/src/app/server.js', 'app/src/app/public/index.html', 'app/desktop/ciclo.js',
  'app/desktop/portatil/lancar.js', 'app/desktop/portatil/iniciar.js', 'app/desktop/portatil/corda-de-vida.js',
  'instalar.cmd', 'app/desktop/portatil/instalacao.js', 'app/desktop/portatil/instalar.js',
  'buscar-dados-pessoais.cmd', 'app/desktop/portatil/buscar-dados-pessoais.js',
]);

// Bibliotecas que nao trazem o texto da licenca: o texto obtido a parte e a nota de proveniencia (em desktop/portatil/licencas/)
// vao em licencas/ do pacote. Cada entrada vale SO para a versao indicada.
export const LICENCAS_SUPLEMENTARES = Object.freeze([
  Object.freeze({ nome: 'worker-f', versao: '0.1.20', texto: 'worker-f-LICENCA-MIT-do-repositorio.txt', nota: 'worker-f-PROVENIENCIA.txt' }),
]);

const PASTAS_PROIBIDAS =new Set(['dados', 'exportacoes', 'cache', 'preferencias', 'backups', '.git', '.claude', 'tmp', '.tmp', 'downloads']);
const NOMES_PROIBIDOS = [
  /^selecao-municipios/i, // a selecao salva de alguem (e suas copias de quarentena)
  /^\.env/i,/\.(xlsx|xlsm|xls|tmp|bak|log|pem|key|pfx|p12|jks|keystore|crt|cer|der|zip)$/i, /^credentials/i, /secret/i, /^id_(rsa|ed25519)/i,
  /^\.npmrc$/i,
];
const CHAVE_DO_GOOGLE = /AIza[0-9A-Za-z_-]{35}/;
const CHAVE_ATRIBUIDA = /GOOGLE_MAPS_ROUTES_API_KEY[ \t]*=[ \t]*["']?[A-Za-z0-9_-]{10,}/;

const escapar = (texto) => texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function permitido(caminho, dependencias) {
  // instalar-e-abrir.cmd e permitido, mas nao obrigatorio: o instalador nao depende dele e os pacotes ate a 0.3.0 nao o trazem.
  return /^(iniciar\.cmd|instalar\.cmd|instalar-e-abrir\.cmd|buscar-dados-pessoais\.cmd|LEIA-ME\.txt|manifesto\.json)$/.test(caminho)
    || caminho === 'runtime/node.exe'
    || /^licencas\/(LICENSE-node|DEPENDENCIAS)\.txt$/.test(caminho)
    || LICENCAS_SUPLEMENTARES.some((l) => dependencias.includes(l.nome) && (caminho === `licencas/${l.texto}` || caminho === `licencas/${l.nota}`))
    || caminho === 'app/package.json'
    || /^app\/src\/.+\.(js|html|css)$/.test(caminho)
    || /^app\/desktop\/(ciclo|portatil\/(lancar|iniciar|corda-de-vida|instalacao|instalar|buscar-dados-pessoais|atalho|area-de-trabalho|criar-atalho))\.js$/.test(caminho)
    || dependencias.some((nome) => new RegExp(`^app/node_modules/${escapar(nome)}/`).test(caminho));
}

/** Todos os arquivos (caminho relativo com "/") e os itens que nao sao arquivo nem pasta (atalhos, juncoes). */
export async function listarArquivos(pasta, relativo = '') {
  const arquivos = [];
  const estranhos = [];
  for (const item of await readdir(path.join(pasta, relativo), { withFileTypes: true })) {
    const caminho = relativo ? `${relativo}/${item.name}` : item.name;
    if (item.isDirectory()) {
      const dentro = await listarArquivos(pasta, caminho);
      arquivos.push(...dentro.arquivos);
      estranhos.push(...dentro.estranhos);
      if (PASTAS_PROIBIDAS.has(item.name.toLowerCase())) estranhos.push(`pasta proibida: ${caminho}`);
    } else if (item.isFile()) arquivos.push(caminho);
    else estranhos.push(`item que não é arquivo nem pasta: ${caminho}`);
  }
  return { arquivos: arquivos.sort(), estranhos };
}

export const sha256 = (dados) => createHash('sha256').update(dados).digest('hex');

/** @returns {Promise<{ arquivos: string[], bytes: number, problemas: string[] }>} `problemas` vazio = pacote aceito */
export async function conferirPacote(pasta, { dependencias }) {
  const { arquivos, estranhos } = await listarArquivos(pasta);
  const problemas = [...estranhos];
  let bytes = 0;
  const hashes = new Map();
  for (const caminho of arquivos) {
    const nome = path.posix.basename(caminho);
    if (!permitido(caminho, dependencias)) problemas.push(`fora da lista permitida: ${caminho}`);
    if (NOMES_PROIBIDOS.some((regra) => regra.test(nome))) problemas.push(`arquivo proibido: ${caminho}`);
    const conteudo = await readFile(path.join(pasta, caminho));
    bytes += conteudo.length;
    hashes.set(caminho, sha256(conteudo));
    const texto = conteudo.toString('latin1');
    if (CHAVE_DO_GOOGLE.test(texto)) problemas.push(`parece conter chave do Google: ${caminho}`);
    if (CHAVE_ATRIBUIDA.test(texto)) problemas.push(`atribui valor à chave do Google: ${caminho}`);
  }
  for (const obrigatorio of OBRIGATORIOS) if (!hashes.has(obrigatorio)) problemas.push(`arquivo obrigatório ausente: ${obrigatorio}`);
  for (const nome of dependencias) if (!hashes.has(`app/node_modules/${nome}/package.json`)) problemas.push(`dependência ausente: ${nome}`);
  for (const { nome, texto, nota } of LICENCAS_SUPLEMENTARES.filter((l) => dependencias.includes(l.nome))) {
    for (const arquivo of [texto, nota]) if (!hashes.has(`licencas/${arquivo}`)) problemas.push(`licença de ${nome} ausente: licencas/${arquivo}`);
  }
  if (hashes.has('manifesto.json')) {
    try {
      const manifesto = JSON.parse(await readFile(path.join(pasta, 'manifesto.json'), 'utf8'));
      const registrados = new Map(manifesto.arquivos.map((a) => [a.caminho, a.sha256]));
      for (const [caminho, hash] of hashes) {
        if (caminho !== 'manifesto.json' && registrados.get(caminho) !== hash) problemas.push(`difere do manifesto: ${caminho}`);
      }
      for (const caminho of registrados.keys()) if (!hashes.has(caminho)) problemas.push(`está no manifesto e falta: ${caminho}`);
    } catch {
      problemas.push('manifesto.json ilegível');
    }
  }
  return { arquivos, bytes, problemas };
}

/** Dependencias de producao conforme o package-lock (nome e versao travada). */
export async function dependenciasDeProducao(projeto) {
  const lock = JSON.parse(await readFile(path.join(projeto, 'package-lock.json'), 'utf8'));
  return Object.entries(lock.packages)
    .filter(([chave, info]) => chave.startsWith('node_modules/') && !info.dev)
    .map(([chave, info]) => ({ nome: chave.slice('node_modules/'.length), versao: info.version, licenca: info.license ?? 'não declarada' }))
    .sort((a, b) => a.nome.localeCompare(b.nome));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const projeto = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  const pasta = process.argv[2];
  if (!pasta) {
    console.error('Uso: node desktop/portatil/conferir-pacote.js <pasta do pacote>');
    process.exitCode = 1;
  } else {
    const dependencias = (await dependenciasDeProducao(projeto)).map((d) => d.nome);
    const r = await conferirPacote(path.resolve(pasta), { dependencias });
    console.log(`${r.arquivos.length} arquivos, ${r.bytes} bytes, ${r.problemas.length} problema(s).`);
    for (const problema of r.problemas) console.log(`- ${problema}`);
    process.exitCode = r.problemas.length > 0 ? 1 : 0;
  }
}
