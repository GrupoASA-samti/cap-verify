/**
 * Servidor web LOCAL (etapa 1 da aplicacao web).
 *
 * - Escuta SOMENTE em 127.0.0.1 (nunca em 0.0.0.0): so este computador acessa.
 * - Sem dependencias externas (node:http).
 * - Rejeita requisicoes cujo cabecalho Host nao seja 127.0.0.1/localhost na
 *   porta do servidor (protecao contra DNS rebinding).
 * - So GET/HEAD. Arquivos estaticos por lista fixa (sem caminho livre).
 * - A entrada do usuario e apenas o codigo IBGE de 7 digitos; nunca URL.
 *
 * Uso: npm.cmd run web   (ou: node src/app/server.js)
 */

import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { consultarTudo } from './consolidar.js';

const HOST = '127.0.0.1';
const PORTA = Number(process.env.PORT) || 3000;
const PASTA_PUBLICA = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');

const ARQUIVOS_ESTATICOS = {
  '/': { arquivo: 'index.html', tipo: 'text/html; charset=utf-8' },
  '/app.js': { arquivo: 'app.js', tipo: 'text/javascript; charset=utf-8' },
  '/estilo.css': { arquivo: 'estilo.css', tipo: 'text/css; charset=utf-8' },
};

const CABECALHOS_DE_SEGURANCA = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; " +
    "connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
};

// Consultas em andamento por codigo: duas abas pedindo o mesmo municipio
// compartilham a mesma consulta (evita carga duplicada nas fontes).
const emAndamento = new Map();
const MAXIMO_DE_CONSULTAS_SIMULTANEAS = 3;

function responder(res, status, tipo, corpo) {
  res.writeHead(status, { 'Content-Type': tipo, ...CABECALHOS_DE_SEGURANCA });
  res.end(corpo);
}

function responderJson(res, status, objeto) {
  responder(res, status, 'application/json; charset=utf-8', JSON.stringify(objeto));
}

function hostPermitido(cabecalhoHost) {
  return [`${HOST}:${PORTA}`, `localhost:${PORTA}`].includes(String(cabecalhoHost ?? '').toLowerCase());
}

const servidor = http.createServer(async (req, res) => {
  try {
    if (!hostPermitido(req.headers.host)) {
      return responderJson(res, 403, { erro: 'Host não permitido. Acesse por http://127.0.0.1:' + PORTA });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return responderJson(res, 405, { erro: 'Método não permitido.' });
    }

    const url = new URL(req.url, `http://${HOST}:${PORTA}`);

    if (url.pathname === '/api/consulta') {
      const codigo = url.searchParams.get('codigo') ?? '';
      if (!/^\d{7}$/.test(codigo)) {
        return responderJson(res, 400, { erro: 'Informe o código IBGE com exatamente 7 dígitos.' });
      }
      let consulta = emAndamento.get(codigo);
      if (!consulta) {
        if (emAndamento.size >= MAXIMO_DE_CONSULTAS_SIMULTANEAS) {
          return responderJson(res, 429, { erro: 'Muitas consultas em andamento. Aguarde e tente de novo.' });
        }
        consulta = consultarTudo(codigo).finally(() => emAndamento.delete(codigo));
        emAndamento.set(codigo, consulta);
      }
      return responderJson(res, 200, await consulta);
    }

    const estatico = ARQUIVOS_ESTATICOS[url.pathname];
    if (estatico) {
      const conteudo = await readFile(path.join(PASTA_PUBLICA, estatico.arquivo));
      return responder(res, 200, estatico.tipo, req.method === 'HEAD' ? undefined : conteudo);
    }

    return responderJson(res, 404, { erro: 'Não encontrado.' });
  } catch (erro) {
    console.error('Erro interno:', erro?.message ?? erro);
    return responderJson(res, 500, { erro: 'Erro interno ao processar a consulta.' });
  }
});

servidor.on('error', (erro) => {
  if (erro.code === 'EADDRINUSE') {
    console.error(`A porta ${PORTA} já está em uso. Feche o outro processo ou use outra porta (ex.: $env:PORT=3001).`);
  } else {
    console.error('Erro no servidor:', erro.message);
  }
  process.exitCode = 1;
});

servidor.listen(PORTA, HOST, () => {
  console.log(`Aplicação local em http://${HOST}:${PORTA} (somente este computador). Ctrl+C para encerrar.`);
});
