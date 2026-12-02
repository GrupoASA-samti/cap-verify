// Prototipo do aplicativo instalavel (etapa 2): ciclo de vida da janela do Edge + servidor de teste (desktop/).
// NENHUMA janela real e aberta (o Edge e FALSO), o app de producao nao e iniciado e nao ha rede externa (so 127.0.0.1).
// A listagem e o encerramento de processos sao sempre SIMULADOS: nenhum taskkill real. Temporarios em desktop/.tmp/
// (fora do %LOCALAPPDATA%), apagados no final.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, rmdir } from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  AVISO_DE_REDE_DO_EDGE, BASE_TEMPORARIA_PADRAO, CODIGOS, MENSAGEM_SEM_EDGE, PASTA_DO_DESKTOP, adquirirTrava, ambienteDoServidor, argumentosDoEdge,
  executarPrototipo, iniciarServidorDeTeste, localizarEdge, nomeDaTravaPadrao,
} from '../../desktop/ciclo.js';

const SO_WINDOWS = { skip: process.platform !== 'win32' && 'protótipo só para Windows' };
const RAIZ = fileURLToPath(new URL('../../', import.meta.url));
const temporarias = [];
after(async () => {
  for (const p of temporarias) await rm(p, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  await rmdir(BASE_TEMPORARIA_PADRAO).catch(() => {});
});

async function baseDeTeste() {
  await mkdir(BASE_TEMPORARIA_PADRAO, { recursive: true });
  const base = await mkdtemp(path.join(BASE_TEMPORARIA_PADRAO, 'testes-'));
  temporarias.push(base);
  return base;
}
const travaDeTeste = () => `\\\\.\\pipe\\cp-teste-${process.pid}-${Math.random().toString(16).slice(2)}`;
const EDGE_FALSO = 'C:\\falso\\msedge.exe';
const vivo = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
async function esperar(condicao, ms = 8_000) {
  const limite = Date.now() + ms;
  while (Date.now() < limite) { if (await condicao()) return true; await pausa(100); }
  return false;
}
const pedir = (url, { cabecalhos = {}, metodo = 'GET', corpo } = {}) => new Promise((resolve, reject) => {
  const req = http.request(url, { method: metodo, headers: cabecalhos }, (res) => {
    let texto = '';
    res.on('data', (d) => { texto += d; });
    res.on('end', () => resolve({ status: res.statusCode, texto, cabecalhos: res.headers }));
  });
  req.on('error', reject);
  req.end(corpo);
});

/** Edge FALSO: devolve um "processo" que o teste encerra quando quiser. Nenhuma janela. */
function edgeFalso(aoAbrir) {
  const aberturas = [];
  const abrir = (executavel, argumentos) => {
    const processo = new EventEmitter();
    processo.pid = 4_000_000_000 - aberturas.length; // PID inexistente; so passa pelo encerrar SIMULADO
    aberturas.push({ executavel, argumentos, processo });
    setImmediate(() => aoAbrir?.({ processo, argumentos }));
    return processo;
  };
  return { abrir, aberturas, fechar: (p) => p.emit('exit', 0) };
}
const argumento = (argumentos, nome) => argumentos.find((a) => a.startsWith(`${nome}=`))?.slice(nome.length + 1);
/** Dependencias seguras para executarPrototipo nos testes. */
async function dependencias(extra = {}) {
  const logs = [];
  const encerrados = [];
  return {
    logs, encerrados,
    opcoes: {
      localizar: () => EDGE_FALSO,
      nomeTrava: travaDeTeste(),
      baseTemporaria: await baseDeTeste(),
      listarProcessos: async () => [],
      encerrar: async (pids) => { encerrados.push(...pids); },
      log: (m) => logs.push(m),
      graciaMs: 400,
      intervaloMs: 50,
      ...extra,
    },
  };
}

// ------------------------------------------------------------------------------------------ Edge
test('localizarEdge: procura nos locais padrão, na ordem, e devolve null quando não existe', () => {
  const env = { 'ProgramFiles(x86)': 'C:\\PF86', ProgramFiles: 'C:\\PF', LOCALAPPDATA: 'C:\\LA' };
  const em = (raiz) => path.join(raiz, 'Microsoft', 'Edge', 'Application', 'msedge.exe');
  assert.equal(localizarEdge({ env, existe: () => true }), em('C:\\PF86'));
  assert.equal(localizarEdge({ env, existe: (c) => c === em('C:\\PF') }), em('C:\\PF'));
  assert.equal(localizarEdge({ env, existe: (c) => c === em('C:\\LA') }), em('C:\\LA'));
  assert.equal(localizarEdge({ env, existe: () => false }), null);
  assert.equal(localizarEdge({ env: {}, existe: () => true }), null);
});

test('Edge ausente: avisa claramente que é msedge.exe, sai com código próprio e não cria nada nem pega a trava', async () => {
  const { opcoes, logs } = await dependencias({ localizar: () => null });
  const r = await executarPrototipo({ ...opcoes, abrirEdge: () => assert.fail('não pode tentar abrir') });
  assert.equal(r.codigo, CODIGOS.edgeAusente);
  assert.deepEqual(logs, [MENSAGEM_SEM_EDGE]);
  assert.match(logs[0], /msedge\.exe/);
  assert.match(logs[0], /específico para o Edge/);
  assert.equal(r.base, null);
  assert.equal(r.pidDoServidor, null);
  assert.deepEqual(await readdir(opcoes.baseTemporaria), []);
  const trava = await adquirirTrava(opcoes.nomeTrava);
  assert.ok(trava, 'a trava não foi pega');
  await trava.liberar();
});

test('argumentos do Edge: janela de aplicativo, perfil próprio, sem modo em segundo plano e com o pedido de bloqueio de rede (não é garantia)', () => {
  // O aviso so relata o que foi observado: sem atribuir independencia, envio nem ausencia de envio.
  assert.match(AVISO_DE_REDE_DO_EDGE, /duas conexões TCP atribuídas ao processo do Edge para um IP na porta 443/, 'o que foi observado é dito, não escondido');
  assert.match(AVISO_DE_REDE_DO_EDGE, /destino, protocolo, conteúdo e causa não foram determinados/);
  assert.doesNotMatch(AVISO_DE_REDE_DO_EDGE, /próprio|própri[ao]s|independente|HTTPS|enviad|sem rede|zero rede/i);
  const args = argumentosDoEdge({ url: 'http://127.0.0.1:54321/', perfil: 'C:\\temp\\perfil' });
  assert.equal(args[0], '--app=http://127.0.0.1:54321/');
  assert.equal(args[1], '--user-data-dir=C:\\temp\\perfil');
  for (const esperado of ['--no-first-run', '--no-default-browser-check', '--disable-background-mode', '--disable-background-networking',
    '--disable-component-update', '--disable-sync', '--disable-extensions', '--proxy-server=http://127.0.0.1:9',
    '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1']) assert.ok(args.includes(esperado), esperado);
  assert.ok(!args.some((a) => /headless|remote-debugging|no-sandbox|disable-web-security/.test(a)), 'nada que enfraqueça a segurança do navegador');
  for (const url of ['https://127.0.0.1:1/', 'http://localhost:1/', 'http://exemplo.com/', 'file:///C:/x']) {
    assert.throws(() => argumentosDoEdge({ url, perfil: 'C:\\p' }), /só abre/, url);
  }
  assert.throws(() => argumentosDoEdge({ url: 'http://127.0.0.1:1/', perfil: 'relativo' }), /absoluto/);
});

// ------------------------------------------------------------------------------------------ servidor de teste e porta
test('o ambiente do servidor leva APP_DADOS temporária e nada que a vença (nem chave, nem NODE_OPTIONS)', () => {
  const env = ambienteDoServidor({
    PATH: 'x', dados_dir: 'C:\\real\\dados', DADOS_DIR: 'C:\\real', EXPORT_DIR: 'C:\\e', CACHE_DIR: 'C:\\c', ENV_FILE: 'C:\\.env',
    GOOGLE_MAPS_ROUTES_API_KEY: 'segredo', GOOGLE_ROTAS_ATIVO: 'sim', NODE_OPTIONS: '--import=x', APP_DADOS: 'C:\\instalacao-real',
  }, 'C:\\temp\\app-dados');
  assert.deepEqual(env, { PATH: 'x', APP_DADOS: 'C:\\temp\\app-dados' });
});

test('seleção de porta: o servidor de teste usa uma porta livre em 127.0.0.1, diferente das já ocupadas', SO_WINDOWS, async () => {
  const base = await baseDeTeste();
  const ocupado = net.createServer();
  await new Promise((r) => ocupado.listen(0, '127.0.0.1', r));
  const portaOcupada = ocupado.address().port;
  const a = await iniciarServidorDeTeste({ env: ambienteDoServidor(process.env, path.join(base, 'a')) });
  const b = await iniciarServidorDeTeste({ env: ambienteDoServidor(process.env, path.join(base, 'b')) });
  try {
    for (const s of [a, b]) {
      assert.ok(Number.isInteger(s.porta) && s.porta > 0 && s.porta < 65_536);
      assert.notEqual(s.porta, portaOcupada);
      assert.equal(s.url, `http://127.0.0.1:${s.porta}/`);
    }
    assert.notEqual(a.porta, b.porta, 'duas instâncias do servidor, duas portas');
    await assert.rejects(pedir(`http://[::1]:${a.porta}/`), 'só 127.0.0.1 (não escuta no IPv6)');
  } finally {
    await a.fechar();
    await b.fechar();
    await new Promise((r) => ocupado.close(r));
  }
  assert.equal(vivo(a.pid), false);
  assert.equal(vivo(b.pid), false);
});

test('servidor de teste: só página falsa, Host conferido, sem endereço externo, e recusa iniciar sem APP_DADOS', SO_WINDOWS, async () => {
  const base = await baseDeTeste();
  const relatorios = [];
  const s = await iniciarServidorDeTeste({ env: ambienteDoServidor(process.env, base), aoRelatorio: (m) => relatorios.push(m) });
  try {
    const pagina = await pedir(s.url);
    assert.equal(pagina.status, 200);
    assert.match(pagina.texto, /dados falsos/);
    assert.doesNotMatch(pagina.texto, /https?:\/\//, 'nenhum recurso externo');
    assert.match(pagina.cabecalhos['content-security-policy'], /default-src 'none'/);
    assert.equal((await pedir(s.url, { cabecalhos: { Host: 'exemplo.com' } })).status, 403);
    assert.equal((await pedir(`${s.url}api/ufs`)).status, 404, 'não é o app: nenhuma rota do aplicativo');
    await pedir(`${s.url}api/relatorio`, { metodo: 'POST', cabecalhos: { 'Content-Type': 'application/json' }, corpo: '{"modoDeExibicao":"standalone"}' });
    assert.ok(await esperar(() => relatorios.length === 1));
    assert.equal(relatorios[0].modoDeExibicao, 'standalone');
    assert.equal(existsSync(path.join(base, 'cache', 'marcador-do-prototipo.txt')), true, 'gravou só dentro de APP_DADOS');
  } finally {
    await s.fechar();
  }
  const semApp = { ...process.env };
  delete semApp.APP_DADOS;
  await assert.rejects(iniciarServidorDeTeste({ env: semApp }), /APP_DADOS não definida/);
});

test('se o lançador morre, o servidor de teste se encerra sozinho (sem processo escondido)', SO_WINDOWS, async () => {
  const base = await baseDeTeste();
  const codigo = `
    import { iniciarServidorDeTeste, ambienteDoServidor } from ${JSON.stringify(pathToFileURL(path.join(PASTA_DO_DESKTOP, 'ciclo.js')).href)};
    const s = await iniciarServidorDeTeste({ env: ambienteDoServidor(process.env, ${JSON.stringify(base)}) });
    console.log(s.pid);
    setInterval(() => {}, 1000);`;
  const lancador = spawn(process.execPath, ['--input-type=module', '-e', codigo], { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
  const pid = await new Promise((resolve) => lancador.stdout.once('data', (d) => resolve(Number(String(d).trim()))));
  assert.equal(vivo(pid), true);
  lancador.kill(); // morte abrupta, sem limpeza
  assert.ok(await esperar(() => !vivo(pid)), `o servidor (PID ${pid}) deveria ter saído quando o lançador morreu`);
});

// ------------------------------------------------------------------------------------------ trava de instancia unica
test('trava: a segunda é recusada; ao liberar volta a ser possível; o nome é próprio de cada usuário', SO_WINDOWS, async () => {
  const nome = travaDeTeste();
  const primeira = await adquirirTrava(nome);
  assert.ok(primeira);
  assert.equal(await adquirirTrava(nome), null, 'segunda instância recusada');
  await primeira.liberar();
  const depois = await adquirirTrava(nome);
  assert.ok(depois);
  await depois.liberar();
  assert.match(nomeDaTravaPadrao('Ana'), /^\\\\\.\\pipe\\consulta-prefeituras-prototipo-[0-9a-f]{16}$/);
  assert.equal(nomeDaTravaPadrao('Ana'), nomeDaTravaPadrao('ana'));
  assert.notEqual(nomeDaTravaPadrao('Ana'), nomeDaTravaPadrao('Bia'));
  assert.doesNotMatch(nomeDaTravaPadrao('Ana'), /ana/i, 'o nome do usuário não aparece na trava');
});

test('trava: outro PROCESSO que a detém bloqueia; se ele morrer, ela se solta sozinha (nada fica preso)', SO_WINDOWS, async () => {
  const nome = travaDeTeste();
  const codigo = `
    import { adquirirTrava } from ${JSON.stringify(pathToFileURL(path.join(PASTA_DO_DESKTOP, 'ciclo.js')).href)};
    const t = await adquirirTrava(${JSON.stringify(nome)});
    console.log(t ? 'ok' : 'ocupada');
    setInterval(() => {}, 1000);`;
  const outro = spawn(process.execPath, ['--input-type=module', '-e', codigo], { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
  assert.equal(await new Promise((r) => outro.stdout.once('data', (d) => r(String(d).trim()))), 'ok');
  assert.equal(await adquirirTrava(nome), null);
  const saiu = new Promise((r) => outro.once('exit', r));
  outro.kill();
  await saiu;
  let minha = null;
  assert.ok(await esperar(async () => (minha = await adquirirTrava(nome)) !== null), 'a trava deveria ter sido solta pelo Windows');
  await minha.liberar();
});

test('segunda instância: não cria pastas, não inicia servidor, não abre janela', SO_WINDOWS, async () => {
  const { opcoes, logs } = await dependencias();
  const detida = await adquirirTrava(opcoes.nomeTrava);
  try {
    const r = await executarPrototipo({ ...opcoes, abrirEdge: () => assert.fail('não pode abrir') });
    assert.equal(r.codigo, CODIGOS.jaAberto);
    assert.match(logs.join(' '), /já está aberto/);
    assert.equal(r.pidDoServidor, null);
    assert.deepEqual(await readdir(opcoes.baseTemporaria), []);
  } finally {
    await detida.liberar();
  }
});

// ------------------------------------------------------------------------------------------ ciclo completo e limpeza
test('ciclo completo: abre a janela (falsa), e ao fechar encerra o servidor, apaga os temporários e solta a trava', SO_WINDOWS, async () => {
  let visto = null;
  const edge = edgeFalso(async ({ processo, argumentos }) => {
    const url = argumento(argumentos, '--app');
    const perfil = argumento(argumentos, '--user-data-dir');
    const pagina = await pedir(url);
    visto = { url, perfil, status: pagina.status, marcador: existsSync(path.join(path.dirname(perfil), 'app-dados', 'cache', 'marcador-do-prototipo.txt')) };
    edge.fechar(processo);
  });
  const { opcoes, logs, encerrados } = await dependencias();
  const r = await executarPrototipo({ ...opcoes, abrirEdge: edge.abrir });
  assert.equal(r.codigo, CODIGOS.ok, logs.join('\n'));
  assert.equal(edge.aberturas.length, 1);
  assert.equal(edge.aberturas[0].executavel, EDGE_FALSO);
  assert.match(visto.url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
  assert.equal(visto.status, 200, 'o servidor respondia enquanto a janela estava aberta');
  assert.equal(visto.marcador, true, 'APP_DADOS temporária usada pelo servidor');
  assert.ok(visto.perfil.startsWith(opcoes.baseTemporaria), 'perfil do Edge temporário e isolado');
  assert.equal(r.fechamentoConfirmado, true);
  assert.equal(r.servidorEncerrado, true);
  assert.equal(vivo(r.pidDoServidor), false, 'processo do servidor encerrado');
  await assert.rejects(pedir(visto.url), 'a porta não responde mais');
  assert.equal(r.temporariosRemovidos, true);
  assert.equal(existsSync(r.base), false, 'pasta temporária (APP_DADOS e perfil) apagada');
  assert.equal(r.travaLiberada, true);
  const trava = await adquirirTrava(opcoes.nomeTrava);
  assert.ok(trava);
  await trava.liberar();
  assert.deepEqual(encerrados, [], 'fechamento normal: nenhum processo precisou ser morto');
  assert.ok(logs.includes(AVISO_DE_REDE_DO_EDGE), 'o aviso de rede aparece antes de abrir a janela');
});

test('o processo aberto sai, mas o Edge ainda tem processos do perfil: espera sumirem antes de declarar fechado', SO_WINDOWS, async () => {
  let consultas = 0;
  const edge = edgeFalso(({ processo }) => edge.fechar(processo));
  const { opcoes, encerrados } = await dependencias({ listarProcessos: async () => (++consultas < 4 ? [111, 222] : []), graciaMs: 3_000 });
  const r = await executarPrototipo({ ...opcoes, abrirEdge: edge.abrir });
  assert.equal(r.codigo, CODIGOS.ok);
  assert.equal(r.fechamentoConfirmado, true);
  assert.ok(consultas >= 4);
  assert.deepEqual(encerrados, []);
});

test('se os processos do perfil não somem, o fechamento NÃO é declarado: código próprio, só eles são encerrados', SO_WINDOWS, async () => {
  const edge = edgeFalso(({ processo }) => edge.fechar(processo));
  const { opcoes, logs, encerrados } = await dependencias({ listarProcessos: async () => [333, 444] });
  const r = await executarPrototipo({ ...opcoes, abrirEdge: edge.abrir });
  assert.equal(r.codigo, CODIGOS.fechamentoNaoConfirmado);
  assert.equal(r.fechamentoConfirmado, false);
  assert.deepEqual(r.processosRestantes, [333, 444]);
  assert.deepEqual(encerrados, [333, 444]);
  assert.match(logs.join(' '), /NÃO CONFIRMADO/);
  assert.equal(vivo(r.pidDoServidor), false);
  assert.equal(r.travaLiberada, true);
});

test('se não der para listar os processos, o fechamento NÃO é declarado (e o servidor é encerrado mesmo assim)', SO_WINDOWS, async () => {
  const edge = edgeFalso(({ processo }) => edge.fechar(processo));
  const { opcoes, logs } = await dependencias({ listarProcessos: async () => { throw new Error('não foi possível listar os processos do Edge'); } });
  const r = await executarPrototipo({ ...opcoes, abrirEdge: edge.abrir });
  assert.equal(r.codigo, CODIGOS.fechamentoNaoConfirmado);
  assert.equal(r.fechamentoConfirmado, false);
  assert.match(logs.join(' '), /NÃO CONFIRMADO/);
  assert.equal(vivo(r.pidDoServidor), false);
  assert.equal(r.temporariosRemovidos, true);
});

test('interrupção (Ctrl+C / console fechado): encerra a janela que abriu, o servidor e os temporários', SO_WINDOWS, async () => {
  const controle = new AbortController();
  const edge = edgeFalso(() => controle.abort());
  const { opcoes, encerrados } = await dependencias({ sinal: controle.signal });
  const r = await executarPrototipo({ ...opcoes, abrirEdge: edge.abrir });
  assert.equal(r.interrompido, true);
  assert.deepEqual(encerrados, [r.pidDoEdge]);
  assert.equal(vivo(r.pidDoServidor), false);
  assert.equal(r.temporariosRemovidos, true);
  assert.equal(r.travaLiberada, true);
});

test('se o servidor cair com a janela aberta, a janela é encerrada e o código indica o problema', SO_WINDOWS, async () => {
  let resultado = null;
  const edge = edgeFalso(() => {});
  // So o PID do SERVIDOR (o processo que o proprio teste criou) e derrubado.
  const { opcoes, encerrados } = await dependencias({ log: (m) => { const pid = /^Servidor de teste em .*\(PID (\d+)\)\.$/.exec(m)?.[1]; if (pid) setTimeout(() => process.kill(Number(pid)), 200); } });
  resultado = await executarPrototipo({ ...opcoes, abrirEdge: edge.abrir });
  assert.equal(resultado.codigo, CODIGOS.servidor);
  assert.deepEqual(encerrados, [resultado.pidDoEdge]);
  assert.equal(resultado.temporariosRemovidos, true);
  assert.equal(resultado.travaLiberada, true);
});

test('o Edge que não consegue iniciar não deixa servidor, pasta nem trava', SO_WINDOWS, async () => {
  const edge = edgeFalso(({ processo }) => processo.emit('error', new Error('ENOENT')));
  const { opcoes } = await dependencias();
  const r = await executarPrototipo({ ...opcoes, abrirEdge: edge.abrir });
  assert.equal(r.codigo, CODIGOS.edgeAusente);
  assert.equal(vivo(r.pidDoServidor), false);
  assert.equal(r.temporariosRemovidos, true);
  assert.equal(r.travaLiberada, true);
});

test('a pasta temporária não pode ficar dentro de %LOCALAPPDATA%', async () => {
  const { opcoes, logs } = await dependencias({ env: { LOCALAPPDATA: RAIZ } });
  const r = await executarPrototipo({ ...opcoes, abrirEdge: () => assert.fail('não pode abrir') });
  assert.equal(r.codigo, CODIGOS.erroDeConfiguracao);
  assert.match(logs.join(' '), /não pode ficar dentro de %LOCALAPPDATA%/);
  assert.deepEqual(await readdir(opcoes.baseTemporaria), []);
});

// ------------------------------------------------------------------------------------------ estatico
test('desktop/: sem dependências, sem o app de produção, sem dados reais e sem endereço fora de 127.0.0.1', async () => {
  const arquivos = (await readdir(PASTA_DO_DESKTOP)).filter((f) => f.endsWith('.js'));
  assert.deepEqual(arquivos.sort(), ['ciclo.js', 'lancador.js', 'servidor-teste.js']);
  for (const arquivo of arquivos) {
    const fonte = (await readFile(path.join(PASTA_DO_DESKTOP, arquivo), 'utf8')).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    for (const [, origem] of fonte.matchAll(/from '([^']+)'/g)) {
      // o lancador (etapa 3) tambem importa o iniciador do app simulado, que tem o seu proprio teste
      assert.ok(origem.startsWith('node:') || origem === './ciclo.js' || origem === '../src/app/caminhos.js' || (arquivo === 'lancador.js' && origem === './simulacao/app-simulado.js'), `${arquivo}: import ${origem}`);
    }
    assert.doesNotMatch(fonte, /server\.js|src\/connectors|carregarEnv|arquivoDeAmbiente|pastaDosDados|pastaDasExportacoes/, `${arquivo}: nada do app de produção nem de dados`);
    for (const [url] of fonte.matchAll(/https?:\/\/[^'"`\s)]+/g)) assert.match(url, /^http:\/\/(127\.0\.0\.1|\$\{HOST\})/, `${arquivo}: ${url}`);
    assert.doesNotMatch(fonte, /\bfetch\(\s*['"`]https?:|node:https|node:dns/, `${arquivo}: sem saída de rede`);
  }
});
