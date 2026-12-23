/**
 * Monta o PACOTE PORTATIL para Windows x64 (nao vai dentro do pacote). Sem rede e sem npm; leva o instalar.cmd (etapa 5a):
 *
 *   1. le o zip oficial do Node JA BAIXADO e o SHASUMS256.txt da mesma versao, em dist-portatil/downloads/;
 *   2. confere o SHA-256 (contra o SHASUMS256.txt e contra o valor fixado aqui) ANTES de extrair qualquer coisa;
 *   3. monta numa pasta de staging: Node, licencas, codigo de producao e as dependencias de producao copiadas do
 *      node_modules local, com a versao igual a do package-lock;
 *   4. confere o conteudo (conferir-pacote.js) e so entao move o staging para a pasta final (que nunca e sobrescrita).
 *
 * Download (feito a parte, so de nodejs.org): https://nodejs.org/dist/v<versao>/{SHASUMS256.txt, node-v<versao>-win-x64.zip}
 * Uso: node desktop/portatil/gerar-pacote.js
 */

import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LICENCAS_SUPLEMENTARES, conferirPacote, dependenciasDeProducao, listarArquivos, sha256 } from './conferir-pacote.js';
import { instalarEAbrirCmd } from './instalar-e-abrir.js';

export const RAIZ_DO_PROJETO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export const NODE_EMBUTIDO = Object.freeze({
  versao: '24.23.0',
  zip: 'node-v24.23.0-win-x64.zip',
  pasta: 'node-v24.23.0-win-x64',
  // Conferido em 02/12/2026 com https://nodejs.org/dist/v24.23.0/SHASUMS256.txt
  sha256: '7f8cb5585b380e593928948c25f94dedea987f5f5a8d51fbbf3b2a1511cc8772',
});

const CODIGO_DE_PRODUCAO = [
  'desktop/ciclo.js', 'desktop/portatil/lancar.js', 'desktop/portatil/iniciar.js', 'desktop/portatil/corda-de-vida.js',
  'desktop/portatil/instalacao.js', 'desktop/portatil/instalar.js', 'desktop/portatil/buscar-dados-pessoais.js',
  'desktop/portatil/atalho.js', 'desktop/portatil/area-de-trabalho.js', 'desktop/portatil/criar-atalho.js',
];
const EXTENSOES_DO_SRC = new Set(['.js', '.html', '.css']);

/** Falha (lanca) se o SHA-256 nao puder ser confirmado. */
export function conferirChecksum({ shasums, nomeDoZip, obtido, fixado }) {
  const oficiais = String(shasums).split(/\r?\n/).map((l) => /^([0-9a-f]{64}) {2}(.+)$/.exec(l)).filter((m) => m && m[2] === nomeDoZip);
  if (oficiais.length !== 1) throw new Error(`checksum não confirmado: o SHASUMS256.txt precisa ter exatamente uma linha de ${nomeDoZip} (achei ${oficiais.length}).`);
  if (oficiais[0][1] !== obtido) throw new Error(`checksum NÃO corresponde ao SHASUMS256.txt: oficial ${oficiais[0][1]}, obtido ${obtido}.`);
  if (fixado !== obtido) throw new Error(`checksum diferente do valor fixado para esta versão: fixado ${fixado}, obtido ${obtido}.`);
  return obtido;
}

/**
 * Licenca obtida a parte para uma biblioteca sem o texto, ou null. Outra versao da mesma biblioteca interrompe a geracao: o
 * texto e a nota de proveniencia foram conferidos so para a versao indicada.
 */
export function licencaSuplementar({ nome, versao }) {
  const entrada = LICENCAS_SUPLEMENTARES.find((l) => l.nome === nome);
  if (!entrada) return null;
  if (entrada.versao !== versao) {
    throw new Error(`a licença guardada de ${nome} vale só para a versão ${entrada.versao}, e a do projeto é ${versao}. Confira a licença antes de gerar. Nada foi gerado.`);
  }
  return entrada;
}

/** Extrai so node.exe e LICENSE, com o tar do proprio Windows (nunca outro tar do PATH). */
function extrairComTar({ zip, destino, pasta }) {
  const tar = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
  return new Promise((resolve, reject) => {
    execFile(tar, ['-xf', zip, '-C', destino, `${pasta}/node.exe`, `${pasta}/LICENSE`], { windowsHide: true, timeout: 300_000 },
      (erro) => (erro ? reject(new Error(`não foi possível extrair o Node: ${erro.message}`)) : resolve()));
  });
}

const existe = (caminho) => stat(caminho).then(() => true, () => false);

const crlf = (linhas) => `${linhas.join('\r\n')}\r\n`;

const INICIAR_CMD = crlf([
  '@echo off',
  'setlocal',
  'set "NODE_OPTIONS="',
  '"%~dp0runtime\\node.exe" "%~dp0app\\desktop\\portatil\\iniciar.js" %*',
  'set "CODIGO=%ERRORLEVEL%"',
  'if not "%CODIGO%"=="0" pause',
  'exit /b %CODIGO%',
]);

// Pausa sempre: aberto com dois cliques, a pessoa precisa ler o resultado da instalacao.
const INSTALAR_CMD = crlf([
  '@echo off',
  'setlocal',
  'set "NODE_OPTIONS="',
  '"%~dp0runtime\\node.exe" "%~dp0app\\desktop\\portatil\\instalar.js"',
  'set "CODIGO=%ERRORLEVEL%"',
  'pause',
  'exit /b %CODIGO%',
]);

// Busca de dados pessoais (Kit LGPD, Fase 5): pede o termo no terminal (nunca como argumento: o programa recusa argumentos) e
// pausa sempre, para a pessoa ler o resultado quando abrir com dois cliques. Usa o Node do pacote, sem npm.
const BUSCAR_DADOS_PESSOAIS_CMD = crlf([
  '@echo off',
  'setlocal',
  'set "NODE_OPTIONS="',
  '"%~dp0runtime\\node.exe" "%~dp0app\\desktop\\portatil\\buscar-dados-pessoais.js" %*',
  'set "CODIGO=%ERRORLEVEL%"',
  'pause',
  'exit /b %CODIGO%',
]);

const leiaMe = (versaoDoApp) => crlf([
  `Consulta de Prefeituras ${versaoDoApp} - para Windows (64 bits), uso interno`,
  '',
  'COMO INSTALAR OU ATUALIZAR, E JÁ ABRIR (só para o seu usuário, sem administrador)',
  '  1. Feche o aplicativo, se estiver aberto.',
  '  2. Dê dois cliques em instalar-e-abrir.cmd, nesta pasta.',
  '  Ele confere o pacote, instala por cima da versão atual (a anterior fica guardada), cria o atalho "Consulta de Prefeituras"',
  '  na Área de trabalho e no Menu Iniciar do seu usuário e abre o aplicativo.',
  '  Se algo falhar, ele para, explica e não abre o aplicativo. Isso inclui o atalho não poder ser criado: nesse caso a',
  '  instalação é desfeita. A Área de trabalho usada é a configurada no Windows (inclusive se estiver no OneDrive).',
  '  Se esta versão já estiver instalada, não reinstala: confere o atalho e abre.',
  '  O programa é copiado para %LOCALAPPDATA%\\Programs\\ConsultaPrefeituras\\atual',
  '  Para instalar sem abrir: dê dois cliques em instalar.cmd e leia o resultado.',
  '',
  'COMO ABRIR',
  '  Dê dois cliques no atalho "Consulta de Prefeituras". O atalho só abre o aplicativo: não reinstala nada.',
  '  Abre uma janela do Microsoft Edge (o Edge precisa estar instalado).',
  '  Feche a janela do Edge para encerrar. A janela preta de comando aparece só enquanto o aplicativo abre.',
  '  Se não abrir, ela fica com o motivo. O registro fica em %LOCALAPPDATA%\\ConsultaPrefeituras\\registro\\aplicativo.log.',
  '  Se o aplicativo parar sozinho enquanto está aberto, aparece uma janela "O aplicativo parou": feche tudo e abra de novo.',
  '  Para diagnosticar com a janela preta aberta: iniciar.cmd --visivel',
  '  Os resultados das consultas aparecem só na tela: não são gravados nem exportados.',
  '  Para só conferir, sem abrir nada: iniciar.cmd --verificar',
  '',
  'COMO ATUALIZAR (manual; não há atualização automática)',
  '  Feche o aplicativo e dê dois cliques no instalar-e-abrir.cmd do pacote novo (ou no instalar.cmd, para não abrir).',
  '  A versão anterior é guardada na pasta do programa como anterior-<versão>-<data>. Apague-a depois de conferir a nova.',
  '',
  'COMO DESINSTALAR',
  '  1. Feche o aplicativo.',
  '  2. Apague SOMENTE a pasta do programa: %LOCALAPPDATA%\\Programs\\ConsultaPrefeituras',
  '  3. Apague os atalhos "Consulta de Prefeituras" (Área de trabalho e Menu Iniciar).',
  '  OS SEUS DADOS E EXPORTAÇÕES PERMANECEM NO COMPUTADOR, em %LOCALAPPDATA%\\ConsultaPrefeituras.',
  '  Atenção: o nome é parecido, mas a pasta dos dados NÃO tem "Programs" no caminho. Não a apague ao desinstalar.',
  '',
  'BUSCAR OS DADOS PESSOAIS DE UMA PESSOA (somente leitura)',
  '  Dê dois cliques em buscar-dados-pessoais.cmd (use o da pasta instalada). Ele usa o Node deste pacote: não precisa de npm.',
  '  O termo (2 a 80 caracteres) é digitado na janela de comando; ele não é aceito como argumento.',
  '  Pesquisa as conferências manuais atuais (responsável e campos de texto livre) e grava um relatório .json em',
  '  %LOCALAPPDATA%\\ConsultaPrefeituras\\exportacoes, com o caminho completo mostrado na janela.',
  '  NÃO altera nem apaga nada. NÃO abre cópias de recuperação, quarentena nem planilhas (só lista nomes e datas).',
  '  NÃO comprova a identidade de quem pediu ou de quem executa a busca (o aplicativo não tem login), pode ter falsos positivos',
  '  e negativos, um resultado vazio não prova ausência de dados, e não cobre cópias externas.',
  '  O termo digitado NÃO é gravado. O relatório pode conter dados pessoais (os campos que casaram): guarde-o com acesso restrito.',
  '  Não é resposta a titular nem parecer jurídico.',
  '',
  'SE O WINDOWS OU O ANTIVÍRUS BLOQUEAR',
  '  Pare e avise quem administra o computador. Não desative a proteção nem tente contornar o bloqueio.',
  '  Isso vale também para o atalho: não o crie à mão e não abra o aplicativo por outro caminho até a TI responder.',
  '',
  'ONDE FICAM OS SEUS DADOS',
  '  Fora desta pasta, em %LOCALAPPDATA%\\ConsultaPrefeituras (conferências, preferências, relatórios, registro e o arquivo .env).',
  '  A lista de municípios selecionados fica em preferencias\\selecao-municipios.json (só o formato e os municípios).',
  '  Não há cópia de segurança fora do computador: perda, roubo ou defeito do equipamento pode causar a perda dos dados.',
  '',
  'ROTAS DO GOOGLE',
  '  Desligadas por padrão. Este pacote não traz nenhuma chave.',
  '',
  'LIMITES DESTA VERSÃO',
  '  - Os .cmd de instalação só copiam o programa, criam o atalho e abrem: não há instalador .exe ou .msi, atualização',
  '    automática nem assinatura digital.',
  '  - O manifesto confere se a cópia está completa; não protege contra adulteração do pacote.',
  '  - Uma mudança na seleção feita no instante de fechar a janela pode não chegar a ser salva.',
  '  - O processo do Microsoft Edge pode fazer conexões próprias, cujo destino e conteúdo não foram identificados.',
  '',
  'LICENÇAS',
  '  Ver a pasta licencas e os arquivos LICENSE de cada biblioteca em app\\node_modules.',
  '  A biblioteca worker-f não traz o texto da licença: ver licencas\\worker-f-PROVENIENCIA.txt.',
]);

/**
 * @returns {Promise<{ destino: string, sha256: string, arquivos: number, bytes: number, semArquivoDeLicenca: string[] }>}
 */
export async function gerarPacote({
  projeto = RAIZ_DO_PROJETO, saida = path.join(projeto, 'dist-portatil'),
  downloads = path.join(projeto, 'dist-portatil', 'downloads', `node-v${NODE_EMBUTIDO.versao}`), node = NODE_EMBUTIDO, extrair = extrairComTar,
} = {}) {
  // 1 e 2: nada e criado nem extraido antes de o checksum conferir.
  const zip = path.join(downloads, node.zip);
  let conteudoDoZip;
  let shasums;
  try {
    conteudoDoZip = await readFile(zip);
    shasums = await readFile(path.join(downloads, 'SHASUMS256.txt'), 'utf8');
  } catch {
    throw new Error(`faltam o ${node.zip} e/ou o SHASUMS256.txt em ${downloads}. Baixe de https://nodejs.org/dist/v${node.versao}/. Nada foi gerado.`);
  }
  const hash = conferirChecksum({ shasums, nomeDoZip: node.zip, obtido: sha256(conteudoDoZip), fixado: node.sha256 });

  const manifestoDoProjeto = JSON.parse(await readFile(path.join(projeto, 'package.json'), 'utf8'));
  const destino = path.join(saida, `ConsultaPrefeituras-portatil-${manifestoDoProjeto.version}-win-x64`);
  if (await existe(destino)) throw new Error(`a saída já existe e não é sobrescrita: ${destino}. Apague-a ou mova-a antes de gerar de novo.`);

  const dependencias = await dependenciasDeProducao(projeto);
  dependencias.forEach(licencaSuplementar); // falha antes de criar qualquer coisa
  for (const dependencia of dependencias) {
    const instalada = await readFile(path.join(projeto, 'node_modules', dependencia.nome, 'package.json'), 'utf8').then(JSON.parse, () => null);
    if (instalada?.version !== dependencia.versao) {
      throw new Error(`dependência ${dependencia.nome}@${dependencia.versao} não está disponível localmente. Nada foi instalado nem gerado.`);
    }
  }

  await mkdir(saida, { recursive: true });
  const staging = await mkdtemp(path.join(saida, 'staging-'));
  const extraido = await mkdtemp(path.join(saida, 'staging-node-'));
  try {
    const colocar = async (relativo, conteudo) => {
      const alvo = path.join(staging, relativo);
      await mkdir(path.dirname(alvo), { recursive: true });
      await writeFile(alvo, conteudo);
    };

    // Node e licenca
    await extrair({ zip, destino: extraido, pasta: node.pasta });
    await colocar('runtime/node.exe', await readFile(path.join(extraido, node.pasta, 'node.exe')));
    await colocar('licencas/LICENSE-node.txt', await readFile(path.join(extraido, node.pasta, 'LICENSE')));

    // Codigo de producao: src/ (so .js, .html e .css; qualquer outra coisa interrompe) e o ciclo de vida
    const doSrc = await listarArquivos(path.join(projeto, 'src'));
    const estranhos = doSrc.arquivos.filter((a) => !EXTENSOES_DO_SRC.has(path.extname(a)));
    if (estranhos.length > 0 || doSrc.estranhos.length > 0) throw new Error(`conteúdo inesperado em src/: ${[...estranhos, ...doSrc.estranhos].join(', ')}`);
    for (const relativo of [...doSrc.arquivos.map((a) => `src/${a}`), ...CODIGO_DE_PRODUCAO]) {
      await colocar(`app/${relativo}`, await readFile(path.join(projeto, relativo)));
    }
    await colocar('app/package.json', `${JSON.stringify({
      name: manifestoDoProjeto.name,
      version: manifestoDoProjeto.version,
      private: true,
      type: 'module',
      dependencies: manifestoDoProjeto.dependencies,
    }, null, 2)}\n`);

    // Dependencias de producao, copiadas do node_modules local (sem npm e sem rede)
    const semArquivoDeLicenca = [];
    const linhasDeLicenca = [];
    for (const { nome, versao, licenca } of dependencias) {
      const origem = path.join(projeto, 'node_modules', nome);
      await cp(origem, path.join(staging, 'app', 'node_modules', nome), {
        recursive: true,
        filter: (de) => path.relative(origem, de).split(path.sep)[0] !== 'node_modules',
      });
      const temTexto = (await listarArquivos(origem)).arquivos.some((a) => /^(LICEN[CS]E|COPYING)/i.test(a));
      if (!temTexto) semArquivoDeLicenca.push(nome);
      let onde = temTexto ? `texto em app\\node_modules\\${nome}` : 'a biblioteca NÃO traz arquivo com o texto da licença';
      const suplementar = temTexto ? null : licencaSuplementar({ nome, versao });
      if (suplementar) {
        // Vai em licencas/, nunca dentro de app/node_modules: o pacote original da biblioteca fica como esta.
        for (const arquivo of [suplementar.texto, suplementar.nota]) {
          await colocar(`licencas/${arquivo}`, await readFile(path.join(projeto, 'desktop', 'portatil', 'licencas', arquivo)));
        }
        onde += `; texto obtido à parte, a confirmar antes da distribuição comercial: ver ${suplementar.texto} e ${suplementar.nota}`;
      }
      linhasDeLicenca.push(`${nome} ${versao} - licença declarada: ${licenca} - ${onde}`);
    }
    await colocar('licencas/DEPENDENCIAS.txt', crlf(['Bibliotecas incluídas no pacote:', '', ...linhasDeLicenca]));

    await colocar('iniciar.cmd', INICIAR_CMD);
    await colocar('instalar.cmd', INSTALAR_CMD);
    await colocar('instalar-e-abrir.cmd', instalarEAbrirCmd());
    await colocar('buscar-dados-pessoais.cmd', BUSCAR_DADOS_PESSOAIS_CMD);
    await colocar('LEIA-ME.txt', `\uFEFF${leiaMe(manifestoDoProjeto.version)}`);

    const registrados = [];
    for (const caminho of (await listarArquivos(staging)).arquivos) {
      const conteudo = await readFile(path.join(staging, caminho));
      registrados.push({ caminho, bytes: conteudo.length, sha256: sha256(conteudo) });
    }
    await colocar('manifesto.json', `${JSON.stringify({
      aplicativo: manifestoDoProjeto.name,
      versao: manifestoDoProjeto.version,
      node: { versao: node.versao, plataforma: 'win-x64', arquivo: node.zip, sha256: hash },
      geradoEm: new Date().toISOString(),
      dependencias,
      arquivos: registrados,
    }, null, 2)}\n`);

    const conferencia = await conferirPacote(staging, { dependencias: dependencias.map((d) => d.nome) });
    if (conferencia.problemas.length > 0) throw new Error(`o pacote não passou na verificação: ${conferencia.problemas.join('; ')}`);
    await rename(staging, destino);
    return { destino, sha256: hash, arquivos: conferencia.arquivos.length, bytes: conferencia.bytes, semArquivoDeLicenca };
  } finally {
    await rm(staging, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 });
    await rm(extraido, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const r = await gerarPacote();
    console.log(`Pacote gerado: ${r.destino}`);
    console.log(`Node ${NODE_EMBUTIDO.versao} win-x64, SHA-256 do zip: ${r.sha256}`);
    console.log(`${r.arquivos} arquivos, ${(r.bytes / 1024 / 1024).toFixed(1)} MB. Conteúdo verificado.`);
    if (r.semArquivoDeLicenca.length > 0) {
      console.log(`ATENÇÃO: a biblioteca não traz o texto da licença: ${r.semArquivoDeLicenca.join(', ')}. Havendo texto obtido à parte, está em licencas/ e deve ser confirmado antes da distribuição comercial.`);
    }
  } catch (erro) {
    console.error(`FALHA: ${erro.message}`);
    process.exitCode = 1;
  }
}
