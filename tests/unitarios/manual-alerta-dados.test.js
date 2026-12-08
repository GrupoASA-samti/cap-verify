// Alerta de CPF, e-mail e telefone nos campos de texto livre da conferencia manual. Roda os scripts reais da
// pagina num DOM de mentira (suporte-dom.js): sem navegador, sem rede e sem dados reais. Todos os valores
// abaixo sao ficticios (os CPFs sao os exemplos usuais do calculo dos digitos).
import test from 'node:test';
import assert from 'node:assert/strict';
import { abrirPagina } from './suporte-dom.js';

const CPF = '529.982.247-25';
const EMAIL = 'pessoa@exemplo.test';
const TELEFONE = '(85) 99999-0000';

async function detector() {
  const pagina = await abrirPagina();
  const detectar = pagina.executar('tiposDeDadoPessoalNoTexto');
  return (texto) => Array.from(detectar(texto)); // copia para um array deste contexto
}

test('detecta e-mail, inclusive com o "@" escrito como %40 num endereco', async () => {
  const detectar = await detector();
  for (const texto of [EMAIL, `Falar com ${EMAIL}.`, 'nome.sobrenome+x@orgao.ce.gov.br', 'https://exemplo.test/?contato=pessoa%40exemplo.test']) {
    assert.deepEqual(detectar(texto), ['e-mail'], texto);
  }
});

test('detecta CPF com digitos verificadores validos, com ou sem pontuacao', async () => {
  const detectar = await detector();
  for (const texto of [CPF, '52998224725', '529982247-25', 'CPF: 111.444.777-35.', 'CPF-11144477735', 'https://exemplo.test/consulta?cpf=52998224725&x=1']) {
    assert.deepEqual(detectar(texto), ['CPF'], texto);
  }
});

test('nao trata como CPF digitos verificadores errados nem digitos todos iguais', async () => {
  const detectar = await detector();
  for (const texto of ['529.982.247-24', '123.456.789-00', '111.111.111-11', '00000000000']) {
    assert.deepEqual(detectar(texto), [], texto);
  }
});

test('detecta telefone com DDD nos formatos usuais', async () => {
  const detectar = await detector();
  for (const texto of [
    TELEFONE, '(85)99999-0000', '(85) 9 9999-0000', '(085) 3437-1234', '(85) 3437 1234', '+55 85 99999-0000', '+5585999990000',
    '85 99999-0000', '85-99999-0000', '85 3437-1234', '85 99999 0000', '85999990000', `Ligar para ${TELEFONE}, à tarde.`,
  ]) assert.deepEqual(detectar(texto), ['telefone'], texto);
});

test('nao alerta para datas, valores em reais, codigos IBGE, numeros de processo e outros numeros', async () => {
  const detectar = await detector();
  for (const texto of [
    // datas e periodos
    '08/12/2026', '2026-12-08', '08.12.2026 14:30', 'de 01/01/2025 a 31/12/2025', 'exercícios 2025-2026', 'Anexo 12 2025-2026',
    // valores em reais
    'R$ 1.234.567,89', 'R$ 412.518.643,81', 'R$ 52998224725', 'R$85999990000', '52998224725,00', 'saldo de -55.932.863,00',
    // codigos IBGE
    '2313302', 'Tauá (2313302)', '2313302, 2304400, 3304805', '2313302 2304400', '231330',
    // numeros de processo, convenio, emenda e CNPJ
    '23000.012345/2025-67', 'Processo 00000.000000/2025-00', '0001234-56.2025.8.06.0001', 'Convênio 902345/2020', 'Proposta 012345/2025',
    'Emenda 202537120004', '12.345.678/0001-95', '12345678000195', '000012345678901234567',
    // telefone sem DDD, texto comum e vazio
    '3437-1234', '99999-0000', 'Sem ocorrência em consulta ao portal.', 'reunião @ sala 2', '', null, undefined,
  ]) assert.deepEqual(detectar(texto), [], String(texto));
});

test('um numero que serve de CPF e de celular conta so como CPF; tipos diferentes sao somados', async () => {
  const detectar = await detector();
  assert.deepEqual(detectar('85900000109'), ['CPF']); // digitos validos e tambem com cara de DDD 85 + celular
  assert.deepEqual(detectar(`${CPF}, ${EMAIL}, ${TELEFONE}`), ['CPF', 'e-mail', 'telefone']);
});

// ------------------------------------------------------------------ na tela

// Os nove campos de texto livre que trazem o aviso fixo.
const CAMPOS = [
  'manual-responsavel', 'manual-fonteConsultada', 'manual-urlDaFonte', 'manual-observacoes',
  'manual-ocorrencias-0-tipo', 'manual-ocorrencias-0-descricao', 'manual-motivoNaoConfirmado',
  'manual-retirar-responsavel', 'manual-retirar-motivo',
];

function registroFicticio(dados = {}) {
  const atual = {
    situacao: 'conferido_com_ocorrencia', responsavel: 'Fulana de Tal', dataConferencia: '2026-11-20',
    fonteConsultada: 'Portal Transferegov', quantidadeOcorrencias: '1', // texto: o DOM de mentira nao converte o valor
    ocorrencias: [{ tipo: 'exemplo', descricao: 'sem detalhes', situacaoDaOcorrencia: 'vigente' }], ...dados,
  };
  return {
    versao: 1,
    atual,
    resumo: { situacao: atual.situacao, rotulo: 'conferido com ocorrência', dataConferencia: atual.dataConferencia, responsavel: atual.responsavel, registradoEm: '2026-11-20T15:00:00.000Z', conferenciaAntiga: false, diasDesdeConferencia: 1, versao: 1, quantidadeOcorrencias: atual.quantidadeOcorrencias },
    historico: [], totalDeRevisoes: 1, revisoesOmitidas: 0,
  };
}

async function abrirEditor({ dados = {}, responder = null } = {}) {
  const pagina = await abrirPagina({ responder });
  pagina.contexto.__reg = registroFicticio(dados);
  pagina.executar(`
    manualAoMudar = () => {};
    cacheManual.set('2313302', __reg.resumo);
    manualEditor = { municipio: { codigoIbge: '2313302', nome: 'Tauá', uf: 'CE' }, registro: __reg, sujo: false };
    manualDesenharEditor();`);
  const achar = (seletor) => pagina.elemento('manual-editor').querySelector(seletor);
  const digitar = (id, texto) => { const c = achar(`#${id}`); c.value = texto; c.disparar('input'); return c; };
  const alerta = (id) => achar(`#${id}-alerta-dados`);
  return { pagina, achar, digitar, alerta };
}

test('cada campo de texto livre mostra o alerta, sem repetir o conteudo, e o alerta some quando o trecho e apagado', async () => {
  const { achar, digitar, alerta } = await abrirEditor();
  for (const id of CAMPOS) {
    assert.ok(alerta(id), `sem elemento de alerta: ${id}`);
    assert.equal(alerta(id).textContent, '', id);
    assert.equal(alerta(id).getAttribute('aria-live'), 'polite', id);
    assert.ok(achar(`#${id}`).getAttribute('aria-describedby').split(' ').includes(`${id}-alerta-dados`), id);

    const texto = `Contato: ${EMAIL}, CPF ${CPF}, fone ${TELEFONE}`;
    const campo = digitar(id, texto);
    assert.equal(alerta(id).textContent, 'Atenção: este texto parece conter CPF, e-mail e telefone. Confira antes de salvar.', id);
    for (const trecho of [EMAIL, CPF, TELEFONE, '529', '99999']) assert.ok(!alerta(id).textContent.includes(trecho), `${id}: repetiu o conteúdo`);
    assert.equal(campo.value, texto, `${id}: o texto digitado não pode ser alterado`);
    assert.equal(campo.getAttribute('aria-invalid'), null, `${id}: o alerta não é um erro de validação`);

    digitar(id, `CPF ${CPF}`);
    assert.equal(alerta(id).textContent, 'Atenção: este texto parece conter CPF. Confira antes de salvar.', id);
    digitar(id, 'Contato: ');
    assert.equal(alerta(id).textContent, '', `${id}: o alerta deveria sumir`);
  }
});

test('campos sem texto livre (data, quantidade, situacao) nao ganham alerta', async () => {
  const { alerta } = await abrirEditor();
  for (const id of ['manual-dataConferencia', 'manual-quantidadeOcorrencias', 'manual-ocorrencias-0-dataInicio', 'manual-ocorrencias-0-dataFim', 'manual-ocorrencias-0-situacaoDaOcorrencia']) {
    assert.equal(alerta(id), null, id);
  }
});

test('digitar nao faz pedido ao servidor, nao usa o armazenamento do navegador e nao altera o registro', async () => {
  const { pagina, digitar, alerta } = await abrirEditor();
  const pedidos = pagina.pedidos.length;
  const armazenamento = pagina.armazenamento.chamadas.length;
  const registro = JSON.stringify(pagina.contexto.__reg);
  for (const id of CAMPOS) digitar(id, `${CPF} ${EMAIL} ${TELEFONE}`);
  assert.ok(alerta('manual-observacoes').textContent.startsWith('Atenção'));
  assert.equal(pagina.pedidos.length, pedidos);
  assert.equal(pagina.armazenamento.chamadas.length, armazenamento);
  assert.equal(JSON.stringify(pagina.contexto.__reg), registro);
});

test('um registro ja salvo com telefone mostra o alerta ao abrir, sem gravar nada', async () => {
  const { pagina, achar, alerta } = await abrirEditor({ dados: { observacoes: `Falar com ${TELEFONE}` } });
  assert.equal(alerta('manual-observacoes').textContent, 'Atenção: este texto parece conter telefone. Confira antes de salvar.');
  assert.equal(achar('#manual-observacoes').value, `Falar com ${TELEFONE}`);
  assert.ok(!pagina.pedidos.some((p) => p.metodo !== 'GET'));
});

test('ao remover uma ocorrencia, o alerta acompanha o texto que mudou de posicao', async () => {
  const ocorrencias = [
    { tipo: 'a', descricao: 'sem detalhes', situacaoDaOcorrencia: 'vigente' },
    { tipo: 'b', descricao: `CPF ${CPF}`, situacaoDaOcorrencia: 'vigente' },
  ];
  const { achar, alerta } = await abrirEditor({ dados: { ocorrencias, quantidadeOcorrencias: '2' } });
  assert.equal(alerta('manual-ocorrencias-0-descricao').textContent, '');
  assert.ok(alerta('manual-ocorrencias-1-descricao').textContent.includes('CPF'));
  achar('[aria-label="Remover a ocorrência 1"]').disparar('click');
  assert.ok(alerta('manual-ocorrencias-0-descricao').textContent.includes('CPF'));
  assert.equal(alerta('manual-ocorrencias-1-descricao'), null);
});

test('salvar continua funcionando com o alerta visivel: o texto vai como foi digitado e a mensagem de sucesso aparece no lugar certo', async () => {
  const responder = (url, opcoes) => (opcoes.method === 'PUT' ? { corpo: { registro: registroFicticio(), avisos: [] } } : undefined);
  const { pagina, achar, digitar, alerta } = await abrirEditor({ responder });
  const texto = `Contato ${EMAIL}`;
  digitar('manual-observacoes', texto);
  assert.ok(alerta('manual-observacoes').textContent.includes('e-mail'));

  // O DOM de mentira nao copia o atributo "value" para a propriedade, como o navegador faz no botao de opcao.
  const opcao = achar('#manual-situacao-conferido_com_ocorrencia');
  opcao.value = 'conferido_com_ocorrencia';
  opcao.checked = true;
  achar('#manual-formulario').disparar('submit');
  await new Promise((resolver) => setImmediate(resolver));

  const envios = pagina.pedidos.filter((p) => p.metodo === 'PUT');
  assert.equal(envios.length, 1);
  assert.equal(envios[0].url, '/api/transferegov-manual/2313302');
  const corpo = JSON.parse(envios[0].corpo);
  assert.deepEqual(Object.keys(corpo), ['versaoEsperada', 'dados']); // nada novo vai ao servidor
  assert.equal(corpo.dados.observacoes, texto);
  assert.ok(achar('[role="status"]').textContent.startsWith('Conferência salva'));
  assert.equal(alerta('manual-observacoes').textContent, ''); // o editor foi redesenhado com o registro devolvido
});
