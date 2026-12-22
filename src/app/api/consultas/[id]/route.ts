import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { exigirSessao } from "@/lib/server/auth";
import { limitarAsync, resposta429 } from "@/lib/server/rate-limit";
import {
  aplicarSideEffects,
  consultaWire as consultaWireComum,
  includeFaltaWire,
  includePagamentoReembolsoWire,
  includeReservaVigente,
  parseDataHora,
  parseValor,
  type NotifPayload,
  type AuditPayload,
} from "@/lib/server/dados";
import { quandoClinica } from "@/lib/server/fuso";
import { consultaParaPapel } from "@/lib/privacidade-consulta";
import { erroHttp } from "@/lib/server/evolucao";
import { evolucaoImpedeConclusao } from "@/lib/evolucao-logica";
import { LIMITE_RESUMO_MEDICO } from "@/lib/resumo-medico";
import { statusAposFalhaDoMedico } from "@/lib/atendimento-tipo";
import {
  consultaEmHorarioVedado,
  diaBloqueado,
  ERRO_DIA_BLOQUEADO,
  ERRO_HORARIO_VEDADO,
  OPCOES_TX_TRAVA,
} from "@/lib/server/bloqueio-agenda";
import { estornarComissaoCaptador } from "@/lib/server/captador-comissoes";
import { falharPagamento } from "@/lib/server/pagamentos";
import {ok, falha, lerCorpoJson, textoDoCorpo} from "@/lib/server/http";
import { expirarCheckoutDaConsultaCancelada } from "@/lib/server/cancelamento-checkout";
import { desfechoExistente, lerPresencas } from "@/lib/server/presenca-consulta";
import { agendarPushNotificacoes } from "@/lib/server/push-notificacao";
import { pacienteEsteveNaSala } from "@/components/bion/medico/metricas";
import { consultaJaRepassada, ERRO_CONSULTA_REPASSADA } from "@/lib/server/repasse";
import { consultaDoPaciente } from "@/lib/server/sessao-paciente-cpf";
import {
  calcularMulta,
  cancelarReservasDoDia,
  cancelarReservasPendentes,
  criarReembolsoSeDevido,
  criarTransferenciaConsultaSeDevido,
  criarTransferenciaMultaCancelamento,
  prazoReembolsoAutomatico,
  horarioReservado,
  reaisParaCentavos,
  registrarEvento,
  STATUS_LIBERAM_HORARIO,
  type MotivoEvento,
  type PorEvento,
  type TipoEvento,
  validarNovoHorario,
  conferirHorarioNaTransacao,
  ERRO_CONSULTA_MUDOU,
  ERRO_HORARIO_OCUPADO,
  ERRO_PACIENTE_OCUPADO,
  HorarioIndisponivel,
  travarDias,
} from "@/lib/server/financeiro";

type Acao = "cancelar" | "concluir" | "remarcar" | "atualizar" | "salvarResumo";

/** O3: evolução iniciada pelo médico sem conduta não vira "concluída" pelo atalho do Encerrar. */
const ERRO_EVOLUCAO_SEM_CONDUTA =
  "Você começou a evolução desta consulta, mas a conduta está vazia: preencha a conduta e conclua pela evolução (a consulta conclui junto) — ou apague o conteúdo da evolução para concluir só com o resumo.";

const STATUS_VALIDOS = [
  "pendente_anamnese",
  "confirmada",
  "em_espera",
  "aguardando_reagendamento",
  "concluida",
  "cancelada",
  // Terminal de falta do paciente (gravado por gravarDesfecho). O admin
  // pode corrigir para cá pela ação "atualizar"; os demais fluxos a
  // tratam como já encerrada (cancelar/remarcar/concluir recusam).
  "falta_paciente",
];
// STATUS_LIBERAM_HORARIO (financeiro.ts) ainda não inclui falta_paciente
// (arquivo fora do escopo desta correção): para as checagens DESTA rota,
// falta_paciente já conta como liberando o horário.
const STATUS_LIBERAM_HORARIO_LOCAL = [...STATUS_LIBERAM_HORARIO, "falta_paciente"];

type EventoPendente = {
  tipo: TipoEvento;
  por: PorEvento;
  motivo: MotivoEvento;
  dataAnterior: Date;
  dataNova?: Date | null;
  multaCentavos?: number | null;
};
type ReembolsoPendente = { valorCentavos: number; multaCentavos: number; motivo: MotivoEvento };

/** Consulta em formato wire (mesma forma do carregarDados). */
async function consultaWire(id: string) {
  const c = await db.consulta.findUnique({
    where: { id },
    include: {
      medico: { select: { nome: true } },
      paciente: { select: { nome: true } },
      remarcacoes: includeReservaVigente(),
      eventos: includeFaltaWire,
      pagamento: includePagamentoReembolsoWire,
    },
  });
  return c ? consultaWireComum(c) : null;
}

/**
 * Ações sobre uma consulta — regras e eventos determinados PELO SERVIDOR:
 * - cancelar (paciente dono, médico dono ou admin). Fase financeira:
 *   · paciente: status "cancelada"; multa de 50% se faltar ≤24 h da data
 *     original (regra em financeiro.ts); se pagou, reembolso automático do
 *     valor menos a multa. Vindo de "aguardando_reagendamento": sem multa.
 *   · médico: consulta paga vai para "aguardando_reagendamento" (o paciente
 *     escolhe remarcar ou reembolso integral); não paga vai para "cancelada".
 *   · admin: "cancelada", sem multa, reembolso integral se pagou.
 * - concluir (médico dono ou admin)
 * - remarcar (paciente dono ou admin) — mantém o status: quem confirma a
 *   consulta é o pagamento; remarcar nunca confirma nem desconfirma.
 *   Exceção: vinda de "aguardando_reagendamento" (médico cancelou o dia ou
 *   falha técnica), volta para "confirmada" se estiver paga, sem multa.
 *   Paciente remarcando a ≤24 h da data original: multa registrada no evento.
 * Toda mudança de data/cancelamento grava um EventoConsulta na MESMA
 * transação da Consulta.
 * - atualizar (admin): medicoId (nunca nome), status com whitelist,
 *   pagamento segue trilha do módulo de pagamentos.
 * - salvarResumo (médico dono): autossalvamento do resumo da sala —
 *   grava SÓ o resumoMedico, sem mudar status, sem evento e sem
 *   notificação. Tratado à parte, antes do switch: nenhuma regra de
 *   cancelar/concluir/remarcar se aplica a um rascunho.
 *
 * Contrato delta: devolve APENAS a consulta atualizada + efeitos gerados.
 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const usuario = await exigirSessao();
    const { id } = await params;
    const body = (await lerCorpoJson(req)) as {
      acao: Acao;
      motivo?: string;
      /** Médico: true quando o cancelamento faz parte de "cancelar agenda do dia". */
      cancelarDia?: boolean;
      resumo?: string;
      data?: string;
      hora?: string;
      medicoId?: string;
      especialidade?: string;
      status?: string;
      pago?: boolean;
      valor?: string | number;
    };

    if (!body) {
      return Response.json({ erro: "Corpo da requisição inválido." }, { status: 400 });
    }

    const consulta = await db.consulta.findUnique({ where: { id } });
    if (!consulta) {
      return Response.json({ erro: "Consulta não encontrada." }, { status: 404 });
    }

    const ehDonoPaciente = consultaDoPaciente(usuario, consulta);
    const ehDonoMedico = consulta.medicoId === usuario.id;
    const ehAdmin = usuario.role === "ADMIN";

    if (!ehDonoPaciente && !ehDonoMedico && !ehAdmin) {
      return Response.json({ erro: "Acesso negado." }, { status: 403 });
    }

    // Item 27 (sala unificada): autossalvamento do RESUMO da sala — o
    // texto "Resumo da consulta" do painel lateral, que antes só era
    // gravado no "concluir" (e se perdia ao sair sem concluir). Grava
    // SÓ o resumoMedico: não muda status, não gera evento/notificação
    // e NÃO passa pelo portão do O3 (que é da conclusão — esta ação
    // nunca conclui nada). O "concluir" relê o resumo do corpo, então
    // o texto final continua sendo o que o médico vê na tela.
    if (body.acao === "salvarResumo") {
      if (!ehDonoMedico) {
        return Response.json({ erro: "Apenas o médico da consulta pode salvar o resumo." }, { status: 403 });
      }
      const textoResumo = textoDoCorpo(body.resumo);
      if (textoResumo === undefined) {
        return Response.json({ erro: "Resumo inválido." }, { status: 400 });
      }
      // O2 vale aqui também: teto explícito compartilhado, 400 claro,
      // SEM truncar — resumo cortado em silêncio era o defeito original.
      if (textoResumo.length > LIMITE_RESUMO_MEDICO) {
        return Response.json(
          {
            erro: `O resumo tem ${textoResumo.length.toLocaleString("pt-BR")} caracteres e passa do limite de ${LIMITE_RESUMO_MEDICO.toLocaleString("pt-BR")}: encurte o texto. Nada foi salvo nem cortado.`,
          },
          { status: 400 },
        );
      }
      // Consulta encerrada tem o resumo como registro clínico final:
      // um salvamento atrasado (o debounce em voo durante a conclusão,
      // por exemplo) não reescreve o que foi concluído.
      if (
        consulta.status === "concluida" ||
        consulta.status === "cancelada" ||
        consulta.status === "falta_paciente" ||
        consulta.status === "aguardando_reagendamento"
      ) {
        return Response.json(
          { erro: "Esta consulta já foi encerrada: o resumo não pode mais ser alterado por aqui." },
          { status: 409 },
        );
      }
      await db.consulta.update({ where: { id }, data: { resumoMedico: textoResumo } });
      const wire = await consultaWire(id);
      return ok({ consulta: wire ? consultaParaPapel(wire, usuario.role) : null });
    }

    const data: Parameters<typeof db.consulta.update>[0]["data"] = {};
    const eventos: NotifPayload[] = [];
    const audit: AuditPayload = { acao: "", categoria: "consulta", entidade: "consulta", entidadeId: id };
    const quando = quandoClinica(consulta.dataInicio);
    const por: PorEvento = ehAdmin ? "admin" : ehDonoMedico ? "medico" : "paciente";
    let evento: EventoPendente | null = null;
    let reembolso: ReembolsoPendente | null = null;
    // Horário que a consulta passa a ocupar: conferido de novo DENTRO da
    // transação, com a trava (médico, dia) do agendamento e do bloqueio do dia.
    let conferir: { medicoId: string; dataInicio: Date; pacienteId?: string; exigirAberta?: boolean } | null = null;
    const eventosAnteriores = () =>
      db.eventoConsulta.findMany({ where: { consultaId: id }, select: { por: true, em: true, dataAnterior: true, motivo: true, tipo: true, corrigidoEm: true } });

    switch (body.acao) {
      case "cancelar": {
        const limite = await limitarAsync(`cancelar:${usuario.id}`, 5, 60_000);
        if (!limite.permitido) return resposta429(limite.restanteSeg);
        if (consulta.status === "cancelada" || consulta.status === "concluida" || consulta.status === "falta_paciente") {
          return Response.json({ erro: "Esta consulta já foi encerrada." }, { status: 409 });
        }
        const valorCentavos = reaisParaCentavos(consulta.valor);
        if (por === "medico") {
          data.status = statusAposFalhaDoMedico(consulta);
          evento = { tipo: "cancelada", por, motivo: "agenda_cancelada", dataAnterior: consulta.dataInicio, multaCentavos: 0 };
        } else if (por === "admin") {
          data.status = "cancelada";
          evento = { tipo: "cancelada", por, motivo: "admin", dataAnterior: consulta.dataInicio, multaCentavos: 0 };
          if (consulta.pago) reembolso = { valorCentavos, multaCentavos: 0, motivo: "admin" };
        } else {
          const previa = calcularMulta({ consulta, eventos: await eventosAnteriores(), por });
          data.status = "cancelada";
          evento = {
            tipo: "cancelada",
            por,
            motivo: "pedido_paciente",
            dataAnterior: consulta.dataInicio,
            multaCentavos: previa.multaCentavos,
          };
          if (consulta.pago) {
            reembolso = { valorCentavos: previa.reembolsoCentavos, multaCentavos: previa.multaCentavos, motivo: "pedido_paciente" };
          }
        }
        // B8: motivo sem teto era embutido em notificação e auditoria —
        // agora com slice(0,300) e guarda de tipo (não-string vira vazio).
        data.motivoCancelamento = textoDoCorpo(body.motivo)?.trim().slice(0, 300) || "Não informado";
        // Sem prazo de reembolso automático: a consulta foi cancelada por outra via.
        data.reembolsoAutomaticoEm = null;
        const motivo = data.motivoCancelamento as string;
        const demais = [consulta.pacienteId, consulta.medicoId].filter((u) => u !== usuario.id);
        for (const destino of demais) {
          eventos.push({
            tipo: "agenda",
            titulo: "Consulta cancelada",
            texto: `${consulta.especialidade} de ${quando} foi cancelada. Motivo: ${motivo}`,
            usuarioId: destino,
          });
        }
        audit.acao = "CONSULTA_CANCELADA";
        audit.severidade = "warning";
        audit.detalhes = `Consulta ${consulta.especialidade} (${quando}) cancelada — Motivo: ${motivo}`;
        break;
      }
      case "concluir": {
        if (!ehDonoMedico && !ehAdmin) {
          return Response.json({ erro: "Apenas o médico pode concluir a consulta." }, { status: 403 });
        }
        // Estado terminal: falta do paciente nunca vira consulta concluída,
        // nem pelo admin (a correção, se for o caso, é pela ação
        // "atualizar" com a whitelist). Sem esta trava, o admin
        // ressuscitaria uma falta como realizada.
        if (consulta.status === "falta_paciente") {
          return Response.json({ erro: "Esta consulta já teve falta do paciente registrada e não pode ser concluída." }, { status: 409 });
        }
        // O2: o resumo NUNCA é truncado. Acima do teto (o mesmo da UI,
        // lib/resumo-medico) é 400 claro e nada é gravado — antes um
        // slice(0, 300) cortava o registro clínico em silêncio e o médico
        // só descobria (se descobrisse) relendo o prontuário depois.
        // Só o médico da consulta grava esse texto. O admin pode marcar
        // concluída, mas não escreve resumo clínico.
        const resumoConclusao = textoDoCorpo(body.resumo);
        const medicoGravaResumo = ehDonoMedico && !ehAdmin;
        if (medicoGravaResumo && resumoConclusao !== undefined && resumoConclusao.length > LIMITE_RESUMO_MEDICO) {
          return Response.json(
            {
              erro: `O resumo tem ${resumoConclusao.length.toLocaleString("pt-BR")} caracteres e passa do limite de ${LIMITE_RESUMO_MEDICO.toLocaleString("pt-BR")}: encurte o texto para concluir. Nada foi salvo nem cortado.`,
            },
            { status: 400 },
          );
        }
        // Regras do Alisson (06/10/2026), só para o MÉDICO (o admin corrige):
        // não conclui consulta com desfecho (falta/falha técnica, de quem for),
        // nem cancelada/aguardando reagendamento, nem sem o paciente ter
        // entrado na sala depois do horário (regra 4: aí só falta ou falha).
        if (ehDonoMedico && !ehAdmin) {
          if (consulta.status === "cancelada" || consulta.status === "aguardando_reagendamento") {
            return Response.json({ erro: "Esta consulta não pode ser concluída: ela foi cancelada ou aguarda reagendamento." }, { status: 409 });
          }
          if (await desfechoExistente(id)) {
            return Response.json({ erro: "Esta consulta já tem desfecho registrado (falta do paciente ou falha técnica)." }, { status: 409 });
          }
          // O3: o atalho do Encerrar não pode carimbar "concluída" uma
          // evolução que o médico COMEÇOU a escrever e deixou sem
          // conduta — a rota da evolução recusa concluir sem conduta, e
          // esta via concluía as duas coisas sem olhar. O casco vazio
          // criado na entrada da sala (garantirEvolucao) NÃO é evolução
          // iniciada: quem conclui só com o resumo lateral segue normal.
          const evAtual = await db.evolucao.findUnique({
            where: { consultaId: id },
            select: { status: true, dados: true, triagem: true, exames: true, medicamentos: true, conduta: true, cid: true, documentos: true },
          });
          if (evAtual && evolucaoImpedeConclusao(evAtual)) {
            return Response.json({ erro: ERRO_EVOLUCAO_SEM_CONDUTA, evolucaoSemConduta: true }, { status: 409 });
          }
          if (consulta.status !== "concluida") {
            const { paciente } = await lerPresencas(consulta);
            if (!pacienteEsteveNaSala(consulta.dataInicio.getTime(), paciente)) {
              return Response.json(
                {
                  erro: "O paciente não entrou na sala depois do horário: marque \"Paciente não compareceu\" ou \"Falha técnica\".",
                  semPaciente: true,
                },
                { status: 409 },
              );
            }
          }
        }
        data.status = "concluida";
        // O2: resumo já validado no início desta ação (teto explícito,
        // sem truncar); grava o texto INTEIRO, ou null quando o corpo
        // não traz string (guarda de tipo do B8, sem o corte).
        // O admin não entra aqui: o texto clínico fica só no prontuário
        // que o médico gravou, e a auditoria não leva trecho nenhum.
        if (medicoGravaResumo && body.resumo !== undefined) data.resumoMedico = resumoConclusao ?? null;
        eventos.push({
          tipo: "agenda",
          titulo: "Consulta concluída",
          texto: `Atendimento de ${consulta.especialidade} (${quando}) finalizado. Acesse o resumo e documentos emitidos.`,
          usuarioId: consulta.pacienteId,
        });
        audit.acao = "CONSULTA_CONCLUIDA";
        audit.detalhes = `Consulta ${consulta.especialidade} (${quando}) concluída`;
        break;
      }
      case "remarcar": {
        if (!ehDonoPaciente && !ehAdmin) {
          return Response.json({ erro: "Apenas o paciente ou admin podem remarcar." }, { status: 403 });
        }
        const horario = await validarNovoHorario(consulta, body.data, body.hora);
        if (!horario.ok) return Response.json({ erro: horario.erro }, { status: horario.status });
        data.dataInicio = horario.dataInicio;
        conferir = { medicoId: consulta.medicoId, dataInicio: horario.dataInicio, exigirAberta: true };
        // Regra de status no SERVIDOR: remarcar NÃO altera confirmação —
        // quem confirma é o pagamento (confirmarPagamento). Legado
        // "pendente_anamnese" permanece até a trilha de pagamento resolver.
        data.remarcada = true;
        // Remarcou: o prazo do reembolso automático perde o efeito (regras 4 e 5).
        data.reembolsoAutomaticoEm = null;
        if (consulta.status === "cancelada" || consulta.status === "concluida" || consulta.status === "falta_paciente") {
          return Response.json({ erro: "Esta consulta já foi encerrada." }, { status: 409 });
        }
        const vindoDeReagendamento = consulta.status === "aguardando_reagendamento";
        if (vindoDeReagendamento) data.status = "confirmada";
        const multaRemarcar =
          por === "paciente"
            ? calcularMulta({ consulta, eventos: await eventosAnteriores(), por }).multaCentavos
            : 0;
        // Multa > 0: a nova data só vale depois de a multa ser paga
        // (POST /api/consultas/[id]/remarcacao). Aqui nunca muda sem pagar.
        if (multaRemarcar > 0) {
          return Response.json(
            {
              erro: "Remarcar faltando 24 h ou menos tem multa: pague a multa para confirmar a nova data.",
              multaCentavos: multaRemarcar,
              usar: "remarcacao",
            },
            { status: 402 },
          );
        }
        evento = {
          tipo: "remarcada",
          por,
          motivo:
            por === "admin"
              ? "admin"
              : consulta.status === "aguardando_reagendamento"
                ? "reagendamento"
                : "pedido_paciente",
          dataAnterior: consulta.dataInicio,
          dataNova: data.dataInicio,
          multaCentavos: multaRemarcar,
        };
        const novoQuando = quandoClinica(data.dataInicio);
        for (const destino of [consulta.pacienteId, consulta.medicoId]) {
          if (destino === usuario.id && !ehAdmin) continue;
          eventos.push({
            tipo: "agenda",
            titulo: "Consulta remarcada",
            texto: `${consulta.especialidade} remarcada para ${novoQuando}. A agenda foi atualizada.`,
            usuarioId: destino,
          });
        }
        audit.acao = "CONSULTA_REMARCADA";
        audit.severidade = "warning";
        audit.detalhes = `Consulta ${consulta.especialidade} remarcada para ${novoQuando} (status ${vindoDeReagendamento ? "aguardando_reagendamento → confirmada" : `mantido: ${consulta.status}`})${multaRemarcar ? ` — multa registrada: R$ ${(multaRemarcar / 100).toFixed(2)}` : ""}`;
        break;
      }
      case "atualizar": {
        if (!ehAdmin) {
          return Response.json({ erro: "Apenas administradores podem editar consultas." }, { status: 403 });
        }
        if (body.data && body.hora) {
          data.dataInicio = parseDataHora(body.data, body.hora);
          if (data.dataInicio.getTime() !== consulta.dataInicio.getTime()) {
            evento = { tipo: "remarcada", por: "admin", motivo: "admin", dataAnterior: consulta.dataInicio, dataNova: data.dataInicio, multaCentavos: 0 };
          }
        }
        if (body.medicoId) {
          const novoMedico = await db.user.findFirst({
            where: { id: body.medicoId, role: "MEDICO" },
          });
          if (!novoMedico) {
            return Response.json({ erro: "Médico não encontrado." }, { status: 400 });
          }
          if (novoMedico.id !== consulta.medicoId && (await consultaJaRepassada(id))) {
            return Response.json({ erro: ERRO_CONSULTA_REPASSADA }, { status: 409 });
          }
          data.medicoId = novoMedico.id;
        }
        if (data.dataInicio && Number.isNaN((data.dataInicio as Date).getTime())) {
          return Response.json({ erro: "Data ou horário inválido." }, { status: 400 });
        }
        if (body.status && !STATUS_VALIDOS.includes(body.status)) {
          return Response.json({ erro: "Status inválido." }, { status: 400 });
        }
        // Agenda da combinação RESULTANTE (médico + horário + status): confere
        // dia bloqueado, janela vedada 23:00–00:00 (São Paulo), conflito do
        // médico, conflito do paciente e reserva vigente de outra consulta
        // quando a data ou o médico mudam, ou quando
        // uma consulta que liberava o horário (cancelada/concluída/aguardando
        // reagendamento) volta a ocupá-lo. Cancelar nunca é barrado.
        {
          const novoInicio = (data.dataInicio as Date | undefined) ?? consulta.dataInicio;
          const novoMedicoId = (data.medicoId as string | undefined) ?? consulta.medicoId;
          const novoStatus = body.status ?? consulta.status;
          const mudou = novoInicio.getTime() !== consulta.dataInicio.getTime() || novoMedicoId !== consulta.medicoId;
          const voltaAOcupar =
            STATUS_LIBERAM_HORARIO_LOCAL.includes(consulta.status) && !STATUS_LIBERAM_HORARIO_LOCAL.includes(novoStatus);
          const vaiOcupar = !STATUS_LIBERAM_HORARIO_LOCAL.includes(novoStatus);
          if (vaiOcupar && (mudou || voltaAOcupar)) {
            conferir = { medicoId: novoMedicoId, dataInicio: novoInicio, pacienteId: consulta.pacienteId };
            // Resposta rápida; a checagem que vale é a da transação travada, abaixo.
            if (await diaBloqueado(db, novoMedicoId, novoInicio)) {
              return Response.json({ erro: ERRO_DIA_BLOQUEADO }, { status: 409 });
            }
            // Sem teleconsulta entre 23:00 e 00:00 (São Paulo); a transação confere de novo.
            if (consultaEmHorarioVedado(novoInicio)) {
              return Response.json({ erro: ERRO_HORARIO_VEDADO }, { status: 409 });
            }
            const [choqueMedico, choquePaciente, reservado] = await Promise.all([
              db.consulta.findFirst({
                where: { id: { not: id }, medicoId: novoMedicoId, dataInicio: novoInicio, status: { notIn: STATUS_LIBERAM_HORARIO_LOCAL } },
                select: { id: true },
              }),
              db.consulta.findFirst({
                where: { id: { not: id }, pacienteId: consulta.pacienteId, dataInicio: novoInicio, status: { notIn: STATUS_LIBERAM_HORARIO_LOCAL } },
                select: { id: true },
              }),
              horarioReservado(novoMedicoId, novoInicio, id),
            ]);
            if (choqueMedico || reservado) {
              return Response.json({ erro: ERRO_HORARIO_OCUPADO }, { status: 409 });
            }
            if (choquePaciente) {
              return Response.json({ erro: ERRO_PACIENTE_OCUPADO }, { status: 409 });
            }
          }
        }
        if (body.especialidade) data.especialidade = body.especialidade;
        if (body.status) {
          if (!STATUS_VALIDOS.includes(body.status)) {
            return Response.json({ erro: "Status inválido." }, { status: 400 });
          }
          data.status = body.status;
          if (body.status === "cancelada" && consulta.status !== "cancelada") {
            evento = { tipo: "cancelada", por: "admin", motivo: "admin", dataAnterior: consulta.dataInicio, multaCentavos: 0 };
          }
          // Modelo 21/11: falta do paciente paga começa a contar 7 dias
          // corridos para o reembolso automático; qualquer outro status
          // resultante cancela um prazo antes aberto.
          data.reembolsoAutomaticoEm =
            body.status === "falta_paciente" && consulta.pago ? prazoReembolsoAutomatico(new Date()) : null;
        }
        if (body.valor !== undefined) data.valor = parseValor(body.valor);
        if (body.pago !== undefined) {
          // O admin não marca pagamento à mão: a confirmação vem só do gateway
          // (webhook) ou do fluxo do paciente. Nada de "simulado" por aqui.
          const cobranca = await db.pagamento.findUnique({ where: { consultaId: consulta.id }, select: { id: true, status: true } });
          if (body.pago) {
            if (!(consulta.pago && cobranca?.status === "confirmado")) {
              return Response.json(
                { erro: "O administrador não pode marcar uma consulta como paga manualmente. O pagamento só é confirmado pela cobrança (Stripe)." },
                { status: 409 },
              );
            }
            // Já paga e confirmada: nada a mudar.
          } else {
            if (cobranca?.status === "confirmado") {
              return Response.json(
                { erro: "O pagamento desta consulta já está confirmado. Não dá para desmarcar como pago; use o reembolso." },
                { status: 409 },
              );
            }
            if (cobranca) await falharPagamento(cobranca.id, "simulado");
            data.pago = false;
          }
          audit.acao = "PAGAMENTO_ATUALIZADO_ADMIN";
          audit.categoria = "pagamento";
          audit.detalhes = `Pagamento da consulta ${consulta.id} definido como ${body.pago ? "pago" : "não pago"} pelo admin`;
        } else {
          audit.acao = "CONSULTA_ATUALIZADA";
          audit.detalhes = `Consulta ${consulta.id} atualizada pelo admin (campos: ${Object.keys(body).filter((k) => k !== "acao").join(", ")})`;
        }
        break;
      }
      default:
        return Response.json({ erro: "Ação inválida." }, { status: 400 });
    }

    const ev = evento as EventoPendente | null;
    const re = reembolso as ReembolsoPendente | null;
    const alvo = conferir as typeof conferir;
    // Unificação do "concluir": concluir a consulta encerra o rascunho de
    // evolução dela na mesma transação (abaixo). A UI usa o flag para o
    // toast, sem segundo POST — não há sucesso parcial: se a transação
    // falha, nem consulta nem evolução mudam.
    let evolucaoEncerrada = false;
    // O3 (defesa em profundidade): a pré-checagem do "concluir" já
    // recusou a evolução iniciada sem conduta; dentro da transação o
    // rascunho é relido e a MESMA regra barra o carimbo "concluída" se
    // um autosave esvaziar a conduta entre a checagem e a escrita. Só
    // para o médico dono — o fluxo do admin (correção) não muda.
    const exigirCondutaEvolucao = ehDonoMedico && !ehAdmin;
    try {
      await db.$transaction(async (tx) => {
        if (alvo) {
          // Dia atual e dia novo, em ordem fixa (sem deadlock); depois confere
          // que ninguém mexeu na consulta e que o horário continua livre.
          await travarDias(tx, [
            { medicoId: consulta.medicoId, instante: consulta.dataInicio },
            { medicoId: alvo.medicoId, instante: alvo.dataInicio },
          ]);
          const atual = await tx.consulta.findUnique({ where: { id }, select: { medicoId: true, dataInicio: true, status: true } });
          if (
            !atual ||
            atual.medicoId !== consulta.medicoId ||
            atual.dataInicio.getTime() !== consulta.dataInicio.getTime() ||
            (alvo.exigirAberta && (atual.status === "cancelada" || atual.status === "concluida"))
          ) {
            throw new HorarioIndisponivel(ERRO_CONSULTA_MUDOU);
          }
          const erro = await conferirHorarioNaTransacao(tx, { consultaId: id, ...alvo });
          if (erro) throw new HorarioIndisponivel(erro);
        }
        await tx.consulta.update({ where: { id }, data });
        // Modelo 21/11: a transferência nasce no desfecho "realizada" (status
        // concluida). Idempotente: um clique duplo não cria outra linha.
        if (data.status === "concluida") await criarTransferenciaConsultaSeDevido(tx, id);
        // M-22 da auditoria, estendido ao "concluir": consulta encerrada
        // não pode deixar rascunho de evolução prendendo a trava do médico
        // para sempre. O rascunho é ENCERRADO na mesma transação
        // ("concluida" com nota no rascunho), liberando o próximo
        // atendimento — concluir a consulta conclui o rascunho dela, e
        // concluir a evolução conclui a consulta (rota de evolução).
        if (data.status === "cancelada" || data.status === "aguardando_reagendamento" || data.status === "concluida") {
          const rascunho = await tx.evolucao.findUnique({ where: { consultaId: id }, select: { id: true, status: true, rascunho: true, dados: true, triagem: true, exames: true, medicamentos: true, conduta: true, cid: true, documentos: true } });
          if (rascunho && rascunho.status === "rascunho") {
            // O3: concluir a consulta carimbando "concluída" uma evolução
            // iniciada e sem conduta desfaz a transação inteira — nem a
            // consulta nem a evolução concluem pela metade.
            if (data.status === "concluida" && exigirCondutaEvolucao && evolucaoImpedeConclusao(rascunho)) {
              throw erroHttp(409, ERRO_EVOLUCAO_SEM_CONDUTA);
            }
            let nota = {};
            try { nota = JSON.parse(rascunho.rascunho || "{}") as Record<string, unknown>; } catch { /* rascunho inválido */ }
            await tx.evolucao.update({
              where: { id: rascunho.id },
              data: {
                status: "concluida",
                concluidaEm: new Date(),
                rascunho: JSON.stringify({
                  ...nota,
                  encerradaPor: data.status === "concluida" ? "consulta_concluida" : "consulta_cancelada",
                }),
              },
            });
            evolucaoEncerrada = true;
          }
        }
        if (ev) await registrarEvento(tx, { consultaId: id, atorId: usuario.id, ...ev });
        // Cancelamento (qualquer pessoa) ou mudança de data por outra via:
        // a reserva de remarcação paga perde a validade na mesma transação.
        if (data.status === "cancelada" || data.status === "aguardando_reagendamento" || ev?.tipo === "remarcada") {
          await cancelarReservasPendentes(tx, id);
        }
        // Consulta encerrada por esta via (cancelar/concluir/admin) também
        // encerra a espera do médico: sem isso a espera ficava "expirada" na
        // fila do admin mesmo com a consulta já cancelada (caso resolvido).
        if (data.status === "cancelada" || data.status === "concluida") {
          await tx.esperaMedico.updateMany({
            where: { consultaId: id, status: { in: ["aguardando", "expirada"] } },
            data: { status: "cancelada", resolvidoEm: new Date() },
          });
        }
        if (por === "medico" && body.acao === "cancelar" && body.cancelarDia) {
          await cancelarReservasDoDia(tx, consulta.medicoId, consulta.dataInicio);
        }
        // Captadores: consulta cancelada não gera comissão, mesmo com multa retida.
        if (data.status === "cancelada") await estornarComissaoCaptador(tx, id, "cancelamento");
        if (re) {
          await criarReembolsoSeDevido(tx, { consultaId: id, solicitadoPor: usuario.id, ...re });
          // Regra 7: a metade do médico na multa de cancelamento é
          // transferida quando a multa é aplicada (taxa sai dessa metade).
          if (re.multaCentavos > 0) await criarTransferenciaMultaCancelamento(tx, id, re.multaCentavos);
        }
      }, alvo ? OPCOES_TX_TRAVA : undefined);
    } catch (e) {
      if (e instanceof HorarioIndisponivel) return Response.json({ erro: e.message }, { status: e.status });
      throw e;
    }
    // N-01: consulta NÃO paga cancelada (paciente, médico ou admin) → expira a
    // sessão de checkout aberta. Melhor esforço, depois do commit: falha no
    // Stripe não desfaz o cancelamento (o webhook reembolsa se pagarem).
    if (data.status === "cancelada" && !consulta.pago) await expirarCheckoutDaConsultaCancelada(id);
    const efeitos = await aplicarSideEffects(usuario, eventos, audit);
    // Item 12: cancelamento/remarcação que cai para o médico também vira
    // Web Push (as notificações ao paciente da mesma lista não disparam:
    // o filtro é o medicoId). Genérico, em after(), sem bloquear.
    agendarPushNotificacoes(eventos, consulta.medicoId);
    const atualizada = await consultaWire(id);

    return ok({
      // Auditoria admin 09/11: o admin não recebe o resumo clínico do médico.
      consulta: atualizada ? consultaParaPapel(atualizada, usuario.role) : atualizada,
      ...(body.acao === "concluir" ? { evolucaoConcluida: evolucaoEncerrada } : {}),
      ...(efeitos.notificacoes.length ? { notificacoes: efeitos.notificacoes } : {}),
      ...(efeitos.audit ? { audit: efeitos.audit } : {}),
    });
  } catch (erro) {
    return falha(erro);
  }
}
