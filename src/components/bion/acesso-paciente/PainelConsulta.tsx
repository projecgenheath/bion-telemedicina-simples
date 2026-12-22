"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { CalendarClock, CheckCircle2, Download, FileText, Loader2, Video } from "lucide-react";
import { aceiteTermosPayload, TEXTO_ACEITE_TERMOS, URL_POLITICA_PRIVACIDADE, URL_TERMOS_PACIENTE } from "@/lib/aceite-termos";
import { JANELA_DOCUMENTOS_RECENTES_DIAS, TEXTO_ACEITE_TELECONSULTA, VERSAO_TELECONSULTA_LINK } from "@/lib/acesso-paciente-link";
import type { Documento } from "@/lib/bion-store";
import { BOTAO, chamarApi } from "./comum";

export type EstadoAcesso = {
  agoraServidor: string;
  paciente: string;
  aceitePendente: boolean;
  consulta: {
    id: string;
    medico: string;
    crm: string | null;
    especialidade: string;
    dataInicio: string;
    valor: number;
    status: string;
    pago: boolean;
    reservaExpiraEm: string | null;
  };
  sala: { estado: "antes" | "aberta" | "fechada"; abreEm: string; fechaEm: string };
};
export type DocResumo = { id: string; tipo: string; titulo: string; cancelado: boolean; criadoEm: string };

const FUSO = "America/Sao_Paulo";
const fmtDia = new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO, weekday: "long", day: "numeric", month: "long" });
const fmtHora = new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO, hour: "2-digit", minute: "2-digit" });
const fmtData = new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO, dateStyle: "short" });
const fmtValor = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

function Cartao({ titulo, children }: { titulo?: string; children: ReactNode }) {
  return (
    <section className="space-y-4 rounded-3xl border border-border bg-card p-6">
      {titulo ? <h2 className="text-lg font-semibold text-foreground">{titulo}</h2> : null}
      {children}
    </section>
  );
}

function Erro({ children }: { children: ReactNode }) {
  return children ? (
    <p role="alert" className="text-sm text-destructive">
      {children}
    </p>
  ) : null;
}

export function PainelConsulta({
  base,
  dados,
  retorno,
  onMudou,
  onEntrarSala,
  noPortal = false,
}: {
  base: string;
  dados: EstadoAcesso;
  retorno: string | null;
  onMudou: () => Promise<void>;
  onEntrarSala: () => void;
  /** No portal por CPF a saudação e os documentos ficam na lista, não em cada consulta. */
  noPortal?: boolean;
}) {
  const c = dados.consulta;
  const inicio = new Date(c.dataInicio);
  const cancelada = c.status === "cancelada";
  const concluida = c.status === "concluida";

  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold text-foreground">{noPortal ? "Sua consulta" : `Olá, ${dados.paciente}`}</h1>
        {noPortal ? null : <p className="mt-1 text-sm text-muted-foreground">Esta é a sua consulta por vídeo.</p>}
      </div>
      <Cartao>
        <div>
          <p className="text-lg font-semibold text-foreground">{c.medico}</p>
          <p className="text-sm text-muted-foreground">
            {c.especialidade}
            {c.crm ? ` · CRM ${c.crm.replace(/^CRM[\s-]*/i, "")}` : ""}
          </p>
        </div>
        <dl className="space-y-2 text-sm">
          <div className="flex items-start justify-between gap-4">
            <dt className="flex items-center gap-2 text-muted-foreground">
              <CalendarClock className="size-4" aria-hidden /> Data e horário
            </dt>
            <dd className="text-right font-medium text-foreground">
              {fmtDia.format(inicio)}, {fmtHora.format(inicio)}
              <span className="block text-xs font-normal text-muted-foreground">horário de Brasília</span>
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Valor</dt>
            <dd className="font-medium text-foreground">{fmtValor.format(c.valor)}</dd>
          </div>
        </dl>
        {c.pago && !cancelada ? (
          <p className="flex items-center gap-2 text-sm font-medium text-foreground">
            <CheckCircle2 className="size-4 text-primary" aria-hidden /> Pagamento confirmado
          </p>
        ) : null}
      </Cartao>

      {cancelada ? (
        <Cartao titulo="Consulta cancelada">
          <p className="text-sm text-muted-foreground">
            {c.pago
              ? "Fale com quem agendou a sua consulta para saber os próximos passos."
              : "O prazo para pagar terminou ou a consulta foi cancelada. Peça um novo agendamento a quem marcou a sua consulta."}
          </p>
        </Cartao>
      ) : concluida ? (
        <Cartao titulo="Consulta concluída">
          <p className="text-sm text-muted-foreground">
            {noPortal ? "Seus documentos aparecem na página inicial do seu acesso." : "Seus documentos desta consulta aparecem abaixo."}
          </p>
        </Cartao>
      ) : !["confirmada", "em_espera"].includes(c.status) ? (
        <Cartao titulo="Consulta não disponível">
          <p className="text-sm text-muted-foreground">Fale com quem agendou a sua consulta para saber os próximos passos.</p>
        </Cartao>
      ) : dados.aceitePendente ? (
        <Aceite base={base} onAceitou={onMudou} />
      ) : !c.pago ? (
        <Pagamento base={base} dados={dados} retorno={retorno} />
      ) : (
        <Sala dados={dados} onEntrar={onEntrarSala} />
      )}

      {noPortal ? null : <Documentos base={base} />}
    </>
  );
}

const PAGINAS: Record<string, string> = {
  "Termos de Uso": URL_TERMOS_PACIENTE,
  "Política de Privacidade": URL_POLITICA_PRIVACIDADE,
};

/** O texto do aceite sem mudar uma palavra, com os documentos abrindo em nova aba. */
export function comLinks(texto: string): ReactNode[] {
  return texto.split(/(Termos de Uso|Política de Privacidade)/).map((parte, i) =>
    PAGINAS[parte] ? (
      <a
        key={i}
        className="font-medium text-primary underline underline-offset-2"
        href={PAGINAS[parte]}
        target="_blank"
        rel="noopener noreferrer"
      >
        {parte}
      </a>
    ) : (
      parte
    ),
  );
}

function Aceite({ base, onAceitou }: { base: string; onAceitou: () => Promise<void> }) {
  const [termos, setTermos] = useState(false);
  const [video, setVideo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const caixa = "mt-0.5 size-5 shrink-0 accent-[var(--primary)]";

  async function aceitar() {
    setEnviando(true);
    setErro(null);
    const r = await chamarApi(`${base}/aceite`, {
      method: "POST",
      corpo: { ...aceiteTermosPayload("PACIENTE"), versaoTeleconsulta: VERSAO_TELECONSULTA_LINK },
    });
    if (r.ok) await onAceitou();
    else setErro(r.erro);
    setEnviando(false);
  }

  return (
    <Cartao titulo="Antes de continuar">
      <label className="flex gap-3 text-sm text-foreground">
        <input type="checkbox" className={caixa} checked={termos} onChange={(e) => setTermos(e.target.checked)} />
        <span>{comLinks(`${TEXTO_ACEITE_TERMOS}.`)}</span>
      </label>
      <label className="flex gap-3 text-sm text-foreground">
        <input type="checkbox" className={caixa} checked={video} onChange={(e) => setVideo(e.target.checked)} />
        <span>{comLinks(TEXTO_ACEITE_TELECONSULTA)}</span>
      </label>
      <Erro>{erro}</Erro>
      <button type="button" className={BOTAO} disabled={!termos || !video || enviando} onClick={() => void aceitar()}>
        {enviando ? <Loader2 className="size-5 animate-spin" aria-hidden /> : null} Aceitar e continuar
      </button>
    </Cartao>
  );
}

function Pagamento({ base, dados, retorno }: { base: string; dados: EstadoAcesso; retorno: string | null }) {
  const [erro, setErro] = useState<string | null>(null);
  const [abrindo, setAbrindo] = useState(false);
  const prazo = dados.consulta.reservaExpiraEm ? new Date(dados.consulta.reservaExpiraEm) : null;
  const hoje = new Date(dados.agoraServidor);
  const prazoTexto = prazo
    ? `${fmtData.format(prazo) === fmtData.format(hoje) ? "" : `${fmtData.format(prazo)}, `}${fmtHora.format(prazo)}`
    : "";

  async function pagar() {
    setAbrindo(true);
    setErro(null);
    const r = await chamarApi<{ url: string }>(`${base}/checkout`, { method: "POST" });
    if (r.ok && r.dados.url.startsWith("https://")) {
      window.location.assign(r.dados.url);
      return; // o botão segue travado até a página do Stripe abrir
    }
    setErro(r.ok ? "Não foi possível abrir o pagamento. Tente novamente." : r.erro);
    setAbrindo(false);
  }

  if (retorno === "sucesso") {
    return (
      <Cartao titulo="Confirmando seu pagamento">
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden /> Isso leva alguns instantes. Não pague de novo.
        </p>
      </Cartao>
    );
  }
  if (prazo && prazo.getTime() <= hoje.getTime()) {
    return (
      <Cartao titulo="Prazo encerrado">
        <p className="text-sm text-muted-foreground">
          O prazo para pagar terminou. Peça um novo agendamento a quem marcou a sua consulta.
        </p>
      </Cartao>
    );
  }
  return (
    <Cartao titulo="Pagamento">
      {retorno === "cancelado" ? (
        <p className="text-sm text-foreground">O pagamento não foi concluído. Nenhum valor foi cobrado.</p>
      ) : null}
      <p className="text-sm text-muted-foreground">
        O pagamento é feito com cartão, na página segura do Stripe.
        {prazo ? ` Pague até ${prazoTexto} (horário de Brasília) para manter a sua consulta.` : ""}
      </p>
      <Erro>{erro}</Erro>
      <button type="button" className={BOTAO} disabled={abrindo} onClick={() => void pagar()}>
        {abrindo ? <Loader2 className="size-5 animate-spin" aria-hidden /> : null} Pagar consulta
      </button>
    </Cartao>
  );
}

function Sala({ dados, onEntrar }: { dados: EstadoAcesso; onEntrar: () => void }) {
  const { estado, abreEm } = dados.sala;
  if (estado === "fechada") {
    return (
      <Cartao titulo="A sala já fechou">
        <p className="text-sm text-muted-foreground">Se precisar de ajuda, fale com quem agendou a sua consulta.</p>
      </Cartao>
    );
  }
  const abre = new Date(abreEm);
  return (
    <Cartao titulo="Sala da consulta">
      <p className="text-sm text-muted-foreground">
        {estado === "aberta"
          ? "A sala está aberta. Permita o uso da câmera e do microfone quando o aparelho pedir."
          : `A sala abre em ${fmtData.format(abre)} às ${fmtHora.format(abre)}. Volte aqui no horário.`}
      </p>
      <button type="button" className={BOTAO} disabled={estado !== "aberta"} onClick={onEntrar}>
        <Video className="size-5" aria-hidden /> Entrar na consulta
      </button>
    </Cartao>
  );
}

function Documentos({ base }: { base: string }) {
  const [docs, setDocs] = useState<DocResumo[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    const r = await chamarApi<{ documentos: DocResumo[] }>(`${base}/documentos`);
    if (r.ok) {
      setDocs(r.dados.documentos);
      setErro(null);
    } else setErro(r.erro);
  }, [base]);
  useEffect(() => {
    const primeira = setTimeout(() => void carregar(), 0);
    const id = setInterval(() => void carregar(), 60_000); // o médico pode emitir com a tela aberta
    return () => {
      clearTimeout(primeira);
      clearInterval(id);
    };
  }, [carregar]);

  return (
    <ListaDocumentos
      base={base}
      docs={docs}
      falha={erro}
      vazio={`Quando o médico emitir uma receita ou um atestado desta consulta, ele aparece aqui (últimos ${JANELA_DOCUMENTOS_RECENTES_DIAS} dias).`}
    />
  );
}

/** Receitas e atestados com o botão de baixar (PDF gerado no aparelho). */
export function ListaDocumentos({
  base,
  docs,
  vazio,
  falha = null,
}: {
  base: string;
  docs: DocResumo[] | null;
  vazio: string;
  falha?: string | null;
}) {
  const [erro, setErro] = useState<string | null>(null);
  const [baixando, setBaixando] = useState<string | null>(null);

  async function baixar(id: string) {
    setBaixando(id);
    setErro(null);
    const r = await chamarApi<{ documento: Documento }>(`${base}/documentos/${encodeURIComponent(id)}`);
    if (r.ok) {
      try {
        const { gerarDocumentoPDF } = await import("@/lib/receita-pdf");
        gerarDocumentoPDF(r.dados.documento, "baixar");
      } catch {
        setErro("Não foi possível gerar o PDF. Tente novamente.");
      }
    } else setErro(r.erro);
    setBaixando(null);
  }

  return (
    <Cartao titulo="Receitas e atestados">
      {docs?.length ? (
        <ul className="divide-y divide-border">
          {docs.map((d) => (
            <li key={d.id} className="flex items-center gap-3 py-3">
              <FileText className="size-5 shrink-0 text-primary" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground">{d.titulo}</p>
                <p className="text-xs text-muted-foreground">
                  {d.tipo === "receita" ? "Receita" : "Atestado"} · {fmtData.format(new Date(d.criadoEm))}
                  {d.cancelado ? " · Cancelado" : ""}
                </p>
              </div>
              <button
                type="button"
                disabled={!!baixando}
                onClick={() => void baixar(d.id)}
                aria-label={`Baixar ${d.titulo}`}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border px-3 text-sm font-medium text-foreground disabled:opacity-50"
              >
                {baixando === d.id ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Download className="size-4" aria-hidden />}
                Baixar
              </button>
            </li>
          ))}
        </ul>
      ) : docs ? (
        <p className="text-sm text-muted-foreground">{vazio}</p>
      ) : null}
      <Erro>{erro ?? falha}</Erro>
    </Cartao>
  );
}
