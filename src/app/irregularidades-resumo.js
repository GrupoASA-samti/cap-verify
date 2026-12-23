/**
 * Resumo de um resultado do Registro de Irregularidade do Transferegov, para a tela. Regra pura, sem rede nem disco.
 *
 * - A situacao de cada registro e a da lista. So duas sao classificadas: "Inadimplente" (em aberto) e "Inadimplência
 *   Excluída"; qualquer outra aparece pelo nome, sem ser empurrada para um dos dois grupos.
 * - As datas vem SEMPRE do evento correspondente no "Quadro de Eventos", nunca da "Data do Registro".
 * - Sem registro, a tela mostra "SICONV OK" (pedido do usuario) SEMPRE junto do aviso de que isso nao comprova regularidade.
 *   So em consulta completa (status ok): parcial ou falha nunca viram OK.
 */

import { explicarFalha } from './falhas-das-fontes.js';

export const AVISO_SEM_REGISTRO = 'Isso não significa que o município esteja regular: apenas que a consulta não encontrou registros na cobertura disponível (tela “Registro de Irregularidade” do Transferegov).';
export const TEXTO_SEM_REGISTRO = 'SICONV OK — ausência de registros não comprova regularidade';
export const AVISO_DAS_DATAS = 'As datas são as de registro de cada evento no sistema, não o início nem o fim da dívida.';

const chave = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
const EM_ABERTO = 'inadimplente';
const EXCLUIDA = 'inadimplencia excluida';

/** 'aberto' | 'excluida' | 'outra', pela situacao da lista. */
export function grupoDoRegistro(registro) {
  const situacao = chave(registro.situacao);
  return situacao === EM_ABERTO ? 'aberto' : situacao === EXCLUIDA ? 'excluida' : 'outra';
}

/** Data (dd/mm/aaaa) mais recente do evento `inadimplente`, `excluida` ou `inclusao` neste registro, ou null. */
export function dataDoEventoNoRegistro(registro, qual) {
  return dataDoEvento(registro, { inadimplente: EM_ABERTO, excluida: EXCLUIDA, inclusao: 'inclusao' }[qual])?.texto ?? null;
}

function dataDoEvento(registro, evento) {
  const datas = (registro.eventos ?? [])
    .filter((e) => chave(e.evento) === evento)
    .map((e) => /^(\d{2})\/(\d{2})\/(\d{4})/.exec(e.dataInformada ?? ''))
    .filter(Boolean)
    .map(([texto, d, m, a]) => ({ texto, ordem: `${a}${m}${d}` }))
    .sort((a, b) => a.ordem.localeCompare(b.ordem));
  return datas.at(-1) ?? null;
}

const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

/** A data de um grupo: a mais antiga (em aberto) ou a mais recente (exclusoes), e de quantos registros ela faltou. */
function periodo(registros, evento, escolher) {
  const datas = registros.map((r) => dataDoEvento(r, evento));
  const obtidas = datas.filter(Boolean).sort((a, b) => a.ordem.localeCompare(b.ordem));
  return { data: obtidas.length ? escolher(obtidas).texto : null, faltam: datas.length - obtidas.length };
}

const trecho = ({ data, faltam }, antes) => (data ? `${antes} ${data}${faltam ? ` (data não obtida para ${faltam})` : ''}` : ' (data do evento não obtida)');

/**
 * @returns {{ status: string, texto: string, avisos: string[], coletadoEm: string|null, contagens: object|null }}
 *   `contagens` so existe quando ha registros lidos. Um zero so aparece quando TODOS os registros foram lidos (senao, null).
 */
export function resumirIrregularidades(r) {
  const base = { coletadoEm: r.coletadoEm ?? null, contagens: null };
  if (r.status === 'indisponivel') {
    if (r.naoConsultado) return { ...base, status: 'nao-consultado', texto: 'Não consultado', avisos: r.motivo ? [r.motivo] : [] };
    return { ...base, status: 'indisponivel', texto: 'Consulta não concluída', avisos: [explicarFalha('transferegov', r.motivo).mensagem], detalheTecnico: r.motivo ?? null };
  }
  const registros = r.registros ?? [];
  const avisos = r.status === 'parcial' && r.motivo ? [r.motivo] : [];
  if (registros.length === 0) return { ...base, status: r.status, texto: r.status === 'ok' ? TEXTO_SEM_REGISTRO : 'Nenhum registro encontrado na consulta', avisos: [...avisos, AVISO_SEM_REGISTRO] };

  const [abertos, excluidos, outros] = ['aberto', 'excluida', 'outra'].map((grupo) => registros.filter((x) => grupoDoRegistro(x) === grupo));
  const abertoDesde = periodo(abertos, EM_ABERTO, (d) => d[0]);
  const exclusao = periodo(excluidos, EXCLUIDA, (d) => d.at(-1));

  const partes = [];
  if (excluidos.length) partes.push(plural(excluidos.length, 'inadimplência excluída', 'inadimplências excluídas') + trecho(exclusao, ', última exclusão em'));
  if (abertos.length) partes.push(`${abertos.length} em aberto${trecho(abertoDesde, ' desde')}`);
  if (outros.length) partes.push(`${outros.length} em outra situação (${[...new Set(outros.map((x) => x.situacao || 'não informada'))].join(', ')})`);

  // Com mais registros que os lidos, as contagens valem so para os lidos: o texto diz isso antes dos numeros.
  const incompleto = r.total > registros.length;
  const prefixo = incompleto ? `Nos ${registros.length} registros lidos, de ${r.total}: ` : '';
  const cnpjs = new Set(registros.map((x) => x.cnpj)).size;
  if (cnpjs > 1) avisos.push(`Inclui registros de ${cnpjs} CNPJs diferentes cadastrados no município; veja nos registros quais são da prefeitura.`);
  const quantos = (lista) => (lista.length || !incompleto ? lista.length : null);
  const contagens = {
    emAberto: quantos(abertos), abertoDesde: abertoDesde.data, excluidas: quantos(excluidos), ultimaExclusao: exclusao.data, outras: quantos(outros), cnpjs,
  };
  return { ...base, contagens, status: r.status, texto: prefixo + partes.join('; '), avisos: [...avisos, AVISO_DAS_DATAS] };
}
