// Kit LGPD, Fase 4, decisao 2: aviso de arquivos em QUARENTENA com MAIS de 90 dias. So informativo.
// Tudo em pastas temporarias com arquivos ficticios: a pasta real dados/ nunca e lida nem alterada.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile, readFile, readdir, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { listarQuarentena, dataDaQuarentenaPeloNome, PRAZO_DE_AVISO_DA_QUARENTENA_EM_DIAS } from '../../src/app/quarentena.js';
import { criarArmazenamento } from '../../src/app/manual-armazenamento.js';
import { criarContador } from '../../src/app/rotas-contador.js';
import { validarEntrada } from '../../src/app/manual-modelo.js';
import { abrirPagina, textoVisivel, normalizar } from './suporte-dom.js';

const DIA = 24 * 60 * 60 * 1000;
const AGORA = new Date('2026-12-01T12:00:00.000Z');
const SEGREDO = 'CONTEUDO-FICTICIO-QUE-NAO-PODE-SER-LIDO';
const pastas = [];
after(async () => { for (const p of pastas) await rm(p, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
const novaPasta = async () => { const p = await mkdtemp(path.join(tmpdir(), 'quarentena-teste-')); pastas.push(p); return p; };

/** Nome igual ao que manual-armazenamento.js gera (UTC, com milissegundos). */
const nomeDasConferencias = (data) => {
  const d = new Date(data);
  const dois = (n) => String(n).padStart(2, '0');
  return `transferegov-manual.corrompido-${d.getUTCFullYear()}${dois(d.getUTCMonth() + 1)}${dois(d.getUTCDate())}-${dois(d.getUTCHours())}${dois(d.getUTCMinutes())}${dois(d.getUTCSeconds())}-${String(d.getUTCMilliseconds()).padStart(3, '0')}.json`;
};
/** Nome igual ao que rotas-contador.js gera (Date.now()). */
const nomeDoContador = (data) => `rotas-google-contador.corrompido-${new Date(data).getTime()}.json`;
const antesDeAgora = (ms) => new Date(AGORA.getTime() - ms);

async function pastaFicticia() {
  const pasta = await novaPasta();
  const arquivos = {
    [nomeDasConferencias(antesDeAgora(1 * DIA))]: 'recente',
    [nomeDasConferencias(antesDeAgora(90 * DIA))]: 'exatamente 90 dias',
    [nomeDasConferencias(antesDeAgora(90 * DIA + 1000))]: '90 dias e 1 segundo',
    [nomeDasConferencias(antesDeAgora(200 * DIA))]: '200 dias',
    [nomeDoContador(antesDeAgora(90 * DIA))]: 'contador, exatamente 90 dias',
    [nomeDoContador(antesDeAgora(91 * DIA))]: 'contador, 91 dias',
    // Nao sao quarentena (ou tem nome invalido): ficam de fora.
    'transferegov-manual.json': 'arquivo principal',
    'rotas-google-contador.json': 'contador principal',
    'transferegov-manual.corrompido-20261399-120000-000.json': 'data impossivel',
    'rotas-google-contador.corrompido-abc.json': 'nome sem data',
    'outro.corrompido-20261101-120000-000.json': 'outro arquivo',
  };
  for (const nome of Object.keys(arquivos)) await writeFile(path.join(pasta, nome), `${SEGREDO} ${arquivos[nome]}`);
  await mkdir(path.join(pasta, 'copias'));
  await writeFile(path.join(pasta, 'copias', nomeDasConferencias(antesDeAgora(300 * DIA))), SEGREDO); // so a raiz conta
  await mkdir(path.join(pasta, nomeDasConferencias(antesDeAgora(400 * DIA)))); // pasta com nome de quarentena: fora
  return pasta;
}

test('prazo do aviso: 90 dias', () => {
  assert.equal(PRAZO_DE_AVISO_DA_QUARENTENA_EM_DIAS, 90);
});

test('marca só os arquivos com MAIS de 90 dias; exatamente 90 dias ainda está no prazo', async () => {
  const r = await listarQuarentena(await pastaFicticia(), { agora: AGORA });
  assert.equal(r.prazoEmDias, 90);
  assert.equal(r.total, 6);
  assert.equal(r.antigos, 3);
  const marca = Object.fromEntries(r.arquivos.map((a) => [a.nome, a]));
  assert.equal(marca[nomeDasConferencias(antesDeAgora(1 * DIA))].antigo, false, 'recente');
  assert.equal(marca[nomeDasConferencias(antesDeAgora(90 * DIA))].antigo, false, 'exatamente 90 dias');
  assert.equal(marca[nomeDasConferencias(antesDeAgora(90 * DIA + 1000))].antigo, true, '90 dias e 1 segundo');
  assert.equal(marca[nomeDasConferencias(antesDeAgora(200 * DIA))].antigo, true, '200 dias');
  assert.equal(marca[nomeDoContador(antesDeAgora(90 * DIA))].antigo, false, 'contador, exatamente 90 dias');
  assert.equal(marca[nomeDoContador(antesDeAgora(91 * DIA))].antigo, true, 'contador, 91 dias');
  assert.equal(marca[nomeDoContador(antesDeAgora(91 * DIA))].origem, 'contador');
  assert.equal(marca[nomeDasConferencias(antesDeAgora(200 * DIA))].origem, 'conferencias');
  assert.equal(marca[nomeDasConferencias(antesDeAgora(200 * DIA))].quarentenaEm, antesDeAgora(200 * DIA).toISOString());
  assert.deepEqual(r.arquivos.map((a) => a.idadeEmDias), [200, 91, 90, 90, 90, 1], 'do mais antigo para o mais recente');
});

test('só metadados (nome, origem, data, idade, marcação): nada do conteúdo', async () => {
  const r = await listarQuarentena(await pastaFicticia(), { agora: AGORA });
  for (const a of r.arquivos) assert.deepEqual(Object.keys(a).sort(), ['antigo', 'idadeEmDias', 'nome', 'origem', 'quarentenaEm']);
  assert.doesNotMatch(JSON.stringify(r), new RegExp(SEGREDO));
});

test('a data vem do NOME (a da quarentena), não da data do arquivo; nomes inválidos são ignorados', () => {
  assert.deepEqual(dataDaQuarentenaPeloNome('transferegov-manual.corrompido-20260901-120000-000.json'), { origem: 'conferencias', data: new Date('2026-09-01T12:00:00.000Z') });
  assert.deepEqual(dataDaQuarentenaPeloNome('rotas-google-contador.corrompido-1764590400000.json'), { origem: 'contador', data: new Date(1764590400000) });
  for (const ruim of ['transferegov-manual.json', 'transferegov-manual.corrompido-20260230-120000-000.json', 'transferegov-manual.corrompido-20260901-250000-000.json',
    'rotas-google-contador.corrompido-123.json', 'x/transferegov-manual.corrompido-20260901-120000-000.json', 'transferegov-manual.corrompido-20260901-120000-000.json.bak']) {
    assert.equal(dataDaQuarentenaPeloNome(ruim), null, ruim);
  }
});

test('listar não altera nada: mesmos arquivos, mesmo conteúdo e mesmas datas', async () => {
  const pasta = await pastaFicticia();
  const foto = async () => {
    const saida = {};
    for (const nome of (await readdir(pasta)).sort()) {
      const caminho = path.join(pasta, nome);
      const info = await stat(caminho);
      saida[nome] = info.isFile() ? { conteudo: await readFile(caminho, 'utf8'), mtimeMs: info.mtimeMs } : 'pasta';
    }
    return saida;
  };
  const antes = await foto();
  await listarQuarentena(pasta, { agora: AGORA });
  await listarQuarentena(pasta, { agora: AGORA });
  assert.deepEqual(await foto(), antes);
});

test('pasta inexistente: lista vazia, sem erro e sem criar a pasta', async () => {
  const base = await novaPasta();
  assert.deepEqual(await listarQuarentena(path.join(base, 'nao-existe'), { agora: AGORA }), { prazoEmDias: 90, total: 0, antigos: 0, arquivos: [] });
  assert.deepEqual(await readdir(base), []);
});

test('reconhece a quarentena criada de verdade pelo aplicativo (conferências e contador), numa pasta temporária', async () => {
  const pasta = await novaPasta();
  // Conferencias: grava, estraga o arquivo principal e reabre: o armazenamento poe o ruim em quarentena e restaura a copia.
  const valor = validarEntrada({ situacao: 'conferido_sem_ocorrencia', fonteConsultada: 'Transferegov > Consulta', dataConferencia: '2026-11-06', responsavel: 'Pessoa Ficticia' }, { hojeIso: '2026-11-07' });
  assert.ok(valor.ok);
  await criarArmazenamento({ pasta, esperar: async () => {} }).salvar('2313302', valor.valor, 0);
  await writeFile(path.join(pasta, 'transferegov-manual.json'), '{ estragado');
  await criarArmazenamento({ pasta, esperar: async () => {} }).iniciar();
  // Contador do Google: inicializa, conta, estraga o principal e conta de novo: o ruim vai para a quarentena.
  const contador = criarContador({ pasta, esperar: async () => {} });
  await contador.inicializar();
  await contador.reservar();
  await writeFile(path.join(pasta, 'rotas-google-contador.json'), 'lixo');
  await contador.reservar();

  const r = await listarQuarentena(pasta);
  assert.deepEqual(r.arquivos.map((a) => a.origem).sort(), ['conferencias', 'contador']);
  assert.equal(r.antigos, 0, 'recém-criados: dentro do prazo');
  for (const a of r.arquivos) assert.ok(Math.abs(Date.now() - Date.parse(a.quarentenaEm)) < 60_000, `data da quarentena lida do nome: ${a.nome}`);
});

test('o código não abre, não move, não restaura nem apaga arquivos, e não há caminho para excluir', async () => {
  const fonte = await readFile(new URL('../../src/app/quarentena.js', import.meta.url), 'utf8');
  assert.match(fonte, /^import \{ readdir \} from 'node:fs\/promises';$/m, 'só readdir');
  assert.doesNotMatch(fonte.replace(/\/\*[\s\S]*?\*\//g, ''), /readFile|open\(|stat\(|rename|unlink|\brm\(|copyFile|writeFile/);

  const servidor = await readFile(new URL('../../src/app/server.js', import.meta.url), 'utf8');
  assert.match(servidor, /if \(url\.pathname === '\/api\/quarentena'\) \{\s*return responderJson\(res, 200, await listarQuarentena\(pastaDosDadosManuais\(\)\)\);/);
  assert.doesNotMatch(servidor, /DELETE/);

  const manual = await readFile(new URL('../../src/app/public/manual.js', import.meta.url), 'utf8');
  const aviso = /async function manualVerificarQuarentena\(\) \{[\s\S]*?\n\}/.exec(manual)?.[0] ?? '';
  assert.ok(aviso, 'aviso na tela');
  assert.match(aviso, /manualFetch\('\/api\/quarentena'\)/, 'só lê a lista (GET)');
  assert.doesNotMatch(aviso, /'button'|method:|DELETE|restaurar\(|apagar\(|excluir\(/, 'sem botão nem ação');
  assert.match(aviso, /não abre, não restaura e não apaga esses arquivos, e ainda não oferece exclusão/);
  assert.match(manual, /mostrarEstadoDoArmazenamento\(ok \? corpo : null\);\s*manualVerificarQuarentena\(\);/, 'verifica ao abrir');
  const html = await readFile(new URL('../../src/app/public/index.html', import.meta.url), 'utf8');
  assert.match(html, /<div id="quarentena-antiga" role="status" aria-live="polite"><\/div>/);
});

test('na tela, o nome do arquivo em quarentena só aparece na visualização detalhada', async () => {
  const quarentenaEm = '2026-01-01T12:00:00.000Z';
  const antigos = [
    { nome: 'transferegov-manual.corrompido-20260101-120000-000.json', origem: 'conferencias', quarentenaEm, idadeEmDias: 334, antigo: true },
    { nome: 'rotas-google-contador.corrompido-1767268800000.json', origem: 'contador', quarentenaEm, idadeEmDias: 334, antigo: true },
  ];
  const origens = ['conferências manuais', 'contador do Google'];
  const pagina = await abrirPagina({
    responder: (url) => (url === '/api/quarentena' ? { corpo: { prazoEmDias: 90, total: 2, antigos: 2, arquivos: antigos } } : undefined),
  });
  await pagina.executar('manualVerificarQuarentena()');

  const alvo = pagina.elemento('quarentena-antiga');
  const ver = (no, modo) => normalizar(textoVisivel(no, modo));
  const linhas = alvo.querySelectorAll('li');
  assert.equal(linhas.length, 2);
  const data = new Date(quarentenaEm).toLocaleDateString('pt-BR');
  antigos.forEach((a, i) => {
    assert.equal(ver(linhas[i], 'simplificada'), normalizar(`${origens[i]} — em quarentena desde ${data} (há 334 dias)`));
    assert.equal(ver(linhas[i], 'detalhada'), normalizar(`${a.nome} (${origens[i]}) — em quarentena desde ${data} (há 334 dias)`));
  });
  assert.doesNotMatch(ver(alvo, 'simplificada'), /\.json|corrompido/);
  assert.match(ver(alvo, 'simplificada'), /2 arquivo\(s\) em quarentena com mais de 90 dias/, 'o aviso continua visível');
  // Continua só informativo: sem botão, sem link e sem pedido além de GET.
  assert.equal(alvo.querySelectorAll('button').length, 0);
  assert.equal(alvo.querySelectorAll('a').length, 0);
  assert.ok(pagina.pedidos.every((p) => p.metodo === 'GET'));
});
