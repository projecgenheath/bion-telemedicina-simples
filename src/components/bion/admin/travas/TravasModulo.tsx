"use client";

import { Lock, ShieldAlert } from "lucide-react";
import { CardAdmin } from "../ui/CardAdmin";
import { ChipEstado } from "../ui/ChipEstado";
import { EstadoErro, Esqueleto } from "../ui/Estados";
import { TelaModulo } from "../ui/TelaModulo";
import { useRecurso } from "../repasses/recurso";
import type { EstadoTravas } from "@/lib/server/travas-admin";
import type { SaudeStripe } from "@/lib/server/stripe-saude";
import type { TarefaAgenda } from "./agenda";

type Resposta = {
  travas: EstadoTravas;
  vercelJsonTemCrons: boolean;
  tarefas: TarefaAgenda[];
  nota: string;
};

const MODO: Record<EstadoTravas["modoCobranca"], string> = {
  plataforma: "Plataforma: cobra na conta da BION, sem divisão no Stripe.",
  destino: "Destino: cobra na plataforma e transfere para a conta do médico.",
  direta: "Direta: cobra na conta do médico.",
  padrao_plataforma: "Variável vazia: o código trata como cobrança na plataforma (modelo 21/11).",
  nao_reconhecido: "Valor da variável não reconhecido. O código trata como cobrança direta.",
};

const CHAVE: Record<EstadoTravas["classeChave"], { rotulo: string; texto: string; tom: "ok" | "atencao" | "critico" | "neutro" }> = {
  ausente: { rotulo: "Sem chave", texto: "Não há chave do Stripe neste servidor.", tom: "neutro" },
  teste: { rotulo: "Modo teste", texto: "A chave é de teste. Nenhum cartão é cobrado de verdade.", tom: "ok" },
  live: { rotulo: "Modo live (cobrança real)", texto: "A chave é live. Os pagamentos, reembolsos e transferências são reais.", tom: "atencao" },
  outra: { rotulo: "Chave não reconhecida", texto: "A chave não começa com o prefixo de teste nem de live. O Stripe fica recusado até corrigir.", tom: "critico" },
};

function SaudeConta() {
  const r = useRecurso<SaudeStripe>("/api/admin/stripe/saude");
  const s = r.dados;
  const c = s?.conta;
  const sim = (v: boolean) => (v ? "sim" : "não");
  return (
    <CardAdmin titulo="Conta Stripe da BION" icone={Lock} tom={s && !s.prontaParaCobrar && s.modo === "live" ? "atencao" : undefined}>
      {!s && r.carregando ? <p className="text-sm">Lendo a conta no Stripe…</p> : null}
      {!s && r.erro ? <p className="text-sm">{r.erro}</p> : null}
      {s ? (
        <div className="space-y-2 text-sm">
          <div className="flex flex-wrap gap-1.5">
            <ChipEstado tom={s.modo === "live" ? "atencao" : s.modo === "teste" ? "ok" : "neutro"}>
              {s.modo === "live" ? "Live" : s.modo === "teste" ? "Teste" : "Sem modo"}
            </ChipEstado>
            {c ? <ChipEstado tom={c.cobrancasHabilitadas ? "ok" : "critico"}>{c.cobrancasHabilitadas ? "Cobranças liberadas" : "Cobranças não liberadas"}</ChipEstado> : null}
            {c ? <ChipEstado tom={c.saquesHabilitados ? "ok" : "atencao"}>{c.saquesHabilitados ? "Saques liberados" : "Saques não liberados"}</ChipEstado> : null}
          </div>
          {c ? (
            <ul className="space-y-1">
              <li><b>Conta:</b> {c.id} ({c.pais ?? "?"}, {c.moedaPadrao?.toUpperCase() ?? "?"})</li>
              <li><b>Dados enviados ao Stripe:</b> {sim(c.dadosEnviados)}</li>
              <li><b>Pendências agora:</b> {c.pendenciasAgora}{c.prazoPendencias ? ` (prazo ${new Date(c.prazoPendencias).toLocaleDateString("pt-BR")})` : ""}</li>
              {c.motivoBloqueio ? <li><b>Motivo do bloqueio:</b> {c.motivoBloqueio}</li> : null}
              <li><b>Cartão:</b> {c.cartao ?? "—"} · <b>Transferências:</b> {c.transferencias ?? "—"}</li>
            </ul>
          ) : null}
          {s.erro ? <p>{s.erro}</p> : null}
          {[...s.bloqueios, ...s.avisos].map((t) => (
            <p key={t} className="ba-texto-2">• {t}</p>
          ))}
          <p className="text-xs ba-texto-3">Só leitura. Não mostra chave e não muda nada no Stripe.</p>
        </div>
      ) : null}
    </CardAdmin>
  );
}

export function TravasModulo() {
  const r = useRecurso<Resposta>("/api/admin/travas");
  const t = r.dados?.travas;
  const chave = t ? CHAVE[t.classeChave] : null;
  return (
    <TelaModulo
      titulo="Travas"
      icone={Lock}
      subtitulo="Só leitura. Nada aqui liga cobrança nem tarefa automática."
      onAtualizar={() => r.recarregar()}
      atualizando={r.carregando && !!r.dados}
      erroAtualizar={r.erro}
      onTentarDeNovo={() => r.recarregar()}
    >
      {!r.dados && r.carregando ? <Esqueleto variante="cards" quantidade={3} rotulo="Carregando travas…" /> : null}
      {!r.dados && r.erro ? <EstadoErro mensagem={r.erro} onTentar={r.recarregar} /> : null}
      {r.dados && t && chave ? (
        <div className="space-y-3">
          <div className="ba-aviso" data-tom="atencao">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden />
            <p>{r.dados.nota}</p>
          </div>

          <CardAdmin titulo="Cobrança" icone={Lock} tom={t.bloqueiosChaves.length ? "critico" : t.modoStripe === "live" ? "atencao" : undefined}>
            <div className="flex flex-wrap gap-1.5 mb-2">
              <ChipEstado tom={chave.tom}>{chave.rotulo}</ChipEstado>
              <ChipEstado tom={t.stripeLigado ? "atencao" : "neutro"}>{t.stripeLigado ? "Fluxo Stripe ligado" : "Fluxo Stripe desligado"}</ChipEstado>
              <ChipEstado tom={t.bloqueiosChaves.length ? "critico" : "ok"}>
                {t.bloqueiosChaves.length ? "Chaves misturadas: Stripe recusado" : "Chaves coerentes"}
              </ChipEstado>
            </div>
            <p className="text-sm">{chave.texto}</p>
            <p className="text-sm ba-texto-2 mt-1">{MODO[t.modoCobranca]}</p>
            <ul className="text-sm mt-2 space-y-1">
              <li><b>Chave pública:</b> {t.classeChavePublica === "ausente" ? "ausente" : t.classeChavePublica === "outra" ? "não reconhecida" : t.classeChavePublica}</li>
              <li><b>Webhook da BION:</b> {t.webhookConfigurado ? "configurado" : "não configurado"} · <b>Webhook Connect:</b> {t.webhookConnectConfigurado ? "configurado" : "não configurado"}</li>
              <li><b>Transferência ao médico pelo Stripe (Connect):</b> {t.connectLigado ? "ligada" : "desligada"}</li>
            </ul>
            {[...t.bloqueiosChaves, ...t.avisosChaves].map((x) => (
              <p key={x} className="text-sm ba-texto-2 mt-1">• {x}</p>
            ))}
          </CardAdmin>

          <SaudeConta />

          <CardAdmin titulo="Servidor" icone={Lock}>
            <ul className="space-y-2 text-sm">
              <li>
                <b>Segredo das tarefas automáticas:</b> {t.cronSecretConfigurado ? "configurado" : "não configurado"}
              </li>
            </ul>
            <p className="text-xs ba-texto-3 mt-2">A tela diz se existe, sem mostrar o valor.</p>
          </CardAdmin>

          <CardAdmin titulo="Tarefas automáticas" icone={Lock} tom={r.dados.vercelJsonTemCrons ? "atencao" : undefined}>
            <p className="text-sm mb-3">
              {r.dados.vercelJsonTemCrons
                ? "O arquivo vercel.json deste código declara agenda."
                : "O arquivo vercel.json deste código não declara agenda. As três rotas descritas como cron da Vercel não estão nesse arquivo."}
            </p>
            <ul className="space-y-2">
              {r.dados.tarefas.map((item) => (
                <li key={item.rota} className="text-sm">
                  <p className="font-bold break-all">{item.rota}</p>
                  <p className="ba-texto-2">{item.onde}</p>
                </li>
              ))}
            </ul>
            <p className="text-xs ba-texto-3 mt-3">Não conferi se o Supabase está chamando as rotas de pg_cron.</p>
          </CardAdmin>
        </div>
      ) : null}
    </TelaModulo>
  );
}
