"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  BadgeCheck,
  Brain,
  CalendarCheck,
  CircleHelp,
  CreditCard,
  FileText,
  Heart,
  LayoutGrid,
  Lock,
  MessageCircle,
  Mic,
  PhoneOff,
  Plus,
  ScreenShare,
  ShieldCheck,
  Stethoscope,
  TrendingUp,
  UserRound,
  Video,
} from "lucide-react";
import { Logo } from "@/components/bion/brand";
import { poppinsPaciente } from "@/components/bion/paciente/inicio/fonte-paciente";
import "@/components/bion/paciente/paciente-v2.css";
import "./landing.css";

/* ============================================================
   BION — Página inicial (dezembro/2026)
   Redesenhada no visual novo do app: Início do paciente
   (fundo quase preto, cartões pastel com número grande e seta
   redonda, cartões escuros com borda sutil), barra de baixo
   com o "+" azul, sala de vídeo e agenda do médico.
   Textos, ações e links continuam os mesmos da versão anterior.
   ============================================================ */

const DIFERENCIAIS = [
  "Atendimento médico por vídeo",
  "Profissionais com CRM conferido pela BION",
  "Sem mensalidade ou fidelidade",
  "1 retorno sem custo em até 30 dias",
  "Privacidade e segurança LGPD",
  "Receitas e pedidos digitais",
  "Direto pelo navegador",
  "Pagamento com cartão via Stripe",
];

const PASSOS = [
  {
    n: "01",
    cor: "bp2-lavanda",
    titulo: "Agende",
    texto:
      "Escolha o médico pelo perfil profissional e o horário conveniente. Pagamento com cartão em segundos, sem sair de casa.",
  },
  {
    n: "02",
    cor: "bp2-azul-suave",
    titulo: "Consulte",
    texto:
      "Entre na sala de vídeo pelo navegador. Câmera e microfone testados antes de você entrar — sem instalar nada.",
  },
  {
    n: "03",
    cor: "bp2-pessego",
    titulo: "Receba",
    texto:
      "Receita, atestado e orientações emitidos pelo médico, direto no app. Seu histórico fica com você.",
  },
];

const PILARES_CONFIANCA = [
  {
    icone: ShieldCheck,
    titulo: "Dados protegidos",
    texto: "Conformidade LGPD com consentimentos e painel de privacidade.",
  },
  {
    icone: Lock,
    titulo: "Chamada criptografada",
    texto: "O vídeo usa a criptografia padrão do navegador (WebRTC).",
  },
  {
    icone: CreditCard,
    titulo: "Pagamento seguro",
    texto: "Pagamento processado pela Stripe.",
  },
  {
    icone: BadgeCheck,
    titulo: "CRM conferido no cadastro",
    texto: "A BION confere o CRM de cada médico antes de ele atender.",
  },
];

const BENEFICIOS_PACIENTE = [
  {
    icone: CalendarCheck,
    titulo: "Agende em poucos toques",
    texto:
      "Médico com CRM conferido pela BION e horário em poucos toques. Pague com cartão e acompanhe a confirmação pelo app.",
  },
  {
    icone: Video,
    titulo: "Vídeo HD sem instalar nada",
    texto:
      "A sala abre no navegador, com teste de câmera e microfone antes de entrar. Do celular, tablet ou computador.",
  },
  {
    icone: FileText,
    titulo: "Documentos no seu histórico",
    texto:
      "Receitas e atestados emitidos pelo médico, com as orientações dele, guardados no histórico da sua conta. Os documentos ainda não têm assinatura digital ICP-Brasil e podem não ser aceitos por farmácias, empresas e outros serviços.",
  },
];

const BENEFICIOS_MEDICO = [
  "Agenda, preços e duração definidos por você",
  "Repasses transparentes com acompanhamento diário",
  "Copiloto de IA para consultas rápidas (CID-10 e modelos de texto)",
  "Perfil profissional com CRM e UF à vista",
  "Receitas e atestados emitidos em poucos toques",
];

const BARRAS_REPASSES = [30, 44, 38, 56, 50, 66, 60, 74, 68, 86, 80, 100];

const AGENDA_HOJE = [
  {
    hora: "09:00",
    paciente: "Retorno",
    estado: "Confirmada",
  },
  {
    hora: "10:30",
    paciente: "Primeira consulta",
    estado: "Paga",
  },
  { hora: "14:00", paciente: "Renovação de receita", estado: "Confirmada" },
];

const FAQ = [
  {
    pergunta: "Preciso baixar algum aplicativo?",
    resposta:
      "Não. Funciona no navegador do celular ou do computador, sem instalar nada: agendamento, pagamento e a própria videoconsulta acontecem ali.",
  },
  {
    pergunta: "Como funciona o pagamento?",
    resposta:
      "Você paga a consulta com cartão, direto no fluxo de agendamento. A confirmação aparece no app.",
  },
  {
    pergunta: "A consulta gera receita e atestado?",
    resposta:
      "Sim. Receitas e atestados são emitidos pelo médico, com as orientações dele, e ficam guardados no histórico da sua conta. Os documentos ainda não têm assinatura digital ICP-Brasil e podem não ser aceitos por farmácias, empresas e outros serviços.",
  },
  {
    pergunta: "Sou médico. Como começo a atender?",
    resposta:
      "Crie sua conta, passe pela verificação da equipe, configure agenda e preços — e comece a atender pacientes de qualquer lugar, com repasse transparente.",
  },
  {
    pergunta: "Meus dados estão protegidos?",
    resposta:
      "Sim. A BION segue a LGPD com consentimentos explícitos, chamadas criptografadas e um painel de privacidade para você controlar o que é compartilhado.",
  },
];

/* Cronômetro da sala de exemplo (só enfeite; parado com movimento reduzido). */
function useCronometro() {
  const [seg, setSeg] = useState(12 * 60 + 41);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = setInterval(() => setSeg((v) => v + 1), 1000);
    return () => clearInterval(id);
  }, []);
  const m = Math.floor(seg / 60)
    .toString()
    .padStart(2, "0");
  const s = (seg % 60).toString().padStart(2, "0");
  return `${m}:${s}`;
}

function Seta() {
  return (
    <span className="bl-bolinha" aria-hidden>
      <ArrowUpRight className="h-4 w-4" />
    </span>
  );
}

/** Cabeçalho de seção no estilo da saudação do Início (300 cinza + 400 claro). */
function Cabecalho({
  etiqueta,
  claro,
  forte,
  texto,
  centro = false,
}: {
  etiqueta: string;
  claro: string;
  forte: string;
  texto?: string;
  centro?: boolean;
}) {
  return (
    <div
      className={`mb-8 max-w-2xl lg:mb-10 ${centro ? "mx-auto text-center" : ""}`}
    >
      <span className="bl-etiqueta">{etiqueta}</span>
      <h2 className="bl-titulo mt-4">
        <span>{claro}</span> <b>{forte}</b>
      </h2>
      {texto ? (
        <p className="bl-texto-2 mt-3 text-[15px] leading-relaxed lg:text-base">
          {texto}
        </p>
      ) : null}
    </div>
  );
}

export function Landing() {
  const router = useRouter();
  const cronometro = useCronometro();
  const [rolou, setRolou] = useState(false);

  useEffect(() => {
    const aoRolar = () => setRolou(window.scrollY > 8);
    aoRolar();
    window.addEventListener("scroll", aoRolar, { passive: true });
    return () => window.removeEventListener("scroll", aoRolar);
  }, []);

  /* rolagem suave entre âncoras */
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    document.documentElement.style.scrollBehavior = "smooth";
    return () => {
      document.documentElement.style.scrollBehavior = "";
    };
  }, []);

  const irParaEntrar = () => router.push("/entrar");
  // Cadastros que já existem no app: /entrar?cadastro=1 abre o cadastro de
  // paciente e /entrar?cadastro=medico o de médico (verificação de CRM).
  const irParaCadastroPaciente = () => router.push("/entrar?cadastro=1");
  const irParaCadastroMedico = () => router.push("/entrar?cadastro=medico");

  return (
    // A página segue o tema do aparelho (claro ou escuro), aplicado no <html>
    // pelo SCRIPT_TEMA: os tokens do paciente-v2.css e o logo trocam sozinhos.
    // tokens escuros do paciente-v2.css e o logo claro (logo-escuro.svg).
    <div className={poppinsPaciente.variable}>
      <div className="bp2-app bl-raiz">
        <div className="bp2-v2">
          {/* ===================== TOPO ===================== */}
          <header className="bl-topo" data-rolou={rolou ? "sim" : "nao"}>
            <div className="bl-largura flex h-16 items-center justify-between gap-3 lg:h-[4.5rem]">
              <a
                href="#inicio"
                className="flex items-center gap-3"
                aria-label="BION — início da página"
              >
                <Logo size="sm" />
                <span className="bl-texto-2 hidden text-[12px] tracking-[0.22em] sm:block">
                  TELEMEDICINA
                </span>
              </a>

              <nav
                className="hidden items-center gap-1 lg:flex"
                aria-label="Seções da página"
              >
                <a href="#pacientes" className="bl-topo-link">
                  Para pacientes
                </a>
                <a href="#medicos" className="bl-topo-link">
                  Para médicos
                </a>
                <a href="#como-funciona" className="bl-topo-link">
                  Como funciona
                </a>
                <a href="#faq" className="bl-topo-link">
                  Dúvidas
                </a>
              </nav>

              <button
                type="button"
                onClick={irParaEntrar}
                className="bl-botao bl-botao-azul bl-botao-pequeno"
              >
                <span className="hidden sm:inline">Acessar plataforma</span>
                <span className="sm:hidden">Entrar</span>
                <Seta />
              </button>
            </div>
          </header>

          <main>
            {/* ===================== INÍCIO ===================== */}
            <section id="inicio" className="scroll-mt-20">
              <div className="bl-largura grid items-center gap-8 pb-12 pt-6 lg:grid-cols-[1.08fr_.92fr] lg:gap-12 lg:pb-20 lg:pt-14">
                <div>
                  <span className="bl-etiqueta bl-entra">
                    <Heart className="h-3.5 w-3.5 text-[var(--bl-azul-icone)]" aria-hidden />
                    Telemedicina simples, humana e segura
                  </span>

                  <h1 className="bl-hero-titulo bl-entra bl-entra-1 mt-5">
                    <span className="block text-[var(--bp2-saudacao)] sm:whitespace-nowrap">
                      Consulta médica por vídeo,
                    </span>
                    <span className="block font-normal">
                      sem sair de casa.
                    </span>
                  </h1>

                  <p className="bl-texto-2 bl-entra bl-entra-2 mt-5 max-w-lg text-[15px] leading-relaxed lg:text-[17px]">
                    Agende pelo navegador e entre na sala de vídeo na hora
                    marcada. Sem fila e sem trânsito, sem instalar nada.
                  </p>

                  <div className="bl-hero-acoes bl-entra bl-entra-2 mt-7 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={irParaCadastroPaciente}
                      className="bl-botao bl-botao-azul"
                    >
                      Começar agora
                      <Seta />
                    </button>
                    <button
                      type="button"
                      onClick={irParaCadastroMedico}
                      className="bl-botao bl-botao-borda"
                    >
                      <Stethoscope
                        className="h-[18px] w-[18px] text-[var(--bl-azul-icone)]"
                        aria-hidden
                      />
                      Sou médico
                    </button>
                  </div>

                  {/* números (mesmo bloco do Início do paciente) */}
                  <dl className="bp2-numeros bl-entra bl-entra-3 mt-8 grid max-w-lg grid-cols-3">
                    <div className="bp2-numero">
                      <dt className="bp2-numero-rotulo">duração da consulta</dt>
                      <dd className="bp2-numero-valor">30 min</dd>
                    </div>
                    <div className="bp2-numero">
                      <dt className="bp2-numero-rotulo">
                        online, do agendamento ao retorno
                      </dt>
                      <dd className="bp2-numero-valor">100%</dd>
                    </div>
                    <div className="bp2-numero">
                      <dt className="bp2-numero-rotulo">aberto para agendar</dt>
                      <dd className="bp2-numero-valor">24/7</dd>
                    </div>
                  </dl>
                </div>

                {/* sala de vídeo de exemplo (padrão da sala do paciente) */}
                <div
                  className="bl-entra bl-entra-2 relative mx-auto w-full max-w-md lg:max-w-none"
                  aria-hidden
                >
                  <div className="bl-sala">
                    <div className="bl-sala-centro">
                      <div className="text-center">
                        <div className="bl-sala-medico mx-auto">
                          <Stethoscope className="h-11 w-11" />
                        </div>
                        <p className="mt-3 text-[13px] bl-sala-texto-2">
                          Sala privada e criptografada
                        </p>
                      </div>
                    </div>

                    <div className="bl-sala-pilula bl-sala-vidro">
                      <span className="bl-sala-avatar">DE</span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 text-[14px]">
                          <span className="truncate">Dra. Exemplo</span>
                          <span className="rounded-full bg-[var(--bl-ambar-fundo)] px-2 py-0.5 text-[10px] text-[var(--bl-ambar-texto)]">
                            Exemplo
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px] bl-sala-texto-2">
                          <span className="bl-ponto-vivo" />
                          Ao vivo ·{" "}
                          <span
                            suppressHydrationWarning
                            className="tabular-nums"
                          >
                            {cronometro}
                          </span>{" "}
                          · HD
                        </div>
                      </div>
                    </div>

                    <div className="bl-sala-mini">
                      <UserRound className="h-8 w-8 text-[var(--bl-azul-icone)]" />
                      <span>Você</span>
                    </div>

                    <div className="bl-sala-doca bl-sala-vidro">
                      <span className="bl-sala-botao">
                        <Mic className="h-5 w-5" />
                      </span>
                      <span className="bl-sala-botao">
                        <Video className="h-5 w-5" />
                      </span>
                      <span className="bl-sala-botao">
                        <ScreenShare className="h-5 w-5" />
                      </span>
                      <span className="bl-sala-botao">
                        <MessageCircle className="h-5 w-5" />
                      </span>
                      <span className="bl-sala-botao bl-sala-botao-fim">
                        <PhoneOff className="h-5 w-5" />
                      </span>
                    </div>
                  </div>

                  {/* avisos flutuantes, como os cartões do Início */}
                  <div className="bl-cartao absolute -left-6 top-[64%] hidden items-center gap-3 px-3.5 py-3 shadow-2xl shadow-black/40 sm:flex">
                    <span className="bl-icone bl-icone-p">
                      <FileText className="h-4 w-4" />
                    </span>
                    <div>
                      <div className="text-[13px]">Receita enviada</div>
                      <div className="bl-texto-2 text-[11px]">
                        assina em segundos
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* diferenciais */}
              <div className="bl-largura pb-12 lg:pb-16">
                <ul className="bl-faixa" aria-label="Diferenciais da BION">
                  {DIFERENCIAIS.map((d) => (
                    <li key={d}>
                      <BadgeCheck
                        className="h-4 w-4 text-[var(--bl-azul-icone)]"
                        aria-hidden
                      />
                      {d}
                    </li>
                  ))}
                </ul>
              </div>
            </section>

            {/* ===================== COMO FUNCIONA ===================== */}
            <section id="como-funciona" className="scroll-mt-20 py-12 lg:py-20">
              <div className="bl-largura">
                <Cabecalho
                  etiqueta="Como funciona"
                  claro="Três passos."
                  forte="Zero burocracia."
                />
                <div className="grid gap-3 sm:grid-cols-3 lg:gap-4">
                  {PASSOS.map((p) => (
                    <section
                      key={p.n}
                      className={`bp2-cor ${p.cor}`}
                      aria-labelledby={`bl-passo-${p.n}`}
                    >
                      <h3
                        id={`bl-passo-${p.n}`}
                        className="bp2-cor-titulo bp2-t-cor"
                      >
                        Passo {p.n} · {p.titulo}
                      </h3>
                      <p className="bp2-barra-esq bp2-cor-texto mt-2.5">
                        {p.texto}
                      </p>
                      <span className="bp2-numero-grande mt-auto pt-4">
                        {p.n}
                      </span>
                      <span className="bp2-recorte">
                        <button
                          type="button"
                          onClick={irParaCadastroPaciente}
                          aria-label={`${p.titulo}: começar agora`}
                          title="Começar agora"
                          className="bp2-seta grid h-10 w-10 place-items-center rounded-full"
                        >
                          <ArrowUpRight
                            className="h-[1.05rem] w-[1.05rem]"
                            aria-hidden
                          />
                        </button>
                      </span>
                    </section>
                  ))}
                </div>
                <p className="bl-texto-2 mt-4 max-w-3xl text-[14px] leading-relaxed">
                  Os documentos emitidos ainda não têm assinatura digital
                  ICP-Brasil e podem não ser aceitos por farmácias, empresas e
                  outros serviços.
                </p>
              </div>
            </section>

            {/* ===================== CONFIANÇA ===================== */}
            <section className="pb-12 lg:pb-20" aria-label="Segurança">
              <div className="bl-largura grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
                {PILARES_CONFIANCA.map((p) => (
                  <div key={p.titulo} className="bl-cartao p-4 lg:p-5">
                    <span className="bl-icone">
                      <p.icone className="h-5 w-5" aria-hidden />
                    </span>
                    <h3 className="mt-4 text-[15px]">{p.titulo}</h3>
                    <p className="bl-texto-2 mt-1 text-[13px] leading-relaxed">
                      {p.texto}
                    </p>
                  </div>
                ))}
              </div>
            </section>

            {/* ===================== PACIENTES ===================== */}
            <section id="pacientes" className="scroll-mt-20 py-12 lg:py-20">
              <div className="bl-largura">
                <Cabecalho
                  etiqueta="Para você, paciente"
                  claro="Toda a consulta,"
                  forte="na palma da mão."
                  texto="Da escolha do horário ao documento emitido pelo médico, tudo acontece em um lugar só — sem fila e sem trânsito."
                />
                <div className="grid items-start gap-4 lg:grid-cols-[1fr_380px] lg:gap-6">
                  <div className="space-y-3">
                    {BENEFICIOS_PACIENTE.map((b) => (
                      <div
                        key={b.titulo}
                        className="bl-cartao flex gap-4 p-4 lg:p-5"
                      >
                        <span className="bl-icone">
                          <b.icone className="h-5 w-5" aria-hidden />
                        </span>
                        <div>
                          <h3 className="text-[16px]">{b.titulo}</h3>
                          <p className="bl-texto-2 mt-1 text-[14px] leading-relaxed">
                            {b.texto}
                          </p>
                        </div>
                      </div>
                    ))}
                    <div className="pt-2">
                      <button
                        type="button"
                        onClick={irParaCadastroPaciente}
                        className="bl-botao bl-botao-azul"
                      >
                        Criar conta
                        <Seta />
                      </button>
                    </div>
                  </div>

                  {/* conversa de exemplo (balões do app) */}
                  <div className="bl-cartao overflow-hidden" aria-hidden>
                    <div className="flex items-center gap-3 border-b border-[var(--bp2-divisor)] px-4 py-3.5">
                      <span className="bp2-avatar relative grid h-10 w-10 place-items-center rounded-full text-[13px]">
                        AB
                        <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-[var(--bl-ponto-anel)] bg-[var(--bl-verde)]" />
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-[14px]">
                          Dra. Exemplo
                          <span className="rounded-full bg-[var(--bl-ambar-fundo)] px-2 py-0.5 text-[10px] text-[var(--bl-ambar-texto)]">
                            Exemplo
                          </span>
                        </div>
                        <div className="bl-texto-2 text-[11px]">
                          CRM conferido pela BION • Ilustrativo
                        </div>
                      </div>
                      <span className="bp2-mais ml-auto grid h-9 w-9 place-items-center rounded-full">
                        <Video className="h-4 w-4" />
                      </span>
                    </div>
                    <div className="space-y-2.5 px-4 py-5">
                      <p className="bl-balao bl-balao-pac">
                        Doutora, boa noite! Minha receita acabou — dá pra
                        renovar por vídeo?
                      </p>
                      <p className="bl-balao bl-balao-med">
                        Boa noite! Sim, dá sim. Tenho horário amanhã às 10h — já
                        deixo reservado pra você.
                      </p>
                      <p className="bl-balao bl-balao-pac">
                        Perfeito, obrigada! 🙏
                      </p>
                    </div>
                    <div className="mx-4 mb-4 flex items-center gap-3 rounded-[0.9rem] bg-[var(--bl-item)] px-3 py-2.5">
                      <span className="bl-icone bl-icone-p">
                        <FileText className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px]">Receita renovada</div>
                        <div className="bl-texto-2 text-[11px]">
                          emitida pelo médico
                        </div>
                      </div>
                      <span className="text-[11px] text-[var(--bl-verde)]">Pronta</span>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* ===================== MÉDICOS ===================== */}
            <section id="medicos" className="scroll-mt-20 py-12 lg:py-20">
              <div className="bl-largura grid items-start gap-6 lg:grid-cols-[1.05fr_.95fr] lg:gap-10">
                <div>
                  <Cabecalho
                    etiqueta="Para médicos"
                    claro="Seu consultório,"
                    forte="sem limite de endereço."
                    texto="Atenda de onde estiver com agenda própria, repasse transparente e um copiloto de IA ao seu lado em consultas rápidas."
                  />
                  <ul className="space-y-2.5">
                    {BENEFICIOS_MEDICO.map((item) => (
                      <li
                        key={item}
                        className="bl-cartao flex items-center gap-3 px-4 py-3"
                      >
                        <BadgeCheck
                          className="h-5 w-5 shrink-0 text-[var(--bl-azul-icone)]"
                          aria-hidden
                        />
                        <span className="text-[14px] leading-snug">{item}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-7 flex flex-wrap items-center gap-4">
                    <button
                      type="button"
                      onClick={irParaCadastroMedico}
                      className="bl-botao bl-botao-azul"
                    >
                      Quero atender na BION
                      <Seta />
                    </button>
                    <Link
                      href="/termos-medico"
                      className="bl-texto-2 text-[14px] underline decoration-[var(--bl-sublinhado)] underline-offset-4 hover:text-[var(--bl-azul-icone)]"
                    >
                      Termos do médico
                    </Link>
                  </div>
                </div>

                {/* painel do médico de exemplo (padrão bm-cfg escuro) */}
                <div className="space-y-3" aria-hidden>
                  <div className="bl-cartao p-4 lg:p-5">
                    <div className="mb-4 flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <span className="bl-icone">
                          <TrendingUp className="h-5 w-5" />
                        </span>
                        <div>
                          <div className="text-[14px]">
                            Movimento de repasses
                          </div>
                          <div className="bl-texto-2 text-[11px]">
                            dados de exemplo
                          </div>
                        </div>
                      </div>
                      <span className="bl-cfg-chip inline-flex items-center gap-1">
                        <Brain className="h-3.5 w-3.5" /> com IA
                      </span>
                    </div>
                    <div className="bl-barras">
                      {BARRAS_REPASSES.map((alt, i) => (
                        <span key={i} style={{ height: `${alt}%` }} />
                      ))}
                    </div>
                  </div>
                  <div className="bl-cartao p-4 lg:p-5">
                    <div className="mb-3 flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <CalendarCheck className="h-5 w-5 text-[var(--bl-azul-icone)]" />
                        <span className="text-[14px]">Agenda de hoje</span>
                      </div>
                      <span className="bl-cfg-chip">exemplo</span>
                    </div>
                    <ul className="space-y-2">
                      {AGENDA_HOJE.map((item) => (
                        <li key={item.hora} className="bl-cfg-linha">
                          <span className="bl-cfg-hora">{item.hora}</span>
                          <span className="min-w-0 flex-1 truncate text-[13px] text-[var(--bp2-texto-2)]">
                            {item.paciente}
                          </span>
                          <span className="text-[11px] text-[var(--bl-verde)]">
                            {item.estado}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            </section>

            {/* ===================== DÚVIDAS ===================== */}
            <section id="faq" className="scroll-mt-20 py-12 lg:py-20">
              <div className="bl-largura">
                <div className="mx-auto max-w-3xl">
                  <Cabecalho
                    etiqueta="Dúvidas frequentes"
                    claro="Perguntas,"
                    forte="respondidas."
                    centro
                  />
                  <div className="space-y-2.5">
                    {FAQ.map((f) => (
                      <details
                        key={f.pergunta}
                        className="bl-duvida bl-cartao px-4 py-3.5 lg:px-5"
                      >
                        <summary className="flex items-center justify-between gap-4 text-[15px]">
                          {f.pergunta}
                          <span className="bl-duvida-seta bp2-seta grid h-8 w-8 shrink-0 place-items-center rounded-full">
                            <Plus className="h-4 w-4" aria-hidden />
                          </span>
                        </summary>
                        <p className="bl-texto-2 pt-3 text-[14px] leading-relaxed">
                          {f.resposta}
                        </p>
                      </details>
                    ))}
                  </div>
                </div>
              </div>
            </section>

            {/* ===================== CHAMADA FINAL ===================== */}
            <section className="pb-12 lg:pb-20">
              <div className="bl-largura">
                <div className="bl-final px-6 py-10 text-center lg:px-10 lg:py-16">
                  <span className="inline-flex items-center gap-2 rounded-full bg-white/45 px-3.5 py-1.5 text-[12px]">
                    <Heart className="h-3.5 w-3.5" aria-hidden />
                    Saúde que cabe na sua rotina
                  </span>
                  <h2 className="mt-5 text-[2rem] font-light leading-[1.1] tracking-[-0.02em] lg:text-[3rem]">
                    Comece agora.{" "}
                    <span className="font-normal">
                      Sua saúde, no seu tempo.
                    </span>
                  </h2>
                  <p className="bl-final-2 mx-auto mt-4 max-w-xl text-[15px] leading-relaxed lg:text-[17px]">
                    Crie sua conta — como paciente, você paga só a consulta que
                    marcar; como médico, atende de qualquer lugar.
                  </p>
                  <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={irParaCadastroPaciente}
                      className="bl-botao bl-botao-escuro"
                    >
                      Sou paciente
                      <Seta />
                    </button>
                    <button
                      type="button"
                      onClick={irParaCadastroMedico}
                      className="bl-botao bl-botao-contorno"
                    >
                      <Stethoscope className="h-[18px] w-[18px]" aria-hidden />
                      Sou médico
                    </button>
                  </div>
                </div>
              </div>
            </section>
          </main>

          {/* ===================== RODAPÉ ===================== */}
          <footer className="border-t border-[var(--bp2-divisor)]">
            <div className="bl-largura flex flex-col gap-6 py-10 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex items-start gap-4">
                <Logo size="md" />
                <div>
                  <div className="text-[14px]">BION</div>
                  <div className="bl-texto-2 text-[12px]">
                    © 2026 — Plataforma de tecnologia para telemedicina
                  </div>
                  <p className="bl-texto-2 mt-1 max-w-xl text-[14px] leading-relaxed">
                    A BION é uma plataforma tecnológica de intermediação. As
                    consultas são realizadas por médicos autônomos com CRM
                    ativo. Cada médico responde pelo próprio atendimento; a
                    BION não tem diretor técnico nem responsável técnico
                    médico. Em caso de urgência ou emergência, ligue 192
                    (SAMU) ou procure um pronto-socorro.
                  </p>
                  <p className="mt-2 max-w-xl text-[14px] leading-relaxed">
                    Os documentos emitidos ainda não têm assinatura digital
                    ICP-Brasil e podem não ser aceitos por farmácias, empresas
                    e outros serviços.
                  </p>
                  <p className="bl-texto-2 mt-1 max-w-xl text-[14px] leading-relaxed">
                    Contato: oxygenbiomedical@gmail.com
                  </p>
                </div>
              </div>
              <nav
                className="bl-texto-2 flex flex-wrap items-center gap-x-6 gap-y-2 text-[14px]"
                aria-label="Links jurídicos"
              >
                <Link href="/termos-de-uso" className="hover:text-[var(--bl-azul-icone)]">
                  Termos de uso
                </Link>
                <Link
                  href="/politica-de-privacidade"
                  className="hover:text-[var(--bl-azul-icone)]"
                >
                  Privacidade
                </Link>
                <Link href="/termos-medico" className="hover:text-[var(--bl-azul-icone)]">
                  Termos do médico
                </Link>
              </nav>
            </div>
            <div className="bl-espaco-barra" aria-hidden />
          </footer>

          {/* ===================== BARRA DE BAIXO (celular) ===================== */}
          <nav
            aria-label="Atalhos da página"
            className="bp2-barra bp2-barra-fixa"
          >
            <ul>
              <li>
                <a
                  href="#inicio"
                  aria-label="Início"
                  className="bp2-barra-item"
                >
                  <LayoutGrid className="bp2-barra-icone" aria-hidden />
                </a>
              </li>
              <li>
                <a
                  href="#pacientes"
                  aria-label="Para pacientes"
                  className="bp2-barra-item"
                >
                  <Heart className="bp2-barra-icone" aria-hidden />
                </a>
              </li>
              <li>
                <button
                  type="button"
                  onClick={irParaCadastroPaciente}
                  aria-label="Começar agora"
                  className="bp2-barra-mais"
                >
                  <Plus className="bp2-barra-mais-icone" aria-hidden />
                </button>
              </li>
              <li>
                <a
                  href="#medicos"
                  aria-label="Para médicos"
                  className="bp2-barra-item"
                >
                  <Stethoscope className="bp2-barra-icone" aria-hidden />
                </a>
              </li>
              <li>
                <a href="#faq" aria-label="Dúvidas" className="bp2-barra-item">
                  <CircleHelp className="bp2-barra-icone" aria-hidden />
                </a>
              </li>
            </ul>
          </nav>
        </div>
      </div>
    </div>
  );
}
