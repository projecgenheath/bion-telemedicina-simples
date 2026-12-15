---
title: "Política de Cookies e Armazenamento Local — BION"
subtitle: "Versão v2 — 15/12/2026"
lang: pt-BR
---

# Resumo

- A BION usa **cookies essenciais de login** e **armazenamento local de preferências**. Isso não depende de consentimento.
- **Medição de anúncios (Meta e Google)** é opcional: só liga se você tocar em **Aceitar** no aviso de cookies. Recusar é tão fácil quanto aceitar e nada é carregado antes do "sim".
- A medição roda **só nas páginas públicas** (início, consulta por vídeo e entrar). **Nunca** em telas de saúde (consulta, triagem, prontuário, exames, receitas, BION IA, lembretes e mensagens), e **nunca** enviamos dados de saúde à Meta ou ao Google. Esses dados **não são usados para anúncios personalizados**.
- Você pode mudar a escolha quando quiser em **Privacidade → Medição de anúncios**.

# Sumário

1. O que são cookies e armazenamento local  
2. O que usamos hoje  
3. O que não usamos  
4. Base legal  
5. Como gerenciar  
6. Medição de anúncios (só com o seu consentimento)  
7. Contato

# 1. O que são

**Cookies** são pequenos arquivos que o site grava no seu navegador. **Armazenamento local** (*localStorage*) é um espaço do navegador onde o site guarda preferências. Nenhum deles é usado pela BION para rastrear você em outros sites.

# 2. O que usamos hoje

| Nome | Tipo | Finalidade | Duração | Categoria |
|---|---|---|---|---|
| `bion_sessao` | Cookie próprio, *httpOnly*, *SameSite=Lax*, *Secure* em produção | Manter você conectado com segurança (token de sessão) | 7 dias | Essencial |
| `sb-*` (Supabase Auth) | Cookie próprio do domínio, definido pela biblioteca do Supabase | Sessão de autenticação | Duração da sessão de login | Essencial |
| `bion-tema` | Armazenamento local | Tema claro/escuro | Até você apagar | Preferência (funcional) |
| `bion-densidade` | Armazenamento local | Densidade da tela | Até você apagar | Preferência |
| Dica de gestos / tour guiado | Armazenamento local | Não repetir dicas já vistas | Até você apagar | Preferência |
| Aviso de ativar o toque | Armazenamento local | Data em que você dispensou o aviso | Até você apagar | Preferência |
| Preferências da agenda e do painel | Armazenamento local | Preferências de exibição do médico/admin | Até você apagar | Preferência |
| Sincronização do push | Armazenamento local | Endereço técnico e data da inscrição de notificações | Apagado ao sair | Essencial ao push |
| `bion-consentimento-marketing` | Armazenamento local | Sua escolha sobre medição de anúncios (versão e data) | Até você mudar | Consentimento |
| `bion-origem` | Armazenamento local | Parâmetros de campanha (UTM, `fbclid`, `gclid`) do primeiro e do último toque | 180 dias (primeiro) e 90 dias (último) | Medição (só com consentimento) |
| `_fbp` e `_fbc` | Cookies de terceiros, definidos pela Meta | Identificar o navegador e o clique no anúncio para medir a campanha | Até 90 dias | Medição (só com consentimento) |
| `_gcl_au`, `_gcl_aw` e similares | Cookies definidos pela tag do Google no domínio da BION | Identificar o navegador e o clique no anúncio do Google para medir a campanha | Até 90 dias | Medição (só com consentimento) |
| `_ga` e `_ga_<ID>` | Cookies do Google Analytics 4, definidos pela tag do Google no domínio da BION | Diferenciar visitas para medir a campanha | Até 2 anos | Medição (só com consentimento) |

Na medição, o navegador baixa o script de `connect.facebook.net` (Meta) e o de `googletagmanager.com` (Google) e envia eventos para domínios da Meta e do Google (como `facebook.com`, `google.com`, `googleadservices.com`, `google-analytics.com` e `doubleclick.net`); esses pedidos também levam IP e navegador, como qualquer requisição da web. A tag do Google usa o **Modo de Consentimento**: começa com tudo negado e só libera a medição depois do seu "sim"; a personalização de anúncios fica sempre desligada.

Além disso, o **Service Worker** do app (`sw.js`) recebe as notificações push quando você permite.

# 3. O que não usamos

A BION **não usa** Vercel Analytics, Hotjar, Sentry, PostHog ou qualquer outro rastreador de navegação. O **Google Analytics 4** e o **Google Ads** são usados **só** para a medição de anúncios da seção 6, com o seu consentimento. Também **não há pixel, tag nem medição nas telas de saúde**, e **nenhum dado de saúde, exame, receita, especialidade ou conteúdo de consulta é enviado à Meta ou ao Google**. Não usamos esses dados para anúncios personalizados nem para remarketing. As fontes do site são servidas pelo próprio domínio.

# 4. Base legal

Cookies e armazenamento **essenciais** são necessários para prestar o serviço que você pediu (LGPD, art. 7º, V, e legítimo interesse, art. 7º, IX). As **preferências** são guardadas apenas no seu aparelho e não são enviadas a terceiros. A **medição de anúncios** usa o seu **consentimento** (art. 7º, I), dado no aviso de cookies e revogável a qualquer momento.

# 5. Como gerenciar

Você pode apagar cookies e dados do site nas configurações do navegador. Se apagar os cookies essenciais, será desconectado. Para desativar notificações, use as configurações do navegador ou do aparelho. Para desligar a medição de anúncios sem apagar nada, use **Privacidade → Medição de anúncios**.

# 6. Medição de anúncios (só com o seu consentimento)

Quando a BION anuncia para trazer pacientes, usamos a medição da Meta e do Google:

a) o **aviso de cookies** aparece nas páginas públicas com **Aceitar** e **Recusar**; nada é carregado antes da sua escolha;  
b) aceitando, carregamos o **Pixel da Meta** e a **tag do Google** (Google Ads e Google Analytics 4) no navegador e guardamos os parâmetros da campanha (UTM, `fbclid` e `gclid`) por até 180 dias no primeiro toque e 90 dias no último;  
c) o servidor envia à Meta, pela **API de Conversões**, os eventos **cadastro** e **compra confirmada**, com e-mail e telefone em **hash SHA-256**, um código interno da conta também em hash, o identificador do clique no anúncio da Meta (`fbc`), quando houver, e o endereço da página do evento, sem parâmetros (`/entrar`, no cadastro; `/pagamento/sucesso`, na compra); no cadastro vão também o IP e o navegador; na compra vão ainda o valor pago e a descrição genérica "Consulta BION". Ao Google, pelo **Measurement Protocol**, vai a **compra confirmada** **só com o identificador do clique no anúncio (`gclid`)** e um código aleatório, sem valor, sem e-mail e sem telefone. **Nunca** vão dados de saúde, exames, receitas, tipo de atendimento, especialidade, médico procurado ou conteúdo de consulta;
d) **não há pixel, tag nem envio de evento nas telas de saúde** (consulta, triagem, prontuário, exames, receitas, BION IA, lembretes e mensagens). Os perfis e as agendas dos médicos não carregam pixel nem tag de anúncios, e nada dessas páginas é enviado à Meta ou ao Google.;  
e) a escolha pode ser mudada a qualquer momento em **Privacidade → Medição de anúncios**, e o pixel e a tag param de carregar na hora;  
f) a Meta e o Google podem tratar os dados fora do Brasil; a base legal é o seu **consentimento** (LGPD, art. 7º, I), e a finalidade é **só medir** nossos anúncios. Não autorizamos o uso desses dados para personalizar anúncios nem para remarketing.

# 7. Contato

**Encarregado de dados:** **[NOME DO MANTENEDOR]**, pelo e-mail **oxygenbiomedical@gmail.com**. Ver também a Política de Privacidade.

*Versão v2 — Vigente a partir de [DATA DA PUBLICAÇÃO].*
