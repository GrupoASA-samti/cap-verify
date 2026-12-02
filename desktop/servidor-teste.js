/**
 * Servidor de TESTE do prototipo (etapa 2). NAO e o aplicativo: so devolve uma pagina falsa, em 127.0.0.1, numa porta livre.
 * Nao le .env nem dados reais, nao chama a internet e nao importa o servidor do projeto.
 *
 * Exige APP_DADOS (a pasta temporaria dada pelo lancador): sem ela, recusa iniciar, para nunca gravar nas pastas do projeto.
 * Grava um unico marcador em <APP_DADOS>/cache, para os testes verem que a limpeza apaga o que o prototipo criou.
 * Encerra-se sozinho quando o pipe de entrada fecha (o lancador terminou ou morreu): nao fica processo escondido.
 */

import http from 'node:http';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pastaDoCache, raizDosDadosDoApp } from '../src/app/caminhos.js';

const HOST = '127.0.0.1';

const appDados = raizDosDadosDoApp(process.env);
if (!appDados) {
  process.stderr.write('APP_DADOS não definida: o servidor de teste não inicia.\n');
  process.exit(1);
}
const cache = pastaDoCache({ APP_DADOS: appDados }); // ignora CACHE_DIR de proposito: so a pasta temporaria
await mkdir(cache, { recursive: true });
await writeFile(path.join(cache, 'marcador-do-prototipo.txt'), 'arquivo temporario do prototipo; sem dados reais\n', 'utf8');

const PAGINA = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Protótipo — dados falsos</title>
  <link rel="icon" href="data:,">
  <style>body { font: 16px/1.5 system-ui, sans-serif; margin: 24px; } .aviso { border: 2px solid #b45309; padding: 8px 12px; }</style>
</head>
<body>
  <h1>Protótipo do aplicativo</h1>
  <p class="aviso">Página de teste com <strong>dados falsos</strong>. Nada aqui é de um município real.</p>
  <p>Município fictício: <strong>Cidade de Exemplo — ZZ</strong> · População fictícia: 1.234 habitantes.</p>
  <p>Feche esta janela para encerrar o protótipo.</p>
  <p id="modo"></p>
  <script src="/pagina.js"></script>
</body>
</html>
`;
const SCRIPT = `const modoDeExibicao = window.matchMedia('(display-mode: standalone)').matches ? 'standalone' : 'browser';
document.getElementById('modo').textContent = 'Modo de exibição: ' + modoDeExibicao;
fetch('/api/relatorio', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ modoDeExibicao }) }).catch(() => {});
`;
const CABECALHOS = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-store',
};

let porta = 0;
const responder = (res, status, tipo, corpo) => { res.writeHead(status, { ...CABECALHOS, 'Content-Type': tipo }); res.end(corpo); };

const servidor = http.createServer((req, res) => {
  if (req.headers.host !== `${HOST}:${porta}`) return responder(res, 403, 'text/plain; charset=utf-8', 'Host não permitido');
  if (req.method === 'GET' && req.url === '/') return responder(res, 200, 'text/html; charset=utf-8', PAGINA);
  if (req.method === 'GET' && req.url === '/pagina.js') return responder(res, 200, 'text/javascript; charset=utf-8', SCRIPT);
  if (req.method === 'POST' && req.url === '/api/relatorio') {
    let corpo = '';
    req.on('data', (d) => { corpo += d; if (corpo.length > 1000) req.destroy(); });
    req.on('end', () => {
      let modo = null;
      try { modo = JSON.parse(corpo).modoDeExibicao; } catch { /* ignorado */ }
      if (modo === 'standalone' || modo === 'browser') process.stdout.write(`${JSON.stringify({ tipo: 'relatorio', modoDeExibicao: modo })}\n`);
      responder(res, 204, 'text/plain; charset=utf-8', '');
    });
    return undefined;
  }
  return responder(res, 404, 'text/plain; charset=utf-8', 'Não encontrado');
});

servidor.listen(0, HOST, () => {
  porta = servidor.address().port;
  process.stdout.write(`${JSON.stringify({ tipo: 'pronto', porta })}\n`);
});

// Corda de vida: o lancador fecha o pipe para encerrar; se ele morrer, o pipe fecha sozinho.
const encerrar = () => process.exit(0);
process.stdin.on('end', encerrar);
process.stdin.on('close', encerrar);
process.stdin.on('error', encerrar);
process.stdin.resume();
