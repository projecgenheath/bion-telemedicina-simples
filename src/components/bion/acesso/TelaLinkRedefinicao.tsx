"use client";

import { useRouter } from "next/navigation";
import { BotaoPrincipal, Etiqueta, MolduraAcesso } from "./ui";

/**
 * Tela intermediária do link de redefinição: um toque em "Continuar" envia o
 * token_hash por POST, que abre a sessão de recuperação e leva a
 * /redefinir-senha. Sem conferir o token no GET, a pré-leitura do e-mail não
 * gasta o link.
 */
export function TelaLinkRedefinicao({ tokenHash }: { tokenHash: string | null }) {
  const router = useRouter();

  if (!tokenHash) {
    return (
      <MolduraAcesso onVoltar={() => router.push("/entrar?acesso=conta")} rotuloVoltar="Voltar para o login">
        <div className="mt-2 flex flex-1 flex-col gap-5">
          <div className="space-y-3">
            <Etiqueta>Recuperação de conta</Etiqueta>
            <h1 className="bac-titulo">
              Link <b>inválido</b>
            </h1>
            <p className="bac-sub">
              Este link de redefinição está incompleto. Peça um novo em Entrar → Esqueci minha senha.
            </p>
          </div>
          <BotaoPrincipal type="button" onClick={() => router.push("/entrar?acesso=conta")}>
            Ir para Entrar
          </BotaoPrincipal>
        </div>
      </MolduraAcesso>
    );
  }

  return (
    <MolduraAcesso onVoltar={() => router.push("/entrar?acesso=conta")} rotuloVoltar="Voltar para o login">
      <div className="mt-2 flex flex-1 flex-col gap-5">
        <div className="space-y-3">
          <Etiqueta>Recuperação de conta</Etiqueta>
          <h1 className="bac-titulo">
            Vamos criar uma <b>nova senha</b>
          </h1>
          <p className="bac-sub">Toque em Continuar para escolher a sua nova senha.</p>
        </div>
        <form method="post" action="/api/auth/redefinir-senha/abrir" className="bac-cartao space-y-4">
          <input type="hidden" name="token_hash" value={tokenHash} />
          <BotaoPrincipal>Continuar</BotaoPrincipal>
          <p className="bac-dica">O link vale por 1 hora e só pode ser usado uma vez.</p>
        </form>
      </div>
    </MolduraAcesso>
  );
}
