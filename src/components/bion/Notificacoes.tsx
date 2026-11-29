import {
  Bell,
  Check,
  MessageSquare,
  Pill,
  Calendar,
  ClipboardList,
  CheckCheck,
  LifeBuoy,
  Star,
  type LucideIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useBion, type NotifTipo } from "@/lib/bion-store";
import { EstadoVazio } from "@/components/bion/ui/EstadoVazio";

const iconePorTipo: Record<NotifTipo, LucideIcon> = {
  lembrete: Bell,
  mensagem: MessageSquare,
  receita: Pill,
  agenda: Calendar,
  exame: ClipboardList,
  suporte: LifeBuoy,
  avaliacao: Star,
};

const rotulo: Record<NotifTipo, string> = {
  lembrete: "Lembrete",
  mensagem: "Mensagem",
  receita: "Receita",
  agenda: "Agenda",
  exame: "Exame",
  suporte: "Suporte",
  avaliacao: "Avaliação",
};

/** Seção do app de cada tipo — a Notificacao não carrega o ID da entidade,
 *  então o clique abre a seção onde ela está (e marca como lida). */
const destinoPorTipo: Record<NotifTipo, string> = {
  lembrete: "/lembretes",
  mensagem: "/mensagens",
  receita: "/receitas",
  agenda: "/consultas",
  exame: "/historico",
  suporte: "/suporte",
  // "avaliacao" é notificação do MÉDICO (auditoria M-8); no app do paciente
  // não existe seção própria, então cai na inbox, como qualquer aviso.
  avaliacao: "/mensagens",
};

export function Notificacoes() {
  const { notificacoesVisiveis: notificacoes, naoLidas, marcarLida, marcarTodasLidas, carregando } = useBion();
  const router = useRouter();

  return (
    <div className="max-w-3xl">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-3xl font-bold">Notificações</h1>
          <p className="text-muted-foreground mt-1">
            {carregando
              ? "Carregando…"
              : naoLidas > 0
                ? `${naoLidas} não lida${naoLidas > 1 ? "s" : ""}`
                : "Tudo em dia"}
          </p>
        </div>
        {naoLidas > 0 && (
          <button type="button"
            onClick={marcarTodasLidas}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl border text-sm font-medium hover:border-primary hover:text-primary transition"
          >
            <CheckCheck className="w-4 h-4" /> Marcar todas como lidas
          </button>
        )}
      </div>

      <div className="mt-6 space-y-2">
        {carregando ? (
          <p role="status" className="text-sm text-muted-foreground py-8 text-center">
            Carregando suas notificações…
          </p>
        ) : notificacoes.length === 0 ? (
          <EstadoVazio
            icone={Bell}
            titulo="Nenhuma notificação"
            descricao="Quando houver novidades sobre suas consultas, receitas, exames, mensagens e lembretes, elas aparecem aqui."
          />
        ) : null}
        {!carregando &&
          notificacoes.map((n) => {
          const Icon = iconePorTipo[n.tipo];
          return (
            <button type="button"
              key={n.id}
              onClick={() => {
                marcarLida(n.id);
                router.push(destinoPorTipo[n.tipo]);
              }}
              className={`w-full text-left bg-card border rounded-2xl p-4 flex items-start gap-4 transition hover:border-primary ${n.lida ? "opacity-70" : ""}`}
            >
              <div
                className={`w-11 h-11 shrink-0 rounded-xl flex items-center justify-center ${n.lida ? "bg-muted" : "bg-primary-soft"}`}
              >
                <Icon className={`w-5 h-5 ${n.lida ? "text-muted-foreground" : "text-primary"}`} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={`font-semibold ${n.lida ? "" : "text-foreground"}`}>
                    {n.titulo}
                  </span>
                  <span className="text-xs px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                    {rotulo[n.tipo]}
                  </span>
                </div>
                <p className="text-sm text-muted-foreground mt-0.5">{n.texto}</p>
                <div className="text-xs text-muted-foreground mt-1.5">{n.hora}</div>
              </div>
              {n.lida ? (
                <Check className="w-4 h-4 text-muted-foreground shrink-0 mt-1" />
              ) : (
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0 mt-2"
                  style={{ backgroundColor: "var(--accent)" }}
                />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
