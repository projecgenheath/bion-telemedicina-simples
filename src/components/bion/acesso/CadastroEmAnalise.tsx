"use client";

import { useRouter } from "next/navigation";
import { ClipboardCheck, MessageCircle } from "lucide-react";
import { useBion } from "@/lib/bion-store";
import { BotaoPrincipal, Etiqueta, MolduraAcesso } from "./ui";

const WHATSAPP_MEDICOS =
  "https://wa.me/5562993602088?text=Ol%C3%A1!%20Fiz%20meu%20cadastro%20de%20m%C3%A9dico%20na%20BION%20e%20quero%20saber%20da%20aprova%C3%A7%C3%A3o.";

/**
 * Médico do cadastro público com PerfilMedico.status diferente de "ativo"
 * (pendente/suspenso): o app do médico não abre até a administração aprovar.
 */
export function CadastroEmAnalise({ status, nome }: { status: string; nome: string }) {
  const { sair } = useBion();
  const router = useRouter();
  const pendente = status === "pendente";
  return (
    <MolduraAcesso>
      <div className="mt-2 flex flex-1 flex-col gap-5">
        <div className="space-y-3">
          <Etiqueta>{pendente ? "Cadastro em análise" : "Perfil indisponível"}</Etiqueta>
          <h1 className="bac-titulo">
            {pendente ? (
              <>
                Recebemos seu <b>cadastro</b>
              </>
            ) : (
              <>
                Perfil <b>pausado</b>
              </>
            )}
          </h1>
          <p className="bac-sub">
            {pendente
              ? `Obrigado, ${nome.split(" ")[0] || "doutor(a)"}! A equipe BION está conferindo seu CRM no portal do CFM. Quando o perfil for aprovado, sua agenda é liberada aqui no app.`
              : "Seu perfil de médico não está ativo no momento. Fale com a equipe BION para saber mais."}
          </p>
        </div>
        <div className="bac-escolha bac-escolha-lavanda" style={{ minHeight: "9rem" }}>
          <ClipboardCheck className="h-7 w-7" aria-hidden />
          <div className="space-y-1">
            <p className="bac-escolha-titulo">Próximos passos</p>
            <p className="bac-escolha-texto">
              1. Conferência do CRM e da especialidade · 2. Aprovação do perfil · 3. Você configura agenda, valor e
              recebimentos.
            </p>
          </div>
        </div>
        <a href={WHATSAPP_MEDICOS} target="_blank" rel="noopener noreferrer" className="bac-botao-google">
          <MessageCircle className="h-5 w-5" aria-hidden />
          Falar com a equipe no WhatsApp
        </a>
        <div className="mt-auto">
          <BotaoPrincipal
            type="button"
            onClick={async () => {
              await sair();
              router.replace("/entrar?acesso=conta");
            }}
          >
            Sair da conta
          </BotaoPrincipal>
        </div>
      </div>
    </MolduraAcesso>
  );
}
