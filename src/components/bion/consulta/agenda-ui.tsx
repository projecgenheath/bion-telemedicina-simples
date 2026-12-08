"use client";

/* ==================================================================== */
/* Peças das telas da consulta no visual da "Minha agenda" do médico     */
/* (AgendaSheet): a MESMA folha (SheetMedico, com alça, título,          */
/* subtítulo e X redondo) e as MESMAS classes bm-cfg-* (abas em pílula,  */
/* cartões com ícone e título, linhas com chevron, rodapé fixo com o     */
/* botão de ação). Nada de estilo novo — só montagem. Paciente e médico  */
/* usam as mesmas peças; no paciente o acento é o roxo da marca.         */
/* ==================================================================== */

import { useEffect, useRef, type ComponentType, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { SheetMedico } from "@/components/bion/medico/sheets/SheetMedico";
import { poppins } from "@/components/bion/medico/inicio/fonte-medico";
import "@/components/bion/medico/medico.css";
import "./consulta-agenda.css";

export type Lado = "medico" | "paciente";
type Icone = ComponentType<{ className?: string; "aria-hidden"?: boolean }>;

/** Classes da superfície no visual da agenda (folha ou página), com a fonte da folha. */
export function classesAgenda(lado: Lado, tela = false): string {
  return `bm-cfg${tela ? " bm-cfg-tela" : ""}${lado === "paciente" ? " bm-cfg-paciente" : ""} ${poppins.variable}`;
}

/** Folha de baixo da consulta: SheetMedico + bm-cfg (igual à "Minha agenda"). */
export function FolhaConsulta({
  aberto,
  onFechar,
  titulo,
  subtitulo,
  lado = "medico",
  foraFecha,
  largura,
  children,
}: {
  aberto: boolean;
  onFechar: () => void;
  titulo: string;
  subtitulo?: string;
  lado?: Lado;
  foraFecha?: boolean;
  largura?: string;
  children: ReactNode;
}) {
  return (
    <SheetMedico
      aberto={aberto}
      onFechar={onFechar}
      titulo={titulo}
      subtitulo={subtitulo}
      largura={largura}
      foraFecha={foraFecha}
      className={classesAgenda(lado)}
    >
      {children}
    </SheetMedico>
  );
}

/** Rodapé fixo da folha (como o "Salvar agenda"). Fica como ÚLTIMO filho. */
export function RodapeFolha({ children }: { children: ReactNode }) {
  return <div className="bm-cfg-rodape mt-4">{children}</div>;
}

/** Botão de ação do rodapé (mesmas classes do "Salvar agenda"). */
export function BotaoRodape({
  children,
  className = "",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...props} className={`bp-acao bm-cfg-salvar w-full text-sm disabled:opacity-50 ${className}`}>
      {children}
    </button>
  );
}

/** Cartão com ícone e título (como "Sua semana"). */
export function CartaoAgenda({
  icone: I,
  titulo,
  subtitulo,
  acao,
  id,
  className = "",
  nivel = "h3",
  children,
}: {
  icone?: Icone;
  /** Nível do título (h1 nas telas de aviso em página inteira). */
  nivel?: "h1" | "h2" | "h3";
  titulo?: ReactNode;
  subtitulo?: ReactNode;
  /** Algo à direita do título (selo, link). */
  acao?: ReactNode;
  id?: string;
  className?: string;
  children?: ReactNode;
}) {
  const idTitulo = id ? `${id}-titulo` : undefined;
  const Titulo = nivel;
  return (
    <section id={id} className={`bm-cfg-cartao ${className}`} aria-labelledby={titulo ? idTitulo : undefined}>
      {titulo ? (
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <Titulo id={idTitulo} className="bm-cfg-titulo">
              {I ? <I className="h-5 w-5 shrink-0" aria-hidden /> : null}
              {titulo}
            </Titulo>
            {subtitulo ? <p className="bm-cfg-texto-2 mt-0.5">{subtitulo}</p> : null}
          </div>
          {acao}
        </div>
      ) : null}
      {children ? <div className={titulo ? "mt-3" : ""}>{children}</div> : null}
    </section>
  );
}

/** Abas segmentadas em pílula (como "Horários | Dias e bloqueios"). */
export function AbasAgenda<T extends string>({
  abas,
  ativa,
  onTrocar,
  rotulo,
  idBase,
}: {
  abas: { id: T; rotulo: string; icone?: Icone }[];
  ativa: T;
  onTrocar: (id: T) => void;
  rotulo: string;
  idBase: string;
}) {
  const rolar = abas.length > 2;
  const trilho = useRef<HTMLDivElement>(null);
  // Abas que rolam: a aba ativa sempre à vista (ex.: o chat abre direto na aba Chat).
  useEffect(() => {
    const t = trilho.current;
    if (!rolar || !t) return;
    const el = t.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!el) return;
    const esq = el.getBoundingClientRect().left - t.getBoundingClientRect().left + t.scrollLeft;
    if (esq < t.scrollLeft || esq + el.offsetWidth > t.scrollLeft + t.clientWidth) {
      t.scrollLeft = Math.max(0, esq - (t.clientWidth - el.offsetWidth) / 2);
    }
  }, [ativa, rolar]);
  return (
    <div
      ref={trilho}
      className={`bm-cfg-abas${rolar ? " bm-cfg-abas-rolar" : ""}`}
      role="tablist"
      aria-label={rotulo}
      onKeyDown={(e) => {
        if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
        const i = abas.findIndex((a) => a.id === ativa);
        const prox = abas[(i + (e.key === "ArrowRight" ? 1 : abas.length - 1)) % abas.length];
        if (!prox) return;
        e.preventDefault();
        onTrocar(prox.id);
        document.getElementById(`${idBase}-aba-${prox.id}`)?.focus();
      }}
    >
      {abas.map(({ id, rotulo: r, icone: I }) => (
        <button
          key={id}
          type="button"
          role="tab"
          id={`${idBase}-aba-${id}`}
          aria-selected={ativa === id}
          aria-controls={`${idBase}-painel-${id}`}
          tabIndex={ativa === id ? 0 : -1}
          onClick={() => onTrocar(id)}
          className="bm-cfg-aba"
        >
          {I ? <I className="h-4 w-4 shrink-0" aria-hidden /> : null}
          {r}
        </button>
      ))}
    </div>
  );
}

/** Linha de lista com ícone, texto e chevron (como os dias de "Sua semana"). */
export function LinhaAgenda({
  icone: I,
  titulo,
  sub,
  selo,
  chevron = true,
  tom,
  ...props
}: {
  icone?: Icone;
  titulo: ReactNode;
  sub?: ReactNode;
  selo?: ReactNode;
  chevron?: boolean;
  /** Cor do quadrinho do ícone: padrão (acento), "ok" (verde), "alerta" (laranja), "perigo" (vermelho). */
  tom?: "ok" | "alerta" | "perigo";
} & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "title">) {
  const corIcone =
    tom === "ok"
      ? "!bg-emerald-600/12 !text-emerald-700 dark:!text-emerald-300"
      : tom === "alerta"
        ? "!bg-[var(--cfg-aviso-fundo)] !text-[var(--cfg-aviso-texto)]"
        : tom === "perigo"
          ? "!bg-[var(--cfg-erro-fundo)] !text-[var(--cfg-erro)]"
          : "";
  return (
    <button type="button" {...props} className={`bm-cfg-semana-linha min-h-[56px] ${props.className ?? ""}`}>
      {I ? (
        <span className={`bm-cfg-semana-dia ${corIcone}`} aria-hidden>
          <I className="h-[18px] w-[18px]" />
        </span>
      ) : null}
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{titulo}</span>
        {sub ? <span className="block bm-cfg-texto-2 text-xs mt-0.5">{sub}</span> : null}
      </span>
      {selo}
      {chevron ? <ChevronRight className="h-4 w-4 shrink-0 bm-cfg-texto-2" aria-hidden /> : null}
    </button>
  );
}

/** Rótulo + campo no padrão dos campos da agenda (bm-cfg-rotulo + bp-entrada bm-cfg-campo). */
export function CampoAgenda({
  rotulo,
  ajuda,
  htmlFor,
  children,
}: {
  rotulo: ReactNode;
  ajuda?: ReactNode;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div>
      <label htmlFor={htmlFor} className="bm-cfg-rotulo mb-1">
        {rotulo}
      </label>
      {children}
      {ajuda ? <p className="bm-cfg-texto-2 text-xs mt-1">{ajuda}</p> : null}
    </div>
  );
}

/** Classes de campo de texto da agenda. */
export const CAMPO = "bp-entrada bm-cfg-campo w-full border";
/** Área de texto da agenda (mesma borda/raio, altura livre). */
export const AREA = "bp-entrada bm-cfg-campo w-full border";

/**
 * Aviso em página inteira da sala (não encontrada, sessão expirada,
 * pagamento pendente, trava): cartão da agenda + ações empilhadas.
 */
export function AvisoTelaConsulta({
  lado,
  id,
  icone,
  titulo,
  detalhe,
  papel = "alert",
  children,
}: {
  lado: Lado;
  id: string;
  icone: Icone;
  titulo: string;
  detalhe: ReactNode;
  papel?: "alert" | "status";
  children?: ReactNode;
}) {
  return (
    <div className={`${classesAgenda(lado, true)} min-h-[100dvh] flex items-center justify-center p-5`}>
      <div role={papel} className="w-full max-w-[26rem] space-y-3">
        <CartaoAgenda id={id} nivel="h1" icone={icone} titulo={titulo} subtitulo={detalhe} />
        {children}
      </div>
    </div>
  );
}
