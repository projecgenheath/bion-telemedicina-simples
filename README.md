# BION Telemedicina

Plataforma completa de telemedicina: consultas por vídeo (WebRTC P2P), mensageria paciente↔médico, assistente de IA clínica, prontuário eletrônico, receitas/atestados em PDF, agendamento, lembretes, avaliações, suporte, auditoria e controles LGPD.

**Stack:** Next.js 16 (App Router, Turbopack) · React 19 · TypeScript · Tailwind CSS · shadcn/ui · Prisma + PostgreSQL (Supabase, banco oficial em todos os ambientes) · z-ai-web-dev-sdk (LLM) · jsPDF.

---

## Como rodar

```bash
bun install                # ou npm install
bash scripts/dev.sh        # sobe em http://localhost:3000
```

O `scripts/dev.sh` garante que a `DATABASE_URL` do `.env` prevaleça sobre qualquer variável global do ambiente.

### Contas demo (somente banco local/descartável)

As senhas **não ficam mais no repositório**. O seed exige variáveis de ambiente e se
recusa a rodar em produção ou contra o projeto Supabase de produção:

```bash
BION_PERMITIR_SEED=1 SEED_ADMIN_PASSWORD='<senha-forte-admin>' SEED_DEMO_PASSWORD='<senha-forte-demo>' bun prisma/seed.ts
```

`SEED_ADMIN_PASSWORD` vale para `admin@bion.app`; `SEED_DEMO_PASSWORD` para as demais contas
(10–64 caracteres, letras e números). Veja `.env.example`.

| Papel | E-mail |
|---|---|
| Paciente | `marina.silva@email.com` |
| Médica | `julia.lima@med.bion.app` |
| Admin | `admin@bion.app` |

Outros pacientes: `joao.pereira@email.com`, `carlos.souza@email.com`. Outros médicos: `ana.ribeiro@med.bion.app`, `carlos.mendes@med.bion.app`, etc. Novos usuários podem se registrar em `/entrar`.

---

## Identidade visual

Os **valores canônicos de marca** (cor, fonte, raio) estão em **um só lugar**:
`src/app/globals.css`. Nenhum componente inventa cor, fonte ou raio por conta própria — ele consome
token ou utilitário. Se este README e o `globals.css` divergirem, o `globals.css` está certo, e o
ajuste é nos dois.

O `@theme inline` do mesmo arquivo transforma os tokens `--bion-*` em utilitários Tailwind
(`bion-ink`, `bion-sea`, `bion-deep`, `bion-sky`, `bion-night`, `bion-paper`, `bion-alerta`), então
o JS de gráficos consome `var(--bion-*)` e o JSX usa a classe.

### Arquivos de marca (`public/`)

| Arquivo | Uso |
|---|---|
| `logo.svg` | Marca completa (56 px e 112 px), traço preto `#000000`, para fundo claro |
| `logo-escuro.svg` | Marca completa em branco `#FFFFFF`, para fundo escuro |
| `logo-simples.svg` / `logo-simples-escuro.svg` | Versão simplificada (pontos em "x" maiores e mais grossos), para 40 px ou menos |
| `icone.svg` / `icone-simples.svg` | Símbolo isolado; o `icone-simples.svg` é o que o PWA e o `favicon` usam |
| `favicon.ico`, `icons/icon-192.png`, `icons/icon-512.png` | Aba do navegador e ícone do app instalado (PWA) |
| `icons/maskable-512.png` | Ícone adaptativo do Android |
| `apple-touch-icon.png` | Ícone no iOS |
| `og-image.png` (1200×630) | Prévia do link em WhatsApp, Meta, LinkedIn e X |

**Regra de uso:** em tela, use o componente `<Logo size="sm" | "md" | "lg" />` de
`src/components/bion/brand.tsx`. Ele escolhe sozinho a versão simples (40 px) ou completa (56/112 px)
e troca preto↔branco pelo tema `.dark`. Não recolora o SVG com filtro CSS nem troca o arquivo à mão.

Os ícones e a `og-image.png` são registrados em `src/app/layout.tsx` (`icons`, `openGraph.images`), e o
manifesto do app instalável (`src/app/manifest.ts`) aponta para `icone-simples.svg`,
`icons/icon-192.png`, `icons/icon-512.png` e `icons/maskable-512.png`. Não renomeie nem mova: esses
caminhos são públicos e já estão instalados em quem baixou o app.

### Paleta — tema claro (`:root`)

| Token | Valor | Uso | Contraste |
|---|---|---|---|
| `--primary` | `#24058D` | Azul de marca: botões, links, foco | 14,18:1 sobre branco (AAA) |
| `--primary-foreground` | `#FFFFFF` | Texto sobre o azul de marca | 14,18:1 |
| `--primary-soft` | `#EDEBF6` | Fundo de destaque suave | — |
| `--accent` | `oklch(0.52 0.15 155)` | Verde de confirmação e estado positivo | ≥ 4,5:1 sobre branco (AA) |
| `--accent-soft` | `oklch(0.95 0.05 155)` | Fundo do verde de estado | — |
| `--background` | `oklch(0.99 0.005 240)` | Fundo das telas | — |
| `--foreground` | `oklch(0.2 0.04 250)` | Texto principal | — |
| `--muted-foreground` | `oklch(0.5 0.03 250)` | Texto secundário | — |
| `--destructive` | `oklch(0.6 0.22 25)` | Erro, cancelamento | — |
| `--bion-ink` | `#0A1F44` | Azul-marinho institucional (blocos e texto de marca) | — |
| `--bion-paper` | `#F2F6FC` | Papel claro (texto no escuro) | — |
| `--bion-sea` | `#123E7D` | Início do gradiente de marca | — |
| `--bion-deep` | `#14457F` | Azul profundo do gradiente | — |
| `--bion-sky` | `#9AC1F4` | Azul claro de gráficos de área | — |
| `--bion-night` | `#0B1424` | Fundo escuro de painéis | — |
| `--bion-alerta` | `#C2410C` | Alerta clínico | — |

### Paleta — tema escuro (`.dark`)

| Token | Valor | Observação |
|---|---|---|
| `--primary` | `#96A5FF` | Tint do azul de marca: 8,00:1 no fundo escuro, 7,32:1 no card |
| `--primary-foreground` | `#24058D` | 6,16:1 sobre `#96A5FF` |
| `--primary-soft` | `#2A2150` | — |
| `--background` | `oklch(0.19 0.03 250)` | Preto puro não é usado |
| `--foreground` | `oklch(0.96 0.01 240)` | — |
| `--card` | `oklch(0.23 0.035 250)` | — |
| `--accent` | `oklch(0.72 0.15 155)` | Verde clareado para o fundo escuro |
| `--muted-foreground` | `oklch(0.80 0.02 250)` | — |

Regra que não se quebra: **`#24058D` não é usado como cor de texto ou ícone no tema escuro** — ele
fica em ~1,3:1 ali e reprova em AA. No escuro, o azul de marca é sempre o tint `#96A5FF`.

### Gradiente de marca

```css
linear-gradient(135deg, #123E7D 0%, #0A1F44 100%)
```

É o fundo da landing e do app imersivo do paciente. Não use atrás de texto longo de leitura.

### Tipografia

- Uma família só: **Inter**, carregada por `next/font/google` em `src/app/layout.tsx`
  (`subsets: ["latin"]`, `display: "swap"`), exposta na variável `--font-inter`.
- Token: `--font-sans: var(--font-inter), "Inter", ui-sans-serif, system-ui, sans-serif`.
- Pesos em uso: 400 (`font-normal`), 500 (`font-medium`), 600 (`font-semibold`), 700 (`font-bold`)
  e 800 (`font-extrabold`, só em número/realce grande).
- Não há fonte de marca própria (sem serifa customizada). Não introduza uma segunda família sem
  passar pelo design.

### Onde o estilo mora

Os tokens são globais, mas cada área tem a sua folha de estilo — não existe um CSS único:

| Arquivo | Cobre |
|---|---|
| `src/app/globals.css` | Tokens de cor/tema, `--radius`, `.bp-shell` e o vidro base `.bp-glass` |
| `src/components/bion/telas/landing.css` | Landing pública (classes `bl-*`) |
| `src/components/bion/paciente/paciente.css` | App do paciente (`bp-painel`, `bp-secao-*`, `bp-impressao`) |
| `src/components/bion/paciente/paciente-v2.css` | Tela nova do paciente (`bp2-*`) |
| `src/components/bion/medico/medico.css` | Painel do médico (`bm-*`) |
| `src/components/bion/medico/sala/sala-medico.css` | Sala de vídeo do médico (`bms-*`) |
| `src/components/bion/admin/admin.css` | Painel administrativo |
| `src/components/bion/acesso/acesso.css` | Login e cadastro |
| `src/components/bion/chamada/chamada-paciente.css` | Chamada de vídeo do paciente |

### Forma

- Raio base: `--radius: 0.875rem` (14px). O vidro `.bp-glass` usa `1.5rem`; os cartões da tela
  nova do paciente usam `1.25rem`.
- Botões de ação são pílula (`rounded-full`).
- Elevação: no app do paciente é vidro (`.bp-glass`: fundo branco translúcido, `blur(20px)`, borda
  clara e sombra baixa); nos painéis é cartão opaco com borda de 1px. Em aparelho fraco o vidro
  cai para fundo opaco — por isso nenhuma informação depende do blur.

### Regras de contribuição

1. Cor nova entra como token em `globals.css`, nos dois temas. Nunca `#hex` solto no componente.
2. Contraste mínimo AA (4,5:1 para texto normal, 3:1 para texto grande e ícones). Onde a tabela
   traz um número, ele foi medido; o `—` significa que aquele token não é usado como cor de texto.
3. Logo e ícone: use o componente `<Logo />` ou o arquivo da variante certa (claro/escuro), nunca
   filtro CSS por cima.
4. Texto de marca com promessa (CRM, receita, preço, prazo) é conteúdo de Marketing/Jurídico, não
   identidade visual — a fonte é `src/components/bion/telas/Landing.tsx`.

---

## Funcionalidades

**Paciente**
- Agendamento com especialista (valor, pagamento, remarcação e cancelamento com motivo)
- Teleconsulta por vídeo real, com o botão Entrar na sala liberado 30 min antes do horário (P2P, com chat na sala, compartilhamento de tela, degradação para áudio/escuta quando não há câmera)
- Mensagens com a médica vinculada e com o Suporte BION (polling de 4s, não lidas, notificação ao destinatário)
- BION Saúde IA: assistente clínico com LLM real, ciente de medicamentos, alergias e próximas consultas do paciente (com fallback local por palavras-chave)
- Histórico clínico, receitas/atestados em PDF, anexo de exames, lembretes de medicação, avaliações, privacidade/consentimentos LGPD

**Médico**
- Painel com próximas consultas, pacientes vinculados, prontuário do paciente
- Emitir receita/atestado (PDF), concluir consulta com resumo clínico, anexar arquivos
- Responder mensagens e chamados

**Admin**
- Gestão de médicos e pacientes (criar, editar, suspender, excluir, anonimizar LGPD)
- Gestão de agendamentos (reagendar, trocar médico, status, pagamento)
- Relatórios operacionais, trilha de auditoria, atendimento de chamados, controles LGPD

---

## Arquitetura

```
src/
  app/
    page.tsx              # landing pública
    entrar/               # login e registro
    (app)/                # telas autenticadas (App Shell com sidebar)
      painel/ agendar/ consultas/ consulta/ mensagens/
      bion-ia/ historico/ receitas/ prontuario/ lembretes/ avaliacoes/
      notificacoes/ perfil/ privacidade/ ajuda/ suporte/
      medico-pacientes/ medico-perfil/
      admin-agendamentos/ admin-medicos/ admin-pacientes/ usuarios/
      relatorios/ auditoria/
    api/
      bootstrap/          # GET — estado completo do usuário (carga inicial)
      auth/               # login, logout, registro, sessão (bcrypt + cookie httpOnly + Sessao no banco)
      consultas/          # POST criar (status/pagamento decididos no servidor) · [id] PATCH
      pagamentos/webhook/ # webhook do gateway de pagamento (HMAC-SHA256)
      telemedicina/[id]/sala/   # GET/POST — sinalização WebRTC (SDP, ICE, chat, controle)
      mensagens/          # GET/POST/PATCH — mensageria assíncrona
      bion-ia/            # POST — LLM com contexto clínico (backend-only)
      notificacoes/ documentos/ arquivos/ lembretes/ avaliacoes/
      consentimentos/ tickets/ perfil/
      pacientes/ medicos/ auditoria/ admin/lgpd/
  components/bion/        # telas e componentes de negócio
  lib/
    server/               # auth (sessões, papéis, auditoria), dados (carregarDados/side-effects), pagamentos
    use-teleconsulta.ts   # hook WebRTC completo (papéis fixos, reconexão, trickle ICE)
    bion-store.tsx        # store React (estado + mutações + polling)
    receita-pdf.ts / prontuario-pdf.ts
prisma/
  schema.prisma           # schema ÚNICO — provider PostgreSQL (Supabase)
  seed.ts                 # contas demo + dados iniciais
supabase/                 # guia de ativação do Supabase
scripts/                  # testes E2E, auditoria de API, ativação Supabase, verificação em navegador
```

**Padrão de API:** `GET /api/bootstrap` devolve o estado completo (consultas, mensagens, notificações, documentos, lembretes, avaliacoes, consentimentos, tickets, perfil…). Mutações frequentes respondem em DELTA (apenas a entidade criada/atualizada): `POST /api/consultas`, `PATCH /api/consultas/[id]`, `PATCH /api/notificacoes` e `POST /api/mensagens`. Notificações e trilha de auditoria são geradas PELO SERVIDOR a partir do evento real — o cliente não as envia.

**Segurança:** senhas com bcrypt (custo 10), sessões opacas de 32 bytes no banco com cookie httpOnly (`secure` em produção, 7 dias) e revogação imediata quando a conta é desativada/suspensa, autorização por papel em cada rota (`exigirPapel`), sala de teleconsulta restrita aos participantes 1:1 (403 para terceiros, inclusive admin), limites por minuto na sinalização, auditoria com identidade da sessão (cliente só registra eventos leves de interface, via whitelist), pagamento confirmado exclusivamente no servidor (gateway simulado ou webhook assinado com HMAC — o cliente nunca define `pago`), status de consulta imposto pelo servidor (paciente nasce `pendente_anamnese`; só a conclusão da anamnese confirma), relacionamentos sempre por ID (nunca por nome), mídia WebRTC cifrada (DTLS-SRTP).

---

## Banco de dados

- **PostgreSQL (Supabase) é o banco oficial em todos os ambientes** — o `prisma/schema.prisma` é o schema único (provider `postgresql`). Não há mais alternância nem fallback SQLite.
- **Produção:** ver `supabase/README.md` para trocar a `DATABASE_URL` e rodar `bash scripts/supabase_ativar.sh`.
- **Local:** aponte o `.env` para um banco **descartável** e rode `bun prisma db push` e o seed (com as variáveis acima). O seed **apaga todas as tabelas** e é bloqueado em produção.

## Hardening (auditoria de produção)

Regras importantes que o servidor impõe (o cliente não decide):

1. **Sessão** — cookie `secure` em produção; sessão revogada na hora se a conta for desativada/suspensa.
2. **Pagamento** — o cliente não envia `pago`; o servidor cria a cobrança (modelo `Pagamento`) e confirma via gateway simulado (demo) ou `POST /api/pagamentos/webhook` assinado com HMAC (`BION_PAGAMENTO_WEBHOOK_SECRET`). Idempotente.
3. **Status da consulta** — criação pelo paciente nasce sempre `pendente_anamnese`; só a conclusão da anamnese (servidor) confirma. Remarcar não auto-confirma; `atualizar` (admin) valida status contra whitelist.
4. **Notificações** — geradas pelo servidor a partir do evento real; `POST /api/notificacoes` foi removido (405).
5. **Auditoria** — eventos críticos gerados pelo servidor; `POST /api/auditoria` só aceita eventos leves de interface via whitelist (categoria/severidade forçadas pelo servidor).
6. **Identidade por ID** — documentos, consentimentos e troca de médico usam `pacienteId`/`medicoId`; lookups por nome foram removidos.

**Roadmap (pós-hardening):** dividir `src/lib/bion-store.tsx` em módulos (consultas, mensagens, documentos…), migrar as demais mutações para resposta delta, sinalização WebRTC em WebSocket/Realtime + TURN para escala.

## Testes e verificação

```bash
bash scripts/teste_fase4.sh            # E2E de mensageria + IA (8 verificações)
python3 scripts/auditoria_completa.py  # auditoria de todas as rotas nos 3 papéis (32 verificações)
bash scripts/verificacao_navegador_final.sh  # navega pelas 28 telas e captura evidências PNG
bash scripts/teste_sala_webrtc.mjs     # sinalização da sala de teleconsulta
```

Evidências visuais em `download/evidencias-fase4/` e `download/evidencias-finais/`.
