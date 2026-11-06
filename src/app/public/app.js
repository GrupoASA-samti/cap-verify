// Interface local. Todo texto vindo do servidor/fontes e inserido com
// textContent (nunca innerHTML), para evitar XSS.

const $ = (id) => document.getElementById(id);

function el(tag, atributos = {}, ...filhos) {
  const no = document.createElement(tag);
  for (const [k, v] of Object.entries(atributos)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') no.className = v;
    else no.setAttribute(k, v);
  }
  for (const f of filhos.flat()) {
    if (f === null || f === undefined || f === false) continue;
    no.append(f instanceof Node ? f : document.createTextNode(String(f)));
  }
  return no;
}

const ROTULO_STATUS = {
  ok: 'ok',
  parcial: 'parcial',
  indisponivel: 'indisponível',
  pendente: 'pendente',
};

function badge(status) {
  return el('span', { class: `badge badge-${status}` }, ROTULO_STATUS[status] ?? status);
}

function formatarValor(c) {
  if (c.valor === null || c.valor === undefined) return '—';
  if (typeof c.valor === 'number') {
    const digitos = c.unidade === '%' ? 2 : 0;
    const texto = c.valor.toLocaleString('pt-BR', { minimumFractionDigits: digitos, maximumFractionDigits: digitos });
    return c.unidade === '%' ? `${texto}%` : c.unidade ? `${texto} ${c.unidade}` : texto;
  }
  return String(c.valor);
}

function formatarData(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleString('pt-BR');
}

function linkSeguro(url, texto) {
  if (typeof url !== 'string' || !url.startsWith('https://')) return null;
  return el('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, texto);
}

function renderCampo(c) {
  const meta = [];
  if (c.referencia) meta.push(el('div', {}, el('span', { class: 'rot' }, 'Referência: '), c.referencia));
  if (c.fonte) meta.push(el('div', {}, el('span', { class: 'rot' }, 'Fonte: '), c.fonte));
  if (c.dataColeta) meta.push(el('div', {}, el('span', { class: 'rot' }, 'Coletado em: '), formatarData(c.dataColeta)));
  const link = linkSeguro(c.urlOrigem, 'abrir origem');
  if (link) meta.push(el('div', {}, link));

  return el(
    'div',
    { class: `campo campo-${c.status}` },
    el('div', { class: 'campo-topo' }, el('span', { class: 'campo-nome' }, c.rotulo), badge(c.status)),
    el('div', { class: 'campo-valor' }, formatarValor(c)),
    c.status !== 'ok' && c.motivo ? el('div', { class: 'motivo' }, c.motivo) : null,
    el('div', { class: 'meta' }, meta)
  );
}

function renderTabela(t) {
  return el(
    'details',
    {},
    el('summary', {}, `Ver os ${t.linhas.length} itens`),
    el(
      'div',
      { class: 'rolagem' },
      el(
        'table',
        {},
        el('thead', {}, el('tr', {}, t.colunas.map((c) => el('th', {}, c)))),
        el('tbody', {}, t.linhas.map((l) => el('tr', {}, l.map((v) => el('td', {}, v)))))
      )
    )
  );
}

function renderDetalhes(detalhes) {
  const visiveis = detalhes.filter((d) => d.valor !== null && d.valor !== undefined && d.valor !== '');
  if (visiveis.length === 0) return null;
  return el(
    'details',
    {},
    el('summary', {}, 'Detalhes'),
    el('dl', {}, visiveis.map((d) => [el('dt', {}, d.rotulo), el('dd', {}, typeof d.valor === 'number' ? d.valor.toLocaleString('pt-BR') : d.valor)]))
  );
}

function renderBloco(b) {
  return el(
    'article',
    { class: `bloco bloco-${b.status}` },
    el('header', { class: 'bloco-topo' }, el('h2', {}, b.titulo), badge(b.status)),
    b.motivo ? el('p', { class: 'motivo' }, b.motivo) : null,
    b.aviso ? el('p', { class: 'aviso' }, b.aviso) : null,
    b.campos.map(renderCampo),
    b.tabela ? renderTabela(b.tabela) : null,
    renderDetalhes(b.detalhes ?? []),
    b.bruto
      ? el('details', {}, el('summary', {}, 'Dados brutos do conector (JSON)'), el('pre', {}, JSON.stringify(b.bruto, null, 2)))
      : null
  );
}

function renderResultado(r) {
  const m = r.municipio;
  const titulo = m ? `${m.nome} — ${m.uf}` : `Município ${r.codigoIbge}`;
  const secao = $('resultado');
  secao.replaceChildren(
    el(
      'div',
      { class: 'cabecalho' },
      el('h2', {}, titulo),
      el('p', { class: 'sub' }, `Código IBGE ${r.codigoIbge} · consulta feita em ${formatarData(r.geradoEm)} (${(r.duracaoMs / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s)`)
    ),
    el('div', { class: 'grade' }, r.blocos.map(renderBloco))
  );
}

let consultaAtual = 0;

async function consultar(codigo) {
  const numero = ++consultaAtual;
  const estado = $('estado');
  const botao = $('consultar');
  botao.disabled = true;
  $('resultado').replaceChildren();
  const inicio = Date.now();
  estado.textContent = 'Consultando as fontes (IBGE, Siconfi, CAPAG, CAUC)…';
  const relogio = setInterval(() => {
    estado.textContent = `Consultando as fontes (IBGE, Siconfi, CAPAG, CAUC)… ${Math.round((Date.now() - inicio) / 1000)} s`;
  }, 1000);

  try {
    const resposta = await fetch(`/api/consulta?codigo=${encodeURIComponent(codigo)}`);
    const corpo = await resposta.json();
    if (numero !== consultaAtual) return;
    if (!resposta.ok) {
      estado.textContent = corpo.erro ?? `Erro ${resposta.status}.`;
      return;
    }
    estado.textContent = '';
    renderResultado(corpo);
  } catch (erro) {
    if (numero === consultaAtual) estado.textContent = `Não foi possível consultar: ${erro.message}`;
  } finally {
    clearInterval(relogio);
    if (numero === consultaAtual) botao.disabled = false;
  }
}

$('form').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const codigo = $('codigo').value.trim();
  if (!/^\d{7}$/.test(codigo)) {
    $('estado').textContent = 'Informe o código IBGE com exatamente 7 dígitos.';
    return;
  }
  consultar(codigo);
});

$('taua').addEventListener('click', () => {
  $('codigo').value = '2313302';
  consultar('2313302');
});
