// Suporte de teste (nao e um teste): um DOM de mentira, minimo, para rodar os scripts REAIS da pagina
// (src/app/public/manual.js, rotas.js e app.js) sem navegador e sem instalar nada. So implementa o que esses scripts usam.
// Nada de rede: `fetch` fica "pendurado" para sempre (nenhuma resposta), entao a pagina fica so com o que o teste desenha.
// Um teste pode passar `responder` para simular o servidor local (por exemplo, /api/selecao).
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

export class NoFalso {}

export class TextoFalso extends NoFalso {
  constructor(dados) { super(); this.data = String(dados); }
  get textContent() { return this.data; }
}

/** Seletores simples (sem combinadores): tag, .classe, #id, [attr], [attr="v"], [attr$="v"] e combinacoes. */
function combina(elemento, seletor) {
  const partes = seletor.match(/(^[a-z][\w-]*)|(\.[\w-]+)|(#[\w-]+)|(\[[^\]]+\])/gi) ?? [];
  return partes.every((p) => {
    if (p[0] === '.') return elemento.className.split(/\s+/).includes(p.slice(1));
    if (p[0] === '#') return elemento.id === p.slice(1);
    if (p[0] === '[') {
      const m = /^\[([\w-]+)(?:(\$?=)"?([^"\]]*)"?)?\]$/.exec(p);
      if (!m) return false;
      const valor = elemento.getAttribute(m[1]);
      if (!m[2]) return valor !== null;
      return m[2] === '=' ? valor === m[3] : valor !== null && valor.endsWith(m[3]);
    }
    return elemento.localName === p.toLowerCase();
  });
}

export class ElementoFalso extends NoFalso {
  constructor(tag) {
    super();
    this.localName = String(tag).toLowerCase();
    this.tagName = this.localName.toUpperCase();
    this.atributos = new Map();
    this.filhos = [];
    this.pai = null;
    this.ouvintes = new Map();
    this.dataset = {};
    this.value = '';
    this.checked = false;
    this.disabled = false;
    this.focado = false;
  }
  setAttribute(nome, valor) { this.atributos.set(nome, String(valor)); }
  getAttribute(nome) { return this.atributos.has(nome) ? this.atributos.get(nome) : null; }
  hasAttribute(nome) { return this.atributos.has(nome); }
  removeAttribute(nome) { this.atributos.delete(nome); }
  get id() { return this.getAttribute('id') ?? ''; }
  set id(v) { this.setAttribute('id', v); }
  get className() { return this.getAttribute('class') ?? ''; }
  set className(v) { this.setAttribute('class', v); }
  get title() { return this.getAttribute('title') ?? ''; }
  set title(v) { this.setAttribute('title', v); }
  get hidden() { return this.hasAttribute('hidden'); }
  set hidden(v) { if (v) this.setAttribute('hidden', ''); else this.removeAttribute('hidden'); }
  get classList() {
    const alvo = this;
    const lista = () => alvo.className.split(/\s+/).filter(Boolean);
    return {
      add: (...c) => { alvo.className = [...new Set([...lista(), ...c])].join(' '); },
      remove: (...c) => { alvo.className = lista().filter((x) => !c.includes(x)).join(' '); },
      contains: (c) => lista().includes(c),
      toggle: (c, forcar) => {
        const tem = lista().includes(c);
        const quer = forcar ?? !tem;
        if (quer && !tem) this.add(c);
        if (!quer && tem) this.remove(c);
        return quer;
      },
    };
  }
  append(...nos) {
    for (const n of nos) {
      if (n === null || n === undefined) continue;
      const no = n instanceof NoFalso ? n : new TextoFalso(n);
      if (no instanceof ElementoFalso) no.pai = this;
      this.filhos.push(no);
    }
  }
  replaceChildren(...nos) { this.filhos = []; this.append(...nos); }
  remove() { if (this.pai) this.pai.filhos = this.pai.filhos.filter((f) => f !== this); }
  get textContent() { return this.filhos.map((f) => f.textContent).join(''); }
  set textContent(t) { this.filhos = []; if (t !== '' && t !== null && t !== undefined) this.append(String(t)); }
  addEventListener(tipo, funcao) { this.ouvintes.set(tipo, [...(this.ouvintes.get(tipo) ?? []), funcao]); }
  /** Simula o evento (so para testes): chama os ouvintes registrados. */
  disparar(tipo, evento = {}) { for (const f of this.ouvintes.get(tipo) ?? []) f({ type: tipo, preventDefault() {}, target: this, ...evento }); }
  focus() { this.focado = true; }
  scrollIntoView() {}
  *descendentes() { for (const f of this.filhos) if (f instanceof ElementoFalso) { yield f; yield* f.descendentes(); } }
  querySelectorAll(seletor) { return [...this.descendentes()].filter((e) => combina(e, seletor)); }
  querySelector(seletor) { return this.querySelectorAll(seletor)[0] ?? null; }
}

/** Le os atributos de uma tag HTML (`a="1" b c='2'`). */
function atributosDaTag(texto) {
  const atributos = new Map();
  for (const m of texto.matchAll(/([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g)) atributos.set(m[1], m[2] ?? m[3] ?? '');
  return atributos;
}

/** Documento falso: um elemento (vazio) para cada id do HTML real, com os atributos originais; e o <body>. */
export function criarDocumento(html) {
  const registro = new Map();
  for (const m of html.matchAll(/<([a-z][\w-]*)\b([^>]*\bid="[^"]+"[^>]*)>/gi)) {
    const e = new ElementoFalso(m[1]);
    for (const [k, v] of atributosDaTag(m[2])) e.setAttribute(k, v);
    registro.set(e.id, e);
  }
  const body = new ElementoFalso('body');
  const tagBody = /<body\b([^>]*)>/i.exec(html);
  if (tagBody) for (const [k, v] of atributosDaTag(tagBody[1])) body.setAttribute(k, v);
  return {
    body,
    createElement: (tag) => new ElementoFalso(tag),
    createTextNode: (texto) => new TextoFalso(texto),
    getElementById: (id) => registro.get(id) ?? null,
    registro,
  };
}

export const lerPublico = (arquivo) => readFile(new URL(`../../src/app/public/${arquivo}`, import.meta.url), 'utf8');

/**
 * Abre a pagina "de verdade" (index.html + manual.js + rotas.js + app.js) num contexto isolado, como o navegador faz ao
 * abrir ou recarregar. Cada chamada e uma pagina NOVA (como um recarregamento).
 * @param {object} [opcoes]
 * @param {(url: string, opcoes: object) => ({status?: number, corpo: any}|undefined|Promise<any>)} [opcoes.responder]
 *   servidor local de mentira; sem retorno, o pedido fica pendurado
 * @param {Record<string, string>} [opcoes.armazenado]  conteudo que o navegador ja teria no localStorage
 * @returns {{ doc, elemento(id), executar(codigo), armazenamento: {chamadas: any[]}, pedidos: any[] }}
 */
export async function abrirPagina({ responder = null, armazenado = {} } = {}) {
  const html = await lerPublico('index.html');
  const doc = criarDocumento(html);
  const armazenamento = { chamadas: [], dados: new Map(Object.entries(armazenado)) };
  const pedidos = [];
  const buscar = async (url, opcoes = {}) => {
    pedidos.push({ url: String(url), metodo: opcoes.method ?? 'GET', corpo: opcoes.body ?? null, opcoes });
    const resposta = responder ? await responder(String(url), opcoes) : undefined;
    if (resposta === undefined) return new Promise(() => {}); // nunca responde
    const status = resposta.status ?? 200;
    return { ok: status >= 200 && status < 300, status, json: async () => structuredClone(resposta.corpo) };
  };
  const localStorage = {
    getItem: (k) => { armazenamento.chamadas.push(['getItem', k]); return armazenamento.dados.get(k) ?? null; },
    setItem: (k, v) => { armazenamento.chamadas.push(['setItem', k]); armazenamento.dados.set(k, String(v)); },
    removeItem: (k) => { armazenamento.chamadas.push(['removeItem', k]); armazenamento.dados.delete(k); },
  };
  const contexto = vm.createContext({
    document: doc,
    Node: NoFalso,
    localStorage,
    window: { confirm: () => true },
    fetch: buscar, // nenhuma rede: so o `responder` do teste
    setTimeout, clearTimeout, setInterval, clearInterval, URLSearchParams, AbortController, console,
  });
  for (const arquivo of ['manual.js', 'rotas.js', 'app.js']) {
    vm.runInContext(await lerPublico(arquivo), contexto, { filename: arquivo });
  }
  return {
    doc,
    elemento: (id) => doc.getElementById(id),
    executar: (codigo) => vm.runInContext(codigo, contexto),
    contexto,
    armazenamento,
    pedidos,
  };
}

/**
 * O que a pessoa ENXERGA em `no` no modo dado: espelha as regras do CSS (hidden, .so-detalhado no simplificado,
 * .so-simplificado no detalhado). O teste confere separadamente que o CSS real tem essas regras.
 */
const ELEMENTOS_DE_BLOCO = new Set(['div', 'p', 'h1', 'h2', 'h3', 'h4', 'li', 'ul', 'ol', 'tr', 'td', 'th', 'table', 'thead', 'tbody', 'details', 'summary', 'section', 'article', 'header', 'footer', 'main', 'form', 'fieldset', 'legend', 'label', 'dl', 'dt', 'dd', 'pre', 'button', 'select', 'textarea', 'input', 'br']);
export function textoVisivel(no, modo) {
  if (no instanceof TextoFalso) return no.data;
  if (no.hasAttribute('hidden')) return '';
  const classes = no.className.split(/\s+/);
  if (modo === 'simplificada' && classes.includes('so-detalhado')) return '';
  if (modo !== 'simplificada' && classes.includes('so-simplificado')) return '';
  const texto = no.filhos.map((f) => textoVisivel(f, modo)).join(''); // texto em linha (span, strong, a) se junta sem espaco, como no navegador
  return ELEMENTOS_DE_BLOCO.has(no.localName) ? ` ${texto} ` : texto; // blocos ficam separados
}
export const normalizar = (texto) => texto.replace(/\s+/g, ' ').trim();
