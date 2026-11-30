# Sistema de Gestão Pilotis

Aplicativo web para acompanhar finanças, clientes e orçamentos, obras, equipe, POPs, conformidade e IA Operacional. Cada ambiente começa vazio. Importe ou cadastre os registros da empresa para alimentar os indicadores.

## Código

| Local | Responsabilidade |
| --- | --- |
| `src/modules/` e `src/components/ui/` | Módulos React, navegação responsiva e componentes compartilhados |
| `src/domain/` | Regras e cálculos de parcelas, DRE, folha, fluxo de caixa, cronograma e indicadores |
| `src/services/` e `src/lib/firestorePages.ts` | Transações, auditoria, consultas paginadas, fila offline e anexos |
| `server.ts` e `src/server/` | Express, verificação de ID token, consultas da IA e Gemini |
| `firestore.rules`, `storage.rules` e `firebase.json` | Regras e seleção do banco nomeado |
| `build/fieldPwa.ts` e `public/` | Manifesto, ícones e service worker |
| `src/domain/__tests__/` e `tests/` | Testes de domínio, integrações e autorização no emulador |

## Coleções do Firestore

| Uso | Caminhos |
| --- | --- |
| Empresa e equipe | `companySettings/{uid}`, `employees`, `employees/{id}/occurrences`, `allocations` |
| Comercial e financeiro | `clients`, `quotes`, `parcelas`, `transactions`, `debts` |
| Obras e campo | `projects`, `stages`, `baselines`, `scheduleProgress`, `projectRisks`, `dailyLogs`, `dailyLogs/{id}/photos`, `fieldSync` |
| Pós-obra | `projectClosures`, `projectFollowUps`, `warrantyCalls` |
| Procedimentos | `pops`, `popVersions`, `popMediaChunks` |
| Conformidade | `complianceItems`, `complianceFiles`, `tenders` |
| IA e auditoria | `conversasIA/{uid}/mensagens` (backend), `auditLogs` |

O app usa o projeto e o banco de `firebase-applet-config.json`. O banco de `firebase.json` precisa ter o mesmo identificador. As listas do cliente são filtradas por proprietário e limitadas a 201 documentos por requisição. A página extra detecta a existência de mais registros. A sincronização inicial percorre as páginas necessárias para os cálculos e a exportação. As leituras dos módulos da IA usam páginas de até 200 registros. O Admin SDK usa IAM e o backend aplica o filtro por UID da sessão.

## Conta autorizada

A conta do Pilotis é `gabrielmaxgestor@gmail.com`. Ela precisa existir no Firebase Authentication do projeto indicado em `firebase-applet-config.json`, com o provedor **E-mail/senha** e o e-mail verificado. A senha é definida no Firebase Authentication.

Para ativar a mudança em um ambiente já publicado, atualize `VITE_COMPANY_EMAIL` e `COMPANY_EMAIL` se estiverem definidas na hospedagem. Faça um novo build e publique as regras do Firestore no banco nomeado. Publique também `storage.rules` para os anexos de Conformidade e, quando configurado, para as fotos do diário. Coordene as publicações na mesma janela para manter o cliente e as regras com o mesmo e-mail.

Os registros pertencem ao UID que os criou. Se a conta autorizada for trocada por uma conta com outro UID, a alteração do e-mail autorizado por si só não transfere os registros.

## Links de verificação de e-mail

O Pilotis carrega a ação de e-mail na própria página inicial. A pessoa precisa clicar em **Confirmar e-mail** para aplicar o código do Firebase. Abrir a página, inclusive por uma pré-visualização de e-mail, não aplica o código. A mesma tela atende à redefinição de senha e à recuperação de endereço porque o Firebase usa uma única URL de ação para todos os modelos.

1. Publique a versão que inclui a tela de confirmação.
2. No Firebase Console do projeto `climbing-starlight-m8gvj`, abra **Authentication → Modelos**, edite um dos modelos e escolha **Personalizar URL de ação**. Use a página inicial da versão publicada, por exemplo `https://pilotis-five.vercel.app/`. A configuração se aplica aos novos e-mails de todos os modelos.
3. Entre no Pilotis e clique em **Reenviar e-mail de verificação**. Abra a mensagem nova, clique em **Confirmar e-mail** e volte ao app. Se precisar, clique em **Já verifiquei, entrar** na mesma sessão.
4. Confira também **Esqueci a senha** e a abertura de um link expirado no ambiente de homologação. Os links antigos continuam apontando para o endereço original.

O código do link é de uso único. Para diagnosticar uma falha, compartilhe apenas a mensagem exibida ou o domínio do link.
[Documentação do Firebase sobre a URL de ação personalizada](https://firebase.google.com/docs/auth/custom-email-handler).

## Desenvolvimento e verificação

Use Node.js 24. O ambiente deve ter uma conta corporativa com e-mail verificado no Firebase Authentication. Configure o mesmo endereço em `VITE_COMPANY_EMAIL` no build do cliente, `COMPANY_EMAIL` no servidor e em `firestore.rules` e `storage.rules`. Use `.env.example` como referência local. `GEMINI_API_KEY` fica no servidor. Para consultas reais locais da IA, use credenciais padrão da aplicação (ADC) de um projeto de teste.

```sh
npm ci
npm run lint
npm test
npm run dev
```

O comando `npm test` roda os testes de domínio e os arquivos `tests/*.mjs`. Os testes de integração executam os serviços do app com um Firestore em memória, incluindo rollback simulado. Os testes que verificam as regras do Firestore exigem o emulador. Execute-os em um projeto demonstrativo local com Java disponível.

```sh
npx firebase-tools emulators:exec --only firestore --project demo-pilotis "node --test tests/firestore.rules.test.mjs"
```

No navegador, repita a conferência em 390 px e 1440 px. Percorra navegação, abas e ações com Tab, Shift+Tab, setas, Enter e Escape. Confira foco visível, retorno do foco após fechar modais, texto dos status, colunas convertidas em listas e a movimentação de cartões do Kanban pelo botão **Mover**. Faça a primeira abertura da PWA online. Os registros e fotos capturados offline permanecem em fila até o servidor confirmar a gravação.

## Integração contínua

A `main` só recebe merge quando os jobs **Aplicação (Node 22)** e **Regras do Firestore** estiverem verdes no workflow **CI**. O workflow roda em pull requests e em pushes na `main`. O job de Aplicação executa lint, testes de domínio e de integração e o build. O job de Regras usa o emulador com o projeto `demo-pilotis`.

Para aplicar esse bloqueio no GitHub, a proteção da branch `main` deve exigir os dois jobs como verificações de status obrigatórias.

O comando `npm audit --omit=dev` registra avisos para revisão. Falhas de lint, de teste ou de build bloqueiam o CI.

## WhatsApp

Em Configurações → WhatsApp, edite os modelos de parcela, material, marco e depoimento. Cada modelo lista as variáveis que aceita. Os atalhos usam o telefone do cadastro vinculado à obra, com DDD. Abra a conversa, envie pelo WhatsApp e volte ao Pilotis para confirmar o registro. O histórico fica no cadastro do cliente, na subcoleção `clients/{clientId}/whatsappHistory`, com data, modelo, responsável e referência de origem. Os textos preenchidos e os números de telefone ficam fora do histórico.

## Relatórios de andamento

No planejamento da obra, abra **Relatórios**, escolha o mês e selecione as fotos sincronizadas do diário para as quais há autorização de divulgação. Cada foto precisa de legenda. O PDF registra o progresso observado no mês selecionado, as conclusões datadas e a posição atual do cronograma e das pendências. Registre as aprovações do cliente na mesma aba.

O servidor grava o PDF em `projects/{projectId}/workReports/{reportId}/pdf` e as aprovações em `projects/{projectId}/clientApprovals`. O link de leitura vale 30 dias, pode ser revogado e é resolvido pelo hash do token em `workReportShares`. Após enviar o PDF ou o link ao cliente, confirme em **Registrar envio**. Geração, gestão de links e confirmação de envio ficam na auditoria. Abertura de links exige o backend publicado. Quando as fotos estão no Firebase Storage, a conta de serviço do Cloud Run precisa de acesso de leitura aos objetos do diário.

## Teste ponta a ponta do ciclo de uma obra

Com Node 24 e Java 21, execute na raiz do repositório:

```sh
npm ci
npx playwright install --only-shell chromium
npx --yes firebase-tools emulators:exec --project demo-pilotis --only auth,firestore "npm run test:e2e"
```

O Playwright inicia a aplicação na porta 4183 e usa Auth em 9099 e Firestore em 8080. Cada cenário entra pela tela de login com uma conta verificada de teste e um POP pré-cadastrado. O fluxo cria os registros de negócio pela interface e confere os dados persistidos no emulador. Os cenários de 1440 e 390 px rodam em sequência. Em caso de falha, a captura de tela e o trace ficam em `test-results/e2e` e no artefato `ciclo-da-obra-falhas` do CI.

## Licitações e PNCP

Em Clientes e Orçamentos → Licitações, crie uma busca com UF ou município, palavras-chave separadas por vírgula e faixa de valor opcional. Os termos correspondem ao objeto e ignoram acentos e caixa. Se houver faixa, editais com estimativa indisponível ficam fora. Consulte a busca e use **Acompanhar** para registrar o edital, os prazos de abertura e encerramento no horário de Brasília e um checklist editável de habilitação. O número de controle do PNCP evita cadastros duplicados. Os editais manuais continuam disponíveis.

O [OpenAPI oficial em produção](https://pncp.gov.br/api/consulta/v3/api-docs) de `GET /api/consulta/v1/contratacoes/proposta` exige data final e número da página e aceita filtros opcionais por UF, código IBGE e modalidade. O tamanho permitido é de 10 a 50 registros por página. O manual de consulta v1.0 descreve um limite anterior de 500 registros. A documentação consultada não informa uma cota de requisições. O Pilotis consulta editais de todas as modalidades com prazo nos próximos 60 dias, em lotes de 50 registros por localidade. O cache no servidor expira em 10 minutos. As buscas ficam na coleção `pncpSearches`. O backend valida o token Firebase da conta autorizada e consulta PNCP e IBGE sem chaves dessas APIs.

Para repetir o aceite com dados reais, defina `PILOTIS_LIVE_PNCP=1` ao executar `npx firebase-tools emulators:exec --only firestore --project demo-pilotis "node --test tests/pncp.live.test.mjs"`. O teste salva uma busca no emulador, consulta o PNCP pelo servidor do Pilotis e confere os prazos, o checklist e a proteção contra duplicatas ao acompanhar um edital.

## Hoje e caixa mínimo

Após entrar, a tela Hoje reúne atrasos abertos, vencimentos até sete dias, etapas aguardando, pessoas sem etapa na semana e chamados de garantia. Os atalhos abrem o registro ou o formulário do módulo de origem. Ao registrar a resolução no módulo, a lista é recalculada a partir das coleções já sincronizadas.

Em Configurações → Caixa mínimo, salve o limite em reais (`cashMinimum`) e o número de meses futuros (`cashWarningMonths`, de 1 a 12). Hoje e Dashboard comparam o saldo projetado sem o funil com esse limite, incluindo o mês atual. Sem configuração, o aviso usa limite zero e cinco meses futuros.

## Relatórios e precificação

O menu **Relatórios**, também disponível em **Mais** no celular, reúne margens por obra, margens por tipo e indicadores do funil. Cada aba exporta PDF e Excel. As margens seguem o DRE do Financeiro, inclusive o consolidado de obras encerradas e as correções por estorno. As médias por tipo têm o mesmo peso para cada obra com dados. A dispersão usa o desvio padrão amostral em pontos percentuais.

A sugestão no orçamento exige pelo menos três obras encerradas do mesmo tipo com área do orçamento vinculado, receita e custo realizados. Ela mostra a média dos custos por m² e por categoria, a margem média e uma referência de BDI baseada no custo indireto registrado no DRE dividido pelo custo direto real. O sistema compara a margem da proposta à meta da empresa e à média histórica, quando disponível.

O funil usa a mesma taxa de conversão de Clientes e Orçamentos. O ticket médio usa o valor original dos orçamentos ganhos. O tempo médio considera ganhos com datas de criação e fechamento. Para os registros anteriores, a data de confirmação é usada quando há uma obra vinculada com data registrada. A origem mais lucrativa usa o resultado real acumulado das obras encerradas.

## Avisos externos

Em **Configurações → Avisos externos**, habilite cada canal, selecione os tipos, informe a antecedência e defina o horário do resumo em Brasília. Os canais começam desativados. O e-mail diário reúne apenas avisos novos. O push é reservado para itens vencidos, vencimentos até amanhã e caixa negativo. Cada vencimento é registrado uma vez por canal e, no push, por aparelho. Os avisos contêm título genérico e link para o Pilotis.

1. No backend publicado em HTTPS, configure `PILOTIS_PUBLIC_URL` com a origem do app e `PILOTIS_NOTICE_SECRET` com um segredo aleatório de pelo menos 32 caracteres. Guarde o segredo nas configurações privadas do backend, nunca na interface.
2. Na conta da empresa, crie um projeto no Google Apps Script com o conteúdo de `scripts/pilotisNotices.gs`. Nas **Propriedades do script**, configure `PILOTIS_URL` e o mesmo `PILOTIS_NOTICE_SECRET`. Rode `installPilotisNotices` uma vez e autorize as permissões de chamada HTTP e de envio por e-mail. O acionador consulta o backend a cada 15 minutos. O resumo sai na primeira consulta após o horário escolhido e a revisão de urgências ocorre uma vez por hora.
3. No Firebase, configure as credenciais de Web Push da seção Cloud Messaging e coloque a chave **pública** em `PILOTIS_FCM_VAPID_KEY` no backend. A conta de execução precisa consultar o usuário autorizado, acessar o Firestore e enviar mensagens FCM no projeto. Abra a PWA instalada no celular e escolha **Ativar push neste aparelho**. No iPhone, use o app adicionado à tela inicial em iOS 16.4 ou posterior.
4. Publique as regras do Firestore e o novo service worker junto com o backend. Teste com uma conta a pagar com vencimento amanhã e execute o acionador duas vezes. Ao desligar um canal ou tipo nas preferências, o servidor deixa de selecionar os avisos correspondentes.

O Apps Script usa a cota de envio da conta. O servidor reserva os avisos antes do envio para evitar repetição em reexecuções. Caso haja falha no transporte depois da reserva, o aviso não é reenviado automaticamente. O código não provisiona Cloud Scheduler, Cloud Functions nem serviço de e-mail pago.

## Notas de recebimentos

Em **Configurações → Notas fiscais**, cadastre a URL HTTPS do emissor municipal e o prazo do alerta (7 dias por padrão). Em **Financeiro → A receber** ou **Conformidade → Notas fiscais**, use **Emitir nota** para abrir o emissor. Depois, registre o número no Pilotis e, se disponível, informe a data, o link ou anexe o arquivo da nota. O número atualiza a situação da parcela e do lançamento associado. O Dashboard contabiliza os recebimentos realizados com nota pendente e alerta sobre as parcelas que atingiram o prazo configurado.

## Pacote para o contador

Em **Financeiro → Pacote para o contador**, informe as datas inicial e final e quem registrou a operação. O ZIP contém uma planilha Excel e um CSV equivalente para cada aba, incluindo o resumo. Mesmo um período sem registros gera os arquivos com cabeçalhos fixos e **Sem dados**. A auditoria guarda o responsável, a data da geração e o recorte.

O resumo da planilha documenta os critérios. Os lançamentos realizados entram pela data do movimento, os previstos pelo vencimento. Parcelas são filtradas pelo recebimento. A folha usa as competências completas do intervalo e é agrupada por centro de custo e categoria. Dívidas refletem o saldo atual dos registros com próximo vencimento dentro do período. O pacote omite contatos, nomes de pessoas, comprovantes e descrições livres dos lançamentos.

## Anexos de conformidade

Em **Conformidade → Anexos**, consulte o arquivo atual, as versões anteriores e os anexos removidos. PDFs e imagens têm prévia. DOCX pode ser baixado. O limite é de 10 MB. Os objetos usam o caminho `complianceAttachments/{uid}/{obraOuEmpresa}/{documento}/{versao}/{nomeSanitizado}`. A remoção lógica retira a versão atual e mantém o arquivo e o registro de auditoria.

Publique `storage.rules`, `firestore.rules` no banco nomeado e o app com o backend. O bucket configurado em `firebase-applet-config.json` deve estar provisionado. A conta de serviço do Cloud Run precisa de leitura, criação e exclusão de objetos no bucket (a exclusão só é usada para limpar uploads rejeitados). Os arquivos legados continuam disponíveis durante a migração.

Para migrar, use uma estação com as credenciais de aplicação do projeto configuradas, acesso de leitura e escrita ao Firestore e acesso de leitura e criação no bucket. Use o UID da conta da empresa exibido no Firebase Authentication.

```sh
npm run migrate:compliance -- --owner UID_DA_CONTA --report relatorio-conformidade-previa.json
npm run migrate:compliance -- --owner UID_DA_CONTA --report relatorio-conformidade-migracao.json --apply
```

A prévia identifica o que pode ser migrado. A execução grava o SHA-256, relê cada objeto e atualiza a referência antes de retirar os bytes do Firestore. O JSON lista os arquivos, os totais e os motivos das falhas. A execução pode ser repetida. Registros sem documento correspondente ou com arquivo incompatível permanecem no Firestore para conferência. O CI publica um relatório separado do teste no emulador.

## Publicação no Cloud Run

1. Confirme o projeto, o banco nomeado e o e-mail corporativo. Use um projeto de homologação para o primeiro deploy.
2. Habilite Cloud Run, Cloud Build, Artifact Registry e Secret Manager. Crie uma conta de serviço dedicada ao runtime. Conceda acesso de leitura e gravação ao Firestore de destino (por exemplo, `roles/datastore.user` nesse projeto) e `roles/secretmanager.secretAccessor` no segredo `pilotis-gemini-api-key`. Armazene a chave Gemini no Secret Manager.
3. A partir da raiz do repositório, publique o contêiner. O exemplo usa o e-mail padrão do projeto. Para outro e-mail, alinhe também o build do cliente e as regras antes de publicar.

```sh
gcloud run deploy pilotis \
  --source . \
  --project "$PROJECT_ID" \
  --region "$REGION" \
  --service-account "$RUNTIME_SERVICE_ACCOUNT" \
  --set-env-vars "COMPANY_EMAIL=gabrielmaxgestor@gmail.com" \
  --set-secrets "GEMINI_API_KEY=pilotis-gemini-api-key:latest" \
  --allow-unauthenticated
```

A URL da interface é pública. O Firebase Authentication protege os módulos e o endpoint de IA exige o ID token da conta verificada. O servidor lê a porta `PORT` fornecida pelo Cloud Run. Consulte `/healthz` após o deploy e verifique que `/api/ai/chat` sem token retorna 401.

4. Confirme que o cliente novo já está servindo as consultas paginadas antes de publicar as regras com limite obrigatório. Em produção, oriente usuários com uma aba antiga aberta a recarregar. Execute `npx firebase-tools deploy --only firestore:rules --project "$PROJECT_ID"`.
5. Confira o domínio do Cloud Run no Firebase Authentication e valide login, recebimentos, planejamento e IA. Aplique `storage.rules` para habilitar o acesso aos anexos de Conformidade e às fotos que usam o Storage. O modo padrão gravará JPEGs na subcoleção do Firestore. Para Storage, configure também CORS e gere a imagem com `VITE_DAILY_LOG_PHOTO_BACKEND=storage`.

Referências oficiais de publicação do [Cloud Run](https://cloud.google.com/run/docs/deploying-source-code) e de [segredos no Cloud Run](https://cloud.google.com/run/docs/configuring/services/secrets).

### Resumo semanal automático

O comando `node server.js --weekly-summary` roda o mesmo processamento do resumo sob demanda, encontra a conta verificada pelo e-mail corporativo e registra uma execução por semana em `conversasIA`. As entradas agendadas aparecem no histórico com autoria “Sistema”. O botão de resumo sob demanda continua disponível.

Use a imagem atual do Pilotis em `PILOTIS_IMAGE` e uma conta de serviço em `SCHEDULER_SERVICE_ACCOUNT` para invocar o job. Habilite a API do Cloud Scheduler. A conta de execução definida em `RUNTIME_SERVICE_ACCOUNT` também precisa de `firebaseauth.users.get` para localizar a conta, disponível em `roles/firebaseauth.viewer`. Se o serviço usa `GEMINI_MODEL` ou outro `COMPANY_EMAIL`, replique essas configurações no job.

```sh
gcloud run jobs deploy pilotis-resumo-semanal \
  --project "$PROJECT_ID" --region "$REGION" --image "$PILOTIS_IMAGE" \
  --service-account "$RUNTIME_SERVICE_ACCOUNT" \
  --command node --args server.js,--weekly-summary \
  --set-env-vars "COMPANY_EMAIL=gabrielmaxgestor@gmail.com" \
  --set-secrets "GEMINI_API_KEY=pilotis-gemini-api-key:latest"

gcloud run jobs execute pilotis-resumo-semanal \
  --project "$PROJECT_ID" --region "$REGION" --wait

gcloud run jobs add-iam-policy-binding pilotis-resumo-semanal \
  --project "$PROJECT_ID" --region "$REGION" \
  --member "serviceAccount:$SCHEDULER_SERVICE_ACCOUNT" --role roles/run.invoker

gcloud scheduler jobs create http pilotis-resumo-semanal \
  --project "$PROJECT_ID" --location "$REGION" --schedule '0 8 * * 1' \
  --time-zone 'America/Sao_Paulo' --http-method POST \
  --uri "https://run.googleapis.com/v2/projects/$PROJECT_ID/locations/$REGION/jobs/pilotis-resumo-semanal:run" \
  --oauth-service-account-email "$SCHEDULER_SERVICE_ACCOUNT" \
  --headers 'Content-Type=application/json' --message-body '{}'
```

O exemplo agenda o resumo para segunda-feira às 8h, no horário de Valença. Após a execução de teste, confira a entrada em **IA Operacional → Conversas**.

Referência para [agendar jobs do Cloud Run](https://cloud.google.com/run/docs/execute/jobs-on-schedule).
