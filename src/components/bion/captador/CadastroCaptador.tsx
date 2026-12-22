"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  ShieldCheck,
  UserPlus,
} from "lucide-react";
import { useBion } from "@/lib/bion-store";
import { Logo, TelaCarregando } from "@/components/bion/brand";
import { mascararCpfDigitacao } from "@/lib/cpf";
import { slugCaptadorDoNome } from "@/lib/captadores-modelo";
import {
  normalizarSlugCaptador,
  ROTULOS_TIPO_PIX_CAPTADOR,
  TIPOS_CHAVE_PIX_CAPTADOR,
  validarCadastroCaptador,
  type TipoChavePixCaptador,
} from "@/lib/captadores-validacao";

function mascararTelefoneDigitacao(v: string): string {
  const d = v.replace(/\D/g, "").slice(0, 11);
  if (d.length <= 2) return d;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

export function CadastroCaptador() {
  const { autenticado, carregando, sessao, aplicarEstadoFresco } = useBion();
  const router = useRouter();

  const [nome, setNome] = useState("");
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [confirmarSenha, setConfirmarSenha] = useState("");
  const [mostrarSenha, setMostrarSenha] = useState(false);
  const [cpf, setCpf] = useState("");
  const [telefoneContato, setTelefoneContato] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEditadoManualmente, setSlugEditadoManualmente] = useState(false);
  const [tipoChavePix, setTipoChavePix] = useState<"" | TipoChavePixCaptador>("");
  const [chavePix, setChavePix] = useState("");

  const [erro, setErro] = useState<{ campo?: string; mensagem: string } | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [confirmarEmailMsg, setConfirmarEmailMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!carregando && autenticado && sessao.role === "captador") {
      router.replace("/captador");
    }
  }, [carregando, autenticado, sessao.role, router]);

  if (carregando) return <TelaCarregando />;
  if (autenticado && sessao.role === "captador") {
    return <TelaCarregando texto="Abrindo seu painel de captador…" />;
  }

  const aoAlterarNome = (valor: string) => {
    setNome(valor);
    if (!slugEditadoManualmente) {
      setSlug(slugCaptadorDoNome(valor));
    }
  };

  const aoAlterarSlug = (valor: string) => {
    setSlugEditadoManualmente(true);
    setSlug(valor.toLowerCase().replace(/[^a-z0-9-]/g, ""));
  };

  const aoEnviar = async (e: FormEvent) => {
    e.preventDefault();
    if (enviando) return;
    setErro(null);

    if (senha !== confirmarSenha) {
      setErro({ campo: "confirmarSenha", mensagem: "A confirmação de senha não confere." });
      return;
    }

    const validado = validarCadastroCaptador({
      nome,
      email,
      senha,
      cpf,
      telefoneContato,
      slug,
      tipoChavePix: tipoChavePix || undefined,
      chavePix: chavePix || undefined,
    });
    if (!validado.ok) {
      setErro({ campo: validado.campo, mensagem: validado.erro });
      return;
    }

    setEnviando(true);
    try {
      const res = await fetch("/api/captador/cadastro", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          nome: validado.valor.nome,
          email: validado.valor.email,
          senha: validado.valor.senha,
          cpf: validado.valor.cpfFormatado,
          telefoneContato: validado.valor.telefoneContato,
          slug: validado.valor.slug,
          tipoChavePix: validado.valor.tipoChavePix ?? undefined,
          chavePix: validado.valor.chavePix ?? undefined,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        erro?: string;
        campo?: string;
        precisaConfirmarEmail?: boolean;
        mensagem?: string;
        dados?: unknown;
      };

      if (!res.ok) {
        setErro({
          campo: data.campo,
          mensagem: data.erro ?? "Não foi possível concluir o cadastro. Tente novamente.",
        });
        return;
      }

      if (data.precisaConfirmarEmail) {
        setConfirmarEmailMsg(
          data.mensagem ??
            "Cadastro enviado! Confirme seu e-mail e aguarde a aprovação da equipe BION.",
        );
        return;
      }

      if (data.dados) {
        aplicarEstadoFresco(data.dados);
      }
      router.replace("/captador");
    } catch {
      setErro({ mensagem: "Falha de conexão. Verifique sua internet e tente novamente." });
    } finally {
      setEnviando(false);
    }
  };

  if (confirmarEmailMsg) {
    return (
      <div className="min-h-svh bg-background flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md rounded-3xl border border-border bg-card p-6 sm:p-8 shadow-sm text-center space-y-5">
          <div className="flex justify-center">
            <Logo />
          </div>
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-600">
            <CheckCircle2 className="h-6 w-6" aria-hidden />
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-bold tracking-tight">Cadastro recebido</h1>
            <p className="text-sm text-muted-foreground">{confirmarEmailMsg}</p>
          </div>
          <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-3.5 text-left text-xs text-muted-foreground space-y-1">
            <p className="font-semibold text-foreground flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-amber-600 shrink-0" aria-hidden />
              Aprovação obrigatória pela BION
            </p>
            <p>
              Seu cadastro inicia como <strong>pendente</strong>. Assim que nossa equipe aprovar,
              seu painel e o agendamento de pacientes serão liberados.
            </p>
          </div>
          <Link
            href="/entrar?acesso=conta"
            className="inline-flex w-full items-center justify-center rounded-2xl bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground hover:opacity-95 transition"
          >
            Ir para entrar
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-svh bg-background py-8 px-4 sm:px-6 flex flex-col items-center justify-center">
      <div className="w-full max-w-xl space-y-6">
        <div className="flex flex-col items-center text-center space-y-3">
          <Link href="/" aria-label="Início BION">
            <Logo />
          </Link>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-muted-foreground">
            <UserPlus className="h-3.5 w-3.5 text-primary" aria-hidden />
            Cadastro de Captador BION
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
            Solicite seu acesso como captador
          </h1>
          <p className="text-sm text-muted-foreground max-w-md">
            Preencha seus dados para solicitar parceria na plataforma BION e acompanhar seus
            pacientes em atendimento online.
          </p>
        </div>

        <div
          className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 flex items-start gap-3 text-sm"
          role="note"
        >
          <Clock className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" aria-hidden />
          <div className="space-y-1">
            <p className="font-semibold text-foreground">Cadastro sujeito à aprovação</p>
            <p className="text-xs sm:text-sm text-muted-foreground">
              Todo cadastro de captador nasce como <strong>pendente</strong> e passa pela análise
              da equipe BION antes de liberar o painel e o agendamento de pacientes.
            </p>
          </div>
        </div>

        <form
          onSubmit={aoEnviar}
          noValidate
          className="rounded-3xl border border-border bg-card p-6 sm:p-8 shadow-sm space-y-5"
        >
          {erro ? (
            <div
              role="alert"
              className="rounded-2xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive flex items-start gap-2.5"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden />
              <span>{erro.mensagem}</span>
            </div>
          ) : null}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2 space-y-1.5">
              <label htmlFor="captador-nome" className="block text-sm font-medium">
                Nome completo / nome de exibição <span className="text-destructive">*</span>
              </label>
              <input
                id="captador-nome"
                type="text"
                required
                autoComplete="name"
                value={nome}
                onChange={(e) => aoAlterarNome(e.target.value)}
                aria-invalid={erro?.campo === "nome" || undefined}
                placeholder="Ex.: Maria Silva"
                className="w-full rounded-xl border border-input bg-background px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary/30"
              />
            </div>

            <div className="sm:col-span-2 space-y-1.5">
              <label htmlFor="captador-email" className="block text-sm font-medium">
                E-mail <span className="text-destructive">*</span>
              </label>
              <input
                id="captador-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                aria-invalid={erro?.campo === "email" || undefined}
                placeholder="voce@exemplo.com"
                className="w-full rounded-xl border border-input bg-background px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary/30"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="captador-senha" className="block text-sm font-medium">
                Senha <span className="text-destructive">*</span>
              </label>
              <div className="relative">
                <input
                  id="captador-senha"
                  type={mostrarSenha ? "text" : "password"}
                  required
                  autoComplete="new-password"
                  value={senha}
                  onChange={(e) => setSenha(e.target.value)}
                  aria-invalid={erro?.campo === "senha" || undefined}
                  placeholder="Mínimo 10 caracteres"
                  className="w-full rounded-xl border border-input bg-background px-3.5 py-2.5 pr-10 text-sm outline-none focus:ring-2 focus:ring-primary/30"
                />
                <button
                  type="button"
                  onClick={() => setMostrarSenha((v) => !v)}
                  aria-label={mostrarSenha ? "Ocultar senha" : "Mostrar senha"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground"
                >
                  {mostrarSenha ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <p className="text-xs text-muted-foreground">Use 10 a 64 caracteres com letras e números.</p>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="captador-confirmar-senha" className="block text-sm font-medium">
                Confirmar senha <span className="text-destructive">*</span>
              </label>
              <input
                id="captador-confirmar-senha"
                type={mostrarSenha ? "text" : "password"}
                required
                autoComplete="new-password"
                value={confirmarSenha}
                onChange={(e) => setConfirmarSenha(e.target.value)}
                aria-invalid={erro?.campo === "confirmarSenha" || undefined}
                placeholder="Repita a senha"
                className="w-full rounded-xl border border-input bg-background px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary/30"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="captador-cpf" className="block text-sm font-medium">
                CPF <span className="text-destructive">*</span>
              </label>
              <input
                id="captador-cpf"
                type="text"
                inputMode="numeric"
                required
                value={cpf}
                onChange={(e) => setCpf(mascararCpfDigitacao(e.target.value))}
                aria-invalid={erro?.campo === "cpf" || undefined}
                placeholder="000.000.000-00"
                className="w-full rounded-xl border border-input bg-background px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary/30"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="captador-telefone" className="block text-sm font-medium">
                Telefone de contato <span className="text-destructive">*</span>
              </label>
              <input
                id="captador-telefone"
                type="tel"
                inputMode="tel"
                required
                autoComplete="tel"
                value={telefoneContato}
                onChange={(e) => setTelefoneContato(mascararTelefoneDigitacao(e.target.value))}
                aria-invalid={erro?.campo === "telefoneContato" || undefined}
                placeholder="(11) 91234-5678"
                className="w-full rounded-xl border border-input bg-background px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary/30"
              />
            </div>

            <div className="sm:col-span-2 space-y-1.5">
              <label htmlFor="captador-slug" className="block text-sm font-medium">
                Identificador exclusivo (slug) <span className="text-destructive">*</span>
              </label>
              <div className="flex items-center rounded-xl border border-input bg-background focus-within:ring-2 focus-within:ring-primary/30 overflow-hidden">
                <span className="px-3 py-2.5 text-xs sm:text-sm text-muted-foreground bg-muted/40 border-r border-input select-none">
                  @
                </span>
                <input
                  id="captador-slug"
                  type="text"
                  required
                  value={slug}
                  onChange={(e) => aoAlterarSlug(e.target.value)}
                  onBlur={() => setSlug((s) => normalizarSlugCaptador(s))}
                  aria-invalid={erro?.campo === "slug" || undefined}
                  placeholder="maria-silva"
                  maxLength={50}
                  className="w-full bg-transparent px-3 py-2.5 text-sm outline-none"
                />
              </div>
              <p className="text-xs text-muted-foreground">
                De 3 a 50 caracteres: letras minúsculas, números e hífen. Identifica sua área
                exclusiva após aprovação.
              </p>
            </div>
          </div>

          <div className="pt-2 border-t border-border space-y-3">
            <div>
              <h2 className="text-sm font-semibold">Dados PIX para repasse (opcional)</h2>
              <p className="text-xs text-muted-foreground">
                Você pode informar agora ou cadastrar depois para receber os repasses manuais das
                suas comissões.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="captador-tipo-pix" className="block text-sm font-medium">
                  Tipo de chave PIX
                </label>
                <select
                  id="captador-tipo-pix"
                  value={tipoChavePix}
                  onChange={(e) => setTipoChavePix(e.target.value as "" | TipoChavePixCaptador)}
                  aria-invalid={erro?.campo === "tipoChavePix" || undefined}
                  className="w-full rounded-xl border border-input bg-background px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary/30"
                >
                  <option value="">Não informar agora</option>
                  {TIPOS_CHAVE_PIX_CAPTADOR.map((tipo) => (
                    <option key={tipo} value={tipo}>
                      {ROTULOS_TIPO_PIX_CAPTADOR[tipo]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="captador-chave-pix" className="block text-sm font-medium">
                  Chave PIX
                </label>
                <input
                  id="captador-chave-pix"
                  type="text"
                  value={chavePix}
                  onChange={(e) => setChavePix(e.target.value)}
                  disabled={!tipoChavePix}
                  aria-invalid={erro?.campo === "chavePix" || undefined}
                  placeholder={tipoChavePix ? "Digite sua chave PIX" : "Selecione o tipo primeiro"}
                  maxLength={140}
                  className="w-full rounded-xl border border-input bg-background px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary/30 disabled:opacity-50"
                />
              </div>
            </div>
          </div>

          <div className="flex items-start gap-2 text-xs text-muted-foreground">
            <ShieldCheck className="h-4 w-4 text-primary shrink-0 mt-0.5" aria-hidden />
            <span>
              Seu CPF é armazenado de forma criptografada (LGPD) e utilizado apenas para validação
              cadastral e segurança da plataforma.
            </span>
          </div>

          <button
            type="submit"
            disabled={enviando}
            className="w-full rounded-2xl bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground hover:opacity-95 transition disabled:opacity-50"
          >
            {enviando ? "Enviando cadastro…" : "Enviar cadastro para análise"}
          </button>

          <p className="text-center text-sm text-muted-foreground">
            Já possui uma conta?{" "}
            <Link href="/entrar?acesso=conta" className="font-semibold text-primary hover:underline">
              Entrar
            </Link>
          </p>
        </form>
      </div>
    </div>
  );
}
