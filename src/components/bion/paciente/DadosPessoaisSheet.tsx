"use client";

import { useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useBion } from "@/lib/bion-store";
import { digitosCpf, formatarCpfExibicao, mascararCpfDigitacao } from "@/lib/cpf";
// validar-perfil é um módulo PURO (sem "server-only"; deps isomórficas):
// a mesma validarCpf do servidor valida aqui p/ erro imediato, e o
// servidor revalida no PATCH /api/perfil (autoritativo).
import { validarCpf, validarTelefone } from "@/lib/server/validar-perfil";
import { mascararTelefoneDigitacao } from "@/lib/telefone";
import { hojeIsoSaoPaulo, type ComDataNascimento } from "@/lib/idade";
import { useVoltarFecha } from "./useVoltarFecha";
import { useFocoDialogo } from "./useFocoDialogo";
import { useArrastarFechar } from "./useArrastarFechar";

/**
 * Janela de edição dos dados do Perfil (fase 3), com Salvar e Cancelar.
 * Abre ao tocar numa linha de "Dados pessoais" ou em "Editar" do cartão de
 * saúde; o campo tocado recebe o foco. Segue o tema (Clean/Dark) e envia
 * só os campos alterados — mesmas regras do formulário antigo do Perfil.
 */

export type CampoPerfil =
  | "cpf"
  | "dataNascimento"
  | "telefone"
  | "profissao"
  | "estadoCivil"
  | "genero"
  | "tipoSanguineo"
  | "alergias"
  | "comorbidades";

const ESTADOS_CIVIS = ["Solteiro(a)", "Casado(a)", "Divorciado(a)", "Viúvo(a)", "União estável"];
/** Mesmos rótulos usados no restante do app (GENEROS_MEDICO, dados-pessoais do médico). */
const GENEROS = ["Feminino", "Masculino", "Outro", "Prefiro não informar"];
/** Mesma lista do servidor (lib/server/validar-perfil.ts). */
const TIPOS_SANGUINEOS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];

const lista = (v: string) => v.split(",").map((s) => s.trim()).filter(Boolean);

export function DadosPessoaisSheet({ campoInicial, onFechar }: { campoInicial?: CampoPerfil; onFechar: () => void }) {
  const { pacientePerfil, atualizarPacientePerfil } = useBion();
  const dataNascimento = (pacientePerfil as (typeof pacientePerfil & ComDataNascimento) | undefined)?.dataNascimento ?? "";
  // CPF: espelha a regra do servidor (cpfPodeSerAlterado, M4) — com um CPF
  // VÁLIDO já gravado, o campo é somente leitura (correção só pelo suporte);
  // sem CPF ou com valor legado inválido, dá para definir/corrigir aqui.
  const cpfSalvo = pacientePerfil?.cpf ?? "";
  const cpfValidoSalvo = validarCpf(cpfSalvo);
  const cpfTravado = cpfValidoSalvo.ok && cpfValidoSalvo.valor !== "";
  const cpfInicial = cpfTravado ? "" : mascararCpfDigitacao(cpfSalvo);
  const [cpf, setCpf] = useState(cpfInicial);
  const [salvando, setSalvando] = useState(false);
  // B18: erro do telefone mora no campo (não só no toast do Salvar).
  const [erroTelefone, setErroTelefone] = useState("");
  // CPF inválido: a regra não muda (só salva com CPF válido); o erro passa a
  // morar no campo, que recebe o foco e entra na tela.
  const [erroCpf, setErroCpf] = useState("");
  const cpfRef = useRef<HTMLInputElement | null>(null);
  const [form, setForm] = useState({
    dataNascimento,
    telefone: mascararTelefoneDigitacao(pacientePerfil?.telefone ?? ""),
    profissao: pacientePerfil?.profissao ?? "",
    estadoCivil: pacientePerfil?.estadoCivil ?? "",
    genero: pacientePerfil?.genero ?? "",
    tipoSanguineo: pacientePerfil?.tipoSanguineo ?? "",
    alergias: (pacientePerfil?.alergias ?? []).join(", "),
    comorbidades: (pacientePerfil?.comorbidades ?? []).join(", "),
  });
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  // B21: fechar por voltar/ESC/arrastar/Cancelar com conteúdo não salvo
  // pede confirmação — antes o texto digitado era descartado em silêncio.
  const sujo =
    (!cpfTravado && cpf !== cpfInicial) ||
    form.dataNascimento !== dataNascimento ||
    form.telefone !== mascararTelefoneDigitacao(pacientePerfil?.telefone ?? "") ||
    form.profissao !== (pacientePerfil?.profissao ?? "") ||
    form.estadoCivil !== (pacientePerfil?.estadoCivil ?? "") ||
    form.genero !== (pacientePerfil?.genero ?? "") ||
    form.tipoSanguineo !== (pacientePerfil?.tipoSanguineo ?? "") ||
    form.alergias !== (pacientePerfil?.alergias ?? []).join(", ") ||
    form.comorbidades !== (pacientePerfil?.comorbidades ?? []).join(", ");

  const fechar = () => {
    if (salvando) return;
    if (sujo && !window.confirm("Descartar as alterações não salvas?")) return;
    onFechar();
  };
  const raizRef = useRef<HTMLDivElement>(null);
  useVoltarFecha(true, fechar);
  useFocoDialogo(true, fechar, raizRef);
  const painelRef = useRef<HTMLFormElement>(null);
  useArrastarFechar(painelRef, fechar);

  // Foca o campo tocado (depois do foco inicial do diálogo, que vai no "Cancelar").
  const focarCampo = (el: HTMLElement | null, campo: CampoPerfil) => {
    if (el && campo === campoInicial && !el.dataset.focado) {
      el.dataset.focado = "1";
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          // O foco inicial do diálogo (no "Cancelar", lá embaixo) rola a janela até o fim.
          // Volta ao topo, para o título continuar à vista, e só rola se o campo não couber.
          const painel = el.closest<HTMLElement>(".bpp-sheet-painel");
          if (painel) painel.scrollTop = 0;
          el.focus({ preventScroll: true });
          el.scrollIntoView({ block: "nearest" });
        }),
      );
    }
  };

  const salvar = async () => {
    if (salvando) return;
    // B18: telefone inválido é barrado NO CAMPO, antes do patch único —
    // antes o servidor rejeitava tudo no Salvar com erro genérico e a
    // edição inteira (nome, profissão…) ficava presa a um telefone errado.
    // A folha continua aberta com tudo o que foi digitado.
    if (form.telefone.trim()) {
      const tel = validarTelefone(form.telefone);
      if (!tel.ok) {
        setErroTelefone(tel.erro);
        toast.error(tel.erro);
        return;
      }
    }
    setErroTelefone("");
    const novo = {
      dataNascimento: form.dataNascimento || null,
      telefone: form.telefone.trim(),
      profissao: form.profissao.trim(),
      estadoCivil: form.estadoCivil,
      genero: form.genero,
      tipoSanguineo: form.tipoSanguineo,
      alergias: lista(form.alergias),
      comorbidades: lista(form.comorbidades),
    };
    const atual = {
      dataNascimento: dataNascimento || null,
      telefone: pacientePerfil?.telefone ?? "",
      profissao: pacientePerfil?.profissao ?? "",
      estadoCivil: pacientePerfil?.estadoCivil ?? "",
      genero: pacientePerfil?.genero ?? "",
      tipoSanguineo: pacientePerfil?.tipoSanguineo ?? "",
      alergias: pacientePerfil?.alergias ?? [],
      comorbidades: pacientePerfil?.comorbidades ?? [],
    };
    const alterado = (Object.keys(novo) as (keyof typeof novo)[]).filter(
      (k) => JSON.stringify(novo[k]) !== JSON.stringify(atual[k]),
    )
      // O servidor não aceita tipo sanguíneo vazio: "Não sei" só não envia.
      .filter((k) => !(k === "tipoSanguineo" && !novo.tipoSanguineo));
    // CPF só entra no patch quando o perfil não tem CPF válido e o paciente
    // digitou um (a partir do vazio ou corrigindo um legado inválido).
    // Validado aqui com a validarCpf do servidor p/ o erro aparecer na hora;
    // trava e duplicidade são do servidor (409 vira toast do `api`).
    let cpfPatch: string | undefined;
    if (!cpfTravado && digitosCpf(cpf).length > 0) {
      const r = validarCpf(cpf);
      if (!r.ok) {
        const msg = "CPF inválido. Confira os 11 dígitos para salvar.";
        setErroCpf(msg);
        toast.error(msg);
        const el = cpfRef.current;
        if (el) {
          el.focus({ preventScroll: true });
          el.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
        }
        return;
      }
      cpfPatch = r.valor;
      setErroCpf("");
    }
    if (!alterado.length && cpfPatch === undefined) {
      onFechar();
      return;
    }
    const patch = {
      ...Object.fromEntries(alterado.map((k) => [k, novo[k]])),
      ...(cpfPatch !== undefined ? { cpf: cpfPatch } : {}),
    };
    setSalvando(true);
    // Em erro, o toast vem do `api` e a janela continua aberta com o que foi digitado.
    const ok = await atualizarPacientePerfil(patch);
    setSalvando(false);
    if (ok) {
      toast.success("Perfil atualizado.");
      onFechar();
    }
  };

  // M-08: 16 px evita o zoom automático do Safari no iOS ao focar o campo.
  const campo = "bpp-sheet-campo mt-1 w-full rounded-xl border px-4 py-3 text-base";
  const rotulo = "text-xs font-bold bpp-sheet-suave";

  return (
    <div ref={raizRef} className="bpp-sheet-raiz bp2-sheet bp2-v2 absolute inset-0 z-[80] flex items-end justify-center" role="dialog" aria-modal="true" aria-labelledby="titulo-dados-pessoais">
      <button type="button" tabIndex={-1} aria-hidden="true" className="absolute inset-0 bpp-sheet-veu cursor-default" onClick={fechar} />
      <form
        ref={painelRef}
        onSubmit={(e) => {
          e.preventDefault();
          void salvar();
        }}
        className="bpp-sheet-painel relative w-full max-w-lg max-h-[92svh] overflow-y-auto rounded-t-3xl bpp-sheet border-t bpp-sheet-borda px-5 pt-3 pb-8 shadow-[0_-12px_40px_rgba(2,8,26,0.35)]"
      >
        <div data-arrastar className="-mx-5 -mt-3 mb-1 pt-3 pb-3 touch-none"><div className="bpp-animar mx-auto h-1.5 w-12 rounded-full bpp-sheet-alca" aria-hidden /></div>
        <h2 data-arrastar id="titulo-dados-pessoais" className="text-lg font-bold">Editar meus dados</h2>
        <p className="text-sm bpp-sheet-suave mt-1">Seu médico vê estes dados antes da consulta.</p>

        <fieldset className="mt-5 space-y-3" disabled={salvando}>
          <legend className="text-xs font-bold uppercase tracking-wider bpp-sheet-suave mb-1">Dados pessoais</legend>
          <label className="block">
            <span className={rotulo}>CPF</span>
            {cpfTravado ? (
              <>
                <input value={formatarCpfExibicao(cpfSalvo)} readOnly aria-readonly="true" className={`${campo} opacity-75`} />
                <span className="block mt-1 text-xs opacity-75">
                  CPF é seu documento de identificação. Para corrigir, fale com o suporte.
                </span>
              </>
            ) : (
              <>
                <input
                  ref={(el) => {
                    cpfRef.current = el;
                    focarCampo(el, "cpf");
                  }}
                  value={cpf}
                  onChange={(e) => {
                    setCpf(mascararCpfDigitacao(e.target.value));
                    if (erroCpf) setErroCpf("");
                  }}
                  placeholder="000.000.000-00"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={14}
                  aria-invalid={erroCpf ? true : undefined}
                  aria-describedby={erroCpf ? "erro-cpf" : undefined}
                  className={`${campo} ${erroCpf ? "bp2-campo-erro" : ""}`}
                />
                {erroCpf ? (
                  <span id="erro-cpf" role="alert" className="block mt-1 text-xs font-semibold text-red-700 dark:text-red-300">
                    {erroCpf}
                  </span>
                ) : null}
              </>
            )}
          </label>
          <label className="block">
            <span className={rotulo}>Data de nascimento</span>
            <input ref={(el) => focarCampo(el, "dataNascimento")} type="date" value={form.dataNascimento} onChange={set("dataNascimento")} min="1900-01-01" max={hojeIsoSaoPaulo()} autoComplete="bday" className={campo} />
          </label>
          <label className="block">
            <span className={rotulo}>Telefone</span>
            <input
              ref={(el) => focarCampo(el, "telefone")}
              value={form.telefone}
              onChange={(e) => {
                setForm((f) => ({ ...f, telefone: mascararTelefoneDigitacao(e.target.value) }));
                if (erroTelefone) setErroTelefone("");
              }}
              onBlur={() => {
                if (!form.telefone.trim()) return setErroTelefone("");
                const tel = validarTelefone(form.telefone);
                setErroTelefone(tel.ok ? "" : tel.erro);
              }}
              placeholder="(11) 91234-5678"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              maxLength={15}
              aria-invalid={erroTelefone ? true : undefined}
              aria-describedby={erroTelefone ? "erro-telefone" : undefined}
              className={`${campo} ${erroTelefone ? "bp2-campo-erro" : ""}`}
            />
            {erroTelefone ? (
              <span id="erro-telefone" role="alert" className="block mt-1 text-xs font-semibold text-red-700 dark:text-red-300">
                {erroTelefone}
              </span>
            ) : null}
          </label>
          <label className="block">
            <span className={rotulo}>Profissão</span>
            <input ref={(el) => focarCampo(el, "profissao")} value={form.profissao} onChange={set("profissao")} placeholder="Ex.: professora" maxLength={80} className={campo} />
          </label>
          <label className="block">
            <span className={rotulo}>Estado civil</span>
            <select ref={(el) => focarCampo(el, "estadoCivil")} value={form.estadoCivil} onChange={set("estadoCivil")} className={campo}>
              <option value="">Prefiro não informar</option>
              {ESTADOS_CIVIS.map((o) => (
                <option key={o} value={o}>{o}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className={rotulo}>Sexo</span>
            <select ref={(el) => focarCampo(el, "genero")} value={form.genero} onChange={set("genero")} className={campo}>
              {/* Como no tipo sanguíneo: com valor salvo, "" não é oferecido
                  (não dá para "desinformar" por esta folha). */}
              {pacientePerfil?.genero ? null : <option value="">Prefiro não informar</option>}
              {GENEROS.map((o) => (
                <option key={o} value={o}>{o}</option>
              ))}
              {pacientePerfil?.genero && !GENEROS.includes(pacientePerfil.genero) ? (
                <option value={pacientePerfil.genero}>{pacientePerfil.genero}</option>
              ) : null}
            </select>
          </label>
        </fieldset>

        <fieldset className="mt-6 space-y-3" disabled={salvando}>
          <legend className="text-xs font-bold uppercase tracking-wider bpp-sheet-suave mb-1">Saúde</legend>
          <label className="block">
            <span className={rotulo}>Tipo sanguíneo</span>
            <select ref={(el) => focarCampo(el, "tipoSanguineo")} value={form.tipoSanguineo} onChange={set("tipoSanguineo")} className={campo}>
              {/* B22: com tipo salvo, "Não sei" (value="") NÃO é oferecido —
                  o servidor não aceita remover o tipo e a folha fechava sem
                  salvar e sem avisar, mantendo o tipo antigo. */}
              {pacientePerfil?.tipoSanguineo ? null : <option value="">Não sei</option>}
              {TIPOS_SANGUINEOS.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
            {pacientePerfil?.tipoSanguineo ? (
              <span className="block mt-1 text-xs opacity-75">
                O tipo sanguíneo salvo não pode ser removido aqui. Para corrigir, escolha outro tipo ou fale com a equipe.
              </span>
            ) : null}
          </label>
          <label className="block">
            <span className={rotulo}>Alergias</span>
            <input ref={(el) => focarCampo(el, "alergias")} value={form.alergias} onChange={set("alergias")} placeholder="Separe por vírgula. Ex.: dipirona, camarão" className={campo} />
          </label>
          <label className="block">
            <span className={rotulo}>Comorbidades</span>
            <input ref={(el) => focarCampo(el, "comorbidades")} value={form.comorbidades} onChange={set("comorbidades")} placeholder="Separe por vírgula. Ex.: hipertensão" className={campo} />
          </label>
          <p className="text-xs opacity-75">Medicamentos em uso ficam em <strong>Sua saúde</strong>, na lista de medicamentos.</p>
        </fieldset>

        <div className="flex gap-2 mt-6">
          <button type="button" onClick={fechar} disabled={salvando} aria-label="Cancelar e fechar" className="bion-toque flex-1 min-h-12 rounded-xl border bpp-sheet-borda text-sm font-semibold disabled:opacity-40">
            Cancelar
          </button>
          <button type="submit" disabled={salvando} className="bion-toque flex-1 min-h-12 rounded-xl bpp-sheet-primario text-sm font-bold disabled:opacity-40 inline-flex items-center justify-center gap-2">
            {salvando ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : null}
            {salvando ? "Salvando…" : "Salvar"}
          </button>
        </div>
      </form>
    </div>
  );
}
