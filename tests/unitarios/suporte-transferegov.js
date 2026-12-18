// Transferegov FALSO para os testes: imita a sequencia da tela "Registro de Irregularidade". Dados ficticios.
import { URL_PUBLICA, URL_DA_LISTA, URL_DO_PROVEDOR } from '../../src/connectors/transferegov-irregularidades/origem-oficial.js';

export const MUNICIPIO = Object.freeze({ codigoIbge: '2399999', nome: "Vila d'Água", uf: 'CE' });
export const REGISTROS = Object.freeze([
  {
    id: '11', data: '10/01/2024', cnpj: '00.000.000/0001-91', ente: 'MUNICIPIO FICTICIO', situacao: 'Inadimplência Excluída',
    eventos: [['Inadimplência Excluída', '05/03/2024', '05/03/2024 09:00:00'], ['Inclusão', '12/01/2024', '12/01/2024 10:00:00']],
  },
  {
    id: '22', data: '02/05/2025', cnpj: '11.111.111/0001-91', ente: 'FUNDO FICTICIO', situacao: 'Inadimplente',
    eventos: [['Inadimplente', '02/05/2025', '03/05/2025 08:00:00']],
  },
]);

const ent = (s) => String(s).replace(/[^\x20-\x7e]|["'<>&]/g, (c) => `&#${c.codePointAt(0)};`);
const estado = '<input type="hidden" name="javax.faces.ViewState" value="ESTADO" />';
const autoForm = (acao, nome) => `<BODY Onload="document.forms[0].submit()"><FORM METHOD="POST" ACTION="${acao}"><INPUT TYPE="HIDDEN" NAME="${nome}" VALUE="abc"/></FORM></BODY>`;
const celula = (t) => `<td class="c">${ent(t)}</td>`;

function lista(registros, { uf = 'CE', municipio = MUNICIPIO.nome, total } = {}) {
  const linhas = registros.map((r, i) => `<tr class="dr-table-row"><td><a onclick="return oamSubmitForm('formPesquisaIrregularidades','formPesquisaIrregularidades:dtTableBeans:${i}:_x',null,[['idIrregularidade','${r.id}']]);">${r.data}</a></td>${
    [`ORGAO FICTICIO`, '1 - Tipo', 'ATO', 'S/N', r.cnpj, r.ente, r.uf ?? uf, (r.municipio ?? municipio).toUpperCase(), r.situacao].map(celula).join('')}</tr>`).join('');
  return `<select name="formListarIrreguralidadeTribunal:selectOneMenuUF"><option value="CE" selected="selected">CE</option></select>
<select><option value="77" selected="selected">${ent(MUNICIPIO.nome.toUpperCase())}</option></select>
<table id="formPesquisaIrregularidades:dtTableBeans"><thead></thead><tbody>${linhas}</tbody></table>
${total ? `<div id="countPage">P&#225;gina 1 de 2 (${total} itens)</div>` : ''}${estado}`;
}

const detalhe = (r) => `<p>CNPJ ${r.cnpj}</p><p>Data de Publica&#231;&#227;o do Ato ${r.data}</p>
<table id="formDetalharRegistroIrregularidade:listaEventos"><tbody>${r.eventos.map((e) => `<tr>${e.map(celula).join('')}<td></td></tr>`).join('')}</tbody></table>${estado}`;

/**
 * @returns {{ fetch: typeof fetch, chamadas: {url:string, metodo:string, headers:object, redirect:string, corpo:string}[] }}
 * Opcoes: buscasIgnoradas (quantas vezes o filtro de municipio e ignorado), total, detalheDe (troca o detalhe devolvido),
 * redirecionar (destino de um 302 ja no primeiro pedido), opcoes (nomes na lista de municipios).
 */
export function transferegovFalso({ registros = REGISTROS, buscasIgnoradas = 0, total, detalheDe = (r) => r, redirecionar, opcoes = [MUNICIPIO.nome.toUpperCase()] } = {}) {
  const chamadas = [];
  let ignorar = buscasIgnoradas;
  let noDetalhe = false;
  const pagina = (corpo, status = 200, cabecalhos = []) => new Response(corpo, { status, headers: cabecalhos });
  const falso = async (url, { method, body, headers, redirect }) => {
    const corpo = String(body ?? '');
    const campos = new URLSearchParams(corpo);
    chamadas.push({ url, metodo: method, headers, redirect, corpo });
    const n = chamadas.length;
    if (redirecionar) return pagina('', 302, [['location', redirecionar]]);
    if (url === URL_PUBLICA && n === 1) return pagina(autoForm(URL_DO_PROVEDOR, 'SAMLRequest'), 200, [['set-cookie', 'JSESSIONID=sp; Path=/']]);
    if (url === URL_DO_PROVEDOR) return pagina(autoForm(new URL('/voluntarias/', URL_PUBLICA).href, 'SAMLResponse'), 403, [['set-cookie', 'JSESSIONID=idp; Path=/']]);
    if (url === new URL('/voluntarias/', URL_PUBLICA).href) return pagina('', 302, [['location', URL_PUBLICA]]);
    if (url === URL_PUBLICA) return pagina('', 302, [['location', URL_DA_LISTA]]);
    if (url === URL_DA_LISTA && method === 'GET') return pagina(`<select name="formListarIrreguralidadeTribunal:selectOneMenuUF"></select>${estado}`);
    if (url.includes('DirectLink')) return pagina(opcoes.map((o) => `<option value="77">${ent(o)}</option>`).join(''));
    if (campos.has('idIrregularidade')) {
      // Como o site: logo depois de um detalhe, o primeiro clique devolve a lista.
      if (noDetalhe) { noDetalhe = false; return pagina(lista(registros, { total })); }
      noDetalhe = true;
      return pagina(detalhe(detalheDe(registros.find((r) => r.id === campos.get('idIrregularidade')))));
    }
    if (ignorar-- > 0) return pagina(lista([{ ...REGISTROS[0], municipio: 'OUTRA CIDADE' }], { total: 700 }));
    return pagina(lista(registros, { total }));
  };
  return { fetch: falso, chamadas };
}
