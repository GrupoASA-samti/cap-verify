// Testes do contador mensal de consultas ao Google (limite 300, horario do Pacifico, persistente, falha fechado).
// Pastas temporarias; nenhuma rede; nenhuma chamada ao Google.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, readdir, mkdir } from 'node:fs/promises';
import * as fsPromises from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  criarContador, ErroDeContador, mesDoPacifico, inicioDoProximoMes, calcularHash, validarConteudo,
  LIMITE_MENSAL, FUSO, NOME_DO_ARQUIVO, NOME_DA_PASTA_DE_COPIAS, DESCRICAO_DA_VERIFICACAO,
} from '../../src/app/rotas-contador.js';

const pastas = [];
afterEach(async () => { for (const p of pastas.splice(0)) await rm(p, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
const novaPasta = async () => { const p = await mkdtemp(path.join(tmpdir(), 'contador-teste-')); pastas.push(p); return p; };
const instantaneo = async () => {};

/** Contador com relogio controlavel: relogio.t = '2026-11-09T12:00:00Z' */
async function criar({ inicio = '2026-11-09T12:00:00Z', ...extra } = {}) {
  const pasta = extra.pasta ?? (await novaPasta());
  const relogio = { t: new Date(inicio) };
  const contador = criarContador({ pasta, agora: () => relogio.t, esperar: instantaneo, ...extra });
  return { pasta, relogio, contador };
}
const arquivoDe = (pasta) => path.join(pasta, NOME_DO_ARQUIVO);
const lerJson = async (pasta) => JSON.parse(await readFile(arquivoDe(pasta), 'utf8'));
const erroDe = (p) => p.then(() => null, (e) => e);
const copiasDe = async (pasta) => (await readdir(path.join(pasta, NOME_DA_PASTA_DE_COPIAS)).catch(() => [])).sort();

/** Reescreve o arquivo como "adulteracao coerente" (hash recalculado) ou nao. */
async function editar(pasta, funcao, { recalcular = false } = {}) {
  const d = await lerJson(pasta);
  funcao(d);
  if (recalcular) d.verificacao.valor = calcularHash(d);
  await writeFile(arquivoDe(pasta), JSON.stringify(d, null, 1));
}

// ------------------------------------------------------------- fuso do Pacifico
test('mes do Pacifico: virada exata (horario padrao e horario de verao)', () => {
  assert.equal(mesDoPacifico(new Date('2026-12-01T07:59:59Z')), '2026-11', 'PST: 00:00 de 1/12 = 08:00Z');
  assert.equal(mesDoPacifico(new Date('2026-12-01T08:00:00Z')), '2026-12');
  assert.equal(mesDoPacifico(new Date('2026-04-01T06:59:59Z')), '2026-03', 'PDT: 00:00 de 1/4 = 07:00Z');
  assert.equal(mesDoPacifico(new Date('2026-04-01T07:00:00Z')), '2026-04');
  assert.equal(mesDoPacifico(new Date('2026-11-01T06:59:59Z')), '2026-10', 'dia em que o horario de verao termina');
  assert.equal(mesDoPacifico(new Date('2026-11-01T07:00:00Z')), '2026-11');
  assert.equal(mesDoPacifico(new Date('2027-01-01T07:59:59Z')), '2026-12', 'virada de ano');
  assert.equal(mesDoPacifico(new Date('2027-01-01T08:00:00Z')), '2027-01');
  // Em horario de Brasilia (UTC-3) o dia 30/11 as 23h ja e dia 1/12 as 00h no Brasil, mas ainda e novembro no Pacifico.
  assert.equal(mesDoPacifico(new Date('2026-12-01T03:00:00Z')), '2026-11');
});

test('inicio do proximo mes no Pacifico (quando o bloqueio termina)', () => {
  assert.equal(inicioDoProximoMes(new Date('2026-11-09T12:00:00Z')).toISOString(), '2026-12-01T08:00:00.000Z');
  assert.equal(inicioDoProximoMes(new Date('2026-10-15T00:00:00Z')).toISOString(), '2026-11-01T07:00:00.000Z');
  assert.equal(inicioDoProximoMes(new Date('2026-03-31T10:00:00Z')).toISOString(), '2026-04-01T07:00:00.000Z');
  assert.equal(inicioDoProximoMes(new Date('2026-12-31T23:00:00Z')).toISOString(), '2027-01-01T08:00:00.000Z');
  assert.equal(inicioDoProximoMes(new Date('2026-12-01T08:00:00Z')).toISOString(), '2027-01-01T08:00:00.000Z', 'no exato inicio do mes');
});

// ---------------------------------------------------------- configuracao inicial
test('constantes: limite de 300 por mes, fuso do Pacifico', () => {
  assert.equal(LIMITE_MENSAL, 300);
  assert.equal(FUSO, 'America/Los_Angeles');
});

test('inicializar cria o contador em zero, uma unica vez, e depois diz que ja existe', async () => {
  const { pasta, contador } = await criar();
  assert.equal(await contador.inicializar(), 'criado');
  const d = await lerJson(pasta);
  assert.equal(d.contagem, 0);
  assert.equal(d.mes, '2026-11');
  assert.equal(d.fuso, 'America/Los_Angeles');
  assert.equal(d.verificacao.descricao, DESCRICAO_DA_VERIFICACAO);
  assert.match(d.verificacao.descricao, /Não protege contra adulteração/);
  assert.equal(await contador.inicializar(), 'ja-existe');
  assert.equal((await lerJson(pasta)).contagem, 0);
});

test('o arquivo guarda SO numeros: nenhum municipio, codigo, distancia, coordenada ou chave', async () => {
  const { pasta, contador } = await criar();
  await contador.inicializar();
  await contador.reservar();
  const texto = await readFile(arquivoDe(pasta), 'utf8');
  assert.deepEqual(Object.keys(JSON.parse(texto)).sort(), ['atualizadoEm', 'contagem', 'criadoEm', 'formato', 'fuso', 'historicoMensal', 'mes', 'verificacao']);
  assert.doesNotMatch(texto, /municip|codigo|distancia|latitude|longitude|chave|google|AIza|km/i);
});

test('inicializar nao sobrescreve arquivo invalido; restaura de copia valida se o principal sumiu', async () => {
  const { pasta, contador } = await criar();
  await contador.inicializar();
  await contador.reservar();
  await writeFile(arquivoDe(pasta), '{ corrompido');
  const e = await erroDe(contador.inicializar());
  assert.ok(e instanceof ErroDeContador);
  assert.equal(e.codigo, 'INVALIDO');
  assert.equal(await readFile(arquivoDe(pasta), 'utf8'), '{ corrompido', 'nada foi alterado');
  await rm(arquivoDe(pasta));
  assert.equal(await contador.inicializar(), 'restaurado', 'havia copia valida: nao cria em zero');
  assert.equal((await lerJson(pasta)).contagem, 1);
});

// ------------------------------------------------------------------ reservas
test('cada reserva conta e persiste: um novo contador (servidor reiniciado) continua de onde parou', async () => {
  const { pasta, contador, relogio } = await criar();
  await contador.inicializar();
  for (let i = 1; i <= 5; i++) assert.equal((await contador.reservar()).contagem, i);
  const outro = criarContador({ pasta, agora: () => relogio.t, esperar: instantaneo });
  const e = await outro.estado();
  assert.equal(e.situacao, 'ok');
  assert.equal(e.contagem, 5);
  assert.equal(e.restantes, 295);
  assert.equal((await outro.reservar()).contagem, 6);
  assert.equal((await lerJson(pasta)).contagem, 6);
});

test('limite de 300: a 300a e liberada, a 301a e bloqueada (e nada muda); o aviso diz quando volta', async () => {
  const { pasta, contador } = await criar();
  await contador.inicializar();
  await editar(pasta, (d) => { d.contagem = 299; }, { recalcular: true });
  const r = await contador.reservar();
  assert.equal(r.contagem, 300);
  assert.equal(r.restantes, 0);
  const e = await erroDe(contador.reservar());
  assert.equal(e.codigo, 'LIMITE');
  assert.match(e.message, /300 consultas/);
  assert.match(e.message, /2026-12-01T08:00:00\.000Z/);
  assert.equal((await lerJson(pasta)).contagem, 300, 'a recusa nao conta');
  assert.equal((await contador.estado()).restantes, 0);
});

test('reservar varias de uma vez: so passa se couber inteira (lote maior que o saldo e recusado por inteiro)', async () => {
  const { pasta, contador } = await criar();
  await contador.inicializar();
  await editar(pasta, (d) => { d.contagem = 290; }, { recalcular: true });
  const e = await erroDe(contador.reservar(11));
  assert.equal(e.codigo, 'LIMITE');
  assert.equal((await lerJson(pasta)).contagem, 290, 'nada foi reservado');
  assert.equal((await contador.reservar(10)).contagem, 300);
  for (const ruim of [0, -1, 1.5, '3', null]) assert.equal((await erroDe(contador.reservar(ruim))).codigo, 'INVALIDO');
});

test('chamadas simultaneas: com 2 vagas, 5 tentativas em paralelo deixam passar so 2', async () => {
  const { pasta, contador } = await criar({ limite: 3 });
  await contador.inicializar();
  await contador.reservar();
  const r = await Promise.allSettled(Array.from({ length: 5 }, () => contador.reservar()));
  assert.equal(r.filter((x) => x.status === 'fulfilled').length, 2);
  assert.ok(r.filter((x) => x.status === 'rejected').every((x) => x.reason.codigo === 'LIMITE'));
  assert.equal((await lerJson(pasta)).contagem, 3);
});

// ------------------------------------------------------------- virada de mes
test('virada de mes no Pacifico: 300 em outubro bloqueiam ate 1/11 00:00 PDT (07:00Z); depois comeca em zero e guarda o historico', async () => {
  const { pasta, contador, relogio } = await criar({ inicio: '2026-10-20T12:00:00Z' });
  await contador.inicializar();
  await editar(pasta, (d) => { d.contagem = 300; }, { recalcular: true });
  relogio.t = new Date('2026-11-01T06:59:59Z'); // ainda outubro no Pacifico (e ja 1/11 03:59 em Brasilia)
  assert.equal((await erroDe(contador.reservar())).codigo, 'LIMITE');
  assert.equal((await contador.estado()).mes, '2026-10');
  relogio.t = new Date('2026-11-01T07:00:00Z');
  const r = await contador.reservar();
  assert.equal(r.mes, '2026-11');
  assert.equal(r.contagem, 1);
  const d = await lerJson(pasta);
  assert.deepEqual(d.historicoMensal, { '2026-10': 300 });
  assert.equal(d.contagem, 1);
});

test('estado() mostra o mes novo sem gravar nada (so reservar grava)', async () => {
  const { pasta, contador, relogio } = await criar({ inicio: '2026-10-20T12:00:00Z' });
  await contador.inicializar();
  await editar(pasta, (d) => { d.contagem = 123; }, { recalcular: true });
  relogio.t = new Date('2026-11-05T12:00:00Z');
  const antes = await readFile(arquivoDe(pasta), 'utf8');
  const e = await contador.estado();
  assert.equal(e.mes, '2026-11');
  assert.equal(e.contagem, 0);
  assert.equal(await readFile(arquivoDe(pasta), 'utf8'), antes);
});

test('mes do arquivo depois do mes atual (relogio errado): bloqueia, nunca zera', async () => {
  const { pasta, contador } = await criar();
  await contador.inicializar();
  await editar(pasta, (d) => { d.mes = '2999-01'; }, { recalcular: true });
  const e = await erroDe(contador.reservar());
  assert.equal(e.codigo, 'MES_FUTURO');
  assert.equal((await contador.estado()).situacao, 'bloqueado');
});

// ------------------------------------------- depois de ativado: falha fechado
test('contador AUSENTE e sem copia: bloqueia e NAO cria o arquivo em zero', async () => {
  const { pasta, contador } = await criar();
  const e = await erroDe(contador.reservar());
  assert.equal(e.codigo, 'NAO_INICIALIZADO');
  assert.deepEqual(await readdir(pasta), [], 'nada foi criado');
  assert.equal((await contador.estado()).situacao, 'nao-inicializado');
});

test('contador INVALIDO e sem copia: bloqueia e deixa o arquivo exatamente como estava', async () => {
  const { pasta, contador } = await criar();
  await mkdir(pasta, { recursive: true });
  await writeFile(arquivoDe(pasta), '{ "formato": 1, "contagem": 3 }');
  const e = await erroDe(contador.reservar());
  assert.equal(e.codigo, 'INVALIDO');
  assert.equal(await readFile(arquivoDe(pasta), 'utf8'), '{ "formato": 1, "contagem": 3 }');
  assert.deepEqual(await readdir(pasta), [path.basename(arquivoDe(pasta))], 'sem quarentena nem arquivo novo');
  assert.equal((await contador.estado()).situacao, 'bloqueado');
});

test('contador invalido COM copia valida: restaura (quarentena do ruim) e segue contando do valor da copia', async () => {
  const { pasta, contador } = await criar();
  await contador.inicializar();
  for (let i = 0; i < 7; i++) await contador.reservar();
  await writeFile(arquivoDe(pasta), 'lixo');
  const r = await contador.reservar();
  assert.equal(r.contagem, 8);
  assert.match(r.avisos.join(' '), /restaurado da copia/);
  assert.ok((await readdir(pasta)).some((n) => n.includes('.corrompido-')), 'o arquivo ruim foi guardado, nao apagado');
});

test('contador AUSENTE com copia valida: restaura (nao zera)', async () => {
  const { pasta, contador } = await criar();
  await contador.inicializar();
  for (let i = 0; i < 4; i++) await contador.reservar();
  await rm(arquivoDe(pasta));
  const r = await contador.reservar();
  assert.equal(r.contagem, 5);
  assert.match(r.avisos.join(' '), /nao existia/);
});

test('principal voltou no tempo (edicao coerente com hash refeito): vale o MAIOR uso conhecido, da copia', async () => {
  const { pasta, contador } = await criar();
  await contador.inicializar();
  for (let i = 0; i < 10; i++) await contador.reservar();
  await editar(pasta, (d) => { d.contagem = 1; }, { recalcular: true });
  const r = await contador.reservar();
  assert.equal(r.contagem, 11, 'a copia (10) vence o principal adulterado (1)');
  assert.match(r.avisos.join(' '), /atras de uma copia/);
});

test('edicao sem refazer o hash e detectada; o hash NAO protege contra adulteracao (so corrupcao acidental)', async () => {
  const { pasta, contador } = await criar();
  await contador.inicializar();
  await contador.reservar();
  const d = await lerJson(pasta);
  d.contagem = 0;
  assert.match(validarConteudo(d), /hash/);
  d.verificacao.valor = calcularHash(d);
  assert.equal(validarConteudo(d), null, 'com o hash refeito passa: e verificacao de corrupcao acidental, nao de adulteracao');
});

test('validarConteudo recusa formatos, tipos, meses e campos desconhecidos', () => {
  const base = { formato: 1, fuso: FUSO, mes: '2026-11', contagem: 1, historicoMensal: {}, criadoEm: '2026-11-09T12:00:00.000Z', atualizadoEm: '2026-11-09T12:00:00.000Z' };
  const ok = { ...base, verificacao: { algoritmo: 'sha256', valor: calcularHash(base) } };
  assert.equal(validarConteudo(ok), null);
  const ruins = [
    null, [], 'texto', { ...ok, formato: 2 }, { ...ok, fuso: 'America/Sao_Paulo' }, { ...ok, mes: '2026-13' }, { ...ok, mes: '26-11' },
    { ...ok, contagem: -1 }, { ...ok, contagem: 1.5 }, { ...ok, contagem: '1' }, { ...ok, historicoMensal: [] }, { ...ok, historicoMensal: { x: 1 } },
    { ...ok, criadoEm: 'ontem' }, { ...ok, extra: 1 }, { ...ok, verificacao: { algoritmo: 'md5', valor: 'x' } },
  ];
  for (const r of ruins) assert.notEqual(validarConteudo(r), null, JSON.stringify(r)?.slice(0, 60));
});

// ------------------------------------------------------------- falhas de disco
test('falha ao gravar (disco cheio): bloqueia a consulta (FALHA_DE_GRAVACAO), a contagem nao avanca e depois volta ao normal', async () => {
  let falhar = false;
  const operacoes = { writeFile: async (...a) => { if (falhar && String(a[0]).endsWith('.tmp')) { const e = new Error('cheio'); e.code = 'ENOSPC'; throw e; } return fsPromises.writeFile(...a); } };
  const { pasta, contador } = await criar({ operacoes });
  await contador.inicializar();
  await contador.reservar();
  falhar = true;
  const e = await erroDe(contador.reservar());
  assert.equal(e.codigo, 'FALHA_DE_GRAVACAO');
  assert.match(e.message, /Nenhuma consulta foi feita/);
  assert.equal((await lerJson(pasta)).contagem, 1);
  assert.deepEqual((await readdir(pasta)).filter((n) => n.endsWith('.tmp')), [], 'sem temporario esquecido');
  falhar = false;
  assert.equal((await contador.reservar()).contagem, 2);
});

test('EPERM passageiro ao renomear (Windows/antivirus): tenta de novo e consegue; persistente: bloqueia', async () => {
  let falhas = 2;
  const operacoes = { rename: async (...a) => { if (falhas-- > 0) { const e = new Error('ocupado'); e.code = 'EPERM'; throw e; } return fsPromises.rename(...a); } };
  const { pasta, contador } = await criar({ operacoes });
  assert.equal(await contador.inicializar(), 'criado');
  assert.equal((await lerJson(pasta)).contagem, 0);

  const sempre = { rename: async () => { const e = new Error('ocupado'); e.code = 'EPERM'; throw e; } };
  const p2 = await novaPasta();
  const { contador: c2 } = await criar({ pasta: p2, operacoes: sempre });
  assert.equal((await erroDe(c2.inicializar())).codigo, 'FALHA_DE_GRAVACAO');
});

test('falha ao criar a copia nao bloqueia (o principal ja foi gravado e conferido)', async () => {
  const operacoes = { mkdir: async (p, o) => { if (String(p).includes(NOME_DA_PASTA_DE_COPIAS)) throw new Error('sem permissao'); return fsPromises.mkdir(p, o); } };
  const { pasta, contador } = await criar({ operacoes });
  await contador.inicializar();
  assert.equal((await contador.reservar()).contagem, 1);
  assert.equal((await lerJson(pasta)).contagem, 1);
});

test('copias: uma por gravacao, mantendo so as 20 mais recentes', async () => {
  const { pasta, contador } = await criar();
  await contador.inicializar();
  for (let i = 0; i < 25; i++) await contador.reservar();
  assert.equal((await copiasDe(pasta)).length, 20);
});

test('o modulo nao fala com a rede nem com o Google e nao tem console.log', async () => {
  const fonte = await readFile(new URL('../../src/app/rotas-contador.js', import.meta.url), 'utf8');
  assert.doesNotMatch(fonte, /fetch\(|node:https?|node:net|googleapis|X-Goog|console\./);
});
