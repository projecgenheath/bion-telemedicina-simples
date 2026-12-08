# O que fica guardado no aparelho (levantamento de 08/12/2026)

Busca no repositório por `localStorage`, `sessionStorage`, IndexedDB, Capacitor
Preferences/Storage, `document.cookie`, Zustand/persist, `caches` e
`SharedPreferences` (Android). **Não há** IndexedDB, Capacitor Preferences,
Zustand/persist, Cache API nem SharedPreferences no código. Tudo está abaixo.

## (a) Dado do usuário → vai para a nuvem

| Arquivo | Chave no aparelho | O que guarda | Perfil | Para onde vai | Por quê |
|---|---|---|---|---|---|
| `medico/sheets/AgendaSheet.tsx` | `bion-medico-grade:<id>` | início, fim, **duração**, **intervalo** e pausa diária da grade | médico | `PreferenciaUsuario.dados.agendaGrade` (novo, 20261208c) | É configuração da agenda; em outro aparelho o formulário voltava ao "sugerido" (PR #285). |
| `layout.tsx`, `TemaToggle.tsx`, `paciente/useTemaHtml.ts`, `medico/PerfilMedicoPainel.tsx`, `admin/ui/preferencias.ts` | `bion-tema` | tema claro/escuro escolhido | todos | `PreferenciaUsuario.dados.tema` (cópia local continua) | Escolha do usuário; a cópia local fica porque o script anti-piscada roda antes do login. |
| `paciente/PerfilPainel.tsx`, `medico/PerfilMedicoPainel.tsx`, `layout.tsx` | `bion-densidade` | densidade da tela (compacta/confortável/grande) | paciente, médico | `PreferenciaUsuario.dados.densidade` | Preferência de acessibilidade do usuário. |
| `admin/ui/preferencias.ts` | `bion-admin-densidade` | densidade do painel admin | admin | `PreferenciaUsuario.dados.densidadeAdmin` | Preferência do usuário. |
| `TourGuiado.tsx` | `bion-tour-<papel>` | tour inicial já visto | todos | `PreferenciaUsuario.dados.tourVisto` | Estado da conta: o tour não deve reaparecer a cada aparelho. |
| `medico/useAtalhosConta.ts`, `lib/kits-prescricao.ts` | `bion:modelos-medico:<id>`, `bion-medico-kits:<id>` | modelos de mensagem, kits de receita e pacotes de exame | médico | **já na nuvem** (`AtalhoMedico`); local é cópia | Corrigido: edição feita sem rede sumia na próxima abertura se a conta já tinha dados. Agora fica marcada (`bion-atalhos-pendente:<id>:<campo>`) e sobe. |
| `medico/evolucao/modelos-evolucao.ts` | `bion:modelos-evolucao:v1` | modelos de evolução (texto clínico) | médico | **já na nuvem** (`AtalhoMedico.modelosEvolucao`, 20261129a) | Já migrava e apagava o local depois do OK. Sem mudança. |

## (b) Pode continuar no aparelho

| Arquivo | Chave | O que guarda | Perfil | Por quê |
|---|---|---|---|---|
| `lib/supabase/browser.ts` (@supabase/ssr) | cookies `sb-*` | sessão do Supabase Auth | todos | Sessão do aparelho; não é dado do usuário. |
| servidor (`lib/server/auth.ts`) | cookie httpOnly de sessão legada | token de sessão | todos | Sessão; criado no servidor, não no cliente. |
| `lib/push-cliente.ts` | `bion:push-sync:<id>` | último envio da inscrição push deste aparelho | todos | A inscrição é do aparelho; a lista oficial já está em `PushInscricao`. |
| `lib/permissoes-app.ts` | `bion:midia-ok:camera`, `bion:midia-ok:microfone` | câmera/microfone liberados neste aparelho | todos | Permissão é do aparelho, não da conta. |
| `PermissoesApp.tsx` | `bion:permissoes-dispensado:<id>` | "agora não" no cartão de permissões | todos | Ligado às permissões deste aparelho. |
| `paciente/NavegacaoPaciente.tsx`, `medico/IndicadorTelas.tsx` | `bion-paciente-dica-gestos`, `bion-medico-dica-gestos` | dica de gestos já vista | paciente, médico | Flag de interface do aparelho (gesto de toque varia por aparelho). |
| `GuardaAceiteTermos.tsx`, `lib/aceite-termos.ts` | `bion:aceite-termos:recusado` (session) | "Agora não" nos termos nesta sessão | paciente | Vale só para a aba; o aceite em si já fica no servidor (`Consentimento`). |
| `lib/agendar-publico.ts` | `bion-agendar-publico`, `bion-agendar-seguir` (session) | horário escolhido no link público antes do login | visitante/paciente | Passagem temporária entre telas, antes de existir conta. |
| `telas/Login.tsx` | `bion-cadastro-rascunho` (session) | nome e e-mail digitados no cadastro (sem senha) | visitante | Rascunho antes de existir conta; tela de login está sendo refeita em outro trabalho. |
| `ui/sidebar.tsx` | cookie `sidebar_state` | barra lateral aberta/fechada | — | Componente shadcn sem uso no app; flag de interface. |
| `lib/preferencias-conta.ts` | `bion-pref-migrado:<id>`, `bion-pref-pendente:<id>` | controle da migração/pendências | todos | Controle técnico deste aparelho. |
