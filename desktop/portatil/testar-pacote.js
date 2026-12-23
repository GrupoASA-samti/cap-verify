/**
 * Teste ISOLADO do pacote portatil ja gerado (nao vai dentro do pacote).
 *
 * Copia o pacote para uma pasta temporaria FORA do projeto (assim uma biblioteca que faltasse no pacote nao seria suprida pelo
 * node_modules do projeto) e fora do %LOCALAPPDATA%, e entao:
 *   1. confere o conteudo;
 *   2. roda `iniciar.cmd --verificar` (Node embutido carregando o aplicativo e as bibliotecas);
 *   3. sobe o servidor DO PACOTE com o node.exe DO PACOTE, com isolamento e fontes simuladas (do projeto), APP_DADOS temporaria,
 *      ENV_FILE inexistente e Google desligado; percorre a interface e o fluxo de consulta (sem gravar resultados); abre uma segunda vez;
 *   4. confere encerramento, limpeza e que o pacote nao foi alterado.
 *
 * Tambem confere que a selecao de municipios gravada numa abertura aparece na seguinte, em outra porta, e que o arquivo dela
 * fica em <APP_DADOS>/preferencias, fora do pacote (a pasta de dados do teste e sempre temporaria).
 *
 * Sem opcao o Edge e FALSO. Com janela REAL (o processo do Edge pode fazer conexoes proprias, que este teste nao bloqueia):
 *   --janela              espera a pessoa fechar a janela no X (ate 5 minutos);
 *   --janela-automatica   depois de a pagina carregar, encerra SOMENTE o processo do Edge que o teste abriu (nao e o mesmo que o X);
 *   --janela-selecao      DUAS janelas reais, para a pessoa conferir a selecao: adicionar um municipio ficticio, fechar no X e
 *                         ver que ele continua na segunda janela (que tambem se fecha no X).
 * O teste nao usa PowerShell, tasklist nem WMI: confere os processos que ele mesmo abriu pela referencia do Node.
 *
 * Uso: dist-portatil\<pacote>\runtime\node.exe desktop\portatil\testar-pacote.js [--janela | --janela-automatica | --janela-selecao]
 */

import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LICENCAS_SUPLEMENTARES, conferirPacote, dependenciasDeProducao, listarArquivos, sha256 } from './conferir-pacote.js';
import { NODE_EMBUTIDO, RAIZ_DO_PROJETO } from './gerar-pacote.js';
import { resumirEventos } from '../simulacao/app-simulado.js';
import { MUNICIPIO_FICTICIO } from '../simulacao/fontes-falsas.js';

const conferirSelecaoNaJanela = process.argv.includes('--janela-selecao');
const modoDaJanela = process.argv.includes('--janela') || conferirSelecaoNaJanela ? 'manual'
  : process.argv.includes('--janela-automatica') ? 'automatica' : null;
const checagens = [];
const conferir = (nome, ok, detalhe = '') => {
  checagens.push({ nome, ok: Boolean(ok) });
  console.log(`${ok ? 'OK    ' : 'FALHOU'} ${nome}${detalhe ? ` (${detalhe})` : ''}`);
};
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const vivo = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

// Cookie da sessao da abertura atual (token de sessao por execucao). `pedir` o envia, menos quando `semSessao` e pedido.
let cookieDaSessao = null;
const pedir = (url, { metodo = 'GET', corpo, cabecalhos = {}, semSessao = false } = {}) => new Promise((resolve, reject) => {
  const enviados = cookieDaSessao && !semSessao ? { ...cabecalhos, Cookie: cookieDaSessao } : cabecalhos;
  const req = http.request(url, { method: metodo, headers: enviados, agent: false }, (res) => {
    const partes = [];
    res.on('data', (d) => partes.push(d));
    res.on('end', () => {
      const bytes = Buffer.concat(partes);
      const texto = bytes.toString('utf8');
      resolve({ status: res.statusCode, cabecalhos: res.headers, bytes, texto, json: () => JSON.parse(texto) });
    });
  });
  req.on('error', reject);
  req.end(corpo);
});

/** O que a janela faz ao abrir: entra com o codigo e guarda o cookie. Devolve o endereco da pagina, ja sem o codigo. */
async function entrarNaSessao(urlDeAbertura) {
  cookieDaSessao = null;
  const origem = new URL(urlDeAbertura).origin;
  conferir('sem a sessão, o servidor do pacote recusa a página e a API (401)',
    (await pedir(`${origem}/`)).status === 401 && (await pedir(`${origem}/api/selecao`)).status === 401);
  const entrada = await pedir(urlDeAbertura);
  const recebido = String(entrada.cabecalhos['set-cookie']?.[0] ?? '');
  conferir('o código de entrada dá o cookie da sessão e leva à página', entrada.status === 303 && entrada.cabecalhos.location === '/'
    && /HttpOnly/.test(recebido) && /SameSite=Strict/.test(recebido), `HTTP ${entrada.status}`);
  conferir('o código de entrada não vale uma segunda vez', (await pedir(urlDeAbertura, { semSessao: true })).status === 401);
  cookieDaSessao = recebido.split(';')[0];
  return `${origem}/`;
}

async function retrato(pasta) {
  const mapa = [];
  for (const caminho of (await listarArquivos(pasta)).arquivos) mapa.push(`${caminho} ${sha256(await readFile(path.join(pasta, caminho)))}`);
  return mapa.join('\n');
}

// ------------------------------------------------------------------------------------------------ preparacao
const versao = JSON.parse(await readFile(path.join(RAIZ_DO_PROJETO, 'package.json'), 'utf8')).version;
const pacote = path.join(RAIZ_DO_PROJETO, 'dist-portatil', `ConsultaPrefeituras-portatil-${versao}-win-x64`);
if (!existsSync(pacote)) {
  console.error(`Pacote não encontrado: ${pacote}. Gere com: node desktop/portatil/gerar-pacote.js`);
  process.exit(1);
}
const dependencias = (await dependenciasDeProducao(RAIZ_DO_PROJETO)).map((d) => d.nome);
const base = await mkdtemp(path.join(path.dirname(RAIZ_DO_PROJETO), '.tmp-pacote-'));
const copia = path.join(base, 'pacote');
const appDados = path.join(base, 'dados-do-usuario');
const localAppDataFalso = path.join(base, 'localappdata');
const pastaRealDoUsuario = process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'ConsultaPrefeituras') : null;
const pastaRealExistia = pastaRealDoUsuario ? existsSync(pastaRealDoUsuario) : false;
const fontesRecusadas = [];

try {
  conferir('pasta de teste fora do %LOCALAPPDATA%', !process.env.LOCALAPPDATA || !base.toLowerCase().startsWith(process.env.LOCALAPPDATA.toLowerCase()), base);
  const ancestrais = [];
  for (let p = base; p !== path.dirname(p); p = path.dirname(p)) ancestrais.push(path.join(p, 'node_modules'));
  conferir('nenhum node_modules acima da pasta de teste', ancestrais.every((p) => !existsSync(p)));
  await mkdir(localAppDataFalso, { recursive: true });
  await cp(pacote, copia, { recursive: true });
  const antes = await retrato(copia);

  const conteudo = await conferirPacote(copia, { dependencias });
  conferir('conteúdo do pacote aceito', conteudo.problemas.length === 0, `${conteudo.arquivos.length} arquivos, ${conteudo.bytes} bytes${conteudo.problemas.length ? `; ${conteudo.problemas.join('; ')}` : ''}`);

  // ---------------------------------------------------------------------------------------------- licencas obtidas a parte
  for (const { nome, texto, nota } of LICENCAS_SUPLEMENTARES.filter((l) => dependencias.includes(l.nome))) {
    const [conteudoDoTexto, conteudoDaNota] = await Promise.all([texto, nota].map((a) => readFile(path.join(copia, 'licencas', a), 'utf8').catch(() => '')));
    conferir(`licença de ${nome}: texto e nota de proveniência em licencas/`,
      conteudoDoTexto.startsWith('MIT License') && conteudoDaNota.includes('NÃO é parecer jurídico') && conteudoDaNota.includes('ramo main'),
      `${texto}, ${nota}`);
  }

  // ---------------------------------------------------------------------------------------------- iniciar.cmd --verificar
  const env = { ...process.env, APP_DADOS: appDados, LOCALAPPDATA: localAppDataFalso };
  const verificacao = await new Promise((resolve) => {
    const filho = spawn('cmd.exe', ['/d', '/s', '/c', `""${path.join(copia, 'iniciar.cmd')}" --verificar"`], { env, windowsVerbatimArguments: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let saida = '';
    filho.stdout.on('data', (d) => { saida += d; });
    filho.stderr.on('data', (d) => { saida += d; });
    filho.on('exit', (codigo) => resolve({ codigo, saida: saida.trim() }));
  });
  conferir('iniciar.cmd --verificar com o Node embutido', verificacao.codigo === 0 && verificacao.saida.includes(`Node v${NODE_EMBUTIDO.versao} (x64)`), verificacao.saida);
  conferir('--verificar não cria a pasta de dados', !existsSync(appDados));

  // ---------------------------------------------------------------------------------------------- aplicativo, duas vezes
  const lancar = await import(pathToFileURL(path.join(copia, 'app', 'desktop', 'portatil', 'lancar.js')).href);
  const nodeDoPacote = path.join(copia, 'runtime', 'node.exe');
  const isolamento = pathToFileURL(path.join(RAIZ_DO_PROJETO, 'desktop', 'simulacao', 'isolamento.js')).href;
  const arquivoDeAmbiente = path.join(base, 'ambiente-inexistente.env');

  const arquivoDaSelecao = path.join(appDados, 'preferencias', 'selecao-municipios.json');
  const lerSelecaoGravada = async () => JSON.parse(await readFile(arquivoDaSelecao, 'utf8'));

  async function abrir({ janela, fluxo, instrucao = 'Feche a janela do Edge no X (o teste espera até 5 minutos).', dadosDoApp = appDados }) {
    const eventos = [];
    const logs = [];
    let servidor = null;
    let falha = null;
    let edge = null;
    const interrupcao = new AbortController();
    const opcoes = {
      env: { ...env, APP_DADOS: dadosDoApp },
      raizDoPacote: copia,
      nomeTrava: `\\\\.\\pipe\\cp-pacote-${process.pid}-${Date.now()}`,
      log: (m) => logs.push(m),
      iniciarServidor: async ({ env: ambiente }) => {
        servidor = await lancar.iniciarServidorDoPacote({
          env: ambiente,
          executavel: nodeDoPacote,
          sessao: true, // como o iniciador entregue ao usuario
          preCarregar: [isolamento],
          ambienteExtra: { ENV_FILE: arquivoDeAmbiente, GOOGLE_ROTAS_ATIVO: 'nao', PROTOTIPO_RAIZ_EXTRA_PROTEGIDA: path.join(copia, 'app') },
          aoEvento: (linha) => { if (linha.startsWith('{"tipo"')) eventos.push(JSON.parse(linha)); },
        });
        return servidor;
      },
    };
    if (!janela) {
      Object.assign(opcoes, {
        localizar: () => 'C:\\falso\\msedge.exe',
        intervaloMs: 50,
        estabilidadeMs: 200,
        abrirEdge: (executavel, argumentos) => {
          // Edge FALSO: como o de verdade, mantem o arquivo lockfile no perfil enquanto "roda".
          const perfil = argumentos.find((a) => a.startsWith('--user-data-dir=')).slice('--user-data-dir='.length);
          mkdirSync(perfil, { recursive: true });
          writeFileSync(path.join(perfil, 'lockfile'), '');
          const processo = new EventEmitter();
          processo.pid = 4_000_000_000;
          setTimeout(async () => {
            try { await fluxo(await entrarNaSessao(argumentos.find((a) => a.startsWith('--app=')).slice('--app='.length))); } catch (erro) { falha = erro; }
            rmSync(path.join(perfil, 'lockfile'), { force: true });
            processo.emit('exit', 0);
          }, 150);
          return processo;
        },
      });
    } else {
      Object.assign(opcoes, {
        sinal: interrupcao.signal,
        abrirEdge: (executavel, argumentos) => {
          edge = spawn(executavel, argumentos, { stdio: 'ignore' });
          return edge;
        },
      });
    }
    const execucao = lancar.executarPortatil(opcoes);
    let terminou = false;
    execucao.finally(() => { terminou = true; });
    let prazo = null;
    if (janela) {
      // Espera a PAGINA (dentro do Edge) pedir a lista de estados, que ela busca ao abrir (os municipios so ao digitar).
      const carregou = () => eventos.some((e) => e.tipo === 'pedido' && e.edge && e.caminho === '/api/ufs');
      for (let i = 0; i < 300 && !terminou && !carregou(); i += 1) await pausa(100);
      if (!carregou()) falha = new Error('a página não terminou de abrir no Edge');
      if (janela === 'manual' && !falha) {
        console.log(`>>> ${instrucao}`);
        prazo = setTimeout(() => { falha = new Error('a janela não foi fechada em 5 minutos'); interrupcao.abort(); }, 5 * 60_000);
      } else {
        await pausa(4_000);
        edge?.kill(); // somente o processo do Edge que este teste abriu
      }
    }
        const r = await execucao;
    clearTimeout(prazo);
    const resumo = resumirEventos(eventos);
    fontesRecusadas.push(...resumo.chamadasRecusadas);
    return { r, resumo, logs, falha, pidDoEdge: edge?.pid ?? null, pid: servidor?.pid ?? null, porta: servidor?.porta ?? null };
  }

  function conferirCiclo(rotulo, e, dadosDoApp = appDados) {
    conferir(`${rotulo}: ciclo encerrado com código 0`, e.r.codigo === 0 && !e.falha, e.falha ? e.falha.message : e.logs.filter((l) => /NÃO|Não foi/.test(l)).join(' '));
    conferir(`${rotulo}: isolamento ativo, sem chamada recusada, rede, arquivo ou processo bloqueado`, e.resumo.isolamentoAtivo
      && [e.resumo.chamadasRecusadas, e.resumo.redeBloqueada, e.resumo.arquivosBloqueados, e.resumo.processosBloqueados].every((l) => l.length === 0),
    `${e.resumo.chamadasSimuladas} chamadas simuladas`);
    conferir(`${rotulo}: fechamento confirmado (processo saiu e perfil liberado) e servidor encerrado`,
      e.r.fechamentoConfirmado && e.r.sinalDoPerfilVisto && e.r.processoDoEdgeSaiu && !e.r.perfilEmUso && e.r.servidorEncerrado && e.pid && !vivo(e.pid),
      `PID do servidor ${e.pid}, porta ${e.porta}, janela aberta por ${e.r.tempoDeJanelaMs} ms`);
    conferir(`${rotulo}: temporários removidos e trava solta`, e.r.temporariosRemovidos && e.r.travaLiberada && !existsSync(path.join(dadosDoApp, 'tmp')));
  }

  const primeira = await abrir({
    janela: false,
    fluxo: async (url) => {
      const origem = url.slice(0, -1);
      const json = { 'Content-Type': 'application/json', Origin: origem };
      const pagina = await pedir(url);
      const estaticos = [];
      for (const a of ['app.js', 'rotas.js', 'estilo.css']) estaticos.push((await pedir(`${origem}/${a}`)).status);
      conferir('interface servida pelo pacote (página, scripts e estilo)', pagina.status === 200 && /Consulta de prefeituras/.test(pagina.texto) && estaticos.every((s) => s === 200));
      const busca = (await pedir(`${origem}/api/municipios?busca=Fict`)).json();
      conferir('busca devolve o município fictício', busca.itens.some((m) => m.codigoIbge === MUNICIPIO_FICTICIO.codigoIbge));
      const id = (await pedir(`${origem}/api/lotes`, { metodo: 'POST', cabecalhos: json, corpo: JSON.stringify({ codigos: [MUNICIPIO_FICTICIO.codigoIbge] }) })).json().id;
      let lote;
      for (let i = 0; i < 200; i += 1) {
        lote = (await pedir(`${origem}/api/lotes/${id}`)).json();
        if (lote.estado !== 'em-andamento' && !lote.transferegovPendentes) break;
        await pausa(100);
      }
      const resultado = (await pedir(`${origem}/api/lotes/${id}/municipios/${MUNICIPIO_FICTICIO.codigoIbge}`)).json();
      const status = Object.fromEntries(resultado.blocos.map((b) => [b.id, b.status]));
      conferir('consulta com as quatro fontes simuladas', lote.estado === 'concluido' && ['ibge', 'siconfi', 'capag', 'cauc'].every((f) => status[f] === 'ok'), JSON.stringify(status));
      conferir('nenhum resultado consultado gravado em <APP_DADOS>', !existsSync(path.join(appDados, 'cache')) && !existsSync(path.join(appDados, 'exportacoes')));
      // O isolamento simula o Transferegov FORA DO AR: o conector do pacote tem de dizer que falhou.
      const resumoDoTransferegov = lote.itens[0].transferegov?.resumo;
      conferir('Transferegov fora do ar aparece como falha, sem dado inventado', lote.transferegovPendentes === 0 && resumoDoTransferegov?.status === 'indisponivel' && resumoDoTransferegov.contagens === null, JSON.stringify(resumoDoTransferegov?.avisos));
      const rotas = await pedir(`${origem}/api/rotas-google/consulta/${MUNICIPIO_FICTICIO.codigoIbge}`, { metodo: 'POST', cabecalhos: json, corpo: '{}' });
      conferir('rotas do Google desligadas', rotas.status === 403, `HTTP ${rotas.status}`);

      const antesDeGravar = (await pedir(`${origem}/api/selecao`)).json();
      conferir('seleção começa vazia e nada é criado só por ler', antesDeGravar.municipios.length === 0 && antesDeGravar.existe === false && antesDeGravar.gravavel === true && !existsSync(arquivoDaSelecao));
      const gravacao = await pedir(`${origem}/api/selecao`, { metodo: 'PUT', cabecalhos: json, corpo: JSON.stringify({ municipios: [MUNICIPIO_FICTICIO] }) });
      const gravada = await lerSelecaoGravada().catch(() => null);
      conferir('seleção gravada em <APP_DADOS>/preferencias, só com versão e municípios',
        gravacao.status === 200 && JSON.stringify(gravada) === JSON.stringify({ versao: 1, municipios: [MUNICIPIO_FICTICIO] }), `HTTP ${gravacao.status}`);
    },
  });
  conferirCiclo('1ª abertura (Edge falso)', primeira);
  conferir('o conector do Transferegov do pacote pediu o endereço oficial', primeira.resumo.alvosSimulados.some((a) => a.includes('https://discricionarias.transferegov.sistema.gov.br/')));

  const segunda = await abrir({
    janela: false,
    fluxo: async (url) => {
      const selecao = (await pedir(`${url}api/selecao`)).json();
      conferir('2ª abertura recebe a seleção gravada na 1ª', selecao.existe === true && JSON.stringify(selecao.municipios) === JSON.stringify([MUNICIPIO_FICTICIO]));
    },
  });
  conferirCiclo('2ª abertura (Edge falso)', segunda);
  conferir('as duas aberturas usaram portas diferentes (outra origem para o navegador)', primeira.porta && segunda.porta && primeira.porta !== segunda.porta, `${primeira.porta} e ${segunda.porta}`);

  if (conferirSelecaoNaJanela) {
    // Pasta de dados NOVA e temporaria: a selecao comeca vazia e so contem o que a pessoa adicionar.
    const dadosDaConferencia = path.join(base, 'dados-da-conferencia');
    const arquivo = path.join(dadosDaConferencia, 'preferencias', 'selecao-municipios.json');
    const gravados = async () => (await readFile(arquivo, 'utf8').then(JSON.parse).catch(() => ({ municipios: [] }))).municipios;
    const um = await abrir({
      janela: 'manual', dadosDoApp: dadosDaConferencia,
      instrucao: '1ª janela: digite "Fict" na busca, clique em "Adicionar" no município fictício e feche a janela no X.',
    });
    conferirCiclo('1ª janela real, fechamento manual', um, dadosDaConferencia);
    const escolhidos = await gravados();
    conferir('a seleção feita na 1ª janela foi gravada', escolhidos.length > 0, `${escolhidos.length} município(s)`);
    const dois = await abrir({
      janela: 'manual', dadosDoApp: dadosDaConferencia,
      instrucao: '2ª janela: confira se o município aparece em "Municípios selecionados" e feche a janela no X.',
    });
    conferirCiclo('2ª janela real, fechamento manual', dois, dadosDaConferencia);
    conferir('a 2ª janela pediu a seleção ao servidor, em outra porta', dois.resumo.pedidosDoEdge.includes('GET /api/selecao') && um.porta !== dois.porta, `${um.porta} e ${dois.porta}`);
    conferir('a seleção continuou gravada depois da 2ª janela', JSON.stringify(await gravados()) === JSON.stringify(escolhidos) && escolhidos.length > 0);
    console.log('>>> Confirme você mesmo se o município apareceu na 2ª janela: o teste não enxerga a tela.');
  } else if (modoDaJanela) {
    console.log(`Abrindo uma janela REAL do Edge (fechamento ${modoDaJanela})...`);
    const real = await abrir({ janela: modoDaJanela });
    conferir('janela real do Edge carregou a interface do pacote', real.resumo.pedidosDoEdge.includes('GET /') && real.resumo.pedidosDoEdge.includes('GET /api/ufs'),
      `pedidos recebidos: ${real.resumo.pedidosRecebidos}; do Edge: ${real.resumo.pedidosDoEdge.join(', ') || 'nenhum'}`);
    conferirCiclo(`janela real, fechamento ${modoDaJanela}`, real);
    conferir('o processo do Edge aberto pelo teste terminou', real.pidDoEdge && !vivo(real.pidDoEdge), `PID ${real.pidDoEdge}`);
  }

  // ---------------------------------------------------------------------------------------------- depois
  conferir('o pacote não foi alterado pela execução (nada gravado dentro dele)', (await retrato(copia)) === antes);
  conferir('nenhuma pasta de preferências nem de dados dentro do pacote', ['preferencias', 'dados', 'exportacoes'].every((n) => !existsSync(path.join(copia, n)) && !existsSync(path.join(copia, 'app', n))));
  const gravado = (await readdir(appDados, { withFileTypes: true })).map((e) => e.name).sort();
  conferir('pasta de dados do usuário sem sobras temporárias', !gravado.includes('tmp'), `contém: ${gravado.join(', ')}`);
  conferir('o ENV_FILE nunca existiu', !existsSync(arquivoDeAmbiente) && !existsSync(path.join(appDados, '.env')));
  conferir('nada criado no LOCALAPPDATA falso', (await readdir(localAppDataFalso)).length === 0);
} catch (erro) {
  conferir('o teste terminou sem erro inesperado', false, erro.stack);
} finally {
  await rm(base, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }).catch(() => {});
  // O Windows nao deixa apagar um node.exe em execucao: apagar a pasta tambem indica que nenhum processo do pacote ficou.
  conferir('pasta temporária do teste (com o node.exe copiado) apagada', !existsSync(base));
  if (pastaRealDoUsuario) conferir('a pasta real %LOCALAPPDATA%\\ConsultaPrefeituras não foi criada pelo teste', existsSync(pastaRealDoUsuario) === pastaRealExistia);
}

const falhas = checagens.filter((c) => !c.ok).length;
if (fontesRecusadas.length > 0) console.log(`Chamadas recusadas: ${[...new Set(fontesRecusadas)].join(', ')}`);
console.log(`RESULTADO: ${checagens.length - falhas} de ${checagens.length} verificações passaram (Node do teste: ${process.version}, janela real: ${conferirSelecaoNaJanela ? 'manual, seleção' : modoDaJanela ?? 'não'}).`);
process.exitCode = falhas > 0 ? 1 : 0;
