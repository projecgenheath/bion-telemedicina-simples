import Link from "next/link";
import {
  ArrowRight,
  CalendarCheck,
  CreditCard,
  Globe,
  History,
  RotateCcw,
  UserRound,
  Video,
} from "lucide-react";
import { Logo } from "@/components/bion/brand";
import { poppinsPaciente } from "@/components/bion/paciente/inicio/fonte-paciente";
import "@/components/bion/paciente/paciente-v2.css";
import "./consulta-video.css";

/* ====================================================================
   BION — /consulta-video
   Página separada para os anúncios do Google. Texto:
   /workspace/landing/pagina-anuncio-google-v1.md, com os ajustes pedidos
   pelo Marketing (rodapé com links para Termos e Política, resumo de
   privacidade, contato, identificação do mantenedor e selo da Stripe).
   ==================================================================== */

// Links em <a> (página inteira): /entrar não pode herdar o pixel carregado aqui.
const CAMINHO_ENTRAR = "/entrar";
const CAMINHO_CADASTRO = "/entrar?cadastro=1";
const EMAIL_CONTATO = "oxygenbiomedical@gmail.com";

const PASSOS = [
  {
    titulo: "Crie sua conta.",
    texto:
      "O cadastro pede seus dados pessoais e o aceite dos Termos de Uso e da Política de Privacidade.",
  },
  {
    titulo: "Escolha o médico e o horário.",
    texto:
      "Cada médico mostra o nome, o CRM com a UF, o valor da consulta e os horários livres.",
  },
  {
    titulo: "Pague com cartão.",
    texto:
      "O valor aparece antes de você pagar. O pagamento é processado pela Stripe, e a consulta é confirmada quando o pagamento é aprovado.",
  },
  {
    titulo: "Entre na sala de vídeo.",
    texto:
      "Na hora marcada, entre na sala pelo navegador e autorize a câmera e o microfone. A sala abre 30 minutos antes do horário, e a consulta dura 30 minutos.",
  },
  {
    titulo: "Veja depois no app.",
    texto:
      "O histórico das suas consultas e os documentos emitidos pelo médico ficam guardados na sua conta.",
  },
];

const RECURSOS = [
  {
    icone: Globe,
    titulo: "Direto pelo navegador.",
    texto:
      "Agendamento, pagamento e videoconsulta funcionam no navegador, sem instalar aplicativo.",
  },
  {
    icone: UserRound,
    titulo: "Você escolhe quem vai te atender.",
    texto:
      "Cada médico mostra o nome, o CRM e a UF antes do agendamento. O CRM é conferido pela BION no cadastro.",
  },
  {
    icone: CreditCard,
    titulo: "Preço à vista antes de pagar.",
    texto:
      "Cada médico define o valor da própria consulta. Você vê o valor antes de confirmar.",
  },
  {
    icone: CalendarCheck,
    titulo: "Sem mensalidade.",
    texto: "Você paga só a consulta que marcar.",
  },
  {
    icone: RotateCcw,
    titulo: "Retorno sem custo.",
    texto: "Um retorno sem custo em até 30 dias, com o mesmo médico.",
  },
  {
    icone: History,
    titulo: "Histórico no app.",
    texto: "O histórico das suas consultas fica guardado na sua conta.",
  },
];

function Seta() {
  return (
    <span className="cv-seta" aria-hidden>
      <ArrowRight className="h-4 w-4" />
    </span>
  );
}

function BotaoCadastro() {
  return (
    <a href={CAMINHO_CADASTRO} className="cv-botao cv-botao-azul">
      Criar minha conta
      <Seta />
    </a>
  );
}

export default function PaginaConsultaVideo() {
  return (
    <div className={poppinsPaciente.variable}>
      <div className="bp2-app cv-raiz">
        <div className="bp2-v2">
          {/* ===================== CABEÇALHO ===================== */}
          <header className="cv-topo">
            <div className="cv-largura flex h-16 items-center justify-between gap-3">
              {/* Logo sem link para a página inicial. */}
              <span className="flex items-center gap-3">
                <Logo size="sm" />
              </span>
              <a href={CAMINHO_ENTRAR} className="cv-botao cv-botao-borda cv-botao-pequeno">
                Entrar
              </a>
            </div>
          </header>

          <main>
            {/* ===================== TOPO ===================== */}
            <section className="cv-largura cv-hero" aria-labelledby="cv-titulo">
              <p className="cv-etiqueta">
                <Video className="h-3.5 w-3.5" aria-hidden />
                Telemedicina por vídeo
              </p>
              <h1 id="cv-titulo" className="cv-h1">
                Consulta médica por vídeo, <span>sem sair de casa</span>
              </h1>
              <p className="cv-lead">
                Escolha o médico e o horário, pague com cartão e converse por vídeo pelo navegador do
                celular ou do computador.
              </p>
              <div className="cv-acoes">
                <BotaoCadastro />
                <a href={CAMINHO_ENTRAR} className="cv-link-secundario">
                  Já tenho conta
                </a>
              </div>
              <p className="cv-apoio">
                Pagamento com cartão, processado pela Stripe · Médicos com CRM conferido pela BION ·
                Sem mensalidade
              </p>
              <p className="cv-aviso">
                A BION é uma plataforma de tecnologia. As consultas são feitas por médicos
                independentes, com CRM, que respondem pelo próprio atendimento.
              </p>
            </section>

            {/* ===================== COMO FUNCIONA ===================== */}
            <section className="cv-largura cv-secao" aria-labelledby="cv-como">
              <h2 id="cv-como" className="cv-h2">
                Como funciona
              </h2>
              <ol className="cv-passos">
                {PASSOS.map((p, i) => (
                  <li key={p.titulo} className="cv-passo">
                    <span className="cv-numero" aria-hidden>
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    <p>
                      <strong>{p.titulo}</strong> {p.texto}
                    </p>
                  </li>
                ))}
              </ol>
            </section>

            {/* ===================== O QUE VOCÊ ENCONTRA ===================== */}
            <section className="cv-largura cv-secao" aria-labelledby="cv-recursos">
              <h2 id="cv-recursos" className="cv-h2">
                Tudo pelo navegador
              </h2>
              <ul className="cv-grade">
                {RECURSOS.map((r) => {
                  const Icone = r.icone;
                  return (
                    <li key={r.titulo} className="cv-cartao">
                      <span className="cv-icone" aria-hidden>
                        <Icone className="h-5 w-5" />
                      </span>
                      <p>
                        <strong>{r.titulo}</strong> {r.texto}
                      </p>
                    </li>
                  );
                })}
              </ul>
            </section>

            {/* ===================== PAGAMENTO ===================== */}
            <section className="cv-largura cv-secao" aria-labelledby="cv-pagamento">
              <div className="cv-pagamento">
                <div>
                  <h2 id="cv-pagamento" className="cv-h2">
                    Pagamento com cartão
                  </h2>
                  <p className="cv-texto">
                    O pagamento é feito só com cartão e processado pela Stripe. Você vê o valor da
                    consulta antes de confirmar.
                  </p>
                </div>
                {/* Único selo da página: selo oficial "Powered by Stripe". */}
                <a
                  href="https://stripe.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="cv-selo-stripe"
                  aria-label="Powered by Stripe"
                >
                  <img
                    src="/marca/powered-by-stripe-black.svg"
                    alt="Powered by Stripe"
                    width={150}
                    height={34}
                    className="block dark:hidden"
                  />
                  <img
                    src="/marca/powered-by-stripe-white.svg"
                    alt="Powered by Stripe"
                    width={150}
                    height={34}
                    className="hidden dark:block"
                  />
                </a>
              </div>
            </section>

            {/* ===================== ANTES DE AGENDAR ===================== */}
            <section className="cv-largura cv-secao" aria-labelledby="cv-bom-saber">
              <h2 id="cv-bom-saber" className="cv-h2">
                Bom saber
              </h2>
              <ul className="cv-lista">
                <li>
                  A teleconsulta não substitui o atendimento presencial quando o médico achar que ele
                  é necessário.
                </li>
                <li>
                  <strong>
                    A BION não atende urgências e emergências. Nesses casos, ligue 192 (SAMU) ou
                    procure o pronto-socorro mais próximo.
                  </strong>
                </li>
                <li>
                  Seus direitos da LGPD (baixar uma cópia dos seus dados, escolher se quer receber
                  comunicações e excluir a conta) ficam disponíveis dentro do app, depois que você
                  entra.
                </li>
              </ul>
            </section>

            {/* ===================== CHAMADA FINAL ===================== */}
            <section className="cv-largura cv-secao" aria-labelledby="cv-final">
              <div className="cv-final">
                <h2 id="cv-final" className="cv-h2">
                  Marque sua consulta por vídeo
                </h2>
                <p className="cv-texto">Crie sua conta, escolha o médico e o horário.</p>
                <div className="cv-acoes">
                  <BotaoCadastro />
                  <a href={CAMINHO_ENTRAR} className="cv-link-secundario">
                    Já tenho conta
                  </a>
                </div>
              </div>
            </section>
          </main>

          {/* ===================== RODAPÉ ===================== */}
          <footer className="cv-rodape">
            <div className="cv-largura cv-rodape-grade">
              <div className="cv-rodape-marca">
                <Logo size="md" />
                <div>
                  <div className="text-[14px]">BION</div>
                  <div className="cv-texto-2 text-[12px]">© 2026 BION</div>
                </div>
              </div>

              <div className="cv-rodape-textos">
                <p>
                  A BION é uma plataforma de tecnologia. As consultas são feitas por médicos
                  independentes, com CRM, que respondem pelo próprio atendimento.
                </p>
                <p>A BION não atende urgências e emergências. Nesses casos, ligue 192 (SAMU).</p>
                <p>
                  Usamos seus dados para criar sua conta, agendar e realizar a consulta. Não vendemos
                  seus dados. Detalhes na Política de Privacidade.
                </p>
                <p>
                  Contato: <a href={`mailto:${EMAIL_CONTATO}`}>{EMAIL_CONTATO}</a>
                  <br />
                  Não envie dados de saúde por e-mail. Use a área logada.
                </p>
                <p>Mantida por [NOME DO MANTENEDOR], CPF [CPF], [ENDEREÇO]</p>
              </div>

              <nav className="cv-rodape-links" aria-label="Links jurídicos">
                <Link href="/termos-de-uso">Termos de uso</Link>
                <Link href="/politica-de-privacidade">Política de Privacidade</Link>
              </nav>
            </div>
          </footer>
        </div>
      </div>
    </div>
  );
}
