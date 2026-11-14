// Teste COM REDE (so o IBGE; nada do Google): baixa o arquivo oficial "Localidades do Brasil 2022" (~4,5 MB) para uma
// pasta temporaria e confere as contagens, os codigos e as capitais. Roda com `npm.cmd run test:rede`.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { obterLocalidades, limparCacheDeMemoria, distanciaEmLinhaRetaEmMetros, CAPITAIS_ESTADUAIS } from '../../src/connectors/localidades-ibge/index.js';

let pasta;
after(async () => { if (pasta) await rm(pasta, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

test('arquivo real do IBGE: 5.569 sedes, 26 capitais estaduais e 1 federal, por codigo; pontos plausiveis', { timeout: 120_000 }, async () => {
  pasta = await mkdtemp(path.join(tmpdir(), 'localidades-real-'));
  limparCacheDeMemoria();
  const r = await obterLocalidades({ pastaDoCache: pasta });
  assert.deepEqual(r.contagens, { sedes: 5569, capitaisEstaduais: 26, capitaisFederais: 1 });
  assert.equal(r.fonte.desatualizado, false);
  assert.match(r.fonte.sha256DoZip, /^[0-9a-f]{64}$/);
  assert.equal(r.fonte.datum, 'SIRGAS 2000 (EPSG:4674)');

  const taua = r.sedes['2313302'];
  assert.deepEqual([taua.nome, taua.uf], ['Tauá', 'CE']);
  assert.ok(taua.latitude < -5.9 && taua.latitude > -6.1 && taua.longitude < -40.2 && taua.longitude > -40.4);
  assert.equal(r.capitais.CE.codigoIbge, '2304400');
  assert.equal(r.sedes['5203500'].nome, 'Bom Jesus', 'por codigo (o nome difere da lista do app: "Bom Jesus de Goiás")');
  assert.equal(Object.hasOwn(r.sedes, '5300108'), false, 'Brasilia nao e sede municipal');
  assert.equal(Object.hasOwn(r.sedes, '2605459'), false, 'Fernando de Noronha nao tem sede');
  assert.equal(r.capitalFederal.codigoIbge, '5300108');
  for (const [uf, c] of Object.entries(CAPITAIS_ESTADUAIS)) {
    assert.equal(r.capitais[uf].codigoIbge, c.codigoIbge, uf);
    assert.equal(r.sedes[c.codigoIbge].latitude, r.capitais[uf].latitude, `${uf}: a capital tambem tem a sua sede, no mesmo ponto`);
  }
  const d = distanciaEmLinhaRetaEmMetros(taua, r.capitais.CE) / 1000;
  assert.ok(d > 250 && d < 330, `Taua-Fortaleza em linha reta: ${d.toFixed(1)} km`);

  // Todas as sedes ficam no Brasil e dentro da propria UF por codigo.
  for (const s of Object.values(r.sedes)) {
    assert.match(s.codigoIbge, /^\d{7}$/);
    assert.ok(s.latitude >= -34 && s.latitude <= 6 && s.longitude >= -74 && s.longitude <= -28, s.codigoIbge);
  }
  console.log(`   IBGE real: ${Object.keys(r.sedes).length} sedes; zip ${r.fonte.tamanhoDoZipEmBytes} bytes; sha256 ${r.fonte.sha256DoZip.slice(0, 12)}…`);
});
