"use client";

import { useEffect, useState } from "react";
import { EVENTO_PREFERENCIAS_CONTA, salvarPreferenciaConta } from "@/lib/preferencias-conta";
import { Calendar, Video, FileText, Users, TrendingUp, Shield, Sparkles, X } from "lucide-react";
import { ModalBion } from "@/components/bion/ModalBion";

type Role = "paciente" | "medico" | "admin";

type Passo = {
  icon: React.ComponentType<{ className?: string }>;
  titulo: string;
  texto: string;
};

const passos: Record<Role, Passo[]> = {
  paciente: [
    {
      icon: Sparkles,
      // B28: saudação neutra — antes era feminina fixa para todos.
      titulo: "Boas-vindas ao BION",
      texto:
        "Em poucos minutos você marca e faz sua consulta por vídeo, sem sair de casa. Vamos ver as telas principais?",
    },
    {
      icon: Calendar,
      titulo: "1. Agendar consulta",
      texto:
        // B28: a confirmação NÃO é imediata — ela vem após o pagamento.
        "Toque em Agendar, escolha a especialidade, o médico e o horário e faça o pagamento — a consulta é confirmada assim que o pagamento é aprovado.",
    },
    {
      icon: Video,
      titulo: "2. Entrar na consulta",
      texto:
        "O botão Entrar na sala é liberado 30 minutos antes do horário marcado. Câmera e microfone são testados dentro da chamada.",
    },
    {
      icon: FileText,
      titulo: "3. Receitas e prontuário",
      texto:
        "Receitas, atestados e o histórico completo ficam salvos em Receitas e Prontuário, prontos para baixar.",
    },
  ],
  medico: [
    {
      icon: Sparkles,
      // B28: saudação neutra — antes era feminina fixa para todos.
      titulo: "Boas-vindas",
      texto: "Um tour rápido pelas telas que você mais vai usar no dia a dia de atendimento.",
    },
    {
      icon: Calendar,
      titulo: "1. Minha agenda",
      texto: "Veja os horários do dia, remarcações e cancelamentos atualizados em tempo real.",
    },
    {
      icon: Video,
      titulo: "2. Atendimento por vídeo",
      texto:
        "Durante a consulta você compartilha tela, recebe exames anexados e emite documentos na hora.",
    },
    {
      icon: TrendingUp,
      titulo: "3. Suas avaliações",
      texto:
        "Acompanhe a nota média, os comentários dos pacientes e a tendência ao longo dos meses.",
    },
  ],
  admin: [
    {
      icon: Sparkles,
      titulo: "Bem-vindo ao painel",
      texto: "Veja onde ficam a gestão de usuários, os indicadores e os controles de privacidade.",
    },
    {
      icon: Users,
      titulo: "1. Usuários & CRM",
      texto: "Aprove cadastros de médicos, valide CRM e suspenda contas quando necessário.",
    },
    {
      icon: TrendingUp,
      titulo: "2. Relatórios",
      texto:
        "Filtre por período, especialidade e médico, abra o detalhe de cada número e exporte em CSV ou PDF.",
    },
    {
      icon: Shield,
      titulo: "3. Privacidade & LGPD",
      texto:
        "Consulte os dados guardados de cada pessoa e faça anonimização ou exclusão com registro em auditoria.",
    },
  ],
};

const chave = (role: Role) => `bion-tour-${role}`;

export function TourGuiado({ role }: { role: Role }) {
  const [aberto, setAberto] = useState(() => {
    if (typeof window === "undefined") return false;
    try {
      return !localStorage.getItem(chave(role));
    } catch {
      return false;
    }
  });
  const [i, setI] = useState(0);

  // A conta pode dizer que o tour já foi visto (em outro aparelho) depois
  // que esta tela abriu: fecha sem gravar nada.
  useEffect(() => {
    const aoMudar = () => {
      try {
        if (localStorage.getItem(chave(role))) setAberto(false);
      } catch {
        /* sem storage */
      }
    };
    window.addEventListener(EVENTO_PREFERENCIAS_CONTA, aoMudar);
    return () => window.removeEventListener(EVENTO_PREFERENCIAS_CONTA, aoMudar);
  }, [role]);

  const fechar = () => {
    try {
      localStorage.setItem(chave(role), "visto");
    } catch {
      /* ignora */
    }
    // Também na conta: o tour não reaparece em outro aparelho.
    void salvarPreferenciaConta("tourVisto", true);
    setAberto(false);
  };

  if (!aberto) return null;

  const lista = passos[role];
  const passo = lista[i];
  const ultimo = i === lista.length - 1;

  return (
    <ModalBion
      aberto
      onFechar={fechar}
      titulo={`Tour guiado — ${passo.titulo}`}
      largura="max-w-md"
      sheet
      overlay="bg-foreground/50 backdrop-blur-sm"
      foraFecha={false}
    >
      <div className="bg-card border rounded-3xl shadow-2xl w-full max-w-md p-6 space-y-5 sm:my-6">
        <div className="flex items-start justify-between gap-3">
          <div className="w-12 h-12 rounded-2xl bg-primary-soft text-primary flex items-center justify-center">
            <passo.icon className="w-6 h-6" />
          </div>
          <button type="button"
            onClick={fechar}
            className="p-2 rounded-xl text-muted-foreground hover:bg-muted transition"
            title="Fechar"
            aria-label="Fechar tour guiado"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-2">
          <h2 className="text-xl font-extrabold tracking-tight">{passo.titulo}</h2>
          <p className="text-sm text-muted-foreground leading-relaxed">{passo.texto}</p>
        </div>

        <div className="flex items-center gap-1.5">
          {lista.map((_, idx) => (
            <span
              key={idx}
              className={`h-1.5 rounded-full transition-all ${
                idx === i ? "w-6 bg-primary" : "w-2 bg-border"
              }`}
            />
          ))}
        </div>

        <div className="flex items-center justify-between gap-3 pt-1">
          <button type="button"
            onClick={fechar}
            className="text-xs font-bold text-muted-foreground hover:text-foreground transition px-2 py-2"
          >
            Pular
          </button>
          <div className="flex gap-2">
            {i > 0 && (
              <button type="button"
                onClick={() => setI((v) => v - 1)}
                className="px-4 py-2.5 rounded-2xl border text-xs font-bold hover:bg-muted transition"
              >
                Voltar
              </button>
            )}
            <button type="button"
              onClick={() => (ultimo ? fechar() : setI((v) => v + 1))}
              className="px-6 py-2.5 rounded-2xl bg-primary text-primary-foreground text-xs font-bold shadow-md hover:opacity-90 transition"
            >
              {ultimo ? "Começar a usar" : "Próximo"}
            </button>
          </div>
        </div>
      </div>
    </ModalBion>
  );
}
