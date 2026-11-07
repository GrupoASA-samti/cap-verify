// Testes da busca de municipios (funcao pura, sem rede) e da marcacao "Sem prefeitura".
import test from 'node:test';
import assert from 'node:assert/strict';
import { buscar, normalizar, listarUfs, SEM_PREFEITURA } from '../../src/app/municipios.js';

const item = (codigoIbge, nome, uf, ufNome = uf) => ({ codigoIbge, nome, uf, ufNome, _nome: normalizar(nome) });
const LISTA = [
  item('2313302', 'Tauá', 'CE', 'Ceará'),
  item('1507003', 'Santo Antônio do Tauá', 'PA', 'Pará'),
  item('2312908', 'Sobral', 'CE', 'Ceará'),
  item('3550308', 'São Paulo', 'SP', 'São Paulo'),
  item('4319307', 'São Paulo das Missões', 'RS', 'Rio Grande do Sul'),
  item('5300108', 'Brasília', 'DF', 'Distrito Federal'),
  item('3108602', 'Brasília de Minas', 'MG', 'Minas Gerais'),
  item('2605459', 'Fernando de Noronha', 'PE', 'Pernambuco'),
  item('5101837', 'Boa Esperança do Norte', 'MT', 'Mato Grosso'),
];

test('busca sem acento e sem diferenca de maiusculas', () => {
  assert.deepEqual(buscar(LISTA, { busca: 'TAUA' }).itens.map((m) => m.nome), ['Tauá', 'Santo Antônio do Tauá']);
});

test('nome igual vem antes de nome que apenas contem o texto', () => {
  assert.equal(buscar(LISTA, { busca: 'sao paulo' }).itens[0].nome, 'São Paulo');
});

test('busca por codigo (exato e prefixo) e filtro por UF', () => {
  assert.deepEqual(buscar(LISTA, { busca: '2313302' }).itens.map((m) => m.nome), ['Tauá']);
  assert.equal(buscar(LISTA, { busca: '23' }).total, 2);
  assert.deepEqual(buscar(LISTA, { busca: 'taua', uf: 'ce' }).itens.map((m) => m.nome), ['Tauá']);
  assert.equal(buscar(LISTA, { uf: 'CE' }).total, 2);
});

test('sem texto e sem UF nao devolve nada', () => {
  const r = buscar(LISTA, {});
  assert.equal(r.total, 0);
  assert.equal(r.consultaVazia, true);
});

test('limite maximo de 50 e respeitado', () => {
  const muitos = Array.from({ length: 80 }, (_, i) => item(String(1000000 + i), `Cidade ${i}`, 'XX'));
  assert.equal(buscar(muitos, { busca: 'cidade', limite: 1000 }).itens.length, 50);
  assert.equal(buscar(muitos, { busca: 'cidade', limite: 1000 }).total, 80);
});

test('Brasilia e Fernando de Noronha aparecem marcados como Sem prefeitura', () => {
  const brasilia = buscar(LISTA, { busca: 'brasilia' }).itens;
  assert.equal(brasilia.find((m) => m.codigoIbge === '5300108').semPrefeitura, true);
  assert.match(brasilia.find((m) => m.codigoIbge === '5300108').motivoSemPrefeitura, /Distrito Federal/);
  assert.equal(brasilia.find((m) => m.codigoIbge === '3108602').semPrefeitura, false, 'Brasilia de Minas e municipio normal');
  const noronha = buscar(LISTA, { busca: 'noronha' }).itens[0];
  assert.equal(noronha.semPrefeitura, true);
  assert.match(noronha.motivoSemPrefeitura, /distrito estadual/i);
});

test('Boa Esperanca do Norte e Taua continuam selecionaveis', () => {
  assert.equal(buscar(LISTA, { busca: 'boa esperanca do norte' }).itens[0].semPrefeitura, false);
  assert.equal(buscar(LISTA, { busca: 'taua', uf: 'CE' }).itens[0].semPrefeitura, false);
});

test('a lista de unidades sem prefeitura e exatamente estas duas', () => {
  assert.deepEqual(Object.keys(SEM_PREFEITURA).sort(), ['2605459', '5300108']);
});

test('listarUfs devolve siglas e nomes em ordem', () => {
  assert.deepEqual(listarUfs(LISTA).map((u) => u.sigla), ['CE', 'DF', 'MG', 'MT', 'PA', 'PE', 'RS', 'SP']);
});
