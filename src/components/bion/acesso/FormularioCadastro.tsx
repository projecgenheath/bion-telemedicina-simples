"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { MailCheck, Stethoscope } from "lucide-react";
import { toast } from "sonner";
import { useBion, type RotaCadastro } from "@/lib/bion-store";
import { aceiteTermosPayload, ERRO_ACEITE_TERMOS } from "@/lib/aceite-termos";
import { destinoDepoisDeEntrar } from "@/lib/agendar-publico";
import { validarSenhaForte } from "@/lib/senha-forte";
import { capturarOrigem, lerOrigem, origemParaCorpo } from "@/lib/aquisicao/atribuicao";
import { consentimentoMarketingAtivo, VERSAO_CONSENTIMENTO } from "@/lib/aquisicao/consentimento";
import { dispararMeta, idEventoMeta } from "@/lib/aquisicao/meta-cliente";
import { dispararGoogle } from "@/lib/aquisicao/google-cliente";
import {
  ESPECIALIDADE_OUTRA,
  IDADE_MINIMA_MEDICO,
  IDADE_MINIMA_PACIENTE,
  validarCnpjObrigatorio,
  validarCpfObrigatorio,
  validarCrm,
  validarEmail,
  validarEndereco,
  validarEspecialidade,
  validarGenero,
  validarNascimentoObrigatorio,
  validarNome,
  validarRqe,
  validarTelefoneObrigatorio,
} from "@/lib/cadastro/regras";
import { entrarComGoogle, useGoogleDisponivel, type PerfilCadastro } from "@/lib/cadastro/google";
import {
  AceiteCadastro,
  AvisoErro,
  BotaoGoogle,
  BotaoPrincipal,
  Campo,
  Etapas,
  Etiqueta,
  MolduraAcesso,
  propsCampo,
} from "./ui";
import { PassoConta, PassoEndereco, PassoPessoal, PassoProfissional, type Erros } from "./passos";
import { useRascunho } from "./useRascunho";

const FORM_INICIAL = {
  nome: "",
  email: "",
  senha: "",
  confirma: "",
  cpf: "",
  cnpj: "",
  dataNascimento: "",
  genero: "",
  telefone: "",
  cep: "",
  logradouro: "",
  numero: "",
  complemento: "",
  bairro: "",
  cidade: "",
  uf: "",
  alergias: "",
  crmNumero: "",
  crmUf: "",
  especialidade: "",
  especialidadeOutra: "",
  rqe: "",
  aceitou: false,
  marketing: false,
};
type Form = typeof FORM_INICIAL;

const ETAPAS: Record<PerfilCadastro, string[]> = {
  paciente: ["Sua conta", "Dados pessoais", "Endereço", "Saúde e termos"],
  medico: ["Sua conta", "Dados pessoais", "Registro profissional", "Contrato e envio"],
};

const TITULOS: Record<PerfilCadastro, ReactNode[]> = {
  paciente: [
    <>Crie sua <b>conta</b></>,
    <>Seus <b>dados</b></>,
    <>Onde você <b>mora</b></>,
    <>Quase <b>pronto</b></>,
  ],
  medico: [
    <>Atenda na <b>BION</b></>,
    <>Seus <b>dados</b></>,
    <>Registro <b>profissional</b></>,
    <>Contrato e <b>envio</b></>,
  ],
};

const SUBTITULOS: Record<PerfilCadastro, string[]> = {
  paciente: [
    "Cadastro gratuito. Consultas por vídeo com médicos de verdade, 24 horas.",
    "Necessários para a receita, o atestado e o seu prontuário.",
    "O endereço entra nas suas receitas e no seu cadastro médico.",
    "Conte o que o médico precisa saber e aceite os termos.",
  ],
  medico: [
    "Crie sua conta de médico. A equipe BION confere seu CRM antes de liberar a agenda.",
    "Dados pessoais do titular do CRM. Ficam privados: pacientes não veem.",
    "Conferimos o CRM no portal do CFM antes de aprovar o seu perfil.",
    "Revise e aceite o contrato de intermediação para enviar.",
  ],
};

/** Em qual etapa fica cada campo que o servidor pode recusar. */
const ETAPA_DO_CAMPO: Record<string, number> = {
  nome: 0, email: 0, senha: 0, confirma: 0,
  cpf: 1, cnpj: 1, dataNascimento: 1, genero: 1, telefone: 1,
  cep: 2, logradouro: 2, numero: 2, complemento: 2, bairro: 2, cidade: 2, uf: 2,
  crmNumero: 2, crmUf: 2, especialidade: 2, especialidadeOutra: 2, rqe: 2,
  alergias: 3, aceiteTermos: 3,
};

function errosDaEtapa(perfil: PerfilCadastro, etapa: number, f: Form, google: boolean, docMedico: "cpf" | "cnpj"): Erros {
  const e: Erros = {};
  const pega = (r: { ok: boolean; erro?: string; campo?: string }, campo: string) => {
    if (!r.ok && !e[campo]) e[campo] = r.erro;
  };
  if (etapa === 0) {
    pega(validarNome(f.nome), "nome");
    if (!google) {
      pega(validarEmail(f.email), "email");
      const s = validarSenhaForte(f.senha);
      if (s) e.senha = s;
      else if (f.senha !== f.confirma) e.confirma = "As senhas não coincidem.";
    }
  } else if (etapa === 1) {
    if (perfil === "medico" && docMedico === "cnpj") pega(validarCnpjObrigatorio(f.cnpj), "cnpj");
    else pega(validarCpfObrigatorio(f.cpf), "cpf");
    pega(
      validarNascimentoObrigatorio(f.dataNascimento, perfil === "medico" ? IDADE_MINIMA_MEDICO : IDADE_MINIMA_PACIENTE),
      "dataNascimento",
    );
    pega(validarGenero(f.genero), "genero");
    pega(validarTelefoneObrigatorio(f.telefone), "telefone");
  } else if (etapa === 2 && perfil === "paciente") {
    const r = validarEndereco(f);
    if (!r.ok) e[r.campo ?? "cep"] = r.erro;
  } else if (etapa === 2 && perfil === "medico") {
    const c = validarCrm(f.crmNumero, f.crmUf);
    if (!c.ok) e[c.campo ?? "crmNumero"] = c.erro;
    const es = validarEspecialidade(f.especialidade, f.especialidadeOutra);
    if (!es.ok) e[es.campo ?? "especialidade"] = es.erro;
    pega(validarRqe(f.rqe), "rqe");
  } else if (etapa === 3) {
    if (!f.aceitou) e.aceiteTermos = ERRO_ACEITE_TERMOS;
  }
  return e;
}

export function FormularioCadastro({
  perfil,
  voltar = null,
  onSair,
  google = null,
}: {
  perfil: PerfilCadastro;
  voltar?: string | null;
  /** Volta para a tela de login (primeira etapa). */
  onSair: () => void;
  /** Fim do cadastro de quem entrou com Google: nome/e-mail do login. */
  google?: { nome: string; email: string } | null;
}) {
  const router = useRouter();
  const { cadastrar } = useBion();
  const googleDisponivel = useGoogleDisponivel();
  // Lead: abriu o cadastro de paciente (só vira evento se o pixel/tag estiver
  // ativo, ou seja, depois do consentimento).
  useEffect(() => {
    if (perfil === "paciente" && !google) {
      dispararMeta("Lead", { content_name: "Cadastro de paciente" });
      dispararGoogle("generate_lead", { content_name: "cadastro" });
    }
  }, [perfil, google]);
  const semGuardar: (keyof Form)[] = ["senha", "confirma"];
  const { valor: f, setValor, etapa, setEtapa, limpar } = useRascunho<Form>(
    `bion-cadastro-${perfil}${google ? "-google" : ""}`,
    google ? { ...FORM_INICIAL, nome: google.nome, email: google.email } : FORM_INICIAL,
    semGuardar,
  );
  const [erros, setErros] = useState<Erros>({});
  // Médico escolhe o documento: CPF (padrão, pessoa física) ou CNPJ (pessoa jurídica).
  const [docMedico, setDocMedico] = useState<"cpf" | "cnpj">("cpf");
  const mudarDocMedico = (v: "cpf" | "cnpj") => {
    setDocMedico(v);
    setErros((e) => ({ ...e, cpf: undefined, cnpj: undefined }));
  };
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [abrindoGoogle, setAbrindoGoogle] = useState(false);
  const [confirmarEmail, setConfirmarEmail] = useState<string | null>(null);
  const [cepBuscando, setCepBuscando] = useState(false);
  const [esperandoCep, setEsperandoCep] = useState(false);
  const cepBuscandoRef = useRef(false);
  const seguirDepoisDoCep = useRef(false);
  const etapaDoToque = useRef(0);
  const ultimoAvanco = useRef(0);
  const total = ETAPAS[perfil].length;
  const marcarCep = useCallback((v: boolean) => {
    cepBuscandoRef.current = v;
    setCepBuscando(v);
  }, []);

  const mudar = <K extends keyof Form>(campo: K, v: Form[K]) => {
    setValor((atual) => ({ ...atual, [campo]: v }));
    setErros((e) => (e[campo as string] ? { ...e, [campo as string]: undefined } : e));
  };
  // E-mail do Google não muda, mesmo que o rascunho tenha outro.
  const form: Form = google ? { ...f, email: google.email } : f;

  const irPara = (n: number) => {
    setEtapa(n);
    setErroGeral(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const enviar = async () => {
    setEnviando(true);
    setErroGeral(null);
    // Medição de anúncios: só com consentimento e só no cadastro de paciente.
    // O servidor valida tudo de novo; sem consentimento, nada é enviado.
    let metaEventId: string | null = null;
    const medir = perfil === "paciente" && !google && consentimentoMarketingAtivo();
    if (medir) {
      capturarOrigem(window.location.href, document.referrer);
      metaEventId = idEventoMeta("cadastro");
    }
    const corpo: Record<string, unknown> = {
      nome: form.nome,
      dataNascimento: form.dataNascimento,
      genero: form.genero,
      telefone: form.telefone,
      aceiteTermos: aceiteTermosPayload(perfil === "medico" ? "MEDICO" : "PACIENTE", form.marketing),
      ...(medir
        ? {
            origem: origemParaCorpo(lerOrigem()),
            consentimentoMarketing: true,
            consentimentoVersao: VERSAO_CONSENTIMENTO,
            metaEventId,
          }
        : {}),
    };
    if (perfil === "medico") {
      if (docMedico === "cnpj") corpo.cnpj = form.cnpj;
      else corpo.cpf = form.cpf;
    } else corpo.cpf = form.cpf;
    if (!google) {
      corpo.email = form.email;
      corpo.senha = form.senha;
    } else {
      corpo.perfil = perfil === "medico" ? "MEDICO" : "PACIENTE";
    }
    if (perfil === "paciente") {
      corpo.endereco = {
        cep: form.cep,
        logradouro: form.logradouro,
        numero: form.numero,
        complemento: form.complemento,
        bairro: form.bairro,
        cidade: form.cidade,
        uf: form.uf,
      };
      corpo.alergias = form.alergias;
    } else {
      corpo.crmNumero = form.crmNumero;
      corpo.crmUf = form.crmUf;
      corpo.especialidade = form.especialidade;
      corpo.especialidadeOutra = form.especialidadeOutra;
      corpo.rqe = form.rqe;
    }
    const rota: RotaCadastro = google
      ? "/api/auth/completar-cadastro"
      : perfil === "medico"
        ? "/api/auth/registro-medico"
        : "/api/auth/registro";
    try {
      const r = await cadastrar(rota, corpo);
      if (r.ok) {
        limpar();
        if (medir && metaEventId) {
          dispararMeta("CompleteRegistration", { content_name: "Cadastro de paciente" }, metaEventId);
          // Mesmo momento, mesmo id: o Google recebe `sign_up` e, no Enhanced
          // Conversions, e-mail e telefone já em SHA-256 (nunca em claro).
          dispararGoogle("sign_up", { content_name: "cadastro" }, {
            eventId: metaEventId,
            usuario: { email: form.email, telefone: form.telefone },
          });
        }
        toast.success(
          perfil === "medico"
            ? "Cadastro enviado! Vamos conferir seu CRM e liberar seu perfil."
            : "Conta criada! Bem-vindo(a) à BION.",
        );
        router.replace(destinoDepoisDeEntrar(r.role, voltar));
        return;
      }
      if (r.precisaConfirmarEmail) {
        limpar();
        setConfirmarEmail(form.email);
        return;
      }
      if (r.campo && r.campo in ETAPA_DO_CAMPO) {
        setErros({ [r.campo]: r.erro });
        irPara(ETAPA_DO_CAMPO[r.campo]);
      } else {
        setErroGeral(r.erro ?? "Não foi possível concluir o cadastro.");
      }
    } finally {
      setEnviando(false);
    }
  };

  const seguirEtapa = () => {
    const e = errosDaEtapa(perfil, etapa, form, !!google, docMedico);
    if (Object.values(e).some(Boolean)) {
      setErros(e);
      setEsperandoCep(false);
      setTimeout(() => document.querySelector<HTMLElement>('.bac-raiz [aria-invalid="true"]')?.focus(), 30);
      return;
    }
    setErros({});
    setEsperandoCep(false);
    if (etapa < total - 1) irPara(etapa + 1);
    else void enviar();
  };

  const continuarDepoisDoCep = useRef(seguirEtapa);
  continuarDepoisDoCep.current = () => {
    if (!seguirDepoisDoCep.current) return;
    seguirDepoisDoCep.current = false;
    if (etapaDoToque.current !== etapa) {
      setEsperandoCep(false);
      return;
    }
    seguirEtapa();
  };

  useEffect(() => {
    if (!cepBuscando) continuarDepoisDoCep.current();
  }, [cepBuscando]);

  const avancar = (ev: FormEvent) => {
    ev.preventDefault();
    if (enviando || esperandoCep) return;
    const agora = Date.now();
    if (agora - ultimoAvanco.current < 450) return;
    ultimoAvanco.current = agora;
    if (cepBuscandoRef.current && perfil === "paciente" && etapa === 2) {
      seguirDepoisDoCep.current = true;
      etapaDoToque.current = etapa;
      setEsperandoCep(true);
      return;
    }
    seguirEtapa();
  };

  const comGoogle = async () => {
    setAbrindoGoogle(true);
    const r = await entrarComGoogle(perfil, voltar);
    if (!r.ok) {
      setAbrindoGoogle(false);
      setErroGeral(r.erro ?? "Não foi possível abrir o Google.");
    }
  };

  if (confirmarEmail) {
    return (
      <MolduraAcesso onVoltar={onSair} rotuloVoltar="Voltar para o login">
        <div className="mt-6 space-y-5">
          <div className="bac-escolha bac-escolha-azul" style={{ minHeight: "11rem" }}>
            <MailCheck className="h-8 w-8" aria-hidden />
            <div className="space-y-1">
              <p className="bac-escolha-titulo">Confirme seu e-mail</p>
              <p className="bac-escolha-texto">
                Enviamos um link para <strong>{confirmarEmail}</strong>. Toque nele para ativar a conta e entrar.
              </p>
            </div>
          </div>
          <p className="bac-sub">Não chegou? Confira a caixa de spam ou promoções.</p>
          <BotaoPrincipal type="button" onClick={onSair}>
            Ir para o login
          </BotaoPrincipal>
        </div>
      </MolduraAcesso>
    );
  }

  return (
    <MolduraAcesso
      onVoltar={etapa > 0 ? () => irPara(etapa - 1) : onSair}
      rotuloVoltar={etapa > 0 ? "Voltar para a etapa anterior" : "Voltar para o login"}
    >
      <form onSubmit={avancar} noValidate className="mt-2 flex flex-1 flex-col gap-5">
        <div className="space-y-3">
          <Etiqueta>{perfil === "medico" ? "Cadastro de médico" : "Cadastro de paciente"}</Etiqueta>
          <h1 className="bac-titulo">{TITULOS[perfil][etapa]}</h1>
          <p className="bac-sub">{SUBTITULOS[perfil][etapa]}</p>
        </div>
        <Etapas atual={etapa} total={total} nomes={ETAPAS[perfil]} />

        {etapa === 0 && !google && googleDisponivel && (
          <div className="space-y-4">
            <BotaoGoogle onClick={comGoogle} carregando={abrindoGoogle} texto="Cadastrar com Google" />
            <p className="bac-ou">ou com e-mail</p>
          </div>
        )}

        <div className="bac-cartao">
          {etapa === 0 && <PassoConta form={form} mudar={mudar} erros={erros} emailFixo={!!google} />}
          {etapa === 1 && (
            <PassoPessoal
              form={form}
              mudar={mudar}
              erros={erros}
              documento={perfil === "medico" ? docMedico : "cpf"}
              onDocumento={perfil === "medico" ? mudarDocMedico : undefined}
            />
          )}
          {etapa === 2 && perfil === "paciente" && (
            <PassoEndereco form={form} mudar={mudar} erros={erros} onBuscando={marcarCep} />
          )}
          {etapa === 2 && perfil === "medico" && <PassoProfissional form={form} mudar={mudar} erros={erros} />}
          {etapa === 3 && (
            <div className="space-y-5">
              {perfil === "paciente" ? (
                <>
                  <Campo id="cad-alergias" rotulo="Alergias" opcional erro={erros.alergias} dica="Separe por vírgula. Ex.: dipirona, camarão.">
                    <textarea
                      {...propsCampo("cad-alergias", erros.alergias, true)}
                      value={form.alergias}
                      onChange={(e) => mudar("alergias", e.target.value.slice(0, 300))}
                      placeholder="Nenhuma"
                      rows={3}
                    />
                  </Campo>
                </>
              ) : (
                <div className="bac-aviso bac-aviso-info flex gap-3">
                  <Stethoscope className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
                  <span>
                    Depois do envio, a equipe BION confere seu CRM no portal do CFM e aprova o seu perfil. Até lá você já
                    entra no app, mas não aparece para os pacientes.
                  </span>
                </div>
              )}
              <Resumo perfil={perfil} form={form} docMedico={docMedico} />
              <AceiteCadastro
                perfil={perfil === "medico" ? "MEDICO" : "PACIENTE"}
                aceitou={form.aceitou}
                onAceitou={(v) => mudar("aceitou", v)}
                marketing={form.marketing}
                onMarketing={(v) => mudar("marketing", v)}
                erro={erros.aceiteTermos}
              />
            </div>
          )}
        </div>

        {erroGeral && <AvisoErro>{erroGeral}</AvisoErro>}

        <div className="mt-auto space-y-3 pt-2">
          <BotaoPrincipal carregando={enviando || esperandoCep}>
            {etapa < total - 1
              ? "Continuar"
              : perfil === "medico"
                ? "Enviar cadastro"
                : "Criar minha conta"}
          </BotaoPrincipal>
          {etapa === 0 && (
            <p className="bp2-t-2 text-center text-[13px]">
              Já tem conta?{" "}
              <button type="button" className="bac-botao-texto" onClick={onSair}>
                Entrar
              </button>
            </p>
          )}
        </div>
      </form>
    </MolduraAcesso>
  );
}

function Resumo({ perfil, form, docMedico }: { perfil: PerfilCadastro; form: Form; docMedico: "cpf" | "cnpj" }) {
  const linhas: [string, string][] = [
    ["Nome", form.nome],
    ["E-mail", form.email],
    perfil === "medico" && docMedico === "cnpj" ? ["CNPJ", form.cnpj] : ["CPF", form.cpf],
    ["Celular", form.telefone],
  ];
  if (perfil === "paciente") {
    linhas.push([
      "Endereço",
      [form.logradouro && `${form.logradouro}, ${form.numero}`, form.cidade && `${form.cidade}/${form.uf}`].filter(Boolean).join(" · "),
    ]);
  } else {
    linhas.push(["CRM", form.crmNumero ? `${form.crmNumero}/${form.crmUf}` : ""]);
    linhas.push(["Especialidade", form.especialidade === ESPECIALIDADE_OUTRA ? form.especialidadeOutra : form.especialidade]);
    if (form.rqe) linhas.push(["RQE", form.rqe]);
  }
  return (
    <dl className="bac-resumo rounded-2xl bp2-item p-4">
      {linhas.map(([k, v]) => (
        <div key={k} className="contents">
          <dt>{k}</dt>
          <dd>{v || "—"}</dd>
        </div>
      ))}
    </dl>
  );
}
