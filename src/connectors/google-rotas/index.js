/**
 * Cliente da Google Maps Routes API (computeRoutes) - SO DISTANCIA, SO PARA EXIBIR NA TELA.
 *
 * LEIA ANTES DE ALTERAR (termos do Google Maps Platform, conferidos em 06-09/11/2026):
 *   - O resultado NAO pode ser guardado nem exportado: nada daqui vai para cache, historico, dados/, JSON,
 *     logs, localStorage nem Excel (Termos de Servico 3.2.3(a)/(b); Termos Especificos 19.3). Este modulo e
 *     SEM ESTADO: recebe os dois pontos, faz UMA chamada e devolve o resultado ao chamador. Quem chama
 *     (src/app/rotas-google.js) tambem nao guarda.
 *   - Cada chamada deve ser CONTADA PELO CHAMADOR ANTES de chamar esta funcao (limite mensal do aplicativo).
 *     Este modulo NUNCA repete uma chamada sozinho (nenhuma tentativa automatica).
 *   - A chave vai SO no cabecalho X-Goog-Api-Key (nunca na URL), e nunca aparece em mensagens de erro.
 *   - Preco: so "Compute Routes Essentials" (US$ 5,00 por 1.000; 10.000 gratuitas por mes, compartilhadas na
 *     conta de faturamento). Para isso: routingPreference TRAFFIC_UNAWARE EXPLICITO (o exemplo da documentacao
 *     usa TRAFFIC_AWARE, que cai em Pro), sem departureTime, sem polilinha, mascara so de distanceMeters.
 *   - Sem mapa: nao pedimos polilinha nem nada que sirva para desenhar rota.
 *
 *   - Redirecionamentos: NENHUM e seguido. A chamada passa por origem-oficial.js (so a URL exata abaixo, https, host
 *     exato, sem query) e faz no maximo UMA requisicao por consulta; qualquer resposta 3xx encerra a consulta com um erro
 *     de mensagem fixa (sem ler nem mostrar o Location). A chave so sai nessa requisicao inicial: nunca vai a outro
 *     endereco, nunca na URL, nunca em erro ou log. Assim o uso do Google fica previsivel (1 requisicao = 1 consulta
 *     contada pelo aplicativo).
 *
 * Este conector NAO importa nenhum outro conector.
 */

import { enviarParaOrigemOficial, ErroDeRedirecionamento } from './origem-oficial.js';

export const URL_COMPUTE_ROUTES = 'https://routes.googleapis.com/directions/v2:computeRoutes';
export const MASCARA_DE_CAMPOS = 'routes.distanceMeters';
export const DISTANCIA_MAXIMA_EM_METROS = 5_000_000; // 5.000 km: acima disso o resultado e rejeitado

/** Corpo da requisicao. Qualquer mudanca aqui pode mudar o SKU (preco): ha testes que travam estes campos. */
export function montarCorpo(origem, destino) {
  const ponto = (p) => ({ location: { latLng: { latitude: p.latitude, longitude: p.longitude } } });
  return {
    origin: ponto(origem),
    destination: ponto(destino),
    travelMode: 'DRIVE',
    routingPreference: 'TRAFFIC_UNAWARE',
    computeAlternativeRoutes: false,
    languageCode: 'pt-BR',
    units: 'METRIC',
  };
}

export const pontoValido = (p) =>
  p && typeof p.latitude === 'number' && typeof p.longitude === 'number' &&
  Number.isFinite(p.latitude) && Number.isFinite(p.longitude) &&
  p.latitude >= -90 && p.latitude <= 90 && p.longitude >= -180 && p.longitude <= 180;

// Motivos FIXOS (nunca o texto devolvido pelo Google, que poderia conter detalhes da chave ou do projeto).
const MOTIVOS = {
  REQUISICAO_INVALIDA: 'O Google recusou os dados da consulta (requisição inválida).',
  SEM_ROTA: 'O Google não encontrou uma rota de carro entre os dois pontos.',
  CHAVE: 'O Google recusou a chave de API (inválida, restrita ou sem permissão para a Routes API).',
  COTA: 'O Google recusou a consulta por limite de cota (por minuto ou por dia). Tente mais tarde.',
  SERVIDOR: 'O Google respondeu com erro temporário.',
  REDE: 'Não foi possível falar com o Google (rede ou tempo esgotado).',
  REDIRECIONAMENTO_RECUSADO: 'O Google respondeu com um redirecionamento (HTTP 3xx). O aplicativo não segue redirecionamentos: a consulta foi encerrada, sem nova requisição, e a resposta não foi usada.',
  RESPOSTA_INVALIDA: 'A resposta do Google veio em formato inesperado e não foi usada.',
  SEM_CHAVE: 'A chave de API não está configurada.',
  PONTOS_INVALIDOS: 'Coordenadas inválidas: a consulta não foi feita.',
};

const falha = (codigo) => ({ status: 'indisponivel', codigo, motivo: MOTIVOS[codigo] });

/**
 * Faz UMA chamada ao Google. Nunca lanca por erro de rede ou de HTTP; nunca repete.
 * @param {{ origem: {latitude:number,longitude:number}, destino: {latitude:number,longitude:number}, chave: string,
 *           fetch?: typeof fetch, timeoutMs?: number }} p
 * @returns {Promise<{status:'ok', distanciaMetros:number} | {status:'indisponivel', codigo:string, motivo:string, chamadaFeita:boolean}>}
 *   `chamadaFeita` diz se a requisicao chegou a sair (para o chamador saber que a tentativa conta).
 */
export async function calcularDistancia({ origem, destino, chave, fetch: fetchFn = globalThis.fetch, timeoutMs = 15_000 }) {
  if (typeof chave !== 'string' || chave.length < 10) return { ...falha('SEM_CHAVE'), chamadaFeita: false };
  if (!pontoValido(origem) || !pontoValido(destino)) return { ...falha('PONTOS_INVALIDOS'), chamadaFeita: false };

  const controle = new AbortController();
  const temporizador = setTimeout(() => controle.abort(), timeoutMs);
  let resposta;
  try {
    // So a URL oficial, UMA requisicao, sem seguir redirecionamentos (qualquer 3xx = erro de mensagem fixa).
    resposta = await enviarParaOrigemOficial(URL_COMPUTE_ROUTES, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': chave, 'X-Goog-FieldMask': MASCARA_DE_CAMPOS },
      body: JSON.stringify(montarCorpo(origem, destino)),
      signal: controle.signal,
      fetch: fetchFn,
    });
  } catch (erro) {
    // Motivos FIXOS: nada do erro e repassado (nunca o Location). A requisicao saiu, entao a tentativa conta.
    if (erro instanceof ErroDeRedirecionamento) return { ...falha('REDIRECIONAMENTO_RECUSADO'), chamadaFeita: true };
    return { ...falha('REDE'), chamadaFeita: true };
  } finally {
    clearTimeout(temporizador);
  }

  let corpo = null;
  try {
    corpo = await resposta.json();
  } catch {
    corpo = null;
  }

  if (!resposta.ok) {
    const statusDoGoogle = typeof corpo?.error?.status === 'string' ? corpo.error.status : '';
    if (resposta.status === 429 || statusDoGoogle === 'RESOURCE_EXHAUSTED') return { ...falha('COTA'), chamadaFeita: true };
    if (resposta.status === 401 || resposta.status === 403 || ['PERMISSION_DENIED', 'UNAUTHENTICATED'].includes(statusDoGoogle)) return { ...falha('CHAVE'), chamadaFeita: true };
    if (resposta.status === 404 || statusDoGoogle === 'NOT_FOUND') return { ...falha('SEM_ROTA'), chamadaFeita: true };
    if (resposta.status >= 500) return { ...falha('SERVIDOR'), chamadaFeita: true };
    return { ...falha('REQUISICAO_INVALIDA'), chamadaFeita: true };
  }

  // Sucesso HTTP: sem nenhuma rota = "sem rota" (nao e erro nem zero).
  if (corpo && typeof corpo === 'object' && !Array.isArray(corpo) && (corpo.routes === undefined || (Array.isArray(corpo.routes) && corpo.routes.length === 0))) {
    return { ...falha('SEM_ROTA'), chamadaFeita: true };
  }
  const distancia = Array.isArray(corpo?.routes) ? corpo.routes[0]?.distanceMeters : undefined;
  // Distancia ausente NAO vira zero: o formato inesperado e recusado.
  if (typeof distancia !== 'number' || !Number.isFinite(distancia) || distancia <= 0 || distancia > DISTANCIA_MAXIMA_EM_METROS) {
    return { ...falha('RESPOSTA_INVALIDA'), chamadaFeita: true };
  }
  return { status: 'ok', distanciaMetros: distancia };
}
