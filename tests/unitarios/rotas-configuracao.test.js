// Configuracao dos limites das rotas POR CLIENTE (15/12/2026): leitura e validacao, padroes, formula do intervalo, bloqueio
// antes do contador e a tela. TUDO simulado: ambiente de mentira (objetos), contador real em pasta temporaria, coordenadas de
// teste e um "Google" falso. Nenhuma rede, nenhuma chave real, nenhuma chamada ao Google, nenhum .env real.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { criarContador, LIMITE_MENSAL, NOME_DO_ARQUIVO } from '../../src/app/rotas-contador.js';
import { criarServicoRotasGoogle, ErroRotas, INTERVALO_MINIMO_ENTRE_CHAMADAS_EM_MS } from '../../src/app/rotas-google.js';
import {
  FAIXAS, LIMITE_MENSAL_MAXIMO, PADROES, PISO_DO_INTERVALO_EM_MS, TETO_DO_INTERVALO_EM_MS, VARIAVEIS, descreverProblemas, lerConfiguracaoDasRotas,
} from '../../src/app/rotas-configuracao.js';
import { carregarEnv } from '../../src/app/env.js';
import { extrairSedesECapitais } from '../../src/connectors/localidades-ibge/localidades.js';
import { montarZipDeLocalidades, CONTAGENS_DE_TESTE } from './suporte-localidades.js';
import { abrirPagina, textoVisivel, normalizar } from './suporte-dom.js';

const SIMPLIFICADA = 'simplificada';
const DETALHADA = 'detalhada';
const pastas = [];
afterEach(async () => { for (const p of pastas.splice(0)) await rm(p, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
const novaPasta = async () => { const p = await mkdtemp(path.join(tmpdir(), 'rotas-config-')); pastas.push(p); return p; };
const instantaneo = async () => {};
const CHAVE_FALSA = 'CHAVE-FALSA-DE-TESTE-1234567890';
const erroDe = (p) => p.then(() => null, (e) => e);
const lerPublico = (arquivo) => readFile(new URL(`../../src/app/public/${arquivo}`, import.meta.url), 'utf8');
const lerFonte = (caminho) => readFile(new URL(`../../${caminho}`, import.meta.url), 'utf8');

const LOCALIDADES = extrairSedesECapitais(montarZipDeLocalidades(), { contagens: CONTAGENS_DE_TESTE });
const MUNICIPIOS = {
  itens: [
    { codigoIbge: '2313302', nome: 'Tauá', uf: 'CE' },
    { codigoIbge: '2312908', nome: 'Sobral', uf: 'CE' },
    { codigoIbge: '5101837', nome: 'Boa Esperança do Norte', uf: 'MT' },
  ],
};

/** Variaveis de ambiente de MENTIRA (nunca process.env). */
const ambiente = (extra = {}) => ({ ...extra });
const V = VARIAVEIS;

/** Servico com contador real (pasta temporaria) embrulhado num espiao e um Google falso que conta as chamadas. */
async function montar({ ativo = true, env = ambiente(), relogio = { t: new Date('2026-11-09T12:00:00Z') }, esperas = [], usarLimiteDaConfiguracao = true } = {}) {
  const pasta = await novaPasta();
  const configuracaoDeRotas = lerConfiguracaoDasRotas(env);
  const real = criarContador({ pasta, agora: () => relogio.t, esperar: instantaneo, ...(usarLimiteDaConfiguracao && configuracaoDeRotas.valida ? { limite: configuracaoDeRotas.limiteMensal } : {}) });
  await real.inicializar();
  const usos = [];
  const contador = {
    limite: real.limite,
    estado: (...a) => { usos.push('estado'); return real.estado(...a); },
    reservar: (...a) => { usos.push('reservar'); return real.reservar(...a); },
    inicializar: (...a) => { usos.push('inicializar'); return real.inicializar(...a); },
  };
  const googleChamadas = [];
  const servico = criarServicoRotasGoogle({
    configuracao: { ativo, chave: CHAVE_FALSA },
    configuracaoDeRotas,
    contador,
    obterLocalidades: async () => LOCALIDADES,
    calcularDistancia: async (p) => { googleChamadas.push(p); return { status: 'ok', distanciaMetros: 330_480 }; },
    obterMunicipios: async () => MUNICIPIOS,
    agora: () => relogio.t,
    esperar: async (ms) => { esperas.push(ms); relogio.t = new Date(relogio.t.getTime() + ms); },
  });
  const arquivo = path.join(pasta, NOME_DO_ARQUIVO);
  return { servico, contador, usos, googleChamadas, pasta, arquivo, relogio, esperas, configuracaoDeRotas };
}

// ------------------------------------------------------------------------------------------ padroes
test('sem nenhuma variável: valem os padrões de sempre (300 por mês, 10 instalações, cota 100/min, 7,5 s, cota diária 100)', () => {
  const c = lerConfiguracaoDasRotas(ambiente());
  assert.equal(c.valida, true);
  assert.deepEqual([c.limiteMensal, c.instalacoesAtivas, c.cotaPorMinuto, c.cotaDiariaInformada], [300, 10, 100, 100]);
  assert.deepEqual(Object.values(c.origens), ['padrao', 'padrao', 'padrao', 'padrao']);
  assert.equal(c.intervaloCalculadoMs, 7_500);
  assert.equal(c.intervaloMinimoMs, 7_500);
  assert.equal(c.peloPiso, false, 'igual ao piso não é "pelo piso"');
  assert.deepEqual(c.problemas, []);
  assert.deepEqual({ ...PADROES }, { limiteMensal: 300, instalacoesAtivas: 10, cotaPorMinuto: 100, cotaDiariaInformada: 100 });
});

test('as constantes de antes continuam: limite máximo = 300 do contador e piso = 7.500 ms do serviço', () => {
  assert.equal(LIMITE_MENSAL_MAXIMO, LIMITE_MENSAL);
  assert.equal(LIMITE_MENSAL_MAXIMO, 300);
  assert.equal(PISO_DO_INTERVALO_EM_MS, 7_500);
  assert.equal(INTERVALO_MINIMO_ENTRE_CHAMADAS_EM_MS, 7_500);
  assert.equal(TETO_DO_INTERVALO_EM_MS, 600_000);
});

// ------------------------------------------------------------------------------------------ valores validos
test('configuração válida: limite reduzido, valores informados e intervalo pela fórmula 60 × instalações ÷ (0,8 × cota)', () => {
  const casos = [
    // [env, intervalo calculado (ms), intervalo em uso (ms), pelo piso?]
    [{ [V.instalacoesAtivas]: '20', [V.cotaPorMinuto]: '100' }, 15_000, 15_000, false],
    [{ [V.instalacoesAtivas]: '10', [V.cotaPorMinuto]: '400' }, 1_875, 7_500, true],
    [{ [V.instalacoesAtivas]: '1', [V.cotaPorMinuto]: '100' }, 750, 7_500, true],
    [{ [V.instalacoesAtivas]: '3', [V.cotaPorMinuto]: '7' }, 32_143, 32_143, false], // 75.000 × 3 ÷ 7 = 32.142,86 → para cima
    [{ [V.instalacoesAtivas]: '5', [V.cotaPorMinuto]: '60' }, 6_250, 7_500, true],
    [{ [V.instalacoesAtivas]: '12', [V.cotaPorMinuto]: '100' }, 9_000, 9_000, false],
  ];
  for (const [env, calculado, emUso, peloPiso] of casos) {
    const c = lerConfiguracaoDasRotas(ambiente(env));
    assert.equal(c.valida, true, JSON.stringify(env));
    assert.equal(c.intervaloCalculadoMs, calculado, JSON.stringify(env));
    assert.equal(c.intervaloMinimoMs, emUso, JSON.stringify(env));
    assert.equal(c.peloPiso, peloPiso, JSON.stringify(env));
    assert.ok(c.intervaloMinimoMs >= PISO_DO_INTERVALO_EM_MS, 'nunca abaixo do piso');
  }
  const informado = lerConfiguracaoDasRotas(ambiente({ [V.limiteMensal]: '120', [V.cotaDiariaInformada]: '250' }));
  assert.deepEqual([informado.limiteMensal, informado.cotaDiariaInformada], [120, 250]);
  assert.deepEqual([informado.origens.limiteMensal, informado.origens.cotaDiariaInformada, informado.origens.cotaPorMinuto], ['informado', 'informado', 'padrao']);
  assert.equal(informado.intervaloMinimoMs, 7_500, 'a cota diária só aparece: não entra na fórmula');
});

test('limite mensal pode ser reduzido (1 a 300) e nunca passa de 300; espaços ao redor são aceitos', () => {
  for (const v of ['1', '150', '299', '300', '  120  ']) assert.equal(lerConfiguracaoDasRotas(ambiente({ [V.limiteMensal]: v })).valida, true, v);
  assert.equal(lerConfiguracaoDasRotas(ambiente({ [V.limiteMensal]: '  120  ' })).limiteMensal, 120);
  for (const v of ['301', '1000', '3000']) assert.equal(lerConfiguracaoDasRotas(ambiente({ [V.limiteMensal]: v })).valida, false, `${v} passa de 300`);
  assert.deepEqual([...FAIXAS.limiteMensal], [1, 300]);
});

test('o intervalo não é configurável diretamente: variáveis de intervalo não existem nem mudam nada', () => {
  assert.deepEqual(Object.values(V).sort(), ['GOOGLE_ROTAS_COTA_DIARIA_INFORMADA', 'GOOGLE_ROTAS_COTA_POR_MINUTO', 'GOOGLE_ROTAS_INSTALACOES_ATIVAS', 'GOOGLE_ROTAS_LIMITE_MENSAL']);
  const c = lerConfiguracaoDasRotas(ambiente({ GOOGLE_ROTAS_INTERVALO_MS: '100', GOOGLE_ROTAS_INTERVALO: '1', INTERVALO_MS: '1' }));
  assert.equal(c.valida, true);
  assert.equal(c.intervaloMinimoMs, 7_500);
});

// ------------------------------------------------------------------------------------------ valores invalidos
test('valores inválidos deixam a configuração inválida (nunca viram o padrão), cada um com a sua variável e sem repetir o valor', () => {
  const invalidos = {
    [V.limiteMensal]: ['0', '301', '-1', '+5', '1.5', '1,5', 'abc', '', '   ', '1e2', '0x10', '010', '300.0', '3 00', '9999999999', 'NaN', 'Infinity', '٣٠٠'],
    [V.instalacoesAtivas]: ['0', '101', '-3', '2.5', 'dez', '', ' '],
    [V.cotaPorMinuto]: ['0', '10001', '-100', '100.5', 'cem', '', ' '],
    [V.cotaDiariaInformada]: ['0', '1000001', '-1', '1.0', 'cem', '', ' '],
  };
  for (const [variavel, valores] of Object.entries(invalidos)) {
    for (const valor of valores) {
      const c = lerConfiguracaoDasRotas(ambiente({ [variavel]: valor }));
      assert.equal(c.valida, false, `${variavel}=${JSON.stringify(valor)}`);
      assert.equal(c.problemas.length, 1, `${variavel}=${JSON.stringify(valor)}`);
      assert.equal(c.problemas[0].variavel, variavel);
      assert.match(c.problemas[0].motivo, /^deve ser um número inteiro de \d+ a \d+/);
      if (/[^\d\s.,+-]/.test(valor)) assert.equal(c.problemas[0].motivo.includes(valor.trim()), false, 'o motivo é fixo: não repete o valor digitado');
      assert.equal(c.limiteMensal, undefined, 'configuração inválida não devolve valores parciais');
      assert.equal(c.intervaloMinimoMs, undefined);
    }
  }
  assert.match(lerConfiguracaoDasRotas(ambiente({ [V.limiteMensal]: '301' })).problemas[0].motivo, /nunca passa de 300 por computador/);
});

test('vários valores inválidos: todos aparecem; um válido ao lado de um inválido não salva a configuração', () => {
  const c = lerConfiguracaoDasRotas(ambiente({ [V.limiteMensal]: '500', [V.instalacoesAtivas]: '8', [V.cotaPorMinuto]: 'x', [V.cotaDiariaInformada]: '-2' }));
  assert.equal(c.valida, false);
  assert.deepEqual(c.problemas.map((p) => p.variavel), [V.limiteMensal, V.cotaPorMinuto, V.cotaDiariaInformada]);
  const texto = descreverProblemas(c);
  for (const nome of [V.limiteMensal, V.cotaPorMinuto, V.cotaDiariaInformada]) assert.ok(texto.includes(nome), nome);
  assert.equal(texto.includes(V.instalacoesAtivas), false, 'o valor válido não é citado como problema');
});

test('intervalo calculado acima de 10 minutos é recusado (a tela ficaria parada esperando a vez)', () => {
  const c = lerConfiguracaoDasRotas(ambiente({ [V.instalacoesAtivas]: '100', [V.cotaPorMinuto]: '10' })); // 750.000 ms
  assert.equal(c.valida, false);
  assert.match(c.problemas[0].variavel, /INSTALACOES_ATIVAS e GOOGLE_ROTAS_COTA_POR_MINUTO/);
  assert.match(c.problemas[0].motivo, /passaria de 10 minutos/);
  const limite = lerConfiguracaoDasRotas(ambiente({ [V.instalacoesAtivas]: '80', [V.cotaPorMinuto]: '10' })); // 600.000 ms: ainda aceito
  assert.equal(limite.valida, true);
  assert.equal(limite.intervaloMinimoMs, 600_000);
});

// ------------------------------------------------------------------------------------------ .env existente
test('o .env (mecanismo de sempre) coloca as quatro variáveis no ambiente de teste; ausentes continuam no padrão', async () => {
  const pasta = await novaPasta();
  const arquivo = path.join(pasta, '.env');
  await writeFile(arquivo, ['# limites', `${V.limiteMensal}=120 # reduzido`, `${V.instalacoesAtivas} = "4"`, `${V.cotaPorMinuto}=300`, `${V.cotaDiariaInformada}=500`, 'OUTRA=1'].join('\n'));
  const env = {};
  const carregadas = carregarEnv({ arquivo, env });
  assert.deepEqual(carregadas.sort(), Object.values(V).sort());
  assert.equal(env.OUTRA, undefined);
  const c = lerConfiguracaoDasRotas(env);
  assert.deepEqual([c.limiteMensal, c.instalacoesAtivas, c.cotaPorMinuto, c.cotaDiariaInformada], [120, 4, 300, 500]);
  assert.equal(c.intervaloCalculadoMs, 1_000);
  assert.equal(c.intervaloMinimoMs, 7_500);

  const parcial = {};
  await writeFile(arquivo, `${V.limiteMensal}=50\n`);
  carregarEnv({ arquivo, env: parcial });
  const p = lerConfiguracaoDasRotas(parcial);
  assert.deepEqual([p.limiteMensal, p.instalacoesAtivas, p.cotaPorMinuto, p.cotaDiariaInformada], [50, 10, 100, 100]);

  const vazio = {};
  await writeFile(arquivo, `${V.cotaPorMinuto}=\n`);
  carregarEnv({ arquivo, env: vazio });
  assert.equal(lerConfiguracaoDasRotas(vazio).valida, false, 'linha presente e vazia é inválida, não "padrão"');
});

// ------------------------------------------------------------------------------------------ servico: bloqueio antes do contador
test('configuração inválida bloqueia consultar e verificarLote ANTES do contador: nada lido, nada gravado, nenhuma chamada ao Google', async () => {
  const ctx = await montar({ env: ambiente({ [V.limiteMensal]: '301' }) });
  const antes = await readFile(ctx.arquivo, 'utf8');
  ctx.usos.length = 0;
  for (const tentativa of [() => ctx.servico.consultar('2313302'), () => ctx.servico.verificarLote(['2313302', '2312908'])]) {
    const erro = await erroDe(tentativa());
    assert.ok(erro instanceof ErroRotas);
    assert.equal(erro.status, 503);
    assert.equal(erro.codigo, 'CONFIGURACAO_INVALIDA');
    assert.match(erro.message, /nenhuma consulta foi feita nem contada/);
    assert.match(erro.message, new RegExp(V.limiteMensal));
    assert.equal(erro.message.includes('301'), false, 'não repete o valor digitado');
    assert.equal(erro.extra.problemas[0].variavel, V.limiteMensal);
  }
  assert.deepEqual(ctx.usos, [], 'o contador não foi nem lido');
  assert.equal(ctx.googleChamadas.length, 0, 'o Google não foi chamado');
  assert.equal(await readFile(ctx.arquivo, 'utf8'), antes, 'o arquivo do contador ficou idêntico');
  assert.equal(JSON.parse(antes).contagem, 0);
});

test('configuração inválida: estado() diz "configuracao-invalida", sem ler o contador, sem limites e sem a chave', async () => {
  const ctx = await montar({ env: ambiente({ [V.cotaPorMinuto]: 'cem', [V.instalacoesAtivas]: '0' }) });
  ctx.usos.length = 0;
  const e = await ctx.servico.estado();
  assert.equal(e.situacao, 'configuracao-invalida');
  assert.equal(e.ativo, true);
  assert.equal(e.contador, null);
  assert.equal(e.limiteMensal, null);
  assert.equal(e.cotasDoGoogle, null);
  assert.equal(e.intervaloMinimoSegundos, null);
  assert.equal(e.configuracao.valida, false);
  assert.deepEqual(e.configuracao.problemas.map((p) => p.variavel), [V.instalacoesAtivas, V.cotaPorMinuto]);
  assert.deepEqual(ctx.usos, []);
  assert.equal(JSON.stringify(e).includes(CHAVE_FALSA), false);
});

test('configuração inválida com o recurso desligado: continua "desligado" e o problema aparece em configuracao', async () => {
  const ctx = await montar({ ativo: false, env: ambiente({ [V.cotaDiariaInformada]: '0' }) });
  const e = await ctx.servico.estado();
  assert.equal(e.situacao, 'desligado');
  assert.equal(e.configuracao.valida, false);
  assert.equal(e.configuracao.problemas[0].variavel, V.cotaDiariaInformada);
  const erro = await erroDe(ctx.servico.consultar('2313302'));
  assert.equal(erro.codigo, 'DESLIGADO', 'desligado vem primeiro: nada muda para quem não ligou');
});

// ------------------------------------------------------------------------------------------ servico: configuracao valida
test('limite mensal local reduzido é o que o contador aplica: a consulta seguinte ao limite é recusada, sem chamar o Google', async () => {
  const ctx = await montar({ env: ambiente({ [V.limiteMensal]: '2' }) });
  assert.equal(ctx.contador.limite, 2);
  assert.equal((await ctx.servico.estado()).limiteMensal, 2);
  await ctx.servico.consultar('2313302');
  await ctx.servico.consultar('2312908');
  const erro = await erroDe(ctx.servico.consultar('5101837'));
  assert.equal(erro.status, 429);
  assert.equal(erro.codigo, 'CONTADOR_LIMITE');
  assert.equal(ctx.googleChamadas.length, 2);
  assert.equal(JSON.parse(await readFile(ctx.arquivo, 'utf8')).contagem, 2);
  const lote = await erroDe(ctx.servico.verificarLote(['2313302']));
  assert.equal(lote.status, 429);
});

test('a regra de contar antes continua: com limite reduzido, o contador já está gravado no instante da chamada ao Google', async () => {
  const ctx = await montar({ env: ambiente({ [V.limiteMensal]: '5' }) });
  let contagemNoDisco = null;
  // refaz o servico com um Google que le o disco no momento da chamada
  const servico = criarServicoRotasGoogle({
    configuracao: { ativo: true, chave: CHAVE_FALSA },
    configuracaoDeRotas: ctx.configuracaoDeRotas,
    contador: ctx.contador,
    obterLocalidades: async () => LOCALIDADES,
    calcularDistancia: async () => { contagemNoDisco = JSON.parse(await readFile(ctx.arquivo, 'utf8')).contagem; return { status: 'ok', distanciaMetros: 330_480 }; },
    obterMunicipios: async () => MUNICIPIOS,
    agora: () => ctx.relogio.t,
    esperar: instantaneo,
  });
  await servico.consultar('2313302');
  assert.equal(contagemNoDisco, 1);
  assert.equal(ctx.googleChamadas.length, 0, 'o Google falso do servico original nao foi usado');
});

test('o intervalo em uso sai da fórmula: 20 instalações com cota 100 = 15 s entre consultas seguidas', async () => {
  const esperas = [];
  const ctx = await montar({ env: ambiente({ [V.instalacoesAtivas]: '20' }), esperas });
  assert.equal((await ctx.servico.estado()).intervaloMinimoSegundos, 15);
  await ctx.servico.consultar('2313302');
  assert.deepEqual(esperas, [], 'a primeira não espera');
  ctx.relogio.t = new Date(ctx.relogio.t.getTime() + 1_000);
  await ctx.servico.consultar('2312908');
  assert.deepEqual(esperas, [14_000]);
});

test('fórmula abaixo do piso: vale 7,5 s (cota por minuto alta não acelera o ritmo)', async () => {
  const esperas = [];
  const ctx = await montar({ env: ambiente({ [V.cotaPorMinuto]: '400' }), esperas });
  const e = await ctx.servico.estado();
  assert.equal(e.intervaloMinimoSegundos, 7.5);
  assert.equal(e.configuracao.peloPiso, true);
  assert.equal(e.configuracao.intervaloCalculadoMs, 1_875);
  await ctx.servico.consultar('2313302');
  ctx.relogio.t = new Date(ctx.relogio.t.getTime() + 1_000);
  await ctx.servico.consultar('2312908');
  assert.deepEqual(esperas, [6_500]);
});

test('sem configuração, o serviço se comporta como antes: 300, 7,5 s, cotas 100 e 100, configuração válida e toda "padrao"', async () => {
  const ctx = await montar();
  const e = await ctx.servico.estado();
  assert.equal(e.situacao, 'pronto');
  assert.equal(e.limiteMensal, 300);
  assert.equal(e.intervaloMinimoSegundos, 7.5);
  assert.deepEqual([e.cotasDoGoogle.porDia, e.cotasDoGoogle.porMinuto], [100, 100]);
  assert.equal(e.contador.restantes, 300);
  assert.deepEqual(Object.values(e.configuracao.origens), ['padrao', 'padrao', 'padrao', 'padrao']);
  // e o serviço montado como nos testes antigos (sem o parâmetro novo) também
  const semParametro = criarServicoRotasGoogle({
    configuracao: { ativo: true, chave: CHAVE_FALSA },
    contador: ctx.contador,
    obterLocalidades: async () => LOCALIDADES,
    calcularDistancia: async () => ({ status: 'ok', distanciaMetros: 330_480 }),
    obterMunicipios: async () => MUNICIPIOS,
  });
  const e2 = await semParametro.estado();
  assert.equal(e2.situacao, 'pronto');
  assert.equal(e2.intervaloMinimoSegundos, 7.5);
});

test('valores informados aparecem rotulados como informados, não verificados nem controlados; cota diária só para exibição', async () => {
  const ctx = await montar({ env: ambiente({ [V.cotaDiariaInformada]: '150', [V.cotaPorMinuto]: '200', [V.instalacoesAtivas]: '16' }) });
  const e = await ctx.servico.estado();
  assert.deepEqual([e.cotasDoGoogle.porDia, e.cotasDoGoogle.porMinuto], [150, 200]);
  assert.match(e.cotasDoGoogle.nota, /informados pelo cliente.*não os verifica nem os controla/);
  assert.match(e.cotasDoGoogle.nota, /projeto do Google da empresa.*não se separam por computador nem por chave.*deste computador.*cota diária do projeto pode bloquear.*Um não substitui o outro/);
  assert.match(e.cotasDoGoogle.nota, /não vê o uso dos outros computadores/);
  assert.equal(e.configuracao.origens.cotaDiariaInformada, 'informado');
  assert.equal(e.intervaloMinimoSegundos, 7.5, 'a cota diária e só exibição; 16 × 75 ÷ 200 = 6 s fica abaixo do piso');
  const diaria = await montar({ env: ambiente({ [V.cotaDiariaInformada]: '1' }) });
  assert.equal((await diaria.servico.estado()).intervaloMinimoSegundos, 7.5, 'a cota diária não muda o ritmo nem o limite');
  assert.equal((await diaria.servico.estado()).limiteMensal, 300);
});

// ------------------------------------------------------------------------------------------ varredura do codigo
test('ligação: o servidor lê a configuração e a entrega ao serviço e ao contador; o módulo de configuração é só leitura e cálculo', async () => {
  const servidor = await lerFonte('src/app/server.js');
  assert.match(servidor, /const configuracaoDasRotas = lerConfiguracaoDasRotas\(\);/);
  assert.match(servidor, /configuracaoDeRotas: configuracaoDasRotas,/);
  assert.match(servidor, /criarContador\(\{ pasta: pastaDosDadosManuais\(\), \.\.\.\(configuracaoDasRotas\.valida \? \{ limite: configuracaoDasRotas\.limiteMensal \} : \{\}\) \}\)/);
  const bruto = await lerFonte('src/app/rotas-configuracao.js');
  const fonte = bruto.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(fonte, /node:|fetch|writeFile|console\.|localStorage|JSON\.stringify|Date\b|setTimeout/, 'sem arquivo, rede, log, relógio nem armazenamento');
  assert.equal((fonte.match(/process\.env/g) ?? []).length, 1, 'só o valor padrão do parâmetro lê o ambiente');
});

test('regras que não mudaram: o serviço conta ANTES de chamar o Google, não repete a chamada e continua sem guardar resultado', async () => {
  const bruto = await lerFonte('src/app/rotas-google.js');
  const fonte = bruto.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.ok(fonte.indexOf('contador.reservar(1)') > 0 && fonte.indexOf('contador.reservar(1)') < fonte.indexOf('calcularDistancia({'), 'reservar vem antes da chamada');
  assert.equal((fonte.match(/calcularDistancia\(/g) ?? []).length, 1, 'uma única chamada por consulta, sem tentativa automática');
  assert.ok(fonte.indexOf('CONFIGURACAO_INVALIDA') < fonte.indexOf('contador.reservar(1)'), 'a configuração é conferida antes do contador');
  assert.doesNotMatch(fonte, /node:fs|writeFile|localStorage|sessionStorage|console\.|new Map\(|JSON\.stringify|process\.env|historico/i);
  assert.doesNotMatch(fonte, /for \(let tentativa|while \(.*tentativa|retry|repetir/i);
  const contador = await lerFonte('src/app/rotas-contador.js');
  assert.match(contador, /reservar\(quantidade = 1\)/, 'o contador não foi alterado por esta mudança');
});

test('.env.example: as quatro variáveis aparecem COMENTADAS, com os padrões, e sem nenhum valor de chave', async () => {
  const modelo = await lerFonte('.env.example');
  for (const [campo, nome] of Object.entries(V)) {
    assert.match(modelo, new RegExp(`^# ${nome}=${PADROES[campo]}\\r?$`, 'm'), nome);
    assert.doesNotMatch(modelo, new RegExp(`^${nome}=`, 'm'), `${nome} não fica ativa por padrão`);
  }
  assert.match(modelo, /^GOOGLE_ROTAS_ATIVO=nao\r?$/m, 'o recurso continua desligado no modelo');
  assert.match(modelo, /^GOOGLE_MAPS_ROUTES_API_KEY=\r?$/m, 'sem chave no modelo');
  assert.match(modelo, /nunca passa de 300/i);
  assert.match(modelo, /NAO e configuravel diretamente/);
});

// ------------------------------------------------------------------------------------------ tela
const ver = (pagina, id, modo) => normalizar(textoVisivel(pagina.elemento(id), modo));
async function desenhar(configuracao, situacao = 'pronto') {
  const pagina = await abrirPagina();
  pagina.contexto.__c = configuracao;
  pagina.executar(`
    selecionados = [];
    rotasEstado = { situacao: '${situacao}', maximoPorLote: 30, limiteMensal: 300, contador: { situacao: 'ok', contagem: 1, restantes: 299 }, cotasDoGoogle: { porDia: 100, porMinuto: 100 }, configuracao: __c };
    rotasDesenhar();`);
  return pagina;
}

test('tela: parâmetros ativos só na visualização detalhada, com limite local, valor informado e cota compartilhada rotulados', async () => {
  const pagina = await desenhar(lerConfiguracaoDasRotas(ambiente({ [V.limiteMensal]: '120', [V.instalacoesAtivas]: '20', [V.cotaDiariaInformada]: '150' })));
  assert.equal(ver(pagina, 'rotas-parametros', SIMPLIFICADA), '', 'na simplificada não aparece nada');
  const t = ver(pagina, 'rotas-parametros', DETALHADA);
  assert.match(t, /Parâmetros das rotas neste computador/);
  assert.match(t, /Limite mensal local: 120 consulta\(s\) por mês \(informado no \.env; nunca passa de 300\)\. Vale só para este computador: o contador é independente em cada computador e não limita o total da empresa\./);
  assert.match(t, /Instalações ativas informadas: 20 \(informado no \.env\)\. Valor informado pelo cliente; o aplicativo não vê os outros computadores\./);
  assert.match(t, /Cota por minuto do projeto, informada: 100 \(padrão\)\. Valor informado, não verificado nem controlado pelo aplicativo; é do projeto do Google e compartilhada por todos os computadores da empresa\./);
  assert.match(t, /Intervalo entre consultas neste computador: 15 s, calculado por 60 × instalações ativas ÷ \(0,8 × cota por minuto\) = 15 s\. Não é configurável diretamente\./);
  assert.match(t, /Cota diária do projeto, informada: 150 \(informado no \.env\)\. Valor informado pelo cliente, só para exibição: não verificado nem controlado pelo aplicativo\. É compartilhada por todo o projeto, o aplicativo não vê o uso dos outros computadores/);
  assert.equal(pagina.elemento('rotas-aviso').hidden, true, 'configuração válida não gera aviso');
});

test('tela: padrões aparecem como "padrão" e o piso é explicado quando a fórmula dá menos de 7,5 s', async () => {
  const padrao = await desenhar(lerConfiguracaoDasRotas(ambiente()));
  const t = ver(padrao, 'rotas-parametros', DETALHADA);
  assert.match(t, /Limite mensal local: 300 consulta\(s\) por mês \(padrão; nunca passa de 300\)/);
  assert.match(t, /Intervalo entre consultas neste computador: 7,5 s, calculado por .* = 7,5 s\. Não é configurável diretamente\./);
  assert.doesNotMatch(t, /vale o mínimo/);
  const piso = await desenhar(lerConfiguracaoDasRotas(ambiente({ [V.cotaPorMinuto]: '400' })));
  assert.match(ver(piso, 'rotas-parametros', DETALHADA), /Intervalo entre consultas neste computador: 7,5 s, calculado por .* = 1,875 s; como ficou abaixo do mínimo de 7,5 s, vale o mínimo\./);
});

test('tela: configuração inválida mostra o motivo nos DOIS modos (aviso) e o detalhe só no detalhado; nada de valor parcial', async () => {
  const pagina = await desenhar(lerConfiguracaoDasRotas(ambiente({ [V.limiteMensal]: '301', [V.cotaPorMinuto]: 'x' })), 'configuracao-invalida');
  assert.equal(pagina.elemento('rotas-aviso').hidden, false);
  for (const modo of [SIMPLIFICADA, DETALHADA]) {
    const aviso = ver(pagina, 'rotas-aviso', modo);
    assert.match(aviso, /BLOQUEADA: a configuração dos limites \(\.env\) é inválida\. Nenhuma consulta será feita nem contada até corrigir o arquivo e reiniciar o aplicativo\./, modo);
    assert.match(aviso, /GOOGLE_ROTAS_LIMITE_MENSAL: deve ser um número inteiro de 1 a 300.*nunca passa de 300 por computador/, modo);
    assert.match(aviso, /GOOGLE_ROTAS_COTA_POR_MINUTO: deve ser um número inteiro de 1 a 10000/, modo);
  }
  assert.equal(ver(pagina, 'rotas-parametros', SIMPLIFICADA), '');
  assert.match(ver(pagina, 'rotas-parametros', DETALHADA), /Configuração inválida; as rotas ficam bloqueadas até corrigir\. GOOGLE_ROTAS_LIMITE_MENSAL/);
  assert.equal(pagina.elemento('rotas-consultar').disabled, true, 'o botão de consultar fica desativado');
});

test('tela: recurso desligado com configuração inválida avisa nos dois modos; resposta sem "configuracao" (servidor antigo) não quebra nada', async () => {
  const pagina = await desenhar(lerConfiguracaoDasRotas(ambiente({ [V.instalacoesAtivas]: '0' })), 'desligado');
  for (const modo of [SIMPLIFICADA, DETALHADA]) {
    const aviso = ver(pagina, 'rotas-aviso', modo);
    assert.match(aviso, /DESLIGADA/, modo);
    assert.match(aviso, /Atenção: a configuração dos limites \(\.env\) está inválida e precisa ser corrigida antes de ligar\. GOOGLE_ROTAS_INSTALACOES_ATIVAS/, modo);
  }
  const antiga = await abrirPagina();
  antiga.executar(`selecionados = []; rotasEstado = { situacao: 'pronto', maximoPorLote: 30, limiteMensal: 300, contador: { situacao: 'ok', contagem: 1, restantes: 299 }, cotasDoGoogle: { porDia: 100, porMinuto: 100 } }; rotasDesenhar();`);
  assert.equal(ver(antiga, 'rotas-parametros', DETALHADA), '');
  assert.equal(ver(antiga, 'rotas-aviso', DETALHADA), '');
});

test('tela: o painel de rotas não ganhou elementos ocultos no HTML e o texto do limite diz "deste computador"', async () => {
  const html = await lerPublico('index.html');
  const painel = html.slice(html.indexOf('id="rotas-painel"'), html.indexOf('id="manual-painel"'));
  assert.doesNotMatch(painel, /so-detalhado/);
  assert.match(painel, /<div id="rotas-parametros"><\/div>/);
  assert.match(painel, /limite mensal <strong>deste computador<\/strong> \(no máximo 300 consultas.*não limita o total da empresa\)/);
  const js = await lerPublico('rotas.js');
  assert.doesNotMatch(js, /(localStorage|sessionStorage)\.(get|set|remove)Item|indexedDB\.open|document\.cookie\s*=/, 'nada é guardado no navegador');
});
