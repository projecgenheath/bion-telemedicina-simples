/**
 * Ajuda do admin (Torre BION): perguntas frequentes com os nomes atuais dos
 * módulos. Regras puras (sem React) para testar a busca: ajuda.teste.ts.
 */
import type { View } from "@/lib/rotas";

export type FaqAdmin = { pergunta: string; resposta: string; categoria: string; destino?: View };

export const FAQ_ADMIN: FaqAdmin[] = [
  {
    categoria: "Centro de Comando",
    pergunta: "O que aparece na Fila do Início?",
    resposta:
      "A Fila junta o que precisa de você: médicos em validação, chamados abertos, eventos críticos da auditoria, reembolsos pendentes, pacientes esperando o médico, evoluções pendentes e pedidos de renovação parados há mais de 24 h. Toque no item para ir direto ao lugar certo.",
    destino: "dashboard",
  },
  {
    categoria: "Médicos",
    pergunta: "Como aprovo o cadastro de um novo médico?",
    resposta: "Abra Médicos › Em validação, confira CRM e documentos na ficha e toque em Aprovar. Na mesma ficha você pode suspender ou reativar a conta.",
    destino: "admin-medicos",
  },
  {
    categoria: "Financeiro",
    pergunta: "Como o pagamento é dividido entre a BION e o médico?",
    resposta:
      "A Stripe divide cada pagamento na hora: 10% para a BION e o resto para o médico. Não há fechamento diário nem repasse manual.",
    destino: "admin-repasses",
  },
  {
    categoria: "Financeiro",
    pergunta: "O que acontece quando o médico não entra na consulta?",
    resposta:
      "O paciente espera até 10 minutos. Depois disso escolhe cancelar com reembolso integral ou remarcar com outro médico; na remarcação o valor vai para o novo médico e a diferença de preço é cobrada ou devolvida ao paciente.",
    destino: "admin-repasses",
  },
  {
    categoria: "Agendamentos",
    pergunta: "Onde vejo e corrijo as consultas?",
    resposta: "Em Agendamentos você filtra por dia, médico e status, abre a consulta e vê o tipo de atendimento (incluindo retorno e renovação) e a consulta de origem.",
    destino: "admin-agendamentos",
  },
  {
    categoria: "Auditoria",
    pergunta: "Como encontro um evento na auditoria?",
    resposta: "Em Auditoria use a busca, os chips de severidade e categoria e o botão Filtros (ação, perfil, usuário, entidade e período). As exportações CSV e PDF respeitam os filtros.",
    destino: "auditoria",
  },
  {
    categoria: "Relatórios",
    pergunta: "Como exporto os relatórios de métricas?",
    resposta: "Em Relatórios escolha o período, a especialidade e o médico e use Exportar CSV ou Exportar PDF.",
    destino: "relatorios",
  },
  {
    categoria: "Suporte",
    pergunta: "Como respondo um chamado?",
    resposta: "Em Chamados abra a conversa e responda: ao enviar, o chamado é marcado como resolvido e o usuário é avisado. Uma resposta vazia não é aceita.",
    destino: "suporte",
  },
  {
    categoria: "Privacidade",
    pergunta: "Como atendo um pedido de LGPD?",
    resposta:
      "Em Privacidade & LGPD busque o paciente e anonimize a conta (sozinho ou com arquivamento). O prontuário é preservado pelo prazo legal e a identificação mínima fica cifrada no cofre. Pedido de cópia dos dados é feito pelo próprio paciente no app; anonimização e arquivamento são as ações do painel. Toda ação fica registrada na Auditoria.",
    destino: "privacidade",
  },
  {
    categoria: "Conta",
    pergunta: "Para que servem Notificações e Lembretes?",
    resposta: "Notificações reúne os avisos do app para a sua conta (o sino no topo). Lembretes são alarmes pessoais que o paciente cria no app; não há tela de lembretes no painel admin.",
    destino: "notificacoes",
  },
];

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/** Busca sem acento e sem diferenciar maiúsculas, em pergunta, resposta e categoria; todas as palavras precisam aparecer. */
export function buscarFaq(faqs: FaqAdmin[], termo: string): FaqAdmin[] {
  const palavras = norm(termo).split(/\s+/).filter(Boolean);
  if (!palavras.length) return faqs;
  return faqs.filter((f) => {
    const texto = norm(`${f.pergunta} ${f.resposta} ${f.categoria}`);
    return palavras.every((p) => texto.includes(p));
  });
}
