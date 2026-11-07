# Aplicação web — Etapa 1: esqueleto local

## Status: implementado e executado em 06/11/2026 (Tauá-CE)

Decisão do usuário: a v1 é **local**, acessível só no computador dele.

## O que foi feito

Uma página que consulta **um município por código IBGE** e mostra, em blocos
separados, o resultado dos quatro conectores existentes (IBGE, Siconfi, CAPAG,
CAUC) mais um bloco de **pendências**. Nenhum conector foi alterado.

```
Navegador  →  http://127.0.0.1:3000
Servidor Node (src/app/server.js, node:http, sem dependências novas)
  ├─ GET /                 página (src/app/public/index.html, app.js, estilo.css)
  └─ GET /api/consulta?codigo=NNNNNNN
         └─ src/app/consolidar.js → chama os 4 conectores em paralelo
```

### Arquivos novos
- `src/app/server.js` — servidor local.
- `src/app/consolidar.js` — orquestra os conectores e traduz cada resultado para
  o formato comum de **bloco/campo** (valor, unidade, status, motivo, fonte,
  referência, data de coleta, URL de origem).
- `src/app/public/index.html`, `app.js`, `estilo.css` — interface.
- `package.json`: script `web`.

### Como rodar
```
npm.cmd run web
```
Abra `http://127.0.0.1:3000` e use "Consultar" ou "Tauá-CE (2313302)". Para
encerrar: `Ctrl+C`. Outra porta: `$env:PORT = 3001; npm.cmd run web`.

## Comportamento

- Cada bloco tem status `ok`, `parcial`, `indisponível` ou `pendente`; cada
  campo traz a **referência própria** do dado (período do Siconfi, arquivo e
  ano-base do CAPAG, data da pesquisa do CAUC, ano da população do IBGE). A
  tela nunca mostra uma data única para tudo.
- **Falha isolada:** se uma fonte falha, só o bloco dela fica `indisponível`,
  com o motivo. Testado com um código inexistente (9999999): os quatro blocos
  ficaram indisponíveis com motivos próprios e nada quebrou.
- **Limite de tempo** de 120 s por fonte. Os conectores continuam sem timeout
  próprio; o limite está só nesta camada (a requisição de fundo não é
  cancelada).
- Siconfi: os dois índices de DCL/RCL aparecem separados (calculado e ajustado),
  com a fórmula no rótulo.
- CAPAG: aviso de que a classificação não indica irregularidade.
- CAUC: aviso de que os dados abertos não substituem o extrato diário e que a
  tela não conclui "regular/irregular"; os 28 itens ficam numa tabela
  expansível. A população do CAUC fica só nos detalhes.
- Pendências exibidas: irregularidades/inadimplências do Transferegov
  (conferência manual) e distância até a capital (não implementada).
- Cada bloco tem "Dados brutos do conector (JSON)" para conferência.

## Resultado real para Tauá (executado)

Servidor e página abertos no navegador do app, sem erros no console. IBGE: 65.035
habitantes (2026). Siconfi (2026, 2º quadrimestre): 38,02%, -11,50% (calculado) e
-12,30% (ajustada). CAPAG: B (arquivo de 01/09/2026, ano-base 2025). CAUC: 28
itens, 27 com data de validade e 1 desabilitado, data da pesquisa 06/11/2026.
Tempo da consulta: cerca de 12 a 13 s. `npm audit`: 0 vulnerabilidades.

## Segurança desta etapa

- Escuta **somente em 127.0.0.1** (conferido com `netstat`), nunca em 0.0.0.0.
- Rejeita `Host` diferente de `127.0.0.1:3000` / `localhost:3000` (403), contra
  DNS rebinding. Só GET/HEAD (POST → 405).
- Arquivos estáticos por **lista fixa**; `/package.json` e `/../package.json`
  dão 404.
- A única entrada é o código IBGE de 7 dígitos (validado no servidor e no
  navegador); nunca URL.
- Textos das fontes entram na página com `textContent` (sem `innerHTML`);
  links só se começarem com `https://`.
- Cabeçalhos: CSP restritiva (`default-src 'self'`), `nosniff`, `no-store`,
  `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`.
- No máximo 3 consultas simultâneas; consultas repetidas do mesmo município em
  andamento compartilham a mesma execução.
- Nenhuma credencial é usada nesta etapa. Sem dependências novas.

## O que não foi confirmado / limites

- Só Tauá e o código inexistente 9999999 foram testados. Não testei o
  comportamento com a fonte realmente fora do ar, nem o limite de 120 s.
- Cada consulta baixa de novo o arquivo nacional do CAPAG e do CAUC (sem cache).
  *(Resolvido na etapa 3: ver `docs/app-web-etapa-03.md`.)*
- *(Correção posterior)* A lista "Detalhes" de cada bloco saía como texto
  "[object HTMLElement]"; corrigido na etapa 3.
- Só um município por vez; sem busca por nome (etapa 2).
- Não há testes automatizados (etapa 7).
- A interface foi vista pela leitura do texto da página e uma captura reduzida;
  não testei celular nem impressão.

## Próxima etapa

Etapa 2: busca por nome/UF e seleção de vários municípios, com a lista do IBGE
em cache.
