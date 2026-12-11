---
title: "Política de Cookies e Armazenamento Local — BION"
subtitle: "Versão v1 — 11/12/2026"
lang: pt-BR
---

# Resumo

- A BION usa **cookies essenciais de login** e **armazenamento local de preferências**. Isso não depende de consentimento.
- **Medição de anúncios (Meta)** é opcional: só liga se você tocar em **Aceitar** no aviso de cookies. Recusar é tão fácil quanto aceitar e nada é carregado antes do "sim".
- A medição roda **só nas páginas públicas** (início, perfil do médico e entrar). **Nunca** em telas de saúde (consulta, triagem, prontuário, exames, receitas, BION IA, lembretes e mensagens), e **nunca** enviamos dados de saúde à Meta.
- Você pode mudar a escolha quando quiser em **Privacidade → Medição de anúncios**.

# Sumário

1. O que são cookies e armazenamento local  
2. O que usamos hoje  
3. O que não usamos  
4. Base legal  
5. Como gerenciar  
6. Uso futuro de cookies não essenciais  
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

Na medição, o navegador baixa o script `connect.facebook.net` e envia eventos para `facebook.com`; esses pedidos também levam IP e navegador, como qualquer requisição da web.

Além disso, o **Service Worker** do app (`sw.js`) recebe as notificações push quando você permite.

# 3. O que não usamos

A BION **não usa** Google Analytics, Vercel Analytics, Google Ads, Hotjar, Sentry, PostHog ou qualquer outro rastreador de navegação. Também **não há pixel nem medição nas telas de saúde** e **nenhum dado de saúde, exame, receita, especialidade ou conteúdo de consulta é enviado à Meta**. As fontes do site são servidas pelo próprio domínio.

# 4. Base legal

Cookies e armazenamento **essenciais** são necessários para prestar o serviço que você pediu (LGPD, art. 7º, V, e legítimo interesse, art. 7º, IX). As **preferências** são guardadas apenas no seu aparelho e não são enviadas a terceiros. A **medição de anúncios** usa o seu **consentimento** (art. 7º, I), dado no aviso de cookies e revogável a qualquer momento.

# 5. Como gerenciar

Você pode apagar cookies e dados do site nas configurações do navegador. Se apagar os cookies essenciais, será desconectado. Para desativar notificações, use as configurações do navegador ou do aparelho. Para desligar a medição de anúncios sem apagar nada, use **Privacidade → Medição de anúncios**.

# 6. Medição de anúncios (só com o seu consentimento)

Quando a BION anuncia para trazer pacientes, usamos a medição da Meta:

a) o **aviso de cookies** aparece nas páginas públicas com **Aceitar** e **Recusar**; nada é carregado antes da sua escolha;  
b) aceitando, carregamos o **Pixel da Meta** no navegador e guardamos os parâmetros da campanha (UTM/`fbclid`) por até 180 dias no primeiro toque e 90 dias no último;  
c) o servidor envia à Meta, pela **API de Conversões**, os eventos **cadastro** e **compra confirmada**, com e-mail e telefone em **hash SHA-256** e identificadores técnicos (IP, navegador, página). **Nunca** vão dados de saúde, exames, receitas, especialidade ou conteúdo de consulta;  
d) **não há pixel nem envio de evento nas telas de saúde** (consulta, triagem, prontuário, exames, receitas, BION IA, lembretes e mensagens);  
e) a escolha pode ser mudada a qualquer momento em **Privacidade → Medição de anúncios**, e o pixel para de carregar na hora;  
f) a Meta pode tratar os dados fora do Brasil; a base legal é o seu **consentimento** (LGPD, art. 7º, I), e a finalidade é medir e melhorar nossos anúncios.

# 7. Contato

**Encarregado de dados:** **[NOME DO MANTENEDOR]**, pelo e-mail **oxygenbiomedical@gmail.com**. Ver também a Política de Privacidade.

*Versão v1 — Vigente a partir de 11/12/2026.*
