// Testes do servico de consulta temporaria de rotas (Google) com TUDO simulado: contador real em pasta temporaria,
// coordenadas de teste, e um "Google" falso. Nenhuma rede, nenhuma chave real, nenhuma chamada ao Google.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, readdir } from 'node:fs/promises';
import * as fsPromises from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { criarContador, NOME_DO_ARQUIVO } from '../../src/app/rotas-contador.js';
import {
  criarServicoRotasGoogle, ErroRotas, recursoLigado, COTA_DIARIA_DO_GOOGLE, COTA_POR_MINUTO_DO_GOOGLE, INTERVALO_MINIMO_ENTRE_CHAMADAS_EM_MS, MAXIMO_POR_LOTE,
} from '../../src/app/rotas-google.js';
import { extrairSedesECapitais } from '../../src/connectors/localidades-ibge/localidades.js';
import { montarZipDeLocalidades, CONTAGENS_DE_TESTE } from './suporte-localidades.js';
import { obterLocalidades } from '../../src/connectors/localidades-ibge/index.js';

const pastas = [];
afterEach(async () => { for (const p of pastas.splice(0)) await rm(p, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
const novaPasta = async () => { const p = await mkdtemp(path.join(tmpdir(), 'rotas-servico-')); pastas.push(p); return p; };
const instantaneo = async () => {};
const CHAVE_FALSA = 'CHAVE-FALSA-DE-TESTE-1234567890';

const LOCALIDADES = extrairSedesECapitais(montarZipDeLocalidades(), { contagens: CONTAGENS_DE_TESTE });
const MUNICIPIOS = {
  itens: [
    { codigoIbge: '2313302', nome: 'Tauá', uf: 'CE' },
    { codigoIbge: '2312908', nome: 'Sobral', uf: 'CE' },
    { codigoIbge: '5101837', nome: 'Boa Esperança do Norte', uf: 'MT' },
    { codigoIbge: '2304400', nome: 'Fortaleza', uf: 'CE' },
    { codigoIbge: '1234567', nome: 'Sem Ponto do IBGE', uf: 'CE' },
    { codigoIbge: '5300108', nome: 'Brasília', uf: 'DF' },
    { codigoIbge: '2605459', nome: 'Fernando de Noronha', uf: 'PE' },
  ],
};

/** Monta o servico. `google` e o "Google falso": registra as chamadas e devolve o que o teste mandar. */
async function criar({ ativo = true, chave = CHAVE_FALSA, inicializar = true, resposta, localidades = LOCALIDADES, limite, relogio = { t: new Date('2026-11-09T12:00:00Z') }, esperar = instantaneo, operacoes } = {}) {
  const pasta = await novaPasta();
  const contador = criarContador({ pasta, agora: () => relogio.t, esperar: instantaneo, ...(limite ? { limite } : {}), ...(operacoes ? { operacoes } : {}) });
  if (inicializar) await contador.inicializar();
  const chamadas = [];
  let emAndamento = 0;
  let maximoSimultaneo = 0;
  const google = async (p) => {
    emAndamento++;
    maximoSimultaneo = Math.max(maximoSimultaneo, emAndamento);
    // no instante da chamada, o contador JA deve estar gravado com esta tentativa:
    let contagemNoDisco = null;
    try { contagemNoDisco = JSON.parse(await readFile(path.join(pasta, NOME_DO_ARQUIVO), 'utf8')).contagem; } catch { /* sem arquivo */ }
    chamadas.push({ ...p, contagemNoDisco });
    await new Promise((r) => setImmediate(r));
    emAndamento--;
    return typeof resposta === 'function' ? resposta(p) : (resposta ?? { status: 'ok', distanciaMetros: 330_480 });
  };
  const servico = criarServicoRotasGoogle({
    configuracao: { ativo, chave },
    contador,
    obterLocalidades: typeof localidades === 'function' ? localidades : async () => localidades,
    calcularDistancia: google,
    obterMunicipios: async () => MUNICIPIOS,
    semPrefeitura: { 5300108: 'Brasília', 2605459: 'Fernando de Noronha' },
    agora: () => relogio.t,
    esperar,
  });
  return { servico, contador, pasta, chamadas, relogio, maximoSimultaneo: () => maximoSimultaneo };
}
const erroDe = (p) => p.then(() => null, (e) => e);
const contagemNoDisco = async (pasta) => JSON.parse(await readFile(path.join(pasta, NOME_DO_ARQUIVO), 'utf8')).contagem;

// --------------------------------------------------------------- constantes
test('constantes decididas pelo usuario: cota do Google 100/dia e 100/min do projeto; ritmo de 7,5 s por computador; lote de ate 30', () => {
  assert.equal(COTA_DIARIA_DO_GOOGLE, 100);
  assert.equal(COTA_POR_MINUTO_DO_GOOGLE, 100);
  assert.equal(INTERVALO_MINIMO_ENTRE_CHAMADAS_EM_MS, 7_500, 'intervalo por computador decidido pelo usuario');
  // Premissa: ate 10 instalacoes ativas por empresa no mesmo projeto. 8/min cada = 80/min, ate 80% da cota de 100/min.
  const porMinutoPorComputador = 60_000 / INTERVALO_MINIMO_ENTRE_CHAMADAS_EM_MS;
  assert.equal(porMinutoPorComputador, 8);
  assert.ok(10 * porMinutoPorComputador <= 0.8 * COTA_POR_MINUTO_DO_GOOGLE, '10 instalacoes ficam com margem sob a cota compartilhada por minuto');
  assert.equal(MAXIMO_POR_LOTE, 30);
});

test('recursoLigado: so o texto "sim" liga; qualquer outra coisa (vazio, "nao", "true", "1") deixa desligado', () => {
  assert.equal(recursoLigado('sim'), true);
  assert.equal(recursoLigado(' SIM '), true);
  for (const v of [undefined, null, '', 'nao', 'não', 'true', '1', 'yes', 'ligado', 'sim,nao']) assert.equal(recursoLigado(v), false, String(v));
});

// ------------------------------------------------------------ desligado (padrao)
test('DESLIGADO por padrao: consultar e verificarLote recusam (403), sem tocar no contador nem no Google', async () => {
  const { servico, pasta, chamadas } = await criar({ ativo: false, inicializar: false });
  const e = await erroDe(servico.consultar('2313302'));
  assert.ok(e instanceof ErroRotas);
  assert.equal(e.status, 403);
  assert.equal(e.codigo, 'DESLIGADO');
  assert.equal((await erroDe(servico.verificarLote(['2313302']))).status, 403);
  assert.equal(chamadas.length, 0);
  assert.deepEqual(await readdir(pasta), [], 'nada foi criado no disco');
  const estado = await servico.estado();
  assert.equal(estado.situacao, 'desligado');
  assert.equal(estado.ativo, false);
  assert.equal(estado.contador.situacao, 'nao-inicializado');
});

test('ativo mas sem chave: recusa (503) e nao conta', async () => {
  for (const chave of [null, '', 'curta']) {
    const { servico, pasta, chamadas } = await criar({ chave });
    const e = await erroDe(servico.consultar('2313302'));
    assert.equal(e.codigo, 'SEM_CHAVE');
    assert.equal(chamadas.length, 0);
    assert.equal(await contagemNoDisco(pasta), 0);
    assert.equal((await servico.estado()).situacao, 'sem-chave');
  }
});

// ------------------------------------------------------------------- sucesso
test('consulta ok: usa os pontos do IBGE por codigo, CONTA ANTES de chamar, e devolve so o necessario', async () => {
  const { servico, chamadas, pasta } = await criar();
  const r = await servico.consultar('2313302');
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].contagemNoDisco, 1, 'a tentativa ja estava gravada quando o Google foi chamado');
  assert.equal(chamadas[0].chave, CHAVE_FALSA);
  assert.deepEqual([chamadas[0].origem.latitude, chamadas[0].origem.longitude], [-6.001725, -40.294825]);
  assert.equal(chamadas[0].destino.codigoIbge, '2304400', 'destino = capital do CE (Fortaleza)');
  assert.equal(r.status, 'ok');
  assert.equal(r.distanciaKm, 330.5);
  assert.equal(r.codigoIbge, '2313302');
  assert.deepEqual(r.municipio, { nome: 'Tauá', uf: 'CE' });
  assert.deepEqual(r.capital, { codigoIbge: '2304400', nome: 'Fortaleza', uf: 'CE' });
  assert.equal(r.provedor, 'Google Maps (Routes API)');
  assert.match(r.criterio, /sem trânsito em tempo real/);
  assert.match(r.referencia, /Google Maps/);
  assert.match(r.pontos.fonte, /Localidades do Brasil 2022/);
  assert.match(r.pontos.observacao, /não necessariamente o endereço da prefeitura/);
  assert.ok(!Number.isNaN(Date.parse(r.consultadoEm)));
  assert.deepEqual(r.consumo, { contagem: 1, restantes: 299, limite: 300 });
  assert.equal(r.contabilizada, true);
  assert.equal(JSON.stringify(r).includes(CHAVE_FALSA), false, 'a chave nunca sai');
  assert.equal(await contagemNoDisco(pasta), 1);
});

test('a distancia e arredondada para 0,1 km so na exibicao', async () => {
  const { servico } = await criar({ resposta: { status: 'ok', distanciaMetros: 330_449 } });
  assert.equal((await servico.consultar('2313302')).distanciaKm, 330.4);
  const { servico: s2 } = await criar({ resposta: { status: 'ok', distanciaMetros: 330_451 } });
  assert.equal((await s2.consultar('2313302')).distanciaKm, 330.5);
});

test('SEM CACHE: consultar o mesmo municipio duas vezes chama o Google duas vezes e conta duas vezes', async () => {
  const { servico, chamadas, pasta } = await criar();
  await servico.consultar('2313302');
  await servico.consultar('2313302');
  assert.equal(chamadas.length, 2);
  assert.equal(await contagemNoDisco(pasta), 2);
});

test('TODA tentativa conta: erro do Google, rede, cota e excecao inesperada tambem (e sem repeticao automatica)', async () => {
  for (const [descricao, resposta] of [
    ['rede', { status: 'indisponivel', codigo: 'REDE', motivo: 'rede', chamadaFeita: true }],
    ['cota', { status: 'indisponivel', codigo: 'COTA', motivo: 'cota', chamadaFeita: true }],
    ['sem rota', { status: 'indisponivel', codigo: 'SEM_ROTA', motivo: 'sem rota', chamadaFeita: true }],
    ['excecao', () => { throw new Error(`erro com ${CHAVE_FALSA}`); }],
  ]) {
    const { servico, chamadas, pasta } = await criar({ resposta });
    const r = await servico.consultar('2313302');
    assert.equal(r.status, 'indisponivel', descricao);
    assert.equal(r.contabilizada, true, descricao);
    assert.equal(chamadas.length, 1, `${descricao}: uma chamada so`);
    assert.equal(await contagemNoDisco(pasta), 1, descricao);
    assert.equal(r.distanciaKm, undefined);
    assert.equal(JSON.stringify(r).includes(CHAVE_FALSA), false, descricao);
  }
});

test('resultado menor que a linha reta entre os pontos do IBGE e recusado (implausivel), mas a tentativa conta', async () => {
  const { servico, pasta } = await criar({ resposta: { status: 'ok', distanciaMetros: 50_000 } });
  const r = await servico.consultar('2313302');
  assert.equal(r.status, 'indisponivel');
  assert.equal(r.codigo, 'RESULTADO_IMPLAUSIVEL');
  assert.equal(r.distanciaKm, undefined);
  assert.equal(await contagemNoDisco(pasta), 1);
});

// ------------------------------------------------ sem chamada ao Google, sem contar
test('o municipio que e a propria capital: "nao se aplica", sem contar e sem chamar', async () => {
  const { servico, chamadas, pasta } = await criar();
  const r = await servico.consultar('2304400');
  assert.equal(r.status, 'nao_se_aplica');
  assert.equal(r.distanciaKm, undefined);
  assert.match(r.motivo, /própria capital/);
  assert.equal(r.contabilizada, false);
  assert.equal(chamadas.length, 0);
  assert.equal(await contagemNoDisco(pasta), 0);
});

test('sem ponto seguro do IBGE (sede ausente, UF diferente, capital ausente, IBGE fora do ar): indisponivel, sem contar e sem chamar', async () => {
  const casos = [
    ['sede ausente', LOCALIDADES, '1234567'],
    ['uf divergente', { ...LOCALIDADES, sedes: { ...LOCALIDADES.sedes, 2313302: { ...LOCALIDADES.sedes['2313302'], uf: 'PI' } } }, '2313302'],
    ['capital ausente', { ...LOCALIDADES, capitais: {} }, '2313302'],
    ['capital com outro codigo', { ...LOCALIDADES, capitais: { ...LOCALIDADES.capitais, CE: { ...LOCALIDADES.capitais.CE, codigoIbge: '2300000' } } }, '2313302'],
    ['ibge fora do ar', async () => { throw new Error('IBGE fora do ar'); }, '2313302'],
  ];
  for (const [descricao, localidades, codigo] of casos) {
    const { servico, chamadas, pasta } = await criar({ localidades });
    const r = await servico.consultar(codigo);
    assert.equal(r.status, 'indisponivel', descricao);
    assert.equal(r.codigo, 'SEM_COORDENADAS', descricao);
    assert.equal(r.contabilizada, false, descricao);
    assert.equal(chamadas.length, 0, descricao);
    assert.equal(await contagemNoDisco(pasta), 0, descricao);
    assert.equal(r.distanciaKm, undefined);
  }
});

test('com a tabela do programa: código conhecido usa a coordenada dele; código ausente não chama o Google nem a rede', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = () => assert.fail('nao pode chamar a rede');
  try {
    const { servico, chamadas, pasta } = await criar({ localidades: obterLocalidades });
    const ausente = await servico.consultar('1234567');
    assert.equal(ausente.status, 'indisponivel');
    assert.equal(ausente.codigo, 'SEM_COORDENADAS');
    assert.match(ausente.motivo, /não tem coordenada na tabela do IBGE/);
    assert.equal(chamadas.length, 0);
    assert.equal(await contagemNoDisco(pasta), 0);

    assert.equal((await servico.consultar('2313302')).status, 'ok');
    assert.equal(chamadas.length, 1);
    assert.equal(chamadas[0].origem.latitude, -6.001725);
    assert.equal(chamadas[0].destino.codigoIbge, '2304400');
    assert.equal(await contagemNoDisco(pasta), 1);
  } finally {
    globalThis.fetch = original;
  }
});

test('entradas invalidas: codigo mal formado (400), inexistente (404), Brasilia e Noronha (400)', async () => {
  const { servico, chamadas } = await criar();
  for (const c of ['abc', '123', '23133021', '', null, undefined, 2313302, '../x']) assert.equal((await erroDe(servico.consultar(c))).status, 400, String(c));
  assert.equal((await erroDe(servico.consultar('9999999'))).status, 404);
  assert.equal((await erroDe(servico.consultar('5300108'))).status, 400);
  assert.equal((await erroDe(servico.consultar('2605459'))).status, 400);
  assert.equal(chamadas.length, 0);
});

// ------------------------------------------------------------ limite mensal
test('limite mensal: com 300 usadas, a consulta e recusada (429) ANTES de chamar o Google e nada muda', async () => {
  const { servico, contador, chamadas, pasta } = await criar();
  const d = JSON.parse(await readFile(path.join(pasta, NOME_DO_ARQUIVO), 'utf8'));
  d.contagem = 300;
  const { calcularHash } = await import('../../src/app/rotas-contador.js');
  d.verificacao.valor = calcularHash(d);
  await writeFile(path.join(pasta, NOME_DO_ARQUIVO), JSON.stringify(d));
  const e = await erroDe(servico.consultar('2313302'));
  assert.equal(e.status, 429);
  assert.equal(e.codigo, 'CONTADOR_LIMITE');
  assert.equal(chamadas.length, 0);
  assert.equal(await contagemNoDisco(pasta), 300);
  assert.equal((await servico.estado()).situacao, 'limite-atingido');
  assert.equal((await contador.estado()).restantes, 0);
});

test('a 300a tentativa passa e a 301a e recusada (limite pequeno so para o teste: 3)', async () => {
  const { servico, chamadas } = await criar({ limite: 3 });
  for (let i = 0; i < 3; i++) assert.equal((await servico.consultar('2313302')).status, 'ok');
  const e = await erroDe(servico.consultar('2313302'));
  assert.equal(e.codigo, 'CONTADOR_LIMITE');
  assert.equal(chamadas.length, 3);
});

test('depois de ativado: contador AUSENTE, INVALIDO ou com falha de gravacao BLOQUEIA (503) e nao chama o Google', async () => {
  // ausente e sem copia
  const a = await criar({ inicializar: false });
  const e1 = await erroDe(a.servico.consultar('2313302'));
  assert.equal(e1.status, 503);
  assert.equal(e1.codigo, 'CONTADOR_NAO_INICIALIZADO');
  assert.equal(a.chamadas.length, 0);
  assert.deepEqual(await readdir(a.pasta), [], 'nao criou o contador em zero');
  assert.equal((await a.servico.estado()).situacao, 'bloqueado');
  // invalido e sem copia
  const b = await criar({ inicializar: false });
  await writeFile(path.join(b.pasta, NOME_DO_ARQUIVO), 'lixo');
  const e2 = await erroDe(b.servico.consultar('2313302'));
  assert.equal(e2.codigo, 'CONTADOR_INVALIDO');
  assert.equal(b.chamadas.length, 0);
  assert.equal(await readFile(path.join(b.pasta, NOME_DO_ARQUIVO), 'utf8'), 'lixo');
  // disco cheio ao gravar
  const disco = { falhar: false };
  const c = await criar({ operacoes: { writeFile: async (...x) => { if (String(x[0]).endsWith('.tmp') && disco.falhar) { const e = new Error('cheio'); e.code = 'ENOSPC'; throw e; } return fsPromises.writeFile(...x); } } });
  disco.falhar = true;
  const e3 = await erroDe(c.servico.consultar('2313302'));
  assert.equal(e3.codigo, 'CONTADOR_FALHA_DE_GRAVACAO');
  assert.equal(c.chamadas.length, 0);
});

// --------------------------------------------------------------------- lote
test('verificarLote: aceita se couber; recusa POR INTEIRO se for maior que o saldo, sem reservar nada', async () => {
  const { servico, pasta } = await criar({ limite: 5 });
  const ok = await servico.verificarLote(['2313302', '2312908', '5101837']);
  assert.deepEqual([ok.ok, ok.quantidade, ok.restantes, ok.limite], [true, 3, 5, 5]);
  assert.equal(await contagemNoDisco(pasta), 0, 'verificar nao reserva');
  for (const c of ['2313302', '2312908', '5101837']) await servico.consultar(c);
  const e = await erroDe(servico.verificarLote(['2313302', '2312908', '5101837']));
  assert.equal(e.status, 429);
  assert.equal(e.codigo, 'LOTE_MAIOR_QUE_O_SALDO');
  assert.match(e.message, /recusado por inteiro/);
  assert.equal(e.extra.restantes, 2);
  assert.equal(await contagemNoDisco(pasta), 3, 'nada foi consultado nem contado');
  assert.equal((await servico.verificarLote(['2313302', '2312908'])).quantidade, 2);
});

test('verificarLote: duplicados contam uma vez; vazio, grande demais, codigo ruim e sem prefeitura sao recusados', async () => {
  const { servico } = await criar();
  assert.equal((await servico.verificarLote(['2313302', '2313302'])).quantidade, 1);
  assert.equal((await erroDe(servico.verificarLote([]))).status, 400);
  assert.equal((await erroDe(servico.verificarLote('2313302'))).status, 400);
  const muitos = Array.from({ length: 31 }, (_, i) => String(2300000 + i));
  assert.equal((await erroDe(servico.verificarLote(muitos))).status, 400);
  assert.equal((await erroDe(servico.verificarLote(['abc']))).status, 400);
  assert.equal((await erroDe(servico.verificarLote(['9999999']))).status, 404);
  assert.equal((await erroDe(servico.verificarLote(['5300108']))).status, 400);
});

test('verificarLote com contador bloqueado: 503 (nao libera)', async () => {
  const { servico } = await criar({ inicializar: false });
  assert.equal((await erroDe(servico.verificarLote(['2313302']))).status, 503);
});

// -------------------------------------------------------- ritmo e concorrencia
test('ritmo: duas consultas seguidas esperam o intervalo minimo (7,5 s por computador)', async () => {
  const esperas = [];
  const relogio = { t: new Date('2026-11-09T12:00:00Z') };
  const { servico } = await criar({ relogio, esperar: async (ms) => { esperas.push(ms); relogio.t = new Date(relogio.t.getTime() + ms); } });
  await servico.consultar('2313302');
  assert.deepEqual(esperas, [], 'a primeira nao espera');
  relogio.t = new Date(relogio.t.getTime() + 1000); // 1 s depois
  await servico.consultar('2312908');
  assert.equal(esperas.length, 1);
  assert.equal(esperas[0], INTERVALO_MINIMO_ENTRE_CHAMADAS_EM_MS - 1000);
});

test('consultas simultaneas sao serializadas: nunca ha duas chamadas ao Google ao mesmo tempo', async () => {
  const ctx = await criar();
  await Promise.all(['2313302', '2312908', '5101837'].map((c) => ctx.servico.consultar(c)));
  assert.equal(ctx.chamadas.length, 3);
  assert.equal(ctx.maximoSimultaneo(), 1);
});

test('ritmo: pedidos simultaneos na mesma instalacao saem um de cada vez, com pelo menos 7,5 s entre os inicios', async () => {
  const relogio = { t: new Date('2026-11-09T12:00:00Z') };
  const inicios = [];
  const ctx = await criar({
    relogio,
    esperar: async (ms) => { relogio.t = new Date(relogio.t.getTime() + ms); },
    resposta: () => { inicios.push(relogio.t.getTime()); return { status: 'ok', distanciaMetros: 330_480 }; },
  });
  await Promise.all(['2313302', '2312908', '5101837'].map((c) => ctx.servico.consultar(c)));
  assert.equal(inicios.length, 3);
  assert.equal(ctx.maximoSimultaneo(), 1);
  for (let i = 1; i < inicios.length; i++) {
    assert.ok(inicios[i] - inicios[i - 1] >= INTERVALO_MINIMO_ENTRE_CHAMADAS_EM_MS, `intervalo entre a chamada ${i} e a ${i + 1}`);
  }
});

test('estado(): informa o intervalo de 7,5 s por computador', async () => {
  const { servico } = await criar();
  assert.equal((await servico.estado()).intervaloMinimoSegundos, 7.5);
});

// ------------------------------------------------------------------- estado
test('estado(): mostra limites e cotas do Google, e NUNCA a chave', async () => {
  const { servico } = await criar();
  const e = await servico.estado();
  assert.equal(e.situacao, 'pronto');
  assert.equal(e.limiteMensal, 300);
  assert.equal(e.chaveConfigurada, true);
  assert.deepEqual([e.cotasDoGoogle.porDia, e.cotasDoGoogle.porMinuto], [100, 100]);
  assert.match(e.cotasDoGoogle.nota, /projeto do Google da empresa.*não se separam por computador nem por chave.*deste computador.*cota diária do projeto pode bloquear.*Um não substitui o outro/);
  assert.equal(e.contador.restantes, 300);
  assert.equal(JSON.stringify(e).includes(CHAVE_FALSA), false);
});

// ------------------------------------------------------- varredura do codigo
test('o servico nao grava nada, nao usa console, localStorage, fs nem guarda resultados', async () => {
  const bruto = await readFile(new URL('../../src/app/rotas-google.js', import.meta.url), 'utf8');
  const fonte = bruto.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(fonte, /node:fs|writeFile|appendFile|localStorage|sessionStorage|console\.|new Map\(|new WeakMap|cache\b|historico/i);
  assert.doesNotMatch(fonte, /JSON\.stringify|process\.env/, 'o servico nao serializa nem le o ambiente (a configuracao vem de fora)');
});
