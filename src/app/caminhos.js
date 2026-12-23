/**
 * Caminhos locais do aplicativo, resolvidos num so lugar: dados, exportacoes, cache, preferencias e arquivo de ambiente (.env).
 *
 * Prioridade (da maior para a menor), para CADA caminho separadamente:
 *   1. a variavel explicita do proprio caminho, se for um caminho ABSOLUTO:
 *        DADOS_DIR (dados) · EXPORT_DIR (exportacoes) · CACHE_DIR (cache) · PREFERENCIAS_DIR (preferencias) ·
 *        ENV_FILE (arquivo de ambiente);
 *      (valor vazio ou relativo e ignorado, como sempre foi: os testes e as ferramentas existentes dependem disso);
 *   2. APP_DADOS, a raiz opcional de uma instalacao (caminho ABSOLUTO):
 *        <APP_DADOS>/dados · <APP_DADOS>/exportacoes · <APP_DADOS>/cache · <APP_DADOS>/preferencias · <APP_DADOS>/.env;
 *   3. o padrao de sempre, dentro da pasta do projeto: dados/, exportacoes/, cache/, preferencias/ e .env.
 *
 * Sem APP_DADOS nada muda. APP_DADOS definida mas relativa (ou invalida) e um ERRO de configuracao (ErroDeCaminhos), nao
 * um "ignora": cair em silencio na pasta do projeto poderia gravar os dados da instalacao no lugar errado.
 *
 * Este modulo SO calcula caminhos: nao le, nao cria, nao copia, nao migra nem apaga nada em disco (nao importa `node:fs`).
 * As pastas continuam sendo criadas por quem grava, na hora de gravar, como antes. A APP_DADOS vem do ambiente do processo
 * (por exemplo, de um futuro lancador); ela NAO vem do .env (o .env fica dentro dela). Nada daqui vai para a tela nem
 * para o Excel.
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Pasta do projeto (onde ficam src/, package.json e, sem APP_DADOS, dados/, exportacoes/, cache/, preferencias/ e .env). */
export const RAIZ_DO_PROJETO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Os caminhos de sempre (sem APP_DADOS e sem variaveis explicitas). */
export const PADROES_SEM_APP_DADOS = Object.freeze({
  dados: path.join(RAIZ_DO_PROJETO, 'dados'),
  exportacoes: path.join(RAIZ_DO_PROJETO, 'exportacoes'),
  cache: path.join(RAIZ_DO_PROJETO, 'cache'),
  preferencias: path.join(RAIZ_DO_PROJETO, 'preferencias'),
  ambiente: path.join(RAIZ_DO_PROJETO, '.env'),
});

export class ErroDeCaminhos extends Error {
  constructor(mensagem) {
    super(mensagem);
    this.name = 'ErroDeCaminhos';
  }
}

const absoluto = (valor) => typeof valor === 'string' && valor !== '' && path.isAbsolute(valor);

/**
 * A raiz APP_DADOS, ou null se nao estiver definida (ou estiver vazia). Lanca ErroDeCaminhos se estiver definida e nao for um
 * caminho absoluto. A mensagem e fixa (nao repete o valor).
 * @param {Record<string, string|undefined>} [env]
 */
export function raizDosDadosDoApp(env = process.env) {
  const valor = env.APP_DADOS;
  if (valor === undefined || valor === '') return null;
  if (!absoluto(valor)) {
    throw new ErroDeCaminhos('APP_DADOS precisa ser um caminho absoluto (por exemplo, C:\\Users\\Nome\\AppData\\Local\\ConsultaPrefeituras). Nada foi criado nem gravado.');
  }
  return valor;
}

/** @returns {{ caminho: string, origem: 'DADOS_DIR'|'EXPORT_DIR'|'CACHE_DIR'|'PREFERENCIAS_DIR'|'ENV_FILE'|'APP_DADOS'|'padrao' }} */
function resolver(env, variavel, derivado, padrao) {
  const raiz = raizDosDadosDoApp(env); // valida APP_DADOS sempre: configuracao invalida nunca passa em silencio
  if (absoluto(env[variavel])) return { caminho: env[variavel], origem: variavel };
  if (raiz) return { caminho: path.join(raiz, derivado), origem: 'APP_DADOS' };
  return { caminho: padrao, origem: 'padrao' };
}

/** Pasta dos dados (contador do Google, conferencias antigas, copias de recuperacao e quarentena). */
export function pastaDosDados(env = process.env) {
  return resolver(env, 'DADOS_DIR', 'dados', PADROES_SEM_APP_DADOS.dados).caminho;
}

/** Pasta exportacoes/: planilhas de versoes anteriores e relatorios da busca de dados pessoais. */
export function pastaDasExportacoes(env = process.env) {
  return resolver(env, 'EXPORT_DIR', 'exportacoes', PADROES_SEM_APP_DADOS.exportacoes).caminho;
}

/** Pasta do cache (lista de municipios e arquivo de localidades do IBGE). */
export function pastaDoCache(env = process.env) {
  return resolver(env, 'CACHE_DIR', 'cache', PADROES_SEM_APP_DADOS.cache).caminho;
}

/** Pasta das preferencias da instalacao (a selecao de municipios). */
export function pastaDasPreferencias(env = process.env) {
  return resolver(env, 'PREFERENCIAS_DIR', 'preferencias', PADROES_SEM_APP_DADOS.preferencias).caminho;
}

/** Arquivo de ambiente da instalacao (o .env). */
export function arquivoDeAmbiente(env = process.env) {
  return resolver(env, 'ENV_FILE', '.env', PADROES_SEM_APP_DADOS.ambiente).caminho;
}

/**
 * Os cinco caminhos efetivos e de onde cada um veio (para diagnostico e testes). Nao le nem cria nada.
 * @returns {Record<'dados'|'exportacoes'|'cache'|'preferencias'|'ambiente', {caminho: string, origem: string}>}
 */
export function caminhosEfetivos(env = process.env) {
  return {
    dados: resolver(env, 'DADOS_DIR', 'dados', PADROES_SEM_APP_DADOS.dados),
    exportacoes: resolver(env, 'EXPORT_DIR', 'exportacoes', PADROES_SEM_APP_DADOS.exportacoes),
    cache: resolver(env, 'CACHE_DIR', 'cache', PADROES_SEM_APP_DADOS.cache),
    preferencias: resolver(env, 'PREFERENCIAS_DIR', 'preferencias', PADROES_SEM_APP_DADOS.preferencias),
    ambiente: resolver(env, 'ENV_FILE', '.env', PADROES_SEM_APP_DADOS.ambiente),
  };
}
