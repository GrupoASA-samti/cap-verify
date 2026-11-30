// Kit LGPD, Fase 4, decisao 5: o navegador NAO lembra mais o ultimo responsavel da conferencia manual.
// - nada de gravar nem ler o nome no armazenamento do navegador;
// - a chave antiga ('manualUltimoResponsavel.v1') e removida ao abrir o aplicativo;
// - o nome continua sendo digitado no formulario e enviado ao servidor como parte da conferencia.
// Testes sem navegador: leitura do codigo e execucao da funcao de limpeza com um localStorage simulado.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const lerManual = () => readFile(new URL('../../src/app/public/manual.js', import.meta.url), 'utf8');
const semComentarios = (texto) => texto.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

test('manual.js não grava nem lê o nome do responsável no navegador; só remove a chave antiga', async () => {
  const js = semComentarios(await lerManual());
  assert.doesNotMatch(js, /localStorage\.(setItem|getItem)|sessionStorage|indexedDB|document\.cookie/, 'nenhuma gravação ou leitura no navegador');
  const usos = [...js.matchAll(/localStorage\.(\w+)\(([^)]*)\)/g)].map((m) => `${m[1]}(${m[2].trim()})`);
  assert.deepEqual(usos, ['removeItem(CHAVE_ANTIGA_DO_RESPONSAVEL)'], 'o único uso do localStorage é remover a chave antiga');
  assert.match(js, /const CHAVE_ANTIGA_DO_RESPONSAVEL = 'manualUltimoResponsavel\.v1';/);
  assert.doesNotMatch(js, /\blembrado\b/, 'o formulário não é preenchido com um nome lembrado');
});

test('a chave antiga é removida ao abrir: é a primeira coisa que manualIniciar faz', async () => {
  const js = await lerManual();
  const inicio = /async function manualIniciar\([^)]*\) \{\s*([^\n]+)/.exec(js)?.[1] ?? '';
  assert.match(inicio, /^esquecerResponsavelLembrado\(\);/);
  // app.js chama manualIniciar ao carregar a página.
  const app = await readFile(new URL('../../src/app/public/app.js', import.meta.url), 'utf8');
  assert.match(app, /^manualIniciar\(/m);
});

test('o formulário começa sem nome lembrado; o nome da própria conferência (do servidor) e o digitado continuam valendo', async () => {
  const js = await lerManual();
  assert.match(js, /responsavel\.value = base\.responsavel \?\? '';/, 'campo do responsável: só o da conferência/rascunho, senão vazio');
  assert.match(js, /retirarResponsavel\.value = '';/, 'campo de quem retira começa vazio');
  // O nome continua indo ao servidor como parte da conferência (registrar e retirar).
  assert.match(js, /poe\('responsavel', t\(responsavel\)\)/);
  assert.match(js, /situacao: 'nao_conferido', responsavel: retirarResponsavel\.value\.trim\(\)/);
});

test('esquecerResponsavelLembrado: apaga só a chave antiga, mantém o resto e não quebra sem armazenamento', async () => {
  const js = await lerManual();
  const constante = /const CHAVE_ANTIGA_DO_RESPONSAVEL = [^;]+;/.exec(js)[0];
  const funcao = /function esquecerResponsavelLembrado\(\) \{[\s\S]*?\n\}/.exec(js)[0];

  const dados = new Map([['manualUltimoResponsavel.v1', 'Pessoa Antiga'], ['selecaoMunicipios.v1', '[]']]);
  const localStorage = {
    getItem: (k) => (dados.has(k) ? dados.get(k) : null),
    setItem: (k, v) => dados.set(k, String(v)),
    removeItem: (k) => dados.delete(k),
  };
  const contexto = vm.createContext({ localStorage });
  vm.runInContext(`${constante}\n${funcao}\nesquecerResponsavelLembrado();`, contexto);
  assert.equal(dados.has('manualUltimoResponsavel.v1'), false, 'nome antigo removido');
  assert.equal(dados.get('selecaoMunicipios.v1'), '[]', 'a seleção de municípios não é tocada');

  // Navegador sem armazenamento (ou bloqueado): não lança erro.
  const bloqueado = vm.createContext({ localStorage: { removeItem: () => { throw new Error('SecurityError'); } } });
  assert.doesNotThrow(() => vm.runInContext(`${constante}\n${funcao}\nesquecerResponsavelLembrado();`, bloqueado));
  const ausente = vm.createContext({});
  assert.doesNotThrow(() => vm.runInContext(`${constante}\n${funcao}\nesquecerResponsavelLembrado();`, ausente));
});
