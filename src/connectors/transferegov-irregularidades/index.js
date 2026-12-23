/**
 * Consulta de Registro de Irregularidade do Transferegov (acesso livre), por municipio, SOB DEMANDA.
 *
 * Nao ha API para este registro: o conector percorre a mesma tela publica que a pessoa usaria, com cookies proprios
 * (um conjunto novo a cada consulta, so em memoria). Passos: abrir o acesso livre, escolher a UF, escolher o municipio,
 * "Consultar" e abrir o detalhe de cada registro para ler o "Quadro de Eventos". Se a tela mudar, o resultado e
 * `indisponivel`; nunca se completa com outra fonte nem se conclui que o municipio esta regular.
 *
 * Nada e guardado nem registrado em log. Relator e interessados (podem ser nomes de pessoas) nao sao lidos.
 */
import { URL_PUBLICA, URL_DA_LISTA, validarUrlOficial } from './origem-oficial.js';

export const FONTE = 'Transferegov — Consulta de Registro de Irregularidade (acesso livre)';
export const LIMITE_MS = 30_000;
export const COBERTURA = Object.freeze([
  'Só o que a tela “Registro de Irregularidade” devolve ao filtrar por UF e município: inclui qualquer ente ou entidade cadastrado no município (confira o CNPJ de cada linha).',
  'Não é o CAUC, não traz a situação de convênios e não substitui a certidão ou a consulta oficial.',
  'As datas são de registro no sistema, não de início nem de fim da dívida.',
]);

const P = 'formListarIrreguralidadeTribunal';
const R = 'formPesquisaIrregularidades';
const DATA = /^\d{2}\/\d{2}\/\d{4}$/;

class Falha extends Error {}

const decodificar = (s) => s
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
const texto = (html) => decodificar(html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const chave = (nome) => String(nome).normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().replace(/['’`´-]/g, ' ').replace(/\s+/g, ' ').trim();

/** Celulas (texto) de cada linha do corpo da tabela com esse id; null se a tabela nao esta na pagina. */
function linhasDaTabela(html, id) {
  const inicio = html.indexOf(`id="${id}"`);
  if (inicio < 0) return null;
  const corpo = /<tbody[^>]*>([\s\S]*?)<\/tbody>/.exec(html.slice(inicio))?.[1];
  if (corpo === undefined) return null;
  return [...corpo.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map(([, tr]) => ({
    html: tr,
    celulas: [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => texto(m[1])),
  }));
}

function estadoDaTela(html) {
  const valor = /name="javax\.faces\.ViewState"[^>]*value="([^"]*)"/.exec(html)?.[1];
  if (!valor) throw new Falha('A tela do Transferegov veio sem o estado esperado.');
  return decodificar(valor);
}

/** Navegador minimo: cookies por host (so nesta consulta), redirecionamentos conferidos um a um, prazo unico. */
function criarSessao({ fetch: fetchFn, prazo, agora }) {
  const cookies = new Map();
  let origem = null; // pagina que gerou o pedido; o site declara Referrer-Policy: no-referrer-when-downgrade
  return async function pedir(url, campos = null) {
    let destino = validarUrlOficial(url);
    let corpo = campos;
    for (let saltos = 0; saltos <= 3; saltos++) {
      const resta = prazo - agora();
      if (resta <= 0) throw new Falha('O Transferegov não respondeu dentro do limite de tempo.');
      const jarra = cookies.get(destino.hostname);
      const headers = {};
      if (jarra) headers.cookie = [...jarra].map(([n, v]) => `${n}=${v}`).join('; ');
      if (origem) headers.referer = origem;
      const resposta = await fetchFn(destino.href, {
        method: corpo ? 'POST' : 'GET', body: corpo, headers, redirect: 'manual', signal: AbortSignal.timeout(Math.min(resta, 15_000)),
      });
      for (const c of resposta.headers.getSetCookie()) {
        const par = c.split(';')[0];
        const i = par.indexOf('=');
        if (!cookies.has(destino.hostname)) cookies.set(destino.hostname, new Map());
        cookies.get(destino.hostname).set(par.slice(0, i), par.slice(i + 1));
      }
      if (resposta.type === 'opaqueredirect') throw new Falha('Redirecionamento sem destino verificável.');
      if (resposta.status >= 300 && resposta.status <= 399) {
        destino = validarUrlOficial(new URL(resposta.headers.get('location') ?? '', destino).href);
        corpo = null;
        continue;
      }
      const html = await resposta.text();
      origem = destino.href;
      return { status: resposta.status, html, url: destino };
    }
    throw new Falha('Redirecionamentos demais no Transferegov.');
  };
}

/** Acesso livre: a pagina publica e os formularios SAML que se enviam sozinhos, ate chegar a tela de pesquisa. */
async function abrirTela(pedir) {
  let r = await pedir(URL_PUBLICA);
  for (let i = 0; i < 3 && /onload="document\.forms\[0\]\.submit\(\)"/i.test(r.html); i++) {
    const acao = /<form[^>]*action="([^"]+)"/i.exec(r.html)?.[1] ?? '';
    const campos = [...r.html.matchAll(/<input[^>]*>/gi)]
      .map(([tag]) => [/name="([^"]+)"/i.exec(tag)?.[1], decodificar(/value="([^"]*)"/i.exec(tag)?.[1] ?? '')])
      .filter(([nome]) => nome);
    r = await pedir(new URL(decodificar(acao), r.url).href, new URLSearchParams(campos));
  }
  if (r.status !== 200 || !r.html.includes(`${P}:selectOneMenuUF`)) throw new Falha(`O acesso livre do Transferegov não abriu (HTTP ${r.status}).`);
  return r.html;
}

function camposDaPesquisa(uf, estado) {
  const campos = new URLSearchParams();
  for (const nome of ['inputTextNomeProponente', 'inputTextIdentificacaoProponente', 'selectOneMenuMun', 'categoriaProponente', 'inputTextCodOrgao', '_idJsp63', '_idJsp84InputDate', 'idDataFimInputDate']) {
    campos.set(`${P}:${nome}`, '');
  }
  campos.set(`${P}:selectOneMenuUF`, uf);
  campos.set(`${P}_SUBMIT`, '1');
  campos.set('javax.faces.ViewState', estado);
  return campos;
}

/** Pesquisa UF + municipio e devolve as linhas conferidas (todas do municipio pedido) e o total anunciado. */
async function pesquisar(pedir, tela, { nome, uf }) {
  const ajax = camposDaPesquisa(uf, estadoDaTela(tela));
  ajax.set('AJAXREQUEST', '_viewRoot');
  ajax.set(`${P}:_idJsp53`, `${P}:_idJsp53`);
  const opcoes = await pedir(`${URL_DA_LISTA}?javax.portlet.faces.DirectLink=true`, ajax);
  const lidas = [...opcoes.html.matchAll(/<option value="([^"]+)"[^>]*>([^<]*)</g)];
  if (lidas.length === 0) throw new Falha('A tela do Transferegov veio sem a lista de municípios.');
  const iguais = lidas.filter((m) => chave(decodificar(m[2])) === chave(nome));
  if (iguais.length !== 1) throw new Falha(`A lista de municípios do Transferegov não tem exatamente um “${nome}” em ${uf} (encontrados: ${iguais.length}).`);
  const codigo = iguais[0][1];

  const estado = opcoes.html.includes('javax.faces.ViewState') ? estadoDaTela(opcoes.html) : estadoDaTela(tela);
  const marcado = (html, valor) => new RegExp(`<option value="${valor.replace(/\W/g, '')}"[^>]*selected`).test(html);
  let anterior = estado;
  let r;
  let linhas;
  let confirmada = false;
  // A tela as vezes ignora o municipio na primeira vez e devolve a UF inteira: repete o "Consultar" (ate 3 vezes).
  for (let tentativa = 0; tentativa < 3 && !confirmada; tentativa++) {
    const campos = camposDaPesquisa(uf, anterior);
    campos.set(`${P}:selectOneMenuMun`, codigo);
    campos.set(`${P}:buttonConsultar`, 'Consultar');
    r = await pedir(URL_DA_LISTA, campos);
    linhas = linhasDaTabela(r.html, `${R}:dtTableBeans`);
    confirmada = r.status === 200 && marcado(r.html, uf) && marcado(r.html, codigo)
      && Boolean(linhas?.every(({ celulas: c }) => c.length === 10 && DATA.test(c[0]) && c[7] === uf && chave(c[8]) === chave(nome)));
    if (!confirmada) anterior = estadoDaTela(r.html);
  }
  if (!confirmada) throw new Falha('A resposta do Transferegov não pôde ser confirmada como a consulta deste município.');
  const total = Number(/id="countPage">[^<]*\((\d+)\s+ite/.exec(r.html)?.[1] ?? linhas.length);
  // Lista vazia com registros anunciados e uma resposta quebrada: nunca pode virar "nenhum registro encontrado".
  if (linhas.length === 0 && total > 0) throw new Falha('O Transferegov anunciou registros, mas devolveu a lista vazia.');
  return { pagina: r.html, linhas, total };
}

/** Abre o detalhe de um registro e devolve os eventos, ou null se nao der para confirmar que o detalhe e dele. */
async function eventosDoRegistro(pedir, estadoDaLista, linha) {
  const alvo = /oamSubmitForm\('[^']+','([^']+)',null,\[\['idIrregularidade','(\d+)'\]\]\)/.exec(decodificar(linha.html));
  if (!alvo) return null;
  const clicar = (estado) => pedir(URL_DA_LISTA, new URLSearchParams({
    [`${R}_SUBMIT`]: '1', [`${R}:_idcl`]: alvo[1], idIrregularidade: alvo[2], 'javax.faces.ViewState': estado,
  }));
  let r = await clicar(estadoDaLista);
  // Depois de um detalhe, o primeiro clique devolve a lista de novo; o segundo, a partir dela, abre o detalhe.
  if (!r.html.includes('listaEventos')) r = await clicar(estadoDaTela(r.html));
  const corrido = texto(r.html);
  const publicacao = /Data de Publica..o do Ato (\d{2}\/\d{2}\/\d{4})/.exec(corrido)?.[1];
  const tabela = linhasDaTabela(r.html, 'formDetalharRegistroIrregularidade:listaEventos');
  if (!tabela?.length || !corrido.includes(linha.celulas[5]) || publicacao !== linha.celulas[0]) return null;
  return tabela.map(({ celulas: [evento, dataInformada, execucaoNoSistema] }) => ({
    evento, dataInformada: dataInformada || null, execucaoNoSistema: execucaoNoSistema || null,
  }));
}

/**
 * @param {{ codigoIbge: string, nome: string, uf: string }} municipio
 * @returns {Promise<object>} status `ok` | `parcial` | `indisponivel`; `registros` vazio com `ok` = nenhum registro encontrado.
 */
export async function consultarIrregularidades(municipio, { fetch: fetchFn = globalThis.fetch, agora = Date.now, limiteMs = LIMITE_MS } = {}) {
  const inicio = agora();
  const base = { fonte: FONTE, url: URL_PUBLICA, coletadoEm: new Date(inicio).toISOString(), municipio, cobertura: COBERTURA };
  const pedir = criarSessao({ fetch: fetchFn, prazo: inicio + limiteMs, agora });
  let pesquisa;
  try {
    pesquisa = await pesquisar(pedir, await abrirTela(pedir), municipio);
  } catch (erro) {
    // Tempo e rede so quando o proprio erro diz; qualquer outro fica como nao identificado.
    const motivo = erro instanceof Falha || erro.name === 'ErroDeOrigemNaoPermitida'
      ? erro.message
      : erro.name === 'TimeoutError' ? 'O Transferegov não respondeu dentro do limite de tempo.'
      : erro.message === 'fetch failed' || erro.message === 'terminated' ? 'Não foi possível falar com o Transferegov (falha de rede).'
      : 'A consulta ao Transferegov não foi concluída por um erro não identificado.';
    return { ...base, status: 'indisponivel', motivo, registros: null };
  }

  const { pagina, linhas, total } = pesquisa;
  const registros = [];
  for (const linha of linhas) {
    const [dataDoRegistro, orgao, tipo, ato, numeroDoAto, cnpj, ente, , , situacao] = linha.celulas;
    let eventos = null;
    if (agora() - inicio < limiteMs) {
      try {
        eventos = await eventosDoRegistro(pedir, estadoDaTela(pagina), linha);
      } catch {
        // Falha num detalhe nao apaga os demais: este registro sai sem as datas, com o motivo.
      }
    }
    registros.push({ dataDoRegistro, orgao, tipo, ato, numeroDoAto, cnpj, ente, situacao, eventos });
  }

  const motivos = [];
  const semDatas = registros.filter((r) => !r.eventos).length;
  if (semDatas) motivos.push(`As datas dos eventos de ${semDatas} registro(s) não foram obtidas ou confirmadas (limite de ${limiteMs / 1000} s ou falha no detalhe).`);
  // shortcut: le so a primeira pagina (15 registros); paginar exige o AJAX da tela e um caso real para conferir.
  if (total > linhas.length) motivos.push(`Há ${total} registros e só os ${linhas.length} da primeira página foram lidos; veja o restante na tela oficial.`);
  return { ...base, status: motivos.length ? 'parcial' : 'ok', ...(motivos.length ? { motivo: motivos.join(' ') } : {}), registros, total };
}
