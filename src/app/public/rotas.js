// Rotas ate a capital pelo Google Maps (etapa 6) - SO NA TELA, e todas no painel "Rotas ate a capital". Acompanham cada
// consulta iniciada pela pessoa (um municipio ou lote); o botao do painel refaz as dos selecionados. Carregado ANTES de app.js: so define funcoes;
// `$`, `el` e `formatarData` (de app.js) sao usados quando as funcoes sao chamadas.
//
// REGRAS (termos do Google Maps Platform): o resultado NAO e guardado nem exportado. Ele vive apenas em
// `resultadosRotas` (memoria desta pagina) e some ao recarregar: nada vai para localStorage, sessionStorage,
// IndexedDB, cache do navegador, cookies, arquivo ou servidor. Serve so para EXIBIR: nunca evita uma nova consulta que a
// pessoa iniciar (sem reaproveitamento de resultado, nem aqui nem no servidor). Nao ha mapa. Todo texto entra por textContent.

const resultadosRotas = new Map(); // codigoIbge -> resultado do servidor (SO NA MEMORIA DA PAGINA)
const rotasConsultados = new Map(); // codigo -> municipio, na ordem da primeira consulta (linhas dos nao selecionados)
let rotasObterSelecionados = null;
let rotasEstado = null; // estado devolvido pelo servidor (sem chave)
let rotasEmAndamento = false;
let rotasCancelar = false;
let rotasAbortador = null;
const rotasFila = new Map(); // codigo -> municipio, na ordem em que foi pedido (uma consulta por vez)
let rotasPedidosAutomaticos = Promise.resolve(); // um pedido automatico por vez, para a conta do saldo valer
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

// Consumo de cada rota: e o contador LOCAL do app, nunca a cobranca do Google. Na duvida, conta como consumida.
const ROTAS_NAO_CONSUMIU = 'Não consumiu chamada.';
const ROTAS_CONTADA = 'Chamada contabilizada pelo app; não confirma cobrança do Google.';
const ROTAS_SEM_CONFIRMACAO = 'Considerada consumida pelo app; o Google não confirmou o resultado.';
const ROTAS_SEM_RESPOSTA_DO_APP = 'Considere consumida: o pedido estava em andamento e ficou sem resposta na tela.';
/** `contabilizada` vem do servidor; ausente = a pagina nao recebeu a resposta e nao sabe (incerta). */
function rotasTextoDeConsumo(r) {
  if (r.contabilizada === false) return ROTAS_NAO_CONSUMIU;
  if (r.contabilizada !== true) return ROTAS_SEM_RESPOSTA_DO_APP;
  return ['REDE', 'ERRO_INTERNO'].includes(r.codigo) ? ROTAS_SEM_CONFIRMACAO : ROTAS_CONTADA;
}

/** O que mostrar da rota de um municipio na linha do painel. */
function rotasSituacao(codigo) {
  const s = { capital: '—', distancia: '—', selo: el('span', { class: 'badge badge-pendente' }, 'não consultado'), nota: null, notaEhTecnica: false };
  const andamento = rotasLinhasEmAndamento.get(codigo);
  if (andamento) {
    s.selo = el('span', { class: `badge badge-${andamento === 'consultando' ? 'parcial' : 'pendente'}` }, andamento === 'consultando' ? 'consultando…' : 'aguardando');
    return s;
  }
  const r = resultadosRotas.get(codigo);
  if (!r) return s;
  s.consumo = rotasTextoDeConsumo(r);
  if (r.capital) s.capital = `${r.capital.nome} (${r.capital.uf})`;
  if (r.status === 'ok') {
    s.distancia = rotasFormatarKm(r.distanciaKm);
    s.selo = badge('ok', `rota|${codigo}|${r.consultadoEm}`);
    s.nota = `Consultado em ${rotasDataBr(r.consultadoEm)}.`;
    s.notaEhTecnica = true; // "Consultado em <horario>": so no modo detalhado; motivos e explicacoes ficam nos dois
    return s;
  }
  if (r.status === 'nao_se_aplica') s.selo = el('span', { class: 'badge badge-pendente' }, 'não se aplica');
  else if (r.status === 'indisponivel') s.selo = el('span', { class: 'badge badge-indisponivel' }, 'indisponível');
  s.nota = r.motivo;
  return s;
}

const rotasNota = (s) => (s.nota ? el('div', { class: s.notaEhTecnica ? 'meta so-detalhado' : 'meta' }, s.nota) : null);
const rotasAtribuicao = () => el('span', { class: 'GMP-attribution', translate: 'no' }, 'Google Maps');

function rotasLinhaDoMunicipio(m) {
  const s = rotasSituacao(m.codigoIbge);
  return el('tr', {},
    el('td', {}, el('strong', {}, m.nome), ' ', el('span', { class: 'chip' }, m.uf), ' ', el('span', { class: 'chip cod so-detalhado' }, m.codigoIbge)),
    el('td', {}, s.capital),
    el('td', { class: 'google-celula' }, s.distancia),
    el('td', {}, s.selo, rotasNota(s), s.consumo ? el('div', { class: 'meta consumo' }, s.consumo) : null));
}

const ROTAS_AVISO_DE_PERDA = 'Resultado temporário: ao atualizar ou fechar, ele é apagado, e uma nova consulta pode consumir outra chamada ao Google.';
/** Ha distancia na tela? (app.js usa para o navegador perguntar antes de atualizar ou fechar.) */
const rotasHaResultadoNaTela = () => [...resultadosRotas.values()].some((r) => r.status === 'ok');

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
  $('rotas-perda').textContent = rotasHaResultadoNaTela() ? ROTAS_AVISO_DE_PERDA : '';
  $('rotas-perda').hidden = !rotasHaResultadoNaTela();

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

  // Os selecionados, na ordem da lista, e depois os consultados que nao estao nela: nada de rota fica fora deste painel.
  const linhas = [...selecionados, ...[...rotasConsultados.values()].filter((m) => !selecionados.some((s) => s.codigoIbge === m.codigoIbge))];
  $('rotas-tabela').hidden = linhas.length === 0;
  $('rotas-corpo').replaceChildren(...linhas.map(rotasLinhaDoMunicipio));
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
  rotasEnfileirar(selecionados);
}

const rotasNaoConsultar = (municipios, motivo) => {
  for (const m of municipios) {
    rotasConsultados.set(m.codigoIbge, m);
    resultadosRotas.set(m.codigoIbge, { status: 'nao_consultado', motivo, capital: null, contabilizada: false });
  }
};

function rotasMotivoDeNaoConsultar(e) {
  switch (e?.situacao) {
    case 'desligado': return 'A consulta de rotas está desligada neste computador.';
    case 'sem-chave': return 'A chave do Google não está configurada neste computador.';
    case 'configuracao-invalida': return `A configuração dos limites das rotas é inválida. ${rotasProblemasDaConfiguracao(e)}`;
    case 'bloqueado': return e.contador?.motivo ?? 'O contador de consultas está indisponível.';
    case 'limite-atingido': return `O limite de ${e.limiteMensal} consultas deste mês foi atingido.`;
    default: return 'Não foi possível ler o estado da consulta de rotas.';
  }
}

/** Chamada por app.js quando a pessoa consulta um municipio ou um lote. So nesse caso ha consulta sem o botao do painel. */
function rotasJuntoComAConsulta(municipios) {
  rotasPedidosAutomaticos = rotasPedidosAutomaticos.then(() => rotasPedirAutomaticas(municipios)).catch(() => {});
}

async function rotasPedirAutomaticas(municipios) {
  // Cada consulta iniciada pela pessoa consulta a rota de novo; so o que ja esta NA FILA nao entra duas vezes.
  const faltam = () => municipios.filter((m) => !rotasLinhasEmAndamento.has(m.codigoIbge));
  if (faltam().length === 0) return;
  await rotasCarregarEstado();
  const recusar = (motivo) => {
    // Quando a nova consulta e recusada, o valor que ja esta na tela fica (com a hora dele).
    rotasNaoConsultar(faltam().filter((m) => resultadosRotas.get(m.codigoIbge)?.status !== 'ok'), motivo);
    rotasDesenhar();
  };
  if (rotasEstado?.situacao !== 'pronto') return recusar(rotasMotivoDeNaoConsultar(rotasEstado));
  const novos = faltam();
  const verificacao = await rotasPost('/api/rotas-google/verificar-lote', { codigos: novos.map((m) => m.codigoIbge) });
  if (!verificacao.ok) return recusar(verificacao.corpo.erro ?? `Erro ${verificacao.status}.`);
  const { restantes } = verificacao.corpo;
  if (novos.length + rotasFila.size > restantes) return recusar(`Restam ${restantes} consulta(s) neste mês e há ${rotasFila.size} na fila: estas não foram consultadas.`);
  rotasEnfileirar(novos);
}

function rotasEnfileirar(municipios) {
  for (const m of municipios) {
    rotasConsultados.set(m.codigoIbge, m);
    resultadosRotas.delete(m.codigoIbge);
    rotasFila.set(m.codigoIbge, m);
    rotasLinhasEmAndamento.set(m.codigoIbge, 'aguardando');
  }
  rotasDesenhar();
  if (!rotasEmAndamento) rotasPercorrerFila();
}

/** Uma consulta por vez, sem repetir nenhuma. Recusa do servidor, cota ou chave do Google param a fila inteira. */
async function rotasPercorrerFila() {
  const estado = $('rotas-estado');
  rotasEmAndamento = true;
  rotasCancelar = false;
  rotasAbortador = new AbortController();
  $('rotas-cancelar').disabled = false;
  let feitas = 0;
  let parada = null;
  let semResposta = null; // codigo cujo pedido estava em andamento quando a pessoa cancelou
  try {
    // O Map tambem percorre o que entrar na fila durante o laco.
    for (const [codigo, m] of rotasFila) {
      if (rotasCancelar) break;
      rotasLinhasEmAndamento.set(codigo, 'consultando');
      estado.textContent = `Consultando a rota de ${m.nome} (faltam ${rotasFila.size})… o servidor respeita o ritmo de uma consulta a cada ${(rotasEstado?.intervaloMinimoSegundos ?? 7.5).toLocaleString('pt-BR')} s.`;
      rotasDesenhar();
      const r = await rotasPost(`/api/rotas-google/consulta/${encodeURIComponent(codigo)}`, {});
      if (r.cancelado) { semResposta = codigo; break; }
      rotasFila.delete(codigo);
      rotasLinhasEmAndamento.delete(codigo);
      if (!r.ok) {
        // 4xx/5xx do NOSSO servidor (limite, bloqueio, desligado...): o Google nao foi chamado quando ha `codigo` do erro.
        // Sem `codigo` (ou sem resposta) nao se sabe: conta como consumida.
        parada = r.corpo.erro ?? `Erro ${r.status}.`;
        resultadosRotas.set(codigo, r.corpo.codigo
          ? { status: 'nao_consultado', motivo: parada, capital: null, contabilizada: false }
          : { status: 'indisponivel', motivo: parada, capital: null });
        break;
      }
      resultadosRotas.set(codigo, r.corpo);
      rotasAtualizarUso(r.corpo.consumo);
      feitas += 1;
      if (r.corpo.codigo === 'COTA' || r.corpo.codigo === 'CHAVE') {
        parada = r.corpo.motivo; // as proximas seriam recusadas do mesmo jeito e gastariam o limite
        break;
      }
    }
  } finally {
    const sobra = [...rotasFila.values()].filter((m) => m.codigoIbge !== semResposta);
    if (sobra.length) rotasNaoConsultar(sobra, parada ?? 'Consulta de rota cancelada antes do envio.');
    if (semResposta) resultadosRotas.set(semResposta, { status: 'indisponivel', motivo: 'Consulta cancelada na tela com o pedido em andamento.', capital: null });
    for (const codigo of rotasFila.keys()) rotasLinhasEmAndamento.delete(codigo);
    rotasFila.clear();
    rotasEmAndamento = false;
    rotasAbortador = null;
    if (rotasCancelar) estado.textContent = `Cancelado: ${feitas} município(s) consultado(s).${semResposta ? ' Um pedido estava em andamento.' : ''} Os demais não foram consultados.`;
    else if (parada) estado.textContent = parada;
    else estado.textContent = `Concluído: ${feitas} município(s). Os resultados ficam só nesta página.`;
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
  // Quem esta na fila continua listado; o resto sai junto com os resultados.
  for (const codigo of [...rotasConsultados.keys()]) if (!rotasFila.has(codigo)) rotasConsultados.delete(codigo);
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
