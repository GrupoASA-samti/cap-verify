/**
 * Token de sessao por execucao (endurecimento, etapa 7 do plano de instalacao).
 *
 * O servidor escuta em 127.0.0.1, mas isso nao o fecha para os outros programas e usuarios do mesmo computador: quem descobrisse a
 * porta poderia ler as conferencias, baixar exportacoes ou gastar consultas. Com este modulo ATIVO, so e atendido quem entrou pela
 * janela que o iniciador abriu:
 *   1. o iniciador sorteia um CODIGO DE ENTRADA, da o codigo ao servidor pela variavel de ambiente abaixo e abre a janela em
 *      `/entrar?c=<codigo>`;
 *   2. o primeiro GET com o codigo certo recebe um cookie (HttpOnly, SameSite=Strict) com OUTRO valor, sorteado aqui, e e levado
 *      para `/` (o codigo nao fica no endereco da pagina);
 *   3. o codigo vale UMA VEZ e por pouco tempo (VALIDADE_DO_CODIGO_MS a partir da subida do servidor), porque aparece na linha de
 *      comando do Edge; dai em diante, todo pedido (pagina, scripts, /api) precisa do cookie. Sem ele: 401, antes de qualquer
 *      leitura, gravacao ou consulta. A sessao, uma vez aberta, dura enquanto o processo do servidor durar.
 *
 * DESLIGADO quando a variavel nao existe (`npm run web`, ensaios): nada muda. Variavel presente mas fora do formato: o servidor NAO
 * inicia (nunca cai em "sem protecao" por engano). Codigo e cookie ficam so na memoria; nao ha arquivo nem registro deles.
 *
 * NAO E LOGIN: nao identifica a pessoa. Nao protege contra um programa que rode como o mesmo usuario do Windows (ele le os arquivos
 * de dados direto, e poderia ler a linha de comando e usar o codigo antes do Edge). So usa node:crypto; nao registra nada.
 */

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/** Variavel pela qual o iniciador entrega o codigo ao servidor (o mesmo texto em desktop/ciclo.js; um teste confere). */
export const VARIAVEL_DO_CODIGO_DE_ENTRADA = 'CODIGO_DE_ENTRADA_DO_APP';
export const CAMINHO_DE_ENTRADA = '/entrar';
/** Prazo para o codigo de entrada ser usado. A janela abre logo depois de o servidor subir; a folga cobre um Edge lento. */
export const VALIDADE_DO_CODIGO_MS = 120_000;
/** 32 bytes em base64url. */
const FORMATO_DO_CODIGO = /^[A-Za-z0-9_-]{43}$/;

export const MENSAGEM_SEM_SESSAO =
  'Esta janela não pertence à sessão atual do aplicativo. Feche-a e abra o aplicativo de novo pelo atalho.';
export const CODIGO_SEM_SESSAO = 'SESSAO_NECESSARIA';

export function gerarCodigoDeEntrada() {
  return randomBytes(32).toString('base64url');
}

/**
 * Le o codigo do ambiente e o APAGA de la (como a chave do Google). Devolve null se a variavel nao existe.
 * Lanca, com mensagem fixa (sem o valor), se ela existe e nao tem o formato de um codigo.
 */
export function lerCodigoDeEntrada(env = process.env) {
  const valor = env[VARIAVEL_DO_CODIGO_DE_ENTRADA];
  if (valor === undefined) return null;
  delete env[VARIAVEL_DO_CODIGO_DE_ENTRADA];
  if (!FORMATO_DO_CODIGO.test(valor)) throw new Error('O código de entrada da sessão é inválido. O servidor não inicia.');
  return valor;
}

// Compara os resumos, de tamanho fixo: o tempo da comparacao nao depende de quanto do valor esta certo.
const resumo = (texto) => createHash('sha256').update(String(texto)).digest();
const iguais = (a, b) => timingSafeEqual(resumo(a), resumo(b));

/**
 * @param {object} opcoes
 * @param {string|null} opcoes.codigo      codigo de entrada (null = protecao desligada)
 * @param {number} opcoes.porta            entra no nome do cookie: no 127.0.0.1 os cookies nao sao separados por porta
 * @param {object} [opcoes.cabecalhos]     cabecalhos de seguranca do servidor, aplicados a todas as respostas daqui
 * @param {() => number} [opcoes.agora]    relogio em ms; o padrao e monotonico (acertar o relogio do Windows nao estica o prazo)
 * @returns {{ ativa: boolean, tratar: (req, res, url: URL) => boolean }} `tratar` devolve true se JA RESPONDEU (o tratador deve parar)
 */
export function criarSessaoLocal({ codigo, porta, cabecalhos = {}, agora = () => performance.now() }) {
  if (codigo === null) return { ativa: false, tratar: () => false };
  if (!FORMATO_DO_CODIGO.test(String(codigo))) throw new Error('O código de entrada da sessão é inválido. O servidor não inicia.');

  const nomeDoCookie = `consulta_prefeituras_sessao_${porta}`;
  const valorDoCookie = randomBytes(32).toString('base64url');
  const expiraEm = agora() + VALIDADE_DO_CODIGO_MS;
  let codigoUsado = false;

  const temSessao = (req) => {
    if (!codigoUsado) return false; // antes da entrada nenhum cookie foi entregue
    return String(req.headers.cookie ?? '').split(';').some((parte) => {
      const texto = parte.trim();
      return texto.startsWith(`${nomeDoCookie}=`) && iguais(texto.slice(nomeDoCookie.length + 1), valorDoCookie);
    });
  };

  const irParaAPagina = (res, extras = {}) => {
    res.writeHead(303, { ...cabecalhos, ...extras, Location: '/' });
    res.end();
  };

  const recusar = (res, url) => {
    const api = url.pathname.startsWith('/api/');
    res.writeHead(401, { ...cabecalhos, 'Content-Type': api ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8' });
    res.end(api ? JSON.stringify({ erro: MENSAGEM_SEM_SESSAO, codigo: CODIGO_SEM_SESSAO }) : MENSAGEM_SEM_SESSAO);
  };

  function tratar(req, res, url) {
    const autenticado = temSessao(req);
    if (url.pathname === CAMINHO_DE_ENTRADA) {
      // So GET: um HEAD nao pode gastar o codigo.
      if (req.method !== 'GET') { recusar(res, url); return true; }
      if (autenticado) { irParaAPagina(res); return true; }
      const enviados = url.searchParams.getAll('c');
      if (!codigoUsado && agora() < expiraEm && enviados.length === 1 && iguais(enviados[0], codigo)) {
        codigoUsado = true;
        irParaAPagina(res, { 'Set-Cookie': `${nomeDoCookie}=${valorDoCookie}; HttpOnly; SameSite=Strict; Path=/` });
        return true;
      }
      recusar(res, url);
      return true;
    }
    if (autenticado) return false;
    recusar(res, url);
    return true;
  }

  return { ativa: true, tratar };
}
