"use client";

import { useState } from "react";
import { toast } from "sonner";
import { formatarDataNascimento } from "@/lib/idade";
import {
  ClipboardList,
  FileText,
  FlaskConical,
  Download,
  MessageCircle,
  Mic,
  NotebookPen,
  Upload,
  Sparkles,
  Send,
  TriangleAlert,
  User,
} from "lucide-react";
import { AbasAgenda, CartaoAgenda } from "@/components/bion/consulta/agenda-ui";
import type { AnamneseResumo } from "@/lib/bion-store";
import { ROTULOS_ANAMNESE } from "@/components/bion/consulta/rotulos-anamnese";
import { LIMITE_RESUMO_MEDICO } from "@/lib/resumo-medico";
import type { ResumoClinicoSala } from "@/components/bion/consulta/useSalaConsulta";
import { BotaoDitado } from "@/components/bion/BotaoDitado";
import { ehCampoInternoColeta, rotuloCampoColeta, textoValorColeta } from "@/components/bion/medico/triagem-valor";

type Role = "paciente" | "medico" | "admin";
type Aba = "prontuario" | "anamnese" | "exames" | "chat" | "ia";

export type ConsultaPainelLateralProps = {
  role: Role;
  aba: Aba;
  setAba: (a: Aba) => void;
  anamneseAtual?: AnamneseResumo;
  contraparteNome: string;
  sessaoNome: string;
  dadosPaciente?: { idade?: number | string; dataNascimento?: string | null; genero?: string } | null;
  /** Resumo clínico (só o médico carrega, via GET da evolução): alergias,
   *  comorbidades, tipo sanguíneo e medicamentos em uso no cartão. */
  resumoClinico?: ResumoClinicoSala | null;
  /** Motivo da consulta declarado no agendamento, quando houver. */
  motivoConsulta?: string;
  anotacoes: string;
  setAnotacoes: (v: string) => void;
  /** Autossalvamento do resumo (item 27): estado exibido sob a caixa. */
  resumoStatus?: "ok" | "salvando" | "erro";
  /** Retry imediato quando o autossalvamento falhou. */
  onTentarSalvarResumo?: () => void;
  arquivos: { id?: string; nome: string; tipo?: string; tamanhoKb?: number; enviadoPor?: string; storagePath?: string | null }[];
  chatMsgs: { id?: string; texto: string; minha?: boolean; hora?: string }[];
  chatInput: string;
  setChatInput: (v: string) => void;
  enviarChat: () => void;
  onAnexarExame: () => void;
  /** Insere o modelo estruturado de evolução (sem conteúdo clínico). */
  inserirModeloResumo: () => void;
  /** Folha de mensagens do paciente: mostra só o chat, sem abas. */
  soMensagens?: boolean;
};

export function ConsultaPainelLateral({
  role,
  aba,
  setAba,
  anamneseAtual,
  contraparteNome,
  sessaoNome,
  dadosPaciente,
  resumoClinico,
  motivoConsulta,
  anotacoes,
  setAnotacoes,
  resumoStatus = "ok",
  onTentarSalvarResumo,
  arquivos,
  chatMsgs,
  chatInput,
  setChatInput,
  enviarChat,
  onAnexarExame,
  inserirModeloResumo,
  soMensagens = false,
}: ConsultaPainelLateralProps) {
  const [baixandoId, setBaixandoId] = useState<string | null>(null);

  // Download real do exame (mesmo fluxo de Arquivos.tsx: GET /api/arquivos?id=
  // devolve o link assinado). Sem arquivo no Storage, não há botão — só o
  // texto "Só metadados", nunca um botão sem efeito.
  const baixarArquivo = async (id: string, nome: string) => {
    setBaixandoId(id);
    try {
      const res = await fetch(`/api/arquivos?id=${encodeURIComponent(id)}`, {
        credentials: "include",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.url) {
        toast.error(json.erro || "Não foi possível gerar o link.");
        return;
      }
      const a = document.createElement("a");
      a.href = json.url;
      a.download = nome;
      a.target = "_blank";
      a.rel = "noopener";
      a.click();
    } catch {
      toast.error("Falha ao baixar.");
    } finally {
      setBaixandoId(null);
    }
  };

  if (soMensagens) {
    return (
      <div className="bpc-so-chat flex flex-col h-full min-h-0">
        <div className="flex-1 space-y-3 overflow-y-auto p-3">
          {chatMsgs.map((m) => (
            <div
              key={m.id}
              className={`p-3 rounded-2xl text-xs space-y-1 ${
                m.minha ? "bg-white/10" : "bg-primary/20 border border-primary/30"
              }`}
            >
              <div className="flex justify-between font-bold text-slate-300 text-xs">
                <span>{m.minha ? "Você" : contraparteNome}</span>
                <span>{m.hora}</span>
              </div>
              <p className="text-white leading-relaxed">{m.texto}</p>
            </div>
          ))}
          {chatMsgs.length === 0 && (
            <p className="text-slate-300 text-center py-6 text-xs">Nenhuma mensagem ainda.</p>
          )}
        </div>
        <form
          className="flex gap-2 p-3 border-t border-white/10"
          onSubmit={(e) => {
            e.preventDefault();
            enviarChat();
          }}
        >
          <input
            aria-label="Escreva uma mensagem"
            value={chatInput}
            onChange={(e) => setChatInput(e.target.value)}
            placeholder="Escreva uma mensagem"
            className="flex-1 px-3 py-2 rounded-full bg-white/10 border border-white/10 text-xs text-white outline-none focus:border-primary"
          />
          <button type="submit" aria-label="Enviar mensagem" className="px-3 py-2 rounded-full bg-primary text-primary-foreground font-bold">
            <Send className="w-3.5 h-3.5" />
          </button>
        </form>
      </div>
    );
  }

  // Painel da sala no visual da "Minha agenda": abas em pílula e cartões
  // com ícone e título. A superfície (bm-cfg) vem de quem monta o painel
  // (sala do médico: .bms-painel; paciente: folha de mensagens).
  const abas = [
    { id: "prontuario" as const, rotulo: "Prontuário", icone: ClipboardList },
    ...(anamneseAtual ? [{ id: "anamnese" as const, rotulo: "Anamnese", icone: Sparkles }] : []),
    { id: "exames" as const, rotulo: "Exames", icone: FlaskConical },
    { id: "chat" as const, rotulo: "Chat", icone: MessageCircle },
    { id: "ia" as const, rotulo: "IA Transcrição", icone: Mic },
  ];
  const linha = "text-sm leading-relaxed";
  return (
  <div className="w-full flex flex-col min-w-0 p-4 lg:overflow-y-auto">
    <AbasAgenda abas={abas} ativa={aba} onTrocar={(k) => setAba(k)} rotulo="Partes da consulta" idBase="sala-painel" />

    <div role="tabpanel" id={`sala-painel-painel-${aba}`} aria-labelledby={`sala-painel-aba-${aba}`} className="flex-1 space-y-3">
      {/* Aba Prontuário */}
      {aba === "prontuario" && (
        <>
          <CartaoAgenda
            id="sala-paciente"
            icone={User}
            titulo="Dados do paciente"
            subtitulo={
              <>
                {role === "medico" ? contraparteNome : sessaoNome} •{" "}
                {dadosPaciente
                  ? `${dadosPaciente.idade} anos${
                      formatarDataNascimento(dadosPaciente.dataNascimento)
                        ? ` (nasc. ${formatarDataNascimento(dadosPaciente.dataNascimento)})`
                        : ""
                    } • ${dadosPaciente.genero}`
                  : "—"}
              </>
            }
          >
            <div className={`space-y-2 ${linha}`}>
              {motivoConsulta ? (
                <div className="rounded-[14px] bg-[var(--cfg-linha)] px-3 py-2.5">
                  <span className="bm-cfg-rotulo">Motivo</span>
                  {motivoConsulta}
                </div>
              ) : null}
              {resumoClinico ? (
                <>
                  {/* Alergia é a informação de segurança nº 1 da decisão
                      clínica: com alergia registrada, vira faixa de alerta;
                      sem, uma linha discreta de "nenhuma". */}
                  {resumoClinico.alergias.length > 0 ? (
                    <div className="bm-cfg-erro">
                      <TriangleAlert className="w-4 h-4 shrink-0" />
                      <span>
                        <span className="font-semibold">Alergias: </span>
                        {resumoClinico.alergias.join(", ")}
                      </span>
                    </div>
                  ) : (
                    <div className="bm-cfg-texto-2">Alergias: nenhuma registrada</div>
                  )}
                  <div>
                    <span className="bm-cfg-texto-2">Comorbidades: </span>
                    {resumoClinico.comorbidades.length > 0
                      ? resumoClinico.comorbidades.join(", ")
                      : "nenhuma registrada"}
                  </div>
                  <div>
                    <span className="bm-cfg-texto-2">Medicamentos em uso:</span>
                    {resumoClinico.medicamentosEmUso.length > 0 ? (
                      <ul className="mt-1 space-y-0.5">
                        {resumoClinico.medicamentosEmUso.map((m) => (
                          <li key={m.id}>
                            • {m.nome}
                            {m.dose ? ` ${m.dose}` : ""}
                            {m.controlado ? " (controlado)" : ""}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <span> nenhum registrado</span>
                    )}
                  </div>
                  {resumoClinico.tipoSanguineo ? (
                    <div>
                      <span className="bm-cfg-texto-2">Tipo sanguíneo: </span>
                      {resumoClinico.tipoSanguineo}
                    </div>
                  ) : null}
                </>
              ) : (
                <>
                  <div className="bm-cfg-texto-2">
                    Alergias: {dadosPaciente ? "ver prontuário" : "— não exibido nesta tela"}
                  </div>
                  <div className="bm-cfg-texto-2">
                    Medicamentos: {dadosPaciente ? "ver prontuário" : "— não exibido nesta tela"}
                  </div>
                </>
              )}
            </div>
          </CartaoAgenda>

          <CartaoAgenda
            id="sala-resumo"
            icone={NotebookPen}
            titulo="Resumo da consulta"
            subtitulo={
              role === "medico" ? (
                /* Item 27: os dois textos da sala têm destinos DIFERENTES
                   e o rótulo agora diz isso — este é o resumo final da
                   consulta (vai para o prontuário ao concluir); a evolução
                   estruturada (seções e CID) é o painel "Evolução". */
                <>
                  Resumo final desta consulta: salvo automaticamente e exibido no prontuário ao
                  concluir. A evolução estruturada (seções e CID) fica no painel{" "}
                  <span className="font-semibold">Evolução</span>, na borda direita da tela.
                </>
              ) : undefined
            }
          >
            <div className="space-y-2">
              {role === "medico" && (
                <div className="flex items-center gap-2 flex-wrap">
                  {/* Ditado por voz: o trecho reconhecido é ANEXADO às
                      anotações (nunca substitui o que já foi escrito). */}
                  <BotaoDitado
                    onTexto={(trecho) =>
                      setAnotacoes(
                        anotacoes + (anotacoes && !/\s$/.test(anotacoes) ? " " : "") + trecho,
                      )
                    }
                    className="!min-h-[44px] !px-4 !text-sm !font-semibold"
                  />
                  <button type="button" onClick={inserirModeloResumo} className="bm-cfg-botao-sec">
                    <Sparkles className="w-4 h-4" aria-hidden /> Inserir modelo de evolução
                  </button>
                </div>
              )}
              <textarea
                aria-label="Resumo da consulta"
                value={anotacoes}
                onChange={(e) => setAnotacoes(e.target.value)}
                rows={8}
                maxLength={LIMITE_RESUMO_MEDICO}
                disabled={role !== "medico"}
                placeholder="Registre queixa, hipótese diagnóstica e conduta médica..."
                className="bp-entrada bm-cfg-campo w-full border"
              />
              {/* O2: contador no MESMO teto que o servidor valida ao
                  concluir (lib/resumo-medico) — o médico vê o limite
                  enquanto escreve, em vez de descobrir num erro (ou, antes,
                  num corte silencioso de 300 caracteres).
                  Item 27: à esquerda do contador, o estado do
                  autossalvamento do resumo — mesmo vocabulário do
                  PainelEvolucao ("Salvando…"/"Não salvou" + tentar de
                  novo), para o médico nunca chutar se o texto gravou. */}
              {role === "medico" && (
                <div className="flex items-center justify-between gap-2 bm-cfg-texto-2 text-xs">
                  <span aria-live="polite" className="flex items-center gap-2">
                    {resumoStatus === "erro" ? (
                      <>
                        <span className="font-semibold text-[var(--cfg-erro)]">Não salvou</span>
                        {onTentarSalvarResumo && (
                          <button type="button" onClick={onTentarSalvarResumo} className="bm-cfg-link !min-h-[32px] !px-1">
                            Tentar de novo
                          </button>
                        )}
                      </>
                    ) : resumoStatus === "salvando" ? (
                      <span>Salvando…</span>
                    ) : anotacoes ? (
                      <span className="bm-cfg-selo">Resumo salvo</span>
                    ) : null}
                  </span>
                  <span aria-live="polite">
                    {anotacoes.length.toLocaleString("pt-BR")} / {LIMITE_RESUMO_MEDICO.toLocaleString("pt-BR")} caracteres
                  </span>
                </div>
              )}
            </div>
          </CartaoAgenda>
        </>
      )}

      {/* Aba Anamnese — coleta guiada pela BION IA antes do atendimento */}
      {aba === "anamnese" && anamneseAtual && (
        <>
          <CartaoAgenda
            id="sala-anamnese"
            icone={Sparkles}
            titulo="Anamnese · BION IA"
            subtitulo={`Documentos anexados: ${anamneseAtual.documentos.length || "nenhum"}`}
            acao={
              <span className={`bm-cfg-selo ${anamneseAtual.status === "concluida" ? "" : "bm-cfg-selo-aviso"}`}>
                {anamneseAtual.status === "concluida" ? "Concluída" : `Em andamento · ${anamneseAtual.etapa}`}
              </span>
            }
          >
            {anamneseAtual.documentos.length ? (
              <ul className="grid gap-1.5">
                {anamneseAtual.documentos.map((d, i) => (
                  <li key={`${d.nome}-${i}`} className="bm-cfg-semana-linha">
                    <span className="bm-cfg-semana-dia" aria-hidden>
                      <FileText className="w-4 h-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="block font-medium truncate">{d.nome}</span>
                      <span className="block bm-cfg-texto-2 text-xs truncate">
                        {d.exameImportado ? `Laudo laboratorial importado${d.resumo ? ` — ${d.resumo}` : ""}` : "Documento anexado na anamnese"}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </CartaoAgenda>

          {Object.entries(anamneseAtual.coleta).length === 0 ? (
            <p className="bm-cfg-vazio bm-cfg-texto-2">
              A anamnese desta consulta ainda não tem dados coletados — eles aparecem aqui conforme o paciente conversa com a BION IA.
            </p>
          ) : (
            Object.entries(anamneseAtual.coleta).map(([etapa, campos]) => (
              <CartaoAgenda key={etapa} id={`sala-anamnese-${etapa}`} icone={ClipboardList} titulo={ROTULOS_ANAMNESE[etapa] ?? etapa}>
                <dl className={`grid gap-1.5 ${linha}`}>
                  {Object.entries(campos)
                    .filter(([campo, v]) => !ehCampoInternoColeta(campo) && v !== null && v !== undefined && v !== "" && !(Array.isArray(v) && v.length === 0))
                    .map(([campo, v]) => (
                      <div key={campo} className="rounded-[14px] bg-[var(--cfg-linha)] px-3 py-2">
                        <dt className="bm-cfg-rotulo">{rotuloCampoColeta(campo)}</dt>
                        <dd>{textoValorColeta(v)}</dd>
                      </div>
                    ))}
                </dl>
              </CartaoAgenda>
            ))
          )}
        </>
      )}

      {/* Aba Exames */}
      {aba === "exames" && (
        <CartaoAgenda id="sala-exames" icone={FlaskConical} titulo="Exames e arquivos" subtitulo="Anexados nesta consulta.">
          <div className="space-y-2">
            {arquivos.map((a) => (
              <div key={a.id} className="bm-cfg-semana-linha">
                <span className="bm-cfg-semana-dia" aria-hidden>
                  <FileText className="w-4 h-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium truncate">{a.nome}</span>
                  <span className="block bm-cfg-texto-2 text-xs">
                    {a.tipo} • {a.tamanhoKb} KB
                  </span>
                </span>
                {a.id && a.storagePath ? (
                  <button type="button"
                    disabled={baixandoId === a.id}
                    onClick={() => void baixarArquivo(a.id as string, a.nome)}
                    title="Baixar"
                    aria-label={`Baixar ${a.nome}`}
                    className="bm-cfg-remover !text-[var(--cfg-azul)] hover:!bg-[var(--cfg-azul-suave)] disabled:opacity-50"
                  >
                    <Download className="w-4 h-4" />
                  </button>
                ) : (
                  <span className="bm-cfg-selo" title="Sem arquivo no Storage">
                    Só metadados
                  </span>
                )}
              </div>
            ))}
            {arquivos.length === 0 ? <p className="bm-cfg-texto-2">Nenhum arquivo anexado ainda.</p> : null}
            <button type="button" onClick={onAnexarExame} className="bm-cfg-botao-sec w-full justify-center border-dashed">
              <Upload className="w-4 h-4" aria-hidden /> Anexar novo exame
            </button>
          </div>
        </CartaoAgenda>
      )}

      {/* Aba Chat */}
      {aba === "chat" && (
        <CartaoAgenda id="sala-chat" icone={MessageCircle} titulo="Chat da consulta" subtitulo="As mensagens ficam guardadas com a consulta.">
          <div className="flex flex-col gap-3">
            <div className="space-y-2" aria-live="polite">
              {chatMsgs.map((m) => (
                <div
                  key={m.id}
                  className={`max-w-[85%] rounded-[16px] px-3 py-2 ${linha} ${
                    m.minha
                      ? "ml-auto bg-[var(--cfg-azul-suave)] text-[var(--cfg-azul-suave-texto)]"
                      : "mr-auto bg-[var(--cfg-linha)]"
                  }`}
                >
                  <div className="flex justify-between gap-3 text-xs font-semibold opacity-80">
                    <span>{m.minha ? "Você" : contraparteNome}</span>
                    <span>{m.hora}</span>
                  </div>
                  <p className="mt-0.5">{m.texto}</p>
                </div>
              ))}
              {chatMsgs.length === 0 && (
                <p className="bm-cfg-vazio bm-cfg-texto-2 text-center !justify-items-center">
                  Nenhuma mensagem ainda. As mensagens vão direto para o outro
                  participante da consulta.
                </p>
              )}
            </div>

            <div className="flex gap-2">
              <input
                aria-label="Mensagem no chat da consulta"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") enviarChat();
                }}
                placeholder="Mensagem no chat da consulta..."
                className="bp-entrada bm-cfg-campo flex-1 min-w-0 border"
              />
              <button type="button"
                onClick={enviarChat}
                aria-label="Enviar mensagem"
                className="bp-acao shrink-0 w-11 h-11 rounded-full inline-flex items-center justify-center"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          </div>
        </CartaoAgenda>
      )}

      {/* Aba IA Transcrição */}
      {aba === "ia" && (
        <CartaoAgenda id="sala-ia" icone={Mic} titulo="Transcrição automática">
          <p className={`bm-cfg-texto-2 ${linha}`}>
            A transcrição automática da consulta ainda não está disponível.
            Nada é gravado nem transcrito nesta sala — registre a evolução
            clínica manualmente na aba Prontuário.
          </p>
          {role === "medico" && (
            <button type="button"
              onClick={inserirModeloResumo}
              className="bp-acao bm-cfg-salvar w-full text-sm mt-3"
            >
              <Sparkles className="w-4 h-4" /> Inserir modelo de evolução no prontuário
            </button>
          )}
        </CartaoAgenda>
      )}
    </div>
  </div>
  );
}
