# Primeiro uso real assistido do pacote portátil: roteiro e ficha

**Situação (registro de 07/12/2026): EXECUTADO PELO USUÁRIO, que relatou "TUDO deu certo".** É uma declaração geral: os valores por
fonte e os itens do Excel **não foram informados** e não foram conferidos pelo assistente (ver a ficha). O roteiro foi preparado em
03/12/2026 só a partir da leitura do código e da documentação.
**Esta não é a última etapa global** (ver o fim do documento).

## 1. Antes de começar

**O que acessa a internet**
- **Ao abrir, sozinho:** o aplicativo busca a lista de municípios no IBGE (se não houver cópia com menos de 7 dias neste computador).
- **Ao consultar:** IBGE, Siconfi, CAPAG e CAUC.
- **Ao baixar CAPAG e CAUC, o próprio aplicativo pode tentar até 3 vezes** (esperas de 1 s e 3 s) antes de mostrar a falha. É o
  comportamento atual do código, e este roteiro não o altera. Da sua parte, **não repita**.
- **Google:** as rotas devem estar desligadas. O processo do Microsoft Edge pode fazer conexões próprias, não identificadas.

**O que não fazer neste teste**
- Não clicar em "Tauá-CE (2313302)" nem em "Consultar", no fim da página (repetiria as consultas).
- Não registrar conferência do Transferegov (pediria o nome de uma pessoa).
- Não ligar as rotas, não criar nem editar `.env`.

**Onde o Excel será salvo**

```
%LOCALAPPDATA%\ConsultaPrefeituras\exportacoes\consulta-prefeituras_AAAA-MM-DD_HHMMSS_lote-<id>.xlsx
```

A tela mostra só `exportacoes\<nome do arquivo>`, não o caminho inteiro. Para abrir a pasta: tecla Windows + R, cole
`%LOCALAPPDATA%\ConsultaPrefeituras\exportacoes` e confirme. (Caminho lido em `desktop/portatil/lancar.js`, `src/app/caminhos.js` e
`src/app/exportacoes.js`; a pasta não foi aberta na preparação.)

**Dados que o teste cria em `%LOCALAPPDATA%\ConsultaPrefeituras`**

| Caminho | Conteúdo | Depois de fechar |
|---|---|---|
| `cache\municipios.json` | Lista pública de municípios do IBGE | Fica |
| `preferencias\selecao-municipios.json` | O município selecionado (Tauá) | Fica |
| `exportacoes\*.xlsx` | A planilha exportada | Fica |
| `tmp\execucao-*\` | Temporários e perfil do Edge | Apagado (pode sobrar se o fechamento não for confirmado) |

Seguindo o roteiro, `dados\` e `.env` **não** são criados. Os arquivos de CAPAG e CAUC ficam só na memória. Nada é apagado
automaticamente e **não há cópia de segurança**. O link "Baixar de novo" criaria outra cópia na pasta de downloads do Edge: não clique.

## 2. Regra de parada

**Pare** se aparecer qualquer um destes:
- "Endereço recusado" ou "redirecionamento";
- aviso ou bloqueio do antivírus ou do Windows, ou "spawn EPERM";
- fonte "indisponível", "parcial" ou "erro";
- "NÃO CONFIRMADO", "Não foi possível…" ou qualquer outra falha;
- rotas do Google que não apareçam como DESLIGADAS.

("Pendente" em Transferegov e rotas é esperado, não é falha.)

**Como parar**
1. **Não clique de novo, não repita a consulta e não reabra o aplicativo.**
2. **Não contorne:** não desative o antivírus, não crie exceção, não renomeie nem edite arquivos.
3. Se um lote estiver rodando, espere terminar. "Ver detalhes" só mostra o resultado já obtido, sem consultar de novo.
4. **Copie a mensagem** (selecione o texto e Ctrl+C; na janela do PowerShell, selecione e tecle Enter). Se for um aviso do antivírus
   que não deixa copiar, transcreva.
5. Feche a janela do aplicativo no X, anote o passo e me envie a ficha. Marque o resto como "não executado".

**Antes de me enviar qualquer texto:** troque o nome do seu usuário do Windows por `<usuario>` (ele aparece nos caminhos, como
`C:\Users\...`). Não envie dados pessoais, senhas, chaves, o `.env` nem imagens com outras janelas.

## 3. Roteiro

Comandos no PowerShell, na pasta do projeto.

**Passo 0. Conferências sem rede**

```powershell
$env:APP_DADOS
```

Não deve aparecer nada. Se aparecer um caminho, pare: os dados iriam para outro lugar.

```powershell
& .\dist-portatil\ConsultaPrefeituras-portatil-0.1.0-win-x64\iniciar.cmd --verificar
```

Esperado: `VERIFICADO: Node v24.23.0 (x64) carregou o aplicativo e as bibliotecas.`

**Passo 1. Abrir (pelo PowerShell, para o texto não sumir)**

```powershell
& .\dist-portatil\ConsultaPrefeituras-portatil-0.1.0-win-x64\iniciar.cmd
```

Esperado: "Servidor do aplicativo em http://127.0.0.1:…", um aviso de rede, "Janela do Edge aberta" e a página "Consulta de
prefeituras". A janela de comandos **não mostra as mensagens do servidor**: erros de consulta aparecem na própria página.

**Passo 2. Rotas desligadas.** Antes de clicar em qualquer coisa, no painel "Rotas até a capital": deve estar escrito que a consulta
"está DESLIGADA", e o botão de consultar rotas deve estar desativado.

**Passo 3. Selecionar Tauá.** A seleção deve começar vazia (se não estiver, pare e anote). Busque `Tauá`, UF `CE`, e clique em
"Adicionar". Confira "Municípios selecionados (1)".

**Passo 4. Consultar.** Clique **uma vez** em "Consultar selecionados (1)" e espere (cada fonte tem limite de 2 minutos). Depois abra
"Ver detalhes" e "Mostrar informações detalhadas" e preencha a ficha B.

**Passo 5. Exportar e abrir no Excel.** Clique **uma vez** em "Exportar para Excel", anote o nome do arquivo, abra a pasta (seção 1) e
abra a planilha. Confira a ficha C. Feche o Excel sem salvar alterações.

**Passo 6. Encerrar.** Feche a janela do aplicativo no X. Esperado no PowerShell: "Janela fechada: o processo aberto saiu e o perfil
temporário deixou de estar em uso." Depois:

```powershell
$LASTEXITCODE
```

Esperado: `0`.

**Passo 7. Reabrir com duplo clique** em `iniciar.cmd`, na pasta `dist-portatil\ConsultaPrefeituras-portatil-0.1.0-win-x64`. Confira
se Tauá continua em "Municípios selecionados" e se as rotas continuam desligadas. O resultado da consulta **não** volta (esperado: ele
fica só na memória). **Não consulte de novo.** Feche no X; a janela preta deve fechar sozinha. Se ela ficar parada pedindo uma tecla,
copie o texto antes.

## 4. Ficha

Preencha com **OK**, **FALHA** ou **NÃO EXECUTADO**. Não escreva nomes de pessoas.

- Data e hora de início: não informada
- Computador: (x) o de desenvolvimento ( ) outro
- Pacote: `ConsultaPrefeituras-portatil-0.1.0-win-x64` (código do projeto no commit `a5168f6`)

**Como ler este registro**
- **Terminal:** lido pelo assistente no painel Terminal, em comandos executados pelo usuário.
- **Usuário:** resposta dada pelo usuário para aquele item.
- **Não detalhado:** coberto apenas pelo relato geral "TUDO deu certo"; sem resposta específica. Não é conferência do item.
- O assistente não viu as janelas do aplicativo nem a planilha, não leu `.env` nem dados locais e não consultou nenhuma fonte.

### A. Abertura

| Item | Resultado | Mensagem ou observação |
|---|---|---|
| `$env:APP_DADOS` vazio | OK | Terminal: nada impresso |
| `iniciar.cmd --verificar` | OK | Terminal: "VERIFICADO: Node v24.23.0 (x64) carregou o aplicativo e as bibliotecas." |
| `iniciar.cmd` abriu a janela | OK | Terminal: "Janela do Edge aberta" |
| Rotas DESLIGADAS ao abrir | Não detalhado | |
| Tauá adicionado, seleção com 1 | Não detalhado | |

### B. Consulta de Tauá

A última coluna é o que o projeto registrou em consultas anteriores. **Não é critério de aprovação:** os dados podem ter mudado de
período. Registre a diferença.

**Não detalhado:** status, valores, períodos e mensagens não foram informados. As colunas ficam em branco, e os valores da última
coluna **não** valem como resultado deste teste.

| Fonte e campo | Status | Valor mostrado | Período ou referência | Mensagem de indisponibilidade | Registrado antes |
|---|---|---|---|---|---|
| IBGE: população estimada | | | | | 65.035 (2026) |
| IBGE: transferências correntes (%) | | | | | cerca de 86,2% (2025) |
| IBGE: numerador (modo detalhado) | | | | | R$ 412.518.643,81 (2025) |
| IBGE: denominador (modo detalhado) | | | | | R$ 478.576.619,30 (2025) |
| Siconfi: despesa com pessoal | | | | | 38,02% (2026, 2º quadrimestre) |
| Siconfi: DCL/RCL calculado | | | | | -11,50% |
| Siconfi: DCL/RCL ajustada | | | | | -12,30% |
| CAPAG: classificação | | | | | B (arquivo 01/09/2026, ano-base 2025) |
| CAUC: itens do extrato | | | | | 28 itens, 1 desabilitado (pesquisa de 06/11/2026) |

Horário de coleta mostrado (modo detalhado): ____________
Tempo aproximado do lote: ____________

### C. Excel

| Item | Resultado | Observação |
|---|---|---|
| Mensagem "Arquivo salvo em…" (anote o nome do arquivo) | Não detalhado | |
| Arquivo encontrado na pasta indicada | Não detalhado | |
| Abriu no Excel sem aviso de arquivo danificado | Não detalhado | |
| 7 abas: Resumo, Detalhes, CAUC itens, Transferegov (manual), Transferegov ocorrências, Rotas, Fontes e notas | Não detalhado | |
| Valores iguais aos da tela; ausentes em célula vazia (não zero) | Não detalhado | |
| Transferegov como "não conferido" | Não detalhado | |
| Aba "Rotas" sem distância | Não detalhado | |

### D. Encerramento e reabertura

| Item | Resultado | Mensagem ou observação |
|---|---|---|
| Fechou no X; mensagem de janela fechada | OK | Terminal: "Janela fechada: o processo aberto saiu e o perfil temporário deixou de estar em uso." |
| `$LASTEXITCODE` igual a 0 | OK | Terminal: 0 |
| Reabriu com duplo clique | Não detalhado | |
| Tauá continuou selecionado | OK | Usuário: sim |
| Rotas DESLIGADAS na reabertura | OK | Usuário: sim |
| Segundo fechamento sem erro; janela preta fechou sozinha | OK | Usuário: a janela preta fechou sozinha |

### E. Erros, mensagens e diferenças observadas

Passo, o que você fez, mensagem copiada e o que esperava:

1. Terminal: `iniciar.cmd` digitado no PowerShell sem o caminho respondeu que o termo não é reconhecido. Foi o jeito de chamar o
   comando, não uma falha do aplicativo.

Nenhum outro erro, mensagem ou diferença foi relatado.

### F. Conclusão

(x) Tudo OK ( ) Concluído com diferenças ( ) Interrompido no passo ____

Marcado pelo relato geral do usuário ("TUDO deu certo"), não por conferência item a item.

Não executado: nada foi relatado como não executado. Os itens "Não detalhado" não têm confirmação específica.

## 5. Depois deste teste (não é a última etapa global)

Passar neste roteiro vale só para este computador e para Tauá. Continuam pendentes: teste em outro computador; instalação (etapas 5 a 8
do plano: instalador, assistente da primeira execução, endurecimento, atualização e assinatura); fases de produto do
`docs/kit-lgpd-produto.md`; retenção, parada até a revisão jurídica; confirmação jurídica da licença do `worker-f` antes de qualquer
distribuição comercial. O mini mapa não está planejado (retirado do roadmap em 23/12/2026).
