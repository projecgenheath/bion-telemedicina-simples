"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { CalendarDays, ClipboardList, Clock, FileText, FlaskConical, Loader2, MessageSquareText, Pill, RotateCw, TriangleAlert } from "lucide-react";
import { useBion as useStore } from "@/lib/bion-store";
import { frequentesDoMedico, type SugestaoMedicamento } from "@/lib/catalogo-medicamentos";
import type { KitReceita, PacoteExames } from "@/lib/kits-prescricao";
import {
  AlertasPrescricao,
  BannerAlergias,
  CampoMedicamentoBusca,
  SecaoKitsReceita,
  SecaoPacotesExames,
  type DadosSegurancaPaciente,
} from "@/components/bion/medico/prescricao-assistida";
import { gerarConteudoDocumento, rotuloPeriodoAfastamento } from "@/lib/conteudo-documento";
import { diaFusoClinica } from "@/lib/bion-tipos";
import { CampoCidBusca } from "@/components/bion/medico/campo-cid-busca";
import { BotaoRodape, CAMPO, AREA, CartaoAgenda, FolhaConsulta, RodapeFolha, classesAgenda } from "@/components/bion/consulta/agenda-ui";
import { EncerrarAtendimento, type EscolhaEncerrar } from "@/components/bion/consulta/EncerrarAtendimento";
import { ConsultaNaoEncontrada, ErroSalaFatal } from "@/components/bion/consulta/SalaConsultaTela";
// Etapa 4 (ref. 03): apresentação própria do médico; mesmo `sala`, mesmas ações e filhos.
import { SalaMedicoTela } from "./sala/SalaMedicoTela";
import { useSalaConsulta } from "@/components/bion/consulta/useSalaConsulta";
import { avisarDadosMedicoAlterados } from "@/components/bion/medico/useDadosMedico";
import { efeitoFaltaPaciente, type ModeloPagamentoWire } from "@/lib/recebimento-modelo";
import { poppins } from "@/components/bion/medico/inicio/fonte-medico";
import { PainelEvolucao } from "@/components/bion/medico/evolucao/PainelEvolucao";

/** Data de hoje no formato do input type=date ("AAAA-MM-DD"), no fuso da
 *  clínica (America/Sao_Paulo) — antes era o relógio do aparelho, e o
 *  atestado podia nascer com a data de outro dia em relação à clínica. */
const hojeIsoClinica = () => diaFusoClinica(0).iso;

/**
 * Sala de teleconsulta do MÉDICO (movida de Consulta.tsx sem mudança visual
 * nem de comportamento): a sala comum + emissão de receita/atestado/exame e
 * a escolha do desfecho ao encerrar.
 */
export function ChamadaMedico({ onEnd, consultaId }: { onEnd: () => void; consultaId?: string }) {
  const role = "medico" as const;
  const { emitirDocumento, aplicarDelta, documentos } = useStore();
  const sala = useSalaConsulta({ role, consultaId, onEnd });
  const { sessao, consultaAtual, idSala, contraparteNome, anotacoes, sairDaSala, tele } = sala;

  // Prescrição assistida (melhorias nº 14–16): na sala, alergias e
  // medicamentos em uso vêm do resumo clínico que o hook da sala já
  // carrega para o cartão do paciente (sem nova chamada); os frequentes
  // vêm dos documentos do próprio médico no store.
  const dadosSeguranca: DadosSegurancaPaciente | null = useMemo(
    () =>
      sala.resumoClinico
        ? {
            alergias: sala.resumoClinico.alergias,
            medicamentosEmUso: sala.resumoClinico.medicamentosEmUso.map((m) => ({ nome: m.nome, dose: m.dose })),
          }
        : null,
    [sala.resumoClinico],
  );
  const frequentes = useMemo(() => frequentesDoMedico(documentos, sessao.nome), [documentos, sessao.nome]);
  const medicoKitsId = sessao.id || sessao.email || sessao.nome;
  const { outroOnline } = tele;

  // Teleconsulta v2: painel da Evolução (deslizar) e trava do próximo
  // atendimento — o servidor também recusa a sala com 409 evolucao_pendente.
  const [evolucaoAberta, setEvolucaoAberta] = useState(false);
  const abrirEvolucao = useCallback(() => setEvolucaoAberta(true), []);
  const fecharEvolucao = useCallback(() => setEvolucaoAberta(false), []);
  const [pendente, setPendente] = useState<{ consultaId: string; paciente: string } | null>(null);
  // B-4: falha na consulta da trava não pode virar silêncio (a trava deixaria
  // de valer sem aviso). Estados de carregando/erro + tentar de novo.
  const [travaCarregando, setTravaCarregando] = useState(true);
  const [travaErro, setTravaErro] = useState(false);
  const recarregarTrava = useCallback(() => {
    fetch("/api/medico/evolucao-pendente", { cache: "no-store", signal: AbortSignal.timeout(10_000) })
      .then(async (r) => {
        if (!r.ok) throw new Error(`Erro ${r.status}`);
        return (await r.json()) as { pendente: { consultaId: string; paciente: string } | null };
      })
      .then((j) => {
        setPendente(j?.pendente && j.pendente.consultaId !== idSala ? j.pendente : null);
        setTravaErro(false);
        setTravaCarregando(false);
      })
      .catch(() => {
        setTravaErro(true);
        setTravaCarregando(false);
      });
  }, [idSala]);
  useEffect(() => {
    recarregarTrava();
  }, [recarregarTrava]);
  const tentarTravaDeNovo = () => {
    setTravaCarregando(true);
    setTravaErro(false);
    recarregarTrava();
  };

  // Modais de Emissão
  const [modalReceita, setModalReceita] = useState(false);
  const [modalAtestado, setModalAtestado] = useState(false);
  const [modalExame, setModalExame] = useState(false);

  // Formulários de emissão — SEMPRE vazios: nada clínico pré-preenchido
  // (um clique em "emitir" não pode gerar receita/atestado/exame fictício).
  // Form Receita
  const [recTitulo, setRecTitulo] = useState("");
  const [recMedicamento, setRecMedicamento] = useState("");
  const [recPosologia, setRecPosologia] = useState("");
  const [recDuracao, setRecDuracao] = useState("");
  const [recObs, setRecObs] = useState("");
  // P1 (auditoria de melhorias): a receita da sala também não marcava
  // controlado — nascia controlado=false e ficava elegível à renovação
  // curta que o sistema bloqueia para controlados.
  const [recControlado, setRecControlado] = useState(false);
  // CID da receita: a folha de emissão tem o campo e o PDF imprime —
  // a receita da sala nascia sem CID porque o modal não o pedia.
  const [recCid, setRecCid] = useState("");

  // Form Atestado — estruturado (item 32 da auditoria de melhorias):
  // tipo (afastamento × comparecimento) + data inicial alimentam o texto
  // gerado; os campos enviados ao servidor continuam os mesmos.
  const [atestTipo, setAtestTipo] = useState<"afastamento" | "comparecimento">("afastamento");
  const [atestInicio, setAtestInicio] = useState(hojeIsoClinica);
  const [atestDias, setAtestDias] = useState("");
  const [atestCid, setAtestCid] = useState("");
  const [atestObs, setAtestObs] = useState("");

  // Form Exame
  const [exameNome, setExameNome] = useState("");
  const [exameUrgencia, setExameUrgencia] = useState("Rotina");
  const [exameObs, setExameObs] = useState("");

  const limparReceita = () => {
    setRecTitulo("");
    setRecMedicamento("");
    setRecPosologia("");
    setRecDuracao("");
    setRecObs("");
    setRecControlado(false);
    setRecCid("");
  };
  const limparAtestado = () => {
    setAtestTipo("afastamento");
    setAtestInicio(hojeIsoClinica());
    setAtestDias("");
    setAtestCid("");
    setAtestObs("");
  };
  const limparExame = () => {
    setExameNome("");
    setExameUrgencia("Rotina");
    setExameObs("");
  };

  // Aplicações da prescrição assistida: preenchem o formulário (o médico
  // confere e emite como sempre — nada é emitido automaticamente).
  const aplicarSugestaoMedicamento = (s: SugestaoMedicamento) => {
    setRecMedicamento(s.nome);
    if (s.posologia) setRecPosologia(s.posologia);
    if (s.duracao) setRecDuracao(s.duracao);
    if (s.controlado) setRecControlado(true);
  };
  const aplicarKitReceita = (k: KitReceita) => {
    setRecMedicamento(k.medicamento);
    setRecPosologia(k.posologia);
    setRecDuracao(k.duracao);
    setRecControlado(k.controlado);
    toast.success(`Kit "${k.nome}" aplicado`, { description: "Confira os campos antes de emitir." });
  };
  const aplicarPacoteExames = (p: PacoteExames) => {
    setExameNome(p.exames);
    toast.success(`Pacote "${p.nome}" aplicado`, { description: "Confira a lista de exames antes de enviar." });
  };

  /** Emissão só com consulta ativa e paciente identificado (por ID). */
  const pacienteIdAtual = consultaAtual?.pacienteId;
  const podeEmitir = () => {
    if (!consultaAtual || !pacienteIdAtual) {
      toast.error("Nenhuma consulta ativa identificada", {
        description: "Não foi possível identificar o paciente desta consulta. Documento não emitido.",
      });
      return false;
    }
    return true;
  };

  // Emissão CONFIRMADA, como na folha de emissão: emitirDocumento não
  // devolve resultado (interface void), então a confirmação é o documento
  // novo no store (delta do servidor). Antes os três modais anunciavam
  // sucesso e fechavam no mesmo instante do disparo — se a emissão
  // falhasse (rede, 409, validação), o médico via "emitido", o modal
  // fechava e o documento não existia. Agora o sucesso (toast + limpar +
  // fechar) só acontece quando o documento aparece; no timeout, o modal
  // fica aberto com o erro e o formulário intacto para tentar de novo.
  type EmissaoSala = { tipo: "receita" | "atestado" | "exame"; titulo: string; antes: Set<string> };
  const [emissao, setEmissao] = useState<EmissaoSala | null>(null);
  const [erroEmissao, setErroEmissao] = useState<{ tipo: EmissaoSala["tipo"]; texto: string } | null>(null);
  // Contador de confirmações: o efeito mostra o aviso uma vez por confirmação.
  const [confirmacoes, setConfirmacoes] = useState(0);
  const avisadasRef = useRef(0);
  const [tipoConfirmado, setTipoConfirmado] = useState<EmissaoSala["tipo"] | null>(null);
  const emissaoTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const dispararEmissao = (tipo: EmissaoSala["tipo"], titulo: string) => {
    const nova: EmissaoSala = { tipo, titulo, antes: new Set(documentos.map((d) => d.id)) };
    setEmissao(nova);
    setErroEmissao(null);
    if (emissaoTimeoutRef.current) clearTimeout(emissaoTimeoutRef.current);
    emissaoTimeoutRef.current = setTimeout(() => {
      // Já confirmada (emissao limpa no render da confirmação): nada a fazer.
      setEmissao((atual) => {
        if (!atual) return atual;
        setErroEmissao({
          tipo,
          texto: "Não foi possível confirmar a emissão. Verifique sua conexão e toque em emitir novamente — o formulário foi mantido.",
        });
        return null;
      });
    }, 12_000);
  };

  // Confirmação: o documento novo apareceu no store (delta do servidor).
  // Ajuste durante a renderização, sem efeito em cascata.
  const emissaoChegou =
    !!emissao &&
    documentos.some(
      (d) =>
        !emissao.antes.has(d.id) &&
        d.titulo.trim() === emissao.titulo.trim() &&
        (!pacienteIdAtual || d.pacienteId === pacienteIdAtual),
    );
  if (emissaoChegou && emissao) {
    setEmissao(null);
    setTipoConfirmado(emissao.tipo);
    if (emissao.tipo === "receita") {
      limparReceita();
      setModalReceita(false);
    } else if (emissao.tipo === "atestado") {
      limparAtestado();
      setModalAtestado(false);
    } else {
      limparExame();
      setModalExame(false);
    }
    setConfirmacoes((n) => n + 1);
  }

  // Depois do commit da confirmação: cancela o prazo de 12 s e avisa.
  useEffect(() => {
    if (confirmacoes === avisadasRef.current) return;
    avisadasRef.current = confirmacoes;
    if (emissaoTimeoutRef.current) clearTimeout(emissaoTimeoutRef.current);
    if (tipoConfirmado === "receita") {
      toast.success("Receita emitida", {
        description: "Disponível no painel do paciente. Documento sem assinatura digital ICP-Brasil.",
      });
    } else if (tipoConfirmado === "atestado") {
      toast.success("Atestado emitido", {
        description: "Disponível no painel do paciente. Documento sem assinatura digital ICP-Brasil.",
      });
    } else {
      toast.success("Exame solicitado", {
        description: "O pedido foi enviado ao painel do paciente.",
      });
    }
  }, [confirmacoes, tipoConfirmado]);

  const salvarReceita = (e: React.FormEvent) => {
    e.preventDefault();
    if (emissao) return;
    if (!recMedicamento.trim() || !recPosologia.trim() || !recDuracao.trim()) return;
    if (!podeEmitir()) return;
    const medicamento = recMedicamento.trim();
    const obs = recObs.trim();
    const titulo = recTitulo.trim() || `Receita — ${medicamento}`;
    emitirDocumento(
      {
        tipo: "receita",
        // O servidor só deixa emitir receita/atestado se esta consulta já começou.
        consultaId: idSala ?? undefined,
        titulo,
        medico: sessao.nome,
        paciente: contraparteNome,
        medicamento,
        posologia: recPosologia.trim(),
        controlado: recControlado,
        ...(recCid.trim() ? { cid: recCid.trim() } : {}),
        duracao: recDuracao.trim(),
        observacoes: obs,
        conteudo: `${medicamento} — ${recPosologia.trim()} por ${recDuracao.trim()}.${obs ? ` ${obs}` : ""}`,
      },
      pacienteIdAtual,
    );
    dispararEmissao("receita", titulo);
  };

  const salvarAtestado = (e: React.FormEvent) => {
    e.preventDefault();
    // Atestado estruturado (item 32): afastamento exige dias ≥ 1 e
    // justificativa (como antes); comparecimento atesta a presença na
    // data e a observação é opcional. O servidor recebe os MESMOS
    // campos de sempre — a estrutura vira texto bem formado no conteudo
    // (gerado no padrão de lib/conteudo-documento) + o CID do catálogo.
    const ehAfastamento = atestTipo === "afastamento";
    const dias = parseInt(atestDias, 10);
    const obs = atestObs.trim();
    if (ehAfastamento && (!Number.isFinite(dias) || dias < 1 || !obs)) return;
    if (!podeEmitir()) return;
    const cid = atestCid.trim();
    const rotuloDias = ehAfastamento ? `${dias} ${dias === 1 ? "dia" : "dias"}` : "";
    const periodo = rotuloPeriodoAfastamento(atestInicio, ehAfastamento ? dias : 1);
    const conteudoBase = gerarConteudoDocumento({
      tipo: "atestado",
      tipoAtestado: atestTipo,
      duracao: rotuloDias || undefined,
      dataInicio: periodo?.inicio,
      dataFim: ehAfastamento ? periodo?.fim : undefined,
      cid: cid || undefined,
      pacienteNome: contraparteNome,
    });
    if (!conteudoBase) return;
    if (emissao) return;
    const titulo = ehAfastamento ? `Atestado — ${rotuloDias} de afastamento` : "Atestado — Comparecimento";
    emitirDocumento(
      {
        tipo: "atestado",
        // O servidor só deixa emitir receita/atestado se esta consulta já começou.
        consultaId: idSala ?? undefined,
        titulo,
        medico: sessao.nome,
        paciente: contraparteNome,
        cid: cid || undefined,
        // duracao ("Afastamento:" no PDF) só existe no afastamento.
        ...(ehAfastamento ? { duracao: rotuloDias } : {}),
        observacoes: obs,
        conteudo: `${conteudoBase}${obs ? ` ${obs}` : ""}`,
      },
      pacienteIdAtual,
    );
    dispararEmissao("atestado", titulo);
  };

  const salvarExame = (e: React.FormEvent) => {
    e.preventDefault();
    if (emissao) return;
    if (!exameNome.trim()) return;
    if (!podeEmitir()) return;
    const titulo = `Solicitação de Exame — ${exameNome.trim()}`;
    emitirDocumento(
      {
        tipo: "exame_solicitado",
        // O servidor só deixa emitir receita/atestado se esta consulta já começou.
        consultaId: idSala ?? undefined,
        titulo,
        medico: sessao.nome,
        paciente: contraparteNome,
        // A urgência NÃO vai em `duracao`: esse campo é a duração do
        // tratamento (receita/atestado) e o prontuário em PDF o imprime
        // como "Duração" — o pedido saía com "Duração: Rotina". A
        // urgência já consta do conteúdo, abaixo.
        observacoes: exameObs.trim(),
        conteudo: `Solicita-se: ${exameNome.trim()} (urgência: ${exameUrgencia}).${exameObs.trim() ? ` ${exameObs.trim()}` : ""}`,
      },
      pacienteIdAtual,
    );
    dispararEmissao("exame", titulo);
  };

  // Médico: "Encerrar" abre a escolha (concluir / falta do paciente / falha
  // técnica / sair sem concluir). Regras do Alisson (06/10/2026): sem o
  // paciente na sala a consulta NÃO é concluída (o servidor também recusa).
  const [escolhaAberta, setEscolhaAberta] = useState(false);
  // Sair sem concluir: o resumo da sala AUTOSSALVA (item 27), então a
  // confirmação de perda só aparece quando há texto genuinamente NÃO
  // salvo (debounce pendente ou salvamento em erro — `sala.resumoPendente`).
  // Tudo salvo → sai direto, sem fricção nem aviso falso.
  const [confirmarSairSemConcluir, setConfirmarSairSemConcluir] = useState(false);


  const encerrar = () => {
    if (idSala) {
      setEscolhaAberta(true);
      return;
    }
    sairDaSala();
  };

  /** Executa a escolha do médico. Devolve a recusa do servidor (fica no modal) ou null. */
  const executarEscolha = async (escolha: EscolhaEncerrar): Promise<string | null> => {
    if (!idSala) return "Nenhuma consulta identificada nesta sala.";
    if (escolha === "sair") {
      // Item 27: o resumo autossalva — só pede confirmação quando ainda
      // há texto NÃO salvo (pendente de debounce ou em erro de
      // salvamento). Resumo já salvo não gera modal: sair é seguro.
      if (sala.resumoPendente) {
        setEscolhaAberta(false);
        setConfirmarSairSemConcluir(true);
        return null;
      }
      setEscolhaAberta(false);
      toast.info("Você saiu sem concluir", {
        description: "Dá para marcar falta do paciente ou falha técnica pela agenda até 23:30 de hoje.",
      });
      sairDaSala();
      return null;
    }
    // C4: SEMPRE a consulta desta sala (a mesma usada no WebRTC).
    const req =
      escolha === "concluir"
        ? fetch(`/api/consultas/${encodeURIComponent(idSala)}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ acao: "concluir", resumo: anotacoes }),
          })
        : fetch(`/api/medico/consultas/${encodeURIComponent(idSala)}/desfecho`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ tipo: escolha }),
          });
    let res: Response;
    try {
      res = await req;
    } catch {
      return "Falha de conexão com o servidor.";
    }
    const json = (await res.json().catch(() => null)) as ({ erro?: string; evolucaoConcluida?: boolean; modelo?: ModeloPagamentoWire } & Record<string, unknown>) | null;
    if (!res.ok) return json?.erro ?? `Não foi possível concluir a operação (erro ${res.status}).`;
    // Ato único, sem segundo POST: o PATCH "concluir" encerra o rascunho
    // de evolução desta consulta na mesma transação — se a resposta é ok,
    // os dois estão concluídos; se é erro, nenhum concluiu (o erro fica
    // no modal, sem toast de sucesso parcial).
    aplicarDelta(json);
    avisarDadosMedicoAlterados();
    setEscolhaAberta(false);
    if (escolha === "concluir") {
      toast.success(json?.evolucaoConcluida ? "Consulta e evolução concluídas" : "Consulta concluída");
    } else if (escolha === "falta_paciente") {
      toast.success("Falta do paciente registrada", {
        description: `A consulta foi encerrada como falta do paciente. ${efeitoFaltaPaciente(json?.modelo, "Você recebe normalmente. O paciente foi avisado e pode pedir reembolso em até 7 dias.")}`,
      });
    } else {
      toast.success("Falha técnica registrada", {
        description: "O paciente foi avisado e escolhe entre remarcar sem custo ou o reembolso.",
      });
    }
    sairDaSala();
    return null;
  };

  if (tele.naoEncontrada) return <ConsultaNaoEncontrada role={role} />;

  // M16: 401/402/403 no polling — o motor parou; mostra a orientação em vez
  // de a sala ficar congelada no último estado, sem presença no servidor.
  if (tele.erroSala) return <ErroSalaFatal erro={tele.erroSala} onVoltar={onEnd} />;

  if (pendente) {
    return (
      <div className={`bms-trava ${classesAgenda("medico", true)} ${poppins.variable} min-h-dvh flex flex-col items-center justify-center p-5`}>
        <div className="w-full max-w-[26rem] space-y-3">
          <CartaoAgenda
            id="sala-trava"
            icone={ClipboardList}
            titulo="Evolução pendente"
            subtitulo={`Conclua a evolução de ${pendente.paciente} para atender o próximo.`}
          >
            <p className="bm-cfg-aviso">
              <TriangleAlert className="h-4 w-4 shrink-0" aria-hidden />
              <span>Novos atendimentos ficam segurados até a evolução ser concluída.</span>
            </p>
          </CartaoAgenda>
          <BotaoRodape onClick={abrirEvolucao}>Abrir evolução pendente</BotaoRodape>
          <button type="button" onClick={onEnd} className="bm-cfg-botao-sec w-full justify-center">Voltar</button>
        </div>
        <PainelEvolucao
          consultaId={pendente.consultaId}
          aberto={evolucaoAberta}
          onAbrir={abrirEvolucao}
          onFechar={fecharEvolucao}
          onConcluida={() => {
            setEvolucaoAberta(false);
            window.location.reload();
          }}
        />
      </div>
    );
  }

  // B-4: a trava de evolução pendente não pôde ser conferida — avisar e
  // deixar tentar de novo em vez de entrar na sala como se estivesse livre
  // (o servidor continua recusando com 409 se houver rascunho pendente).
  if (travaErro) {
    return (
      <div className={`bms-trava ${classesAgenda("medico", true)} ${poppins.variable} min-h-dvh flex flex-col items-center justify-center p-5`}>
        <div className="w-full max-w-[26rem] space-y-3">
          <CartaoAgenda
            id="sala-trava-erro"
            icone={TriangleAlert}
            titulo="Não deu para conferir"
            subtitulo="Não foi possível conferir se você tem evolução pendente."
          >
            <p className="bm-cfg-texto-2">Sem essa conferência, a sala não abre. Tente de novo em instantes.</p>
          </CartaoAgenda>
          <BotaoRodape onClick={tentarTravaDeNovo}>
            <RotateCw className="h-4 w-4" aria-hidden /> Tentar de novo
          </BotaoRodape>
          <button type="button" onClick={onEnd} className="bm-cfg-botao-sec w-full justify-center">Voltar</button>
        </div>
      </div>
    );
  }

  // B-4: conferência da trava em andamento (inclusive no "tentar de novo").
  if (travaCarregando) {
    return (
      <div className={`bms-trava ${classesAgenda("medico", true)} ${poppins.variable} min-h-dvh flex flex-col items-center justify-center p-5`} role="status">
        <div className="w-full max-w-[26rem]">
          <CartaoAgenda id="sala-trava-carregando" icone={Loader2} titulo="Conferindo evolução pendente…" subtitulo="Um instante — a sala abre logo em seguida." />
        </div>
      </div>
    );
  }

  return (
    <SalaMedicoTela
      sala={sala}
      onEnd={onEnd}
      onEncerrar={encerrar}
      onReceita={() => setModalReceita(true)}
      onAtestado={() => setModalAtestado(true)}
      onExame={() => setModalExame(true)}
    >
      {idSala ? (
        <PainelEvolucao consultaId={idSala} aberto={evolucaoAberta} onAbrir={abrirEvolucao} onFechar={fecharEvolucao} />
      ) : null}
      <EncerrarAtendimento
        aberto={escolhaAberta}
        consultaId={idSala}
        outroOnline={outroOnline}
        onFechar={() => setEscolhaAberta(false)}
        onEscolher={executarEscolha}
      />
      <FolhaConsulta
        aberto={confirmarSairSemConcluir}
        onFechar={() => setConfirmarSairSemConcluir(false)}
        titulo="Sair sem concluir?"
        subtitulo="A consulta fica sem desfecho registrado."
        foraFecha={false}
      >
        <p className="bm-cfg-aviso">
          <TriangleAlert className="h-4 w-4 shrink-0" aria-hidden />
          <span>
          {sala.resumoStatus === "erro"
            ? "O salvamento automático do resumo desta sala falhou: o texto mais recente ainda NÃO está salvo no servidor e será perdido se você sair sem concluir."
            : "O resumo desta sala ainda está sendo salvo automaticamente: os trechos mais recentes podem se perder se você sair agora."}{" "}
          (O rascunho da evolução, se houver, fica salvo à parte.)
          </span>
        </p>
        <RodapeFolha>
        <div className="grid gap-2">
          <button
            type="button"
            onClick={() => {
              setConfirmarSairSemConcluir(false);
              setEscolhaAberta(true);
            }}
            className="bp-acao bm-cfg-salvar w-full text-sm"
          >
            Voltar e concluir
          </button>
          <button
            type="button"
            onClick={() => {
              setConfirmarSairSemConcluir(false);
              toast.info("Você saiu sem concluir", {
                description: "Dá para marcar falta do paciente ou falha técnica pela agenda até 23:30 de hoje.",
              });
              sairDaSala();
            }}
            className="bm-cfg-botao-sec w-full justify-center"
          >
            Sair mesmo assim
          </button>
        </div>
        </RodapeFolha>
      </FolhaConsulta>

      {/* Modal de Emissão de Receita */}
      {modalReceita && (
        <FolhaConsulta
          aberto
          onFechar={() => {
            if (emissao?.tipo !== "receita") setModalReceita(false);
          }}
          titulo="Emitir receita"
          subtitulo="Fica disponível para o paciente assim que for emitida."
          largura="md:max-w-[560px]"
          foraFecha={false}
        >
          <form
            onSubmit={salvarReceita}
            className="space-y-3"
          >
            <BannerAlergias alergias={dadosSeguranca?.alergias} />
            <CartaoAgenda id="sala-receita-med" icone={Pill} titulo="Medicamento" subtitulo="Busque pelo nome. Os seus mais usados aparecem primeiro.">
            <div className="space-y-3">
              <div>
                <label className="bm-cfg-rotulo mb-1">Título da receita (opcional)</label>
                <input
                  aria-label="Título da Receita"
                  value={recTitulo}
                  onChange={(e) => setRecTitulo(e.target.value)}
                  placeholder="Padrão: Receita — <medicamento>"
                  className={CAMPO}
                />
              </div>

              <div className="grid gap-3">
                <div>
                  <label className="bm-cfg-rotulo mb-1">Medicamento e dosagem</label>
                  <CampoMedicamentoBusca
                    valor={recMedicamento}
                    onChange={setRecMedicamento}
                    onSelecionar={aplicarSugestaoMedicamento}
                    frequentes={frequentes}
                    placeholder="Nome, concentração e forma"
                    className={CAMPO}
                    ariaLabel="Medicamento & Dosagem"
                    required
                  />
                </div>
                <div>
                  <label className="bm-cfg-rotulo mb-1">Duração</label>
                  <input
                  aria-label="Duração"
                    value={recDuracao}
                    onChange={(e) => setRecDuracao(e.target.value)}
                    placeholder="Ex.: 7 dias, uso contínuo"
                    className={CAMPO}
                    required
                  />
                </div>
              </div>

              <div>
                <label className="bm-cfg-rotulo mb-1">Posologia (modo de usar)</label>
                <input
                  aria-label="Posologia (modo de usar)"
                  value={recPosologia}
                  onChange={(e) => setRecPosologia(e.target.value)}
                  placeholder="Dose, via, frequência e horário"
                  className={CAMPO}
                  required
                />
              </div>

              <div>
                <label className="bm-cfg-rotulo mb-1">CID (opcional)</label>
                <CampoCidBusca
                  valor={recCid}
                  onChange={setRecCid}
                  ariaLabel="CID"
                  placeholder="Ex.: J30.1 ou “sinusite”"
                  className={CAMPO}
                />
              </div>

              <AlertasPrescricao medicamento={recMedicamento} dados={dadosSeguranca} />

              <label className="flex items-start gap-3 rounded-[14px] bg-[var(--cfg-linha)] px-3 py-3 cursor-pointer text-sm">
                <input
                  type="checkbox"
                  aria-label="Medicamento controlado"
                  checked={recControlado}
                  onChange={(e) => setRecControlado(e.target.checked)}
                  className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--cfg-azul)]"
                />
                <span>
                  <span className="block font-medium">Medicamento controlado</span>
                  <span className="block bm-cfg-texto-2 text-xs mt-0.5">
                    Receitas de medicamentos controlados só podem ser renovadas numa
                    chamada com o médico, não pela renovação curta.
                  </span>
                </span>
              </label>
            </div>
            </CartaoAgenda>

            <CartaoAgenda id="sala-receita-obs" icone={MessageSquareText} titulo="Para o paciente" subtitulo="Aparece junto da receita.">
              <div>
                <label className="bm-cfg-rotulo mb-1">Observações ao paciente</label>
                <textarea
                  aria-label="Observações ao Paciente"
                  value={recObs}
                  onChange={(e) => setRecObs(e.target.value)}
                  rows={2}
                  className={AREA}
                />
              </div>
            </CartaoAgenda>

            <div className="bm-cfg-cartao [&>div]:border-0 [&>div]:p-0">
            <SecaoKitsReceita
              medicoId={medicoKitsId}
              atual={{ medicamento: recMedicamento, posologia: recPosologia, duracao: recDuracao, controlado: recControlado }}
              onAplicar={aplicarKitReceita}
            />
            </div>

            <RodapeFolha>
              {erroEmissao?.tipo === "receita" ? (
                <p className="bm-cfg-erro mb-2" role="alert">
                  <TriangleAlert className="h-4 w-4 shrink-0" aria-hidden />
                  <span>{erroEmissao.texto}</span>
                </p>
              ) : null}
              <BotaoRodape type="submit" disabled={emissao?.tipo === "receita"}>
                {emissao?.tipo === "receita" ? <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden /> : null}
                {emissao?.tipo === "receita" ? "Emitindo…" : "Emitir e enviar ao paciente"}
              </BotaoRodape>
            </RodapeFolha>
          </form>
        </FolhaConsulta>
      )}

      {/* Modal de Emissão de Atestado */}
      {modalAtestado && (
        <FolhaConsulta
          aberto
          onFechar={() => {
            if (emissao?.tipo !== "atestado") setModalAtestado(false);
          }}
          titulo="Emitir atestado"
          subtitulo="Afastamento ou comparecimento."
          largura="md:max-w-[560px]"
          foraFecha={false}
        >
          <form
            onSubmit={salvarAtestado}
            className="space-y-3"
          >
            {/* Tipo do atestado (item 32): muda os campos exigidos e o
                texto gerado; o documento emitido mantém os mesmos campos. */}
            <div className="bm-cfg-abas !mb-0" role="radiogroup" aria-label="Tipo de atestado">
                {(
                  [
                    { id: "afastamento", rotulo: "Afastamento" },
                    { id: "comparecimento", rotulo: "Comparecimento" },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="radio"
                    aria-checked={atestTipo === t.id}
                    onClick={() => setAtestTipo(t.id)}
                    className="bm-cfg-aba"
                  >
                    {t.id === "afastamento" ? <CalendarDays className="h-4 w-4" aria-hidden /> : <Clock className="h-4 w-4" aria-hidden />}
                    {t.rotulo}
                  </button>
                ))}
            </div>

            <CartaoAgenda
              id="sala-atestado-periodo"
              icone={CalendarDays}
              titulo={atestTipo === "afastamento" ? "Período" : "Atendimento"}
              subtitulo={atestTipo === "afastamento" ? "Quantos dias e a partir de quando." : "O dia em que o paciente foi atendido."}
            >
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                {atestTipo === "afastamento" && (
                  <div>
                    <label className="bm-cfg-rotulo mb-1">Dias de afastamento</label>
                    <input
                    aria-label="Dias de Afastamento"
                      value={atestDias}
                      onChange={(e) => setAtestDias(e.target.value)}
                      type="number"
                      min="1"
                      className={CAMPO}
                      required
                    />
                  </div>
                )}
                <div>
                  <label className="bm-cfg-rotulo mb-1">
                    {atestTipo === "afastamento" ? "Início do afastamento" : "Data do atendimento"}
                  </label>
                  <input
                    aria-label={atestTipo === "afastamento" ? "Início do afastamento" : "Data do atendimento"}
                    value={atestInicio}
                    onChange={(e) => setAtestInicio(e.target.value)}
                    type="date"
                    className={CAMPO}
                    required
                  />
                </div>
              </div>
              {atestTipo === "afastamento" &&
                (() => {
                  const periodo = rotuloPeriodoAfastamento(atestInicio, parseInt(atestDias, 10) || 0);
                  return periodo ? (
                    <p className="bm-cfg-faixa !py-2 text-sm">
                      Período do afastamento: {periodo.inicio} a {periodo.fim}
                    </p>
                  ) : null;
                })()}
            </div>
            </CartaoAgenda>

            <CartaoAgenda id="sala-atestado-texto" icone={FileText} titulo="Conteúdo" subtitulo="O CID só entra com autorização do paciente.">
            <div className="space-y-3">
              <div>
                <label className="bm-cfg-rotulo mb-1">CID-10 (opcional)</label>
                <CampoCidBusca
                  valor={atestCid}
                  onChange={setAtestCid}
                  ariaLabel="CID-10"
                  placeholder="Somente com autorização do paciente"
                  className={CAMPO}
                />
              </div>

              <div>
                <label className="bm-cfg-rotulo mb-1">
                  {atestTipo === "afastamento" ? "Justificativa e recomendações" : "Observações (opcional)"}
                </label>
                <textarea
                  aria-label={atestTipo === "afastamento" ? "Justificativa e Recomendações" : "Observações (opcional)"}
                  value={atestObs}
                  onChange={(e) => setAtestObs(e.target.value)}
                  rows={3}
                  className={AREA}
                  required={atestTipo === "afastamento"}
                />
              </div>
            </div>
            </CartaoAgenda>

            <RodapeFolha>
              {erroEmissao?.tipo === "atestado" ? (
                <p className="bm-cfg-erro mb-2" role="alert">
                  <TriangleAlert className="h-4 w-4 shrink-0" aria-hidden />
                  <span>{erroEmissao.texto}</span>
                </p>
              ) : null}
              <BotaoRodape type="submit" disabled={emissao?.tipo === "atestado"}>
                {emissao?.tipo === "atestado" ? <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden /> : null}
                {emissao?.tipo === "atestado" ? "Emitindo…" : "Emitir atestado"}
              </BotaoRodape>
            </RodapeFolha>
          </form>
        </FolhaConsulta>
      )}

      {/* Modal de Solicitação de Exame */}
      {modalExame && (
        <FolhaConsulta
          aberto
          onFechar={() => {
            if (emissao?.tipo !== "exame") setModalExame(false);
          }}
          titulo="Pedir exame"
          subtitulo="O pedido vai para o paciente com as instruções de preparo."
          largura="md:max-w-[560px]"
          foraFecha={false}
        >
          <form
            onSubmit={salvarExame}
            className="space-y-3"
          >
            <CartaoAgenda id="sala-exame-pedido" icone={FlaskConical} titulo="Exames" subtitulo="Escreva o exame ou aplique um pacote salvo.">
            <div className="space-y-3">
              <div>
                <label className="bm-cfg-rotulo mb-1">Exame</label>
                <input
                  aria-label="Exame"
                  value={exameNome}
                  onChange={(e) => setExameNome(e.target.value)}
                  placeholder="Ex: Hemograma Completo, Raio-X de Tórax, TGO/TGP"
                  className={CAMPO}
                  required
                />
              </div>
              <div>
                <span className="bm-cfg-rotulo mb-1" id="sala-exame-urgencia">Urgência</span>
                <div className="grid grid-cols-3 gap-2" role="group" aria-labelledby="sala-exame-urgencia">
                  {["Rotina", "Prioritário", "Urgente"].map((u) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => setExameUrgencia(u)}
                      aria-pressed={exameUrgencia === u}
                      className="bm-cfg-chip !px-2"
                    >
                      {u}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="bm-cfg-rotulo mb-1">Instruções de preparo</label>
                <textarea
                  aria-label="Instruções de Preparo"
                  value={exameObs}
                  onChange={(e) => setExameObs(e.target.value)}
                  rows={3}
                  className={AREA}
                />
              </div>
            </div>
            </CartaoAgenda>

            <div className="bm-cfg-cartao [&>div]:border-0 [&>div]:p-0">
              <SecaoPacotesExames medicoId={medicoKitsId} atualExames={exameNome} onAplicar={aplicarPacoteExames} />
            </div>

            <RodapeFolha>
              {erroEmissao?.tipo === "exame" ? (
                <p className="bm-cfg-erro mb-2" role="alert">
                  <TriangleAlert className="h-4 w-4 shrink-0" aria-hidden />
                  <span>{erroEmissao.texto}</span>
                </p>
              ) : null}
              <BotaoRodape type="submit" disabled={emissao?.tipo === "exame"}>
                {emissao?.tipo === "exame" ? <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden /> : null}
                {emissao?.tipo === "exame" ? "Enviando…" : "Enviar pedido ao paciente"}
              </BotaoRodape>
            </RodapeFolha>
          </form>
        </FolhaConsulta>
      )}
    </SalaMedicoTela>
  );
}
