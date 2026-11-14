// Pre-carregamento SO PARA TESTES: troca o fetch do servidor por um "Google falso" e um "IBGE falso" (arquivo de
// localidades de teste). Nao ha rede para o Google nem chave real. Usado assim:
//   node --import ./tests/rede/suporte/preload-google-falso.mjs src/app/server.js
// Variaveis (so dos testes): FAKE_LOG (arquivo onde registrar as chamadas), FAKE_CONTROLE (JSON com a resposta do
// "Google"), FAKE_IBGE_ZIP (ZIP de teste servido no lugar do IBGE), FAKE_CHAVE_ESPERADA (chave falsa de teste).
import { appendFileSync, readFileSync } from 'node:fs';

const fetchReal = globalThis.fetch;
const arquivoDeLog = process.env.FAKE_LOG;
const arquivoDeControle = process.env.FAKE_CONTROLE;
const zipDoIbge = process.env.FAKE_IBGE_ZIP ? readFileSync(process.env.FAKE_IBGE_ZIP) : null;
const chaveEsperada = process.env.FAKE_CHAVE_ESPERADA ?? '';

const registrar = (linha) => { if (arquivoDeLog) appendFileSync(arquivoDeLog, `${JSON.stringify(linha)}\n`); };

globalThis.fetch = async (entrada, init = {}) => {
  const url = typeof entrada === 'string' ? entrada : entrada.url;
  if (url.startsWith('https://routes.googleapis.com/')) {
    const cabecalhos = init.headers ?? {};
    registrar({
      tipo: 'google',
      url,
      metodo: init.method,
      chaveNoCabecalho: chaveEsperada !== '' && cabecalhos['X-Goog-Api-Key'] === chaveEsperada,
      urlTemChave: chaveEsperada !== '' && url.includes(chaveEsperada),
      corpoTemChave: chaveEsperada !== '' && String(init.body ?? '').includes(chaveEsperada),
      mascara: cabecalhos['X-Goog-FieldMask'],
      corpo: JSON.parse(init.body ?? '{}'),
    });
    const controle = arquivoDeControle ? JSON.parse(readFileSync(arquivoDeControle, 'utf8')) : { http: 200, corpo: { routes: [{ distanceMeters: 330_480 }] } };
    return new Response(JSON.stringify(controle.corpo ?? {}), { status: controle.http ?? 200, headers: { 'content-type': 'application/json' } });
  }
  if (zipDoIbge && url.startsWith('https://geoftp.ibge.gov.br/')) {
    registrar({ tipo: 'ibge-zip', url });
    return new Response(zipDoIbge, { status: 200, headers: { 'content-length': String(zipDoIbge.length), 'last-modified': 'Wed, 19 Nov 2025 19:15:00 GMT' } });
  }
  return fetchReal(entrada, init);
};
