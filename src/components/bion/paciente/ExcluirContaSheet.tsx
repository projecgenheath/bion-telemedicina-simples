"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { useVoltarFecha } from "./useVoltarFecha";
import { useFocoDialogo } from "./useFocoDialogo";
import { useArrastarFechar } from "./useArrastarFechar";
import {
  PALAVRA_CONFIRMACAO_EXCLUSAO,
  PRAZO_CONCLUSAO_PEDIDO_DIAS,
  confirmacaoExclusaoValida,
} from "@/lib/exclusao-conta-logica";

/**
 * Folha "Excluir minha conta" (LGPD art. 18, VI). Explica o que acontece,
 * mostra as pendências do servidor (GET /api/paciente/conta), pede a palavra
 * EXCLUIR e a senha. Só chama onExcluida depois do sucesso no servidor (que já
 * encerrou a sessão); quem chama limpa o estado e manda para /entrar.
 */
export function ExcluirContaSheet({ onFechar, onExcluida }: { onFechar: () => void; onExcluida: () => void }) {
  const [motivos, setMotivos] = useState<string[] | null>(null);
  const [erroCarga, setErroCarga] = useState(false);
  const [confirmacao, setConfirmacao] = useState("");
  const [senha, setSenha] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  // Pedido registrado no servidor sem exclusão imediata: "pendente" (há
  // pendências; a sessão continua) ou "falha" (sessão já encerrada).
  const [registrado, setRegistrado] = useState<{ tipo: "pendente" | "falha"; texto: string } | null>(null);
  // M-07: recarregar as pendências pelo próprio erro, sem "feche e tente de novo".
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    let vivo = true;
    fetch("/api/paciente/conta")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: { motivos?: string[] }) => vivo && setMotivos(j.motivos ?? []))
      .catch(() => vivo && setErroCarga(true));
    return () => {
      vivo = false;
    };
  }, [tentativa]);

  const bloqueada = (motivos?.length ?? 0) > 0;
  const pode = motivos !== null && !registrado && confirmacaoExclusaoValida(confirmacao) && senha.length > 0 && !enviando;

  const excluir = async () => {
    if (!pode) return;
    setEnviando(true);
    setErro(null);
    try {
      const r = await fetch("/api/paciente/conta", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmacao, senha }),
      });
      const j = (await r.json().catch(() => ({}))) as { erro?: string; motivos?: string[]; pedidoRegistrado?: boolean };
      if (r.ok) {
        onExcluida();
        return;
      }
      if (r.status === 409 && j.motivos) setMotivos(j.motivos);
      if (j.pedidoRegistrado) {
        setRegistrado({ tipo: r.status === 409 ? "pendente" : "falha", texto: j.erro ?? "Seu pedido de exclusão foi registrado." });
        setSenha("");
        setEnviando(false);
        return;
      }
      setErro(j.erro ?? "Não foi possível excluir a conta agora. Tente novamente.");
    } catch {
      setErro("Falha de conexão. Tente novamente.");
    }
    setEnviando(false);
  };

  const fechar = () => {
    if (!enviando) onFechar();
  };
  const ref = useRef<HTMLDivElement>(null);
  useVoltarFecha(true, fechar);
  useFocoDialogo(true, fechar, ref);
  const painelRef = useRef<HTMLDivElement>(null);
  useArrastarFechar(painelRef, fechar, () => !enviando);

  return (
    <div ref={ref} className="bpp-sheet-raiz bp2-sheet bp2-sheet-e5 bp2-v2 absolute inset-0 z-[80] flex items-end justify-center" role="dialog" aria-modal="true" aria-labelledby="titulo-excluir-conta">
      <button type="button" className="absolute inset-0 bpp-sheet-veu" aria-label="Fechar" onClick={fechar} />
      <div ref={painelRef} className="bpp-animar bpp-sheet-painel relative w-full max-w-lg max-h-[92svh] overflow-y-auto rounded-t-3xl bpp-sheet border-t bpp-sheet-borda px-5 pt-3 pb-8 shadow-[0_-12px_40px_rgba(2,8,26,0.35)]">
        <div data-arrastar className="-mx-5 -mt-3 mb-1 px-5 pt-3 pb-3 touch-none"><div className="mx-auto h-1.5 w-12 rounded-full bpp-sheet-alca" aria-hidden /></div>
        <h2 data-arrastar id="titulo-excluir-conta" className="text-lg font-bold bp2-perigo-t">Excluir minha conta</h2>

        <div className="mt-4 rounded-2xl border bpp-sheet-borda bpp-sheet-cartao p-4 text-sm bpp-sheet-suave space-y-2">
          <p>
            <strong className="bpp-sheet-forte">Esta ação não pode ser desfeita.</strong> Você perde o acesso ao app e
            não poderá entrar de novo com este e-mail.
          </p>
          <p>
            Seus dados pessoais (nome, e-mail, CPF, telefone, data de nascimento, foto e dados de cadastro) serão
            anonimizados, e os lembretes, notificações e chamados de suporte serão apagados.
          </p>
          <p>
            O seu prontuário (consultas, triagens, receitas, exames e conversas com os médicos) é guardado por 20
            anos, como manda a lei (Lei 13.787/2018), mas sem o seu nome.
          </p>
          <p>Antes de excluir, consultas ativas e reembolsos em andamento precisam estar resolvidos.</p>
        </div>

        {motivos === null && !erroCarga ? (
          <p className="mt-4 text-sm bpp-sheet-suave inline-flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Verificando pendências…
          </p>
        ) : null}
        {erroCarga ? (
          <div className="mt-4 rounded-2xl border border-red-400/30 bg-red-500/10 p-3 text-sm text-red-900 dark:text-red-100" role="alert">
            <p>Não consegui verificar suas pendências agora.</p>
            <button
              type="button"
              onClick={() => {
                setErroCarga(false);
                setTentativa((t) => t + 1);
              }}
              className="mt-2 rounded-xl border border-red-400/40 px-3 py-2 text-xs font-bold"
            >
              Tentar de novo
            </button>
          </div>
        ) : null}
        {bloqueada ? (
          <div className="mt-4 rounded-2xl border border-amber-400/40 bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-100" role="alert">
            <p className="font-bold">Ainda não dá para excluir a conta agora:</p>
            <ul className="list-disc pl-5 mt-1">
              {motivos!.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
            {!registrado ? (
              <p className="mt-2">
                Se quiser, confirme abaixo para registrar o pedido. Assim que as pendências forem resolvidas, a BION conclui a
                exclusão em até {PRAZO_CONCLUSAO_PEDIDO_DIAS} dias.
              </p>
            ) : null}
          </div>
        ) : null}

        {registrado ? (
          <div className="mt-4 rounded-2xl border bpp-sheet-borda bpp-sheet-cartao p-3 text-sm" role="status">
            {registrado.texto}
          </div>
        ) : null}

        {motivos !== null && !registrado ? (
          <>
            <label htmlFor="confirmar-exclusao" className="block text-xs font-bold mt-4 mb-2 bpp-sheet-suave">
              Digite {PALAVRA_CONFIRMACAO_EXCLUSAO} (em maiúsculas) para confirmar
            </label>
            <input
              id="confirmar-exclusao"
              value={confirmacao}
              onChange={(e) => setConfirmacao(e.target.value)}
              autoComplete="off"
              autoCapitalize="characters"
              disabled={enviando}
              aria-invalid={confirmacao.trim().length > 0 && !confirmacaoExclusaoValida(confirmacao)}
              aria-describedby={
                confirmacao.trim().length > 0 && !confirmacaoExclusaoValida(confirmacao) ? "exclusao-dica" : undefined
              }
              className="w-full rounded-xl border bpp-sheet-borda p-3 text-base bpp-sheet-campo"
            />
            {/* M-06: antes a palavra em minúsculas só deixava o botão apagado,
                sem dizer o motivo. */}
            {confirmacao.trim().length > 0 && !confirmacaoExclusaoValida(confirmacao) ? (
              <p id="exclusao-dica" className="mt-1 text-xs text-red-700 dark:text-red-300">
                A palavra precisa ser exatamente {PALAVRA_CONFIRMACAO_EXCLUSAO}, com letras maiúsculas.
              </p>
            ) : null}
            <label htmlFor="senha-exclusao" className="block text-xs font-bold mt-3 mb-2 bpp-sheet-suave">
              Sua senha
            </label>
            <input
              id="senha-exclusao"
              type="password"
              value={senha}
              onChange={(e) => setSenha(e.target.value)}
              autoComplete="current-password"
              disabled={enviando}
              className="w-full rounded-xl border bpp-sheet-borda p-3 text-base bpp-sheet-campo"
            />
          </>
        ) : null}

        {erro ? (
          <div className="mt-3 rounded-2xl border border-red-400/30 bg-red-500/10 p-3 text-sm text-red-900 dark:text-red-100" role="alert">
            {erro}
          </div>
        ) : null}

        <div className="flex gap-2 mt-5">
          <button
            type="button"
            onClick={registrado?.tipo === "falha" ? onExcluida : fechar}
            disabled={enviando}
            className="bion-toque flex-1 py-3 rounded-xl border bpp-sheet-borda text-sm font-semibold disabled:opacity-40"
          >
            {registrado?.tipo === "falha" ? "Ir para o login" : registrado ? "Fechar" : "Voltar"}
          </button>
          {registrado ? null : <button
            type="button"
            onClick={() => void excluir()}
            disabled={!pode}
            className="bion-toque flex-1 py-3 rounded-xl bp2-botao-perigo text-sm font-bold disabled:opacity-40 inline-flex items-center justify-center gap-2"
          >
            {enviando ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : null}
            {bloqueada ? "Registrar pedido de exclusão" : "Excluir conta"}
          </button>}
        </div>
      </div>
    </div>
  );
}
