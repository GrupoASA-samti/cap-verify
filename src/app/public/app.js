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
  for (const f of filhos.flat(Infinity)) {
    if (f === null || f === undefined || f === false) continue;
    no.append(f instanceof Node ? f : document.createTextNode(String(f)));
  }
  return no;
}

const ROTULO_STATUS = {
  ok: 'OK',
  parcial: 'parcial',
  indisponivel: 'indisponível',
  pendente: 'pendente',
  'nao-consultado': 'não consultado',
};

// O OK anima (check virando OK) so quando acaba de ficar pronto; um redesenho posterior mostra o OK parado.
const okDesde = new Map();
function recemPronto(chave) {
  if (!okDesde.has(chave)) okDesde.set(chave, Date.now());
  return Date.now() - okDesde.get(chave) < 900;
}

function badge(status, chave) {
  const novo = status === 'ok' && (!chave || recemPronto(chave));
  return el('span', { class: `badge badge-${status}${novo ? ' novo' : ''}` }, ROTULO_STATUS[status] ?? status);
}

function formatarValor(c) {
  if (c.valor === null || c.valor === undefined) return '—';
  if (typeof c.valor === 'number') {
    const digitos = c.unidade === '%' || c.unidade === 'R$' ? 2 : 0;
    const texto = c.valor.toLocaleString('pt-BR', { minimumFractionDigits: digitos, maximumFractionDigits: digitos });
    if (c.unidade === '%') return `${texto}%`;
    if (c.unidade === 'R$') return `R$ ${texto}`;
    return c.unidade ? `${texto} ${c.unidade}` : texto;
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

// ---------------------------------------------------------------------------------------------------------------
// Visualizacao simplificada x detalhada. O modo vive SO no atributo data-visualizacao do <body> (o HTML ja abre como
// "simplificada" e nada e gravado no navegador: ao recarregar, volta a ser simplificada). O CSS esconde tudo que leva a
// classe `so-detalhado` (codigo IBGE, horarios, enderecos de origem, JSON bruto e diagnosticos tecnicos) no modo
// simplificado; `so-simplificado` aparece so nele. Alternar NAO refaz consultas nem telas e nao muda nenhum dado: so o
// que se enxerga. Os valores, os estados (ex.: indisponivel), a referencia (ano/periodo) e os avisos nunca levam
// `so-detalhado`. A atribuicao "Google Maps" tambem nunca e ocultada.
// ---------------------------------------------------------------------------------------------------------------
const MODO_INICIAL = 'simplificada';
const ROTULOS_DO_BOTAO_DE_VISUALIZACAO = {
  simplificada: 'Mostrar informações detalhadas',
  detalhada: 'Voltar à visualização simplificada',
};
const AVISOS_DA_VISUALIZACAO = {
  simplificada: 'Visualização simplificada: sem código IBGE, horários, endereços de origem nem dados técnicos.',
  detalhada: 'Visualização detalhada: mostra código IBGE, horários, endereços de origem, dados brutos e diagnósticos técnicos.',
};

function modoSeguinteDaVisualizacao(modo) {
  return modo === 'simplificada' ? 'detalhada' : 'simplificada';
}

function aplicarVisualizacao(modo) {
  document.body.setAttribute('data-visualizacao', modo);
  $('alternar-visualizacao').textContent = ROTULOS_DO_BOTAO_DE_VISUALIZACAO[modo];
  $('visualizacao-estado').textContent = AVISOS_DA_VISUALIZACAO[modo];
}

function alternarVisualizacao() {
  aplicarVisualizacao(modoSeguinteDaVisualizacao(document.body.getAttribute('data-visualizacao')));
}

// Campos que so apoiam o calculo de outro (numerador e denominador do indicador A): aparecem so no modo detalhado.
const CAMPOS_DE_APOIO = new Set(['ibge.transferenciasCorrentes.numerador', 'ibge.transferenciasCorrentes.denominador']);

// Motivo tecnico de uma falha: recolhido, e so na visualizacao detalhada.
function detalhesTecnicos(linhas) {
  return el('details', { class: 'so-detalhado detalhe-tecnico' }, el('summary', {}, 'Detalhes técnicos'), linhas.map((l) => el('p', {}, l)));
}

// `noBloco` = mensagens que ja aparecem uma vez no alto do bloco, porque valem para mais de um campo.
function renderCampo(c, noBloco = []) {
  const meta = [];
  // A referencia (ano/periodo) fica nos dois modos: sem ela o indicador nao se interpreta.
  if (c.referencia) meta.push(el('div', {}, el('span', { class: 'rot' }, 'Referência: '), c.referencia));
  if (c.fonte) meta.push(el('div', { class: 'so-detalhado' }, el('span', { class: 'rot' }, 'Fonte: '), c.fonte));
  if (c.dataColeta) meta.push(el('div', { class: 'so-detalhado' }, el('span', { class: 'rot' }, 'Coletado em: '), formatarData(c.dataColeta)));
  const link = linkSeguro(c.urlOrigem, 'abrir origem');
  if (link) meta.push(el('div', { class: 'so-detalhado' }, link));

  return el(
    'div',
    { class: `campo campo-${c.status}${CAMPOS_DE_APOIO.has(c.chave) ? ' so-detalhado' : ''}` },
    el('div', { class: 'campo-topo' }, el('span', { class: 'campo-nome' }, c.rotulo), badge(c.status)),
    el('div', { class: 'campo-valor' }, formatarValor(c)),
    c.status !== 'ok' && c.motivo && !noBloco.includes(c.mensagem) ? el('div', { class: 'motivo' }, c.mensagem ?? c.motivo) : null,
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
    { class: 'so-detalhado' },
    el('summary', {}, 'Detalhes'),
    el('dl', {}, visiveis.map((d) => [el('dt', {}, d.rotulo), el('dd', {}, typeof d.valor === 'number' ? d.valor.toLocaleString('pt-BR') : d.valor)]))
  );
}

// Explicacao do CAUC em linguagem simples, fechada ate a pessoa clicar (popover nativo: Esc e clique fora fecham).
const AJUDA_DO_CAUC = [
  ['📅', 'Uma data (ex.: 30/01/2027)', 'Está comprovado até esse dia. Se a data for anterior à data da pesquisa, já estava vencido. A lista ainda não marca os vencidos: compare você.'],
  ['❗', 'Ponto de exclamação (!)', 'O CAUC não conseguiu comprovar. Pode haver pendência: vale conferir.'],
  ['⏸️', 'Desabilitado', 'O item não está disponível na data da consulta. Não quer dizer que está bem nem mal.'],
  ['❔', 'Vazio ou outro texto', 'Não dá para concluir nada sobre esse item.'],
  ['✅', 'Selo “OK” no alto', 'Só quer dizer que a consulta funcionou. Ele aparece mesmo com item “!” ou data vencida: não diz que a prefeitura está regular. “indisponível” quer dizer que não deu para consultar.'],
  ['🔢', '“28 itens: …”', 'Quantos itens há, quantos têm data, quantos têm “!” e quantos estão desabilitados. “Com data” inclui as datas já vencidas.'],
  ['🗓️', 'Referência', 'Data da pesquisa: o dia a que a informação se refere. Arquivo atualizado em: quando o arquivo do Tesouro mudou.'],
  ['📋', 'Colunas da lista', 'Item: o número. Requisito: o que é cobrado. Valor no CAUC: o que veio no arquivo. Tipo de valor: o mesmo em palavras (data-de-validade, sem-comprovacao, desabilitado, vazio ou valor-nao-reconhecido). Validade (ISO): a data como ano-mês-dia.'],
  ['🔎', 'No modo detalhado', 'Aparecem também população, código SIAFI e abrangência, só para informação.'],
];
let ajudasDoCauc = 0;

function ajudaDoCauc() {
  const id = `ajuda-cauc-${(ajudasDoCauc += 1)}`;
  const botao = el('button', { type: 'button', class: 'ajuda-botao', popovertarget: id },
    el('span', { class: 'ajuda-icone', 'aria-hidden': 'true' }, '?'), 'O que significa?');
  const balao = el('div', { id, popover: 'auto', class: 'balao', role: 'dialog', 'aria-label': 'O que significa cada informação do CAUC' },
    el('div', { class: 'balao-corpo', tabindex: '-1' },
      el('h3', {}, 'O que é o CAUC?'),
      el('p', {}, 'É como um boletim da prefeitura: mostra se ela comprovou que cumpre as exigências para receber alguns repasses do governo federal.'),
      el('p', { class: 'balao-exemplo' }, el('strong', {}, 'Exemplo: '),
        'se o item 1.1 (tributos federais) aparecer com “!”, o CAUC não conseguiu comprovar que a prefeitura está em dia com esses impostos: confira antes de dizer que ela deve. Se aparecer 10/12/2026 numa pesquisa de 23/12/2026, essa comprovação já estava vencida.'),
      el('ul', {}, AJUDA_DO_CAUC.map(([icone, nome, explicacao]) => el('li', {},
        el('span', { class: 'balao-icone', 'aria-hidden': 'true' }, icone),
        el('div', {}, el('strong', {}, nome), el('div', {}, explicacao))))),
      el('p', { class: 'dica' }, 'Esta explicação não substitui o extrato oficial do CAUC.'),
      el('button', { type: 'button', class: 'secundario', popovertarget: id, popovertargetaction: 'hide' }, 'Entendi')));
  balao.addEventListener('toggle', (ev) => { if (ev.newState === 'open') posicionarBalao(botao, balao); });
  return [botao, balao];
}

// Ao lado do bloco do CAUC; sem espaco dos lados (janela estreita), logo abaixo do botao. Sempre dentro da janela.
function posicionarBalao(botao, balao) {
  const corpo = balao.querySelector('.balao-corpo');
  corpo.style.maxHeight = '';
  const tela = document.documentElement.clientWidth;
  const altura = document.documentElement.clientHeight;
  const largura = balao.offsetWidth;
  const vao = 14;
  let bloco = botao.closest('.bloco').getBoundingClientRect();
  let b = botao.getBoundingClientRect();
  let lado = 'direita';
  let x = bloco.right + vao;
  if (x + largura > tela - 8) { lado = 'esquerda'; x = bloco.left - vao - largura; }
  let y;
  if (x >= 8) {
    y = Math.max(8, Math.min(bloco.top, altura - balao.offsetHeight - 8));
    balao.style.setProperty('--seta', `${Math.round(Math.max(14, b.top + b.height / 2 - y - 9))}px`);
  } else {
    lado = 'abaixo';
    // Pouco espaco embaixo: traz o botao para perto do alto antes de abrir.
    if (altura - b.bottom < 360) { window.scrollBy(0, b.top - 90); b = botao.getBoundingClientRect(); }
    x = Math.max(8, Math.min(b.left, tela - largura - 8));
    y = b.bottom + vao;
    corpo.style.maxHeight = `${Math.max(200, altura - y - 12)}px`;
    balao.style.setProperty('--seta', `${Math.round(Math.max(16, b.left + b.width / 2 - x - 9))}px`);
  }
  balao.setAttribute('data-lado', lado);
  balao.style.left = `${x + window.scrollX}px`;
  balao.style.top = `${y + window.scrollY}px`;
  // Foco no balao (setas rolam o texto; Esc devolve ao botao) SO depois de posicionado, sem mexer na rolagem da pagina.
  corpo.scrollTop = 0; // reabre sempre do comeco
  corpo.focus({ preventScroll: true });
}

function renderBloco(b) {
  // O aviso do cache (dado possivelmente desatualizado) e um aviso importante: no modo simplificado ele sai da lista de
  // "Detalhes" (oculta) e aparece como aviso; no detalhado continua so em "Detalhes", como antes.
  const avisoDoCache = (b.detalhes ?? []).find((d) => d.rotulo === 'Aviso do cache' && d.valor);
  const falhas = b.campos.filter((c) => c.status === 'indisponivel' && c.mensagem);
  const repetidas = [...new Set(falhas.map((c) => c.mensagem))].filter((m) => falhas.filter((c) => c.mensagem === m).length > 1);
  const tecnicos = [...new Set([b.mensagem ? b.motivo : null, ...falhas.map((c) => c.motivo)].filter(Boolean))];
  return el(
    'article',
    { class: `bloco bloco-${b.status}` },
    el('header', { class: 'bloco-topo' }, el('h2', {}, b.titulo), b.id === 'cauc' ? ajudaDoCauc() : null, badge(b.status)),
    b.motivo ? el('p', { class: 'motivo' }, b.mensagem ?? b.motivo) : null,
    repetidas.map((m) => el('p', { class: 'motivo' }, m)),
    b.aviso ? el('p', { class: 'aviso' }, b.aviso) : null,
    avisoDoCache
      ? el('p', { class: 'aviso so-simplificado' }, String(avisoDoCache.valor).startsWith('Ha uma versao nova')
        ? 'Há um arquivo mais novo que não foi possível baixar; o valor vem de uma cópia baixada antes.'
        : 'Não foi possível conferir se há um arquivo mais novo; o valor vem de uma cópia baixada antes.')
      : null,
    b.campos.map((c) => renderCampo(c, repetidas)),
    tecnicos.length ? detalhesTecnicos(tecnicos) : null,
    b.tabela ? renderTabela(b.tabela) : null,
    renderDetalhes(b.detalhes ?? []),
    b.bruto
      ? el('details', { class: 'so-detalhado' }, el('summary', {}, 'Dados brutos do conector (JSON)'), el('pre', {}, JSON.stringify(b.bruto, null, 2)))
      : null
  );
}

// Registro de irregularidade do Transferegov: bloco separado das outras fontes.
function dataDoEvento(e) {
  const noSistema = e.execucaoNoSistema?.slice(0, 10);
  const extra = noSistema && noSistema !== e.dataInformada ? ` (executado no sistema em ${e.execucaoNoSistema})` : '';
  const rotulo = e.evento === 'Inadimplência Excluída' ? 'Exclusão' : e.evento;
  return `${rotulo} — registrada em ${e.dataInformada ?? 'data não informada'}${extra}`;
}

function renderRegistros(r) {
  const registros = r.registros ?? [];
  return [
    registros.length
      ? el('ul', { class: 'lista-simples' }, registros.map((x) => el('li', {},
          el('p', {}, el('strong', {}, `Data do Registro: ${x.dataDoRegistro} · ${x.situacao}`)),
          el('p', {}, `${x.ente} (CNPJ ${x.cnpj}) · ${x.tipo} · ${x.orgao} · ${x.ato} ${x.numeroDoAto}`),
          x.eventos
            ? el('ul', {}, x.eventos.map((e) => el('li', {}, dataDoEvento(e))))
            : el('p', { class: 'aviso' }, 'Datas dos eventos não obtidas; confira na tela oficial.'))))
      : null,
    el('p', { class: 'dica' }, `${r.fonte}. Consultado em ${formatarData(r.coletadoEm)}. `, linkSeguro(r.url, 'Abrir a tela oficial')),
    el('ul', { class: 'dica' }, (r.cobertura ?? []).map((c) => el('li', {}, c))),
  ];
}

// Consulta automatica ao Transferegov, por codigo IBGE, so nesta pagina (nada e guardado). Acompanha a consulta do
// municipio (avulsa ou em lote) e aparece tambem na lista de selecionados.
const consultasDoTransferegov = new Map(); // codigo -> { estado, resumo }
const ROTULO_DA_CONSULTA = { 'na-fila': 'na fila', consultando: 'consultando…', cancelado: 'consulta cancelada', erro: 'não foi possível consultar' };

function textoDaConsultaAoTransferegov(codigo) {
  const c = consultasDoTransferegov.get(codigo);
  if (!c) return '';
  if (!c.resumo) return `Transferegov (consulta automática): ${ROTULO_DA_CONSULTA[c.estado] ?? c.estado}`;
  const hora = formatarData(c.resumo.coletadoEm);
  return `Transferegov (consulta automática${hora ? `, ${hora}` : ''}): ${c.resumo.texto}`;
}

/** Atualiza no lugar os textos ja desenhados (sem redesenhar a lista nem o editor, para nao tirar o foco). */
function guardarConsultaAoTransferegov(codigo, consulta) {
  consultasDoTransferegov.set(codigo, consulta);
  const texto = textoDaConsultaAoTransferegov(codigo);
  for (const no of $('selecionados').querySelectorAll(`[data-irreg="${codigo}"]`)) no.textContent = texto;
}

/**
 * Bloco do Transferegov no resultado de um municipio. `doLote` = o que o lote ja sabe dele; sem isso (consulta avulsa,
 * ou o lote ainda nao chegou nele), o bloco pede a consulta sozinho, na fila do servidor.
 */
function blocoIrregularidades(codigoIbge, doLote) {
  const selo = el('span', {});
  const corpo = el('div', {});
  const estado = el('p', { class: 'estado', role: 'status' });
  const botao = el('button', { type: 'button', class: 'secundario' }, 'Consultar de novo');

  const desenhar = (dados) => {
    const resumo = dados.resumo;
    selo.replaceChildren(badge(resumo.status));
    estado.textContent = '';
    botao.textContent = dados.status === 'indisponivel' ? 'Tentar de novo' : 'Consultar de novo';
    corpo.replaceChildren(...[
      el('p', {}, el('strong', {}, resumo.texto)),
      ...resumo.avisos.map((a) => el('p', { class: 'aviso' }, a)),
      ...(resumo.detalheTecnico ? [detalhesTecnicos([resumo.detalheTecnico])] : []),
      dados.status === 'indisponivel'
        ? el('p', { class: 'dica' }, linkSeguro(dados.url, 'Abrir a tela oficial'))
        : el('details', {}, el('summary', {}, 'Ver registros do Transferegov'), renderRegistros(dados)),
    ]);
  };

  const consultar = async (novo) => {
    botao.disabled = true;
    corpo.replaceChildren();
    selo.replaceChildren();
    estado.textContent = 'Consultando o Transferegov (um município por vez, cerca de 20 s cada). As outras fontes não dependem disto.';
    guardarConsultaAoTransferegov(codigoIbge, { estado: 'consultando' });
    try {
      const resposta = await fetch(`/api/transferegov-irregularidades?codigo=${encodeURIComponent(codigoIbge)}${novo ? '&novo=1' : ''}`);
      const dados = await resposta.json();
      if (!resposta.ok) throw new Error(dados.mensagem ?? dados.erro ?? `Erro ${resposta.status}.`);
      desenhar(dados);
      guardarConsultaAoTransferegov(codigoIbge, { estado: 'concluido', resumo: dados.resumo });
      if (ultimoLote?.itens.some((i) => i.codigoIbge === codigoIbge)) acompanharLote(); // o lote passa a ter este resultado
    } catch (erro) {
      estado.textContent = `Não foi possível consultar o Transferegov: ${erro.message}`;
      botao.textContent = 'Tentar de novo';
      guardarConsultaAoTransferegov(codigoIbge, { estado: 'erro' });
    } finally {
      botao.disabled = false;
    }
  };
  botao.addEventListener('click', () => consultar(true));

  if (doLote?.dados) desenhar(doLote.dados);
  else if (doLote?.estado === 'cancelado') estado.textContent = 'A consulta deste município ao Transferegov foi cancelada com o lote.';
  else consultar(false);

  return el('article', { class: 'bloco' },
    el('header', { class: 'bloco-topo' }, el('h2', {}, 'Transferegov — registro de irregularidades'), selo),
    estado, corpo, botao);
}

function renderResultado(r, secao = $('resultado')) {
  const m = r.municipio;
  const titulo = m ? `${m.nome} — ${m.uf}` : `Município ${r.codigoIbge}`;
  secao.replaceChildren(
    el(
      'div',
      { class: 'cabecalho' },
      el('h2', {}, titulo),
      el('p', { class: 'sub so-detalhado' }, `Código IBGE ${r.codigoIbge} · consulta feita em ${formatarData(r.geradoEm)} (${(r.duracaoMs / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s)`)
    ),
    el('div', { class: 'grade' },
      r.blocos.filter((b) => b.id !== 'pendencias').map(renderBloco),
      blocoIrregularidades(r.codigoIbge, r.transferegov),
      r.blocos.filter((b) => b.id === 'pendencias').map(renderBloco))
  );
}

let consultaEmAndamento = false;

async function consultar(codigo) {
  const estado = $('estado');
  consultaEmAndamento = true;
  $('resultado').replaceChildren();
  const inicio = Date.now();
  estado.textContent = 'Consultando as fontes (IBGE, Siconfi, CAPAG, CAUC)…';
  const relogio = setInterval(() => {
    estado.textContent = `Consultando as fontes (IBGE, Siconfi, CAPAG, CAUC)… ${Math.round((Date.now() - inicio) / 1000)} s`;
  }, 1000);

  try {
    const resposta = await fetch(`/api/consulta?codigo=${encodeURIComponent(codigo)}`);
    const corpo = await resposta.json();
    if (!resposta.ok) {
      estado.textContent = corpo.erro ?? `Erro ${resposta.status}.`;
      return;
    }
    estado.textContent = '';
    renderResultado(corpo);
    return true;
  } catch (erro) {
    estado.textContent = `Não foi possível consultar: ${erro.message}`;
  } finally {
    clearInterval(relogio);
    consultaEmAndamento = false;
  }
}

/**
 * Consulta um municipio a partir da busca ou da selecao, uma por vez. O recado aparece em `idDoEstado`, perto do botao
 * clicado; ao terminar, a tela vai ate o resultado.
 */
async function consultarMunicipio(m, idDoEstado) {
  const aviso = $(idDoEstado);
  if (consultaEmAndamento) {
    aviso.textContent = 'Já há uma consulta em andamento. Espere ela terminar para consultar outro município.';
    return;
  }
  const recado = `Consultando as fontes de ${m.nome} (${m.uf}). O resultado abre no fim da página.`;
  aviso.textContent = recado;
  if (await consultar(m.codigoIbge)) rotasJuntoComAConsulta([m]);
  if (aviso.textContent === recado) aviso.textContent = '';
  $('estado').scrollIntoView({ block: 'start' });
}

function botaoDeConsulta(m, idDoEstado) {
  const botao = el('button', { type: 'button', class: 'secundario', 'aria-label': `Consultar as fontes: ${rotuloMunicipio(m)}` }, 'Consultar');
  botao.addEventListener('click', () => consultarMunicipio(m, idDoEstado));
  return botao;
}

// ======================================================================
// Etapa 2: busca de municipios e selecao de varios. Buscar e selecionar nao
// consultam as fontes: a consulta so roda quando a pessoa clica em "Consultar".
// ======================================================================

// A selecao e guardada pelo servidor local, num arquivo deste computador (GET/PUT /api/selecao). A chave abaixo e a ANTIGA
// do navegador: so e lida para trazer, uma unica vez, uma selecao feita antes disso; e removida depois de a gravacao ser
// confirmada. Nada e mais gravado no navegador.
const CHAVE_SELECAO = 'municipiosSelecionados.v1';
const MAXIMO_SELECIONADOS = 100;
let selecionados = [];
let selecaoCarregada = false; // ate carregar, nada muda nem e gravado (nao sobrescrever a lista salva com uma vazia)
let selecaoGravavel = false;
let migracaoPendente = false;
let falhaAoSalvar = false;
let filaDeGravacao = Promise.resolve(); // uma gravacao por vez, na ordem das mudancas
let ultimosResultados = [];
let buscaAtual = 0;
let temporizadorDaBusca = null;
let temporizadorDoLimpar = null;

function selecaoValida(m) {
  return (
    m &&
    typeof m.codigoIbge === 'string' && /^\d{7}$/.test(m.codigoIbge) &&
    typeof m.nome === 'string' && m.nome.length > 0 && m.nome.length <= 100 &&
    typeof m.uf === 'string' && /^[A-Z]{2}$/.test(m.uf)
  );
}

function normalizarSelecao(lista) {
  const vistos = new Set();
  return lista
    .filter(selecaoValida)
    .filter((m) => !vistos.has(m.codigoIbge) && vistos.add(m.codigoIbge))
    .slice(0, MAXIMO_SELECIONADOS)
    .map((m) => ({ codigoIbge: m.codigoIbge, nome: m.nome, uf: m.uf, ufNome: typeof m.ufNome === 'string' ? m.ufNome.slice(0, 50) : '' }));
}

function lerSelecaoAntigaDoNavegador() {
  try {
    const salvo = JSON.parse(localStorage.getItem(CHAVE_SELECAO) ?? '[]');
    return Array.isArray(salvo) ? normalizarSelecao(salvo) : [];
  } catch {
    return [];
  }
}

function removerSelecaoAntigaDoNavegador() {
  try {
    localStorage.removeItem(CHAVE_SELECAO);
  } catch {
    // Sem armazenamento local: nada a remover.
  }
}

/**
 * Os avisos da selecao que vem do servidor citam o nome e o caminho do arquivo (preferencias\selecao-municipios...json).
 * Na visualizacao simplificada a explicacao fica e o nome e o caminho saem; a detalhada mostra a mensagem completa.
 * So apresentacao: o servidor, a quarentena e a recuperacao do arquivo nao mudam.
 */
function semNomeDoArquivoDaSelecao(texto) {
  return texto
    .replace(/Ele foi guardado como preferencias\\[A-Za-z0-9_.-]+\.json/g, 'Ele foi guardado à parte, para análise,')
    .replace(/ \(preferencias\\[A-Za-z0-9_.-]+\.json: /g, ' (')
    .replace(/ \(preferencias\\[A-Za-z0-9_.-]+\.json\)/g, '')
    .replace(/preferencias\\[A-Za-z0-9_.-]+\.json/g, 'o arquivo da seleção');
}

/** Aviso fixo da selecao; `acao` ('carregar' ou 'salvar') mostra o botao de tentar de novo. */
function avisarSelecao(texto, acao = null) {
  const aviso = $('sel-aviso');
  const completo = texto ?? '';
  const simplificado = semNomeDoArquivoDaSelecao(completo);
  if (simplificado === completo) aviso.textContent = completo; // sem nome de arquivo: um texto so, como antes
  else aviso.replaceChildren(el('span', { class: 'so-detalhado' }, completo), el('span', { class: 'so-simplificado' }, simplificado));
  aviso.hidden = !texto;
  const botao = $('sel-tentar');
  botao.hidden = !acao;
  botao.textContent = acao === 'carregar' ? 'Tentar carregar de novo' : 'Tentar salvar de novo';
  botao.dataset.acao = acao ?? '';
}

/** Envia a lista atual. Quem chama nao precisa esperar; falhas viram aviso e a selecao continua na tela. */
function salvarSelecao() {
  if (!selecaoCarregada || !selecaoGravavel) return filaDeGravacao;
  const municipios = selecionados.map((m) => ({ codigoIbge: m.codigoIbge, nome: m.nome, uf: m.uf, ufNome: m.ufNome ?? '' }));
  filaDeGravacao = filaDeGravacao.then(() => enviarSelecao(municipios));
  return filaDeGravacao;
}

async function enviarSelecao(municipios) {
  if (!selecaoGravavel) return false;
  try {
    const resposta = await fetch('/api/selecao', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ municipios }),
      keepalive: true, // a ultima mudanca segue mesmo que a janela feche em seguida
    });
    const corpo = await resposta.json().catch(() => ({}));
    if (!resposta.ok) {
      if (corpo.codigo === 'VERSAO_DESCONHECIDA') selecaoGravavel = false;
      throw new Error(corpo.erro ?? `Erro ${resposta.status}.`);
    }
    if (migracaoPendente) {
      migracaoPendente = false;
      removerSelecaoAntigaDoNavegador();
    }
    if (falhaAoSalvar) {
      falhaAoSalvar = false;
      avisarSelecao(null);
    }
    if (corpo.aviso) avisarSelecao(corpo.aviso);
    return true;
  } catch (erro) {
    falhaAoSalvar = true;
    avisarSelecao(
      `A seleção NÃO foi salva. ${erro.message} Ela continua nesta janela, e o que estava guardado não foi substituído.`,
      selecaoGravavel ? 'salvar' : null
    );
    return false;
  }
}

async function carregarSelecao() {
  avisarSelecao(null);
  $('sel-estado').textContent = 'Carregando a seleção salva…';
  let corpo;
  try {
    const resposta = await fetch('/api/selecao');
    corpo = await resposta.json();
    if (!resposta.ok || !Array.isArray(corpo.municipios)) throw new Error(corpo.erro ?? `Erro ${resposta.status}`);
  } catch (erro) {
    $('sel-estado').textContent = '';
    avisarSelecao(
      `Não foi possível carregar a seleção salva (${erro.message}). Nada foi alterado; os botões de seleção ficam desativados até carregar.`,
      'carregar'
    );
    return;
  }
  selecionados = normalizarSelecao(corpo.municipios);
  selecaoGravavel = corpo.gravavel === true;
  selecaoCarregada = true;
  $('sel-estado').textContent = '';
  avisarSelecao(corpo.aviso);

  // Migracao (so quando ainda nao existe arquivo): a selecao antiga do navegador vai para o servidor.
  let antiga = [];
  if (selecaoGravavel && corpo.existe === false) {
    const semPrefeitura = new Set(corpo.semPrefeitura ?? []);
    antiga = lerSelecaoAntigaDoNavegador().filter((m) => !semPrefeitura.has(m.codigoIbge));
  }
  if (antiga.length > 0) {
    selecionados = antiga;
    migracaoPendente = true;
  }
  renderTudo();
  if (migracaoPendente && (await salvarSelecao())) {
    $('sel-estado').textContent = `Seleção guardada antes no navegador trazida para este computador (${antiga.length}).`;
  }
}

function tentarSelecaoDeNovo() {
  const acao = $('sel-tentar').dataset.acao;
  if (acao === 'carregar') carregarSelecao();
  else if (acao === 'salvar') salvarSelecao();
}

const estaSelecionado = (codigo) => selecionados.some((m) => m.codigoIbge === codigo);

function rotuloMunicipio(m) {
  return `${m.nome} (${m.uf}), código ${m.codigoIbge}`;
}

function linhaDeMunicipio(m, botao, extra = null) {
  return el(
    'li',
    {},
    el(
      'div',
      { class: 'info' },
      el('span', { class: 'nome' }, m.nome),
      el('span', { class: 'chip', title: m.ufNome || null }, m.uf),
      el('span', { class: 'chip cod so-detalhado', title: 'Código IBGE' }, m.codigoIbge),
      extra
    ),
    botao
  );
}

function renderResultados() {
  const lista = $('resultados');
  lista.replaceChildren(
    ...ultimosResultados.map((m) => {
      if (m.semPrefeitura) {
        // Sem botao: a unidade aparece na busca, mas nao pode ser selecionada.
        return el(
          'li',
          { class: 'sem-prefeitura' },
          el(
            'div',
            { class: 'info' },
            el('span', { class: 'nome' }, m.nome),
            el('span', { class: 'chip', title: m.ufNome || null }, m.uf),
            el('span', { class: 'chip cod so-detalhado', title: 'Código IBGE' }, m.codigoIbge),
            el('span', { class: 'chip chip-aviso' }, 'Sem prefeitura'),
            el('p', { class: 'explicacao' }, m.motivoSemPrefeitura ?? 'Esta unidade do IBGE não tem prefeitura e não pode ser selecionada.')
          )
        );
      }
      const marcado = estaSelecionado(m.codigoIbge);
      const botao = el(
        'button',
        {
          type: 'button',
          class: 'secundario',
          'aria-pressed': marcado ? 'true' : 'false',
          disabled: selecaoCarregada ? null : 'disabled',
          'aria-label': `${marcado ? 'Remover da seleção' : 'Adicionar à seleção'}: ${rotuloMunicipio(m)}`,
        },
        marcado ? 'Selecionado ✓' : 'Adicionar'
      );
      botao.addEventListener('click', () => alternar(m));
      return linhaDeMunicipio(m, el('div', { class: 'acoes' }, botao, botaoDeConsulta(m, 'busca-estado')));
    })
  );
}

function renderSelecionados() {
  atualizarBotaoDoLote();
  if (typeof rotasAoMudarSelecao === 'function') rotasAoMudarSelecao();
  $('contagem').textContent = `(${selecionados.length})`;
  $('sel-vazio').hidden = !selecaoCarregada || selecionados.length > 0;
  $('limpar').hidden = selecionados.length === 0;
  $('selecionados').replaceChildren(
    ...selecionados.map((m) => {
      const botao = el(
        'button',
        { type: 'button', class: 'secundario', 'data-acao': 'remover', 'data-codigo': m.codigoIbge, 'aria-label': `Remover da seleção: ${rotuloMunicipio(m)}` },
        'Remover'
      );
      botao.addEventListener('click', () => remover(m.codigoIbge, true));
      return linhaDeMunicipio(m, el('div', { class: 'acoes' }, botaoDeConsulta(m, 'sel-estado'), botao),
        el('div', { class: 'dica irreg-resumo', 'data-irreg': m.codigoIbge }, textoDaConsultaAoTransferegov(m.codigoIbge)));
    })
  );
}

function renderTudo() {
  renderResultados();
  renderSelecionados();
}

function alternar(m) {
  if (!selecaoCarregada) return;
  if (m.semPrefeitura) return; // defesa: unidades sem prefeitura nunca entram na selecao
  if (estaSelecionado(m.codigoIbge)) {
    remover(m.codigoIbge, false);
    return;
  }
  if (selecionados.length >= MAXIMO_SELECIONADOS) {
    $('sel-estado').textContent = `Limite de ${MAXIMO_SELECIONADOS} municípios por seleção nesta versão. Remova algum para adicionar outro.`;
    return;
  }
  $('sel-estado').textContent = '';
  selecionados.push({ codigoIbge: m.codigoIbge, nome: m.nome, uf: m.uf, ufNome: m.ufNome ?? '' });
  salvarSelecao();
  renderTudo();
  $('sel-estado').textContent = `${m.nome} (${m.uf}) adicionado. Total: ${selecionados.length}.`;
}

function remover(codigo, veioDaLista) {
  if (!selecaoCarregada) return;
  const indice = selecionados.findIndex((m) => m.codigoIbge === codigo);
  if (indice === -1) return;
  // Posicao na lista, para devolver o foco ao "Remover" vizinho.
  const botoesDeRemover = () => [...$('selecionados').querySelectorAll('[data-acao="remover"]')];
  const posicao = botoesDeRemover().findIndex((b) => b.getAttribute('data-codigo') === codigo);
  const [removido] = selecionados.splice(indice, 1);
  salvarSelecao();
  renderTudo();
  $('sel-estado').textContent = `${removido.nome} (${removido.uf}) removido. Total: ${selecionados.length}.`;
  if (veioDaLista) {
    // Mantem o foco no teclado: proximo "Remover", o anterior, ou o titulo.
    const botoes = botoesDeRemover();
    const alvo = botoes[Math.min(Math.max(posicao, 0), botoes.length - 1)];
    (alvo ?? $('t-sel')).focus();
  }
}

function limparTudo() {
  if (!selecaoCarregada) return;
  const botao = $('limpar');
  if (!botao.dataset.confirmar) {
    botao.dataset.confirmar = '1';
    botao.textContent = `Confirmar: remover ${selecionados.length}?`;
    botao.classList.add('perigo');
    temporizadorDoLimpar = setTimeout(restaurarBotaoLimpar, 4000);
    return;
  }
  clearTimeout(temporizadorDoLimpar);
  const quantos = selecionados.length;
  selecionados = [];
  salvarSelecao();
  restaurarBotaoLimpar();
  renderTudo();
  $('sel-estado').textContent = `${quantos} município(s) removido(s). Seleção vazia.`;
  $('t-sel').focus();
}

function restaurarBotaoLimpar() {
  const botao = $('limpar');
  delete botao.dataset.confirmar;
  botao.classList.remove('perigo');
  botao.textContent = 'Remover todos';
}

/** Tira da selecao salva qualquer unidade sem prefeitura (ex.: selecao antiga). */
function purgarSemPrefeitura(semPrefeitura) {
  const codigos = new Set(semPrefeitura.map((u) => u.codigoIbge));
  const antes = selecionados.length;
  selecionados = selecionados.filter((m) => !codigos.has(m.codigoIbge));
  if (selecionados.length !== antes) {
    salvarSelecao();
    renderTudo();
    $('sel-estado').textContent = `${antes - selecionados.length} unidade(s) sem prefeitura foram retiradas da seleção salva.`;
  }
}

function mostrarMeta(meta) {
  if (!meta) return;
  const coleta = formatarData(meta.dataColeta);
  const origem = { api: 'IBGE (agora)', arquivo: 'cache em arquivo', memoria: 'cache em memória', 'cache-antigo': 'cache antigo' }[meta.origem] ?? meta.origem;
  const semPrefeitura = meta.semPrefeitura?.length ?? 0;
  let texto =
    `Lista do IBGE (API de Localidades): ${meta.total.toLocaleString('pt-BR')} registros, dos quais ` +
    `${(meta.totalComPrefeitura ?? meta.total).toLocaleString('pt-BR')} municípios com prefeitura selecionáveis` +
    (semPrefeitura > 0 ? ` e ${semPrefeitura} sem prefeitura (${meta.semPrefeitura.map((u) => `${u.nome}-${u.uf}`).join(', ')})` : '') +
    `. Coletada em ${coleta}; origem: ${origem}.`;
  // O texto tecnico (totais, coleta, origem do cache) so aparece no modo detalhado; o aviso de lista desatualizada,
  // que e importante, aparece nos dois.
  $('busca-meta').textContent = texto;
  const aviso = $('busca-aviso');
  aviso.textContent = meta.desatualizado ? `ATENÇÃO: lista desatualizada. ${meta.mensagemDesatualizado ?? meta.motivoDesatualizado ?? ''}`.trim() : '';
  if (meta.desatualizado && meta.mensagemDesatualizado) $('busca-meta').append(detalhesTecnicos([meta.motivoDesatualizado]));
  aviso.hidden = !meta.desatualizado;
}

async function buscarMunicipios() {
  const numero = ++buscaAtual;
  const texto = $('busca').value.trim();
  const uf = $('uf').value;
  const estado = $('busca-estado');

  if (!texto && !uf) {
    ultimosResultados = [];
    renderResultados();
    estado.textContent = 'Digite um nome ou código, ou escolha uma UF.';
    return;
  }

  estado.textContent = 'Buscando…';
  try {
    const parametros = new URLSearchParams({ busca: texto, uf });
    const resposta = await fetch(`/api/municipios?${parametros}`);
    const corpo = await resposta.json();
    if (numero !== buscaAtual) return;
    if (!resposta.ok) {
      ultimosResultados = [];
      renderResultados();
      estado.textContent = corpo.mensagem ?? corpo.erro ?? `Erro ${resposta.status}.`;
      $('busca-meta').replaceChildren(...(corpo.mensagem ? [detalhesTecnicos([corpo.erro])] : []));
      return;
    }
    ultimosResultados = corpo.itens;
    renderResultados();
    mostrarMeta(corpo.meta);
    if (corpo.total === 0) estado.textContent = 'Nenhum município encontrado. Confira a grafia ou a UF.';
    else if (corpo.total > corpo.itens.length) {
      estado.textContent = `Mostrando ${corpo.itens.length} de ${corpo.total.toLocaleString('pt-BR')} resultados. Refine a busca (nome, código ou UF) para ver os demais.`;
    } else estado.textContent = `${corpo.total} resultado(s).`;
  } catch (erro) {
    if (numero === buscaAtual) estado.textContent = `Não foi possível buscar: ${erro.message}`;
  }
}

function agendarBusca() {
  clearTimeout(temporizadorDaBusca);
  temporizadorDaBusca = setTimeout(buscarMunicipios, 250);
}

async function carregarUfs() {
  try {
    const resposta = await fetch('/api/ufs');
    const corpo = await resposta.json();
    if (!resposta.ok) throw new Error(corpo.mensagem ?? corpo.erro ?? `Erro ${resposta.status}`);
    $('uf').append(...corpo.ufs.map((u) => el('option', { value: u.sigla }, `${u.sigla} — ${u.nome}`)));
    mostrarMeta(corpo.meta);
    purgarSemPrefeitura(corpo.meta.semPrefeitura ?? []);
  } catch (erro) {
    $('busca-estado').textContent = `Lista de municípios indisponível: ${erro.message}`;
  }
}

// ======================================================================
// Etapa 3: consulta em lote dos selecionados, com progresso. So roda quando o
// usuario clica, e so para os municipios selecionados (limite do servidor).
// ======================================================================

let limitesDoLote = { maximo: 30, concorrencia: 2 };
let loteAtualId = null;
let loteEmAndamento = false;
let temporizadorDoLote = null;
let ultimaImpressaoDoLote = '';

const FONTES_DO_LOTE = [
  ['ibge', 'IBGE'],
  ['siconfi', 'Siconfi'],
  ['capag', 'CAPAG'],
  ['cauc', 'CAUC'],
];

// A selecao pode ter ate 100 municipios e um lote aceita ate `limitesDoLote.maximo`: acima disso a pessoa escolhe qual parte
// da lista consultar agora, sem tirar ninguem da selecao salva. Continua um lote por vez, so no clique.
let grupoDoLote = 0;
let opcoesDeGrupoNaTela = '';

function gruposDoLote() {
  const grupos = [];
  for (let i = 0; i < selecionados.length; i += limitesDoLote.maximo) grupos.push(selecionados.slice(i, i + limitesDoLote.maximo));
  return grupos;
}

function atualizarBotaoDoLote() {
  const total = selecionados.length;
  const grupos = gruposDoLote();
  if (grupoDoLote >= grupos.length) grupoDoLote = 0;
  const dividido = grupos.length > 1;
  $('lote-grupo-area').hidden = !dividido;
  const escolha = $('lote-grupo');
  escolha.disabled = loteEmAndamento;
  const rotulos = dividido
    ? grupos.map((g, i) => {
        const inicio = i * limitesDoLote.maximo;
        const faixa = g.length === 1 ? `${inicio + 1}: ${g[0].nome} (${g[0].uf})` : `${inicio + 1} a ${inicio + g.length}: de ${g[0].nome} (${g[0].uf}) a ${g.at(-1).nome} (${g.at(-1).uf})`;
        return faixa;
      })
    : [];
  // As opcoes so sao refeitas quando mudam (esta funcao roda a cada atualizacao do lote).
  if (opcoesDeGrupoNaTela !== JSON.stringify(rotulos)) {
    opcoesDeGrupoNaTela = JSON.stringify(rotulos);
    escolha.replaceChildren(...rotulos.map((rotulo, i) => el('option', { value: String(i) }, rotulo)));
  }
  escolha.value = String(grupoDoLote);
  $('lote-grupo-dica').textContent = dividido
    ? `Você tem ${total} selecionados e cada lote consulta até ${limitesDoLote.maximo}. Consulte uma parte por vez: ao começar a seguinte, os resultados da anterior saem da tela. A seleção não muda.`
    : '';
  const botao = $('lote-iniciar');
  botao.textContent = dividido ? `Consultar ${grupos[grupoDoLote].length} de ${total} selecionados` : `Consultar selecionados (${total})`;
  botao.disabled = loteEmAndamento || total === 0;
}

function celulaDaFonte(item, idDaFonte, idDoLote) {
  if (item.estado === 'aguardando') return el('td', {}, el('span', { class: 'badge badge-pendente' }, 'aguardando'));
  if (item.estado === 'consultando') return el('td', {}, el('span', { class: 'badge badge-parcial' }, 'consultando…'));
  if (item.estado === 'cancelado') return el('td', {}, el('span', { class: 'badge badge-pendente' }, 'cancelado'));
  // Frase fixa no mouse: o texto bruto do erro so vai para os "Detalhes tecnicos" da linha (modo detalhado).
  if (item.estado === 'erro') return el('td', { title: 'Não foi possível consultar este município.' }, el('span', { class: 'badge badge-indisponivel' }, 'erro'));
  const fonte = item.fontes?.[idDaFonte];
  if (!fonte) return el('td', {}, '—');
  // A frase simples fica escrita na celula (nao so no mouse); o motivo tecnico aparece em "Ver detalhes", no modo detalhado.
  return el('td', { class: fonte.mensagem ? 'fonte-com-aviso' : null }, badge(fonte.status, `${idDoLote}|${item.codigoIbge}|${idDaFonte}`), fonte.mensagem ? el('div', { class: 'dica' }, fonte.mensagem) : null);
}

function celulaDoTransferegov(item, idDoLote) {
  const t = item.transferegov;
  if (!t) return el('td', {}, '—');
  if (!t.resumo) return el('td', {}, el('span', { class: 'badge badge-pendente' }, ROTULO_DA_CONSULTA[t.estado] ?? t.estado));
  return el('td', { class: 'irreg-celula', title: t.resumo.avisos.join(' ') || null }, badge(t.resumo.status, `${idDoLote}|${item.codigoIbge}|transferegov`), el('div', {}, t.resumo.texto));
}

let ultimoLote = null;

// Aviso de exportacoes com MAIS de 90 dias (Kit LGPD, Fase 4, decisao 1). So informativo: lista nome e data,
// nao abre os arquivos e NAO oferece botao para apagar (a exclusao manual aguarda a revisao juridica).
const MAXIMO_DE_EXPORTACOES_ANTIGAS_LISTADAS = 20;

// A pasta exportacoes/ ainda pode ter planilhas de versoes anteriores e os relatorios da busca de dados pessoais. O
// aplicativo nao gera, baixa nem apaga planilhas: so avisa dos arquivos antigos.
const TIPO_RELATORIO_DE_BUSCA = 'relatorio-de-busca';
const ehRelatorioDeBusca = (a) => a.tipo === TIPO_RELATORIO_DE_BUSCA;

async function verificarExportacoesAntigas() {
  const alvo = $('exportacoes-antigas');
  let lista;
  try {
    const resposta = await fetch('/api/exportacoes');
    if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
    lista = await resposta.json();
  } catch {
    alvo.replaceChildren(el('p', { class: 'dica' }, 'Não foi possível verificar se há exportações antigas nesta pasta.'));
    return;
  }
  if (!lista.total) { alvo.replaceChildren(); return; }
  const prazo = lista.prazoEmDias;
  // Sem relatorios de busca na pasta, o aviso e o de sempre (so planilhas do Excel); com eles, o texto identifica os dois tipos.
  const relatorios = (lista.arquivos ?? []).filter(ehRelatorioDeBusca);
  const temRelatorios = relatorios.length > 0;
  if (!lista.antigas) {
    alvo.replaceChildren(temRelatorios
      ? el('p', { class: 'dica so-detalhado' }, `${lista.total} arquivo(s) na pasta de exportações (${lista.total - relatorios.length} planilha(s) do Excel e ${relatorios.length} relatório(s) de busca de dados pessoais); nenhum com mais de ${prazo} dias.`)
      : el('p', { class: 'dica so-detalhado' }, `${lista.total} exportação(ões) do Excel neste computador; nenhuma com mais de ${prazo} dias.`));
    return;
  }
  const antigas = lista.arquivos.filter((a) => a.antiga);
  const relatoriosAntigos = antigas.filter(ehRelatorioDeBusca).length;
  const itens = antigas.slice(0, MAXIMO_DE_EXPORTACOES_ANTIGAS_LISTADAS).map((a) =>
    el('li', {},
      ehRelatorioDeBusca(a) ? 'Relatório de busca de dados pessoais — ' : null, // o tipo aparece nos dois modos
      el('span', { class: 'so-detalhado' }, `${a.nome} — `), // o nome do arquivo so no detalhado
      `${new Date(a.modificadoEm).toLocaleDateString('pt-BR')} (há ${a.idadeEmDias} dias)`));
  const resto = antigas.length - itens.length;
  alvo.replaceChildren(el('div', { class: 'aviso-guarda', role: 'note' },
    el('strong', {}, temRelatorios
      ? `${antigas.length} arquivo(s) com mais de ${prazo} dias nesta pasta de exportações (de ${lista.total} no total): ${antigas.length - relatoriosAntigos} planilha(s) do Excel e ${relatoriosAntigos} relatório(s) de busca de dados pessoais.`
      : `${antigas.length} exportação(ões) do Excel com mais de ${prazo} dias nesta pasta (de ${lista.total} no total).`),
    el('p', {}, 'Esses arquivos ficam neste computador, na pasta exportacoes/, e podem conter informação comercial e nomes de responsáveis. ' +
      'O aplicativo não apaga nada sozinho e ainda não oferece exclusão. Cópias baixadas, enviadas por e-mail ou guardadas em outro lugar não aparecem nesta lista.'),
    temRelatorios ? el('p', {}, 'Os relatórios de busca de dados pessoais trazem os campos das conferências que casaram com a busca (o termo pesquisado não é gravado). Mantenha o acesso a eles restrito. O aplicativo não abre esses arquivos e não os remove.') : null,
    el('ul', { class: 'lista-simples' }, ...itens),
    resto > 0 ? el('p', {}, `E mais ${resto} arquivo(s) antigo(s).`) : null));
}

// Aviso de arquivos em quarentena (Kit LGPD, Fase 4): so nome, origem e data; nao abre, nao restaura e nao apaga.
const MAXIMO_DE_ARQUIVOS_EM_QUARENTENA_LISTADOS = 20;
const ORIGEM_DA_QUARENTENA = { conferencias: 'conferências manuais', contador: 'contador do Google' };

async function verificarQuarentena() {
  const alvo = $('quarentena-antiga');
  let corpo;
  try {
    const resposta = await fetch('/api/quarentena');
    if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
    corpo = await resposta.json();
  } catch {
    alvo.replaceChildren(el('p', { class: 'dica' }, 'Não foi possível verificar os arquivos em quarentena.'));
    return;
  }
  if (!corpo.total) { alvo.replaceChildren(); return; }
  const prazo = corpo.prazoEmDias;
  if (!corpo.antigos) {
    alvo.replaceChildren(el('p', { class: 'dica so-detalhado' }, `${corpo.total} arquivo(s) em quarentena na pasta dados/; nenhum com mais de ${prazo} dias.`));
    return;
  }
  const antigos = corpo.arquivos.filter((a) => a.antigo);
  const itens = antigos.slice(0, MAXIMO_DE_ARQUIVOS_EM_QUARENTENA_LISTADOS).map((a) => {
    const origem = ORIGEM_DA_QUARENTENA[a.origem] ?? a.origem;
    // O nome do arquivo so no detalhado; no simplificado a linha comeca pela origem.
    return el('li', {},
      el('span', { class: 'so-detalhado' }, `${a.nome} (${origem})`),
      el('span', { class: 'so-simplificado' }, origem),
      ` — em quarentena desde ${new Date(a.quarentenaEm).toLocaleDateString('pt-BR')} (há ${a.idadeEmDias} dias)`);
  });
  const resto = antigos.length - itens.length;
  alvo.replaceChildren(el('div', { class: 'aviso-guarda', role: 'note' },
    el('strong', {}, `${antigos.length} arquivo(s) em quarentena com mais de ${prazo} dias na pasta dados/ (de ${corpo.total} no total).`),
    el('p', {}, 'São arquivos que estavam inválidos e foram separados para análise; podem conter os mesmos dados das conferências. ' +
      'O aplicativo não abre, não restaura e não apaga esses arquivos, e ainda não oferece exclusão. Eles ficam neste computador até alguém revisá-los.'),
    el('ul', { class: 'lista-simples' }, ...itens),
    resto > 0 ? el('p', {}, `E mais ${resto} arquivo(s) antigo(s) em quarentena.`) : null));
}

// Versoes anteriores guardavam no navegador o nome de quem conferiu: a chave antiga e removida ao abrir.
try { localStorage.removeItem('manualUltimoResponsavel.v1'); } catch { /* sem armazenamento local: nada a remover */ }

function renderLote(lote) {
  ultimoLote = lote;
  for (const item of lote.itens) {
    // Uma consulta avulsa mais nova ("Consultar de novo") nao e substituida pelo que o lote obteve antes.
    const jaTem = consultasDoTransferegov.get(item.codigoIbge)?.resumo?.coletadoEm;
    if (item.transferegov && !(jaTem && !(item.transferegov.resumo?.coletadoEm >= jaTem))) guardarConsultaAoTransferegov(item.codigoIbge, item.transferegov);
  }
  const impressao = JSON.stringify([lote.estado, lote.itens.map((i) => [i.estado, JSON.stringify(i.fontes), JSON.stringify(i.transferegov)]), lote.arquivosNacionais]);
  const progresso = $('lote-progresso');
  progresso.hidden = false;
  progresso.max = lote.total;
  progresso.value = lote.concluidos;

  const rotulos = { 'em-andamento': 'em andamento', concluido: 'concluído', cancelado: 'cancelado' };
  let texto = `Lote ${rotulos[lote.estado] ?? lote.estado}: ${lote.concluidos} de ${lote.total} municípios`;
  if (lote.estado === 'em-andamento') texto += ` (${lote.emAndamento} sendo consultado(s) agora)`;
  let horarioDoFim = null; // horario em que o lote terminou: so no modo detalhado
  if (lote.estado !== 'em-andamento') {
    texto += `; ${lote.comAlgumaFonteIndisponivel} com alguma fonte indisponível`;
    const comErro = lote.itens.filter((i) => i.estado === 'erro').length;
    if (comErro) texto += `; ${comErro} com erro`;
    if (lote.concluidoEm) {
      texto += '.';
      horarioDoFim = el('span', { class: 'so-detalhado' }, ` Terminou em ${formatarData(lote.concluidoEm)}.`);
    }
  }
  const pendentes = lote.transferegovPendentes ?? 0;
  if (lote.itens.some((i) => i.transferegov)) {
    texto += `${texto.endsWith('.') ? '' : '.'} Transferegov: ${lote.total - pendentes} de ${lote.total} encerrados${pendentes ? ' (um por vez; as outras fontes não esperam por ele)' : ''}.`;
  }
  $('lote-estado').replaceChildren(...[texto, horarioDoFim].filter(Boolean));

  $('lote-cancelar').hidden = lote.estado !== 'em-andamento' && !pendentes;

  if (impressao === ultimaImpressaoDoLote) return; // nada mudou: nao refaz a tabela (preserva o foco)
  ultimaImpressaoDoLote = impressao;

  $('lote-tabela').hidden = false;
  $('lote-corpo').replaceChildren(
    ...lote.itens.map((item) => {
      const detalhes =
        item.estado === 'concluido'
          ? el('button', { type: 'button', class: 'secundario', 'aria-label': `Ver detalhes de ${item.nome} (${item.uf})` }, 'Ver detalhes')
          : null;
      if (detalhes) detalhes.addEventListener('click', () => abrirDetalheDoLote(lote.id, item));
      return el(
        'tr',
        {},
        el('td', {}, el('strong', {}, item.nome), ' ', el('span', { class: 'chip' }, item.uf), ' ', el('span', { class: 'chip cod so-detalhado' }, item.codigoIbge)),
        ...FONTES_DO_LOTE.map(([id]) => celulaDaFonte(item, id, lote.id)),
        celulaDoTransferegov(item, lote.id),
        el('td', {}, el('div', { class: 'acoes' }, detalhes), item.estado === 'erro' && item.erro ? detalhesTecnicos([item.erro]) : null)
      );
    })
  );

  const a = lote.arquivosNacionais;
  const partes = [];
  for (const [chave, nome] of [['capag', 'CAPAG'], ['cauc', 'CAUC']]) {
    const c = a?.[chave];
    if (c?.emCache) partes.push(`${nome}: arquivo coletado em ${formatarData(c.coletadoEm)} (baixado ${c.cargasDeRede} vez(es), reaproveitado ${c.usosDoCache} vez(es))`);
    else if (c?.falhaRecente) partes.push(`${nome}: sem arquivo (${c.falhaRecente})`);
  }
  $('lote-arquivos').textContent = partes.length ? `Arquivos nacionais em cache — ${partes.join(' · ')}.` : '';
}

async function abrirDetalheDoLote(idDoLote, item) {
  const alvo = $('lote-detalhe');
  alvo.textContent = `Carregando detalhes de ${item.nome}…`;
  try {
    const resposta = await fetch(`/api/lotes/${encodeURIComponent(idDoLote)}/municipios/${encodeURIComponent(item.codigoIbge)}`);
    const corpo = await resposta.json();
    if (!resposta.ok) {
      alvo.textContent = corpo.erro ?? `Erro ${resposta.status}.`;
      return;
    }
    renderResultado(corpo, alvo);
    alvo.scrollIntoView({ block: 'start' });
  } catch (erro) {
    alvo.textContent = `Não foi possível abrir os detalhes: ${erro.message}`;
  }
}

async function acompanharLote() {
  clearTimeout(temporizadorDoLote);
  if (!loteAtualId) return;
  try {
    const resposta = await fetch(`/api/lotes/${encodeURIComponent(loteAtualId)}`);
    const lote = await resposta.json();
    if (!resposta.ok) {
      loteEmAndamento = false;
      $('lote-estado').textContent = lote.erro ?? `Erro ${resposta.status}.`;
      atualizarBotaoDoLote();
      return;
    }
    loteEmAndamento = lote.estado === 'em-andamento';
    renderLote(lote);
    atualizarBotaoDoLote();
    if (loteEmAndamento || lote.transferegovPendentes) temporizadorDoLote = setTimeout(acompanharLote, 1000);
  } catch (erro) {
    $('lote-estado').textContent = `Sem resposta do servidor (${erro.message}). Tentando de novo…`;
    temporizadorDoLote = setTimeout(acompanharLote, 3000);
  }
}

async function iniciarLote() {
  const grupo = gruposDoLote()[grupoDoLote] ?? [];
  const codigos = grupo.map((m) => m.codigoIbge);
  $('lote-iniciar').disabled = true;
  $('lote-estado').textContent = 'Iniciando o lote…';
  try {
    const resposta = await fetch('/api/lotes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ codigos }),
    });
    const corpo = await resposta.json();
    if (!resposta.ok) {
      $('lote-estado').textContent = corpo.mensagem ?? corpo.erro ?? `Erro ${resposta.status}.`;
      atualizarBotaoDoLote();
      return;
    }
    loteAtualId = corpo.id;
    loteEmAndamento = true;
    ultimaImpressaoDoLote = '';
    $('lote-detalhe').replaceChildren();
    renderLote(corpo);
    atualizarBotaoDoLote();
    temporizadorDoLote = setTimeout(acompanharLote, 1000);
    rotasJuntoComAConsulta(grupo);
  } catch (erro) {
    $('lote-estado').textContent = `Não foi possível iniciar o lote: ${erro.message}`;
    atualizarBotaoDoLote();
  }
}

async function cancelarLote() {
  if (!loteAtualId) return;
  $('lote-cancelar').disabled = true;
  if (rotasEmAndamento) rotasCancelarConsulta();
  try {
    await fetch(`/api/lotes/${encodeURIComponent(loteAtualId)}/cancelar`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    $('lote-estado').textContent = 'Cancelando: o que já está em andamento termina; o resto não será consultado.';
  } finally {
    $('lote-cancelar').disabled = false;
    acompanharLote();
  }
}

async function carregarLoteInicial() {
  try {
    const resposta = await fetch('/api/lotes');
    const corpo = await resposta.json();
    if (!resposta.ok) return;
    limitesDoLote = corpo.limites ?? limitesDoLote;
    if (corpo.atual) {
      // Retoma o acompanhamento de um lote em andamento (ou mostra o ultimo concluido).
      loteAtualId = corpo.atual.id;
      loteEmAndamento = corpo.atual.estado === 'em-andamento';
      renderLote(corpo.atual);
      if (loteEmAndamento || corpo.atual.transferegovPendentes) temporizadorDoLote = setTimeout(acompanharLote, 1000);
    }
  } catch {
    // Sem lotes anteriores ou servidor indisponivel: a tela segue sem lote.
  }
  atualizarBotaoDoLote();
}

$('lote-iniciar').addEventListener('click', iniciarLote);
$('lote-cancelar').addEventListener('click', cancelarLote);
$('lote-grupo').addEventListener('change', () => {
  grupoDoLote = Number($('lote-grupo').value) || 0;
  atualizarBotaoDoLote();
});

// Sempre comeca simplificada (sem ler nem gravar preferencia); o botao so alterna o modo desta pagina.
$('alternar-visualizacao').addEventListener('click', alternarVisualizacao);
aplicarVisualizacao(MODO_INICIAL);

$('busca').addEventListener('input', agendarBusca);
$('uf').addEventListener('change', buscarMunicipios);
$('limpar').addEventListener('click', limparTudo);

$('sel-tentar').addEventListener('click', tentarSelecaoDeNovo);
// Fechar ou recarregar com lote ou rota em andamento, ou com distancia na tela: o navegador pergunta antes (o texto da
// pergunta e do proprio navegador; a explicacao esta na tela). Nada e guardado.
window.addEventListener?.('beforeunload', (ev) => {
  if (!loteEmAndamento && !rotasEmAndamento && !rotasHaResultadoNaTela()) return;
  ev.preventDefault();
  ev.returnValue = '';
});
renderSelecionados();
carregarSelecao();
carregarUfs();
carregarLoteInicial();
verificarExportacoesAntigas();
verificarQuarentena();

// Rotas pelo Google (so na tela; os resultados nao sao guardados em lugar nenhum).
rotasIniciar(() => selecionados);
