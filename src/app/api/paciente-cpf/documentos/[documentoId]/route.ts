import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { documentoLiberadoNoPortal } from "@/lib/acesso-paciente-portal";
import { exigirSessaoPortal, filtroDocumentosDoDono, rotaDoPortal } from "@/lib/server/acesso-paciente-portal";
import { usuarioSemNome } from "@/lib/server/audit-sem-nome";
import { registrarAudit } from "@/lib/server/auth";
import { cpfDoPacienteSemConta } from "@/lib/server/captador-paciente";
import { documentoWire } from "@/lib/server/dados";

export const dynamic = "force-dynamic";

/**
 * GET /api/paciente-cpf/documentos/[documentoId] — dados da via para o mesmo
 * gerador de PDF do app (no aparelho do paciente). De outro CPF, outro tipo ou
 * com mais de 90 dias: 404 igual a inexistente. Todo acesso fica auditado.
 */
export const GET = rotaDoPortal<Request, { documentoId: string }>(async (_req, { documentoId }) => {
  const s = await exigirSessaoPortal();
  const doc = await db.documento.findFirst({
    where: { ...filtroDocumentosDoDono(s.dono), id: documentoId },
    include: {
      medico: { select: { nome: true, perfilMedico: { select: { crm: true } } } },
      paciente: { select: { nome: true, perfilPaciente: { select: { cpf: true, dataNascimento: true } } } },
      consulta: { select: { pacienteId: true, pacienteSemContaId: true } },
    },
  });
  if (!doc || !documentoLiberadoNoPortal(doc, s.dono)) {
    return NextResponse.json({ erro: "Documento não encontrado." }, { status: 404 });
  }
  await registrarAudit(
    usuarioSemNome({ id: doc.pacienteId, nome: "", email: "", role: "PACIENTE", precisaTrocarSenha: false }),
    {
      acao: "DOCUMENTO_BAIXADO_PORTAL_CPF",
      categoria: "documento",
      entidade: "documento",
      entidadeId: doc.id,
      detalhes: `Documento (${doc.tipo}) aberto pelo portal do paciente`,
    },
  );
  const p = doc.consulta && doc.consulta.pacienteSemContaId === s.dono.semContaId ? s.semConta : null;
  return NextResponse.json({
    documento: {
      ...documentoWire(doc),
      // O usuário técnico não tem perfil: a identificação da via vem do cadastro sem conta.
      ...(p
        ? {
            paciente: p.nomeCompleto,
            pacienteCpf: cpfDoPacienteSemConta(p.cpfCifrado) ?? undefined,
            pacienteNascimento: p.dataNascimento.toISOString().slice(0, 10),
          }
        : {}),
    },
  });
});
