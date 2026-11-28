/**
 * Contador MENSAL de consultas ao Google (rotas), persistente e que FALHA FECHADO.
 *
 * Regras (decisao do usuario, 09/11/2026):
 *   - Limite do aplicativo: 300 consultas por MES, no horario do Pacifico (America/Los_Angeles), o mesmo
 *     fuso em que a franquia mensal do Google reinicia.
 *   - Toda TENTATIVA e contada ANTES da chamada (a contagem e gravada em disco e conferida antes de o
 *     chamador falar com o Google). Falha de rede, timeout e erro tambem contam, e nao ha repeticao automatica.
 *   - Atingido o limite, novas consultas ficam bloqueadas ate o mes seguinte (virada no Pacifico).
 *   - Persiste apos reiniciar o servidor. O contador so e CRIADO em zero na configuracao inicial
 *     (`inicializar()`, chamada pelo script de configuracao com o recurso DESLIGADO). Depois de ativado,
 *     contador ausente, invalido ou sem copia valida BLOQUEIA novas chamadas: nunca reinicia em zero sozinho.
 *     (Virar o mes e outra coisa: o mes novo comeca em zero por regra, e o mes anterior fica no historico.)
 *   - O arquivo guarda SO numeros (mes, contagem, historico por mes): nenhum municipio, valor, distancia
 *     ou coordenada. A verificacao SHA-256 detecta corrupcao acidental; NAO protege contra adulteracao.
 *
 * Limite conhecido: a serializacao e dentro de UM processo (a porta do servidor impede dois servidores).
 * O contador local so conta as chamadas deste aplicativo; o Google continua sendo o freio de verdade
 * (cota diaria de 100 e 100 por minuto, configuradas no console em 28/11/2026, para o PROJETO inteiro) e nao
 * enxerga uso de outros computadores nem de outros projetos: cada computador tem o seu contador de 300.
 */

import { createHash } from 'node:crypto';
import * as fsPromises from 'node:fs/promises';
import path from 'node:path';

export const LIMITE_MENSAL = 300;
export const FUSO = 'America/Los_Angeles';
export const NOME_DO_ARQUIVO = 'rotas-google-contador.json';
export const NOME_DA_PASTA_DE_COPIAS = 'rotas-google-contador-copias';
export const DESCRICAO_DA_VERIFICACAO = 'Verificação de corrupção acidental (SHA-256). Não protege contra adulteração.';

export class ErroDeContador extends Error {
  /** @param {'NAO_INICIALIZADO'|'INVALIDO'|'LIMITE'|'MES_FUTURO'|'FALHA_DE_GRAVACAO'} codigo */
  constructor(codigo, mensagem) {
    super(mensagem);
    this.name = 'ErroDeContador';
    this.codigo = codigo;
  }
}

// ------------------------------------------------------------------ fuso do Pacifico
const FORMATADOR = new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', hourCycle: 'h23' });

/** "AAAA-MM" do instante, no horario do Pacifico (trata o horario de verao). */
export function mesDoPacifico(data) {
  const o = {};
  for (const p of FORMATADOR.formatToParts(data)) o[p.type] = p.value;
  return `${o.year}-${o.month}`;
}

/** Primeiro instante do mes seguinte no Pacifico (para dizer quando o bloqueio termina). */
export function inicioDoProximoMes(data) {
  const atual = mesDoPacifico(data);
  let baixo = data.getTime();
  let alto = baixo + 32 * 86_400_000;
  while (alto - baixo > 60_000) {
    const meio = Math.floor((baixo + alto) / 2);
    if (mesDoPacifico(new Date(meio)) === atual) baixo = meio;
    else alto = meio;
  }
  let candidato = Math.ceil((baixo + 1) / 60_000) * 60_000;
  while (mesDoPacifico(new Date(candidato)) === atual) candidato += 60_000;
  return new Date(candidato);
}

// ------------------------------------------------------------------------ arquivo
const REGEX_MES = /^\d{4}-(0[1-9]|1[0-2])$/;

function canonico(d) {
  return JSON.stringify({ formato: d.formato, fuso: d.fuso, mes: d.mes, contagem: d.contagem, historicoMensal: d.historicoMensal, criadoEm: d.criadoEm, atualizadoEm: d.atualizadoEm });
}
export const calcularHash = (d) => createHash('sha256').update(canonico(d)).digest('hex');

function montar(d) {
  return { ...d, verificacao: { algoritmo: 'sha256', valor: calcularHash(d), descricao: DESCRICAO_DA_VERIFICACAO } };
}

/** Confere o conteudo; devolve null se estiver bom ou o motivo do defeito. */
export function validarConteudo(d) {
  if (d === null || typeof d !== 'object' || Array.isArray(d)) return 'o arquivo nao e um objeto';
  if (d.formato !== 1) return 'formato desconhecido';
  if (d.fuso !== FUSO) return 'fuso diferente do Pacifico';
  if (typeof d.mes !== 'string' || !REGEX_MES.test(d.mes)) return 'mes invalido';
  if (!Number.isInteger(d.contagem) || d.contagem < 0 || d.contagem > 1_000_000) return 'contagem invalida';
  if (d.historicoMensal === null || typeof d.historicoMensal !== 'object' || Array.isArray(d.historicoMensal)) return 'historico invalido';
  for (const [m, n] of Object.entries(d.historicoMensal)) if (!REGEX_MES.test(m) || !Number.isInteger(n) || n < 0 || n > 1_000_000) return 'historico invalido';
  for (const campo of ['criadoEm', 'atualizadoEm']) if (typeof d[campo] !== 'string' || Number.isNaN(Date.parse(d[campo]))) return `${campo} invalido`;
  if (d.verificacao?.algoritmo !== 'sha256' || d.verificacao.valor !== calcularHash(d)) return 'a verificacao (hash) nao confere';
  const permitidos = new Set(['formato', 'fuso', 'mes', 'contagem', 'historicoMensal', 'criadoEm', 'atualizadoEm', 'verificacao']);
  for (const chave of Object.keys(d)) if (!permitidos.has(chave)) return `campo desconhecido: ${chave}`;
  return null;
}

const maisNovo = (a, b) => a.mes > b.mes || (a.mes === b.mes && a.contagem > b.contagem);

/**
 * @param {object} config
 * @param {string} config.pasta  pasta dos dados (dados/ ou DADOS_DIR)
 * @param {() => Date} [config.agora]
 * @param {number} [config.limite]
 * @param {object} [config.operacoes]  substitutos de funcoes do node:fs/promises (para simular falhas nos testes)
 */
export function criarContador({
  pasta,
  agora = () => new Date(),
  limite = LIMITE_MENSAL,
  maximoDeCopias = 20,
  tentativasDeRenomear = 10,
  esperaEntreTentativasMs = 40,
  esperar = (ms) => new Promise((r) => setTimeout(r, ms)),
  operacoes = {},
}) {
  const fs = { ...fsPromises, ...operacoes };
  const caminho = path.join(pasta, NOME_DO_ARQUIVO);
  const pastaDeCopias = path.join(pasta, NOME_DA_PASTA_DE_COPIAS);
  let sequencia = 0;
  let fila = Promise.resolve();
  const serializar = (tarefa) => {
    const resultado = fila.then(tarefa, tarefa);
    fila = resultado.catch(() => {});
    return resultado;
  };

  async function lerArquivo(arquivo) {
    let texto;
    try {
      texto = await fs.readFile(arquivo, 'utf8');
    } catch (erro) {
      if (erro?.code === 'ENOENT') return { estado: 'ausente' };
      return { estado: 'invalido', motivo: `nao foi possivel ler o arquivo (${erro?.code ?? 'erro'})` };
    }
    let dados;
    try {
      dados = JSON.parse(texto);
    } catch {
      return { estado: 'invalido', motivo: 'JSON invalido' };
    }
    const defeito = validarConteudo(dados);
    return defeito ? { estado: 'invalido', motivo: defeito } : { estado: 'ok', dados };
  }

  async function melhorCopia() {
    let nomes;
    try {
      nomes = (await fs.readdir(pastaDeCopias)).filter((n) => n.endsWith('.json')).sort().reverse();
    } catch {
      return null;
    }
    let melhor = null;
    for (const nome of nomes) {
      const r = await lerArquivo(path.join(pastaDeCopias, nome));
      if (r.estado === 'ok' && (!melhor || maisNovo(r.dados, melhor))) melhor = r.dados;
    }
    return melhor;
  }

  async function gravar(dados) {
    await fs.mkdir(pasta, { recursive: true });
    const conteudo = JSON.stringify(montar(dados), null, 1);
    const temporario = `${caminho}.${process.pid}.${++sequencia}.tmp`;
    try {
      await fs.writeFile(temporario, conteudo, 'utf8');
      const arquivo = await fs.open(temporario, 'r+').catch(() => null);
      if (arquivo) {
        await arquivo.sync().catch(() => {}); // o disco confirma antes de renomear
        await arquivo.close().catch(() => {});
      }
      let ultimo;
      for (let i = 0; i < tentativasDeRenomear; i++) {
        try {
          await fs.rename(temporario, caminho);
          ultimo = null;
          break;
        } catch (erro) {
          ultimo = erro;
          if (!['EPERM', 'EBUSY', 'EACCES'].includes(erro?.code)) break;
          await esperar(esperaEntreTentativasMs * (i + 1));
        }
      }
      if (ultimo) throw ultimo;
      const conferido = await lerArquivo(caminho);
      if (conferido.estado !== 'ok' || conferido.dados.contagem !== dados.contagem || conferido.dados.mes !== dados.mes) {
        throw new Error('a conferencia apos gravar falhou');
      }
    } catch (erro) {
      await fs.rm(temporario, { force: true }).catch(() => {});
      throw new ErroDeContador('FALHA_DE_GRAVACAO', `Nao foi possivel gravar o contador (${erro?.code ?? erro?.message ?? 'erro'}). Nenhuma consulta foi feita.`);
    }
    // copia de recuperacao (falha aqui nao bloqueia: o arquivo principal ja esta gravado e conferido)
    try {
      await fs.mkdir(pastaDeCopias, { recursive: true });
      const marca = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 17);
      await fs.writeFile(path.join(pastaDeCopias, `rotas-google-contador_${marca}_${String(++sequencia).padStart(4, '0')}.json`), conteudo, 'utf8');
      const copias = (await fs.readdir(pastaDeCopias)).filter((n) => n.endsWith('.json')).sort();
      for (const velha of copias.slice(0, Math.max(0, copias.length - maximoDeCopias))) await fs.rm(path.join(pastaDeCopias, velha), { force: true });
    } catch {
      // sem copia desta vez
    }
  }

  /** Le o estado do disco, restaurando de copia valida se preciso. Nunca cria em zero. */
  async function carregar({ restaurar }) {
    const principal = await lerArquivo(caminho);
    const copia = await melhorCopia();
    const avisos = [];

    if (principal.estado === 'ok') {
      if (copia && maisNovo(copia, principal.dados)) {
        // O principal esta atras de uma copia valida (voltou no tempo?): vale o maior uso conhecido.
        avisos.push('O contador principal estava atras de uma copia valida; foi usado o maior valor conhecido.');
        if (restaurar) await gravar({ ...copia });
        return { dados: copia, avisos };
      }
      return { dados: principal.dados, avisos };
    }

    if (principal.estado === 'invalido') {
      // Sem copia valida: bloqueia e NAO mexe no arquivo (nada e sobrescrito nem movido).
      if (!copia) throw new ErroDeContador('INVALIDO', `O contador de consultas esta invalido (${principal.motivo}) e nao ha copia valida. As consultas ao Google ficam bloqueadas.`);
      if (restaurar) {
        const quarentena = `${caminho.replace(/\.json$/, '')}.corrompido-${Date.now()}.json`;
        await fs.rename(caminho, quarentena).catch(() => {});
      }
      avisos.push(`O arquivo do contador estava invalido (${principal.motivo}); foi restaurado da copia valida mais recente.`);
    } else {
      if (!copia) throw new ErroDeContador('NAO_INICIALIZADO', 'O contador de consultas nao existe e nao ha copia valida. As consultas ao Google ficam bloqueadas ate a configuracao inicial (com o recurso desligado).');
      avisos.push('O arquivo do contador nao existia; foi restaurado da copia valida mais recente.');
    }
    if (restaurar) await gravar({ ...copia });
    return { dados: copia, avisos };
  }

  /** Aplica a virada de mes (so em memoria; quem grava e `reservar`). */
  function viraMesSeNecessario(dados) {
    const atual = mesDoPacifico(agora());
    if (dados.mes > atual) {
      throw new ErroDeContador('MES_FUTURO', `O contador esta no mes ${dados.mes}, depois do mes atual do Pacifico (${atual}): o relogio do computador pode estar errado. As consultas ao Google ficam bloqueadas.`);
    }
    if (dados.mes === atual) return { ...dados, virou: false };
    return {
      ...dados,
      historicoMensal: { ...dados.historicoMensal, [dados.mes]: dados.contagem },
      mes: atual,
      contagem: 0,
      virou: true,
    };
  }

  const resumo = (dados) => ({
    mes: dados.mes,
    contagem: dados.contagem,
    limite,
    restantes: Math.max(0, limite - dados.contagem),
    reinicioEm: inicioDoProximoMes(agora()).toISOString(),
  });

  return {
    limite,

    /** Situacao para a tela e para decidir se o recurso pode ser ligado. So le: nao grava nem cria nada. */
    estado() {
      return serializar(async () => {
        try {
          const { dados, avisos } = await carregar({ restaurar: false });
          const atual = viraMesSeNecessario(dados);
          return { situacao: 'ok', ...resumo(atual), avisos };
        } catch (erro) {
          if (!(erro instanceof ErroDeContador)) throw erro;
          return { situacao: erro.codigo === 'NAO_INICIALIZADO' ? 'nao-inicializado' : 'bloqueado', codigo: erro.codigo, motivo: erro.message, limite };
        }
      });
    },

    /**
     * Reserva `quantidade` tentativas ANTES de chamar o Google: grava no disco e so entao devolve.
     * Lanca ErroDeContador (LIMITE, INVALIDO, NAO_INICIALIZADO, MES_FUTURO, FALHA_DE_GRAVACAO) e, nesses
     * casos, o chamador NAO pode chamar o Google.
     */
    reservar(quantidade = 1) {
      if (!Number.isInteger(quantidade) || quantidade < 1) return Promise.reject(new ErroDeContador('INVALIDO', 'Quantidade de consultas invalida.'));
      return serializar(async () => {
        const { dados, avisos } = await carregar({ restaurar: true });
        const atual = viraMesSeNecessario(dados);
        if (atual.contagem + quantidade > limite) {
          if (atual.virou) {
            const { virou, ...limpo } = atual; // eslint-disable-line no-unused-vars
            await gravar({ ...limpo, atualizadoEm: agora().toISOString() }).catch(() => {});
          }
          throw new ErroDeContador('LIMITE', `Limite mensal de ${limite} consultas ao Google atingido (${atual.contagem} neste mes). Novas consultas ficam bloqueadas ate ${inicioDoProximoMes(agora()).toISOString()}.`);
        }
        const novo = { ...atual, contagem: atual.contagem + quantidade, atualizadoEm: agora().toISOString() };
        delete novo.virou;
        await gravar(novo);
        return { ...resumo(novo), avisos };
      });
    },

    /**
     * CONFIGURACAO INICIAL (o chamador garante que o recurso esta DESLIGADO). Cria em zero so se nao existir
     * contador nem copia valida. Nunca sobrescreve um arquivo invalido.
     * @returns {Promise<'criado'|'restaurado'|'ja-existe'>}
     */
    inicializar() {
      return serializar(async () => {
        const principal = await lerArquivo(caminho);
        if (principal.estado === 'ok') return 'ja-existe';
        if (principal.estado === 'invalido') {
          throw new ErroDeContador('INVALIDO', `Ja existe um arquivo de contador, mas invalido (${principal.motivo}). Nada foi alterado: resolva manualmente.`);
        }
        const copia = await melhorCopia();
        if (copia) {
          await gravar({ ...copia });
          return 'restaurado';
        }
        const agoraIso = agora().toISOString();
        await gravar({ formato: 1, fuso: FUSO, mes: mesDoPacifico(agora()), contagem: 0, historicoMensal: {}, criadoEm: agoraIso, atualizadoEm: agoraIso });
        return 'criado';
      });
    },
  };
}
