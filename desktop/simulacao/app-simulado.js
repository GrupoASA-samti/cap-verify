/**
 * PROTOTIPO (etapa 3): sobe o servidor REAL do projeto, isolado, com as fontes SIMULADAS.
 *
 * O servidor real e iniciado com `node --import isolamento.js`: pastas temporarias (APP_DADOS), ENV_FILE inexistente,
 * Google desligado e sem chave. Se o isolamento nao confirmar que esta ativo, o processo e encerrado.
 */

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { RAIZ_DO_PROJETO, problemasDoAmbiente } from './protecao.js';

const SERVIDOR_REAL = path.join('src', 'app', 'server.js');
const ISOLAMENTO = pathToFileURL(path.join(RAIZ_DO_PROJETO, 'desktop', 'simulacao', 'isolamento.js')).href;
const REMOVIDAS = ['DADOS_DIR', 'EXPORT_DIR', 'CACHE_DIR', 'PREFERENCIAS_DIR', 'ENV_FILE', 'APP_DADOS', 'GOOGLE_MAPS_ROUTES_API_KEY', 'GOOGLE_ROTAS_ATIVO',
  'NODE_OPTIONS', 'PORT', 'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NODE_USE_ENV_PROXY', 'PROTOTIPO_RAIZ_EXTRA_PROTEGIDA'];

/** Ambiente do servidor real: so pastas temporarias, .env inexistente, Google desligado e sem chave. */
export function ambienteDoAppSimulado(env, { appDados, base, porta }) {
  const bloqueadas = new Set(REMOVIDAS.map((n) => n.toUpperCase()));
  const limpo = Object.fromEntries(Object.entries(env).filter(([nome]) => !bloqueadas.has(nome.toUpperCase())));
  return {
    ...limpo,
    APP_DADOS: appDados,
    ENV_FILE: path.join(base, 'ambiente-inexistente.env'),
    GOOGLE_ROTAS_ATIVO: 'nao',
    PORT: String(porta),
  };
}

/** Uma porta livre em 127.0.0.1 (o servidor real nao aceita "porta 0": usaria a 3000). */
export function portaLivre() {
  return new Promise((resolve, reject) => {
    const sonda = net.createServer();
    sonda.once('error', reject);
    sonda.listen(0, '127.0.0.1', () => {
      const { port } = sonda.address();
      sonda.close(() => resolve(port));
    });
  });
}

const esperarSaida = (filho) => (filho.exitCode !== null || filho.signalCode !== null
  ? Promise.resolve()
  : new Promise((resolve) => filho.once('exit', () => resolve())));
const comPrazo = (promessa, ms) => {
  let temporizador;
  return Promise.race([promessa.then(() => true), new Promise((r) => { temporizador = setTimeout(() => r(false), ms); })])
    .finally(() => clearTimeout(temporizador));
};
const unicos = (lista) => [...new Set(lista)].sort();

/**
 * Encerramento ORDENADO do servidor simulado (copia de criarFechamentoDoServidor de ../ciclo.js: esta pasta so importa arquivos
 * da propria pasta; um teste compara as duas). Fecha o pipe (o servidor para de aceitar pedidos e deixa os em andamento
 * terminarem), espera o processo sair por conta propria e so entao encerra o PROPRIO processo que abrimos.
 */
export function criarFechamentoDoServidor(filho, { ordenadoMs = 15_000, forcadoMs = 5_000 } = {}) {
  let modo = null;
  const modoDaSaida = () => {
    if (filho.exitCode === 0) return 'ordenado';
    if (filho.exitCode === 3) return 'operacoes-interrompidas';
    if (filho.exitCode === 4) return 'limite-maximo';
    return 'saida-inesperada';
  };
  const fechar = async () => {
    try { filho.stdin.end(); } catch { /* ja fechado */ }
    if (await comPrazo(esperarSaida(filho), ordenadoMs)) { modo = modoDaSaida(); return true; }
    filho.kill();
    const saiu = await comPrazo(esperarSaida(filho), forcadoMs);
    modo = saiu ? 'forcado' : 'nao-confirmado';
    return saiu;
  };
  return { fechar, modo: () => modo };
}

/** Resumo do que o isolamento registrou: o que foi simulado, o que foi recusado e os pedidos recebidos. */
export function resumirEventos(eventos) {
  const de = (tipo) => eventos.filter((e) => e.tipo === tipo);
  return {
    isolamentoAtivo: de('isolamento-ativo').length > 0,
    chamadasSimuladas: de('simulado').length,
    alvosSimulados: unicos(de('simulado').map((e) => e.alvo)),
    chamadasRecusadas: unicos(de('bloqueado').map((e) => e.alvo)),
    redeBloqueada: unicos(de('rede-bloqueada').map((e) => e.destino)),
    arquivosBloqueados: unicos(de('arquivo-bloqueado').map((e) => e.caminho)),
    processosBloqueados: unicos(de('processo-bloqueado').map((e) => e.funcao)),
    pedidosRecebidos: de('pedido').length,
    pedidosDoEdge: unicos(de('pedido').filter((e) => e.edge).map((e) => `${e.metodo} ${e.caminho}`)),
  };
}

/**
 * @param {{ appDados: string, base: string, env?: object, porta?: number, prazoMs?: number }} opcoes
 * @returns {Promise<{ filho, pid, porta, url, nome, fechar: () => Promise<boolean>, resumo: () => object, ambiente: object }>}
 */
export async function iniciarAppSimulado({ appDados, base, env = process.env, porta = null, prazoMs = 30_000 }) {
  const escolhida = porta ?? (await portaLivre());
  const ambiente = ambienteDoAppSimulado(env, { appDados, base, porta: escolhida });
  const problemas = problemasDoAmbiente(ambiente, existsSync);
  if (problemas.length > 0) throw new Error(`ambiente não isolado: ${problemas.join('; ')}`);

  const filho = spawn(process.execPath, ['--import', ISOLAMENTO, SERVIDOR_REAL], { cwd: RAIZ_DO_PROJETO, env: ambiente, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  const eventos = [];
  let erros = '';
  filho.stderr.on('data', (d) => { erros = (erros + d).slice(-800); });
  filho.stdin.on('error', () => {});
  const { fechar, modo } = criarFechamentoDoServidor(filho);
  const url = `http://127.0.0.1:${escolhida}/`;
  return new Promise((resolve, reject) => {
    let isolado = false;
    let ouvindo = false;
    const falhar = (mensagem) => { clearTimeout(temporizador); filho.kill(); reject(new Error(`${mensagem} ${erros.trim()}`.trim())); };
    const temporizador = setTimeout(() => falhar('o servidor real não ficou pronto a tempo.'), prazoMs);
    filho.once('exit', (codigo) => { clearTimeout(temporizador); reject(new Error(`o servidor real saiu antes de ficar pronto (código ${codigo}). ${erros.trim()}`)); });
    createInterface({ input: filho.stdout }).on('line', (linha) => {
      if (linha.startsWith('{')) {
        try {
          const evento = JSON.parse(linha);
          eventos.push(evento);
          if (evento.tipo === 'isolamento-ativo') isolado = true;
        } catch { /* linha que nao e evento */ }
      } else if (linha.includes(`http://127.0.0.1:${escolhida}`)) {
        ouvindo = true;
        if (!isolado) return falhar('o servidor subiu sem o isolamento confirmado.');
      }
      if (isolado && ouvindo) {
        clearTimeout(temporizador);
        resolve({ filho, pid: filho.pid, porta: escolhida, url, nome: 'Servidor real do projeto (fontes simuladas)', fechar, modo, resumo: () => resumirEventos(eventos), ambiente });
      }
      return undefined;
    });
  });
}
