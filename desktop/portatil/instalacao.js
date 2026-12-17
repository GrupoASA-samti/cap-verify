/**
 * INSTALACAO POR USUARIO (etapa 5a, uso interno). Vai DENTRO do pacote e roda com o Node embutido. Ponto de entrada:
 * instalar.js (chamado por instalar.cmd). Sem administrador, sem dependencias, sem rede, sem PowerShell e sem outros processos.
 *
 * So copia o PROGRAMA para %LOCALAPPDATA%\Programs\ConsultaPrefeituras\atual. Os dados e as exportacoes ficam em
 * %LOCALAPPDATA%\ConsultaPrefeituras (ou em APP_DADOS): este modulo NAO le, copia, altera nem apaga nada la.
 *
 * Sequencia: conferir o manifesto do pacote -> pegar a trava do aplicativo (recusa se estiver aberto) -> copiar para uma pasta
 * temporaria ao lado do destino -> conferir a copia pelo manifesto -> renomear a versao atual para anterior-... -> colocar a nova
 * no lugar -> conferir de novo. Se algo falhar depois de a versao atual sair do lugar, ela volta. A versao anterior nunca e
 * apagada; este modulo so apaga a temporaria que ele mesmo criou e, numa falha, a pasta do programa se ele a criou e ela ficou vazia.
 * Quem chama pode passar `aoColocar`: um ultimo passo (os atalhos), feito com a nova ja no lugar; se ele falhar, a instalacao e desfeita.
 *
 * O manifesto detecta copia incompleta ou corrompida. Ele NAO e assinado: nao protege contra adulteracao do pacote.
 */

import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, rmdir } from 'node:fs/promises';
import path from 'node:path';
import { adquirirTrava, nomeDaTravaDoServidor, travaDoServidorLivre } from '../ciclo.js';
import { raizDosDadosDoApp } from '../../src/app/caminhos.js';
import { NOME_DA_PASTA_DE_DADOS, nomeDaTravaDoAplicativo } from './lancar.js';

export const NOME_DA_PASTA_DO_PROGRAMA = 'ConsultaPrefeituras';
export const NOME_DA_VERSAO_ATUAL = 'atual';
const MANIFESTO = 'manifesto.json';
const ESSENCIAIS = ['iniciar.cmd', 'runtime/node.exe', 'app/desktop/portatil/iniciar.js', 'app/src/app/server.js'];

export const CODIGOS_DA_INSTALACAO = Object.freeze({
  ok: 0, configuracao: 1, pacoteInvalido: 2, aplicativoAberto: 3, falha: 4, restauracaoFalhou: 5, semAtalho: 6,
});

class Recusa extends Error {
  constructor(codigo, mensagem) {
    super(mensagem);
    this.codigo = codigo;
  }
}

const sha256 = (dados) => createHash('sha256').update(dados).digest('hex');

const dentroDe = (pasta, alvo) => {
  const relativo = path.relative(path.resolve(pasta).toLowerCase(), path.resolve(alvo).toLowerCase());
  return relativo === '' || (!relativo.startsWith('..') && !path.isAbsolute(relativo));
};
const seCruzam = (a, b) => dentroDe(a, b) || dentroDe(b, a);

/** lstat que devolve null quando o item nao existe. Qualquer outro erro sobe. */
const item = (caminho) => lstat(caminho).catch((erro) => {
  if (erro.code === 'ENOENT') return null;
  throw erro;
});

/** So calcula e compara caminhos (nao acessa o disco). Devolve a pasta do programa deste usuario. */
export function pastaDoPrograma(env, origem) {
  if (!env.LOCALAPPDATA || !path.isAbsolute(env.LOCALAPPDATA)) {
    throw new Recusa(CODIGOS_DA_INSTALACAO.configuracao, 'Não foi possível descobrir a pasta do usuário (LOCALAPPDATA ausente).');
  }
  const programa = path.join(env.LOCALAPPDATA, 'Programs', NOME_DA_PASTA_DO_PROGRAMA);
  const dados = [path.join(env.LOCALAPPDATA, NOME_DA_PASTA_DE_DADOS), raizDosDadosDoApp(env)].filter(Boolean);
  if (dados.some((pasta) => seCruzam(pasta, programa) || seCruzam(pasta, origem))) {
    throw new Recusa(CODIGOS_DA_INSTALACAO.configuracao, 'A pasta de dados não pode se misturar com a pasta do programa nem com a do pacote.');
  }
  if (seCruzam(programa, origem)) {
    throw new Recusa(CODIGOS_DA_INSTALACAO.configuracao, 'Este instalar.cmd está na própria pasta instalada. Use o instalar.cmd do pacote novo.');
  }
  return programa;
}

/** Caminho relativo seguro do manifesto: com "/", sem "..", sem unidade, sem nome que o Windows reescreva. */
const caminhoSeguro = (caminho) => typeof caminho === 'string' && caminho !== '' && !/[\\:*?"<>|\u0000-\u001f]/.test(caminho)
  && caminho.split('/').every((parte) => parte !== '' && parte !== '.' && parte !== '..' && !/[. ]$/.test(parte));

async function lerManifesto(pasta) {
  const invalido = (motivo) => new Recusa(CODIGOS_DA_INSTALACAO.pacoteInvalido, `Pacote inválido: ${motivo}.`);
  let texto;
  let manifesto;
  try {
    texto = await readFile(path.join(pasta, MANIFESTO), 'utf8');
    manifesto = JSON.parse(texto);
  } catch {
    throw invalido('o manifesto.json está ausente ou ilegível');
  }
  if (!/^[0-9A-Za-z][0-9A-Za-z.+-]{0,40}$/.test(manifesto?.versao ?? '')) throw invalido('o manifesto não informa a versão');
  if (!Array.isArray(manifesto.arquivos)) throw invalido('o manifesto não lista os arquivos');
  const vistos = new Set([MANIFESTO]);
  for (const arquivo of manifesto.arquivos) {
    if (!caminhoSeguro(arquivo?.caminho) || vistos.has(arquivo.caminho.toLowerCase())) throw invalido('o manifesto tem um caminho recusado ou repetido');
    if (!Number.isInteger(arquivo.bytes) || !/^[0-9a-f]{64}$/.test(arquivo.sha256 ?? '')) throw invalido('o manifesto tem uma entrada incompleta');
    vistos.add(arquivo.caminho.toLowerCase());
  }
  for (const essencial of ESSENCIAIS) if (!vistos.has(essencial)) throw invalido(`falta no manifesto: ${essencial}`);
  return { texto, versao: manifesto.versao, arquivos: manifesto.arquivos };
}

/** Copia SO o que o manifesto lista (e o proprio manifesto): o que mais houver na pasta do pacote fica de fora. */
async function copiarPacote(origem, destino, manifesto, copiar) {
  for (const caminho of [...manifesto.arquivos.map((a) => a.caminho), MANIFESTO]) {
    const de = path.join(origem, caminho);
    const encontrado = await item(de);
    if (!encontrado?.isFile()) throw new Recusa(CODIGOS_DA_INSTALACAO.pacoteInvalido, `Pacote inválido: arquivo ausente ou que não é um arquivo comum: ${caminho}.`);
    const para = path.join(destino, caminho);
    await mkdir(path.dirname(para), { recursive: true });
    await copiar(de, para, constants.COPYFILE_EXCL);
  }
}

async function listar(pasta, relativo = '') {
  const nomes = [];
  for (const entrada of await readdir(path.join(pasta, relativo), { withFileTypes: true })) {
    const caminho = relativo ? `${relativo}/${entrada.name}` : entrada.name;
    if (entrada.isDirectory()) nomes.push(...await listar(pasta, caminho));
    else nomes.push(caminho);
  }
  return nomes;
}

/** @returns {Promise<string[]>} problemas; vazio = a pasta e exatamente o que o manifesto descreve */
export async function conferirCopia(pasta, manifesto) {
  const problemas = [];
  const presentes = new Set(await listar(pasta));
  const esperados = [
    ...manifesto.arquivos,
    { caminho: MANIFESTO, bytes: Buffer.byteLength(manifesto.texto), sha256: sha256(manifesto.texto) },
  ];
  for (const { caminho, bytes, sha256: esperado } of esperados) {
    if (!presentes.delete(caminho)) {
      problemas.push(`falta: ${caminho}`);
      continue;
    }
    const conteudo = await readFile(path.join(pasta, caminho));
    if (conteudo.length !== bytes || sha256(conteudo) !== esperado) problemas.push(`difere do manifesto: ${caminho}`);
  }
  return [...problemas, ...[...presentes].map((caminho) => `a mais: ${caminho}`)];
}

const resumir = (problemas) => problemas.slice(0, 5).join('; ') + (problemas.length > 5 ? ` (e mais ${problemas.length - 5})` : '');

async function nomeLivre(base) {
  for (let n = 1; ; n += 1) {
    const candidato = n === 1 ? base : `${base}-${n}`;
    if (!await item(candidato)) return candidato;
  }
}

const versaoInstalada = (pasta) => lerManifesto(pasta).then((m) => m.versao, () => 'desconhecida');

/**
 * Instala ou atualiza. `nomeTrava`, `copiar`, `renomear` e `agora` sao injetaveis para os testes; instalar.js nao os usa.
 * @returns {Promise<{ codigo: number, destino: string|null, anterior: string|null }>} `codigo` segue CODIGOS_DA_INSTALACAO
 */
export async function instalar({
  origem, env = process.env, log = () => {}, nomeTrava = nomeDaTravaDoAplicativo(), nomeTravaDoServidor = nomeDaTravaDoServidor(nomeTrava),
  copiar = copyFile, renomear = rename, agora = () => new Date(), aoColocar = null,
}) {
  const r = { codigo: CODIGOS_DA_INSTALACAO.ok, destino: null, anterior: null };
  const parar = (codigo, ...mensagens) => {
    mensagens.forEach((m) => log(m));
    return { ...r, codigo };
  };
  let trava = null;
  let temporaria = null;
  let pastasCriadas = [];
  try {
    const programa = pastaDoPrograma(env, origem);
    const atual = path.join(programa, NOME_DA_VERSAO_ATUAL);
    const manifesto = await lerManifesto(origem);

    trava = await adquirirTrava(nomeTrava);
    if (!trava) return parar(CODIGOS_DA_INSTALACAO.aplicativoAberto, 'O aplicativo está aberto neste usuário. Feche a janela dele e instale de novo. Nada foi alterado.');
    // A trava acima e do iniciador e some quando ele termina; um servidor de uma execucao anterior pode estar vivo (a saida dele nao
    // foi confirmada) e segura a PROPRIA trava. Substituir a instalacao debaixo de um servidor em execucao e recusado.
    if (!(await travaDoServidorLivre(nomeTravaDoServidor))) {
      return parar(CODIGOS_DA_INSTALACAO.aplicativoAberto, 'Há um servidor do aplicativo ainda ativo neste usuário (restou de uma execução anterior). Feche o "node.exe" aberto pelo aplicativo (Gerenciador de Tarefas) e instale de novo. Nada foi alterado.');
    }

    // Um atalho ou juncao no lugar destas pastas poderia levar a gravacao para outro lugar (inclusive para os dados).
    for (const pasta of [programa, atual]) {
      const encontrado = await item(pasta);
      if (encontrado && !encontrado.isDirectory()) return parar(CODIGOS_DA_INSTALACAO.configuracao, `Não é uma pasta comum: ${pasta}. Nada foi alterado.`);
    }

    log(`Instalando a versão ${manifesto.versao} em ${atual}`);
    const semPrograms = !await item(path.dirname(programa));
    if (await mkdir(programa, { recursive: true })) pastasCriadas = semPrograms ? [programa, path.dirname(programa)] : [programa];
    temporaria = await mkdtemp(path.join(programa, 'instalando-'));
    await copiarPacote(origem, temporaria, manifesto, copiar);
    const problemas = await conferirCopia(temporaria, manifesto);
    if (problemas.length > 0) {
      return parar(CODIGOS_DA_INSTALACAO.pacoteInvalido, `A cópia não confere com o manifesto: ${resumir(problemas)}.`, 'Nada foi colocado no lugar; a versão instalada, se houver, continua como estava.');
    }

    if (await item(atual)) {
      const carimbo = agora().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
      const anterior = await nomeLivre(path.join(programa, `anterior-${await versaoInstalada(atual)}-${carimbo}`));
      try {
        await renomear(atual, anterior);
      } catch (erro) {
        return parar(CODIGOS_DA_INSTALACAO.falha, `Não foi possível mover a versão instalada (${erro.code ?? erro.message}). Nada foi alterado.`, 'Feche o aplicativo e as janelas abertas na pasta do programa. Se o Windows ou o antivírus bloquear, pare e avise quem administra o computador.');
      }
      r.anterior = anterior;
    }

    let colocada = false;
    let codigoDaFalha = CODIGOS_DA_INSTALACAO.falha;
    try {
      await renomear(temporaria, atual);
      colocada = true;
      const depois = await conferirCopia(atual, manifesto);
      if (depois.length > 0) throw new Error(`depois de colocada no lugar, a instalação não confere: ${resumir(depois)}`);
      if (aoColocar && !await aoColocar()) {
        codigoDaFalha = CODIGOS_DA_INSTALACAO.semAtalho;
        throw new Error('o atalho não pôde ser criado e conferido');
      }
      temporaria = null;
    } catch (erro) {
      log(`A instalação falhou (${erro.code ?? erro.message}).`);
      try {
        if (colocada) await renomear(atual, temporaria); // volta a ser a temporaria, apagada no fim
        if (r.anterior) await renomear(r.anterior, atual);
      } catch (falhaAoVoltar) {
        const onde = r.anterior ? `A versão anterior está guardada em ${r.anterior}.` : 'Não havia versão anterior.';
        r.codigo = CODIGOS_DA_INSTALACAO.restauracaoFalhou;
        log(`ATENÇÃO: não foi possível desfazer (${falhaAoVoltar.code ?? falhaAoVoltar.message}). ${onde} Os dados não foram tocados.`);
        if (colocada) temporaria = null;
        return r;
      }
      const restaurada = r.anterior ? 'A versão anterior foi restaurada.' : 'Nada ficou instalado.';
      r.anterior = null;
      return parar(codigoDaFalha, restaurada);
    }

    r.destino = atual;
    log(`Instalado: versão ${manifesto.versao}.`);
    if (r.anterior) log(`A versão anterior foi guardada em ${r.anterior} (pode ser apagada depois de conferir a nova).`);
    log('Os seus dados e exportações não foram lidos nem alterados.');
    return r;
  } catch (erro) {
    if (erro instanceof Recusa) return parar(erro.codigo, erro.message, 'Nada foi colocado no lugar.');
    if (erro.name === 'ErroDeCaminhos') return parar(CODIGOS_DA_INSTALACAO.configuracao, erro.message);
    return parar(CODIGOS_DA_INSTALACAO.falha, `A instalação falhou (${erro.code ?? erro.message}). Nada foi colocado no lugar.`, 'Se o Windows ou o antivírus bloquear, pare e avise quem administra o computador.');
  } finally {
    if (temporaria) {
      await rm(temporaria, { recursive: true, force: true }).catch(() => log(`Ficou uma pasta temporária que pode ser apagada: ${temporaria}`));
    }
    // rmdir so remove pasta vazia: numa instalacao que deu certo, ou que deixou algo para recuperar, nao faz nada.
    if (!r.destino) for (const pasta of pastasCriadas) await rmdir(pasta).catch(() => {});
    if (trava) await trava.liberar();
  }
}
