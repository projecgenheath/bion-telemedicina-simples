"use client";

import { useRef, useState, type ReactNode, type InputHTMLAttributes } from "react";
import { ArrowLeft, ArrowUpRight, Eye, EyeOff, ShieldCheck } from "lucide-react";
import { Logo } from "@/components/bion/brand";
import { poppinsPaciente } from "@/components/bion/paciente/inicio/fonte-paciente";
import {
  TEXTO_MARKETING_OPTIN,
  URL_POLITICA_PRIVACIDADE,
  URL_TERMOS_POR_PERFIL,
  type PerfilAceite,
} from "@/lib/aceite-termos";
import "@/components/bion/paciente/paciente-v2.css";
import "./acesso.css";

/** Casca das telas de login e cadastro: tokens do app novo, tema do aparelho. */
export function MolduraAcesso({
  children,
  onVoltar,
  rotuloVoltar = "Voltar",
}: {
  children: ReactNode;
  onVoltar?: (() => void) | null;
  rotuloVoltar?: string;
}) {
  return (
    <div className={poppinsPaciente.variable}>
      <div className="bp2-app bac-raiz">
        <div className="bp2-v2 bac-coluna">
          <header className="bac-topo">
            {onVoltar ? (
              <button type="button" className="bac-voltar" onClick={onVoltar} aria-label={rotuloVoltar}>
                <ArrowLeft className="h-5 w-5" aria-hidden />
              </button>
            ) : (
              <span className="bac-topo-espaco" aria-hidden />
            )}
            <Logo size="sm" />
            <span className="bac-topo-espaco" aria-hidden />
          </header>
          <main className="flex flex-1 flex-col">{children}</main>
          <p className="bac-rodape mt-8 flex items-center justify-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden />
            Conexão segura. Seus dados de saúde seguem a LGPD.
          </p>
        </div>
      </div>
    </div>
  );
}

export function Etiqueta({ children }: { children: ReactNode }) {
  return (
    <span className="bac-etiqueta">
      <span className="bac-etiqueta-ponto" aria-hidden />
      {children}
    </span>
  );
}

export function Campo({
  id,
  rotulo,
  opcional,
  dica,
  erro,
  children,
}: {
  id: string;
  rotulo: string;
  opcional?: boolean;
  dica?: ReactNode;
  erro?: string | null;
  children: ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className="bac-rotulo">
        {rotulo} {opcional ? <span className="bac-rotulo-opcional">(opcional)</span> : null}
      </label>
      {children}
      {erro ? (
        <p id={`${id}-erro`} className="bac-erro-campo" role="alert">
          {erro}
        </p>
      ) : dica ? (
        <p id={`${id}-dica`} className="bac-dica">
          {dica}
        </p>
      ) : null}
    </div>
  );
}

/** Props de acessibilidade padrão de um campo com erro/dica. */
export function propsCampo(id: string, erro?: string | null, dica?: boolean) {
  return {
    id,
    "aria-invalid": erro ? (true as const) : undefined,
    "aria-describedby": erro ? `${id}-erro` : dica ? `${id}-dica` : undefined,
    className: "bac-entrada",
  };
}

export function EntradaSenha(props: InputHTMLAttributes<HTMLInputElement> & { id: string }) {
  const [ver, setVer] = useState(false);
  return (
    <div className="bac-senha">
      <input {...props} type={ver ? "text" : "password"} />
      <button
        type="button"
        className="bac-senha-olho"
        onClick={() => setVer((v) => !v)}
        aria-label={ver ? "Esconder senha" : "Mostrar senha"}
        aria-controls={props.id}
      >
        {ver ? <EyeOff className="h-5 w-5" aria-hidden /> : <Eye className="h-5 w-5" aria-hidden />}
      </button>
    </div>
  );
}

export function BotaoPrincipal({
  children,
  carregando,
  disabled,
  type = "submit",
  onClick,
}: {
  children: ReactNode;
  carregando?: boolean;
  disabled?: boolean;
  type?: "submit" | "button";
  onClick?: () => void;
}) {
  const ultimoToque = useRef(0);
  return (
    <button
      type={type}
      className="bac-botao"
      disabled={disabled || carregando}
      onClick={onClick}
      aria-busy={carregando || undefined}
      onPointerDown={(ev) => {
        // No celular o primeiro toque fecha o teclado e o botão sobe; o clique
        // cai no vazio. O pointerdown manda o formulário antes disso.
        if (ev.pointerType !== "touch" && ev.pointerType !== "pen") return;
        if (disabled || carregando) return;
        ev.preventDefault();
        const agora = Date.now();
        if (agora - ultimoToque.current < 700) return;
        ultimoToque.current = agora;
        const form = ev.currentTarget.form;
        if (type === "submit" && form) form.requestSubmit();
        else onClick?.();
      }}
    >
      <span>{carregando ? "Aguarde…" : children}</span>
      <span className="bac-bolinha" aria-hidden>
        <ArrowUpRight className="h-[1.1rem] w-[1.1rem]" />
      </span>
    </button>
  );
}

function IconeGoogle() {
  return (
    <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden focusable="false">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

export function BotaoGoogle({ onClick, carregando, texto = "Continuar com Google" }: { onClick: () => void; carregando?: boolean; texto?: string }) {
  return (
    <button type="button" className="bac-botao-google" onClick={onClick} disabled={carregando}>
      <IconeGoogle />
      <span>{carregando ? "Abrindo o Google…" : texto}</span>
    </button>
  );
}

export function Etapas({ atual, total, nomes }: { atual: number; total: number; nomes: string[] }) {
  return (
    <div className="space-y-2" aria-label={`Etapa ${atual + 1} de ${total}: ${nomes[atual]}`}>
      <div className="bac-etapas" aria-hidden>
        {Array.from({ length: total }, (_, i) => (
          <span key={i} className="bac-etapa" data-feita={i <= atual ? "sim" : "nao"} />
        ))}
      </div>
      <p className="bac-etapa-rotulo">
        Etapa {atual + 1} de {total} · <strong className="font-medium">{nomes[atual]}</strong>
      </p>
    </div>
  );
}

export function Chips<T extends string>({
  opcoes,
  valor,
  onMudar,
  rotulo,
  idErro,
}: {
  opcoes: readonly T[];
  valor: string;
  onMudar: (v: T) => void;
  rotulo: string;
  idErro?: string;
}) {
  return (
    <div className="bac-chips" role="radiogroup" aria-label={rotulo} aria-describedby={idErro}>
      {opcoes.map((o) => (
        <button key={o} type="button" role="radio" aria-checked={valor === o} className="bac-chip" onClick={() => onMudar(o)}>
          {o}
        </button>
      ))}
    </div>
  );
}

/**
 * Aceite obrigatório (Termos do perfil + Política de Privacidade) e opt-in de
 * marketing opcional — mesmos textos, links e versões do AceiteTermos.
 */
export function AceiteCadastro({
  perfil,
  aceitou,
  onAceitou,
  marketing,
  onMarketing,
  erro,
}: {
  perfil: PerfilAceite;
  aceitou: boolean;
  onAceitou: (v: boolean) => void;
  marketing: boolean;
  onMarketing: (v: boolean) => void;
  erro?: string | null;
}) {
  const base = `cad-aceite-${perfil.toLowerCase()}`;
  return (
    <div className="space-y-3">
      <div className="bac-aceite">
        <input
          id={`${base}-termos`}
          type="checkbox"
          checked={aceitou}
          onChange={(e) => onAceitou(e.target.checked)}
          aria-required="true"
          aria-invalid={erro ? true : undefined}
        />
        <label htmlFor={`${base}-termos`}>
          Li e aceito {perfil === "MEDICO" ? "o " : "os "}
          <a href={URL_TERMOS_POR_PERFIL[perfil]} target="_blank" rel="noopener noreferrer">
            {perfil === "MEDICO" ? "Contrato de Intermediação (Termos do Médico)" : "Termos de Uso"}
          </a>{" "}
          e a{" "}
          <a href={URL_POLITICA_PRIVACIDADE} target="_blank" rel="noopener noreferrer">
            Política de Privacidade
          </a>

        </label>
      </div>
      <div className="bac-aceite">
        <input id={`${base}-marketing`} type="checkbox" checked={marketing} onChange={(e) => onMarketing(e.target.checked)} />
        <label htmlFor={`${base}-marketing`}>
          {TEXTO_MARKETING_OPTIN} <span className="opacity-70">(opcional)</span>
        </label>
      </div>
      {erro ? (
        <p className="bac-erro-campo" role="alert">
          {erro}
        </p>
      ) : null}
    </div>
  );
}

export function AvisoErro({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <div id={id} role="alert" aria-live="assertive" className="bac-aviso bac-aviso-erro">
      {children}
    </div>
  );
}
