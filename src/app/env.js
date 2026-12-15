/**
 * Leitor minimo de .env (sem dependencias, Node 18+).
 *
 * - So aceita as chaves da lista fixa abaixo (nada de PORT, caminhos etc. vindos do .env).
 * - NAO sobrescreve variaveis que ja existam no ambiente (o ambiente real tem prioridade; os testes usam isso).
 * - Nunca devolve nem registra VALORES: so os nomes das chaves carregadas.
 * - Qual arquivo: ENV_FILE (caminho absoluto) troca o arquivo (os testes apontam para um que nao existe); senao
 *   <APP_DADOS>/.env, se APP_DADOS estiver definida; senao o .env da pasta do projeto (ver caminhos.js).
 * - O .env esta no .gitignore. Nunca commitar chave.
 */

import { readFileSync, statSync } from 'node:fs';
import { arquivoDeAmbiente } from './caminhos.js';

// As quatro ultimas sao os limites das rotas por cliente (so numeros; ver rotas-configuracao.js). Valor invalido NAO e tratado
// aqui: o .env apenas as coloca no ambiente, e quem interpreta (e recusa) e rotas-configuracao.js.
export const CHAVES_ACEITAS = Object.freeze([
  'GOOGLE_ROTAS_ATIVO', 'GOOGLE_MAPS_ROUTES_API_KEY',
  'GOOGLE_ROTAS_LIMITE_MENSAL', 'GOOGLE_ROTAS_INSTALACOES_ATIVAS', 'GOOGLE_ROTAS_COTA_POR_MINUTO', 'GOOGLE_ROTAS_COTA_DIARIA_INFORMADA',
]);
const TAMANHO_MAXIMO_EM_BYTES = 16 * 1024;

/**
 * @param {{ arquivo?: string, env?: Record<string, string|undefined> }} [opcoes]
 * @returns {string[]} nomes das chaves carregadas do arquivo (sem valores)
 */
export function carregarEnv({ arquivo, env = process.env } = {}) {
  const caminho = arquivo ?? arquivoDeAmbiente(env);
  let texto;
  try {
    if (statSync(caminho).size > TAMANHO_MAXIMO_EM_BYTES) return [];
    texto = readFileSync(caminho, 'utf8');
  } catch {
    return []; // sem .env: normal (recurso desligado por padrao)
  }
  const carregadas = [];
  for (const linhaBruta of texto.replace(/^﻿/, '').split(/\r?\n/)) {
    const linha = linhaBruta.trim();
    if (!linha || linha.startsWith('#')) continue;
    const m = /^([A-Z][A-Z0-9_]*)\s*=\s*(.*)$/.exec(linha);
    if (!m || !CHAVES_ACEITAS.includes(m[1])) continue;
    let valor = m[2].trim();
    const entreAspas = /^(["'])(.*?)\1(?:\s+#.*)?$/.exec(valor); // "valor" ou 'valor', com comentario opcional depois
    if (entreAspas) valor = entreAspas[2];
    else valor = valor.replace(/\s+#.*$/, ''); // sem aspas: comentario no fim da linha
    if (env[m[1]] === undefined) {
      env[m[1]] = valor;
      carregadas.push(m[1]);
    }
  }
  return carregadas;
}
