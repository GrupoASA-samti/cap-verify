/**
 * PROTOTIPO (etapa 3): isolamento do servidor REAL durante o ensaio. Carregado com `node --import` ANTES de
 * src/app/server.js, que nao e alterado. Se o ambiente nao estiver isolado, o processo SAI antes de o servidor ser lido.
 *
 *   1. fetch: so responde as URLs simuladas (fontes-falsas.js); qualquer outra e recusada (falha fechada) e registrada.
 *   2. rede: conexoes TCP e consultas de nome fora do 127.0.0.1, UDP e processos filhos sao bloqueados e registrados.
 *   3. arquivos: acesso a dados/, exportacoes/, cache/, preferencias/, backups/ e .env REAIS do projeto, e a pasta real do
 *      usuario do pacote (AppData/Local/ConsultaPrefeituras), e bloqueado e registrado.
 *   4. registra os pedidos recebidos (metodo, caminho e se vieram do Edge) e encerra o processo quando o pipe de entrada
 *      fecha (o lancador terminou ou morreu): nao fica servidor escondido.
 *
 * Cada evento sai como uma linha JSON na saida padrao; nunca ha corpo de pedido, parametros de URL nem cabecalhos.
 * Isso cobre as chamadas do APLICATIVO (processo do servidor). Nao cobre o processo do Edge.
 */

import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import net from 'node:net';
import dns from 'node:dns';
import dgram from 'node:dgram';
import http from 'node:http';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMainThread } from 'node:worker_threads';
import { responderSimulado } from './fontes-falsas.js';
import { ENDERECOS_LOCAIS, RAIZ_DO_PROJETO, ehProtegido, problemasDoAmbiente } from './protecao.js';

const registrar = (evento) => process.stdout.write(`${JSON.stringify(evento)}\n`);

const problemas = problemasDoAmbiente(process.env, fs.existsSync);
if (problemas.length > 0) {
  process.stderr.write(`ISOLAMENTO: o ensaio não inicia (${problemas.join('; ')}).\n`);
  process.exit(1);
}
// Raiz extra so para os testes exercitarem o bloqueio sem encostar nas pastas reais.
const raizes = [RAIZ_DO_PROJETO, process.env.PROTOTIPO_RAIZ_EXTRA_PROTEGIDA].filter(Boolean);

const recusa = (mensagem) => Object.assign(new Error(`ISOLAMENTO: ${mensagem}`), { code: 'ERR_ISOLAMENTO' });

// ---- 1. fetch
globalThis.fetch = async (entrada, opcoes = {}) => {
  const url = new URL(typeof entrada === 'string' || entrada instanceof URL ? entrada : entrada.url);
  const metodo = String(opcoes.method ?? entrada?.method ?? 'GET').toUpperCase();
  const alvo = `${url.protocol}//${url.host}${url.pathname}`;
  const resposta = await responderSimulado(url, metodo);
  if (!resposta) {
    registrar({ tipo: 'bloqueado', metodo, alvo });
    throw new TypeError(`ISOLAMENTO: chamada não simulada recusada: ${alvo}`);
  }
  registrar({ tipo: 'simulado', metodo, alvo });
  return new Response(resposta.corpo, { status: resposta.status, headers: resposta.cabecalhos });
};

// ---- 2. rede e processos
const ehLocal = (host) => host === undefined || host === null || host === '' || ENDERECOS_LOCAIS.includes(String(host).toLowerCase());
const conectar = net.Socket.prototype.connect;
net.Socket.prototype.connect = function conectarSoLocal(...argumentos) {
  const primeiro = Array.isArray(argumentos[0]) ? argumentos[0][0] : argumentos[0];
  let host;
  let caminho = null;
  if (typeof primeiro === 'object' && primeiro !== null) { host = primeiro.host; caminho = primeiro.path ?? null; }
  else if (typeof primeiro === 'string' && Number.isNaN(Number(primeiro))) caminho = primeiro;
  else host = typeof argumentos[1] === 'string' ? argumentos[1] : undefined;
  if (!caminho && !ehLocal(host)) {
    registrar({ tipo: 'rede-bloqueada', destino: String(host) });
    process.nextTick(() => this.destroy(recusa(`conexão fora do computador recusada (${host})`)));
    return this;
  }
  return conectar.apply(this, argumentos);
};
const consultarNome = dns.lookup;
dns.lookup = function consultarSoLocal(nome, ...resto) {
  if (ehLocal(nome) || net.isIP(nome)) return consultarNome.call(dns, nome, ...resto);
  registrar({ tipo: 'rede-bloqueada', destino: String(nome) });
  const retorno = resto.at(-1);
  process.nextTick(() => retorno(recusa(`consulta de nome recusada (${nome})`)));
  return undefined;
};
dns.promises.lookup = async (nome) => {
  if (ehLocal(nome) || net.isIP(nome)) return { address: '127.0.0.1', family: 4 };
  registrar({ tipo: 'rede-bloqueada', destino: String(nome) });
  throw recusa(`consulta de nome recusada (${nome})`);
};
dgram.createSocket = () => { registrar({ tipo: 'rede-bloqueada', destino: 'udp' }); throw recusa('UDP recusado'); };
for (const nome of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) {
  childProcess[nome] = () => { registrar({ tipo: 'processo-bloqueado', funcao: nome }); throw recusa('processos filhos recusados'); };
}

// ---- 3. arquivos reais
const comoCaminho = (valor) => {
  if (typeof valor === 'string') return valor;
  if (valor instanceof URL) return valor.protocol === 'file:' ? fileURLToPath(valor) : null;
  return Buffer.isBuffer(valor) ? valor.toString() : null;
};
const DOIS_CAMINHOS = new Set(['rename', 'renameSync', 'copyFile', 'copyFileSync', 'cp', 'cpSync', 'link', 'linkSync', 'symlink', 'symlinkSync']);
const FUNCOES = ['access', 'appendFile', 'chmod', 'copyFile', 'cp', 'createReadStream', 'createWriteStream', 'exists', 'link', 'lstat', 'mkdir',
  'mkdtemp', 'open', 'opendir', 'readFile', 'readdir', 'readlink', 'realpath', 'rename', 'rm', 'rmdir', 'stat', 'symlink', 'truncate', 'unlink',
  'utimes', 'watch', 'writeFile'];
function proteger(objeto, nome) {
  const original = objeto[nome];
  if (typeof original !== 'function') return;
  const protegida = function acessoProtegido(...argumentos) {
    const alvos = (DOIS_CAMINHOS.has(nome) ? argumentos.slice(0, 2) : argumentos.slice(0, 1)).map(comoCaminho).filter((c) => c !== null);
    const proibido = alvos.find((c) => ehProtegido(c, raizes));
    if (proibido !== undefined) {
      registrar({ tipo: 'arquivo-bloqueado', funcao: nome, caminho: path.relative(RAIZ_DO_PROJETO, path.resolve(proibido)) });
      if (nome === 'existsSync') return false;
      const erro = recusa(`acesso a arquivo real recusado (${nome})`);
      if (objeto === fsPromises) return Promise.reject(erro);
      throw erro;
    }
    return original.apply(this, argumentos);
  };
  Object.assign(protegida, original); // mantem propriedades como realpath.native
  objeto[nome] = protegida;
}
for (const nome of FUNCOES) {
  proteger(fs, nome);
  proteger(fs, `${nome}Sync`);
  proteger(fsPromises, nome);
}

// ---- 4. pedidos recebidos e corda de vida
const emitir = http.Server.prototype.emit;
http.Server.prototype.emit = function registrarPedido(evento, pedido, ...resto) {
  if (evento === 'request') {
    registrar({ tipo: 'pedido', metodo: pedido.method, caminho: String(pedido.url).split('?')[0], edge: /\bEdg\//.test(pedido.headers['user-agent'] ?? '') });
  }
  return emitir.call(this, evento, pedido, ...resto);
};

syncBuiltinESMExports(); // faz os `import { ... } from 'node:...'` do app enxergarem as versoes protegidas

// A corda de vida so existe na thread principal (--import tambem roda em worker threads, que herdam o bloqueio acima).
if (isMainThread) {
  // Encerramento ORDENADO (15/12/2026): se o servidor registrou o evento (src/app/encerramento.js), o fim do pipe so pede o
  // encerramento e ha um limite maximo; sem o evento, sai na hora. Mesma logica de desktop/portatil/corda-de-vida.js (copia:
  // esta pasta so importa arquivos dela; um teste confere o texto do evento e os numeros).
  const EVENTO_DE_ENCERRAMENTO = 'consulta-prefeituras:encerrar';
  let acionada = false;
  const encerrar = () => {
    if (acionada) return;
    acionada = true;
    if (process.listenerCount(EVENTO_DE_ENCERRAMENTO) > 0) {
      setTimeout(() => process.exit(4), 13_000).unref();
      process.emit(EVENTO_DE_ENCERRAMENTO);
    } else process.exit(0);
  };
  process.stdin.on('end', encerrar);
  process.stdin.on('close', encerrar);
  process.stdin.on('error', encerrar);
  process.stdin.resume();
  registrar({ tipo: 'isolamento-ativo' });
}
