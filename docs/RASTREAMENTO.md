# Rastreamento de aquisição (Meta Pixel + API de Conversões + Google tag)

Este documento explica como a BION mede os anúncios que trazem pacientes. O
objetivo é responder, no admin, **qual campanha trouxe cadastros, consultas
pagas e receita** — sem enviar dado de saúde para plataforma de anúncio.

## 1. Privacidade primeiro

- **Nada roda sem consentimento.** O aviso de cookies aparece nas páginas
  públicas com "Aceitar" e "Recusar". Antes da escolha, não há pixel, não há
  gravação de origem e não há envio de conversão.
- A medição só existe em **páginas públicas**: `/`, `/entrar` e `/p/*`
  (perfil e agendamento do médico). As telas de saúde nunca montam o
  componente (`src/components/bion/rastreamento/Rastreamento.tsx`).
- No **app nativo** (Capacitor) a medição web não é montada.
- **Nunca vão para a Meta:** CPF, data de nascimento, dado de saúde, exame,
  receita, especialidade, médico, motivo da consulta ou conteúdo de mensagem.
- E-mail e telefone são normalizados e enviados em **SHA-256**.
- A escolha pode ser revogada em **Privacidade → Medição de anúncios**. O
  pixel para na hora e o servidor deixa de enviar compras.

Código do consentimento: `src/lib/aquisicao/consentimento.ts`
(texto/versão em `VERSAO_CONSENTIMENTO`; mudar a versão faz o banner perguntar
de novo).

## 2. O que é medido

| Evento | Onde dispara | O que leva |
|---|---|---|
| `PageView` | Pixel, a cada página pública | URL pública |
| `Lead` | Formulário de cadastro de paciente aberto | rótulo genérico |
| `CompleteRegistration` | Cadastro de paciente concluído (navegador + servidor, mesmo `event_id`) | rótulo, e-mail/telefone em hash |
| `InitiateCheckout` | Checkout do Stripe aberto | valor e moeda |
| `Purchase` | Pagamento confirmado (servidor no webhook + tela de sucesso, mesmo `event_id` = `compra_<pagamentoId>`) | valor e moeda |

A duplicidade navegador/servidor é resolvida pelo `event_id`: a Meta conta uma
vez. O servidor continua funcionando com bloqueador de anúncio.

## 2b. Google tag (Ads + GA4)

Mesmo gate do pixel: só carrega nas páginas públicas, só depois do aceite, e
nada em `/paciente`.

| Evento | Onde dispara | Destino |
|---|---|---|
| `page_view` | a cada página pública | GA4 |
| `generate_lead` | formulário de cadastro de paciente aberto | GA4 + conversão "Início de cadastro" (secundária) |
| `sign_up` | cadastro de paciente concluído | GA4 + conversão "Cadastro concluído", com Enhanced Conversions |
| `purchase` | pagamento confirmado, pelo **servidor** (webhook do Stripe) | GA4 (`transaction_id` = `compra_<pagamentoId>`) |

- **Consent Mode v2:** o primeiro comando enviado ao gtag é o estado
  **negado** (`ad_storage`, `ad_user_data`, `ad_personalization`,
  `analytics_storage`); logo depois vem `granted`, porque o script só é baixado
  depois do aceite. Recusar = nada de script do Google e nenhum cookie de
  publicidade.
- **Sem ID, nada acontece:** sem `NEXT_PUBLIC_GOOGLE_ADS_ID` e sem
  `NEXT_PUBLIC_GA4_ID`, o componente fica inerte. ID mal copiado também é
  tratado como ausência de ID.
- **Enhanced Conversions:** e-mail e telefone são normalizados e viram SHA-256
  **no navegador** (cadastro) ou no servidor (compra), só com consentimento e
  para usuário logado. Nunca vão em claro, e nenhum evento leva dado de saúde,
  médico, especialidade ou conteúdo de consulta.
- **Compra pelo servidor:** a tela de sucesso fica na área logada, onde a tag
  não é montada. Por isso a compra sai do webhook, pelo Measurement Protocol do
  GA4, com `value`, `currency` (BRL), `transaction_id` e o `gclid` do último
  clique. Sem `GA4_API_SECRET` o envio é um no-op.
- **Atribuição do Ads:** o `gclid` só fecha a conversão se a conta do Google Ads
  estiver **vinculada** à propriedade GA4 e a conversão for importada de lá.
- **Modo de teste:** `NEXT_PUBLIC_GOOGLE_DEBUG=1` (DebugView do GA4) e
  `GOOGLE_DEBUG=1` (compra do servidor em debug). O Google Ads não tem um
  "evento de teste" por evento como o `test_event_code` da Meta; para não
  poluir a otimização, teste numa conta/conversão separada. Deixe as duas
  variáveis vazias em produção.


## 3. Atribuição e relatório

- Parâmetros lidos: `utm_source`, `utm_medium`, `utm_campaign`,
  `utm_content`, `utm_term`, `fbclid`, `gclid`, `ttclid` e o referrer externo.
- Guarda o **primeiro toque** (180 dias) e o **último toque com sinal de
  campanha** (90 dias). Uma visita direta depois do anúncio não apaga o clique.
- O toque atribuído é o **último clique de campanha**; sem clique, o primeiro
  toque; sem campanha, o último toque (direto/orgânico).
- No cadastro, a origem é gravada em `OrigemAquisicao` (tabela
  `OrigemAquisicao`) somente se o paciente aceitou a medição.
- **Admin → Relatórios → Aquisição** mostra cadastros, pagantes, receita e
  conversão por campanha, no período escolhido. A API é
  `GET /api/admin/aquisicao?periodo=7|30|90|todos`.

### Convenção de UTM

| Parâmetro | Padrão |
|---|---|
| `utm_source` | `facebook` ou `instagram` (plataforma) |
| `utm_medium` | `cpc` (tráfego pago) |
| `utm_campaign` | `<objetivo>_<mês>` — ex.: `consulta_dez`, `lead_dez` |
| `utm_content` | identificador do criativo — ex.: `video_a`, `carrossel_2` |
| `utm_term` | opcional (público/interesse) |

Exemplo:

```
https://bionsaude.app/?utm_source=instagram&utm_medium=cpc&utm_campaign=consulta_dez&utm_content=video_a
```

Use sempre minúsculas e sem espaço. O relatório agrupa por `utm_campaign`.
Para o link do anúncio, use a URL de destino com a UTM e deixe a Meta
acrescentar `fbclid` automaticamente.

## 4. Variáveis de ambiente (Vercel)

| Variável | Para que serve |
|---|---|
| `NEXT_PUBLIC_META_PIXEL_ID` | ID do pixel no navegador |
| `META_PIXEL_ID` | mesmo ID no servidor (API de Conversões) |
| `META_CAPI_TOKEN` | token da API de Conversões (segredo) |
| `META_TEST_EVENT_CODE` | só para testar no Events Manager; **vazio em produção** |

Google (opcionais, também públicas):

| Variável | Para que serve |
|---|---|
| `NEXT_PUBLIC_GOOGLE_ADS_ID` | conta do Google Ads (`AW-...`); sem ela não há conversão |
| `NEXT_PUBLIC_GA4_ID` | propriedade GA4 (`G-...`) |
| `NEXT_PUBLIC_GOOGLE_ADS_LABEL_CADASTRO_INICIO` | rótulo da conversão secundária "Início de cadastro" |
| `NEXT_PUBLIC_GOOGLE_ADS_LABEL_CADASTRO_CONCLUIDO` | rótulo da conversão "Cadastro concluído" |
| `NEXT_PUBLIC_GOOGLE_ADS_LABEL_CONSULTA_PAGA` | rótulo da conversão primária "Consulta paga" |
| `GA4_API_SECRET` | segredo do Measurement Protocol (só servidor) |
| `NEXT_PUBLIC_GOOGLE_DEBUG` | `1` liga o DebugView; vazio em produção |
| `GOOGLE_DEBUG` | `1` marca a compra do servidor como debug; vazio em produção |

Sem essas variáveis o app funciona igual: o rastreamento é um no-op silencioso.
Depois de configurar, **redeploy** (variável `NEXT_PUBLIC_` entra no build).

## 5. Como criar o pixel (uma vez)

1. Abra o **Meta Events Manager** com a conta de anúncios da BION.
2. **Conectar fontes de dados → Web → Criar pixel**. Nome: `BION Site`.
3. Copie o **ID do pixel** (só números).
4. Em **Configurações do pixel → API de Conversões**, gere o **token de
   acesso**.
5. Na Vercel (projeto `bion-telemedicina-simples`), cadastre as quatro
   variáveis acima em Production (e Preview, se quiser testar).
6. Faça o deploy. Abra o site com `?utm_source=teste&utm_campaign=teste`,
   aceite o banner e confira em **Events Manager → Testar eventos** com
   `META_TEST_EVENT_CODE` preenchido.

Para testar a compra: use um pagamento de teste do Stripe. O evento `Purchase`
aparece uma vez, com o mesmo `event_id` do navegador.

## 6. Limitações conhecidas

- Quem recusa a medição **não entra** no relatório de campanha (é o preço da
  escolha livre). O total de cadastros do app continua no painel geral.
- Bloqueador de anúncio impede o `PageView`/`Lead` do navegador, mas a compra
  confirmada pelo servidor ainda é medida se o paciente aceitou.
- A atribuição da Meta (dela) e a da BION (primeiro/último toque) podem
  divergir; use a da BION para decisão de negócio.
- O app nativo não usa este pixel; para medir instalação seria necessário o
  SDK da Meta (avaliar depois).
- Google: a compra só chega ao Ads se a conta estiver vinculada ao GA4; sem o
  vínculo, ela aparece no GA4 e não fecha a conversão do Ads.
- Google: a tag não é montada na área logada, então não existe `purchase` no
  navegador. A compra é medida pelo servidor.
- Google Ads "Consulta paga" no navegador: a tela de confirmação
  (`/pagamento/sucesso`) fica na área logada e não monta a tag. Com o aceite
  de anúncios, ela só anota `compra_<pagamentoId>` no aparelho. A conversão
  sai na próxima página pública medida (`/`, `/consulta-video`, `/entrar`),
  como `conversion` com somente `send_to`
  (`AW-.../` + `NEXT_PUBLIC_GOOGLE_ADS_LABEL_CONSULTA_PAGA`) e
  `transaction_id`. Sem valor, moeda, e-mail, telefone ou dado clínico. Cada
  pagamento sai uma vez (lista de enviados no aparelho + deduplicação do Ads
  pelo `transaction_id`). Recusar a medição descarta a anotação.

## 7. Arquivos principais

- `src/lib/aquisicao/atribuicao.ts` — leitura/merge de UTM e click ids.
- `src/lib/aquisicao/consentimento.ts` — escolha versionada no aparelho.
- `src/lib/aquisicao/meta-cliente.ts` — ponte de eventos do navegador (Meta).
- `src/lib/aquisicao/google-logica.ts` — regras puras do Google (IDs, consentimento, corpo da compra).
- `src/lib/aquisicao/google-cliente.ts` — ponte de eventos do navegador (Google) e SHA-256.
- `src/components/bion/rastreamento/GoogleTag.tsx` — gtag.js, Consent Mode v2 e eventos.
- `src/lib/server/google-conversoes.ts` — compra enviada pelo Measurement Protocol.
- `src/components/bion/rastreamento/` — banner, pixel e montagem pública.
- `src/lib/server/meta-capi.ts` — chamada à API de Conversões.
- `src/lib/server/meta-conversoes.ts` — eventos de cadastro e compra.
- `src/app/api/admin/aquisicao/route.ts` — relatório.
- `src/app/api/paciente/consentimento-marketing/route.ts` — liga/desliga com conta.