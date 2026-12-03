// Etapa 3 do plano do app instalavel: o servidor REAL do projeto dentro do prototipo, isolado e com fontes SIMULADAS.
// Nenhuma janela do Edge (o Edge e FALSO) e nenhuma chamada externa: o isolamento recusa tudo que nao esta simulado, e os
// testes do bloqueio usam so enderecos de documentacao (192.0.2.1), que nao levam a lugar algum. Nenhum teste le dados/,
// exportacoes/, cache/ ou .env do projeto: o bloqueio de arquivos e exercitado numa raiz FALSA temporaria. Temporarios em
// desktop/.tmp/ (fora do %LOCALAPPDATA%), apagados no final.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, rmdir, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import readExcelFile from 'read-excel-file/node';
import { BASE_TEMPORARIA_PADRAO, CODIGOS, adquirirTrava, executarPrototipo } from '../../desktop/ciclo.js';
import { ambienteDoAppSimulado, iniciarAppSimulado, resumirEventos } from '../../desktop/simulacao/app-simulado.js';
import { MUNICIPIO_FICTICIO, URL_DA_PLANILHA, URL_DO_CSV, responderSimulado } from '../../desktop/simulacao/fontes-falsas.js';
import { PASTA_REAL_DO_USUARIO, RAIZ_DO_PROJETO, caminhosProtegidos, ehProtegido, problemasDoAmbiente } from '../../desktop/simulacao/protecao.js';

const SO_WINDOWS = { skip: process.platform !== 'win32' && 'protótipo só para Windows' };
const RAIZ = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
const ISOLAMENTO = pathToFileURL(path.join(RAIZ, 'desktop', 'simulacao', 'isolamento.js')).href;
const temporarias = [];
after(async () => {
  for (const p of temporarias) await rm(p, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  await rmdir(BASE_TEMPORARIA_PADRAO).catch(() => {});
});
async function baseDeTeste() {
  await mkdir(BASE_TEMPORARIA_PADRAO, { recursive: true });
  const base = await mkdtemp(path.join(BASE_TEMPORARIA_PADRAO, 'sim-'));
  temporarias.push(base);
  return base;
}
const vivo = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

/** Ambiente isolado minimo para rodar um trecho de codigo com o isolamento carregado. */
const ambienteIsolado = (base, extra = {}) => ({ ...ambienteDoAppSimulado(process.env, { appDados: path.join(base, 'app'), base, porta: 1 }), ...extra });
/** Roda `codigo` num processo com `--import isolamento.js` e devolve saida, erros, codigo de saida e eventos. */
function rodarIsolado(env, codigo) {
  return new Promise((resolve) => {
    const filho = spawn(process.execPath, ['--import', ISOLAMENTO, '--input-type=module', '-e', codigo], { cwd: RAIZ, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let saida = '';
    let erros = '';
    filho.stdout.on('data', (d) => { saida += d; });
    filho.stderr.on('data', (d) => { erros += d; });
    filho.on('exit', (status) => {
      const eventos = saida.split(/\r?\n/).filter((l) => l.startsWith('{"tipo"')).map((l) => JSON.parse(l));
      const resultado = /RESULTADO (.*)/.exec(saida)?.[1];
      resolve({ status, saida, erros, eventos, resultado: resultado ? JSON.parse(resultado) : null });
    });
  });
}

// ------------------------------------------------------------------------------------------ isolamento do ambiente
test('o ambiente do servidor real: só pastas temporárias, .env inexistente, Google desligado, sem chave nem atalhos', async () => {
  const base = await baseDeTeste();
  const env = ambienteDoAppSimulado({
    PATH: 'x', APP_DADOS: 'C:\\real', DADOS_DIR: 'C:\\real\\dados', export_dir: 'C:\\e', CACHE_DIR: 'C:\\c', ENV_FILE: 'C:\\real\\.env',
    GOOGLE_ROTAS_ATIVO: 'sim', GOOGLE_MAPS_ROUTES_API_KEY: 'chave', NODE_OPTIONS: '--import=x', PORT: '3000', HTTPS_PROXY: 'http://x',
    PROTOTIPO_RAIZ_EXTRA_PROTEGIDA: 'C:\\outra',
  }, { appDados: path.join(base, 'app-dados'), base, porta: 51234 });
  assert.deepEqual(env, {
    PATH: 'x', APP_DADOS: path.join(base, 'app-dados'), ENV_FILE: path.join(base, 'ambiente-inexistente.env'), GOOGLE_ROTAS_ATIVO: 'nao', PORT: '51234',
  });
  assert.equal(existsSync(env.ENV_FILE), false);
  assert.deepEqual(problemasDoAmbiente(env, existsSync), []);
});

test('o isolamento se recusa a iniciar se algo não está isolado (o código seguinte não roda)', SO_WINDOWS, async () => {
  const base = await baseDeTeste();
  const existente = path.join(base, 'existe.env');
  await writeFile(existente, 'GOOGLE_ROTAS_ATIVO=nao\n', 'utf8');
  const casos = {
    'sem APP_DADOS': { APP_DADOS: undefined },
    'APP_DADOS relativa': { APP_DADOS: 'relativa' },
    'APP_DADOS nas pastas reais': { APP_DADOS: path.join(RAIZ, 'dados') },
    'sem ENV_FILE': { ENV_FILE: undefined },
    'ENV_FILE existente': { ENV_FILE: existente },
    'Google ligado': { GOOGLE_ROTAS_ATIVO: 'sim' },
    'com chave': { GOOGLE_MAPS_ROUTES_API_KEY: 'chave-de-teste' },
    'com DADOS_DIR': { DADOS_DIR: path.join(base, 'x') },
    'com PREFERENCIAS_DIR': { PREFERENCIAS_DIR: path.join(base, 'x') },
    'APP_DADOS na pasta real do usuário': { APP_DADOS: PASTA_REAL_DO_USUARIO },
  };
  for (const [nome, extra] of Object.entries(casos)) {
    const env = Object.fromEntries(Object.entries(ambienteIsolado(base, extra)).filter(([, v]) => v !== undefined));
    const r = await rodarIsolado(env, "console.log('NAO_DEVERIA_RODAR')");
    assert.notEqual(r.status, 0, nome);
    assert.match(r.erros, /ISOLAMENTO: o ensaio não inicia/, nome);
    assert.doesNotMatch(r.saida, /NAO_DEVERIA_RODAR|isolamento-ativo/, nome);
    assert.doesNotMatch(r.erros, /chave-de-teste/, 'o valor da chave nunca é mostrado');
  }
});

test('proteção de caminhos (regra pura): dados/, exportacoes/, cache/, preferencias/, backups/, .env reais e a pasta real do usuário do pacote; o resto fica livre', () => {
  assert.deepEqual(caminhosProtegidos(RAIZ).map((p) => path.relative(RAIZ, p)), ['dados', 'exportacoes', 'cache', 'preferencias', 'backups']);
  assert.equal(PASTA_REAL_DO_USUARIO, path.join(homedir(), 'AppData', 'Local', 'ConsultaPrefeituras'));
  for (const alvo of ['', 'preferencias', 'preferencias/selecao-municipios.json', 'dados/x.json', '.env']) {
    assert.equal(ehProtegido(path.join(PASTA_REAL_DO_USUARIO, alvo)), true, `pasta real do usuário: ${alvo}`);
    assert.equal(ehProtegido(path.join(PASTA_REAL_DO_USUARIO, alvo), []), true, 'vale mesmo sem raiz de projeto');
  }
  assert.equal(ehProtegido(path.join(RAIZ, 'preferencias', 'selecao-municipios.json')), true);
  assert.equal(path.resolve(RAIZ_DO_PROJETO), RAIZ);
  for (const protegido of ['dados', 'dados/transferegov-manual.json', 'DADOS/x', 'exportacoes/a.xlsx', 'cache/municipios.json', 'backups/x/y', '.env', '.env.local', 'src/../.env']) {
    assert.equal(ehProtegido(path.join(RAIZ, protegido)), true, protegido);
  }
  for (const livre of ['.env.example', 'package.json', 'src/app/public/app.js', 'node_modules/x', 'desktop/.tmp/sim-1/app-dados/dados/x.json', 'dados-publicos/x']) {
    assert.equal(ehProtegido(path.join(RAIZ, livre)), false, livre);
  }
});

// ------------------------------------------------------------------------------------------ bloqueio
test('chamada não simulada é recusada (falha fechada) e registrada; a simulada responde', SO_WINDOWS, async () => {
  const base = await baseDeTeste();
  const r = await rodarIsolado(ambienteIsolado(base), `
    const tentar = async (url, init) => { try { const r = await fetch(url, init); return 'status ' + r.status; } catch (e) { return e.message.startsWith('ISOLAMENTO') ? 'recusada' : e.message; } };
    const saida = {
      ibge: await tentar('https://servicodados.ibge.gov.br/api/v1/localidades/municipios/2399999'),
      outroMunicipio: await tentar('https://servicodados.ibge.gov.br/api/v1/localidades/municipios/2313302'),
      google: await tentar('https://routes.googleapis.com/directions/v2:computeRoutes', { method: 'POST', body: '{}' }),
      telemetria: await tentar('https://www.google-analytics.com/collect?segredo=1'),
      localidades: await tentar('https://geoftp.ibge.gov.br/organizacao_do_territorio/x.zip'),
      metodo: await tentar('https://servicodados.ibge.gov.br/api/v1/localidades/municipios', { method: 'POST' }),
      endereco: await tentar('http://192.0.2.1/'),
    };
    console.log('RESULTADO ' + JSON.stringify(saida));
    process.exit(0);`);
  assert.equal(r.status, 0, r.erros);
  assert.deepEqual(r.resultado, { ibge: 'status 200', outroMunicipio: 'recusada', google: 'recusada', telemetria: 'recusada', localidades: 'recusada', metodo: 'recusada', endereco: 'recusada' });
  const resumo = resumirEventos(r.eventos);
  assert.equal(resumo.chamadasSimuladas, 1);
  assert.equal(resumo.chamadasRecusadas.length, 6);
  assert.doesNotMatch(JSON.stringify(r.eventos), /segredo/, 'parâmetros da URL não são registrados');
});

test('rede por fora do fetch também é bloqueada: conexão, consulta de nome, UDP e processo filho; o 127.0.0.1 continua', SO_WINDOWS, async () => {
  const base = await baseDeTeste();
  const r = await rodarIsolado(ambienteIsolado(base), `
    import http from 'node:http';
    import net from 'node:net';
    import dns from 'node:dns';
    import dgram from 'node:dgram';
    import { spawn } from 'node:child_process';
    const erro = (e) => (String(e?.message).startsWith('ISOLAMENTO') ? 'bloqueado' : 'OUTRO: ' + e?.code);
    const conexao = (host) => new Promise((resolve) => { const s = net.connect({ host, port: 80 }); s.on('error', (e) => resolve(erro(e))); s.on('connect', () => { s.destroy(); resolve('CONECTOU'); }); });
    const pedido = () => new Promise((resolve) => { http.get('http://192.0.2.1/x').on('error', (e) => resolve(erro(e))).on('response', () => resolve('RESPONDEU')); });
    const nome = () => new Promise((resolve) => dns.lookup('nome-que-nao-existe.invalid', (e) => resolve(e ? erro(e) : 'RESOLVEU')));
    const sincrono = (f) => { try { f(); return 'PERMITIU'; } catch (e) { return erro(e); } };
    const local = await new Promise((resolve) => { const s = http.createServer((q, res) => res.end('ok')); s.listen(0, '127.0.0.1', () => http.get('http://127.0.0.1:' + s.address().port, (res) => { res.resume(); res.on('end', () => { s.close(); resolve('ok'); }); }).on('error', (e) => resolve(e.message))); });
    console.log('RESULTADO ' + JSON.stringify({ tcp: await conexao('192.0.2.1'), http: await pedido(), dns: await nome(), udp: sincrono(() => dgram.createSocket('udp4')), filho: sincrono(() => spawn('cmd.exe')), local }));
    process.exit(0);`);
  assert.equal(r.status, 0, r.erros);
  assert.deepEqual(r.resultado, { tcp: 'bloqueado', http: 'bloqueado', dns: 'bloqueado', udp: 'bloqueado', filho: 'bloqueado', local: 'ok' });
  const resumo = resumirEventos(r.eventos);
  assert.ok(resumo.redeBloqueada.includes('192.0.2.1') && resumo.redeBloqueada.includes('udp'));
  assert.deepEqual(resumo.processosBloqueados, ['spawn']);
});

test('arquivos de uma raiz protegida são recusados e registrados; a pasta temporária continua livre (raiz FALSA)', SO_WINDOWS, async () => {
  const base = await baseDeTeste();
  const falsa = path.join(base, 'projeto-falso');
  for (const pasta of ['dados', 'exportacoes', 'cache', 'livre']) {
    await mkdir(path.join(falsa, pasta), { recursive: true });
    await writeFile(path.join(falsa, pasta, 'x.txt'), 'conteudo-falso', 'utf8');
  }
  await writeFile(path.join(falsa, '.env'), 'CHAVE=falsa\n', 'utf8');
  const r = await rodarIsolado(ambienteIsolado(base, { PROTOTIPO_RAIZ_EXTRA_PROTEGIDA: falsa }), `
    import { readFileSync, existsSync } from 'node:fs';
    import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
    import path from 'node:path';
    const falsa = ${JSON.stringify(falsa)};
    const em = (...p) => path.join(falsa, ...p);
    const tentar = async (f) => { try { await f(); return 'PERMITIU'; } catch (e) { return e.code === 'ERR_ISOLAMENTO' ? 'recusado' : e.code; } };
    console.log('RESULTADO ' + JSON.stringify({
      ler: await tentar(() => readFile(em('dados', 'x.txt'))),
      lerSincrono: await tentar(() => readFileSync(em('.env'))),
      gravar: await tentar(() => writeFile(em('exportacoes', 'novo.xlsx'), 'x')),
      criar: await tentar(() => mkdir(em('cache', 'sub'))),
      listar: await tentar(() => readdir(em('dados'))),
      existe: existsSync(em('dados', 'x.txt')),
      livre: (await readFile(em('livre', 'x.txt'), 'utf8')),
    }));
    process.exit(0);`);
  assert.equal(r.status, 0, r.erros);
  assert.deepEqual(r.resultado, { ler: 'recusado', lerSincrono: 'recusado', gravar: 'recusado', criar: 'recusado', listar: 'recusado', existe: false, livre: 'conteudo-falso' });
  assert.equal(existsSync(path.join(falsa, 'exportacoes', 'novo.xlsx')), false);
  assert.ok(resumirEventos(r.eventos).arquivosBloqueados.length >= 4);
});

test('as respostas simuladas só existem para o município fictício e para GET', async () => {
  const pedir = (url, metodo = 'GET') => responderSimulado(new URL(url), metodo);
  assert.equal(MUNICIPIO_FICTICIO.codigoIbge, '2399999');
  assert.ok(await pedir('https://servicodados.ibge.gov.br/api/v1/localidades/municipios'));
  assert.ok(await pedir(URL_DO_CSV));
  assert.ok(await pedir(URL_DA_PLANILHA));
  for (const url of [
    'https://servicodados.ibge.gov.br/api/v1/localidades/municipios/2313302',
    'https://apidatalake.tesouro.gov.br/ords/siconfi/tt/rgf?id_ente=2313302',
    'https://www.tesourotransparente.gov.br/ckan/api/3/action/package_show?id=outro',
    'https://exemplo.com/api/v1/localidades/municipios',
    'https://geoftp.ibge.gov.br/x.zip',
    'http://servicodados.ibge.gov.br/api/v1/localidades/municipios',
    'https://usuario@servicodados.ibge.gov.br/api/v1/localidades/municipios',
    'https://routes.googleapis.com/directions/v2:computeRoutes',
  ]) assert.equal(await pedir(url), null, url);
  assert.equal(await pedir('https://servicodados.ibge.gov.br/api/v1/localidades/municipios', 'POST'), null);
});

// ------------------------------------------------------------------------------------------ o fluxo completo
const pedir = (url, { metodo = 'GET', corpo, cabecalhos = {} } = {}) => new Promise((resolve, reject) => {
  const req = http.request(url, { method: metodo, headers: cabecalhos }, (res) => {
    const partes = [];
    res.on('data', (d) => partes.push(d));
    res.on('end', () => {
      const bytes = Buffer.concat(partes);
      const texto = bytes.toString('utf8');
      resolve({ status: res.statusCode, bytes, texto, json: () => JSON.parse(texto) });
    });
  });
  req.on('error', reject);
  req.end(corpo);
});
function edgeFalso(aoAbrir) {
  return (executavel, argumentos) => {
    // Como o Edge de verdade, o falso mantem o arquivo lockfile no perfil enquanto "roda".
    const perfil = argumentos.find((a) => a.startsWith('--user-data-dir=')).slice('--user-data-dir='.length);
    mkdirSync(perfil, { recursive: true });
    writeFileSync(path.join(perfil, 'lockfile'), '');
    const processo = new EventEmitter();
    processo.pid = 4_000_000_000;
    setTimeout(async () => {
      try { await aoAbrir(argumentos.find((a) => a.startsWith('--app=')).slice('--app='.length)); } finally {
        rmSync(path.join(perfil, 'lockfile'), { force: true });
        processo.emit('exit', 0);
      }
    }, 150);
    return processo;
  };
}

test('fluxo completo no app REAL isolado: página, municípios fictícios, consulta com todas as fontes, exportação e limpeza', SO_WINDOWS, async () => {
  const baseDoTeste = await baseDeTeste();
  const trava = `\\\\.\\pipe\\cp-sim-${process.pid}-${Date.now()}`;
  const visto = {};
  let falhaNoFluxo = null;
  const logs = [];
  const r = await executarPrototipo({
    localizar: () => 'C:\\falso\\msedge.exe',
    nomeTrava: trava,
    baseTemporaria: baseDoTeste,
    intervaloMs: 50,
    estabilidadeMs: 150,
    log: (m) => logs.push(m),
    iniciarServidor: async ({ env, appDados, base }) => {
      const servidor = await iniciarAppSimulado({ env, appDados, base });
      Object.assign(visto, { appDados, base, ambiente: servidor.ambiente });
      return servidor;
    },
    abrirEdge: edgeFalso(async (url) => {
      try {
        const origem = url.slice(0, -1);
        const json = { 'Content-Type': 'application/json', Origin: origem };
        const pagina = await pedir(url);
        visto.pagina = pagina.status === 200 && /Consulta de prefeituras/.test(pagina.texto) && /data-visualizacao="simplificada"/.test(pagina.texto);

        const busca = (await pedir(`${origem}/api/municipios?busca=Fict`)).json();
        visto.busca = busca.itens.map((m) => `${m.codigoIbge} ${m.nome} ${m.uf}`);
        visto.metaTotal = busca.meta.total;

        const criado = await pedir(`${origem}/api/lotes`, { metodo: 'POST', cabecalhos: json, corpo: JSON.stringify({ codigos: [MUNICIPIO_FICTICIO.codigoIbge] }) });
        const id = criado.json().id;
        let lote;
        for (let i = 0; i < 200; i += 1) {
          lote = (await pedir(`${origem}/api/lotes/${id}`)).json();
          if (lote.estado !== 'em-andamento') break;
          await new Promise((ok) => setTimeout(ok, 100));
        }
        visto.estadoDoLote = lote.estado;
        visto.resultado = (await pedir(`${origem}/api/lotes/${id}/municipios/${MUNICIPIO_FICTICIO.codigoIbge}`)).json();

        const exportado = await pedir(`${origem}/api/lotes/${id}/exportar`, { metodo: 'POST', cabecalhos: json, corpo: '{}' });
        visto.exportacao = exportado.json();
        visto.arquivoNaPastaTemporaria = existsSync(path.join(visto.appDados, 'exportacoes', visto.exportacao.arquivo));
        visto.abas = await readExcelFile((await pedir(`${origem}${visto.exportacao.download}`)).bytes);
        visto.rotas = await pedir(`${origem}/api/rotas-google/consulta/${MUNICIPIO_FICTICIO.codigoIbge}`, { metodo: 'POST', cabecalhos: json, corpo: '{}' });
        visto.gravado = (await readdir(visto.appDados, { recursive: true })).map((p) => p.replaceAll('\\', '/'));
        visto.envFileCriado = existsSync(visto.ambiente.ENV_FILE);
      } catch (erro) {
        falhaNoFluxo = erro;
      }
    }),
  });
  assert.equal(falhaNoFluxo, null, falhaNoFluxo?.stack);
  assert.equal(r.codigo, CODIGOS.ok, logs.join('\n'));

  assert.equal(visto.pagina, true, 'a interface real abriu');
  assert.deepEqual(visto.busca, ['2399999 Município Fictício de Teste CE'], 'municípios fictícios');
  assert.equal(visto.metaTotal, 5100);
  assert.equal(visto.estadoDoLote, 'concluido');
  assert.deepEqual(Object.fromEntries(visto.resultado.blocos.map((b) => [b.id, b.status])), { ibge: 'ok', siconfi: 'ok', capag: 'ok', cauc: 'ok', pendencias: 'pendente' });
  const valor = (bloco, chave) => visto.resultado.blocos.find((b) => b.id === bloco).campos.find((c) => c.chave === chave).valor;
  assert.equal(valor('ibge', 'ibge.populacao'), 12345);
  assert.equal(valor('ibge', 'ibge.transferenciasCorrentes'), 80);
  assert.equal(valor('siconfi', 'siconfi.despesaPessoal'), 41.5);
  assert.equal(valor('siconfi', 'siconfi.dclRcl'), -1);
  assert.equal(valor('capag', 'capag.classificacao'), 'B');
  assert.match(valor('cauc', 'cauc.itens'), /^3 itens/);

  assert.match(visto.exportacao.arquivo, /\.xlsx$/);
  assert.equal(visto.arquivoNaPastaTemporaria, true, 'a exportação foi gravada em <APP_DADOS>/exportacoes (temporária)');
  assert.ok(JSON.stringify(visto.abas).includes('Município Fictício de Teste'));
  assert.doesNotMatch(JSON.stringify(visto.abas), /Tauá/);
  assert.equal(visto.rotas.status, 403, 'rotas do Google desligadas');
  assert.ok(visto.gravado.includes('cache/municipios.json'));
  assert.equal(visto.envFileCriado, false, 'o .env temporário nunca existiu');

  const i = r.isolamento;
  assert.equal(i.isolamentoAtivo, true);
  assert.deepEqual(i.chamadasRecusadas, [], 'nenhuma chamada fora das simuladas');
  assert.deepEqual(i.redeBloqueada, []);
  assert.deepEqual(i.arquivosBloqueados, [], 'nenhum acesso a arquivo real');
  assert.deepEqual(i.processosBloqueados, []);
  for (const parte of ['servicodados.ibge.gov.br/api/v1/localidades', 'agregados/6579', 'pesquisas/21', 'siconfi/tt/rgf', 'package_show', 'capag-ficticia.xlsx', 'cauc-ficticio.csv']) {
    assert.ok(i.alvosSimulados.some((a) => a.includes(parte)), `fonte simulada usada: ${parte}`);
  }
  assert.ok(!i.alvosSimulados.some((a) => /googleapis|geoftp/.test(a)));

  assert.equal(r.servidorEncerrado, true);
  assert.equal(vivo(r.pidDoServidor), false);
  assert.equal(r.temporariosRemovidos, true);
  assert.equal(existsSync(r.base), false, 'APP_DADOS (com a exportação) apagada');
  assert.equal(r.travaLiberada, true);
  const livre = await adquirirTrava(trava);
  assert.ok(livre);
  await livre.liberar();
  await assert.rejects(pedir(`http://127.0.0.1:${r.porta}/`));
});

test('no app real, um município não simulado fica indisponível e nada sai: as chamadas são recusadas e registradas', SO_WINDOWS, async () => {
  const base = await baseDeTeste();
  const s = await iniciarAppSimulado({ appDados: path.join(base, 'app-dados'), base });
  let corpo;
  try {
    corpo = (await pedir(`${s.url}api/consulta?codigo=2313302`)).json();
  } finally {
    await s.fechar();
  }
  const status = Object.fromEntries(corpo.blocos.map((b) => [b.id, b.status]));
  assert.equal(status.ibge, 'indisponivel');
  assert.equal(status.siconfi, 'indisponivel');
  const resumo = s.resumo();
  assert.ok(resumo.chamadasRecusadas.some((a) => a.includes('2313302')), 'recusada e registrada');
  assert.ok(resumo.chamadasRecusadas.some((a) => a.includes('siconfi')));
  assert.deepEqual(resumo.redeBloqueada, [], 'nem chegou à camada de rede');
  assert.deepEqual(resumo.arquivosBloqueados, []);
  assert.equal(vivo(s.pid), false);
});

test('se o lançador morre, o servidor real se encerra sozinho (sem processo escondido)', { ...SO_WINDOWS, timeout: 60_000 }, async () => {
  const base = await baseDeTeste();
  const codigo = `
    import { iniciarAppSimulado } from ${JSON.stringify(pathToFileURL(path.join(RAIZ, 'desktop', 'simulacao', 'app-simulado.js')).href)};
    const s = await iniciarAppSimulado({ appDados: ${JSON.stringify(path.join(base, 'app-dados'))}, base: ${JSON.stringify(base)} });
    console.log(s.pid);
    setInterval(() => {}, 1000);`;
  const lancador = spawn(process.execPath, ['--input-type=module', '-e', codigo], { cwd: RAIZ, stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
  // Se o processo auxiliar sair sem informar o PID (o app nao subiu), o teste FALHA em vez de esperar para sempre.
  const pid = await new Promise((ok, falha) => {
    lancador.stdout.once('data', (d) => ok(Number(String(d).trim())));
    lancador.once('exit', (codigo) => falha(new Error(`o processo auxiliar saiu antes de informar o PID (código ${codigo})`)));
  });
  assert.equal(vivo(pid), true);
  lancador.kill();
  let saiu = false;
  for (let i = 0; i < 80 && !saiu; i += 1) { saiu = !vivo(pid); if (!saiu) await new Promise((ok) => setTimeout(ok, 100)); }
  assert.equal(saiu, true, `o servidor real (PID ${pid}) deveria ter saído`);
});

test('desktop/simulacao: sem dependências novas e sem tocar no código do app', async () => {
  const pasta = path.join(RAIZ, 'desktop', 'simulacao');
  const arquivos = (await readdir(pasta)).sort();
  assert.deepEqual(arquivos, ['app-simulado.js', 'fontes-falsas.js', 'isolamento.js', 'protecao.js']);
  for (const arquivo of arquivos) {
    const fonte = (await readFile(path.join(pasta, arquivo), 'utf8')).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    for (const [, origem] of fonte.matchAll(/from '([^']+)'/g)) assert.ok(origem.startsWith('node:') || origem.startsWith('./'), `${arquivo}: import ${origem}`);
    for (const [, origem] of fonte.matchAll(/import\('([^']+)'\)/g)) assert.equal(origem, 'write-excel-file/node', `${arquivo}: import dinâmico ${origem}`);
    assert.doesNotMatch(fonte, /AIza|api[_-]?key\s*=/i, arquivo);
  }
  const pacote = JSON.parse(await readFile(path.join(RAIZ, 'package.json'), 'utf8'));
  assert.deepEqual(Object.keys(pacote.dependencies).sort(), ['read-excel-file', 'write-excel-file']);
});
