// Conferencia manual do Transferegov (etapa 5). Carregado ANTES de app.js: este arquivo so define
// funcoes; `$`, `el` e `formatarData` (de app.js) so sao usados quando as funcoes sao chamadas.
// Nada aqui consulta o Transferegov: a pessoa registra o que conferiu. Todo texto entra com
// textContent (via `el`), nunca como HTML montado. O servidor e quem valida; a tela apenas espelha.

const ESTADOS_MANUAIS = ['nao_conferido', 'conferido_sem_ocorrencia', 'conferido_com_ocorrencia', 'nao_foi_possivel_confirmar'];
const ROTULOS_MANUAIS = {
  nao_conferido: 'não conferido',
  conferido_sem_ocorrencia: 'conferido sem ocorrência',
  conferido_com_ocorrencia: 'conferido com ocorrência',
  nao_foi_possivel_confirmar: 'não foi possível confirmar',
};
// Decisao do usuario (Fase 4 do kit LGPD): o navegador NAO lembra mais o ultimo responsavel. A chave antiga,
// gravada por versoes anteriores, e removida ao abrir o aplicativo (computador compartilhado). O nome continua
// sendo digitado no formulario e salvo como parte da conferencia, no servidor local, como antes.
const CHAVE_ANTIGA_DO_RESPONSAVEL = 'manualUltimoResponsavel.v1';

function esquecerResponsavelLembrado() {
  try { localStorage.removeItem(CHAVE_ANTIGA_DO_RESPONSAVEL); } catch { /* sem armazenamento local: nada a remover */ }
}

// Avisos junto aos campos de texto livre (roteiro do produto, Fase 1). So orientam: NAO bloqueiam o
// preenchimento, NAO alteram nem apagam registros ja gravados e NAO afirmam conformidade legal.
const AVISO_DADOS_PESSOAIS = 'Não registre dados pessoais de terceiros (nome, CPF, telefone, e-mail, endereço) nem dados sensíveis (saúde, religião, opinião política etc.). Escreva só o necessário para a conferência.';
const AVISO_DO_RESPONSAVEL = 'Informe só o nome de quem conferiu. Não inclua CPF, telefone, e-mail nem outros dados pessoais.';
const AVISO_DA_URL = 'Não guarde endereços que tragam dados pessoais (por exemplo, CPF ou nome de pessoa no endereço).';
const AVISO_CURTO = 'Não inclua dados pessoais (nome, CPF, telefone, e-mail).'; // campos curtos e estreitos
const SITUACOES_DE_OCORRENCIA = [['desconhecida', 'desconhecida'], ['vigente', 'vigente'], ['encerrada', 'encerrada']];

const cacheManual = new Map(); // codigo -> resumo vindo do servidor
let manualIndisponivel = null; // texto do motivo, se o armazenamento estiver bloqueado/indisponivel
let manualAoMudar = () => {};
let manualEditor = null; // { municipio, registro, sujo, ... }
let manualVersaoDaCache = 0;

function hojeLocalIso() {
  const d = new Date();
  const dois = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`;
}

function dataBr(iso) {
  return typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '—';
}

async function manualFetch(url, opcoes) {
  try {
    const resposta = await fetch(url, opcoes);
    let corpo = {};
    try { corpo = await resposta.json(); } catch { /* corpo vazio */ }
    return { ok: resposta.ok, status: resposta.status, corpo };
  } catch (erro) {
    return { ok: false, status: 0, corpo: { erro: `Sem resposta do servidor (${erro.message}).` } };
  }
}

// ---------------------------------------------------------------- selos e resumos
/** Selo da situacao do municipio. Nunca mostra "nao conferido" quando o dado nao pode ser lido. */
function manualSelo(codigo) {
  if (manualIndisponivel) return el('span', { class: 'selo selo-nao_foi_possivel_confirmar', title: manualIndisponivel }, 'indisponível');
  const r = cacheManual.get(codigo);
  if (!r) return el('span', { class: 'selo' }, 'carregando…');
  const estado = ESTADOS_MANUAIS.includes(r.situacao) ? r.situacao : 'nao_conferido';
  const titulo = r.dataConferencia ? `Conferido em ${dataBr(r.dataConferencia)} por ${r.responsavel ?? '—'}` : 'Ainda não conferido manualmente';
  return el(
    'span',
    {},
    el('span', { class: `selo selo-${estado}`, title: titulo }, ROTULOS_MANUAIS[estado]),
    r.conferenciaAntiga
      ? el('span', { class: 'selo selo-antigo', title: 'Aviso visual: conferência com mais de 30 dias. Não altera o estado e não indica regularidade nem irregularidade.' }, `há ${r.diasDesdeConferencia} dias`)
      : null
  );
}

/** Texto que muda quando o resumo muda (para o lote saber se precisa redesenhar a tabela). */
function manualAssinatura(codigos) {
  return JSON.stringify([manualIndisponivel, codigos.map((c) => {
    const r = cacheManual.get(c);
    return r ? [r.versao, r.conferenciaAntiga] : null;
  })]);
}

async function manualCarregarResumos(codigos) {
  const unicos = [...new Set(codigos)].filter((c) => /^\d{7}$/.test(c));
  for (let i = 0; i < unicos.length; i += 100) {
    const parte = unicos.slice(i, i + 100);
    const { ok, status, corpo } = await manualFetch(`/api/transferegov-manual?codigos=${parte.join(',')}`);
    if (!ok) {
      manualIndisponivel = status === 503 ? (corpo.erro ?? 'Armazenamento das conferências indisponível.') : (corpo.erro ?? `Erro ${status}.`);
      mostrarEstadoDoArmazenamento();
      break;
    }
    manualIndisponivel = null;
    for (const [codigo, resumo] of Object.entries(corpo.resumos ?? {})) cacheManual.set(codigo, resumo);
  }
  manualVersaoDaCache += 1;
  manualAoMudar();
}

const resumosPedidos = new Set(); // evita pedir de novo (e entrar em laco) se a consulta falhar
function manualGarantirResumos(codigos) {
  const novos = [...new Set(codigos)].filter((c) => !cacheManual.has(c) && !resumosPedidos.has(c));
  for (const c of novos) resumosPedidos.add(c);
  if (novos.length > 0) manualCarregarResumos(novos);
}

async function manualIniciar(obterCodigos, aoMudar) {
  esquecerResponsavelLembrado(); // primeira coisa ao abrir: apaga o nome que versoes antigas guardavam no navegador
  manualAoMudar = aoMudar;
  const { ok, corpo } = await manualFetch('/api/transferegov-manual/estado');
  if (!ok) manualIndisponivel = corpo.erro ?? 'Armazenamento das conferências indisponível.';
  mostrarEstadoDoArmazenamento(ok ? corpo : null);
  manualVerificarQuarentena();
  const codigos = obterCodigos();
  for (const c of codigos) resumosPedidos.add(c);
  await manualCarregarResumos(codigos);
}

// Aviso de arquivos em QUARENTENA com mais de 90 dias (Kit LGPD, Fase 4, decisao 2). So informativo: mostra nome
// e data da quarentena; nao abre, nao restaura e NAO oferece exclusao (aguarda a revisao juridica).
const MAXIMO_DE_ARQUIVOS_EM_QUARENTENA_LISTADOS = 20;
const ORIGEM_DA_QUARENTENA = { conferencias: 'conferências manuais', contador: 'contador do Google' };

async function manualVerificarQuarentena() {
  const alvo = $('quarentena-antiga');
  const { ok, corpo } = await manualFetch('/api/quarentena');
  if (!ok) { alvo.replaceChildren(el('p', { class: 'dica' }, 'Não foi possível verificar os arquivos em quarentena.')); return; }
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

function mostrarEstadoDoArmazenamento(estado = null) {
  const alvo = $('manual-armazenamento');
  const partes = [];
  if (manualIndisponivel) partes.push(`ATENÇÃO — conferências indisponíveis: ${manualIndisponivel}`);
  if (estado) {
    if (estado.aviso) partes.push(estado.aviso);
    if (estado.avisoDeCopia) partes.push(estado.avisoDeCopia);
    if (estado.avisoDeTamanho) partes.push('O arquivo de conferências está grande (mais de 5 MB). O aplicativo continua funcionando; avise quem mantém o aplicativo.');
  }
  alvo.textContent = partes.join(' ');
  alvo.classList.toggle('erros-manual', Boolean(manualIndisponivel));
}

// ---------------------------------------------------------------- fila de conferencia dos selecionados
// Organiza o trabalho do dia a dia (resumo, filtro e "proximo a conferir"). So le os resumos ja carregados: nao grava nada,
// nao faz pedido novo e nao muda o estado de nenhum municipio.
const GRUPOS_QUE_PRECISAM_DE_CONFERENCIA = ['nao_conferido', 'sem_confirmacao', 'antiga'];
let manualFila = () => [];

function manualDefinirFila(obterSelecionados) {
  manualFila = obterSelecionados;
}

/** Grupo do municipio na fila, ou null enquanto nao se sabe (carregando ou indisponivel): o desconhecido nunca vira "nao conferido". */
function manualGrupoDeConferencia(codigo) {
  if (manualIndisponivel) return null;
  const r = cacheManual.get(codigo);
  if (!r || !ESTADOS_MANUAIS.includes(r.situacao)) return null;
  if (r.situacao === 'nao_conferido') return 'nao_conferido';
  if (r.situacao === 'nao_foi_possivel_confirmar') return 'sem_confirmacao';
  return r.conferenciaAntiga ? 'antiga' : 'recente';
}

/** O proximo selecionado que precisa de conferencia, na ordem da lista a partir do atual (dando a volta); null se nao ha. */
function manualProximoAConferir(codigoAtual) {
  const lista = manualFila();
  const i = lista.findIndex((m) => m.codigoIbge === codigoAtual);
  const ordem = i === -1 ? lista : [...lista.slice(i + 1), ...lista.slice(0, i)];
  return ordem.find((m) => m.codigoIbge !== codigoAtual && GRUPOS_QUE_PRECISAM_DE_CONFERENCIA.includes(manualGrupoDeConferencia(m.codigoIbge))) ?? null;
}

/** Redesenha so o atalho "proximo a conferir" do editor aberto, sem tocar no formulario (o que esta digitado fica). */
function manualDesenharProximo() {
  const area = $('manual-editor').querySelector('#manual-proximo');
  if (!area || !manualEditor) return;
  const proximo = manualProximoAConferir(manualEditor.municipio.codigoIbge);
  if (!proximo) { area.replaceChildren(); return; }
  const botao = el('button', { type: 'button', class: 'secundario' }, `Próximo a conferir: ${proximo.nome} (${proximo.uf})`);
  botao.addEventListener('click', () => manualAbrir(proximo)); // manualAbrir pede confirmacao se houver texto nao salvo
  area.replaceChildren(botao);
}

function manualTemAlteracoesNaoSalvas() {
  return Boolean(manualEditor?.sujo || manualEditor?.retiradaPendente?.());
}

// ---------------------------------------------------------------- bloco no resultado de uma consulta
function manualBlocoNoResultado(municipio) {
  const botao = el('button', { type: 'button', class: 'secundario', 'aria-label': `Abrir a conferência manual do Transferegov de ${municipio.nome} (${municipio.uf})` }, 'Abrir conferência');
  botao.addEventListener('click', () => manualAbrir(municipio));
  const bloco = el('section', { class: 'bloco manual-bloco', 'data-manual-codigo': municipio.codigoIbge });
  const desenhar = () => {
    const r = cacheManual.get(municipio.codigoIbge);
    bloco.replaceChildren(
      el('header', { class: 'bloco-topo' }, el('h2', {}, 'Transferegov (conferência manual)'), manualSelo(municipio.codigoIbge)),
      r && r.situacao !== 'nao_conferido'
        ? el('p', { class: 'meta' }, `Conferido em ${dataBr(r.dataConferencia)} por ${r.responsavel ?? '—'}` + (r.quantidadeOcorrencias !== null ? ` · ocorrências informadas: ${r.quantidadeOcorrencias}` : ''))
        : el('p', { class: 'meta' }, 'Sem conferência registrada. Isso não significa que não haja irregularidade.'),
      botao
    );
  };
  desenhar();
  manualCarregarResumos([municipio.codigoIbge]).then(desenhar);
  return bloco;
}

// ---------------------------------------------------------------- editor
function manualAbrir(municipio) {
  if (manualTemAlteracoesNaoSalvas()) {
    // Clicar de novo em "Conferencia" do municipio que ja esta aberto so leva ate o formulario: nada a descartar.
    if (manualEditor.municipio.codigoIbge === municipio.codigoIbge) {
      $('manual-painel').scrollIntoView({ block: 'start' });
      $('t-manual').focus();
      return;
    }
    if (!window.confirm('Há alterações não salvas na conferência aberta. Descartá-las e abrir outro município?')) return;
  }
  $('manual-vazio').hidden = true;
  $('manual-fechar').hidden = false;
  $('manual-municipio').replaceChildren(`— ${municipio.nome} (${municipio.uf})`, el('span', { class: 'so-detalhado' }, `, código ${municipio.codigoIbge}`));
  const editor = el('div', {}, 'Carregando a conferência…');
  const alvo = $('manual-editor');
  alvo.hidden = false;
  alvo.replaceChildren(editor);
  $('manual-painel').scrollIntoView({ block: 'start' });
  const sessao = { municipio, registro: null, sujo: false };
  manualEditor = sessao;
  manualFetch(`/api/transferegov-manual/${encodeURIComponent(municipio.codigoIbge)}`).then(({ ok, corpo }) => {
    if (manualEditor !== sessao) return; // outra abertura (ou o fechamento) veio depois: esta resposta nao desenha nada
    if (!ok) {
      alvo.replaceChildren(el('p', { class: 'erros-manual', role: 'alert' }, corpo.erro ?? 'Não foi possível carregar a conferência.'));
      return;
    }
    manualEditor.registro = corpo;
    manualDesenharEditor();
    $('t-manual').focus();
  });
}

function manualFechar() {
  if (manualTemAlteracoesNaoSalvas() && !window.confirm('Há alterações não salvas. Fechar mesmo assim?')) return;
  manualEditor = null;
  $('manual-editor').hidden = true;
  $('manual-editor').replaceChildren();
  $('manual-fechar').hidden = true;
  $('manual-vazio').hidden = false;
  $('manual-municipio').textContent = '';
}

// ---------------------------------------------------------------- alerta de CPF, e-mail e telefone
// Nos mesmos campos de texto livre que trazem o aviso fixo. So avisa na tela: NAO bloqueia o salvamento, NAO
// apaga nem corrige o texto, NAO repete o trecho encontrado e NAO guarda, envia ou registra nada. E uma
// conferencia de FORMATO, que pode errar nos dois sentidos; nao reconhece nomes, enderecos nem dados sensiveis.
const FORMATO_DE_EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/;
// 000.000.000-00, 000000000-00 ou 11 digitos seguidos, fora de numeros maiores e de valores em R$.
const CANDIDATO_A_CPF = /(?<!\d)(?<!\d[.,\/-])(?<!R\$[ \u00a0]?)(?:\d{3}\.\d{3}\.\d{3}-\d{2}|\d{9}-?\d{2})(?!\d|[.,\/-]\d)/g;
// So telefone COM DDD. Datas, valores, codigos IBGE (7 digitos) e numeros de processo nao tem estes formatos.
const FORMATOS_DE_TELEFONE = [
  // (85) 98888-7777 e (085) 3437-1234
  /(?<![\d.,])\(0?[1-9][1-9]\)[ \u00a0.-]?(?:9[ \u00a0]?\d{4}|[2-5]\d{3})[ \u00a0.-]?\d{4}(?!\d|[.,\/-]\d)/,
  // +55 85 98888-7777 e +5585988887777
  /\+55[ \u00a0.-]?\(?[1-9][1-9]\)?[ \u00a0.-]?(?:9[ \u00a0]?\d{4}|[2-5]\d{3})[ \u00a0.-]?\d{4}(?!\d|[.,\/-]\d)/,
  // 85 98888-7777 e 85-3437-1234 (um intervalo de anos como "2025-2026" nao conta)
  /(?<!\d)(?<!\d[.,\/-])(?<!R\$[ \u00a0]?)[1-9][1-9][ \u00a0-](?!(?:19|20)\d{2}-(?:19|20)\d{2})(?:9[ \u00a0]?\d{4}|[2-5]\d{3})-\d{4}(?!\d|[.,\/-]\d)/,
  // 85 98888 7777 (so celular)
  /(?<!\d)(?<!\d[.,\/-])(?<!R\$[ \u00a0]?)[1-9][1-9][ \u00a0]9\d{4}[ \u00a0]\d{4}(?!\d|[.,\/-]\d)/,
  // 85988887777 (so celular, sem separador)
  /(?<!\d)(?<!\d[.,\/-])(?<!R\$[ \u00a0]?)[1-9][1-9]9\d{8}(?!\d|[.,\/-]\d)/,
];

function cpfComDigitosValidos(trecho) {
  const digitos = trecho.replace(/\D/g, '');
  if (digitos.length !== 11 || /^(\d)\1{10}$/.test(digitos)) return false;
  const verificador = (quantos) => {
    let soma = 0;
    for (let i = 0; i < quantos; i += 1) soma += Number(digitos[i]) * (quantos + 1 - i);
    return ((soma * 10) % 11) % 10;
  };
  return verificador(9) === Number(digitos[9]) && verificador(10) === Number(digitos[10]);
}

/** Tipos que o texto PARECE conter. Devolve so os nomes dos tipos, nunca o trecho encontrado. */
function tiposDeDadoPessoalNoTexto(texto) {
  const original = String(texto ?? '');
  let temCpf = false;
  // O que ja foi reconhecido como CPF sai do texto, para nao ser contado tambem como telefone.
  const semCpf = original.replace(CANDIDATO_A_CPF, (trecho) => {
    if (!cpfComDigitosValidos(trecho)) return trecho;
    temCpf = true;
    return ' ';
  });
  const tipos = [];
  if (temCpf) tipos.push('CPF');
  if (FORMATO_DE_EMAIL.test(original.replace(/%40/gi, '@'))) tipos.push('e-mail'); // %40: o "@" dentro de um endereco
  if (FORMATOS_DE_TELEFONE.some((formato) => formato.test(semCpf))) tipos.push('telefone');
  return tipos;
}

function mensagemDoAlertaDeDados(tipos) {
  if (tipos.length === 0) return '';
  const lista = tipos.length === 1 ? tipos[0] : `${tipos.slice(0, -1).join(', ')} e ${tipos[tipos.length - 1]}`;
  return `Atenção: este texto parece conter ${lista}. Confira antes de salvar.`;
}

/**
 * Elemento do alerta de um campo. Fica sempre na pagina (vazio quando nao ha o que avisar), para o leitor de
 * tela anunciar quando o texto aparece. Usa so aria-live, SEM role="status": a mensagem de "salvo" procura o
 * primeiro role="status" do editor.
 */
function ligarAlertaDeDados(controle) {
  const alerta = el('p', { class: 'alerta-dados', id: `${controle.id}-alerta-dados`, 'aria-live': 'polite', 'aria-atomic': 'true' });
  const atualizar = () => {
    const mensagem = mensagemDoAlertaDeDados(tiposDeDadoPessoalNoTexto(controle.value));
    if (alerta.textContent !== mensagem) alerta.textContent = mensagem; // so muda (e e anunciado) quando o resultado muda
  };
  controle.addEventListener('input', atualizar);
  atualizar(); // vale tambem para o texto ja preenchido ao abrir; so mostra, nao altera o registro
  return alerta;
}

function rotuloCampo(texto, controle, ajuda = null, avisoDeDados = null) {
  let aviso = null;
  let alerta = null;
  if (avisoDeDados) {
    // Aviso visivel logo abaixo do campo e ligado a ele para leitores de tela (aria-describedby).
    aviso = el('p', { class: 'aviso-dados', id: `${controle.id}-aviso-dados` }, avisoDeDados);
    alerta = ligarAlertaDeDados(controle);
    const descritos = (controle.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean);
    controle.setAttribute('aria-describedby', [...descritos, aviso.id, alerta.id].join(' '));
  }
  return el('div', {}, el('label', { for: controle.id }, texto), controle, aviso, alerta, ajuda ? el('p', { class: 'dica' }, ajuda) : null);
}

function manualDesenharEditor(rascunho = null) {
  // A abertura a que este formulario pertence: uma resposta que chegue depois de trocar de municipio nao mexe nele.
  const sessao = manualEditor;
  const { municipio, registro } = sessao;
  const alvo = $('manual-editor');
  const atual = registro.atual; // conferencia vigente ou null
  const base = rascunho ?? atual ?? {};
  const resumo = registro.resumo;
  const refs = {}; // nome do campo (igual ao do servidor) -> elemento
  const marcarSujo = () => { manualEditor.sujo = true; };
  const idc = (n) => `manual-${n}`;
  const campo = (nome, tag, atributos = {}) => {
    const c = el(tag, { id: idc(nome.replace(/[^\w]/g, '-')), ...atributos });
    c.addEventListener('input', marcarSujo);
    refs[nome] = c;
    return c;
  };

  // ---- cabecalho
  const cabecalho = el('div', { class: 'manual-bloco' },
    el('p', {}, 'Situação atual: ', manualSelo(municipio.codigoIbge), el('span', { class: 'so-detalhado' }, ` · versão ${registro.versao}`)),
    resumo.situacao !== 'nao_conferido'
      ? el('p', { class: 'meta' }, `Conferido em ${dataBr(resumo.dataConferencia)} por ${resumo.responsavel}`, el('span', { class: 'so-detalhado' }, ` (registrado em ${formatarData(resumo.registradoEm)})`), '.')
      : el('p', { class: 'meta' }, 'Sem conferência registrada. “Não conferido” não significa que não haja irregularidade.'),
    resumo.conferenciaAntiga
      ? el('p', { class: 'aviso-guarda', role: 'note' }, `Conferência antiga: feita há ${resumo.diasDesdeConferencia} dias (mais de 30). É só um lembrete visual para conferir de novo, se for importante: não altera o estado e não indica regularidade nem irregularidade.`)
      : null
  );

  // ---- situacao
  const situacaoAtual = base.situacao && base.situacao !== 'nao_conferido' ? base.situacao : '';
  const opcoes = [
    ['conferido_sem_ocorrencia', 'Conferido sem ocorrência', 'Conferi a fonte e não há irregularidade registrada. Exige fonte, data e responsável.'],
    ['conferido_com_ocorrencia', 'Conferido com ocorrência', 'Conferi a fonte e há irregularidade(s). Exige fonte, data, responsável e a quantidade ou a lista.'],
    ['nao_foi_possivel_confirmar', 'Não foi possível confirmar', 'Tentei conferir mas não consegui (portal fora do ar, sem acesso...). Exige motivo, data e responsável.'],
  ];
  const radios = opcoes.map(([valor, rotulo, ajuda]) => {
    const r = el('input', { type: 'radio', name: 'manual-situacao', id: idc(`situacao-${valor}`), value: valor });
    r.checked = valor === situacaoAtual;
    r.addEventListener('change', () => { marcarSujo(); alternarSecoes(); });
    return el('label', { class: 'opcao', for: r.id }, r, el('span', {}, el('strong', {}, rotulo), el('br'), el('span', { class: 'dica' }, ajuda)));
  });
  const grupoSituacao = el('fieldset', {}, el('legend', {}, 'Situação da conferência *'), radios);

  // ---- campos comuns
  const responsavel = campo('responsavel', 'input', { type: 'text', maxlength: '80', autocomplete: 'off', 'aria-required': 'true' });
  // Sem lembranca no navegador: so o responsavel da propria conferencia (vinda do servidor) ou do rascunho desta tela.
  responsavel.value = base.responsavel ?? '';
  const data = campo('dataConferencia', 'input', { type: 'date', max: hojeLocalIso(), 'aria-required': 'true' });
  data.value = base.dataConferencia ?? '';
  const hoje = el('button', { type: 'button', class: 'secundario' }, 'Hoje');
  hoje.addEventListener('click', () => { data.value = hojeLocalIso(); marcarSujo(); });
  const fonte = campo('fonteConsultada', 'input', { type: 'text', maxlength: '200', placeholder: 'ex.: Portal Transferegov, consulta de convenios do município' });
  fonte.value = base.fonteConsultada ?? '';
  const url = campo('urlDaFonte', 'input', { type: 'url', maxlength: '500', placeholder: 'https://…' });
  url.value = base.urlDaFonte ?? '';
  const observacoes = campo('observacoes', 'textarea', { rows: '3', maxlength: '2000' });
  observacoes.value = base.observacoes ?? '';

  const comuns = el('div', { class: 'manual-campos' },
    rotuloCampo('Responsável pela conferência *', responsavel, 'Nome de quem conferiu (informado por você; o aplicativo não tem login).', AVISO_DO_RESPONSAVEL),
    el('div', {}, el('label', { for: data.id }, 'Data da conferência *'), el('div', { class: 'linha' }, data, hoje)),
    el('div', { class: 'largo' }, rotuloCampo('Fonte ou página consultada', fonte, 'Obrigatória quando a conferência foi feita (com ou sem ocorrência).', AVISO_DADOS_PESSOAIS)),
    el('div', { class: 'largo' }, rotuloCampo('Endereço (URL) da página, se quiser guardar', url, 'Opcional. Só https://, sem usuário nem senha.', AVISO_DA_URL)),
    el('div', { class: 'largo' }, rotuloCampo('Observações', observacoes, null, AVISO_DADOS_PESSOAIS))
  );

  // ---- secao "com ocorrencia"
  const quantidade = campo('quantidadeOcorrencias', 'input', { type: 'number', min: '0', max: '9999', step: '1', inputmode: 'numeric' });
  quantidade.value = base.quantidadeOcorrencias ?? '';
  const listaOcorrencias = el('div', { id: idc('ocorrencias') });
  const linhasDeOcorrencia = [];
  const adicionarOcorrencia = (o = {}) => {
    const i = linhasDeOcorrencia.length;
    const mk = (nome, tag, atributos = {}) => {
      const c = el(tag, { id: idc(`ocorrencias-${i}-${nome}`), ...atributos });
      c.addEventListener('input', marcarSujo);
      refs[`ocorrencias[${i}].${nome}`] = c;
      return c;
    };
    const tipo = mk('tipo', 'input', { type: 'text', maxlength: '80' }); tipo.value = o.tipo ?? '';
    const descricao = mk('descricao', 'textarea', { rows: '2', maxlength: '1000' }); descricao.value = o.descricao ?? '';
    const inicio = mk('dataInicio', 'input', { type: 'date' }); inicio.value = o.dataInicio ?? '';
    const fim = mk('dataFim', 'input', { type: 'date' }); fim.value = o.dataFim ?? '';
    const sit = mk('situacaoDaOcorrencia', 'select');
    sit.append(...SITUACOES_DE_OCORRENCIA.map(([v, t]) => el('option', { value: v }, t)));
    sit.value = o.situacaoDaOcorrencia ?? 'desconhecida';
    const remover = el('button', { type: 'button', class: 'secundario', 'aria-label': `Remover a ocorrência ${i + 1}` }, 'Remover');
    const no = el('div', { class: 'ocorrencia' },
      el('strong', {}, `Ocorrência ${i + 1}`),
      el('div', { class: 'manual-campos' },
        rotuloCampo('Tipo', tipo, null, AVISO_CURTO), rotuloCampo('Situação da ocorrência', sit),
        rotuloCampo('Data de início', inicio), rotuloCampo('Data de fim', fim),
        el('div', { class: 'largo' }, rotuloCampo('Descrição', descricao, null, AVISO_DADOS_PESSOAIS))),
      remover);
    remover.addEventListener('click', () => {
      marcarSujo();
      const posicao = linhasDeOcorrencia.indexOf(no);
      linhasDeOcorrencia.splice(posicao, 1);
      no.remove();
      reordenarOcorrencias();
    });
    linhasDeOcorrencia.push(no);
    listaOcorrencias.append(no);
  };
  // Apos remover, reconstroi a lista a partir dos valores atuais (mantem os nomes dos campos coerentes).
  const lerOcorrencias = () => linhasDeOcorrencia.map((no) => {
    const v = (nome) => no.querySelector(`[id$="-${nome}"]`).value;
    return { tipo: v('tipo'), descricao: v('descricao'), dataInicio: v('dataInicio'), dataFim: v('dataFim'), situacaoDaOcorrencia: v('situacaoDaOcorrencia') };
  });
  function reordenarOcorrencias() {
    const valores = lerOcorrencias();
    linhasDeOcorrencia.length = 0;
    for (const chave of Object.keys(refs)) if (chave.startsWith('ocorrencias[')) delete refs[chave];
    listaOcorrencias.replaceChildren();
    valores.forEach((o) => adicionarOcorrencia(o));
  }
  (Array.isArray(base.ocorrencias) ? base.ocorrencias : []).forEach((o) => adicionarOcorrencia(o));
  const novaOcorrencia = el('button', { type: 'button', class: 'secundario' }, 'Adicionar ocorrência');
  novaOcorrencia.addEventListener('click', () => { marcarSujo(); adicionarOcorrencia(); });
  const secaoCom = el('div', { class: 'manual-bloco', id: idc('secao-com') },
    el('h3', {}, 'Ocorrências encontradas'),
    el('div', { class: 'manual-campos' }, rotuloCampo('Quantidade de ocorrências', quantidade, 'Se deixar vazia e listar as ocorrências abaixo, será usado o número de ocorrências listadas.')),
    listaOcorrencias, novaOcorrencia);

  // ---- secao "nao foi possivel confirmar"
  const motivo = campo('motivoNaoConfirmado', 'textarea', { rows: '3', maxlength: '500' });
  motivo.value = base.motivoNaoConfirmado ?? '';
  const secaoNao = el('div', { class: 'manual-bloco', id: idc('secao-nao') }, el('h3', {}, 'Motivo'), rotuloCampo('Por que não foi possível confirmar? *', motivo, null, AVISO_DADOS_PESSOAIS));

  function situacaoEscolhida() {
    return radios.map((l) => l.querySelector('input')).find((r) => r.checked)?.value ?? '';
  }
  function alternarSecoes() {
    const s = situacaoEscolhida();
    secaoCom.hidden = s !== 'conferido_com_ocorrencia';
    secaoNao.hidden = s !== 'nao_foi_possivel_confirmar';
  }
  alternarSecoes();

  // ---- mensagens e botoes
  const caixaDeErros = el('div', { id: idc('erros'), role: 'alert', tabindex: '-1' });
  caixaDeErros.hidden = true;
  const caixaDeConflito = el('div', { class: 'conflito', role: 'alert', tabindex: '-1' });
  caixaDeConflito.hidden = true;
  const estado = el('p', { class: 'estado', role: 'status', 'aria-live': 'polite' });
  const salvar = el('button', { type: 'submit' }, 'Salvar conferência');

  // Retirar conferencia (volta a "nao conferido"; o historico e mantido)
  const retirarResponsavel = el('input', { type: 'text', id: idc('retirar-responsavel'), maxlength: '80', autocomplete: 'off' });
  retirarResponsavel.value = '';
  const retirarMotivo = el('textarea', { id: idc('retirar-motivo'), rows: '2', maxlength: '500' });
  const confirmarRetirada = el('button', { type: 'button', class: 'perigo' }, 'Confirmar: retirar conferência');
  const cancelarRetirada = el('button', { type: 'button', class: 'secundario' }, 'Cancelar');
  const caixaDeRetirada = el('div', { class: 'manual-bloco', id: idc('retirada') },
    el('h3', {}, 'Retirar a conferência'),
    el('p', { class: 'dica' }, 'Volta o município a “não conferido”. O histórico das revisões é mantido; nada é apagado.'),
    el('div', { class: 'manual-campos' }, rotuloCampo('Quem está retirando? *', retirarResponsavel, null, AVISO_DO_RESPONSAVEL), rotuloCampo('Motivo *', retirarMotivo, null, AVISO_DADOS_PESSOAIS)),
    el('div', { class: 'acoes' }, confirmarRetirada, cancelarRetirada));
  caixaDeRetirada.hidden = true;
  sessao.retiradaPendente = () => !caixaDeRetirada.hidden && [retirarResponsavel, retirarMotivo].some((c) => c.value.trim() !== '');
  const abrirRetirada = el('button', { type: 'button', class: 'secundario' }, 'Retirar conferência…');
  abrirRetirada.hidden = !atual;
  abrirRetirada.addEventListener('click', () => { caixaDeRetirada.hidden = false; retirarResponsavel.focus(); });
  cancelarRetirada.addEventListener('click', () => { caixaDeRetirada.hidden = true; });

  function mostrarErros(erros) {
    for (const r of Object.values(refs)) { r.classList.remove('campo-com-erro'); r.removeAttribute('aria-invalid'); }
    if (!erros?.length) { caixaDeErros.hidden = true; caixaDeErros.replaceChildren(); return; }
    const itens = erros.map((e) => {
      const alvoDoErro = refs[e.campo];
      if (alvoDoErro) { alvoDoErro.classList.add('campo-com-erro'); alvoDoErro.setAttribute('aria-invalid', 'true'); }
      return el('li', {}, e.campo.startsWith('(') ? '' : `${rotuloDoCampo(e.campo)}: `, e.mensagem);
    });
    caixaDeErros.className = 'erros-manual';
    caixaDeErros.replaceChildren(el('strong', {}, 'Corrija os campos abaixo. Nada foi salvo.'), el('ul', {}, itens));
    caixaDeErros.hidden = false;
    caixaDeErros.focus();
  }

  function lerDados() {
    const s = situacaoEscolhida();
    const d = { situacao: s };
    const t = (c) => c.value.trim();
    const poe = (nome, valor) => { if (valor !== '') d[nome] = valor; };
    poe('responsavel', t(responsavel));
    poe('dataConferencia', data.value);
    poe('fonteConsultada', t(fonte));
    poe('urlDaFonte', t(url));
    poe('observacoes', t(observacoes));
    if (s === 'conferido_com_ocorrencia') {
      const lista = lerOcorrencias().map((o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '')));
      d.ocorrencias = lista;
      const q = t(quantidade);
      if (q !== '') d.quantidadeOcorrencias = /^\d+$/.test(q) ? Number(q) : q;
      else if (lista.length > 0) d.quantidadeOcorrencias = lista.length;
    }
    if (s === 'nao_foi_possivel_confirmar') poe('motivoNaoConfirmado', t(motivo));
    return d;
  }

  async function enviar(dados, textoDeSucesso) {
    mostrarErros(null);
    caixaDeConflito.hidden = true;
    salvar.disabled = true; confirmarRetirada.disabled = true;
    estado.textContent = 'Salvando…';
    const { ok, status, corpo } = await manualFetch(`/api/transferegov-manual/${encodeURIComponent(municipio.codigoIbge)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ versaoEsperada: registro.versao, dados }),
    });
    salvar.disabled = false; confirmarRetirada.disabled = false;
    if (manualEditor !== sessao) {
      // A pessoa abriu outro municipio ou fechou o painel enquanto o servidor respondia: so o selo deste municipio muda.
      if (ok) {
        cacheManual.set(municipio.codigoIbge, corpo.registro.resumo);
        manualVersaoDaCache += 1;
        manualAoMudar();
      } else {
        $('manual-armazenamento').textContent = `ATENÇÃO — a conferência de ${municipio.nome} (${municipio.uf}) NÃO foi salva. ${corpo.erro ?? 'Abra o município de novo e confira.'}`;
      }
      return;
    }
    if (ok) {
      sessao.registro = corpo.registro;
      sessao.sujo = false;
      cacheManual.set(municipio.codigoIbge, corpo.registro.resumo);
      manualVersaoDaCache += 1;
      manualAoMudar();
      manualDesenharEditor();
      const aviso = corpo.avisos?.length ? ` Atenção: ${corpo.avisos.join(' ')}` : '';
      $('manual-editor').querySelector('[role="status"]').replaceChildren(textoDeSucesso, el('span', { class: 'so-detalhado' }, ` (versão ${corpo.registro.versao})`), `.${aviso}`);
      return;
    }
    estado.textContent = '';
    if (status === 422 && Array.isArray(corpo.erros)) { mostrarErros(corpo.erros); return; }
    if (status === 409) { mostrarConflito(corpo, dados); return; }
    caixaDeErros.className = 'erros-manual';
    if (status === 422 && corpo.codigo === 'LIMITE_DE_REVISOES') {
      // Bloqueio da revisao 1.001: o servidor nao apagou nada; a pessoa precisa saber que nada foi salvo e por que.
      caixaDeErros.replaceChildren(
        el('strong', {}, 'Limite de revisões atingido: a nova revisão não foi salva.'),
        el('p', {}, corpo.erro ?? 'Este município chegou ao limite de revisões.'),
        el('p', {}, 'Nada foi salvo, e o que você digitou continua nesta tela.'));
      caixaDeErros.hidden = false;
      caixaDeErros.focus();
      return;
    }
    caixaDeErros.replaceChildren(el('strong', {}, corpo.erro ?? `Erro ${status}.`), el('p', {}, 'Nada foi salvo.'));
    caixaDeErros.hidden = false;
    caixaDeErros.focus();
  }

  function mostrarConflito(corpo, rascunhoEnviado) {
    const atualDoServidor = corpo.registroAtual;
    const r = atualDoServidor?.resumo;
    const botaoCarregar = el('button', { type: 'button' }, 'Carregar a versão atual (descarta o que digitei)');
    const botaoManter = el('button', { type: 'button', class: 'secundario' }, 'Manter meu rascunho e revisar por cima');
    botaoCarregar.addEventListener('click', () => {
      if (atualDoServidor) { manualEditor.registro = atualDoServidor; manualEditor.sujo = false; cacheManual.set(municipio.codigoIbge, atualDoServidor.resumo); manualAoMudar(); manualDesenharEditor(); }
    });
    botaoManter.addEventListener('click', () => {
      if (atualDoServidor) { manualEditor.registro = atualDoServidor; cacheManual.set(municipio.codigoIbge, atualDoServidor.resumo); manualAoMudar(); manualDesenharEditor(rascunhoEnviado); manualEditor.sujo = true; }
    });
    caixaDeConflito.replaceChildren(
      el('strong', {}, 'Este município foi alterado por outra aba ou pessoa enquanto você editava. Nada foi sobrescrito.'),
      el('p', {}, r ? `Versão atual: ${corpo.versaoAtual} — ${r.rotulo}${r.dataConferencia ? `, conferido em ${dataBr(r.dataConferencia)} por ${r.responsavel}` : ''}.` : `Versão atual: ${corpo.versaoAtual}.`),
      el('div', { class: 'acoes' }, botaoCarregar, botaoManter)
    );
    caixaDeConflito.hidden = false;
    caixaDeConflito.focus();
  }

  const formulario = el('form', { id: idc('formulario'), autocomplete: 'off', novalidate: 'novalidate' },
    cabecalho, grupoSituacao, secaoCom, secaoNao, comuns,
    el('div', { class: 'acoes' }, salvar, abrirRetirada, el('span', { id: idc('proximo') })), caixaDeErros, caixaDeConflito, estado, caixaDeRetirada);
  formulario.addEventListener('submit', (ev) => {
    ev.preventDefault();
    if (!situacaoEscolhida()) {
      mostrarErros([{ campo: 'situacao', mensagem: 'Escolha a situação da conferência. Um campo vazio não significa “sem irregularidade”.' }]);
      return;
    }
    enviar(lerDados(), 'Conferência salva');
  });
  confirmarRetirada.addEventListener('click', () => {
    enviar({ situacao: 'nao_conferido', responsavel: retirarResponsavel.value.trim(), motivoDaAlteracao: retirarMotivo.value.trim() }, 'Conferência retirada');
  });

  // ---- historico (da mais recente para a mais antiga)
  const historico = el('details', { class: 'so-detalhado' },
    el('summary', {}, `Histórico (${registro.totalDeRevisoes} revisão(ões))`),
    registro.historico.length === 0 ? el('p', { class: 'dica' }, 'Nenhuma revisão registrada.') : null,
    registro.revisoesOmitidas > 0 ? el('p', { class: 'dica' }, `Mostrando as ${registro.historico.length} mais recentes; ${registro.revisoesOmitidas} mais antiga(s) ficam no arquivo.`) : null,
    registro.historico.map((h) => {
      const d = h.dados;
      const titulo = h.acao === 'retirar'
        ? 'Conferência retirada (voltou a “não conferido”)'
        : `${ROTULOS_MANUAIS[d?.situacao] ?? 'registro'}${d?.dataConferencia ? ` — conferido em ${dataBr(d.dataConferencia)}` : ''}`;
      return el('div', { class: 'historico-item' },
        el('div', {}, el('strong', {}, `Versão ${h.versao}: `), titulo),
        el('div', { class: 'meta' }, `Registrado em ${formatarData(h.registradoEm)} · responsável: ${h.responsavel ?? '—'}`),
        h.motivoDaAlteracao ? el('div', { class: 'meta' }, `Motivo: ${h.motivoDaAlteracao}`) : null,
        d?.fonteConsultada ? el('div', { class: 'meta' }, `Fonte: ${d.fonteConsultada}`) : null,
        d?.motivoNaoConfirmado ? el('div', { class: 'meta' }, `Motivo de não confirmar: ${d.motivoNaoConfirmado}`) : null,
        d && d.quantidadeOcorrencias !== null && d.quantidadeOcorrencias !== undefined ? el('div', { class: 'meta' }, `Quantidade de ocorrências: ${d.quantidadeOcorrencias}`) : null,
        d?.ocorrencias?.length ? el('div', { class: 'meta' }, `Ocorrências listadas: ${d.ocorrencias.length}`) : null
      );
    }));

  alvo.replaceChildren(formulario, historico);
  manualDesenharProximo();
}

const ROTULOS_DOS_CAMPOS = {
  situacao: 'Situação', responsavel: 'Responsável', dataConferencia: 'Data da conferência', fonteConsultada: 'Fonte consultada',
  urlDaFonte: 'URL', observacoes: 'Observações', quantidadeOcorrencias: 'Quantidade', ocorrencias: 'Ocorrências',
  motivoNaoConfirmado: 'Motivo de não confirmar', motivoDaAlteracao: 'Motivo da retirada',
};
function rotuloDoCampo(campo) {
  const m = /^ocorrencias\[(\d+)\](?:\.(\w+))?$/.exec(campo);
  if (m) return `Ocorrência ${Number(m[1]) + 1}${m[2] ? ` — ${m[2]}` : ''}`;
  return ROTULOS_DOS_CAMPOS[campo] ?? campo;
}
