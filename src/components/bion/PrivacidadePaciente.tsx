"use client";

import { useEffect, useState } from "react";
import { Shield, FileText, Check, X, User, Stethoscope, Lock, Clock, KeyRound, Download } from "lucide-react";
import { toast } from "sonner";
import { useBion } from "@/lib/bion-store";
import { apiSaude } from "./paciente/api-saude";
import { useRecarregarEstado } from "./paciente/useRemarcacaoComMulta";
import { fmtTicketData } from "@/lib/bion-tipos";
import type { EstadoConsentimentoIaExame } from "@/lib/consentimento-ia-exame";
import { revogarConsentimentoIa } from "@/lib/bion-ia-cliente";
import { SecaoTermosUso } from "./SecaoTermosUso";
import { ConsentimentoMedicao } from "./ConsentimentoMedicao";
import { useAppNativo } from "@/lib/useAppNativo";

export function PrivacidadePaciente() {
  const { pacientePerfil, documentosVisiveis, consentimentosVisiveis, consultas, sessao, trocarSenha } =
    useBion();
  const [senhaAtual, setSenhaAtual] = useState("");
  const [novaSenha, setNovaSenha] = useState("");
  const [trocando, setTrocando] = useState(false);
  // Contagem vem da lista MedicamentoEmUso (ativos). Enquanto não carrega
  // (ou se falhar), cai no campo antigo do perfil.
  const [ativosLista, setAtivosLista] = useState<number | null>(null);
  useEffect(() => {
    if (sessao.role !== "paciente") return;
    let vivo = true;
    void apiSaude<{ medicamentos: { ativo: boolean }[] }>("/api/paciente/medicamentos", undefined, true).then((d) => {
      if (vivo && d?.medicamentos) setAtivosLista(d.medicamentos.filter((m) => m.ativo).length);
    });
    return () => {
      vivo = false;
    };
  }, [sessao.role]);
  const qtdMedicamentos = ativosLista ?? pacientePerfil.medicamentos.length;

  // Consentimento da leitura de laudo pela BION IA (LGPD art. 8º, § 5º).
  const recarregarEstado = useRecarregarEstado();
  const [consIa, setConsIa] = useState<{ estado: EstadoConsentimentoIaExame; em: string | null } | null>(null);
  const [consIaErro, setConsIaErro] = useState(false);
  const [consIaTentativas, setConsIaTentativas] = useState(0);
  const [revogando, setRevogando] = useState(false);
  useEffect(() => {
    if (sessao.role !== "paciente") return;
    let vivo = true;
    fetch("/api/paciente/consentimento-ia-exame")
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json();
      })
      .then((j: { estado: EstadoConsentimentoIaExame; em: string | null }) => {
        if (!vivo) return;
        setConsIa(j);
        setConsIaErro(false);
      })
      .catch(() => {
        if (vivo) setConsIaErro(true);
      });
    return () => {
      vivo = false;
    };
  }, [sessao.role, consIaTentativas]);
  const revogarConsIa = async () => {
    if (revogando) return;
    setRevogando(true);
    try {
      const r = await fetch("/api/paciente/consentimento-ia-exame", { method: "DELETE" });
      if (!r.ok) throw new Error(String(r.status));
      setConsIa((await r.json()) as { estado: EstadoConsentimentoIaExame; em: string | null });
      toast.success("Consentimento revogado. No próximo envio de laudo, a BION vai pedir sua autorização de novo.");
      void recarregarEstado();
    } catch {
      toast.error("Não foi possível revogar agora. Tente novamente.");
    } finally {
      setRevogando(false);
    }
  };

  // Consentimento GERAL da BION IA (DeepSeek, Singapura): separado dos Termos,
  // opcional e revogável aqui. Ativar é só pelo card da BION IA (caixa própria).
  const [iaGeral, setIaGeral] = useState<{ vigente: boolean; em: string | null } | null>(null);
  const [iaGeralErro, setIaGeralErro] = useState(false);
  const [revogandoIaGeral, setRevogandoIaGeral] = useState(false);
  useEffect(() => {
    if (sessao.role !== "paciente") return;
    let vivo = true;
    fetch("/api/paciente/consentimento-ia", { cache: "no-store" })
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json();
      })
      .then((j: { vigente: boolean; em: string | null }) => {
        if (vivo) setIaGeral({ vigente: j.vigente === true, em: j.em ?? null });
      })
      .catch(() => {
        if (vivo) setIaGeralErro(true);
      });
    return () => {
      vivo = false;
    };
  }, [sessao.role]);
  const revogarIaGeral = async () => {
    if (revogandoIaGeral) return;
    setRevogandoIaGeral(true);
    const ok = await revogarConsentimentoIa();
    setRevogandoIaGeral(false);
    if (ok) {
      setIaGeral({ vigente: false, em: new Date().toISOString() });
      toast.success("BION IA desativada. Nada mais será enviado à DeepSeek. O resto do app continua igual.");
    } else {
      toast.error("Não foi possível revogar agora. Tente novamente.");
    }
  };

  // Opt-in de marketing: desligar/religar com um clique (cada troca = nova linha).
  const [mkt, setMkt] = useState<{ ativo: boolean; em: string | null } | null>(null);
  const [mktErro, setMktErro] = useState(false);
  const [mktTentativas, setMktTentativas] = useState(0);
  const [salvandoMkt, setSalvandoMkt] = useState(false);
  useEffect(() => {
    if (sessao.role !== "paciente") return;
    let vivo = true;
    fetch("/api/paciente/marketing")
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json();
      })
      .then((j: { ativo: boolean; em: string | null }) => {
        if (!vivo) return;
        setMkt(j);
        setMktErro(false);
      })
      .catch(() => {
        if (vivo) setMktErro(true);
      });
    return () => {
      vivo = false;
    };
  }, [sessao.role, mktTentativas]);
  const alternarMkt = async () => {
    if (salvandoMkt || !mkt) return;
    const novo = !mkt.ativo;
    setSalvandoMkt(true);
    try {
      const r = await fetch("/api/paciente/marketing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ aceito: novo }),
      });
      if (!r.ok) throw new Error(String(r.status));
      setMkt((await r.json()) as { ativo: boolean; em: string | null });
      toast.success(novo ? "Pronto, você vai receber novidades e ofertas da BION." : "Pronto, você não vai mais receber novidades e ofertas.");
    } catch {
      toast.error("Não foi possível salvar agora. Tente novamente.");
    } finally {
      setSalvandoMkt(false);
    }
  };

  // A13: por pacienteId; o nome é só fallback para consultas legadas sem ID.
  const minhasConsultas = consultas.filter((c) =>
    sessao.id ? (c.pacienteId ? c.pacienteId === sessao.id : c.paciente === sessao.nome) : c.paciente === sessao.nome,
  );
  const medicosVinculados = Array.from(new Set(minhasConsultas.map((c) => c.medico)));

  const dadosColetados = [
    { rotulo: "Identificação", valor: `${pacientePerfil.nome} • CPF ${pacientePerfil.cpf}` },
    { rotulo: "Contato", valor: `${pacientePerfil.email} • ${pacientePerfil.telefone}` },
    { rotulo: "Perfil", valor: `${pacientePerfil.idade} anos • ${pacientePerfil.genero}` },
    { rotulo: "Convênio", valor: pacientePerfil.convenio },
    {
      rotulo: "Dados de saúde",
      // T10: singular de verdade — antes saía "1 alergias", "1 medicamentos".
      valor: `Tipo sanguíneo ${pacientePerfil.tipoSanguineo}, ${pacientePerfil.alergias.length} ${pacientePerfil.alergias.length === 1 ? "alergia" : "alergias"}, ${qtdMedicamentos} ${qtdMedicamentos === 1 ? "medicamento" : "medicamentos"} em uso`,
    },
    {
      rotulo: "Histórico clínico",
      valor: `${minhasConsultas.length} ${minhasConsultas.length === 1 ? "consulta" : "consultas"} e ${documentosVisiveis.length} ${documentosVisiveis.length === 1 ? "documento médico" : "documentos médicos"}`,
    },
  ];

  // B13: exportação/portabilidade dos próprios dados (LGPD art. 18, II e V).
  // O servidor monta o dossiê só da sessão (nunca de parâmetro) e registra
  // a exportação na auditoria; aqui só baixamos o JSON devolvido.
  const [exportando, setExportando] = useState(false);
  const noApp = useAppNativo();
  const exportarDados = async () => {
    if (exportando) return;
    // A WebView do app (Capacitor) não salva arquivo gerado na página (blob):
    // o clique "funcionava" e o toast dizia "exportados" sem arquivo nenhum.
    // No app, orienta a exportar pelo navegador (e nem registra a exportação).
    if (noApp) {
      toast.info("No app ainda não dá para salvar arquivos.", {
        description: "Abra o BION pelo navegador do celular ou do computador, entre na sua conta e toque em Baixar meus dados.",
      });
      return;
    }
    setExportando(true);
    try {
      const r = await fetch("/api/paciente/exportacao");
      if (!r.ok) throw new Error(String(r.status));
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "meus-dados-bion.json";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success("Seus dados foram exportados em JSON.");
    } catch {
      toast.error("Não foi possível exportar agora. Tente novamente.");
    } finally {
      setExportando(false);
    }
  };

  const submeterSenha = async () => {
    if (trocando) return;
    if (!senhaAtual || !novaSenha) {
      toast.error("Preencha a senha atual e a nova senha.");
      return;
    }
    if (novaSenha.length < 10 || novaSenha.length > 64 || !/[A-Za-z]/.test(novaSenha) || !/[0-9]/.test(novaSenha)) {
      toast.error("A nova senha deve ter entre 10 e 64 caracteres, com letras e números.");
      return;
    }
    setTrocando(true);
    const r = await trocarSenha(senhaAtual, novaSenha);
    setTrocando(false);
    if (r.ok) {
      toast.success("Senha alterada com sucesso.");
      setSenhaAtual("");
      setNovaSenha("");
    } else if (r.erro) {
      toast.error(r.erro);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div>
        <h1 className="text-3xl font-extrabold tracking-tight flex items-center gap-2">
          <Shield className="w-7 h-7 text-primary" /> Privacidade dos meus dados
        </h1>
        <p className="text-muted-foreground mt-1">
          Veja tudo o que o BION guarda sobre você, quem pode acessar e quais autorizações você já
          deu.
        </p>
      </div>

      {/* A página se chama "Termos e privacidade": os Termos vêm primeiro. */}
      <SecaoTermosUso />

      <section className="bg-card border rounded-3xl p-6 space-y-4">
        <h2 className="font-bold flex items-center gap-2">
          <User className="w-4 h-4 text-primary" /> Dados coletados
        </h2>
        <div className="grid sm:grid-cols-2 gap-3">
          {dadosColetados.map((d) => (
            <div key={d.rotulo} className="bg-muted/60 rounded-2xl p-4">
              <div className="text-xs uppercase tracking-widest font-bold text-muted-foreground">
                {d.rotulo}
              </div>
              <div className="text-sm font-semibold mt-1 break-words">{d.valor}</div>
            </div>
          ))}
        </div>
      </section>

      {sessao.role === "paciente" ? (
        <section className="bg-card border rounded-3xl p-6 space-y-3">
          <h2 className="font-bold flex items-center gap-2">
            <Download className="w-4 h-4 text-primary" /> Exportar meus dados
          </h2>
          <p className="text-sm text-muted-foreground">
            Baixe uma cópia dos seus dados em JSON (LGPD, art. 18): cadastro, medições, exames,
            consultas, documentos, mensagens, lembretes e consentimentos. A exportação fica
            registrada na auditoria da BION.
          </p>
          <button
            type="button"
            onClick={() => void exportarDados()}
            disabled={exportando}
            className="h-10 px-5 rounded-xl bg-primary text-primary-foreground text-sm font-bold shadow-md transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {exportando ? "Gerando..." : "Baixar meus dados (JSON)"}
          </button>
        </section>
      ) : null}

      <section className="bg-card border rounded-3xl p-6 space-y-4">
        <h2 className="font-bold flex items-center gap-2">
          <Stethoscope className="w-4 h-4 text-primary" /> Quem pode ver seus documentos
        </h2>
        <ul className="space-y-2 text-sm">
          <li className="flex gap-2 items-start">
            <Check className="w-4 h-4 text-emerald-500 dark:text-emerald-400 mt-0.5 shrink-0" />
            Você vê 100% das suas receitas, atestados e exames.
          </li>
          <li className="flex gap-2 items-start">
            <Check className="w-4 h-4 text-emerald-500 dark:text-emerald-400 mt-0.5 shrink-0" />
            O médico que atende você vê todo o seu histórico clínico na BION, inclusive o que foi feito com outros médicos: exames, evoluções, triagens e documentos. Assim ele não precisa pedir tudo de novo. Médicos sem consulta com você não veem nada.
          </li>
          <li className="flex gap-2 items-start">
            <X className="w-4 h-4 text-destructive mt-0.5 shrink-0" />
            A administração não tem acesso ao conteúdo clínico, apenas a dados de gestão.
          </li>
          <li className="flex gap-2 items-start">
            <Lock className="w-4 h-4 text-primary mt-0.5 shrink-0" />
            Todo download do prontuário exige sua autorização e fica registrado.
          </li>
        </ul>
        {medicosVinculados.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-2">
            {medicosVinculados.map((m) => (
              <span
                key={m}
                className="px-3 py-1.5 rounded-full bg-primary-soft text-primary text-xs font-bold"
              >
                {m}
              </span>
            ))}
          </div>
        )}
      </section>

      {sessao.role === "paciente" ? (
        <section className="bg-card border rounded-3xl p-6 space-y-3" aria-labelledby="titulo-mkt">
          <h2 id="titulo-mkt" className="font-bold flex items-center gap-2">
            <Shield className="w-4 h-4 text-primary" /> Novidades e ofertas
          </h2>
          <div className="flex items-center justify-between gap-4">
            <p className="text-sm text-muted-foreground">Receber novidades e ofertas da BION por e-mail, push e WhatsApp.</p>
            <button
              type="button"
              role="switch"
              aria-checked={!!mkt?.ativo}
              aria-labelledby="titulo-mkt"
              disabled={mkt === null || salvandoMkt}
              onClick={() => void alternarMkt()}
              className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition disabled:opacity-50 ${mkt?.ativo ? "bg-primary" : "bg-muted-foreground/30"}`}
            >
              <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition ${mkt?.ativo ? "translate-x-6" : "translate-x-1"}`} />
            </button>
          </div>
          <p className="text-xs text-muted-foreground" aria-live="polite">
            {mkt === null
              ? mktErro
                ? "Não foi possível carregar sua preferência agora. Verifique sua conexão e tente de novo."
                : "Carregando…"
              : mkt.ativo
                ? "Ativado. Você pode desligar quando quiser."
                : "Desativado. A BION não envia novidades nem ofertas para você."}
          </p>
          {mkt === null && mktErro ? (
            <button
              type="button"
              onClick={() => {
                setMktErro(false);
                setMktTentativas((t) => t + 1);
              }}
              className="min-h-11 px-4 rounded-full border-2 border-primary/40 text-primary text-sm font-bold"
            >
              Tentar de novo
            </button>
          ) : null}
        </section>
      ) : null}

      {sessao.role === "paciente" ? <ConsentimentoMedicao /> : null}

      {sessao.role === "paciente" ? (
        <section className="bg-card border rounded-3xl p-6 space-y-3" aria-labelledby="titulo-ia-geral">
          <h2 id="titulo-ia-geral" className="font-bold flex items-center gap-2">
            <Shield className="w-4 h-4 text-primary" /> BION IA (chat, triagem e laudos)
          </h2>
          <p className="text-sm text-muted-foreground">
            A BION IA é opcional. Quando ativada, o que você escreve, inclusive dados sobre a sua saúde, é enviado à
            DeepSeek, pela Alibaba Cloud, em Singapura. Sem ela, o app funciona normalmente.
          </p>
          <p className="text-sm" aria-live="polite">
            {iaGeral === null
              ? iaGeralErro
                ? "Não foi possível carregar o estado agora. Verifique sua conexão e tente de novo."
                : "Carregando…"
              : iaGeral.vigente
                ? `Ativada${iaGeral.em ? ` em ${fmtTicketData(iaGeral.em)} (horário de Brasília)` : ""}.`
                : "Desativada. Para ativar, abra a BION IA e marque a autorização."}
          </p>
          {iaGeral?.vigente ? (
            <button
              type="button"
              onClick={() => void revogarIaGeral()}
              disabled={revogandoIaGeral}
              className="min-h-11 px-4 rounded-full border-2 border-red-600/40 text-red-700 dark:text-red-300 text-sm font-bold disabled:opacity-50"
            >
              {revogandoIaGeral ? "Revogando…" : "Revogar e desativar a BION IA"}
            </button>
          ) : null}
          <p className="text-xs text-muted-foreground">
            Revogar não apaga o que já foi enviado. O que a DeepSeek já recebeu segue os termos da Alibaba Cloud. Envios
            anteriores à NVIDIA seguem os termos dela. A BION não guarda
            as conversas do chat. As triagens ficam no seu prontuário. Para pedir acesso ou exclusão, fale com o
            Encarregado pelo canal de privacidade do app.
          </p>
        </section>
      ) : null}

      {sessao.role === "paciente" ? (
        <section className="bg-card border rounded-3xl p-6 space-y-3" aria-labelledby="titulo-cons-ia">
          <h2 id="titulo-cons-ia" className="font-bold flex items-center gap-2">
            <Shield className="w-4 h-4 text-primary" /> Leitura de laudos pela BION IA
          </h2>
          <p className="text-sm text-muted-foreground">
            Quando você envia um laudo, o arquivo inteiro, com o seu nome e os dados impressos nele, vai para a
            DeepSeek (Alibaba Cloud, Singapura) para leitura, e ela pode guardá-lo conforme os termos dela. A BION pede sua autorização a cada envio.
          </p>
          <p className="text-sm" aria-live="polite">
            {consIa === null
              ? consIaErro
                ? "Não foi possível carregar o estado do seu consentimento agora. Verifique sua conexão e tente de novo."
                : "Carregando…"
              : consIa.estado === "ativo"
                ? `Autorizado no último envio${consIa.em ? ` (${fmtTicketData(consIa.em)}, horário de Brasília)` : ""}.`
                : consIa.estado === "revogado"
                  ? `Revogado${consIa.em ? ` em ${fmtTicketData(consIa.em)} (horário de Brasília)` : ""}. O próximo envio vai pedir sua autorização.`
                  : "Você ainda não autorizou nenhum envio."}
          </p>
          {consIa === null && consIaErro ? (
            <button
              type="button"
              onClick={() => {
                setConsIaErro(false);
                setConsIaTentativas((t) => t + 1);
              }}
              className="min-h-11 px-4 rounded-full border-2 border-primary/40 text-primary text-sm font-bold"
            >
              Tentar de novo
            </button>
          ) : null}
          {consIa?.estado === "ativo" ? (
            <button
              type="button"
              onClick={() => void revogarConsIa()}
              disabled={revogando}
              className="min-h-11 px-4 rounded-full border-2 border-red-600/40 text-red-700 dark:text-red-300 text-sm font-bold disabled:opacity-50"
            >
              {revogando ? "Revogando…" : "Revogar consentimento"}
            </button>
          ) : null}
          <p className="text-xs text-muted-foreground">
            Revogar não apaga os resultados que já foram importados. Arquivos já lidos pela DeepSeek seguem os termos da
            Alibaba Cloud. Leituras anteriores feitas pela NVIDIA seguem os termos dela.
          </p>
        </section>
      ) : null}

      <section className="bg-card border rounded-3xl p-6 space-y-4">
        <h2 className="font-bold flex items-center gap-2">
          <FileText className="w-4 h-4 text-primary" /> Consentimentos registrados
        </h2>
        {consentimentosVisiveis.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Você ainda não autorizou nenhum download do prontuário. Quando isso acontecer, o
            registro aparece aqui.
          </p>
        ) : (
          <div className="space-y-2">
            {consentimentosVisiveis.map((c) => (
              <div
                key={c.id}
                className="flex items-center gap-3 bg-muted/60 rounded-2xl p-4 flex-wrap"
              >
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                    c.aceito
                      ? "bg-accent-soft text-emerald-800 dark:text-emerald-200"
                      : "bg-destructive/10 text-destructive"
                  }`}
                >
                  {c.aceito ? <Check className="w-4 h-4" /> : <X className="w-4 h-4" />}
                </div>
                <div className="flex-1 min-w-[180px]">
                  <div className="text-sm font-bold">{c.finalidade}</div>
                  <div className="text-xs text-muted-foreground flex items-center gap-1.5 mt-0.5">
                    <Clock className="w-3 h-3" /> {c.quando} • {c.quem} ({c.perfil}) •{" "}
                    {c.documentos} documentos
                  </div>
                </div>
                <span
                  className={`text-xs font-black uppercase tracking-widest ${
                    c.aceito ? "text-emerald-700 dark:text-emerald-200" : "text-destructive"
                  }`}
                >
                  {c.aceito ? "Autorizado" : "Recusado"}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="bg-card border rounded-3xl p-6 space-y-4">
        <h2 className="font-bold flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-primary" /> Segurança da conta
        </h2>
        <p className="text-sm text-muted-foreground">
          Troque sua senha periodicamente. Ao confirmar, outras sessões abertas com esta conta são
          encerradas automaticamente.
        </p>
        <div className="grid sm:grid-cols-2 gap-3">
          <input
            type="password"
            value={senhaAtual}
            onChange={(e) => setSenhaAtual(e.target.value)}
            autoComplete="current-password"
            placeholder="Senha atual"
            aria-label="Senha atual"
            className="h-11 rounded-xl border border-border bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-primary/40"
          />
          <input
            type="password"
            value={novaSenha}
            onChange={(e) => setNovaSenha(e.target.value)}
            autoComplete="new-password"
            placeholder="Nova senha (10 a 64 caracteres)"
            aria-label="Nova senha (10 a 64 caracteres)"
            className="h-11 rounded-xl border border-border bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-primary/40"
          />
        </div>
        <button
          type="button"
          onClick={() => void submeterSenha()}
          disabled={trocando}
          className="h-10 px-5 rounded-xl bg-primary text-primary-foreground text-sm font-bold shadow-md transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {trocando ? "Salvando..." : "Alterar senha"}
        </button>
      </section>
    </div>
  );
}
