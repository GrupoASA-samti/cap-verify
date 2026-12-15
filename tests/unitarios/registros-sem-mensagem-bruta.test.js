// Registros internos (console do servidor) com mensagens FIXAS: nunca o texto bruto de um erro, que pode trazer caminho,
// nome de arquivo, codigo de municipio, trecho de resposta de uma fonte ou texto digitado. Tudo simulado: nenhum servidor,
// nenhuma rede, nenhum arquivo real, nenhum dado real. (Importar src/app/server.js iniciaria o servidor: ele so e lido como texto.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { codigoDoErro, comCodigoDoErro } from '../../src/app/registro-seguro.js';
import { criarGerenciadorDeLotes } from '../../src/app/lote.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SEGREDO = 'C:\\Users\\fulano\\dados\\transferegov-manual.corrompido-2026.json municipio 2313302 CPF 123.456.789-09';

/** Registra o que o codigo mandaria ao console e restaura no fim, aconteca o que acontecer. */
async function capturandoConsole(tarefa) {
  const originais = {};
  const chamadas = [];
  for (const nivel of ['log', 'info', 'warn', 'error', 'debug']) {
    originais[nivel] = console[nivel];
    console[nivel] = (...args) => { chamadas.push({ nivel, args }); };
  }
  try {
    await tarefa();
  } finally {
    for (const [nivel, original] of Object.entries(originais)) console[nivel] = original;
  }
  return chamadas;
}

// ------------------------------------------------------------------------------------------ o auxiliar
test('codigoDoErro: so aceita um codigo tecnico no formato esperado e nunca devolve a mensagem', () => {
  assert.equal(codigoDoErro(Object.assign(new Error(SEGREDO), { code: 'EACCES' })), 'EACCES');
  assert.equal(codigoDoErro({ code: 'ERR_INVALID_ARG_TYPE' }), 'ERR_INVALID_ARG_TYPE');
  for (const ruim of [
    { code: 'C:\\Users\\fulano\\arquivo.json' }, { code: 'eacces' }, { code: 'E' }, { code: 'E'.repeat(41) }, { code: 'ENOENT: no such file' },
    { code: 123 }, { code: null }, { code: undefined }, {}, null, undefined, 'EACCES', new Error(SEGREDO),
  ]) assert.equal(codigoDoErro(ruim), null, JSON.stringify(ruim) ?? String(ruim));
  const armadilha = { get code() { throw new Error(SEGREDO); } };
  assert.equal(codigoDoErro(armadilha), null, 'um erro que falha ao ler o codigo nao derruba o registro');
});

test('comCodigoDoErro: texto fixo, com o codigo so quando seguro; a mensagem do erro nunca entra', () => {
  const fixa = 'Erro inesperado. Os detalhes não são registrados.';
  assert.equal(comCodigoDoErro(fixa, Object.assign(new Error(SEGREDO), { code: 'EPERM' })), `${fixa} (código EPERM)`);
  assert.equal(comCodigoDoErro(fixa, new Error(SEGREDO)), fixa);
  assert.equal(comCodigoDoErro(fixa, SEGREDO), fixa);
  assert.equal(comCodigoDoErro(fixa, undefined), fixa);
  for (const erro of [new Error(SEGREDO), Object.assign(new Error(SEGREDO), { code: SEGREDO })]) {
    const saida = comCodigoDoErro(fixa, erro);
    assert.equal(saida.includes('fulano'), false);
    assert.equal(saida.includes('2313302'), false);
    assert.equal(saida.includes('123.456'), false);
  }
});

test('o auxiliar so calcula texto: sem arquivo, rede, console, relogio nem armazenamento', async () => {
  const bruto = await readFile(path.join(RAIZ, 'src', 'app', 'registro-seguro.js'), 'utf8');
  const fonte = bruto.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(fonte, /node:|fetch|writeFile|console\.|localStorage|process\.|Date\b|setTimeout|\.message|\.stack/);
});

// ------------------------------------------------------------------------------------------ comportamento do lote
test('erro inesperado no lote: o registro tem so a mensagem fixa (e o codigo), nunca o texto do erro; o fluxo segue igual', async () => {
  for (const [erroLancado, esperado] of [
    [new Error(SEGREDO), 'Erro inesperado no lote. Os detalhes não são registrados.'],
    [Object.assign(new Error(SEGREDO), { code: 'EACCES' }), 'Erro inesperado no lote. Os detalhes não são registrados. (código EACCES)'],
    [SEGREDO, 'Erro inesperado no lote. Os detalhes não são registrados.'], // um texto solto lancado, sem Error
  ]) {
    let g;
    let id;
    const chamadas = await capturandoConsole(async () => {
      g = criarGerenciadorDeLotes({
        consultar: async (c) => ({ codigoIbge: c, blocos: [] }),
        resolverMunicipio: (c) => ({ nome: 'Município fictício', uf: 'CE', c }),
        agora: () => 0,
        esperar: async () => { throw erroLancado; }, // falha fora da consulta de um municipio: cai no registro do lote
      });
      id = g.criar(['2313302', '2312908']).id;
      await g.aguardar(id);
    });
    assert.deepEqual(chamadas.map((c) => c.nivel), ['error'], 'um unico registro, de erro');
    assert.deepEqual(chamadas[0].args, [esperado], 'um unico argumento, fixo');
    assert.equal(JSON.stringify(chamadas).includes('fulano'), false);
    assert.equal(JSON.stringify(chamadas).includes('2313302'), false);
    assert.equal(g.obter(id).estado, 'concluido', 'o fluxo do lote nao mudou: o lote termina como antes');
  }
});

test('erro de UM municipio continua aparecendo para a pessoa (no item do lote) e nao vai para o registro', async () => {
  let g;
  let id;
  const chamadas = await capturandoConsole(async () => {
    g = criarGerenciadorDeLotes({
      consultar: async () => { throw new Error('A fonte respondeu com erro.'); },
      resolverMunicipio: () => ({ nome: 'Município fictício', uf: 'CE' }),
      agora: () => 0,
      esperar: async () => {},
    });
    id = g.criar(['2313302']).id;
    await g.aguardar(id);
  });
  assert.deepEqual(chamadas, [], 'nada e registrado: o erro do municipio ja vai para o resultado do lote');
  const item = g.obter(id).itens[0];
  assert.equal(item.estado, 'erro');
  assert.equal(item.erro, 'A fonte respondeu com erro.', 'a mensagem que a pessoa ve na tela nao mudou');
});

// ------------------------------------------------------------------------------------------ varredura do codigo
async function arquivosJs(pasta) {
  const achados = [];
  for (const e of await readdir(pasta, { withFileTypes: true })) {
    const caminho = path.join(pasta, e.name);
    if (e.isDirectory()) achados.push(...await arquivosJs(caminho));
    else if (e.name.endsWith('.js')) achados.push(caminho);
  }
  return achados;
}

/** Argumentos de cada `console.<nivel>(...)` do texto: do parentese de abertura ao de fechamento (aspas e crases respeitadas). */
function chamadasDeConsole(texto) {
  const achadas = [];
  for (const inicio of texto.matchAll(/console\.(log|info|warn|error|debug)\(/g)) {
    let i = inicio.index + inicio[0].length;
    const comeco = i;
    let nivel = 1;
    let aspas = null;
    for (; i < texto.length && nivel > 0; i += 1) {
      const c = texto[i];
      if (aspas) {
        if (c === '\\') i += 1;
        else if (c === aspas) aspas = null;
      } else if (c === '\'' || c === '"' || c === '`') aspas = c;
      else if (c === '(') nivel += 1;
      else if (c === ')') nivel -= 1;
    }
    assert.equal(nivel, 0, `chamada de console sem fechamento perto de: ${texto.slice(inicio.index, inicio.index + 60)}`);
    achadas.push(texto.slice(comeco, i - 1));
  }
  return achadas;
}

// So estes valores podem ser interpolados num registro: porta e endereco locais, situacao (enumeracao fixa), limite numerico e
// os tres campos de resumo da lista de municipios (total, origem 'api'/'arquivo' e data de coleta).
const INTERPOLACOES_PERMITIDAS = new Set(['PORTA', 'HOST', 'e.limiteMensal', 'e.situacao', 'meta.total', 'meta.origem', 'meta.dataColeta']);

test('nenhum registro do servidor usa texto bruto de erro, aviso, motivo, caminho ou dado: so texto fixo, valores permitidos e codigo seguro', async () => {
  const arquivos = [...await arquivosJs(path.join(RAIZ, 'src', 'app')), ...await arquivosJs(path.join(RAIZ, 'src', 'connectors'))]
    .filter((a) => !a.includes(`${path.sep}public${path.sep}`));
  let total = 0;
  for (const arquivo of arquivos) {
    const texto = await readFile(arquivo, 'utf8');
    for (const args of chamadasDeConsole(texto)) {
      total += 1;
      const onde = `${path.relative(RAIZ, arquivo)}: console(${args.slice(0, 80)}...)`;
      // 1) o 1o argumento e texto fixo (aspas ou crase) ou a chamada de comCodigoDoErro com texto fixo
      assert.match(args, /^\s*(?:'[^']*'|"[^"]*"|`[^`]*`|comCodigoDoErro\('[^']*', erro\)|comCodigoDoErro\(`[^`$]*`, erro\))\s*$/, `1o argumento nao e texto fixo: ${onde}`);
      // 2) nenhuma interpolacao fora da lista permitida
      for (const m of args.matchAll(/\$\{([^}]*)\}/g)) assert.ok(INTERPOLACOES_PERMITIDAS.has(m[1].trim()), `interpolacao nao permitida \${${m[1]}}: ${onde}`);
      // 3) nada que carregue o texto de um erro, aviso, motivo ou resposta
      const semChamadaSegura = args.replace(/comCodigoDoErro\((?:'[^']*'|`[^`$]*`), erro\)/g, 'comCodigoDoErro(...)');
      assert.doesNotMatch(semChamadaSegura, /\.(message|stack|motivo|aviso|nome|name|cause)\b|\b(erro|err|error|excecao|resposta|corpo|resultado)\b(?![ a-zà-ú])/i, `texto de erro ou dado no registro: ${onde}`);
    }
  }
  assert.ok(total >= 15, `a varredura encontrou os registros conhecidos (${total})`);
});

test('os registros trocados desta etapa: textos fixos exatos nos tres arquivos', async () => {
  const lote = await readFile(path.join(RAIZ, 'src', 'app', 'lote.js'), 'utf8');
  assert.match(lote, /import \{ comCodigoDoErro \} from '\.\/registro-seguro\.js';/);
  assert.match(lote, /console\.error\(comCodigoDoErro\('Erro inesperado no lote\. Os detalhes não são registrados\.', erro\)\);/);
  const municipios = await readFile(path.join(RAIZ, 'src', 'app', 'municipios.js'), 'utf8');
  assert.match(municipios, /console\.error\(comCodigoDoErro\('Aviso: não foi possível gravar o cache da lista de municípios\. A lista segue só em memória\.', erro\)\);/);
  assert.match(municipios, /console\.error\(comCodigoDoErro\('Aviso: não foi possível preparar a lista de municípios agora\. Ela será tentada de novo quando for pedida\.', erro\)\)/);
  const servidor = await readFile(path.join(RAIZ, 'src', 'app', 'server.js'), 'utf8');
  assert.match(servidor, /import \{ comCodigoDoErro \} from '\.\/registro-seguro\.js';/);
  for (const fixo of [
    'Erro interno ao processar um pedido. Os detalhes não são registrados.',
    'Erro no servidor local. Os detalhes não são registrados.',
    '[dados manuais] falha ao iniciar. Os detalhes não são registrados.',
  ]) assert.ok(servidor.includes(`comCodigoDoErro('${fixo}', erro)`), fixo);
  assert.ok(servidor.includes("console.warn('[dados manuais] AVISO: o arquivo de dados exigiu atenção ao iniciar"));
  assert.ok(servidor.includes("console.error('[dados manuais] BLOQUEADO: a conferência manual ficou bloqueada e nada foi sobrescrito."));
});

test('o que a pessoa ve nao mudou: resposta 500, motivo do item do lote, avisos e motivo dos dados manuais e do contador', async () => {
  const servidor = await readFile(path.join(RAIZ, 'src', 'app', 'server.js'), 'utf8');
  assert.match(servidor, /return responderJson\(res, 500, \{ erro: 'Erro interno ao processar a consulta\.' \}\);/);
  assert.match(servidor, /A porta \$\{PORTA\} já está em uso\. Feche o outro processo ou use outra porta/);
  const lote = await readFile(path.join(RAIZ, 'src', 'app', 'lote.js'), 'utf8');
  assert.match(lote, /item\.erro = erro\?\.message \?\? String\(erro\);/);
  const manual = await readFile(path.join(RAIZ, 'src', 'app', 'manual-armazenamento.js'), 'utf8');
  assert.match(manual, /motivo: motivoDoBloqueio,/, 'o motivo do bloqueio continua indo para a tela');
  assert.match(manual, /O arquivo de dados estava inválido/, 'o aviso da restauração continua indo para a tela');
});
