"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpRight, HeartPulse, MailCheck, Stethoscope } from "lucide-react";
import { toast } from "sonner";
import { useBion } from "@/lib/bion-store";
import { destinoDepoisDeEntrar } from "@/lib/agendar-publico";
import { useAppNativo } from "@/lib/useAppNativo";
import { entrarComGoogle, mensagemErroLogin, useGoogleDisponivel } from "@/lib/cadastro/google";
import { AbaPaciente } from "./AbaPaciente";
import { AvisoErro, BotaoGoogle, BotaoPrincipal, Campo, EntradaSenha, Etiqueta, MolduraAcesso, propsCampo } from "./ui";

// Só os e-mails das contas demo: a senha NUNCA vai para o bundle do cliente
// (repo público). Ela é definida no seed via SEED_DEMO_PASSWORD/SEED_ADMIN_PASSWORD.
const CONTAS_DEMO = [
  ["Paciente", "marina.silva@email.com"],
  ["Médica", "ana.ribeiro@med.bion.app"],
  ["Admin", "admin@bion.app"],
] as const;

/** Contas demo só em desenvolvimento ou com NEXT_PUBLIC_DEMO_LOGINS=1 */
const DEMO_HABILITADO = process.env.NEXT_PUBLIC_DEMO_LOGINS === "1" || process.env.NODE_ENV === "development";

export type AbaLogin = "paciente" | "conta";

/** Duas abas: paciente (CPF + data de nascimento, padrão) e conta com e-mail e senha. */
export function TelaLogin({
  voltar,
  abaInicial = "paciente",
  onCadastro,
}: {
  voltar: string | null;
  abaInicial?: AbaLogin;
  onCadastro: (perfil: "paciente" | "medico") => void;
}) {
  const router = useRouter();
  const { entrar } = useBion();
  const noApp = useAppNativo();
  const googleDisponivel = useGoogleDisponivel();
  const [aba, setAba] = useState<AbaLogin>(abaInicial);
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [abrindoGoogle, setAbrindoGoogle] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [confirmarEmail, setConfirmarEmail] = useState<string | null>(null);
  const [redefinir, setRedefinir] = useState<string | null>(null);
  const [linkEnviado, setLinkEnviado] = useState(false);
  const [enviandoLink, setEnviandoLink] = useState(false);

  // Erro devolvido pelo /auth/callback (Google cancelado, conta suspensa…).
  useEffect(() => {
    const m = mensagemErroLogin(new URLSearchParams(window.location.search).get("erro"));
    if (m) setErro(m);
  }, []);

  const submeter = async (ev: FormEvent) => {
    ev.preventDefault();
    if (enviando) return;
    if (!email.trim() || !senha) {
      setErro("Preencha e-mail e senha.");
      return;
    }
    setErro(null);
    setEnviando(true);
    try {
      const r = await entrar(email.trim(), senha);
      if (r.ok) {
        toast.success("Bem-vindo(a) de volta!");
        router.replace(destinoDepoisDeEntrar(r.role, voltar));
        return;
      }
      if (r.precisaConfirmarEmail) {
        setConfirmarEmail(email.trim());
        return;
      }
      setErro(r.erro ?? r.mensagem ?? "Não foi possível entrar. Verifique e-mail e senha.");
    } catch {
      // M-01: se `entrar` lançar, o botão não pode ficar preso em "Aguarde…".
      setErro("Não foi possível entrar agora. Tente de novo em instantes.");
    } finally {
      setEnviando(false);
    }
  };

  const comGoogle = async () => {
    setAbrindoGoogle(true);
    setErro(null);
    const r = await entrarComGoogle("login", voltar);
    if (!r.ok) {
      setAbrindoGoogle(false);
      setErro(r.erro ?? "Não foi possível abrir o Google.");
    }
  };

  // "Esqueci minha senha": o sistema envia o link de recuperação para o
  // e-mail da conta (antes era um mailto que abria o app de e-mail da
  // pessoa com um rascunho para o suporte).
  const pedirLink = async (ev: FormEvent) => {
    ev.preventDefault();
    if (enviandoLink) return;
    const e = (redefinir ?? "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) {
      setErro("Informe o e-mail da conta.");
      return;
    }
    setErro(null);
    setEnviandoLink(true);
    try {
      const r = await fetch("/api/auth/redefinir-senha", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ email: e }),
      });
      const j = (await r.json().catch(() => null)) as { erro?: string } | null;
      if (!r.ok) {
        setErro(j?.erro ?? "Não foi possível enviar agora. Tente de novo em instantes.");
        return;
      }
      setLinkEnviado(true);
    } catch {
      setErro("Sem conexão agora. Tente de novo em instantes.");
    } finally {
      setEnviandoLink(false);
    }
  };

  if (redefinir !== null) {
    return (
      <MolduraAcesso
        onVoltar={() => {
          setRedefinir(null);
          setErro(null);
        }}
        rotuloVoltar="Voltar para o login"
      >
        <div className="mt-6 space-y-5">
          {linkEnviado ? (
            <>
              <div className="bac-escolha bac-escolha-azul" style={{ minHeight: "11rem" }}>
                <MailCheck className="h-8 w-8" aria-hidden />
                <div className="space-y-1">
                  <p className="bac-escolha-titulo">Link enviado</p>
                  <p className="bac-escolha-texto">
                    Se <strong>{redefinir}</strong> tiver uma conta BION, o link de redefinição chega nesse e-mail em
                    instantes. Abra-o para criar a nova senha.
                  </p>
                </div>
              </div>
              <p className="bac-sub">Não chegou? Confira a caixa de spam ou promoções.</p>
              <BotaoPrincipal
                type="button"
                onClick={() => {
                  setRedefinir(null);
                  setLinkEnviado(false);
                }}
              >
                Voltar ao login
              </BotaoPrincipal>
            </>
          ) : (
            <>
              <div className="space-y-3">
                <Etiqueta>Recuperação de conta</Etiqueta>
                <h1 className="bac-titulo">
                  Redefinir <b>senha</b>
                </h1>
                <p className="bac-sub">Enviaremos um link de redefinição para o e-mail da conta.</p>
              </div>
              <form onSubmit={pedirLink} noValidate className="bac-cartao space-y-4">
                <Campo id="rec-email" rotulo="E-mail da conta">
                  <input
                    {...propsCampo("rec-email", null)}
                    type="email"
                    inputMode="email"
                    autoComplete="username"
                    value={redefinir}
                    onChange={(e) => setRedefinir(e.target.value)}
                    placeholder="seu@email.com"
                  />
                </Campo>
                {erro && <AvisoErro id="rec-erro">{erro}</AvisoErro>}
                <BotaoPrincipal carregando={enviandoLink}>Enviar link</BotaoPrincipal>
                <p className="bac-dica">O link vale por 1 hora e só pode ser usado uma vez.</p>
              </form>
            </>
          )}
        </div>
      </MolduraAcesso>
    );
  }

  if (confirmarEmail) {
    return (
      <MolduraAcesso onVoltar={() => setConfirmarEmail(null)} rotuloVoltar="Voltar para o login">
        <div className="mt-6 space-y-5">
          <div className="bac-escolha bac-escolha-azul" style={{ minHeight: "11rem" }}>
            <MailCheck className="h-8 w-8" aria-hidden />
            <div className="space-y-1">
              <p className="bac-escolha-titulo">Confirme seu e-mail</p>
              <p className="bac-escolha-texto">
                A senha está certa. Falta abrir o link que enviamos para <strong>{confirmarEmail}</strong>. Depois
                disso, entre de novo.
              </p>
            </div>
          </div>
          <p className="bac-sub">Não chegou? Confira a caixa de spam ou promoções.</p>
          <BotaoPrincipal type="button" onClick={() => setConfirmarEmail(null)}>
            Voltar ao login
          </BotaoPrincipal>
        </div>
      </MolduraAcesso>
    );
  }

  return (
    <MolduraAcesso onVoltar={noApp ? null : () => window.location.assign("/")} rotuloVoltar="Voltar para a página inicial">
      <div className="mt-2 flex flex-1 flex-col gap-5">
        <div className="bac-abas" role="group" aria-label="Como você quer entrar">
          {(
            [
              ["paciente", "Sou Paciente"],
              ["conta", "Médico / Captador / Admin"],
            ] as const
          ).map(([valor, rotulo]) => (
            <button key={valor} type="button" className="bac-aba" aria-pressed={aba === valor} onClick={() => setAba(valor)}>
              {rotulo}
            </button>
          ))}
        </div>
        {aba === "paciente" ? (
          <AbaPaciente onUsarConta={() => setAba("conta")} onCadastro={() => onCadastro("paciente")} />
        ) : (
          <>
        <div className="space-y-3">
          <Etiqueta>Telemedicina 24 horas</Etiqueta>
          <h1 className="bac-titulo">
            Entre na sua <b>conta</b>
          </h1>
          <p className="bac-sub">Entre com e-mail e senha. Contas de paciente com e-mail também entram por aqui.</p>
        </div>

        <form onSubmit={submeter} noValidate className="bac-cartao space-y-4">
          {googleDisponivel && (
            <>
                  <BotaoGoogle onClick={comGoogle} carregando={abrindoGoogle} />
                  <p className="bac-ou">ou com e-mail</p>
                </>
              )}
              <Campo id="login-email" rotulo="E-mail">
                <input
                  {...propsCampo("login-email", erro && !email ? erro : null)}
                  name="email"
                  type="email"
                  inputMode="email"
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="seu@email.com"
                />
              </Campo>
              <Campo id="login-senha" rotulo="Senha">
                <EntradaSenha
                  {...propsCampo("login-senha", erro && !senha ? erro : null)}
                  name="password"
                  autoComplete="current-password"
                  value={senha}
                  onChange={(e) => setSenha(e.target.value)}
                  placeholder="Sua senha"
                />
              </Campo>
              <div className="-mt-1 flex justify-end">
                <button
                  type="button"
                  className="bac-botao-texto"
                  onClick={() => {
                    setRedefinir(email.trim());
                    setLinkEnviado(false);
                    setErro(null);
                  }}
                >
                  Esqueci minha senha
                </button>
              </div>
              {erro && <AvisoErro id="login-erro">{erro}</AvisoErro>}
              <BotaoPrincipal carregando={enviando}>Entrar</BotaoPrincipal>
              <p className="bac-dica">
                Esqueceu a senha? Enviamos um link de redefinição para o e-mail da conta. Logado em outro aparelho? Troque em
                Privacidade → Segurança da conta.
              </p>
            </form>

            <div className="space-y-3">
              <p className="bac-rotulo">Ainda não tem conta?</p>
              <div className="grid grid-cols-2 gap-3">
                <button type="button" className="bac-escolha bac-escolha-azul" onClick={() => onCadastro("paciente")}>
                  <span className="bac-escolha-seta" aria-hidden>
                    <ArrowUpRight className="h-4 w-4" />
                  </span>
                  <HeartPulse className="h-6 w-6" aria-hidden />
                  <span className="space-y-1">
                    <span className="bac-escolha-titulo block">Quero me consultar</span>
                    <span className="bac-escolha-texto block">Criar conta grátis</span>
                  </span>
                </button>
                <button type="button" className="bac-escolha bac-escolha-lavanda" onClick={() => onCadastro("medico")}>
                  <span className="bac-escolha-seta" aria-hidden>
                    <ArrowUpRight className="h-4 w-4" />
                  </span>
                  <Stethoscope className="h-6 w-6" aria-hidden />
                  <span className="space-y-1">
                    <span className="bac-escolha-titulo block">Sou médico</span>
                    <span className="bac-escolha-texto block">Quero atender na BION</span>
                  </span>
                </button>
              </div>
              <p className="bac-dica text-center">
                Quer ser captador?{" "}
                <Link href="/captador/cadastro" className="bac-botao-texto">
                  Faça seu cadastro
                </Link>
              </p>
            </div>

            {DEMO_HABILITADO && (
              <div className="space-y-2">
                <p className="bac-dica text-center">Contas de demonstração (ambiente de testes)</p>
                <div className="bac-chips justify-center">
                  {CONTAS_DEMO.map(([rotulo, e]) => (
                    <button key={e} type="button" className="bac-chip" onClick={() => setEmail(e)} title={e}>
                      {rotulo}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </MolduraAcesso>
  );
}
