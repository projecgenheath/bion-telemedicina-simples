"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Building2, Plus } from "lucide-react";
import { toast } from "sonner";
import { formatarCnpj, mascararCnpjDigitacao } from "@/lib/cnpj";
import { validarCadastroClinica, type ModoCobrancaClinica } from "@/lib/clinicas-validacao";
import { TelaModulo } from "../ui/TelaModulo";
import { CampoBusca } from "../ui/CampoBusca";
import { TabelaAdmin, type ColunaAdmin } from "../ui/TabelaAdmin";
import { ChipEstado } from "../ui/ChipEstado";
import { EstadoErro, EstadoVazio } from "../ui/Estados";
import { SheetAdmin } from "../ui/SheetAdmin";
import { Campo, CredenciaisCard, propsCampo } from "../ui/Formulario";

type ClinicaItem = {
  id: string;
  nome: string;
  cnpj: string;
  emailContato: string | null;
  telefoneContato: string | null;
  status: string;
  modoCobranca: string;
  stripeAccountId: string | null;
  stripeOnboardingCompleto: boolean;
  criadoEm: string;
  contagem: {
    usuarios: number;
    medicos: number;
    consultas: number;
  };
  gestores: {
    id: string;
    nome: string;
    email: string;
    papel: string;
    status: string;
  }[];
};

type CredenciaisCriadas = {
  clinicaNome: string;
  email: string;
  senhaTemporaria: string;
};

export function ClinicasModulo() {
  const [clinicas, setClinicas] = useState<ClinicaItem[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [sheetAberto, setSheetAberto] = useState(false);

  // Formulário de cadastro
  const [nome, setNome] = useState("");
  const [cnpj, setCnpj] = useState("");
  const [modoCobranca, setModoCobranca] = useState<ModoCobrancaClinica>("externa");
  const [emailContato, setEmailContato] = useState("");
  const [telefoneContato, setTelefoneContato] = useState("");
  const [gestorNome, setGestorNome] = useState("");
  const [gestorEmail, setGestorEmail] = useState("");
  const [erroCampo, setErroCampo] = useState<{ campo?: string; mensagem: string } | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [credenciais, setCredenciais] = useState<CredenciaisCriadas | null>(null);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      const res = await fetch("/api/admin/clinicas", { cache: "no-store" });
      const data = (await res.json().catch(() => ({}))) as { clinicas?: ClinicaItem[]; erro?: string };
      if (!res.ok) {
        setErro(data.erro ?? "Não foi possível carregar as clínicas.");
        return;
      }
      setClinicas(data.clinicas ?? []);
    } catch {
      setErro("Falha de conexão ao carregar as clínicas.");
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const filtradas = useMemo(() => {
    const q = busca.trim().toLowerCase();
    if (!q) return clinicas;
    const digitos = q.replace(/\D/g, "");
    return clinicas.filter(
      (c) =>
        c.nome.toLowerCase().includes(q) ||
        (digitos.length > 0 && c.cnpj.includes(digitos)) ||
        c.gestores.some((g) => g.nome.toLowerCase().includes(q) || g.email.toLowerCase().includes(q)),
    );
  }, [clinicas, busca]);

  const sujo = Boolean(nome || cnpj || emailContato || telefoneContato || gestorNome || gestorEmail);

  const limparFormulario = () => {
    setNome("");
    setCnpj("");
    setModoCobranca("externa");
    setEmailContato("");
    setTelefoneContato("");
    setGestorNome("");
    setGestorEmail("");
    setErroCampo(null);
  };

  const abrirCadastro = () => {
    limparFormulario();
    setCredenciais(null);
    setSheetAberto(true);
  };

  const fecharCadastro = () => {
    setSheetAberto(false);
    setCredenciais(null);
    setErroCampo(null);
  };

  const submeter = async () => {
    if (enviando) return;
    setErroCampo(null);
    const validado = validarCadastroClinica({
      nome,
      cnpj,
      modoCobranca,
      emailContato,
      telefoneContato,
      gestorNome,
      gestorEmail,
    });
    if (!validado.ok) {
      setErroCampo({ campo: validado.campo, mensagem: validado.erro });
      return;
    }

    setEnviando(true);
    try {
      const res = await fetch("/api/admin/clinicas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(validado.dados),
      });
      const data = (await res.json().catch(() => ({}))) as {
        clinica?: ClinicaItem;
        credenciais?: { email: string; senhaTemporaria: string };
        erro?: string;
        campo?: string;
      };
      if (!res.ok) {
        setErroCampo({ campo: data.campo, mensagem: data.erro ?? "Não foi possível cadastrar a clínica." });
        return;
      }
      if (data.clinica) {
        setClinicas((prev) => [data.clinica!, ...prev]);
      }
      if (data.credenciais) {
        setCredenciais({
          clinicaNome: validado.dados.nome,
          email: data.credenciais.email,
          senhaTemporaria: data.credenciais.senhaTemporaria,
        });
      }
      limparFormulario();
      toast.success("Clínica cadastrada com sucesso.");
    } catch {
      setErroCampo({ mensagem: "Falha de conexão ao cadastrar a clínica." });
    } finally {
      setEnviando(false);
    }
  };

  const colunas: ColunaAdmin<ClinicaItem>[] = [
    {
      id: "nome",
      titulo: "Clínica",
      render: (c) => (
        <div className="min-w-0">
          <p className="font-semibold truncate">{c.nome}</p>
          <p className="text-xs ba-texto-2 tabular-nums">{formatarCnpj(c.cnpj)}</p>
        </div>
      ),
    },
    {
      id: "gestor",
      titulo: "Gestor",
      render: (c) => {
        const g = c.gestores[0];
        if (!g) return <span className="ba-texto-2 text-xs">—</span>;
        return (
          <div className="min-w-0">
            <p className="text-sm truncate">{g.nome}</p>
            <p className="text-xs ba-texto-2 truncate">{g.email}</p>
          </div>
        );
      },
    },
    {
      id: "cobranca",
      titulo: "Cobrança",
      render: (c) => (
        <ChipEstado tom={c.modoCobranca === "stripe" ? "sinal" : "neutro"}>
          {c.modoCobranca === "stripe" ? "Stripe no app" : "Fora do app"}
        </ChipEstado>
      ),
    },
    {
      id: "status",
      titulo: "Situação",
      render: (c) => (
        <ChipEstado tom={c.status === "ativa" ? "ok" : "critico"}>
          {c.status === "ativa" ? "Ativa" : "Suspensa"}
        </ChipEstado>
      ),
    },
    {
      id: "usuarios",
      titulo: "Usuários",
      tipo: "num",
      render: (c) => <span className="tabular-nums">{c.contagem.usuarios}</span>,
    },
    {
      id: "medicos",
      titulo: "Médicos",
      tipo: "num",
      render: (c) => <span className="tabular-nums">{c.contagem.medicos}</span>,
    },
  ];

  return (
    <TelaModulo
      titulo="Clínicas"
      icone={Building2}
      subtitulo={`${clinicas.length} ${clinicas.length === 1 ? "clínica parceira" : "clínicas parceiras"}`}
      onAtualizar={() => void carregar()}
      atualizando={carregando}
      erroAtualizar={erro}
      onTentarDeNovo={() => void carregar()}
      acoes={
        <button
          type="button"
          onClick={abrirCadastro}
          className="ba-botao ba-botao-primario"
          aria-label="Nova clínica"
        >
          <Plus className="w-4 h-4" aria-hidden /> <span className="hidden sm:inline">Nova clínica</span>
        </button>
      }
      ferramentas={
        <CampoBusca
          valor={busca}
          onChange={setBusca}
          dica="Buscar por nome da clínica, CNPJ ou gestor"
          rotulo="Buscar clínicas"
        />
      }
    >
      <div className="ba-animar space-y-4">
        {erro && clinicas.length === 0 ? (
          <EstadoErro mensagem={erro} onTentar={() => void carregar()} />
        ) : filtradas.length === 0 && !carregando ? (
          <EstadoVazio
            icone={Building2}
            titulo={busca ? "Nenhuma clínica encontrada" : "Nenhuma clínica cadastrada"}
            texto={
              busca
                ? "Tente buscar por outro nome, CNPJ ou e-mail do gestor."
                : "Cadastre a primeira clínica parceira para gerar o acesso do gestor."
            }
            acao={
              !busca ? (
                <button type="button" onClick={abrirCadastro} className="ba-botao ba-botao-primario">
                  <Plus className="w-4 h-4" aria-hidden /> Cadastrar clínica
                </button>
              ) : undefined
            }
          />
        ) : (
          <TabelaAdmin
            rotulo="Clínicas parceiras"
            colunas={colunas}
            linhas={filtradas}
            chave={(c) => c.id}
          />
        )}
      </div>

      <SheetAdmin
        aberto={sheetAberto}
        onFechar={fecharCadastro}
        titulo={credenciais ? "Acesso criado" : "Nova clínica parceira"}
        descricao={
          credenciais
            ? "Repasse as credenciais temporárias ao gestor. A troca de senha é obrigatória no primeiro acesso."
            : "Cria a clínica e a conta inicial do gestor (papel CLINICA)."
        }
        alteracoesPendentes={!credenciais && sujo}
        rodape={
          credenciais ? (
            <button type="button" onClick={fecharCadastro} className="ba-botao ba-botao-primario w-full">
              Concluir
            </button>
          ) : (
            <div className="flex items-center justify-end gap-2">
              <button type="button" onClick={fecharCadastro} className="ba-botao">
                Cancelar
              </button>
              <button
                type="button"
                disabled={enviando}
                onClick={() => void submeter()}
                className="ba-botao ba-botao-primario"
              >
                {enviando ? "Cadastrando…" : "Cadastrar clínica"}
              </button>
            </div>
          )
        }
      >
        {credenciais ? (
          <div className="space-y-4">
            <CredenciaisCard
              email={credenciais.email}
              senha={credenciais.senhaTemporaria}
              quem={`Gestor · ${credenciais.clinicaNome}`}
            />
          </div>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void submeter();
            }}
          >
            {erroCampo && !erroCampo.campo ? (
              <div className="ba-aviso" data-tom="critico" role="alert">
                <p>{erroCampo.mensagem}</p>
              </div>
            ) : null}

            <Campo
              id="clinica-nome"
              rotulo="Nome da clínica"
              erro={erroCampo?.campo === "nome" ? erroCampo.mensagem : undefined}
            >
              <input
                {...propsCampo("clinica-nome", erroCampo?.campo === "nome" ? erroCampo.mensagem : undefined)}
                type="text"
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                placeholder="Ex.: Clínica Saúde Integrada"
                className="ba-entrada w-full"
                required
              />
            </Campo>

            <Campo
              id="clinica-cnpj"
              rotulo="CNPJ"
              erro={erroCampo?.campo === "cnpj" ? erroCampo.mensagem : undefined}
            >
              <input
                {...propsCampo("clinica-cnpj", erroCampo?.campo === "cnpj" ? erroCampo.mensagem : undefined)}
                type="text"
                inputMode="numeric"
                value={cnpj}
                onChange={(e) => setCnpj(mascararCnpjDigitacao(e.target.value))}
                placeholder="00.000.000/0000-00"
                className="ba-entrada w-full tabular-nums"
                required
              />
            </Campo>

            <Campo
              id="clinica-cobranca"
              rotulo="Modo de cobrança do paciente"
              dica="Pode ser ajustado depois. Na cobrança fora do app, a recepção confirma o pagamento antes da sala."
              erro={erroCampo?.campo === "modoCobranca" ? erroCampo.mensagem : undefined}
            >
              <select
                {...propsCampo("clinica-cobranca", erroCampo?.campo === "modoCobranca" ? erroCampo.mensagem : undefined, true)}
                value={modoCobranca}
                onChange={(e) => setModoCobranca(e.target.value as ModoCobrancaClinica)}
                className="ba-entrada w-full"
              >
                <option value="externa">Cobrança fora do app (recepção confirma)</option>
                <option value="stripe">Stripe Connect direto na conta da clínica</option>
              </select>
            </Campo>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Campo
                id="clinica-email-contato"
                rotulo="E-mail de contato (opcional)"
                erro={erroCampo?.campo === "emailContato" ? erroCampo.mensagem : undefined}
              >
                <input
                  {...propsCampo("clinica-email-contato", erroCampo?.campo === "emailContato" ? erroCampo.mensagem : undefined)}
                  type="email"
                  value={emailContato}
                  onChange={(e) => setEmailContato(e.target.value)}
                  placeholder="contato@clinica.com.br"
                  className="ba-entrada w-full"
                />
              </Campo>
              <Campo
                id="clinica-telefone-contato"
                rotulo="Telefone de contato (opcional)"
                erro={erroCampo?.campo === "telefoneContato" ? erroCampo.mensagem : undefined}
              >
                <input
                  {...propsCampo("clinica-telefone-contato", erroCampo?.campo === "telefoneContato" ? erroCampo.mensagem : undefined)}
                  type="tel"
                  value={telefoneContato}
                  onChange={(e) => setTelefoneContato(e.target.value)}
                  placeholder="(62) 99999-9999"
                  className="ba-entrada w-full"
                />
              </Campo>
            </div>

            <hr className="border-border/60" />

            <Campo
              id="clinica-gestor-nome"
              rotulo="Nome do gestor inicial"
              erro={erroCampo?.campo === "gestorNome" ? erroCampo.mensagem : undefined}
            >
              <input
                {...propsCampo("clinica-gestor-nome", erroCampo?.campo === "gestorNome" ? erroCampo.mensagem : undefined)}
                type="text"
                value={gestorNome}
                onChange={(e) => setGestorNome(e.target.value)}
                placeholder="Nome completo do responsável"
                className="ba-entrada w-full"
                required
              />
            </Campo>

            <Campo
              id="clinica-gestor-email"
              rotulo="E-mail de login do gestor"
              dica="Uma senha temporária aleatória será gerada e exibida uma única vez."
              erro={erroCampo?.campo === "gestorEmail" ? erroCampo.mensagem : undefined}
            >
              <input
                {...propsCampo("clinica-gestor-email", erroCampo?.campo === "gestorEmail" ? erroCampo.mensagem : undefined, true)}
                type="email"
                value={gestorEmail}
                onChange={(e) => setGestorEmail(e.target.value)}
                placeholder="gestor@clinica.com.br"
                className="ba-entrada w-full"
                required
              />
            </Campo>
          </form>
        )}
      </SheetAdmin>
    </TelaModulo>
  );
}
