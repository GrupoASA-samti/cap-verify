/**
 * PROTOTIPO (etapa 3): regras PURAS do isolamento (sem efeitos), usadas por isolamento.js e conferidas pelos testes.
 */

import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const RAIZ_DO_PROJETO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * A pasta REAL de quem usa o pacote portatil (dados, exportacoes, cache, preferencias e .env). Vem do perfil do Windows, e
 * nao de LOCALAPPDATA, porque o teste do pacote troca essa variavel por uma pasta falsa.
 */
export const PASTA_REAL_DO_USUARIO = path.join(os.homedir(), 'AppData', 'Local', 'ConsultaPrefeituras');

/** Pastas e arquivos REAIS de uma raiz de projeto que o ensaio nunca pode tocar. */
export function caminhosProtegidos(raiz = RAIZ_DO_PROJETO) {
  return ['dados', 'exportacoes', 'cache', 'preferencias', 'backups'].map((nome) => path.resolve(raiz, nome));
}

const minusculo = (texto) => (process.platform === 'win32' ? texto.toLowerCase() : texto);
const dentroDe = (pasta, alvo) => {
  const relativo = path.relative(minusculo(pasta), minusculo(alvo));
  return relativo === '' || (!relativo.startsWith('..') && !path.isAbsolute(relativo));
};

/**
 * O caminho esta numa pasta protegida (inclusive a pasta real do usuario do pacote), ou e um .env (que nao o modelo
 * .env.example) na raiz do projeto?
 */
export function ehProtegido(alvo, raizes = [RAIZ_DO_PROJETO]) {
  const absoluto = path.resolve(alvo);
  if (dentroDe(PASTA_REAL_DO_USUARIO, absoluto)) return true;
  return raizes.some((raiz) => {
    if (caminhosProtegidos(raiz).some((pasta) => dentroDe(pasta, absoluto))) return true;
    const nome = path.basename(absoluto);
    return minusculo(path.dirname(absoluto)) === minusculo(path.resolve(raiz)) && /^\.env/i.test(nome) && nome.toLowerCase() !== '.env.example';
  });
}

export const ENDERECOS_LOCAIS = Object.freeze(['127.0.0.1', '::1', 'localhost']);

/**
 * Motivos para NAO iniciar o ensaio (lista vazia = ambiente isolado). Nao le arquivo algum alem de conferir se o ENV_FILE
 * existe (funcao injetada).
 */
export function problemasDoAmbiente(env, existe) {
  const problemas = [];
  const absoluto = (v) => typeof v === 'string' && v !== '' && path.isAbsolute(v);
  if (!absoluto(env.APP_DADOS)) problemas.push('APP_DADOS ausente ou relativa');
  else if (ehProtegido(env.APP_DADOS)) problemas.push('APP_DADOS aponta para dados reais');
  if (!absoluto(env.ENV_FILE)) problemas.push('ENV_FILE ausente ou relativa');
  else if (existe(env.ENV_FILE)) problemas.push('ENV_FILE existe (precisa ser um arquivo inexistente)');
  if (env.GOOGLE_ROTAS_ATIVO !== 'nao') problemas.push('GOOGLE_ROTAS_ATIVO diferente de "nao"');
  for (const nome of ['GOOGLE_MAPS_ROUTES_API_KEY', 'DADOS_DIR', 'EXPORT_DIR', 'CACHE_DIR', 'PREFERENCIAS_DIR', 'NODE_OPTIONS']) {
    if (env[nome] !== undefined) problemas.push(`${nome} presente`);
  }
  return problemas;
}
