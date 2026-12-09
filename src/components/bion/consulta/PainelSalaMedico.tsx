"use client";

import { useState } from "react";
import { Download, FileText, Send, Sparkles, Upload } from "lucide-react";
import { toast } from "sonner";
import { formatarDataNascimento, idadeDeNascimento } from "@/lib/idade";
import { arquivosDestaConsulta } from "@/lib/arquivos-da-consulta";
import { LIMITE_RESUMO_MEDICO } from "@/lib/resumo-medico";
import type { AnamneseResumo, Consulta } from "@/lib/bion-store";
import { BotaoDitado } from "@/components/bion/BotaoDitado";
import { BlocoAnamnese } from "@/components/bion/medico/TriagemPaciente";
import { rotuloStatusMedico } from "@/components/bion/medico/metricas";
import type { SalaConsulta } from "@/components/bion/consulta/useSalaConsulta";

export type AbaSalaMedico = "conversa" | "triagem" | "ficha";

const MODELOS: { rotulo: string; texto: string }[] = [
  {
    rotulo: "Saudação",
    texto: "Olá! Tudo bem? Estou acompanhando o seu caso por aqui. Se tiver alguma dúvida ou novidade sobre os sintomas, pode me contar.",
  },
  {
    rotulo: "Orientações pós-consulta",
    texto: "Seguem as orientações: mantenha o repouso indicado, hidrate-se bem e use a medicação exatamente como está na receita. Se algum sintoma piorar, me avise por aqui.",
  },
  {
    rotulo: "Cobrar resultado",
    texto: "Quando o resultado do exame ficar pronto, você pode enviá-lo por aqui (foto ou PDF) para eu avaliar. Assim que eu olhar, te respondo.",
  },
];

const mascararCpf = (cpf: string | undefined) => {
  const d = (cpf ?? "").replace(/\D/g, "");
  return d.length === 11 ? `***.***.***-${d.slice(9)}` : "—";
};

function textoIdade(registro: { idade?: number | string; dataNascimento?: string | null } | null | undefined): string {
  if (!registro) return "";
  if (registro.dataNascimento) {
    const calculada = idadeDeNascimento(registro.dataNascimento);
    if (calculada !== null) return `${calculada} anos`;
  }
  if (registro.idade === 0 || registro.idade) return `${registro.idade} anos`;
  return "";
}

function textoConsulta(c: Consulta | undefined): string {
  if (!c) return "";
  const quando = [c.data, c.hora].filter(Boolean).join(" às ");
  const status = rotuloStatusMedico(c);
  return quando ? `${quando} · ${status}` : status;
}

function textoTriagem(a: AnamneseResumo | undefined): string {
  if (!a) return "Não iniciada";
  return a.status === "concluida" ? "Concluída" : "Em andamento";
}

function Info({ r, v }: { r: string; v: string }) {
  return (
    <div className="min-w-0">
      <dt className="bms-ficha-rotulo">{r}</dt>
      <dd className="bms-ficha-valor">{v || "—"}</dd>
    </div>
  );
}

/** Painel da sala do médico no mesmo desenho da ficha: Conversa, Triagem, Ficha. */
export function PainelSalaMedico({
  sala,
  aba,
  setAba,
}: {
  sala: SalaConsulta;
  aba: AbaSalaMedico;
  setAba: (aba: AbaSalaMedico) => void;
}) {
  const { tele } = sala;
  const consulta = sala.consultaAtual;
  const registro = sala.dadosPaciente;
  const exames = arquivosDestaConsulta(sala.arquivos, registro?.id ?? consulta?.pacienteId, consulta?.id);
  const [baixandoId, setBaixandoId] = useState<string | null>(null);

  const baixar = async (id: string, nome: string) => {
    setBaixandoId(id);
    try {
      const res = await fetch(`/api/arquivos?id=${encodeURIComponent(id)}`, { credentials: "include" });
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

  const abas: { id: AbaSalaMedico; r: string }[] = [
    { id: "conversa", r: "Conversa" },
    { id: "triagem", r: "Triagem" },
    { id: "ficha", r: "Ficha" },
  ];

  return (
    <div className="bms-ficha">
      <div role="tablist" aria-label="Seções da consulta" className="bms-ficha-abas">
        {abas.map((a) => (
          <button
            key={a.id}
            type="button"
            role="tab"
            aria-selected={aba === a.id}
            onClick={() => setAba(a.id)}
            className="bms-ficha-aba"
          >
            {a.r}
          </button>
        ))}
      </div>

      {aba === "conversa" ? (
        <div className="bms-ficha-conversa">
          <div className="bms-ficha-msgs" aria-live="polite">
            {tele.chat.length === 0 ? (
              <p className="bms-ficha-vazio">Nenhuma mensagem ainda.</p>
            ) : (
              tele.chat.map((m) => (
                <div key={m.id} className={`bms-ficha-balao ${m.minha ? "bms-ficha-balao-meu" : ""}`}>
                  <div className="bms-ficha-balao-topo">
                    <span>{m.minha ? "Você" : sala.contraparteNome}</span>
                    <span>{m.hora}</span>
                  </div>
                  <p>{m.texto}</p>
                </div>
              ))
            )}
          </div>
          <form
            className="bms-ficha-compositor"
            onSubmit={(e) => {
              e.preventDefault();
              sala.enviarChat();
            }}
          >
            <div className="bms-ficha-modelos" aria-label="Modelos de mensagem">
              {MODELOS.map((m) => (
                <button key={m.rotulo} type="button" onClick={() => sala.setChatInput(m.texto)} title={m.texto}>
                  {m.rotulo}
                </button>
              ))}
            </div>
            <p className="bms-ficha-nota">O modelo só preenche o texto. Nada sai antes de você enviar.</p>
            <div className="bms-ficha-linha">
              <input
                aria-label="Escreva uma mensagem"
                value={sala.chatInput}
                onChange={(e) => sala.setChatInput(e.target.value)}
                placeholder="Escreva uma mensagem"
              />
              <button type="submit" aria-label="Enviar mensagem" className="bms-ficha-enviar">
                <Send aria-hidden />
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {aba === "triagem" ? (
        <div className="bms-ficha-corpo">
          {sala.anamneseAtual ? (
            <BlocoAnamnese a={sala.anamneseAtual} consulta={consulta} />
          ) : (
            <div className="bms-ficha-cartao">
              <p className="bms-ficha-nota">
                Este paciente ainda não iniciou a triagem com a BION IA para esta consulta.
              </p>
            </div>
          )}
        </div>
      ) : null}

      {aba === "ficha" ? (
        <div className="bms-ficha-corpo">
          <section className="bms-ficha-cartao" aria-label="Dados do paciente">
            <h2 className="bms-ficha-titulo">Dados do paciente</h2>
            <dl className="bms-ficha-grade">
              <Info r="Idade" v={textoIdade(registro)} />
              <Info r="Nascimento" v={formatarDataNascimento(registro?.dataNascimento) || "Não informada"} />
              <Info r="Gênero" v={registro?.genero ?? ""} />
              <Info r="Convênio" v={registro?.convenio ?? ""} />
              <Info r="Telefone" v={registro?.telefone ?? ""} />
              <Info r="CPF" v={mascararCpf(registro?.cpf)} />
            </dl>
            <dl className="bms-ficha-grade bms-ficha-grade-corte">
              <Info r="Consulta" v={textoConsulta(consulta)} />
              <Info r="Pagamento" v={consulta ? (consulta.pago ? "Pago" : "Pendente") : ""} />
              <Info r="Triagem" v={textoTriagem(sala.anamneseAtual)} />
              <Info r="Motivo" v={consulta?.motivoConsulta ?? ""} />
            </dl>
            {sala.resumoClinico ? (
              <p className="bms-ficha-nota bms-ficha-nota-lista">
                Alergias: {sala.resumoClinico.alergias.length ? sala.resumoClinico.alergias.join(", ") : "nenhuma registrada."}
                <br />
                Comorbidades:{" "}
                {sala.resumoClinico.comorbidades.length ? sala.resumoClinico.comorbidades.join(", ") : "nenhuma registrada."}
                <br />
                Medicamentos:{" "}
                {sala.resumoClinico.medicamentosEmUso.length
                  ? sala.resumoClinico.medicamentosEmUso.map((m) => m.nome).join(", ")
                  : "nenhum registrado."}
              </p>
            ) : null}
          </section>

          <section className="bms-ficha-cartao" aria-label="Exames do paciente">
            <div className="bms-ficha-secao">
              <h2 className="bms-ficha-titulo">Exames do paciente</h2>
              <button type="button" onClick={() => sala.fileRef.current?.click()} className="bms-ficha-anexar">
                <Upload aria-hidden /> Anexar
              </button>
            </div>
            <p className="bms-ficha-nota">
              A foto enviada na triagem fica na aba Triagem. Aqui estão os arquivos salvos deste paciente.
            </p>
            {exames.length === 0 ? (
              <p className="bms-ficha-nota">Nenhum arquivo anexado.</p>
            ) : (
              <ul className="bms-ficha-arquivos">
                {exames.map((arq) => (
                  <li key={arq.id}>
                    <FileText aria-hidden />
                    <span>
                      <strong>{arq.nome}</strong>
                      <small>
                        {arq.tipo} · {arq.tamanhoKb} KB
                      </small>
                    </span>
                    {arq.storagePath ? (
                      <button
                        type="button"
                        disabled={baixandoId === arq.id}
                        aria-label={`Baixar ${arq.nome}`}
                        onClick={() => void baixar(arq.id, arq.nome)}
                      >
                        <Download aria-hidden />
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="bms-ficha-cartao">
            <div className="bms-ficha-secao">
              <h2 className="bms-ficha-titulo">Resumo da consulta</h2>
              <span className="bms-ficha-acoes">
                <BotaoDitado
                  onTexto={(trecho) =>
                    sala.setAnotacoes(sala.anotacoes + (sala.anotacoes && !/\s$/.test(sala.anotacoes) ? " " : "") + trecho)
                  }
                />
                <button type="button" onClick={sala.inserirModeloResumo} className="bms-ficha-modelo">
                  <Sparkles aria-hidden /> Inserir modelo
                </button>
              </span>
            </div>
            <p className="bms-ficha-nota">
              Este texto é o resumo final da consulta e salva sozinho. A evolução estruturada continua no botão Evolução.
            </p>
            <textarea
              aria-label="Resumo da consulta"
              value={sala.anotacoes}
              onChange={(e) => sala.setAnotacoes(e.target.value)}
              rows={6}
              maxLength={LIMITE_RESUMO_MEDICO}
              placeholder="Registre queixa, hipótese e conduta..."
            />
            <div className="bms-ficha-status">
              <span aria-live="polite">
                {sala.resumoStatus === "erro" ? (
                  <>
                    <strong>Não salvou</strong>
                    <button type="button" onClick={sala.tentarSalvarResumoDeNovo}>
                      Tentar de novo
                    </button>
                  </>
                ) : sala.resumoStatus === "salvando" ? (
                  "Salvando…"
                ) : sala.anotacoes ? (
                  "Resumo salvo"
                ) : null}
              </span>
              <span>
                {sala.anotacoes.length.toLocaleString("pt-BR")} / {LIMITE_RESUMO_MEDICO.toLocaleString("pt-BR")}
              </span>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}
