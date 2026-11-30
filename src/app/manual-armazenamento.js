/**
 * Armazenamento LOCAL, em arquivo JSON, das conferencias manuais do Transferegov (etapa 5).
 *
 * Arquivo: <pasta>/transferegov-manual.json (pasta = dados/ ou DADOS_DIR absoluto). A pasta
 * dados/ fica FORA do Git e fora dos backups de codigo (os dados podem ter informacao
 * comercial). Decisao do usuario (28/11/2026): NAO ha backup externo. Dados e copias de
 * recuperacao ficam so neste computador; falha, roubo ou perda do equipamento pode causar a
 * perda dos dados desta instalacao (as copias locais nao protegem contra isso).
 *
 * Protecoes (ver docs/app-web-etapa-05.md):
 *   - Gravacao ATOMICA: escreve em arquivo temporario (com fsync), depois renomeia por cima do
 *     arquivo atual, com novas tentativas se o Windows devolver EPERM/EBUSY. Se algo falhar,
 *     o arquivo anterior continua intacto.
 *   - Gravacao SIMULTANEA: uma fila dentro do processo + trava por arquivo exclusivo entre
 *     processos (com recuperacao de trava de processo morto) + versao por registro (conflito
 *     = erro 409). Cada gravacao relê o disco dentro da trava, entao nada se perde.
 *   - Copias de recuperacao: apos cada gravacao, copia datada em copias/ (as N mais recentes).
 *   - VERIFICACAO DE CORRUPCAO ACIDENTAL: hash SHA-256 dos registros, conferido ao ler e depois
 *     de gravar. NAO e protecao contra adulteracao: quem edita o arquivo pode recalcular o hash.
 *   - Arquivo invalido: NUNCA e sobrescrito. Tenta-se a copia valida mais recente (o invalido
 *     vai para quarentena). Sem copia valida, o armazenamento fica BLOQUEADO (edicoes recusadas)
 *     e o arquivo continua como esta. Nunca se comeca vazio por cima de um arquivo existente.
 *   - Historico so de acrescimo; nao existe exclusao real.
 *   - Limite do Windows: o fsync da PASTA nao e suportado; uma queda de energia logo apos gravar
 *     pode perder a ultima alteracao (por isso as copias e a verificacao).
 */

import { open, readFile, rename, rm, mkdir, readdir, stat, copyFile } from 'node:fs/promises';
import { createHash, randomBytes } from 'node:crypto';
import path from 'node:path';
import { ESTADOS, LIMITES, validarEntrada } from './manual-modelo.js';

export const FORMATO_DO_ARQUIVO = 1;
export const NOME_DO_ARQUIVO = 'transferegov-manual.json';
export const NOME_DA_TRAVA = 'transferegov-manual.lock';
export const NOME_DA_PASTA_DE_COPIAS = 'copias';
export const TAMANHO_DE_AVISO_EM_BYTES = 5 * 1024 * 1024;
export const DESCRICAO_DA_VERIFICACAO = 'Verificação de corrupção acidental (SHA-256 dos registros). Não protege contra adulteração.';

export class ErroDeArmazenamento extends Error {
  constructor(mensagem, status = 503) {
    super(mensagem);
    this.name = 'ErroDeArmazenamento';
    this.status = status;
  }
}

/**
 * Bloqueio da revisao 1.001 de um municipio (decisao do usuario, Fase 4 do kit LGPD): nada e apagado,
 * arquivado nem compactado; a nova revisao simplesmente nao e salva ate alguem decidir como proceder.
 */
export const CODIGO_LIMITE_DE_REVISOES = 'LIMITE_DE_REVISOES';
export const mensagemDoLimiteDeRevisoes = (limite) =>
  `Este município chegou ao limite de ${limite.toLocaleString('pt-BR')} revisões e a nova revisão NÃO foi salva. ` +
  'O histórico foi preservado: nenhuma revisão foi apagada, arquivada ou alterada. ' +
  'Antes de continuar, é preciso decidir como proceder (por exemplo, arquivar o histórico ou aumentar o limite). ' +
  'Avise quem mantém o aplicativo.';

export class ErroDeLimiteDeRevisoes extends ErroDeArmazenamento {
  constructor(limite) {
    super(mensagemDoLimiteDeRevisoes(limite), 422);
    this.name = 'ErroDeLimiteDeRevisoes';
    this.codigo = CODIGO_LIMITE_DE_REVISOES;
    this.limite = limite;
  }
}

export class ErroDeVersao extends Error {
  constructor(versaoAtual) {
    super(`O registro foi alterado por outra pessoa ou aba (versão atual: ${versaoAtual}).`);
    this.name = 'ErroDeVersao';
    this.status = 409;
    this.versaoAtual = versaoAtual;
  }
}

export const calcularHash = (registros) => createHash('sha256').update(JSON.stringify(registros)).digest('hex');

/** Valida o texto de um arquivo de dados. Devolve { ok, registros } ou { ok: false, motivo }. */
export function validarConteudo(texto) {
  let dados;
  try {
    dados = JSON.parse(texto);
  } catch (erro) {
    return { ok: false, motivo: `JSON inválido (${erro.message.slice(0, 60)})` };
  }
  if (dados === null || typeof dados !== 'object' || Array.isArray(dados)) return { ok: false, motivo: 'conteúdo não é um objeto' };
  if (dados.formato !== FORMATO_DO_ARQUIVO) return { ok: false, motivo: `formato não suportado (${JSON.stringify(dados.formato)})` };
  const registros = dados.registros;
  if (registros === null || typeof registros !== 'object' || Array.isArray(registros)) return { ok: false, motivo: 'registros ausentes' };
  if (dados.verificacao?.algoritmo !== 'sha256' || typeof dados.verificacao?.valor !== 'string') return { ok: false, motivo: 'verificação ausente' };
  if (dados.verificacao.valor !== calcularHash(registros)) return { ok: false, motivo: 'a verificação (hash) não confere: arquivo alterado ou corrompido' };

  for (const [codigo, registro] of Object.entries(registros)) {
    if (!/^\d{7}$/.test(codigo)) return { ok: false, motivo: `código inválido: ${codigo.slice(0, 20)}` };
    const historico = registro?.historico;
    if (!Number.isInteger(registro?.versao) || !Array.isArray(historico) || historico.length !== registro.versao || historico.length === 0) {
      return { ok: false, motivo: `registro ${codigo} com versão ou histórico inconsistente` };
    }
    if (historico.length > LIMITES.revisoesMaximas) return { ok: false, motivo: `registro ${codigo} com revisões demais` };
    for (const [i, entrada] of historico.entries()) {
      if (entrada?.versao !== i + 1 || typeof entrada.registradoEm !== 'string' || Number.isNaN(Date.parse(entrada.registradoEm))) {
        return { ok: false, motivo: `registro ${codigo}, revisão ${i + 1} inválida` };
      }
      if (entrada.acao === 'retirar') {
        if (entrada.dados !== null) return { ok: false, motivo: `registro ${codigo}, revisão ${i + 1}: retirada com dados` };
        continue;
      }
      if (entrada.acao !== 'registrar' || entrada.dados === null || typeof entrada.dados !== 'object' || entrada.dados.situacao === ESTADOS.NAO_CONFERIDO) {
        return { ok: false, motivo: `registro ${codigo}, revisão ${i + 1}: ação ou dados inválidos` };
      }
      // Releitura: os dados gravados precisam passar pelas mesmas regras (sem a trava de "data no futuro").
      const releitura = validarEntrada(entrada.dados, { hojeIso: '9999-12-31', anoMaximoDeOcorrencia: 9999 });
      if (!releitura.ok) return { ok: false, motivo: `registro ${codigo}, revisão ${i + 1}: dados inválidos (${releitura.erros[0].campo})` };
    }
  }
  return { ok: true, registros };
}

const CODIGOS_DE_ERRO_TRANSITORIOS = new Set(['EPERM', 'EBUSY', 'EACCES']);

/**
 * @param {object} config
 * @param {string} config.pasta  pasta onde ficam o arquivo, as copias e a trava
 * @param {object} [config.operacoes]  funcoes de arquivo (troque nos testes para simular falhas)
 */
export function criarArmazenamento({
  pasta,
  operacoes = {},
  agora = () => Date.now(),
  esperar = (ms) => new Promise((resolver) => setTimeout(resolver, ms)),
  maximoDeCopias = 50,
  tentativasDeRenomear = 10,
  esperaEntreTentativasMs = 40,
  idadeMaximaDaTravaMs = 30_000,
  esperaMaximaPelaTravaMs = 5_000,
}) {
  const fs = { open, readFile, rename, rm, mkdir, readdir, stat, copyFile, ...operacoes };
  const caminhoDoArquivo = path.join(pasta, NOME_DO_ARQUIVO);
  const caminhoDaTrava = path.join(pasta, NOME_DA_TRAVA);
  const pastaDeCopias = path.join(pasta, NOME_DA_PASTA_DE_COPIAS);

  let memoria = { registros: {}, mtimeMs: null, tamanho: null };
  let estado = 'iniciando'; // 'pronto' | 'bloqueado'
  let aviso = null;
  let motivoDoBloqueio = null;
  let avisoDeCopia = null;
  let iniciado = null;

  // ----------------------------------------------------------- fila no processo
  let cauda = Promise.resolve();
  const serializar = (funcao) => {
    const execucao = cauda.then(() => funcao());
    cauda = execucao.catch(() => {});
    return execucao;
  };

  // ------------------------------------------------------------------- utilitarios
  const lerTextoOuNull = async (caminho) => {
    try {
      return await fs.readFile(caminho, 'utf8');
    } catch (erro) {
      if (erro.code === 'ENOENT') return null;
      throw erro;
    }
  };

  const marcaDeTempo = () => {
    const d = new Date(agora());
    const dois = (n) => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}${dois(d.getUTCMonth() + 1)}${dois(d.getUTCDate())}-${dois(d.getUTCHours())}${dois(d.getUTCMinutes())}${dois(d.getUTCSeconds())}-${String(d.getUTCMilliseconds()).padStart(3, '0')}`;
  };

  async function renomearComTentativas(origem, destino) {
    for (let tentativa = 1; ; tentativa++) {
      try {
        await fs.rename(origem, destino);
        return;
      } catch (erro) {
        if (!CODIGOS_DE_ERRO_TRANSITORIOS.has(erro.code) || tentativa >= tentativasDeRenomear) throw erro;
        await esperar(esperaEntreTentativasMs * tentativa);
      }
    }
  }

  async function listarCopias() {
    try {
      const nomes = await fs.readdir(pastaDeCopias);
      return nomes.filter((n) => /^transferegov-manual_.*\.json$/.test(n)).sort().reverse();
    } catch (erro) {
      if (erro.code === 'ENOENT') return [];
      throw erro;
    }
  }

  // ------------------------------------------------------- trava entre processos
  const processoVivo = (pid) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch (erro) {
      return erro.code === 'EPERM';
    }
  };

  async function adquirirTrava() {
    const inicio = agora();
    const ficha = randomBytes(8).toString('hex');
    for (;;) {
      try {
        const arquivo = await fs.open(caminhoDaTrava, 'wx');
        try {
          await arquivo.writeFile(JSON.stringify({ pid: process.pid, desde: new Date(agora()).toISOString(), ficha }));
        } finally {
          await arquivo.close();
        }
        return ficha;
      } catch (erro) {
        if (erro.code !== 'EEXIST') throw erro;
      }
      let obsoleta = false;
      try {
        const dono = JSON.parse((await lerTextoOuNull(caminhoDaTrava)) ?? 'null');
        if (dono === null) obsoleta = false; // sumiu enquanto olhavamos: tenta de novo
        else if (dono.pid === process.pid) obsoleta = true; // nossa propria trava esquecida (a fila garante um so dono)
        else obsoleta = !processoVivo(dono.pid) || agora() - Date.parse(dono.desde) > idadeMaximaDaTravaMs;
      } catch {
        // trava ilegivel (escrita pela metade): considera obsoleta se for velha
        try {
          obsoleta = agora() - (await fs.stat(caminhoDaTrava)).mtimeMs > 2_000;
        } catch {
          obsoleta = false;
        }
      }
      if (obsoleta) {
        await fs.rm(caminhoDaTrava, { force: true });
        continue;
      }
      if (agora() - inicio > esperaMaximaPelaTravaMs) {
        throw new ErroDeArmazenamento('Outra instância da aplicação está gravando os dados manuais. Tente de novo em instantes.');
      }
      await esperar(50);
    }
  }

  async function liberarTrava(ficha) {
    try {
      const dono = JSON.parse((await lerTextoOuNull(caminhoDaTrava)) ?? 'null');
      if (dono?.ficha === ficha) await fs.rm(caminhoDaTrava, { force: true });
    } catch {
      // nada a liberar
    }
  }

  async function comTrava(funcao, jaTemTrava = false) {
    if (jaTemTrava) return funcao();
    await fs.mkdir(pasta, { recursive: true });
    const ficha = await adquirirTrava();
    try {
      return await funcao();
    } finally {
      await liberarTrava(ficha);
    }
  }

  // ------------------------------------------------------------ gravacao segura
  async function gravarArquivoSeguro(texto) {
    await fs.mkdir(pasta, { recursive: true });
    const temporario = path.join(pasta, `.tmp-${process.pid}-${randomBytes(6).toString('hex')}`);
    const arquivo = await fs.open(temporario, 'wx');
    try {
      await arquivo.writeFile(texto, 'utf8');
      await arquivo.sync();
    } catch (erro) {
      await arquivo.close().catch(() => {});
      await fs.rm(temporario, { force: true }).catch(() => {});
      throw erro;
    }
    await arquivo.close();
    try {
      await renomearComTentativas(temporario, caminhoDoArquivo);
    } catch (erro) {
      await fs.rm(temporario, { force: true }).catch(() => {});
      throw erro;
    }
  }

  async function criarCopiaDeRecuperacao(texto) {
    try {
      await fs.mkdir(pastaDeCopias, { recursive: true });
      for (let n = 0; n < 50; n++) {
        const nome = `transferegov-manual_${marcaDeTempo()}${n ? `_${n}` : ''}.json`;
        try {
          const arquivo = await fs.open(path.join(pastaDeCopias, nome), 'wx');
          try {
            await arquivo.writeFile(texto, 'utf8');
            await arquivo.sync();
          } finally {
            await arquivo.close();
          }
          break;
        } catch (erro) {
          if (erro.code !== 'EEXIST') throw erro;
        }
      }
      const todas = await listarCopias();
      for (const antiga of todas.slice(maximoDeCopias)) await fs.rm(path.join(pastaDeCopias, antiga), { force: true });
      avisoDeCopia = null;
    } catch (erro) {
      // A gravacao principal ja deu certo; so avisamos que a copia nao foi feita.
      avisoDeCopia = `Não foi possível criar a cópia de recuperação (${erro.code ?? erro.message}).`;
    }
  }

  const montarTexto = (registros) =>
    JSON.stringify(
      {
        formato: FORMATO_DO_ARQUIVO,
        atualizadoEm: new Date(agora()).toISOString(),
        verificacao: { algoritmo: 'sha256', valor: calcularHash(registros), descricao: DESCRICAO_DA_VERIFICACAO },
        registros,
      },
      null,
      1
    );

  // ------------------------------------------------------ carga e recuperacao
  async function definirMemoria(registros) {
    let info = { mtimeMs: null, size: null };
    try {
      info = await fs.stat(caminhoDoArquivo);
    } catch {
      // arquivo ainda nao existe (primeiro uso)
    }
    memoria = { registros, mtimeMs: info.mtimeMs ?? null, tamanho: info.size ?? null };
  }

  async function tentarRecuperar(motivo, { arquivoInvalidoExiste }, jaTemTrava) {
    const copias = await listarCopias();
    for (const nome of copias) {
      let texto;
      try {
        texto = await fs.readFile(path.join(pastaDeCopias, nome), 'utf8');
      } catch {
        continue;
      }
      const validacao = validarConteudo(texto);
      if (!validacao.ok) continue;
      await comTrava(async () => {
        if (arquivoInvalidoExiste) {
          await renomearComTentativas(caminhoDoArquivo, path.join(pasta, `transferegov-manual.corrompido-${marcaDeTempo()}.json`));
        }
        await gravarArquivoSeguro(texto);
      }, jaTemTrava);
      await definirMemoria(validacao.registros);
      estado = 'pronto';
      motivoDoBloqueio = null;
      const quando = nome.replace(/^transferegov-manual_/, '').replace(/\.json$/, '');
      aviso = `${arquivoInvalidoExiste ? 'O arquivo de dados estava inválido' : 'O arquivo de dados não foi encontrado'} (${motivo}). Foi restaurado da cópia de recuperação ${quando} (UTC). Alterações feitas depois dessa cópia podem ter sido perdidas.${arquivoInvalidoExiste ? ' O arquivo inválido foi guardado em quarentena (transferegov-manual.corrompido-*.json).' : ''}`;
      return;
    }
    estado = 'bloqueado';
    motivoDoBloqueio = `${motivo}. Nenhuma cópia de recuperação válida foi encontrada. O arquivo não foi alterado e as edições estão bloqueadas até a situação ser resolvida.`;
  }

  async function carregarOuRecuperar(jaTemTrava = false) {
    const texto = await lerTextoOuNull(caminhoDoArquivo);
    if (texto !== null) {
      const validacao = validarConteudo(texto);
      if (validacao.ok) {
        await definirMemoria(validacao.registros);
        estado = 'pronto';
        motivoDoBloqueio = null;
        return;
      }
      await tentarRecuperar(`arquivo inválido: ${validacao.motivo}`, { arquivoInvalidoExiste: true }, jaTemTrava);
      return;
    }
    const copias = await listarCopias();
    if (copias.length === 0) {
      // Primeiro uso: sem arquivo e sem copias.
      memoria = { registros: {}, mtimeMs: null, tamanho: null };
      estado = 'pronto';
      motivoDoBloqueio = null;
      return;
    }
    await tentarRecuperar('arquivo ausente, mas existem cópias de recuperação', { arquivoInvalidoExiste: false }, jaTemTrava);
  }

  async function recarregarSeMudou() {
    let info = null;
    try {
      info = await fs.stat(caminhoDoArquivo);
    } catch (erro) {
      if (erro.code !== 'ENOENT') throw erro;
    }
    const mudou = info ? info.mtimeMs !== memoria.mtimeMs || info.size !== memoria.tamanho : memoria.mtimeMs !== null;
    if (mudou || estado === 'bloqueado') await carregarOuRecuperar();
  }

  async function removerTemporariosAntigos() {
    try {
      for (const nome of await fs.readdir(pasta)) {
        if (!nome.startsWith('.tmp-')) continue;
        const info = await fs.stat(path.join(pasta, nome)).catch(() => null);
        if (info && agora() - info.mtimeMs > 60_000) await fs.rm(path.join(pasta, nome), { force: true });
      }
    } catch {
      // pasta ainda nao existe
    }
  }

  const registroVazio = () => ({ versao: 0, historico: [] });
  const clonar = (valor) => structuredClone(valor);

  // -------------------------------------------------------------------- API
  const garantirIniciado = () => {
    if (!iniciado) iniciado = serializar(async () => {
      await removerTemporariosAntigos();
      await carregarOuRecuperar();
    });
    return iniciado;
  };

  // So confere o estado (sem esperar a inicializacao: ela usa a fila, e esperar a fila de dentro da fila travaria).
  const exigirPronto = () => {
    if (estado === 'bloqueado') throw new ErroDeArmazenamento(`Armazenamento bloqueado: ${motivoDoBloqueio}`);
  };

  return {
    /** Carrega (ou recupera) o arquivo. Pode ser chamada varias vezes; so age na primeira. */
    iniciar: garantirIniciado,

    async estado() {
      await garantirIniciado();
      let tamanhoDoArquivo = null;
      try {
        tamanhoDoArquivo = (await fs.stat(caminhoDoArquivo)).size;
      } catch {
        // sem arquivo
      }
      return {
        estado,
        aviso,
        motivo: motivoDoBloqueio,
        avisoDeCopia,
        copiasDisponiveis: (await listarCopias()).length,
        tamanhoDoArquivoEmBytes: tamanhoDoArquivo,
        avisoDeTamanho: tamanhoDoArquivo !== null && tamanhoDoArquivo > TAMANHO_DE_AVISO_EM_BYTES,
      };
    },

    /** Registro (versao e historico) de um municipio, ou um registro vazio (versao 0). */
    async obterRegistro(codigo) {
      await garantirIniciado();
      return serializar(async () => {
        exigirPronto();
        await recarregarSeMudou();
        exigirPronto();
        return clonar(memoria.registros[codigo] ?? registroVazio());
      });
    },

    /** Registros de varios municipios: { [codigo]: registro } (so os que existem). */
    async obterRegistros(codigos) {
      await garantirIniciado();
      return serializar(async () => {
        exigirPronto();
        await recarregarSeMudou();
        exigirPronto();
        const saida = {};
        for (const codigo of codigos) if (memoria.registros[codigo]) saida[codigo] = clonar(memoria.registros[codigo]);
        return saida;
      });
    },

    /**
     * Acrescenta uma revisao ao historico do municipio. `valor` vem de validarEntrada().valor.
     * Lanca ErroDeVersao (409) se `versaoEsperada` nao for a versao atual.
     */
    async salvar(codigo, valor, versaoEsperada) {
      await garantirIniciado();
      return serializar(async () => {
        exigirPronto();
        return comTrava(async () => {
          // Relê do disco dentro da trava: outra instancia pode ter gravado desde a ultima leitura.
          await carregarOuRecuperar(true);
          exigirPronto();

          const atual = memoria.registros[codigo] ?? registroVazio();
          if (versaoEsperada !== atual.versao) throw new ErroDeVersao(atual.versao);
          if (atual.historico.length >= LIMITES.revisoesMaximas) {
            // Bloqueia ANTES de gravar: o arquivo, as copias e o historico ficam exatamente como estavam.
            throw new ErroDeLimiteDeRevisoes(LIMITES.revisoesMaximas);
          }

          const entrada = {
            versao: atual.versao + 1,
            registradoEm: new Date(agora()).toISOString(),
            acao: valor.acao,
            responsavel: valor.responsavel,
            motivoDaAlteracao: valor.motivoDaAlteracao ?? null,
            dados: valor.dados,
          };
          const novosRegistros = { ...memoria.registros, [codigo]: { versao: entrada.versao, historico: [...atual.historico, entrada] } };
          const texto = montarTexto(novosRegistros);
          const textoAnterior = await lerTextoOuNull(caminhoDoArquivo);

          await gravarArquivoSeguro(texto);

          // Confere o que ficou no disco; se nao bater, devolve o conteudo anterior.
          const gravado = await lerTextoOuNull(caminhoDoArquivo);
          const conferencia = gravado === null ? { ok: false } : validarConteudo(gravado);
          if (!conferencia.ok || calcularHash(conferencia.registros) !== calcularHash(novosRegistros)) {
            if (textoAnterior !== null) await gravarArquivoSeguro(textoAnterior).catch(() => {});
            else await fs.rm(caminhoDoArquivo, { force: true }).catch(() => {});
            await definirMemoria(memoria.registros);
            throw new ErroDeArmazenamento('A gravação não passou na conferência e foi desfeita. Os dados anteriores foram mantidos.', 500);
          }

          await definirMemoria(novosRegistros);
          await criarCopiaDeRecuperacao(texto);
          return clonar(novosRegistros[codigo]);
        });
      });
    },
  };
}
