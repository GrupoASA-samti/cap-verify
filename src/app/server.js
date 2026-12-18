/**
 * Servidor web LOCAL (etapa 1 da aplicacao web).
 *
 * - Escuta SOMENTE em 127.0.0.1 (nunca em 0.0.0.0): so este computador acessa.
 * - Sem dependencias externas (node:http).
 * - Rejeita requisicoes cujo cabecalho Host nao seja 127.0.0.1/localhost na
 *   porta do servidor (protecao contra DNS rebinding).
 * - So GET/HEAD, exceto POST em /api/lotes (criar/cancelar lote), PUT da
 *   conferencia manual e da selecao e POST das rotas; todos exigem
 *   Content-Type application/json (impede formularios de outros sites) e, se
 *   houver cabecalho Origin, que seja esta mesma aplicacao.
 *   Arquivos estaticos por lista fixa (sem caminho livre).
 * - Iniciado pelo pacote, exige tambem o cookie da sessao em todo pedido (sessao-local.js). Com `npm run web`, nao.
 * - Entradas do usuario: codigo IBGE de 7 digitos, texto de busca (ate 60
 *   caracteres), sigla de UF e limite numerico; todas validadas. Nunca URL.
 *
 * Uso: npm.cmd run web   (ou: node src/app/server.js)
 */

import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { consultarTudo } from './consolidar.js';
import { obterMunicipios, buscar, listarUfs, aquecerCache, LIMITE_MAXIMO, SEM_PREFEITURA } from './municipios.js';
import { criarGerenciadorDeLotes, ErroDeLote } from './lote.js';
import { estadoDosCaches } from './cache-fontes.js';
import { montarPlanilhas, gerarBuffer } from './exportar-excel.js';
import { nomeBaseDoArquivo, salvarSemSobrescrever, lerExportacao, listarExportacoes, pastaDasExportacoes, TIPO_XLSX } from './exportacoes.js';
import { lerVersaoDoApp, inserirVersaoNaPagina } from './versao.js';
import { criarArmazenamento } from './manual-armazenamento.js';
import { criarServicoManual, ErroManual, pastaDosDadosManuais } from './manual-servico.js';
import { pastaDoCache, pastaDasPreferencias } from './caminhos.js';
import { criarArmazenamentoDaSelecao, ErroDeSelecao } from './selecao-armazenamento.js';
import { listarQuarentena } from './quarentena.js';
import { carregarEnv } from './env.js';
import { criarContador } from './rotas-contador.js';
import { criarServicoRotasGoogle, ErroRotas, recursoLigado } from './rotas-google.js';
import { lerConfiguracaoDasRotas } from './rotas-configuracao.js';
import { comCodigoDoErro } from './registro-seguro.js';
import { criarEncerramentoOrdenado, EVENTO_DE_ENCERRAMENTO } from './encerramento.js';
import { criarSessaoLocal, lerCodigoDeEntrada } from './sessao-local.js';
import { calcularDistancia } from '../connectors/google-rotas/index.js';
import { obterLocalidades } from '../connectors/localidades-ibge/index.js';
import { consultarIrregularidades } from '../connectors/transferegov-irregularidades/index.js';

const HOST = '127.0.0.1';
const PORTA = Number(process.env.PORT) || 3000;
const PASTA_PUBLICA = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');

const ARQUIVOS_ESTATICOS = {
  '/': { arquivo: 'index.html', tipo: 'text/html; charset=utf-8' },
  '/app.js': { arquivo: 'app.js', tipo: 'text/javascript; charset=utf-8' },
  '/manual.js': { arquivo: 'manual.js', tipo: 'text/javascript; charset=utf-8' },
  '/rotas.js': { arquivo: 'rotas.js', tipo: 'text/javascript; charset=utf-8' },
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

// Token de sessao por execucao: ligado so quando o iniciador do pacote entrega o codigo de entrada (que sai de process.env aqui).
const sessao = criarSessaoLocal({ codigo: lerCodigoDeEntrada(), porta: PORTA, cabecalhos: CABECALHOS_DE_SEGURANCA });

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

// ---- Consulta em lote (etapa 3) ------------------------------------------
let listaParaResolver = [];
const gerenciadorDeLotes = criarGerenciadorDeLotes({
  consultar: consultarTudo,
  resolverMunicipio: (codigo) => {
    const m = listaParaResolver.find((x) => x.codigoIbge === codigo);
    return m ? { nome: m.nome, uf: m.uf, semPrefeitura: Object.hasOwn(SEM_PREFEITURA, codigo) } : null;
  },
  estadoDosArquivos: estadoDosCaches,
});

const TAMANHO_MAXIMO_DO_CORPO = 20_000;
// Uma conferencia com 50 ocorrencias de 1.000 caracteres chega a ~57 KB; 128 KB da folga e continua pequeno.
const TAMANHO_MAXIMO_DO_CORPO_MANUAL = 128 * 1024;

// ---- Conferencia manual do Transferegov (etapa 5): dados locais, nada e consultado no Transferegov ----
const armazenamentoManual = criarArmazenamento({ pasta: pastaDosDadosManuais() });
const servicoManual = criarServicoManual({ armazenamento: armazenamentoManual, obterMunicipios, semPrefeitura: SEM_PREFEITURA });

// ---- Rotas ate a capital pelo Google (etapa 6): DESLIGADO por padrao; resultado so na tela, sem guardar ----
// A chave vem do .env (ou do ambiente), fica so na memoria do servico e e apagada de process.env.
carregarEnv();
const rotasGoogleLigado = recursoLigado(process.env.GOOGLE_ROTAS_ATIVO);
const chaveDoGoogle = process.env.GOOGLE_MAPS_ROUTES_API_KEY;
delete process.env.GOOGLE_MAPS_ROUTES_API_KEY;
// Pasta do cache (CACHE_DIR, senao <APP_DADOS>/cache, senao cache/ do projeto): a mesma regra para a lista de municipios e para
// o arquivo de localidades (ver caminhos.js).
const pastaDoCacheDeLocalidades = pastaDoCache();
// Limites das rotas por cliente (15/12/2026): lidos do ambiente (.env pelo mecanismo de sempre). Ausente = padroes de sempre;
// INVALIDO = o servico bloqueia as rotas sem ler nem gravar o contador (nunca cai no padrao em silencio).
const configuracaoDasRotas = lerConfiguracaoDasRotas();
const servicoRotasGoogle = criarServicoRotasGoogle({
  configuracao: { ativo: rotasGoogleLigado, chave: chaveDoGoogle },
  configuracaoDeRotas: configuracaoDasRotas,
  contador: criarContador({ pasta: pastaDosDadosManuais(), ...(configuracaoDasRotas.valida ? { limite: configuracaoDasRotas.limiteMensal } : {}) }),
  obterLocalidades: () => obterLocalidades({ pastaDoCache: pastaDoCacheDeLocalidades }),
  calcularDistancia,
  obterMunicipios,
  semPrefeitura: SEM_PREFEITURA,
});

// Versao (do package.json): mostrada no rodape da pagina e citada na aba de notas do Excel. Sem ela, nenhum dos dois a cita.
const versaoDoApp = lerVersaoDoApp();

/** Origem do navegador (quando enviada) precisa ser esta mesma aplicacao local. */
function origemPermitida(cabecalhoOrigin) {
  if (cabecalhoOrigin === undefined) return true; // chamadas sem navegador (curl, testes)
  return [`http://${HOST}:${PORTA}`, `http://localhost:${PORTA}`].includes(String(cabecalhoOrigin).toLowerCase());
}

async function lerCorpoJson(req, limite = TAMANHO_MAXIMO_DO_CORPO) {
  if (!String(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) {
    throw new ErroDeLote('Content-Type deve ser application/json.', 415);
  }
  const partes = [];
  let total = 0;
  for await (const parte of req) {
    total += parte.length;
    if (total > limite) throw new ErroDeLote('Corpo da requisicao grande demais.', 413);
    partes.push(parte);
  }
  try {
    return JSON.parse(Buffer.concat(partes).toString('utf8'));
  } catch {
    throw new ErroDeLote('JSON invalido.', 400);
  }
}

function hostPermitido(cabecalhoHost) {
  return [`${HOST}:${PORTA}`, `localhost:${PORTA}`].includes(String(cabecalhoHost ?? '').toLowerCase());
}

/**
 * Rotas /api/transferegov-manual (conferencia manual). Devolve true se tratou a requisicao.
 *   GET  /estado               situacao do armazenamento (pronto/bloqueado, avisos)
 *   GET  ?codigos=a,b,c        selos (ate 100 codigos)
 *   GET  /:codigo              registro e historico
 *   PUT  /:codigo              grava uma revisao (JSON, origem local, versaoEsperada)
 */
async function tratarRotaManual(req, res, url) {
  if (url.pathname !== '/api/transferegov-manual' && !url.pathname.startsWith('/api/transferegov-manual/')) return false;
  try {
    const alvo = /^\/api\/transferegov-manual(?:\/([^/]*))?$/.exec(url.pathname)?.[1];
    if (req.method === 'PUT') {
      if (!alvo) return responderJson(res, 405, { erro: 'Método não permitido.' }), true;
      if (!origemPermitida(req.headers.origin)) return responderJson(res, 403, { erro: 'Origem não permitida.' }), true;
      const corpo = await lerCorpoJson(req, TAMANHO_MAXIMO_DO_CORPO_MANUAL);
      responderJson(res, 200, await servicoManual.salvar(decodeURIComponent(alvo), corpo));
      return true;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return responderJson(res, 405, { erro: 'Método não permitido.' }), true;
    if (alvo === 'estado') {
      responderJson(res, 200, await servicoManual.estado());
    } else if (alvo === undefined) {
      const codigos = (url.searchParams.get('codigos') ?? '').split(',').map((c) => c.trim()).filter(Boolean);
      responderJson(res, 200, await servicoManual.resumos(codigos));
    } else {
      responderJson(res, 200, await servicoManual.obter(decodeURIComponent(alvo)));
    }
    return true;
  } catch (erro) {
    if (erro instanceof ErroManual) return responderJson(res, erro.status, { erro: erro.message, ...erro.extra }), true;
    if (erro instanceof ErroDeLote) return responderJson(res, erro.status, { erro: erro.message }), true;
    if (erro instanceof URIError) return responderJson(res, 400, { erro: 'Endereço inválido.' }), true;
    throw erro;
  }
}

// ---- Selecao de municipios: um arquivo proprio na pasta de preferencias; guardar nao consulta nenhuma fonte ----
const armazenamentoDaSelecao = criarArmazenamentoDaSelecao({ pasta: pastaDasPreferencias(), semPrefeitura: SEM_PREFEITURA });
// 100 municipios com os textos no limite ficam abaixo disto.
const TAMANHO_MAXIMO_DO_CORPO_DA_SELECAO = 64 * 1024;

/**
 * Rota /api/selecao. Devolve true se tratou a requisicao.
 *   GET   selecao guardada, se pode ser gravada e o aviso (arquivo invalido, ilegivel ou de outra versao)
 *   PUT   { municipios }: grava a lista inteira (JSON, origem local)
 */
async function tratarRotaDaSelecao(req, res, url) {
  if (url.pathname !== '/api/selecao') return false;
  try {
    if (req.method === 'PUT') {
      if (!origemPermitida(req.headers.origin)) return responderJson(res, 403, { erro: 'Origem não permitida.' }), true;
      const corpo = await lerCorpoJson(req, TAMANHO_MAXIMO_DO_CORPO_DA_SELECAO);
      if (corpo === null || typeof corpo !== 'object' || Object.keys(corpo).join() !== 'municipios') {
        return responderJson(res, 400, { erro: 'Envie somente a lista de municípios.' }), true;
      }
      responderJson(res, 200, await armazenamentoDaSelecao.salvar(corpo.municipios));
      return true;
    }
    if (req.method !== 'GET') return responderJson(res, 405, { erro: 'Método não permitido.' }), true;
    responderJson(res, 200, { ...(await armazenamentoDaSelecao.carregar()), semPrefeitura: Object.keys(SEM_PREFEITURA) });
    return true;
  } catch (erro) {
    if (erro instanceof ErroDeSelecao) return responderJson(res, erro.status, { erro: erro.message, codigo: erro.codigo }), true;
    if (erro instanceof ErroDeLote) return responderJson(res, erro.status, { erro: erro.message }), true;
    throw erro;
  }
}

/**
 * Rotas /api/rotas-google (consulta TEMPORARIA ao Google; nada e guardado). Devolve true se tratou a requisicao.
 *   GET  /estado                 situacao, limites e contador (nunca a chave)
 *   POST /verificar-lote         { codigos }: recusa por inteiro se maior que o saldo (nao consulta nada)
 *   POST /consulta/:codigo       uma consulta (conta ANTES de chamar o Google); o resultado vai so a quem pediu
 * Tudo com Cache-Control: no-store (ja em CABECALHOS_DE_SEGURANCA). Nada aqui registra valores em log.
 */
async function tratarRotaGoogle(req, res, url) {
  if (url.pathname !== '/api/rotas-google' && !url.pathname.startsWith('/api/rotas-google/')) return false;
  try {
    const partes = /^\/api\/rotas-google\/(estado|verificar-lote|consulta\/([^/]+))$/.exec(url.pathname);
    if (!partes) return responderJson(res, 404, { erro: 'Não encontrado.' }), true;
    if (partes[1] === 'estado') {
      if (req.method !== 'GET' && req.method !== 'HEAD') return responderJson(res, 405, { erro: 'Método não permitido.' }), true;
      responderJson(res, 200, await servicoRotasGoogle.estado());
      return true;
    }
    if (req.method !== 'POST') return responderJson(res, 405, { erro: 'Método não permitido.' }), true;
    if (!origemPermitida(req.headers.origin)) return responderJson(res, 403, { erro: 'Origem não permitida.' }), true;
    const corpo = await lerCorpoJson(req, 4_000);
    if (partes[1] === 'verificar-lote') {
      responderJson(res, 200, await servicoRotasGoogle.verificarLote(corpo?.codigos));
    } else {
      responderJson(res, 200, await servicoRotasGoogle.consultar(decodeURIComponent(partes[2])));
    }
    return true;
  } catch (erro) {
    if (erro instanceof ErroRotas) return responderJson(res, erro.status, { erro: erro.message, codigo: erro.codigo, ...erro.extra }), true;
    if (erro instanceof ErroDeLote) return responderJson(res, erro.status, { erro: erro.message }), true;
    if (erro instanceof URIError) return responderJson(res, 400, { erro: 'Endereço inválido.' }), true;
    throw erro;
  }
}

const servidor = http.createServer(async (req, res) => {
  try {
    // Encerramento ordenado em curso: nenhum pedido novo e atendido (503, sem ler nem gravar nada).
    if (encerramento.recusar(req, res)) return;
    if (!hostPermitido(req.headers.host)) {
      return responderJson(res, 403, { erro: 'Host não permitido. Acesse por http://127.0.0.1:' + PORTA });
    }
    let url;
    try {
      url = new URL(req.url, `http://${HOST}:${PORTA}`);
    } catch {
      // Endereco que nem pode ser interpretado: recusa aqui, sem cair no erro interno (que registra uma linha) antes da sessao.
      return responderJson(res, 400, { erro: 'Endereço inválido.' });
    }
    // Antes de QUALQUER rota (inclusive a pagina e os arquivos estaticos): sem a sessao, nada e lido, gravado ou consultado.
    if (sessao.tratar(req, res, url)) return;

    if (await tratarRotaManual(req, res, url)) return;
    if (await tratarRotaDaSelecao(req, res, url)) return;
    if (await tratarRotaGoogle(req, res, url)) return;

    // Registro de irregularidade do Transferegov: so quando a pessoa clica, um por vez, sem guardar o resultado.
    if (url.pathname === '/api/transferegov-irregularidades') {
      const codigo = url.searchParams.get('codigo') ?? '';
      if (!/^\d{7}$/.test(codigo)) {
        return responderJson(res, 400, { erro: 'Informe o código IBGE com exatamente 7 dígitos.' });
      }
      const chaveDaConsulta = `transferegov:${codigo}`;
      let consulta = emAndamento.get(chaveDaConsulta);
      if (!consulta) {
        if ([...emAndamento.keys()].some((c) => c.startsWith('transferegov:'))) {
          return responderJson(res, 429, { erro: 'Já há uma consulta ao Transferegov em andamento. Aguarde e tente de novo.' });
        }
        let municipio;
        try {
          municipio = (await obterMunicipios()).itens.find((m) => m.codigoIbge === codigo);
        } catch (erro) {
          return responderJson(res, 503, { erro: erro.message });
        }
        if (!municipio) return responderJson(res, 404, { erro: 'Município não encontrado na lista do IBGE.' });
        consulta = consultarIrregularidades({ codigoIbge: codigo, nome: municipio.nome, uf: municipio.uf })
          .finally(() => emAndamento.delete(chaveDaConsulta));
        emAndamento.set(chaveDaConsulta, consulta);
      }
      return responderJson(res, 200, await consulta);
    }

    // POST: criar, cancelar e exportar lotes (com Content-Type JSON e origem local).
    if (req.method === 'POST' && url.pathname.startsWith('/api/lotes')) {
      if (!origemPermitida(req.headers.origin)) {
        return responderJson(res, 403, { erro: 'Origem não permitida.' });
      }
      try {
        if (url.pathname === '/api/lotes') {
          const corpo = await lerCorpoJson(req);
          // Garante a lista carregada para validar os codigos (mesmo cache da busca).
          listaParaResolver = (await obterMunicipios()).itens;
          return responderJson(res, 202, gerenciadorDeLotes.criar(corpo?.codigos));
        }
        const exportacao = /^\/api\/lotes\/([0-9a-f]{6,20})\/exportar$/.exec(url.pathname);
        if (exportacao) {
          await lerCorpoJson(req); // exige Content-Type JSON, como os demais POST
          const lote = gerenciadorDeLotes.obter(exportacao[1]);
          if (!lote) return responderJson(res, 404, { erro: 'Lote não encontrado.' });
          if (lote.estado === 'em-andamento') throw new ErroDeLote('Aguarde o lote terminar antes de exportar.', 409);
          if (!lote.itens.some((i) => i.estado === 'concluido')) {
            throw new ErroDeLote('Nenhum município deste lote foi consultado; não há o que exportar.', 409);
          }
          // Conferencias manuais vigentes (se o armazenamento estiver bloqueado, falha: 503).
          const manuais = await servicoManual.atuaisParaExportacao(lote.itens.map((i) => i.codigoIbge));
          const { abas, contagens } = montarPlanilhas(lote, gerenciadorDeLotes.obterResultados(lote.id), { versaoDoApp, manuais });
          const buffer = await gerarBuffer(abas);
          const salvo = await salvarSemSobrescrever(buffer, nomeBaseDoArquivo(lote.id));
          return responderJson(res, 201, {
            arquivo: salvo.nome,
            bytes: salvo.bytes,
            pasta: path.basename(pastaDasExportacoes()),
            linhasPorAba: contagens,
            download: `/api/exportacoes/${salvo.nome}`,
          });
        }
        const cancelamento = /^\/api\/lotes\/([0-9a-f]{6,20})\/cancelar$/.exec(url.pathname);
        if (cancelamento) {
          const lote = gerenciadorDeLotes.cancelar(cancelamento[1]);
          return lote ? responderJson(res, 200, lote) : responderJson(res, 404, { erro: 'Lote não encontrado.' });
        }
        return responderJson(res, 404, { erro: 'Não encontrado.' });
      } catch (erro) {
        if (erro instanceof ErroDeLote) return responderJson(res, erro.status, { erro: erro.message });
        if (erro instanceof ErroManual) return responderJson(res, erro.status, { erro: erro.message });
        throw erro;
      }
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return responderJson(res, 405, { erro: 'Método não permitido.' });
    }

    if (url.pathname === '/api/lotes') {
      return responderJson(res, 200, { limites: gerenciadorDeLotes.limites(), atual: gerenciadorDeLotes.atual() });
    }

    // Lista SO nome e data (lida do nome) dos arquivos em quarentena, para o aviso dos que tem mais de 90 dias.
    // So leitura (GET): nao ha rota para apagar, mover ou restaurar, e os arquivos nao sao abertos.
    if (url.pathname === '/api/quarentena') {
      return responderJson(res, 200, await listarQuarentena(pastaDosDadosManuais()));
    }

    // Lista SO metadados (nome e data) das exportacoes, para o aviso das que tem mais de 90 dias.
    // So leitura (GET): nao ha rota para apagar, e o conteudo dos arquivos nao e aberto.
    if (url.pathname === '/api/exportacoes') {
      return responderJson(res, 200, await listarExportacoes());
    }

    // Download de uma exportacao ja gravada: so por nome, validado de forma estrita.
    const download = /^\/api\/exportacoes\/([^/]+)$/.exec(url.pathname);
    if (download) {
      let nome;
      try {
        nome = decodeURIComponent(download[1]);
      } catch {
        return responderJson(res, 400, { erro: 'Nome de arquivo inválido.' });
      }
      const conteudo = await lerExportacao(nome);
      if (!conteudo) return responderJson(res, 404, { erro: 'Arquivo de exportação não encontrado.' });
      res.writeHead(200, {
        'Content-Type': TIPO_XLSX,
        'Content-Disposition': `attachment; filename="${nome}"`,
        'Content-Length': conteudo.length,
        ...CABECALHOS_DE_SEGURANCA,
      });
      return res.end(req.method === 'HEAD' ? undefined : conteudo);
    }
    const consultaDeLote = /^\/api\/lotes\/([0-9a-f]{6,20})(?:\/municipios\/(\d{7}))?$/.exec(url.pathname);
    if (consultaDeLote) {
      const [, idDoLote, codigo] = consultaDeLote;
      if (codigo) {
        const resultado = gerenciadorDeLotes.obterResultado(idDoLote, codigo);
        return resultado ? responderJson(res, 200, resultado) : responderJson(res, 404, { erro: 'Resultado não encontrado.' });
      }
      const lote = gerenciadorDeLotes.obter(idDoLote);
      return lote ? responderJson(res, 200, lote) : responderJson(res, 404, { erro: 'Lote não encontrado.' });
    }

    if (url.pathname === '/api/municipios') {
      const busca = url.searchParams.get('busca') ?? '';
      const uf = url.searchParams.get('uf') ?? '';
      const limiteTexto = url.searchParams.get('limite');
      if (busca.length > 60) return responderJson(res, 400, { erro: 'Busca muito longa (máximo 60 caracteres).' });
      if (uf && !/^[A-Za-z]{2}$/.test(uf)) return responderJson(res, 400, { erro: 'UF inválida: use a sigla com 2 letras.' });
      if (limiteTexto !== null && !/^\d{1,3}$/.test(limiteTexto)) {
        return responderJson(res, 400, { erro: `Limite inválido: use um número de 1 a ${LIMITE_MAXIMO}.` });
      }
      let lista;
      try {
        lista = await obterMunicipios();
      } catch (erro) {
        return responderJson(res, 503, { erro: erro.message });
      }
      const resultado = buscar(lista.itens, { busca, uf, limite: limiteTexto ?? undefined });
      return responderJson(res, 200, { ...resultado, meta: lista.meta });
    }

    if (url.pathname === '/api/ufs') {
      try {
        const lista = await obterMunicipios();
        return responderJson(res, 200, { ufs: listarUfs(lista.itens), meta: lista.meta });
      } catch (erro) {
        return responderJson(res, 503, { erro: erro.message });
      }
    }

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
      let conteudo = await readFile(path.join(PASTA_PUBLICA, estatico.arquivo));
      // So a pagina recebe a versao, ja no HTML: o navegador nao faz nenhum pedido a mais por isso.
      if (estatico.arquivo === 'index.html') conteudo = inserirVersaoNaPagina(conteudo.toString('utf8'), versaoDoApp);
      return responder(res, 200, estatico.tipo, req.method === 'HEAD' ? undefined : conteudo);
    }

    return responderJson(res, 404, { erro: 'Não encontrado.' });
  } catch (erro) {
    console.error(comCodigoDoErro('Erro interno ao processar um pedido. Os detalhes não são registrados.', erro)); // fixa: nunca o texto do erro
    return responderJson(res, 500, { erro: 'Erro interno ao processar a consulta.' });
  }
});

// Encerramento ordenado (15/12/2026): acionado so pelo iniciador (corda de vida: o pipe de entrada fechou porque a janela fechou).
// Sem o evento (npm run web) nada muda. Para de aceitar pedidos, deixa os em andamento terminarem (ate o prazo), cancela o lote
// em andamento (nenhum municipio novo) e sai. So fecha ESTE servidor; nao registra nada.
const encerramento = criarEncerramentoOrdenado({
  servidor,
  antes: () => {
    const lote = gerenciadorDeLotes.atual();
    if (lote?.estado === 'em-andamento') gerenciadorDeLotes.cancelar(lote.id);
  },
  tarefas: () => {
    const lote = gerenciadorDeLotes.atual();
    return [...emAndamento.values(), ...(lote?.estado === 'em-andamento' ? [gerenciadorDeLotes.aguardar(lote.id)] : [])];
  },
});
process.on(EVENTO_DE_ENCERRAMENTO, () => { encerramento.encerrar(); });

servidor.on('error', (erro) => {
  if (erro.code === 'EADDRINUSE') {
    console.error(`A porta ${PORTA} já está em uso. Feche o outro processo ou use outra porta (ex.: $env:PORT=3001).`);
  } else {
    console.error(comCodigoDoErro('Erro no servidor local. Os detalhes não são registrados.', erro));
  }
  process.exitCode = 1;
});

servidor.listen(PORTA, HOST, () => {
  console.log(`Aplicação local em http://${HOST}:${PORTA} (somente este computador). Ctrl+C para encerrar.`);
  aquecerCache();
  // Rotas pelo Google: so mensagens fixas (nunca chave, municipio ou valor).
  servicoRotasGoogle.estado().then((e) => {
    if (e.situacao === 'desligado') console.log('[rotas google] DESLIGADO (padrão). Nenhuma chamada ao Google será feita.');
    else if (e.situacao === 'pronto') console.log(`[rotas google] ATIVO: limite mensal de ${e.limiteMensal} consultas (horário do Pacífico).`);
    else if (e.situacao === 'configuracao-invalida') console.warn('[rotas google] ATIVO, mas a configuração dos limites é inválida. Nenhuma chamada será feita nem contada até corrigir o .env.');
    else console.warn(`[rotas google] ATIVO, mas BLOQUEADO (${e.situacao}). Nenhuma chamada será feita até resolver.`);
    if (e.situacao !== 'configuracao-invalida' && !e.configuracao?.valida) console.warn('[rotas google] a configuração dos limites (.env) é inválida e precisa ser corrigida antes de ligar o recurso.');
  }).catch(() => console.warn('[rotas google] não foi possível ler o estado do contador.'));
  // Prepara os dados manuais (cria a pasta, confere o arquivo). Se estiver corrompido, o servidor continua de pe,
  // mas a conferencia manual fica bloqueada e a interface mostra o motivo (nada e sobrescrito).
  armazenamentoManual.iniciar().then(
    () => {
      armazenamentoManual.estado().then((e) => {
        // Mensagens fixas: o aviso e o motivo reais trazem nome de arquivo, codigo de municipio ou trecho do conteudo, e ficam so na tela.
        if (e.aviso) console.warn('[dados manuais] AVISO: o arquivo de dados exigiu atenção ao iniciar (por exemplo, uma restauração). Os detalhes aparecem na tela do aplicativo e não são registrados aqui.');
        if (e.estado === 'bloqueado') console.error('[dados manuais] BLOQUEADO: a conferência manual ficou bloqueada e nada foi sobrescrito. O motivo aparece na tela do aplicativo e não é registrado aqui.');
      }).catch(() => {});
    },
    (erro) => console.error(comCodigoDoErro('[dados manuais] falha ao iniciar. Os detalhes não são registrados.', erro)),
  );
});
