// Fase 1 do roteiro do produto: avisos junto aos campos de texto livre da conferencia manual.
// Testes estaticos (sem navegador): conferem que cada campo livre gravado traz o aviso, que o aviso e
// visivel (classe propria no CSS) e ligado ao campo (aria-describedby), e que o texto nao bloqueia nada
// nem afirma conformidade legal.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const ler = (relativo) => readFile(new URL(`../../${relativo}`, import.meta.url), 'utf8');

test('cada campo de texto livre gravado na conferencia manual traz um aviso de dados pessoais', async () => {
  const js = await ler('src/app/public/manual.js');
  const comAviso = [
    // [rotulo exato na tela, controle, constante do aviso]
    ['Responsável pela conferência *', 'responsavel', 'AVISO_DO_RESPONSAVEL'],
    ['Fonte ou página consultada', 'fonte', 'AVISO_DADOS_PESSOAIS'],
    ['Endereço (URL) da página, se quiser guardar', 'url', 'AVISO_DA_URL'],
    ['Observações', 'observacoes', 'AVISO_DADOS_PESSOAIS'],
    ['Tipo', 'tipo', 'AVISO_CURTO'],
    ['Descrição', 'descricao', 'AVISO_DADOS_PESSOAIS'],
    ['Por que não foi possível confirmar? *', 'motivo', 'AVISO_DADOS_PESSOAIS'],
    ['Quem está retirando? *', 'retirarResponsavel', 'AVISO_DO_RESPONSAVEL'],
    ['Motivo *', 'retirarMotivo', 'AVISO_DADOS_PESSOAIS'],
  ];
  const escapar = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (const [rotulo, controle, aviso] of comAviso) {
    // rotuloCampo('<rotulo>', <controle>, <qualquer coisa na mesma linha>, <AVISO>)
    const padrao = new RegExp(`rotuloCampo\\('${escapar(rotulo)}', ${controle}, [^\\n]*?${aviso}\\)`);
    assert.match(js, padrao, `campo sem aviso: ${rotulo}`);
  }
});

test('o aviso e visivel, fica logo abaixo do campo e e ligado a ele para leitores de tela', async () => {
  const js = await ler('src/app/public/manual.js');
  assert.match(js, /class: 'aviso-dados'/);
  assert.match(js, /setAttribute\('aria-describedby'/);
  const css = await ler('src/app/public/estilo.css');
  assert.match(css, /\.aviso-dados \{[^}]*color: var\(--parcial-texto\)/);
});

test('os textos dos avisos orientam sem bloquear e sem afirmar conformidade legal', async () => {
  const js = await ler('src/app/public/manual.js');
  const textos = ['AVISO_DADOS_PESSOAIS', 'AVISO_DO_RESPONSAVEL', 'AVISO_DA_URL', 'AVISO_CURTO'].map((nome) => {
    const m = new RegExp(`const ${nome} = '([^']+)';`).exec(js);
    assert.ok(m, `constante ausente: ${nome}`);
    return m[1];
  });
  assert.match(textos[0], /Não registre dados pessoais de terceiros/);
  assert.match(textos[0], /dados sensíveis/);
  for (const t of textos) {
    assert.doesNotMatch(t, /LGPD|conformidade|garant|\blei\b/i, t);
    assert.doesNotMatch(t, /bloque|proibid|não será salv/i, t);
  }
});

test('a tela nao bloqueia o envio: a deteccao de CPF, e-mail ou telefone nao participa do formulario nem do envio', async () => {
  const js = await ler('src/app/public/manual.js');
  // A deteccao existe so para o alerta junto ao campo (ver manual-alerta-dados.test.js). Do editor em diante
  // (leitura dos dados, envio, submit e retirada) nada a consulta.
  const inicioDoEditor = js.indexOf('function manualDesenharEditor');
  assert.ok(inicioDoEditor > 0);
  assert.doesNotMatch(js.slice(inicioDoEditor), /tiposDeDadoPessoalNoTexto|mensagemDoAlertaDeDados|ligarAlertaDeDados|alerta-dados/);
});
