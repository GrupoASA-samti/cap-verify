// Ajuda do CAUC: botao so no bloco do CAUC, balao fechado (popover) ate o clique. DOM de mentira, sem rede.
import test from 'node:test';
import assert from 'node:assert/strict';
import { abrirPagina } from './suporte-dom.js';

const bloco = (id) => ({ id, titulo: id.toUpperCase(), status: 'ok', campos: [], detalhes: [] });

test('só o bloco do CAUC tem o botão; o balão é um popover ligado a ele e não diz que a prefeitura está regular', async () => {
  const pagina = await abrirPagina();
  pagina.contexto.__cauc = bloco('cauc');
  pagina.contexto.__capag = bloco('capag');
  const cauc = pagina.executar('renderBloco(__cauc)');
  const botao = cauc.querySelector('.ajuda-botao');
  const balao = cauc.querySelector('.balao');
  assert.equal(balao.getAttribute('popover'), 'auto', 'fechado até a pessoa clicar');
  assert.equal(botao.getAttribute('popovertarget'), balao.getAttribute('id'));
  assert.match(balao.textContent, /aparece mesmo com item “!” ou data vencida: não diz que a prefeitura está regular/);
  assert.match(balao.textContent, /anterior à data da pesquisa, já estava vencido/);
  assert.match(balao.textContent, /Exemplo:/);
  assert.notEqual(pagina.executar('renderBloco(__cauc)').querySelector('.balao').getAttribute('id'), balao.getAttribute('id'), 'dois resultados não dividem o mesmo balão');
  assert.equal(pagina.executar('renderBloco(__capag)').querySelector('.ajuda-botao'), null);
});
