"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useBion } from "@/lib/bion-store";
import { destinoDepoisDeEntrar } from "@/lib/agendar-publico";
import { validarSenhaForte } from "@/lib/senha-forte";
import { AvisoErro, BotaoPrincipal, Campo, EntradaSenha, Etiqueta, MolduraAcesso, propsCampo } from "./ui";

/**
 * Tela do link de redefinição de senha (/redefinir-senha): a pessoa chegou
 * pelo link do e-mail, o /auth/callback já abriu a sessão e marcou o cookie
 * de recuperação. Aqui ela define a senha nova (sem a atual, que esqueceu).
 */
export function TelaRedefinirSenha() {
  const router = useRouter();
  const { sessao, entrar } = useBion();
  const [nova, setNova] = useState("");
  const [confirma, setConfirma] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const submeter = async (ev: FormEvent) => {
    ev.preventDefault();
    if (enviando) return;
    const erroSenha = validarSenhaForte(nova);
    if (erroSenha) {
      setErro(erroSenha);
      return;
    }
    if (nova !== confirma) {
      setErro("As duas senhas não são iguais.");
      return;
    }
    setErro(null);
    setEnviando(true);
    try {
      const r = await fetch("/api/auth/redefinir-senha/confirmar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ novaSenha: nova }),
      });
      const j = (await r.json().catch(() => null)) as { erro?: string; role?: string } | null;
      if (!r.ok) {
        setErro(j?.erro ?? "Não foi possível definir a senha. Tente de novo.");
        return;
      }
      // A troca de senha pelo admin revoga a sessão de recuperação: entra
      // com a senha recém-criada para abrir uma sessão viva antes do app.
      const login = await entrar(sessao?.email ?? "", nova);
      if (login.ok) {
        toast.success("Senha definida. Bem-vindo(a) de volta!");
        router.replace(destinoDepoisDeEntrar((login.role ?? j?.role ?? "PACIENTE").toLowerCase(), null));
      } else {
        toast.success("Senha definida. Entre com a nova senha.");
        router.replace("/entrar?acesso=conta");
      }
    } catch {
      setErro("Sem conexão agora. Tente de novo em instantes.");
    } finally {
      setEnviando(false);
    }
  };

  return (
    <MolduraAcesso onVoltar={() => router.push("/entrar?acesso=conta")} rotuloVoltar="Voltar para o login">
      <div className="mt-2 flex flex-1 flex-col gap-5">
        <div className="space-y-3">
          <Etiqueta>Recuperação de conta</Etiqueta>
          <h1 className="bac-titulo">
            Defina uma <b>nova senha</b>
          </h1>
          <p className="bac-sub">Você chegou pelo link do e-mail. Crie a senha que vai usar para entrar.</p>
        </div>

        <form onSubmit={submeter} noValidate className="bac-cartao space-y-4">
          <Campo id="rec-nova" rotulo="Nova senha" erro={erro && !nova ? erro : null} dica="Entre 10 e 64 caracteres, com letras e números.">
            <EntradaSenha
              {...propsCampo("rec-nova", erro && !nova ? erro : null, true)}
              name="new-password"
              autoComplete="new-password"
              value={nova}
              onChange={(e) => setNova(e.target.value)}
              placeholder="Sua nova senha"
            />
          </Campo>
          <Campo id="rec-confirma" rotulo="Repita a nova senha" erro={erro && nova && !confirma ? erro : null}>
            <EntradaSenha
              {...propsCampo("rec-confirma", erro && nova && !confirma ? erro : null)}
              name="confirm-password"
              autoComplete="new-password"
              value={confirma}
              onChange={(e) => setConfirma(e.target.value)}
              placeholder="Igual à de cima"
            />
          </Campo>
          {erro && <AvisoErro id="rec-erro">{erro}</AvisoErro>}
          <BotaoPrincipal carregando={enviando}>Salvar nova senha</BotaoPrincipal>
          <p className="bac-dica">Por segurança, as outras sessões abertas desta conta são encerradas.</p>
        </form>
      </div>
    </MolduraAcesso>
  );
}
