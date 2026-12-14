"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, RefreshCw } from "lucide-react";
import { Esqueleto, EstadoVazio } from "../ui/Estados";
import { useCamadasAdmin } from "../AdminShell";
import { useDadosAdmin } from "../dados";
import { contarPorCategoria, ROTULO_CATEGORIA, type CategoriaFila, type ItemFila } from "../metricas";
import { ItemResolvivel } from "./AcoesFila";

const ORDEM: CategoriaFila[] = ["validacao", "espera_medico", "evolucao_pendente", "nao_atendida", "desfecho", "renovacao", "reembolso", "repasse", "chamado", "sistema"];

/**
 * Fila de decisões com itens REAIS: médicos em validação, pacientes esperando o médico (espera
 * de 10 min ativa ou expirada sem escolha), pacientes esperando na sala com a evolução
 * anterior do médico em aberto, chamadas não
 * atendidas (toque recusado ou 3 tentativas expiradas, últimas 24 h), consultas sem
 * desfecho há mais de 24 h (abrem o "Corrigir desfecho"), reembolsos em
 * análise, repasses a pagar, chamados abertos e
 * eventos críticos de auditoria das últimas 24 h. Onde já existe decisão
 * (aprovar médico, reembolso, chamado, desfecho), o gesto resolve no card.
 * Pagar repasse não é gesto: o toque abre o módulo. Renovação, espera,
 * evolução, chamada não atendida e auditoria continuam só informativos
 * ou abrem o módulo.
 */
export function FilaPainel({ onAbrir, comTitulo = true }: { onAbrir: (view: string) => void; comTitulo?: boolean }) {
  const { fila, filaPronta, repasses, reembolsos, semDesfecho, naoAtendidas, esperas, evolucaoPendente, renovacoes, agora, atualizar, atualizando } = useDadosAdmin();
  const { fechar } = useCamadasAdmin();
  const [filtro, setFiltro] = useState<CategoriaFila | "tudo">("tudo");
  const contagem = contarPorCategoria(fila);
  const filtroValido = filtro === "tudo" || contagem[filtro] > 0 ? filtro : "tudo";
  const visiveis = filtroValido === "tudo" ? fila : fila.filter((i) => i.categoria === filtroValido);
  const errosFonte = [
    repasses.erro ? `Repasses: ${repasses.erro}` : null,
    reembolsos.erro ? `Reembolsos: ${reembolsos.erro}` : null,
    semDesfecho.erro ? `Sem desfecho: ${semDesfecho.erro}` : null,
    naoAtendidas.erro ? `Chamadas não atendidas: ${naoAtendidas.erro}` : null,
    esperas.erro ? `Paciente esperando médico: ${esperas.erro}` : null,
    evolucaoPendente.erro ? `Evolução pendente: ${evolucaoPendente.erro}` : null,
    renovacoes.erro ? `Renovações: ${renovacoes.erro}` : null,
  ].filter(Boolean) as string[];

  const abrir = (i: ItemFila) => {
    if (!i.destino) return;
    // Avisa a casca que a tela vai navegar: ela tira o #fila sem andar no
    // histórico (o `history.back()` cancelava a navegação e o item não abria).
    fechar(true);
    onAbrir(i.destino);
  };

  return (
    <div className="px-4 lg:px-0 pt-[max(1.25rem,env(safe-area-inset-top))] lg:pt-0 pb-28 lg:pb-4">
      {comTitulo ? (
        <div className="flex items-center gap-2 mb-4">
          <h2 className="text-xl font-semibold flex-1">Fila de decisões</h2>
          <button type="button" onClick={() => void atualizar()} disabled={atualizando} className="ba-icone-botao" aria-label={atualizando ? "Atualizando…" : "Atualizar a fila"}>
            <RefreshCw className={`w-5 h-5 ${atualizando ? "motion-safe:animate-spin" : ""}`} aria-hidden />
          </button>
        </div>
      ) : null}

      {fila.length > 0 ? (
        <div className="flex flex-wrap gap-2 mb-2" role="group" aria-label="Filtrar a fila">
          {(["tudo", ...ORDEM] as const)
            .filter((c) => c === "tudo" || contagem[c] > 0)
            .map((c) => (
              <button
                key={c}
                type="button"
                aria-pressed={filtroValido === c}
                onClick={() => setFiltro(c)}
                className={`ba-botao !min-h-9 !px-3 !text-xs shrink-0 ${filtroValido === c ? "ba-botao-primario" : "ba-botao-secundario"}`}
              >
                {c === "tudo" ? `Tudo · ${fila.length}` : `${ROTULO_CATEGORIA[c]} · ${contagem[c]}`}
              </button>
            ))}
        </div>
      ) : null}

      {errosFonte.length ? (
        <div className="ba-card mb-3" data-tom="critico" data-denso="true" role="alert">
          <div className="flex items-start gap-2 text-sm">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" style={{ color: "var(--ba-critico)" }} aria-hidden />
            <div className="flex-1 min-w-0">
              <p className="font-bold">Parte da fila não carregou</p>
              {errosFonte.map((e) => (
                <p key={e} className="ba-texto-2 break-words">{e}</p>
              ))}
            </div>
            <button type="button" onClick={() => void atualizar()} disabled={atualizando} className="ba-botao ba-botao-secundario !min-h-9 !px-3 !text-xs shrink-0">
              Tentar de novo
            </button>
          </div>
        </div>
      ) : null}

      {!filaPronta && fila.length === 0 ? (
        <Esqueleto variante="lista" quantidade={3} rotulo="Carregando a fila…" />
      ) : visiveis.length === 0 ? (
        errosFonte.length ? null : (
          <EstadoVazio icone={CheckCircle2} tom="ok" titulo="Tudo em ordem por aqui" texto="Nenhuma decisão pendente agora." />
        )
      ) : (
        <ul className="space-y-2.5" aria-label="Itens pendentes">
          {visiveis.map((i) => (
            <li key={i.chave}>
              <ItemResolvivel item={i} agora={agora} onAbrir={() => abrir(i)} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

