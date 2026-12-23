// Registro de irregularidade do Transferegov. Sem rede: tudo contra o Transferegov falso de suporte-transferegov.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { consultarIrregularidades, COBERTURA } from '../../src/connectors/transferegov-irregularidades/index.js';
import { validarUrlOficial, URL_PUBLICA, URL_DA_LISTA, URL_DO_PROVEDOR } from '../../src/connectors/transferegov-irregularidades/origem-oficial.js';
import { transferegovFalso, MUNICIPIO, REGISTROS } from './suporte-transferegov.js';

const consultar = async (opcoesDoFalso, opcoes = {}) => {
  const falso = transferegovFalso(opcoesDoFalso);
  return { ...falso, r: await consultarIrregularidades(MUNICIPIO, { fetch: falso.fetch, ...opcoes }) };
};
const buscas = (chamadas) => chamadas.filter((c) => c.corpo.includes('buttonConsultar')).length;

test('devolve os registros do município com as datas de cada evento', async () => {
  const { r, chamadas } = await consultar();
  assert.equal(r.status, 'ok', r.motivo);
  assert.equal(r.url, URL_PUBLICA);
  assert.deepEqual(r.cobertura, COBERTURA);
  assert.ok(r.coletadoEm);
  assert.deepEqual(r.registros.map((x) => [x.dataDoRegistro, x.cnpj, x.situacao]), REGISTROS.map((x) => [x.data, x.cnpj, x.situacao]));
  assert.deepEqual(r.registros[0].eventos[0], { evento: 'Inadimplência Excluída', dataInformada: '05/03/2024', execucaoNoSistema: '05/03/2024 09:00:00' });
  assert.equal(r.registros[1].eventos.length, 1);
  for (const c of chamadas) {
    assert.equal(c.redirect, 'manual');
    assert.match(new URL(c.url).hostname, /^(discricionarias|idp)\.transferegov\.sistema\.gov\.br$/);
  }
  const noProvedor = chamadas.find((c) => c.url === URL_DO_PROVEDOR);
  assert.equal(noProvedor.headers.referer, URL_PUBLICA, 'o provedor recebe a página de origem, como num navegador');
  assert.equal(noProvedor.headers.cookie, undefined, 'o cookie de um host não vai para o outro');
});

test('quando a tela ignora o filtro de município, repete a busca e não mostra outra cidade', async () => {
  const uma = await consultar({ buscasIgnoradas: 1 });
  assert.equal(uma.r.status, 'ok', uma.r.motivo);
  assert.equal(uma.r.registros.length, 2);
  assert.equal(buscas(uma.chamadas), 2);

  const sempre = await consultar({ buscasIgnoradas: 99 });
  assert.equal(sempre.r.status, 'indisponivel');
  assert.equal(sempre.r.registros, null);
  assert.equal(buscas(sempre.chamadas), 3);
});

test('sem linhas na resposta confirmada: ok com lista vazia', async () => {
  const { r } = await consultar({ registros: [] });
  assert.equal(r.status, 'ok', r.motivo);
  assert.deepEqual(r.registros, []);
});

test('detalhe que não é o do registro não empresta datas', async () => {
  const { r } = await consultar({ detalheDe: (x) => (x.id === '22' ? REGISTROS[0] : x) });
  assert.equal(r.status, 'parcial');
  assert.ok(r.registros[0].eventos);
  assert.equal(r.registros[1].eventos, null);
});

test('mais registros que a primeira página: parcial, com o total', async () => {
  const { r } = await consultar({ total: 40 });
  assert.equal(r.status, 'parcial');
  assert.match(r.motivo, /40 registros/);
});

test('registros anunciados com a lista vazia é falha, nunca "nenhum registro encontrado"', async () => {
  const { r } = await consultar({ registros: [], total: 40 });
  assert.equal(r.status, 'indisponivel');
  assert.equal(r.registros, null);
});

test('limite de tempo: mantém os registros e diz que faltam datas', async () => {
  let relogio = 0;
  const falso = transferegovFalso();
  const r = await consultarIrregularidades(MUNICIPIO, {
    agora: () => relogio,
    fetch: async (url, opcoes) => {
      if (String(opcoes.body ?? '').includes('idIrregularidade')) relogio += 31_000;
      return falso.fetch(url, opcoes);
    },
  });
  assert.equal(r.status, 'parcial');
  assert.equal(r.registros.length, 2);
  assert.equal(r.registros[1].eventos, null);
  assert.match(r.motivo, /30 s/);
});

test('município ausente ou repetido na lista do Transferegov: indisponível, sem escolher', async () => {
  for (const opcoes of [['OUTRO'], ["VILA D'AGUA", 'VILA D AGUA']]) {
    const { r, chamadas } = await consultar({ opcoes });
    assert.equal(r.status, 'indisponivel');
    assert.equal(buscas(chamadas), 0);
  }
});

test('redirecionamento para fora dos destinos oficiais: nenhuma requisição ao destino', async () => {
  const { r, chamadas } = await consultar({ redirecionar: 'https://transferegov.exemplo.com/' });
  assert.equal(r.status, 'indisponivel');
  assert.equal(chamadas.length, 1);
});

// O provedor de identidade do site recusa (401) o pedido sem o Referer completo da página anterior.
test('o servidor envia o Referer exigido pelo site: a página oficial anterior, completa', async () => {
  const { chamadas } = await consultar();
  const provedorParaSite = new URL('/voluntarias/', URL_PUBLICA).href;
  assert.deepEqual(chamadas.slice(0, 6).map((c) => [c.url, c.headers.referer]), [
    [URL_PUBLICA, undefined],
    [URL_DO_PROVEDOR, URL_PUBLICA],
    [provedorParaSite, URL_DO_PROVEDOR],
    [URL_PUBLICA, URL_DO_PROVEDOR], // redirecionamento: o Referer continua o da página de origem
    [URL_DA_LISTA, URL_DO_PROVEDOR],
    [`${URL_DA_LISTA}?javax.portlet.faces.DirectLink=true`, URL_DA_LISTA],
  ]);
  for (const c of chamadas.slice(1)) validarUrlOficial(c.headers.referer);
});

test('sem cookie ou credencial da pessoa; o cookie de sessão do site não passa para a consulta seguinte', async () => {
  for (const { chamadas } of [await consultar(), await consultar()]) {
    assert.equal(chamadas[0].headers.cookie, undefined);
    assert.equal(chamadas[1].headers.cookie, undefined); // o primeiro pedido ao segundo host também
    for (const c of chamadas) assert.deepEqual(Object.keys(c.headers).filter((n) => n !== 'cookie' && n !== 'referer'), []);
  }
});

test('cookies e Referer não vão para o console nem para o resultado, nem quando a falha os cita', async (t) => {
  const console_ = ['log', 'info', 'warn', 'error', 'debug'].map((m) => t.mock.method(console, m, () => {}));
  const falhas = [
    [() => false, 'ok'],
    [(url) => url.includes('DirectLink'), 'indisponivel'],
    [(url, corpo) => corpo.includes('idIrregularidade'), 'parcial'],
  ];
  for (const [falha, status] of falhas) {
    const falso = transferegovFalso();
    const r = await consultarIrregularidades(MUNICIPIO, {
      fetch: async (url, opcoes) => {
        if (falha(url, String(opcoes.body ?? ''))) throw new Error(`falha em ${url} ${JSON.stringify(opcoes.headers)}`);
        return falso.fetch(url, opcoes);
      },
    });
    assert.equal(r.status, status, r.motivo);
    assert.doesNotMatch(JSON.stringify(r), /JSESSIONID|cookie|referer/i);
  }
  assert.deepEqual(console_.map((m) => m.mock.callCount()), [0, 0, 0, 0, 0]);
});

test('só o servidor usa o conector (fora do lote e do Excel), e o conector não grava em disco, log ou cache', () => {
  const src = new URL('../../src/', import.meta.url);
  const arquivos = readdirSync(src, { recursive: true }).map((a) => a.replaceAll('\\', '/')).filter((a) => a.endsWith('.js'));
  const ler = (a) => readFileSync(new URL(a, src), 'utf8');
  const conector = arquivos.filter((a) => a.startsWith('connectors/transferegov-irregularidades/'));
  assert.deepEqual(arquivos.filter((a) => !conector.includes(a) && /from '[^']*transferegov-irregularidades/.test(ler(a))), ['app/server.js']);
  assert.equal(conector.length, 2);
  // O único import do conector é a lista de destinos: nada de disco, registro ou cache.
  assert.deepEqual(conector.flatMap((a) => [...ler(a).matchAll(/from '([^']+)'|import\(/g)].map((m) => m[1])), ['./origem-oficial.js']);
  for (const a of conector) assert.doesNotMatch(ler(a), /console\.|process\./, a);
});

test('só https, host e caminho exatos', () => {
  for (const url of [URL_PUBLICA, URL_DO_PROVEDOR]) validarUrlOficial(url);
  for (const url of [
    URL_DO_PROVEDOR.replace('https', 'http'),
    'https://idp.transferegov.sistema.gov.br.exemplo.com/idp/',
    'https://idp.transferegov.sistema.gov.br:8443/idp/',
    'https://u:s@idp.transferegov.sistema.gov.br/idp/',
    'https://idp.transferegov.sistema.gov.br/outro',
    'não é url',
  ]) assert.throws(() => validarUrlOficial(url), { name: 'ErroDeOrigemNaoPermitida' }, url);
});
