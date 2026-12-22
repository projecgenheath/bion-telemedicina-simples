import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { documentoLiberadoNoLink } from "@/lib/acesso-paciente-link";
import { exigirSessaoDoLink, rotaDoLink } from "@/lib/server/acesso-paciente-link";
import { usuarioSemNome } from "@/lib/server/audit-sem-nome";
import { registrarAudit } from "@/lib/server/auth";
import { cpfDoPacienteSemConta } from "@/lib/server/captador-paciente";
import { documentoWire } from "@/lib/server/dados";

export const dynamic = "force-dynamic";

/**
 * GET /api/c/[token]/documentos/[documentoId] — dados da via para o MESMO
 * gerador de PDF do app (lib/receita-pdf.ts, no aparelho do paciente).
 * De outra consulta, outro tipo ou antigo: 404 igual a inexistente.
 */
export const GET = rotaDoLink<Request, { documentoId: string }>(async (_req, { token, documentoId }) => {
  const s = await exigirSessaoDoLink(token);
  const doc = await db.documento.findFirst({
    where: { id: documentoId, consultaId: s.consulta.id, pacienteId: s.consulta.pacienteId },
    include: {
      medico: { select: { nome: true, perfilMedico: { select: { crm: true } } } },
      paciente: { select: { nome: true, perfilPaciente: { select: { cpf: true, dataNascimento: true } } } },
    },
  });
  if (!doc || !documentoLiberadoNoLink(doc, s.consulta)) {
    return NextResponse.json({ erro: "Documento não encontrado." }, { status: 404 });
  }
  await registrarAudit(usuarioSemNome(s.usuario), {
    acao: "DOCUMENTO_BAIXADO_LINK",
    categoria: "documento",
    entidade: "documento",
    entidadeId: doc.id,
    detalhes: `Documento (${doc.tipo}) aberto pelo link da consulta ${s.consulta.id}`,
  });
  return NextResponse.json({
    documento: {
      ...documentoWire(doc),
      // O usuário técnico não tem perfil: a identificação da via vem do cadastro sem conta.
      paciente: s.paciente.nomeCompleto,
      pacienteCpf: cpfDoPacienteSemConta(s.paciente.cpfCifrado) ?? undefined,
      pacienteNascimento: s.paciente.dataNascimento.toISOString().slice(0, 10),
    },
  });
});
