import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { exigirPapel, registrarAudit } from "@/lib/server/auth";
import { enviarEmailAprovacaoMedico } from "@/lib/server/email";
import { aplicarSideEffects, medicoWire, type EfeitosCriados } from "@/lib/server/dados";
import { notaReal } from "@/lib/server/notas-medico";
import { estaAnonimizado } from "@/lib/server/lgpd";
import {ok, falha, lerCorpoJson, corpoObjeto} from "@/lib/server/http";
import { erroGradeVedada, horariosVedadosDaGrade } from "@/lib/server/bloqueio-agenda";
import { normalizarGrade, serializarGrade, listasDaGrade } from "@/lib/grade-semana";
import { lerDiasAtendimentoDoCorpo } from "@/lib/dias-atendimento";

type MedicoPatch = {
  acao?: "aprovar" | "suspender" | "atualizar";
  nome?: string;
  crm?: string;
  especialidade?: string;
  subespecialidades?: string[];
  valor?: number;
  formacao?: string;
  experiencia?: string;
  idiomas?: string[];
  bio?: string;
  horariosDisponiveis?: string[];
  /** Grade por dia da semana: listas próprias por dia ("0"=Dom … "6"=Sáb)
   *  que substituem o padrão naquele dia. Campo independente do padrão:
   *  enviar só um dos dois preserva o outro (ver gravação, abaixo). */
  horariosPorDia?: Record<string, string[]>;
  diasAtendimento?: number[];
  pausasSemanais?: {dia: number; inicio: string; fim: string}[];
  foto?: string;
  /** Não é um campo editável: mudar status é "aprovar"/"suspender" (abaixo). */
  status?: string;
};

/** Campos que o PRÓPRIO médico pode editar no seu perfil. Nome, CRM,
 *  especialidade e status são validados/alterados só pelo administrador. */
const CAMPOS_AUTOEDICAO = new Set([
  "acao",
  "bio",
  "formacao",
  "experiencia",
  "idiomas",
  "subespecialidades",
  "valor",
  "horariosDisponiveis",
  "horariosPorDia",
  "diasAtendimento",
  "pausasSemanais",
  "foto",
]);
const TAM_MAX_TEXTO = 2000;
const TAM_MAX_FOTO = 700_000; // data URL (~500 KB de imagem)

function erroHttp(mensagem: string, status: number) {
  return Response.json({ erro: mensagem }, { status });
}

/**
 * Dá baixa no alerta "Novo médico aguardando aprovação" deste médico. O aviso
 * é um broadcast para a administração criado no cadastro (cadastro.ts); quando
 * o caso é resolvido (aprovado ou suspenso) ele não pode seguir pendente de
 * leitura. O registro permanente fica na auditoria (MEDICO_APROVADO/SUSPENSO).
 * Casa pelo CRM no texto do aviso ("… · CRM 17410 MT. Confira…"), com espaço
 * antes e ponto depois para não confundir "12345 GO" com "123456 GO".
 */
async function baixarAlertaPendenteMedico(crm: string) {
  const nucleo = crm.replace(/^CRM\s+/i, "").trim();
  if (!nucleo) return;
  await db.notificacao.deleteMany({
    where: {
      usuarioId: null,
      paraRole: "ADMIN",
      titulo: "Novo médico aguardando aprovação",
      texto: { contains: ` ${nucleo}.` },
    },
  });
}

/**
 * Valida pausas semanais (mesma regra da UI em AgendaSheet): cada pausa
 * precisa de dia (0–6) e inicio/fim em HH:MM, com inicio < fim, e pausas do
 * mesmo dia não podem se sobrepor (inicio < fim da outra e vice-versa).
 * Devolve mensagem de erro ou null. Usada na autoedição e no PATCH do admin.
 */
function validarPausas(pausas: unknown): string | null {
  if (!Array.isArray(pausas)) return "pausasSemanais deve ser um array.";
  for (const pa of pausas) {
    if (
      !pa || typeof pa !== "object" ||
      typeof (pa as { dia?: unknown }).dia !== "number" || (pa as { dia: number }).dia < 0 || (pa as { dia: number }).dia > 6 ||
      typeof (pa as { inicio?: unknown }).inicio !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test((pa as { inicio: string }).inicio) ||
      typeof (pa as { fim?: unknown }).fim !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test((pa as { fim: string }).fim)
    ) {
      return "pausasSemanais inválido. Cada pausa precisa de dia (0-6), inicio e fim (HH:MM).";
    }
    if ((pa as { inicio: string }).inicio >= (pa as { fim: string }).fim) {
      return "A pausa precisa começar antes de terminar.";
    }
  }
  for (let i = 0; i < pausas.length; i++) {
    for (let j = i + 1; j < pausas.length; j++) {
      const a = pausas[i] as { dia: number; inicio: string; fim: string };
      const b = pausas[j] as { dia: number; inicio: string; fim: string };
      if (a.dia === b.dia && a.inicio < b.fim && b.inicio < a.fim) {
        return "Duas pausas se sobrepõem no mesmo dia.";
      }
    }
  }
  return null;
}

/** Valida o PATCH de autoedição do médico. Devolve mensagem de erro ou null. */
function validarAutoedicao(
  body: MedicoPatch,
  atual: { nome: string; crm: string; especialidade: string },
): string | null {
  if (body.acao && body.acao !== "atualizar") return "Ação permitida apenas ao administrador.";
  // Tipo errado (nome: 5, crm não-texto) quebrava no .trim() e virava 500.
  // Só o caminho do médico: o admin valida identidade no #161.
  const rotulosIdentidade = { nome: "Nome", crm: "CRM", especialidade: "Especialidade" } as const;
  for (const k of ["nome", "crm", "especialidade"] as const) {
    const v: unknown = body[k];
    if (v === undefined) continue;
    if (typeof v !== "string") return `${rotulosIdentidade[k]} deve ser um texto.`;
  }
  // O cliente pode reenviar nome/CRM/especialidade sem alteração; mudar exige admin.
  if (body.nome !== undefined && body.nome.trim() !== atual.nome) {
    return "Alteração de nome é feita pelo administrador.";
  }
  if (body.crm !== undefined && body.crm.trim() !== atual.crm) {
    return "Alteração de CRM é feita pelo administrador (requer nova validação).";
  }
  if (body.especialidade !== undefined && body.especialidade.trim() !== atual.especialidade) {
    return "Alteração de especialidade é feita pelo administrador.";
  }
  for (const k of Object.keys(body)) {
    if (!CAMPOS_AUTOEDICAO.has(k) && !["nome", "crm", "especialidade"].includes(k)) {
      return `Campo não editável: ${k}.`;
    }
  }
  return validarCamposComuns(body);
}

const TAM_MAX_IDENTIDADE = 120;

/**
 * Valida o "atualizar" do ADMIN (auditoria admin 09/11): antes o admin não
 * passava por validação nenhuma — valor negativo/zero ou acima do teto era
 * gravado (o preço que o paciente paga), CRM/especialidade em branco eram
 * gravados e um tipo errado (valor "150", nome 5) virava 500 no Prisma.
 * Mesmas regras de valor/grade/textos da autoedição e do POST de criação.
 * Devolve mensagem de erro ou null.
 */
function validarEdicaoAdmin(body: MedicoPatch): string | null {
  const rotulos = { nome: "Nome", crm: "CRM", especialidade: "Especialidade" } as const;
  for (const k of ["nome", "crm", "especialidade"] as const) {
    const v: unknown = body[k];
    if (v === undefined) continue;
    if (typeof v !== "string" || !v.trim()) return `${rotulos[k]} não pode ficar em branco.`;
    if (v.trim().length > TAM_MAX_IDENTIDADE) return `${rotulos[k]} muito longo (máx. ${TAM_MAX_IDENTIDADE} caracteres).`;
  }
  return validarCamposComuns(body);
}

/** Regras de campo comuns à autoedição do médico e à edição do admin. */
function validarCamposComuns(body: MedicoPatch): string | null {
  if (body.valor !== undefined) {
    // Decisão do Alisson (29/11): não existe teto nem piso de preço. O servidor
    // só recusa o que não é preço — zero (reservado ao retorno grátis, que o
    // próprio servidor cria), negativo e não numérico.
    if (typeof body.valor !== "number" || !Number.isFinite(body.valor) || body.valor <= 0) {
      return "Informe um valor de consulta maior que zero.";
    }
  }
  for (const k of ["bio", "formacao", "experiencia"] as const) {
    const v = body[k];
    if (v !== undefined && (typeof v !== "string" || v.length > TAM_MAX_TEXTO)) {
      return `Campo ${k} inválido (máx. ${TAM_MAX_TEXTO} caracteres).`;
    }
  }
  for (const k of ["idiomas", "subespecialidades", "horariosDisponiveis"] as const) {
    const v = body[k];
    if (v !== undefined && (!Array.isArray(v) || v.length > 100 || v.some((x) => typeof x !== "string" || x.length > 60))) {
      return `Campo ${k} inválido.`;
    }
  }
  if (body.horariosDisponiveis?.some((h) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(h))) {
    return "Horários devem estar no formato HH:MM.";
  }
  if (body.horariosPorDia !== undefined) {
    const porDia = body.horariosPorDia;
    if (!porDia || typeof porDia !== "object" || Array.isArray(porDia)) {
      return "Campo horariosPorDia inválido.";
    }
    for (const [dia, lista] of Object.entries(porDia)) {
      if (!/^[0-6]$/.test(dia)) return "horariosPorDia: dia deve ser de 0 (Dom) a 6 (Sáb).";
      if (!Array.isArray(lista) || lista.length > 100 || lista.some((x) => typeof x !== "string" || x.length > 60)) {
        return "Campo horariosPorDia inválido.";
      }
      if (lista.some((h) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(h))) {
        return "Horários devem estar no formato HH:MM.";
      }
    }
  }
  if (body.diasAtendimento !== undefined) {
    // Aceita dias como texto ("1"), formato antigo gravado em produção, e
    // troca no próprio corpo pelos números, para gravar já normalizado.
    const lido = lerDiasAtendimentoDoCorpo(body.diasAtendimento);
    if (!lido.ok) {
      return "diasAtendimento deve ser um array de números de 0 (Dom) a 6 (Sáb).";
    }
    body.diasAtendimento = lido.dias;
  }
  if (body.pausasSemanais !== undefined) {
    const erroPausas = validarPausas(body.pausasSemanais);
    if (erroPausas) return erroPausas;
  }
  if (body.foto !== undefined) {
    if (
      typeof body.foto !== "string" ||
      body.foto.length > TAM_MAX_FOTO ||
      (body.foto !== "" && !/^data:image\/(png|jpe?g|webp);base64,/.test(body.foto))
    ) {
      return "Foto inválida (PNG, JPEG ou WebP, até ~500 KB).";
    }
  }
  return null;
}

/** Ações administrativas sobre médicos: aprovar, suspender, editar e excluir.
 *  O próprio MÉDICO pode usar a ação "atualizar" no SEU perfil, restrita aos
 *  campos de CAMPOS_AUTOEDICAO (bio, formação, valor, horários, foto…).
 *  Contrato delta (auditoria FASE 2): toda ação devolve APENAS o médico
 *  atualizado + efeitos (notificações/auditoria) — sem recarregar o estado. */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const ator = await exigirPapel("ADMIN", "MEDICO");
    const { id } = await params;
    // Auditoria admin 09/11: lista ou texto no corpo ("[]", "\"x\"") passava
    // como edição vazia com 200 e auditoria "dados atualizados ()".
    const body = corpoObjeto(await lerCorpoJson(req)) as MedicoPatch | null;

    if (!body) {
      return Response.json({ erro: "Corpo da requisição inválido." }, { status: 400 });
    }
    // ator = ADMIN (gestão) ou o próprio MÉDICO (autoedição restrita)
    const autoedicao = ator.role === "MEDICO";

    // Médico só edita o PRÓPRIO perfil (comparação por ID, nunca por nome).
    if (autoedicao && ator.id !== id) {
      return erroHttp("Acesso negado", 403);
    }

    const medico = await db.user.findFirst({
      where: { id, role: "MEDICO" },
      include: { perfilMedico: true },
    });
    if (!medico?.perfilMedico) {
      return Response.json({ erro: "Médico não encontrado." }, { status: 404 });
    }

    // Auditoria admin 09/11: médico arquivado ou anonimizado (LGPD) não volta
    // por "aprovar"/"suspender"/"atualizar". Antes o servidor reativava o
    // login e o perfil de quem foi arquivado (a tela só esconde o botão), e o
    // "atualizar" podia re-identificar um cadastro anonimizado.
    if (medico.perfilMedico.status === "arquivado" || estaAnonimizado(medico)) {
      return erroHttp(
        estaAnonimizado(medico)
          ? "Cadastro anonimizado (LGPD): não pode ser reativado nem editado."
          : "Cadastro arquivado: não pode ser reativado nem editado.",
        409,
      );
    }

    if (!autoedicao && (body.acao ?? "atualizar") === "atualizar") {
      const erro = validarEdicaoAdmin(body);
      if (erro) return erroHttp(erro, 400);
    }

    if (autoedicao) {
      const erro = validarAutoedicao(body, {
        nome: medico.nome,
        crm: medico.perfilMedico.crm,
        especialidade: medico.perfilMedico.especialidade,
      });
      if (erro) return erroHttp(erro, erro === "Ação permitida apenas ao administrador." ? 403 : 400);
    }

    const acao = body.acao ?? "atualizar";
    if (acao !== "aprovar" && acao !== "suspender" && acao !== "atualizar") {
      return erroHttp("Ação inválida: use aprovar, suspender ou atualizar.", 400);
    }
    // Sem teleconsulta entre 23:00 e 00:00 (São Paulo): vale para o médico e
    // para o administrador. Horário cuja consulta (DURACAO_CONSULTA_MIN)
    // encosta na janela → 400, nada é gravado.
    if (acao === "atualizar") {
      // Vedados (23:00–00:00) valem para TODAS as listas da grade: o padrão
      // e cada lista própria por dia da semana.
      const vedados = [
        ...horariosVedadosDaGrade(body.horariosDisponiveis),
        ...(body.horariosPorDia
          ? listasDaGrade(normalizarGrade({ padrao: [], dias: body.horariosPorDia })).flatMap((l) =>
              horariosVedadosDaGrade(l),
            )
          : []),
      ];
      if (vedados.length) return erroHttp(erroGradeVedada(vedados), 400);
      // Pausas: mesma validação da autoedição e da UI (inicio < fim, sem
      // sobreposição no mesmo dia) — antes, o caminho do admin não validava.
      if (body.pausasSemanais !== undefined) {
        const erroPausas = validarPausas(body.pausasSemanais);
        if (erroPausas) return erroHttp(erroPausas, 400);
      }
      if (!autoedicao) {
        // Admin em "atualizar": foto e status NÃO são campos desta ação e
        // antes eram ignorados em silêncio com 200. Foto só muda na
        // autoedição do próprio médico; status só muda por "aprovar" ou
        // "suspender". Rejeitar em vez de fingir sucesso.
        const proibidos: string[] = [];
        if (body.foto !== undefined) proibidos.push("foto");
        if (body.status !== undefined) proibidos.push("status");
        if (proibidos.length) {
          return erroHttp(
            `Campo não permitido na ação "atualizar": ${proibidos.join(", ")}. ` +
              `Foto só pode ser alterada pelo próprio médico; status só muda com "aprovar" ou "suspender".`,
            400,
          );
        }
      }
    }
    let efeitos: EfeitosCriados = { notificacoes: [], audit: null };

    if (acao === "aprovar") {
      // P1 (2026-09): aprovar também reativa o usuário (User.status) — a
      // suspensão agora bloqueia em DOIS níveis (User.status + perfilMedico).
      await db.$transaction([
        db.user.update({ where: { id }, data: { status: "ativo" } }),
        db.perfilMedico.update({ where: { userId: id }, data: { status: "ativo" } }),
      ]);
      await baixarAlertaPendenteMedico(medico.perfilMedico.crm);
      efeitos = await aplicarSideEffects(
        ator,
        [
          {
            tipo: "agenda",
            titulo: "Cadastro aprovado",
            texto: "Seu CRM foi validado e seu perfil está ativo para teleconsultas na BION.",
            usuarioId: medico.id,
          },
        ],
        {
          acao: "MEDICO_APROVADO",
          categoria: "admin",
          severidade: "critical",
          entidade: "medico",
          entidadeId: id,
          detalhes: `CRM de ${medico.nome} validado e ativado`,
        },
      );
      // E-mail de aprovação (dez/2026): avisa que pode entrar, definir
      // horários e preço, completar o cadastro e enviar foto de perfil.
      // A aprovação já foi gravada: falha de envio nunca a desfaz — vira
      // auditoria para o admin saber que o aviso não saiu.
      const correio = await enviarEmailAprovacaoMedico(medico.nome, medico.email, medico.id);
      await registrarAudit(ator, {
        acao: correio.ok ? "EMAIL_APROVACAO_MEDICO_ENVIADO" : "EMAIL_APROVACAO_MEDICO_FALHOU",
        categoria: "admin",
        severidade: correio.ok ? "info" : "warning",
        entidade: "medico",
        entidadeId: id,
        detalhes: correio.ok
          ? `E-mail de aprovação enviado para ${medico.email}`
          : `E-mail de aprovação NÃO enviado para ${medico.email} (motivo: ${correio.motivo})`,
      });
    } else if (acao === "suspender") {
      // P1 (2026-09): a suspensão antes mexia SÓ no perfilMedico.status — o
      // User.status continuava "ativo", então login e getSessao seguiam
      // aceitando o médico suspenso (o login checa User.status). Agora:
      // (1) User.status = suspenso → getSessao/login bloqueiam e as sessões
      // vivas são revogadas; (2) perfilMedico.status = suspenso (listagem).
      await db.$transaction([
        db.user.update({ where: { id }, data: { status: "suspenso" } }),
        db.perfilMedico.update({ where: { userId: id }, data: { status: "suspenso" } }),
        db.sessao.deleteMany({ where: { userId: id } }),
      ]);
      await baixarAlertaPendenteMedico(medico.perfilMedico.crm);
      efeitos = await aplicarSideEffects(
        ator,
        [
          {
            tipo: "agenda",
            titulo: "Cadastro suspenso",
            texto: "Seu perfil de médico foi suspenso. Entre em contato com o suporte.",
            usuarioId: medico.id,
          },
        ],
        {
          acao: "MEDICO_SUSPENSO",
          categoria: "admin",
          severidade: "critical",
          entidade: "medico",
          entidadeId: id,
          detalhes: `${medico.nome} suspenso da plataforma`,
        },
      );
    } else {
      await db.$transaction([
        db.user.update({
          where: { id },
          data: body.nome !== undefined && !autoedicao ? { nome: body.nome.trim() } : {},
        }),
        db.perfilMedico.update({
          where: { userId: id },
          data: {
            ...(body.crm !== undefined && !autoedicao ? { crm: body.crm.trim() } : {}),
            ...(body.especialidade !== undefined && !autoedicao
              ? { especialidade: body.especialidade.trim() }
              : {}),
            ...(body.subespecialidades !== undefined
              ? { subespecialidades: JSON.stringify(body.subespecialidades) }
              : {}),
            ...(body.valor !== undefined ? { valor: body.valor } : {}),
            ...(body.formacao !== undefined ? { formacao: body.formacao } : {}),
            ...(body.experiencia !== undefined ? { experiencia: body.experiencia } : {}),
            ...(body.idiomas !== undefined ? { idiomas: JSON.stringify(body.idiomas) } : {}),
            ...(body.bio !== undefined ? { bio: body.bio } : {}),
            // Grade por dia da semana: horariosDisponiveis (padrão) e
            // horariosPorDia (listas próprias) são campos INDEPENDENTES —
            // quem envia só um preserva o outro como está no banco (o form
            // do admin e apps antigos enviam só o padrão; a AgendaSheet
            // envia os dois). A gravação é sempre pela serialização única
            // (sem dias próprios, volta ao array legado byte a byte).
            ...(body.horariosDisponiveis !== undefined || body.horariosPorDia !== undefined
              ? {
                  horariosDisponiveis: serializarGrade({
                    padrao:
                      body.horariosDisponiveis !== undefined
                        ? normalizarGrade(body.horariosDisponiveis).padrao
                        : normalizarGrade(medico.perfilMedico.horariosDisponiveis).padrao,
                    dias:
                      body.horariosPorDia !== undefined
                        ? normalizarGrade({ padrao: [], dias: body.horariosPorDia }).dias
                        : normalizarGrade(medico.perfilMedico.horariosDisponiveis).dias,
                  }),
                }
              : {}),
            ...(body.diasAtendimento !== undefined
              ? { diasAtendimento: JSON.stringify(body.diasAtendimento) }
              : {}),
            ...(body.pausasSemanais !== undefined
              ? { pausasSemanais: JSON.stringify(body.pausasSemanais) }
              : {}),
            ...(body.foto !== undefined && autoedicao ? { foto: body.foto || null } : {}),
          },
        }),
      ]);
      efeitos = await aplicarSideEffects(ator, undefined, {
        acao: autoedicao ? "MEDICO_PERFIL_AUTOEDITADO" : "MEDICO_ATUALIZADO",
        categoria: autoedicao ? "usuario" : "admin",
        entidade: "medico",
        entidadeId: id,
        detalhes: `Médico ${medico.nome}: dados atualizados (${Object.keys(body).filter((k) => k !== "acao" && k !== "foto").concat(body.foto !== undefined ? ["foto"] : []).join(", ")})`,
      });
    }

    const perfil = await db.perfilMedico.findUnique({
      where: { userId: id },
      include: { user: { select: { id: true, nome: true } } },
    });

    return ok({ ...(perfil ? { medico: medicoWire(perfil, await notaReal(perfil.userId)) } : {}), ...efeitos });
  } catch (erro) {
    return falha(erro);
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const admin = await exigirPapel("ADMIN");
    const { id } = await params;

    // P1 (2026-09): o DELETE de médico NÃO remove mais o cadastro (o nome do
    // profissional integra prontuários e atendimentos passados). Passa a
    // ARQUIVAR: usuário inativo (sem login/sessões) + perfil arquivado,
    // preservando histórico e prontuário.
    const medico = await db.user.findFirst({ where: { id, role: "MEDICO" } });
    if (!medico) {
      return Response.json({ erro: "Médico não encontrado." }, { status: 404 });
    }

    await db.$transaction([
      db.user.update({ where: { id }, data: { status: "inativo" } }),
      db.perfilMedico.update({ where: { userId: id }, data: { status: "arquivado" } }),
      db.sessao.deleteMany({ where: { userId: id } }),
    ]);
    const efeitos = await aplicarSideEffects(admin, undefined, {
      acao: "MEDICO_ARQUIVADO",
      categoria: "admin",
      severidade: "critical",
      detalhes: `Cadastro de ${medico.nome} arquivado; prontuário, consultas e documentos preservados`,
      entidade: "medico",
      entidadeId: id,
    });

    // Comportamento idêntico ao estado fresco anterior: o médico ARQUIVADO
    // continua na listagem (status "arquivado") — histórico preservado.
    const perfil = await db.perfilMedico.findUnique({
      where: { userId: id },
      include: { user: { select: { id: true, nome: true } } },
    });

    return ok({ ...(perfil ? { medico: medicoWire(perfil, await notaReal(perfil.userId)) } : {}), ...efeitos });
  } catch (erro) {
    return falha(erro);
  }
}
