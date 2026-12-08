# Stripe em produção (LIVE): checklist da troca

Este checklist vale para o PR "Stripe live: tira a trava e adiciona salvaguardas" (e para o #230,
pagamento dentro da tela). **Nada aqui foi feito na Vercel nem no Stripe.** Cada passo precisa do
ok do Alisson.

> Regra: nunca cole chave, segredo ou `whsec_` em chat, issue ou PR. Só no painel da Vercel.

## 0. Antes de tudo (pré-requisitos)

1. **A conta live do Stripe precisa estar liberada.** Hoje `charges_enabled` e `payouts_enabled`
   estão **falsos** (em análise). Com eles falsos, o Stripe recusa criar a cobrança live.
   Confira em <https://dashboard.stripe.com> (modo teste desligado): o aviso de pendências deve sumir.
   Depois da troca, o admin vê o mesmo em **Admin → Travas → Conta Stripe da BION**.
2. Os PRs com o código estão em produção, ainda com as chaves de teste. Em **Admin → Travas**
   aparece "Modo teste" e "Chaves coerentes".
3. Se o Connect for usado (transferência ao médico pelo Stripe): em <https://dashboard.stripe.com/connect>
   (live), ative o Connect e preencha o perfil da plataforma (país BR). Sem isso, o "Receber pelo
   Stripe" do médico falha em live. Para o 1º dia, o Connect pode ficar desligado.

## 1. Variáveis da Vercel (só Production)

Preview continua **sempre** com chaves de teste. Não pus nenhum valor aqui. "Existe" quer dizer
que a variável está na Vercel; o valor não foi lido.

| # | Variável | Hoje (Production) | Novo valor (tipo) | Onde pegar |
|---|---|---|---|---|
| 1 | `STRIPE_SECRET_KEY` | existe, de teste | `sk_live_...` (ou `rk_live_...` restrita) | Stripe live → Desenvolvedores → Chaves de API → Chave secreta |
| 2 | `STRIPE_PUBLISHABLE_KEY` | **ausente** | `pk_live_...` | Mesma tela → Chave publicável |
| 3 | `STRIPE_WEBHOOK_SECRET` | existe, de teste | `whsec_...` (destino live "Sua conta") | Desenvolvedores → Webhooks → destino da BION → Segredo de assinatura |
| 4 | `STRIPE_WEBHOOK_SECRET_CONNECT` | existe, de teste | `whsec_...` (destino live "Contas conectadas") | Desenvolvedores → Webhooks → destino Connect → Segredo de assinatura |
| 5 | `STRIPE_MOEDA` | existe (a conta de teste é USD) | `brl` (ou apagar a variável) | — |
| 6 | `STRIPE_CONNECT_PAIS` | existe | `BR` (ou apagar a variável) | — |
| 7 | `STRIPE_MODO_COBRANCA` | existe | `plataforma` (modelo 21/11) | — |
| 8 | `STRIPE_CONNECT_TIPO_CONTA` | existe | `standard` (padrão) | — |
| 9 | `NEXT_PUBLIC_APP_URL` | existe | `https://bion-telemedicina-simples.vercel.app` (live exige https) | — |
| 10 | `BION_PAGAMENTO_STRIPE` | existe | `true` | — |
| 11 | `STRIPE_CONNECT` | **ausente** | deixar ausente no 1º dia; `true` só quando os médicos tiverem conta live | — |
| — | `STRIPE_CONNECT_WEBHOOK_SECRET` | existe (nome antigo) | sem mudança: o código só usa se o nº 4 estiver vazio | — |
| — | `STRIPE_DESCRITOR_SUFIXO`, `BION_PAGAMENTO_RETIDO`, `NEXT_PUBLIC_BION_PAGAMENTO_RETIDO` | existem | sem mudança | — |

Salvaguardas do código (`src/lib/stripe-modo.ts`):

- O modo vem **só** do prefixo da chave secreta.
- `sk_live` com `pk_test` (ou o contrário) → Stripe recusado (checkout 503, webhook 503, cron não envia).
- Em live, `STRIPE_MOEDA` diferente de `brl` → recusado (não cobrar em dólar).
- Webhook de outro modo (por exemplo, `whsec` de teste com `sk_live`) → evento ignorado, nada é confirmado.
- Em live, o log mostra `[stripe] MODO LIVE` e o admin vê "Modo live (cobrança real)".

## 2. Webhooks a cadastrar no Stripe (live)

Versão da API dos destinos: **2026-09-30.endive** (a mesma do stripe-node 23 do app).

### Destino 1: "Sua conta" (eventos da conta da BION)

URL: `https://bion-telemedicina-simples.vercel.app/api/pagamentos/stripe/webhook` → `STRIPE_WEBHOOK_SECRET`

Eventos:

- `checkout.session.completed`
- `checkout.session.async_payment_succeeded`
- `checkout.session.async_payment_failed`
- `checkout.session.expired`
- `charge.updated` (taxa do cartão que chega depois)
- `charge.refunded`
- `refund.created`
- `refund.updated`
- `refund.failed`
- `charge.dispute.created`
- `charge.dispute.updated`
- `charge.dispute.closed`
- `charge.dispute.funds_withdrawn`
- `charge.dispute.funds_reinstated`

Não precisa: `payment_intent.*` (o app confirma pelos eventos da sessão do Checkout), `payout.*`
e `transfer.*` (a transferência e a reversão são síncronas e idempotentes).

### Destino 2: "Contas conectadas" (Connect)

URL: `https://bion-telemedicina-simples.vercel.app/api/stripe/webhook-connect` → `STRIPE_WEBHOOK_SECRET_CONNECT`

Eventos:

- `account.updated`
- `account.application.deauthorized`

Só se um dia usar `STRIPE_MODO_COBRANCA=direta` (legado), acrescente aqui também todos os eventos
do destino 1. O Stripe também manda eventos de teste das contas conectadas para este destino live;
o app ignora esses eventos e responde 200.

## 3. Ordem segura da troca

1. Confirme o passo 0 (conta live liberada).
2. Crie os 2 destinos de webhook live (item 2) e copie os 2 `whsec_`.
3. Na Vercel → Settings → Environment Variables, **só Production**, troque **juntas** as variáveis
   1 a 6 (e confira as 7 a 10). A mudança só vale depois do redeploy, então não há janela com
   chaves misturadas.
4. Faça **um** redeploy de produção.
5. Confira:
   - **Admin → Travas:** "Modo live", "Chaves coerentes", sem avisos.
   - **Conta Stripe da BION:** BR / BRL, "Cobranças liberadas".
   - Nos logs da Vercel aparece `[stripe] MODO LIVE` na primeira chamada.
6. Faça o teste com um pagamento real pequeno (item 4).

## 4. Teste com pagamento real pequeno

1. Com um paciente de teste seu, agende uma consulta do menor valor possível (o mínimo do Stripe
   para cartão em BRL é R$ 0,50) e pague com **o seu cartão**.
2. Stripe live → Webhooks → destino 1: `checkout.session.completed` com resposta **200**.
3. No app, a consulta deve estar paga e confirmada. Em **Admin → Pagamentos**, o pagamento aparece
   confirmado; a taxa do cartão chega depois (`charge.updated`).
4. Cancele a consulta e aprove o reembolso. O cron `reembolsos-stripe` (05:00) envia o reembolso.
   Depois, `refund.updated` e `charge.refunded` devem dar 200, e o reembolso fica "processado".
   A taxa do cartão não volta: o Stripe não devolve a taxa no reembolso.

## 5. Como voltar para teste (rollback)

- **Mais rápido:** Vercel → Deployments → o deploy anterior (com as chaves de teste) → *Instant
  Rollback*. Cada deploy guarda as variáveis com que foi feito.
- **Ou:** volte as variáveis 1 a 6 para os valores de teste (as chaves de teste estão no Stripe com
  o modo teste ligado) e faça redeploy.
- **Parada de emergência só da cobrança nova:** `BION_PAGAMENTO_STRIPE=false` e redeploy. As
  sessões já pagas continuam sendo confirmadas pelo webhook.
- Pagamentos live feitos antes do rollback: os webhooks deles falham (400) com o segredo de teste
  e o Stripe tenta de novo por até 3 dias. Reembolso de pagamento live só funciona com a chave live.

## 6. O que muda (ou não) em live

- **`FECHAMENTO_PIX_AUTOMATICO`:** é uma constante `false` no código (`src/lib/server/repasse.ts`),
  não uma variável da Vercel. Não muda. O repasse ao médico por PIX continua manual e
  `fechar-repasses` (23:30) só calcula.
- **Cron `reembolsos-stripe`** (pg_cron, 05:00 SP, rota da Vercel): em live os reembolsos são
  **reais**. O código e a regra não mudam: só envia os reembolsos "aprovado" com PaymentIntent do
  Stripe, com Idempotency-Key. Hoje há 0 pendentes e 0 pagamentos Stripe no banco.
- A edge function antiga `cron-reembolsos-stripe` (Supabase) continua sem agendamento, e a chave
  que ela usava no Vault foi apagada. Deve continuar assim: ela não passa pelas salvaguardas do app.
- **Transferência ao médico** (`STRIPE_CONNECT=true` + `BION_PAGAMENTO_RETIDO=1`): roda no cron
  `espera-medico`. Em live é real e sempre com `source_transaction`, que no Brasil é obrigatório.
  Fica desligada enquanto `STRIPE_CONNECT` estiver ausente.
- **Contas Connect de teste:** em live, uma conta de médico criada no teste não existe. O app
  detecta isso, desvincula a conta (com auditoria) e o médico refaz o "Receber pelo Stripe". Hoje
  nenhum médico tem conta gravada.
