// Rotas ate a capital pelo Google Maps (etapa 6) - SO NA TELA. Carregado ANTES de app.js: so define funcoes;
// `$`, `el` e `formatarData` (de app.js) sao usados quando as funcoes sao chamadas.
//
// REGRAS (termos do Google Maps Platform): o resultado NAO e guardado nem exportado. Ele vive apenas em
// `resultadosRotas` (memoria desta pagina) e some ao recarregar: nada vai para localStorage, sessionStorage,
// IndexedDB, cache do navegador, cookies, arquivo ou servidor. Nao ha mapa. Todo texto entra por textContent.

const resultadosRotas = new Map(); // codigoIbge -> resultado do servidor (SO NA MEMORIA DA PAGINA)
let rotasObterSelecionados = null;
let rotasEstado = null; // estado devolvido pelo servidor (sem chave)
let rotasEmAndamento = false;
let rotasCancelar = false;
let rotasAbortador = null;
const rotasLinhasEmAndamento = new Map(); // codigo -> 'consultando' | 'aguardando' (so para a tela)

function rotasFormatarKm(km) {
  return `${km.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`;
}

function rotasDataBr(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('pt-BR');
}

async function rotasFetch(url, opcoes) {
  try {
    const resposta = await fetch(url, opcoes);
    let corpo = {};
    try { corpo = await resposta.json(); } catch { /* sem corpo */ }
    return { ok: resposta.ok, status: resposta.status, corpo };
  } catch (erro) {
    if (erro?.name === 'AbortError') return { ok: false, status: 0, corpo: { erro: 'Consulta cancelada.' }, cancelado: true };
    return { ok: false, status: 0, corpo: { erro: 'Sem resposta do servidor local.' } };
  }
}

const rotasPost = (url, corpo) => rotasFetch(url, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(corpo ?? {}),
  signal: rotasAbortador?.signal,
});

// Motivos da configuracao dos limites invalida (so nomes de variaveis e regras fixas vindas do servidor; nunca o valor digitado).
function rotasProblemasDaConfiguracao(e) {
  const problemas = e?.configuracao?.valida === false ? (e.configuracao.problemas ?? []) : [];
  return problemas.map((p) => `${p.variavel}: ${p.motivo}`).join(' ');
}

function rotasMensagemDoEstado(e) {
  if (!e) return 'Carregando o estado da consulta de rotas…';
  const problemasDaConfiguracao = rotasProblemasDaConfiguracao(e);
  switch (e.situacao) {
    case 'desligado':
      return `A consulta de rotas pelo Google está DESLIGADA. Ela só é ligada depois de você confirmar, no Google Cloud, as cotas do projeto (por padrão, 100 consultas por dia e 100 por minuto, do projeto inteiro), a franquia disponível e a conta de faturamento (veja docs/app-web-etapa-06.md).${problemasDaConfiguracao ? ` Atenção: a configuração dos limites (.env) está inválida e precisa ser corrigida antes de ligar. ${problemasDaConfiguracao}` : ''}`;
    case 'configuracao-invalida':
      return `A consulta de rotas está BLOQUEADA: a configuração dos limites (.env) é inválida. Nenhuma consulta será feita nem contada até corrigir o arquivo e reiniciar o aplicativo. ${problemasDaConfiguracao}`;
    case 'sem-chave':
      return 'A consulta de rotas está ligada, mas a chave de API do Google não está configurada no servidor. Nenhuma consulta será feita.';
    case 'bloqueado':
      return `A consulta de rotas está BLOQUEADA: ${e.contador?.motivo ?? 'o contador de consultas está indisponível.'} Nenhuma consulta será feita até resolver.`;
    case 'limite-atingido':
      return `O limite de ${e.limiteMensal} consultas deste mês foi atingido. Novas consultas ficam bloqueadas até ${rotasDataBr(e.contador?.reinicioEm)} (início do mês no horário do Pacífico).`;
    default:
      return '';
  }
}

function rotasLinhaDoMunicipio(m) {
  const r = resultadosRotas.get(m.codigoIbge);
  const andamento = rotasLinhasEmAndamento.get(m.codigoIbge);
  let capital = '—';
  let distancia = '—';
  let situacao = el('span', { class: 'badge badge-pendente' }, 'não consultado');
  let nota = null;
  let notaEhTecnica = false; // "Consultado em <horario>": so no modo detalhado; motivos e explicacoes ficam nos dois
  if (andamento === 'consultando') situacao = el('span', { class: 'badge badge-parcial' }, 'consultando…');
  else if (andamento === 'aguardando') situacao = el('span', { class: 'badge badge-pendente' }, 'aguardando');
  else if (r) {
    if (r.capital) capital = `${r.capital.nome} (${r.capital.uf})`;
    if (r.status === 'ok') {
      distancia = rotasFormatarKm(r.distanciaKm);
      situacao = el('span', { class: 'badge badge-ok' }, 'ok');
      nota = `Consultado em ${rotasDataBr(r.consultadoEm)}.`;
      notaEhTecnica = true;
    } else if (r.status === 'nao_se_aplica') {
      situacao = el('span', { class: 'badge badge-pendente' }, 'não se aplica');
      nota = r.motivo;
    } else {
      situacao = el('span', { class: 'badge badge-indisponivel' }, 'indisponível');
      nota = r.motivo;
    }
  }
  return el('tr', {},
    el('td', {}, el('strong', {}, m.nome), ' ', el('span', { class: 'chip' }, m.uf), ' ', el('span', { class: 'chip cod so-detalhado' }, m.codigoIbge)),
    el('td', {}, capital),
    el('td', { class: 'google-celula' }, distancia),
    el('td', {}, situacao, nota ? el('div', { class: notaEhTecnica ? 'meta so-detalhado' : 'meta' }, nota) : null));
}

const rotasOrigemDoValor = (c, campo) => (c.origens?.[campo] === 'informado' ? 'informado no .env' : 'padrão');
const rotasSegundos = (ms) => (ms / 1000).toLocaleString('pt-BR');

/**
 * Parametros ativos das rotas, SO NA VISUALIZACAO DETALHADA (o aviso de configuracao invalida fica nos dois modos, em
 * rotasMensagemDoEstado). Cada linha diz o que e limite LOCAL, o que e valor INFORMADO pelo cliente e o que e cota
 * COMPARTILHADA do projeto. Sem `configuracao` na resposta (servidor antigo), nada e mostrado.
 */
function rotasDesenharParametros(e) {
  const alvo = $('rotas-parametros');
  const c = e?.configuracao;
  if (!c) { alvo.replaceChildren(); return; }
  const titulo = el('strong', {}, 'Parâmetros das rotas neste computador');
  if (!c.valida) {
    alvo.replaceChildren(el('div', { class: 'so-detalhado' }, titulo, el('p', { class: 'dica' }, `Configuração inválida; as rotas ficam bloqueadas até corrigir. ${rotasProblemasDaConfiguracao(e)}`)));
    return;
  }
  const linhas = [
    `Limite mensal local: ${c.limiteMensal} consulta(s) por mês (${rotasOrigemDoValor(c, 'limiteMensal')}; nunca passa de ${c.limiteMaximo}). Vale só para este computador: o contador é independente em cada computador e não limita o total da empresa.`,
    `Instalações ativas informadas: ${c.instalacoesAtivas} (${rotasOrigemDoValor(c, 'instalacoesAtivas')}). Valor informado pelo cliente; o aplicativo não vê os outros computadores.`,
    `Cota por minuto do projeto, informada: ${c.cotaPorMinuto} (${rotasOrigemDoValor(c, 'cotaPorMinuto')}). Valor informado, não verificado nem controlado pelo aplicativo; é do projeto do Google e compartilhada por todos os computadores da empresa.`,
    `Intervalo entre consultas neste computador: ${rotasSegundos(c.intervaloMinimoMs)} s, calculado por 60 × instalações ativas ÷ (0,8 × cota por minuto) = ${rotasSegundos(c.intervaloCalculadoMs)} s${c.peloPiso ? `; como ficou abaixo do mínimo de ${rotasSegundos(c.pisoMs)} s, vale o mínimo` : ''}. Não é configurável diretamente.`,
    `Cota diária do projeto, informada: ${c.cotaDiariaInformada} (${rotasOrigemDoValor(c, 'cotaDiariaInformada')}). Valor informado pelo cliente, só para exibição: não verificado nem controlado pelo aplicativo. É compartilhada por todo o projeto, o aplicativo não vê o uso dos outros computadores, e ela pode bloquear consultas mesmo com saldo mensal aqui.`,
  ];
  alvo.replaceChildren(el('div', { class: 'so-detalhado' }, titulo, el('ul', { class: 'dica lista-simples' }, linhas.map((l) => el('li', {}, l)))));
}

function rotasDesenhar() {
  if (!rotasObterSelecionados) return;
  const selecionados = rotasObterSelecionados();
  const e = rotasEstado;
  const pronto = e?.situacao === 'pronto';
  const maximo = e?.maximoPorLote ?? 30;

  const aviso = $('rotas-aviso');
  const mensagem = rotasMensagemDoEstado(e);
  aviso.textContent = mensagem;
  aviso.hidden = mensagem === '';
  rotasDesenharParametros(e);

  const uso = $('rotas-uso');
  if (e?.contador?.situacao === 'ok') {
    // O saldo e o aviso de que a cota diaria pode bloquear ficam nos dois modos; o horario de referencia e o detalhe das
    // cotas do Google so no detalhado. O texto completo (modo detalhado) e o mesmo de antes.
    uso.replaceChildren(
      'Uso neste mês',
      el('span', { class: 'so-detalhado' }, ' (horário do Pacífico)'),
      `: ${e.contador.contagem} de ${e.limiteMensal} · restam ${e.contador.restantes}.`,
      el('span', { class: 'so-detalhado' }, ` Cotas no Google: ${e.cotasDoGoogle.porDia} por dia e ${e.cotasDoGoogle.porMinuto} por minuto, compartilhadas por todos os computadores da empresa no mesmo projeto do Google (configuradas por você no Google Cloud; o aplicativo não consegue conferi-las).`),
      ' A cota diária do projeto pode bloquear consultas mesmo com saldo mensal neste computador.'
    );
  } else {
    uso.textContent = '';
  }

  const botao = $('rotas-consultar');
  botao.textContent = `Consultar rotas dos selecionados (${selecionados.length})`;
  botao.disabled = !pronto || rotasEmAndamento || selecionados.length === 0 || selecionados.length > maximo;
  if (pronto && selecionados.length > maximo) {
    $('rotas-estado').textContent = `Selecione no máximo ${maximo} municípios por vez (você tem ${selecionados.length}).`;
  }
  $('rotas-cancelar').hidden = !rotasEmAndamento;
  $('rotas-limpar').hidden = resultadosRotas.size === 0 || rotasEmAndamento;

  const tabela = $('rotas-tabela');
  tabela.hidden = selecionados.length === 0;
  $('rotas-corpo').replaceChildren(...selecionados.map(rotasLinhaDoMunicipio));
}

async function rotasCarregarEstado() {
  const { ok, corpo } = await rotasFetch('/api/rotas-google/estado');
  rotasEstado = ok ? corpo : null;
  if (!ok) $('rotas-estado').textContent = corpo.erro ?? 'Não foi possível ler o estado da consulta de rotas.';
  rotasDesenhar();
}

function rotasAtualizarUso(consumo) {
  if (!rotasEstado?.contador || !consumo) return;
  rotasEstado.contador = { ...rotasEstado.contador, contagem: consumo.contagem, restantes: consumo.restantes };
  if (consumo.restantes === 0) rotasEstado.situacao = 'limite-atingido';
}

async function rotasConsultarSelecionados() {
  if (rotasEmAndamento || !rotasObterSelecionados) return;
  const selecionados = rotasObterSelecionados();
  const estado = $('rotas-estado');
  estado.textContent = 'Conferindo o saldo de consultas…';
  const codigos = selecionados.map((m) => m.codigoIbge);

  // 1) O servidor confere o lote INTEIRO antes de qualquer consulta: lote maior que o saldo e recusado por inteiro.
  const verificacao = await rotasPost('/api/rotas-google/verificar-lote', { codigos });
  if (!verificacao.ok) {
    estado.textContent = verificacao.corpo.erro ?? `Erro ${verificacao.status}.`;
    await rotasCarregarEstado();
    return;
  }
  // 2) Confirmacao explicita: cada consulta conta no limite mensal.
  const { quantidade, restantes, limite } = verificacao.corpo;
  const confirmado = window.confirm(
    `Serão feitas até ${quantidade} consulta(s) ao Google Maps (rotas de carro, só distância). Cada tentativa conta no limite mensal de ${limite}; restam ${restantes}. O resultado aparece só nesta página e some ao recarregar. Continuar?`
  );
  if (!confirmado) {
    estado.textContent = 'Nenhuma consulta foi feita.';
    return;
  }

  rotasEmAndamento = true;
  rotasCancelar = false;
  rotasAbortador = new AbortController();
  $('rotas-cancelar').disabled = false;
  for (const c of codigos) resultadosRotas.delete(c);
  for (const c of codigos) rotasLinhasEmAndamento.set(c, 'aguardando');
  rotasDesenhar();

  let feitas = 0;
  try {
    for (const m of selecionados) {
      if (rotasCancelar) break;
      rotasLinhasEmAndamento.set(m.codigoIbge, 'consultando');
      estado.textContent = `Consultando ${m.nome} (${feitas + 1} de ${codigos.length})… o servidor respeita o ritmo de uma consulta a cada ${(rotasEstado?.intervaloMinimoSegundos ?? 7.5).toLocaleString('pt-BR')} s.`;
      rotasDesenhar();
      const r = await rotasPost(`/api/rotas-google/consulta/${encodeURIComponent(m.codigoIbge)}`, {});
      rotasLinhasEmAndamento.delete(m.codigoIbge);
      if (r.cancelado) break;
      if (!r.ok) {
        // 4xx/5xx do NOSSO servidor (limite, bloqueio, desligado...): para tudo e mostra o motivo.
        resultadosRotas.set(m.codigoIbge, { status: 'indisponivel', motivo: r.corpo.erro ?? `Erro ${r.status}.`, capital: null });
        estado.textContent = r.corpo.erro ?? `Erro ${r.status}.`;
        break;
      }
      resultadosRotas.set(m.codigoIbge, r.corpo);
      rotasAtualizarUso(r.corpo.consumo);
      feitas += 1;
      rotasDesenhar();
    }
    if (rotasCancelar) estado.textContent = `Cancelado: ${feitas} município(s) consultado(s). Os demais não foram consultados.`;
    else if (feitas === codigos.length) estado.textContent = `Concluído: ${feitas} município(s). Os resultados ficam só nesta página.`;
  } finally {
    for (const c of codigos) rotasLinhasEmAndamento.delete(c);
    rotasEmAndamento = false;
    rotasAbortador = null;
    await rotasCarregarEstado();
  }
}

function rotasCancelarConsulta() {
  rotasCancelar = true;
  rotasAbortador?.abort();
  $('rotas-cancelar').disabled = true;
}

function rotasLimparResultados() {
  resultadosRotas.clear();
  $('rotas-estado').textContent = 'Resultados removidos desta página.';
  rotasDesenhar();
}

/** Chamada por app.js quando a selecao muda. */
function rotasAoMudarSelecao() {
  rotasDesenhar();
}

function rotasIniciar(obterSelecionados) {
  rotasObterSelecionados = obterSelecionados;
  $('rotas-consultar').addEventListener('click', rotasConsultarSelecionados);
  $('rotas-cancelar').addEventListener('click', rotasCancelarConsulta);
  $('rotas-limpar').addEventListener('click', rotasLimparResultados);
  rotasDesenhar();
  return rotasCarregarEstado();
}
