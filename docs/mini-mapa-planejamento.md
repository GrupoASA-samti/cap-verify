# Mini mapa das rotas: NÃO PLANEJADO (retirado do roadmap em 23/12/2026)

**Decisão do usuário (23/12/2026):** não haverá a integração com a Maps JavaScript API nem alternativa de mini mapa que crie dependência
de serviços externos, chaves, configuração ou manutenção. O mapa seria apenas visual e criaria essa complexidade.

**Nada foi implementado:** nenhuma API habilitada, nenhuma chave criada ou usada, nenhuma chamada ao Google. As rotas atuais continuam.

O texto abaixo é o planejamento de 21/12/2026, **só como histórico**: não há tarefa nem decisão pendente.

## O que é

Um mapa pequeno junto da rota já mostrada na tela: município → capital, com o traçado, desenhado pela **Maps JavaScript API**.

## Arquitetura proposta

- **Duas chaves separadas.** A atual (`GOOGLE_MAPS_ROUTES_API_KEY`, só Routes) **continua só no servidor** e nunca vai à página.
  O mapa precisa de uma **segunda chave, de navegador**, que fica visível para quem usa o computador; a proteção dela são as
  restrições, não o sigilo.
- Restrições da chave de navegador, no Google Cloud:
  - API: somente **Maps JavaScript API**;
  - aplicativo: **referenciador de site** `http://127.0.0.1` e `http://localhost`. A porta do pacote muda a cada abertura; a
    documentação de chaves do Google Cloud indica que uma restrição sem porta aceita qualquer porta, **mas não há fonte oficial
    específica para 127.0.0.1: conferir no console antes de depender disso**;
  - cota diária de carregamentos de mapa e alerta de orçamento (alerta **não bloqueia** cobrança).
- Uma restrição por `localhost` é fraca: outro programa no computador pode imitar o referenciador. A cota é o que limita o prejuízo.
- Configuração: `GOOGLE_MAPS_BROWSER_KEY` e um liga/desliga próprio no `.env`, **desligado por padrão**; sem eles, nada muda.
- **Só no clique** ("Ver no mapa"), uma vez por rota. Nenhuma consulta ou desenho automático.
- O traçado viria da mesma chamada de rotas, pedindo também `routes.polyline.encodedPolyline` na máscara. **Conferir o SKU
  cobrado com esse campo antes de ligar.** Traçado e distância ficam só na tela (mesma regra de hoje: nada salvo nem exportado).

## O que muda no projeto

- `Content-Security-Policy` do servidor: liberar os domínios do Google **só quando o mapa estiver ligado**.
- A página passa a falar com o Google direto: `sem-telemetria.test.js`, o texto de "nenhuma telemetria" e o kit LGPD precisam
  dizer isso (o Google recebe o IP do computador e os pontos exibidos).
- Atribuição e logotipo do mapa como o Google exige; o mapa não pode ser capturado nem guardado.
- Contador local próprio de carregamentos, como o das rotas.

## Custo (conferir na página oficial antes de ligar)

Carregamento de mapa é o SKU **Dynamic Maps**: pesquisa de 21/12/2026 indica 10.000 gratuitos por mês e depois US$ 7 por 1.000,
por conta de faturamento. Fontes: [preços](https://developers.google.com/maps/billing-and-pricing/pricing),
[uso e cobrança](https://developers.google.com/maps/documentation/javascript/usage-and-billing),
[segurança de chaves](https://developers.google.com/maps/api-security-best-practices).
