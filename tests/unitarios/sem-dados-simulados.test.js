// O aplicativo em uso real nao pode usar respostas simuladas: nem o codigo do app nem o que entra no pacote importa as
// fontes falsas, o isolamento ou os apoios de teste. So leitura de arquivos do projeto.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ler = (relativo) => readFile(path.join(RAIZ, relativo), 'utf8');
const IMPORTA_SIMULACAO = /(?:from\s+|import\s*\(\s*|require\s*\(\s*)['"`][^'"`]*(?:simulacao|isolamento|fontes-falsas|servidor-teste|tests\/|suporte-)/;

test('src/ e os arquivos do pacote nao importam fontes simuladas nem apoios de teste', async () => {
  const gerador = await ler('desktop/portatil/gerar-pacote.js');
  const doPacote = [...gerador.matchAll(/'(desktop\/[\w./-]+\.js)'/g)].map((m) => m[1]);
  assert.ok(doPacote.includes('desktop/portatil/lancar.js'), 'a lista do pacote foi lida');
  assert.ok(!doPacote.some((a) => /simulacao|servidor-teste|testar-pacote/.test(a)), 'o pacote nao leva a simulacao');
  const doSrc = (await readdir(path.join(RAIZ, 'src'), { recursive: true }))
    .filter((a) => a.endsWith('.js')).map((a) => `src/${a.replaceAll('\\', '/')}`);
  for (const arquivo of [...doSrc, ...doPacote]) assert.doesNotMatch(await ler(arquivo), IMPORTA_SIMULACAO, arquivo);
});

test('a consulta automatica do Transferegov usa o conector real, e o iniciador entregue nao carrega isolamento', async () => {
  const servidor = await ler('src/app/server.js');
  assert.match(servidor, /import \{ consultarIrregularidades \} from '\.\.\/connectors\/transferegov-irregularidades\/index\.js';/);
  assert.match(servidor, /criarFilaDeIrregularidades\(\{ consultar: consultarIrregularidades \}\)/, 'sem outro fetch, funcao ou opcao');
  const lancar = await ler('desktop/portatil/lancar.js');
  assert.match(lancar, /iniciarServidor = \(\{ env: ambiente, travaDoServidor \}\) => iniciarServidorDoPacote\(\{ env: ambiente, travaDoServidor, sessao: true \}\)/);
});
