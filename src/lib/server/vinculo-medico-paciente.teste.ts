/**
 * Vínculo médico ↔ paciente (decisão do Alisson, 03/12/2026): o médico lê o
 * histórico SÓ depois que o paciente paga. Consulta não paga ou cancelada
 * não dá acesso; paga dá. Cobre: lista de pacientes/documentos/arquivos/
 * anamneses do bootstrap (carregarDados), download de arquivo, destino de
 * upload, prontuário (GET evolução) e caixa de resultados.
 * Regra pura sempre roda; a parte de banco usa Postgres LOCAL descartável
 * (pula sem PAGAMENTO_TESTE_DB).
 * Rodar: PAGAMENTO_TESTE_DB=postgresql://postgres@localhost:55491/postgres \
 *   DATABASE_URL=$PAGAMENTO_TESTE_DB \
 *   bun --conditions=react-server test ./src/lib/server/vinculo-medico-paciente.teste.ts
 */
import { expect, mock, test } from "bun:test";
import { consultaAbreHistorico } from "@/lib/vinculo-medico-paciente-logica";

test("regra pura: só paga e não cancelada abre o histórico", () => {
  expect(consultaAbreHistorico({ pago: true, status: "confirmada" })).toBe(true);
  expect(consultaAbreHistorico({ pago: true, status: "concluida" })).toBe(true);
  expect(consultaAbreHistorico({ pago: true, status: "aguardando_reagendamento" })).toBe(true);
  expect(consultaAbreHistorico({ pago: false, status: "em_espera" })).toBe(false);
  expect(consultaAbreHistorico({ pago: false, status: "confirmada" })).toBe(false);
  expect(consultaAbreHistorico({ pago: true, status: "cancelada" })).toBe(false);
  expect(consultaAbreHistorico({ pago: false, status: "cancelada" })).toBe(false);
});

const local = !!process.env.PAGAMENTO_TESTE_DB && process.env.DATABASE_URL === process.env.PAGAMENTO_TESTE_DB
  && !/supabase\.(co|com)/.test(process.env.DATABASE_URL ?? "");

type Sessao = { id: string; nome: string; role: "MEDICO" | "PACIENTE" | "ADMIN"; email: string };
let sessao: Sessao = { id: "", nome: "", role: "MEDICO", email: "" };
if (local) {
  const auth = await import("@/lib/server/auth");
  mock.module("@/lib/server/auth", () => ({ ...auth, exigirPapel: async () => sessao, exigirSessao: async () => sessao }));
}

async function cenario(consulta: { pago: boolean; status: string } | null) {
  const { db } = await import("@/lib/db");
  const s = Math.random().toString(36).slice(2);
  const medico = await db.user.create({ data: { nome: `Médico ${s}`, email: `m-${s}@t.local`, senhaHash: "x", role: "MEDICO" } });
  const outroMedico = await db.user.create({ data: { nome: `Outro ${s}`, email: `o-${s}@t.local`, senhaHash: "x", role: "MEDICO" } });
  const paciente = await db.user.create({
    data: { nome: `Paciente ${s}`, email: `p-${s}@t.local`, senhaHash: "x", role: "PACIENTE", perfilPaciente: { create: { alergias: JSON.stringify(["dipirona"]) } } },
  });
  const futuro = new Date(Date.now() + 5 * 86_400_000);
  // Histórico do paciente com OUTRO médico (paga, concluída) — é o que não pode vazar.
  const antiga = await db.consulta.create({
    data: { pacienteId: paciente.id, medicoId: outroMedico.id, especialidade: "Cardiologia", dataInicio: new Date(Date.now() - 20 * 86_400_000), status: "concluida", valor: 200, pago: true },
  });
  await db.anamnese.create({ data: { consultaId: antiga.id, usuarioId: paciente.id, status: "concluida", coleta: JSON.stringify({ queixa: "dor" }) } });
  await db.documento.create({ data: { tipo: "receita", titulo: "Receita antiga", conteudo: "x", medicoId: outroMedico.id, pacienteId: paciente.id, consultaId: antiga.id } });
  const arquivo = await db.arquivo.create({ data: { nome: "exame.pdf", tipo: "pdf", tamanhoKb: 10, enviadoPor: "paciente", usuarioId: paciente.id, pacienteId: paciente.id } });
  await db.exameLaboratorial.create({ data: { usuarioId: paciente.id, titulo: "Hemograma", dataColeta: new Date() } });
  const atual = consulta
    ? await db.consulta.create({
        data: { pacienteId: paciente.id, medicoId: medico.id, especialidade: "Clínica Geral", dataInicio: futuro, status: consulta.status, valor: 150, pago: consulta.pago },
      })
    : null;
  if (atual) await db.anamnese.create({ data: { consultaId: atual.id, usuarioId: paciente.id, status: "concluida", coleta: JSON.stringify({ queixa: "febre" }) } });
  sessao = { id: medico.id, nome: medico.nome, role: "MEDICO", email: medico.email };
  return { db, medico, paciente, arquivo, atual };
}

async function acessos(c: Awaited<ReturnType<typeof cenario>>) {
  const { carregarDados } = await import("@/lib/server/dados");
  const { podeAcessarArquivo, pacienteVinculadoAoMedico, resolverDestinoUpload } = await import("@/lib/server/arquivos-acesso");
  const { idsPacientesVinculados } = await import("@/lib/server/vinculo-medico-paciente");
  const dados = await carregarDados(sessao as never);
  const evolucao = c.atual
    ? await (await import("@/app/api/medico/consultas/[id]/evolucao/route")).GET({} as never, { params: Promise.resolve({ id: c.atual.id }) })
    : null;
  const ev = evolucao ? await evolucao.json() : null;
  const resultados = await (await (await import("@/app/api/medico/resultados/route")).GET()).json();
  const destino = await resolverDestinoUpload(sessao as never, c.paciente.id, undefined);
  return {
    ids: (await idsPacientesVinculados(c.medico.id)).includes(c.paciente.id),
    vinculado: await pacienteVinculadoAoMedico(c.medico.id, c.paciente.id),
    pacienteNaLista: dados.pacientes.some((p: { id: string }) => p.id === c.paciente.id),
    documentoDeOutro: dados.documentos.some((d: { titulo: string }) => d.titulo === "Receita antiga"),
    arquivoNaLista: dados.arquivos.some((a: { id: string }) => a.id === c.arquivo.id),
    baixaArquivo: await podeAcessarArquivo(sessao as never, c.arquivo.id),
    anamneseDaConsulta: dados.anamneses.length > 0,
    uploadParaPaciente: destino.ok,
    exameNosResultados: (resultados.itens ?? []).some((i: { tipo: string }) => i.tipo === "exame"),
    prontuario: ev
      ? {
          bloqueado: ev.historicoBloqueado,
          historico: ev.historico.length,
          exames: ev.exames.length,
          documentosDeOutro: ev.documentos.filter((d: { deOutroMedico: boolean }) => d.deOutroMedico).length,
          alergias: ev.paciente.alergias.length,
          anamnese: ev.anamnese !== null,
        }
      : null,
  };
}

const SEM_ACESSO = {
  ids: false, vinculado: false, pacienteNaLista: false, documentoDeOutro: false, arquivoNaLista: false,
  baixaArquivo: false, anamneseDaConsulta: false, uploadParaPaciente: false, exameNosResultados: false,
};

test.skipIf(!local)("consulta NÃO paga (em_espera) não dá acesso ao histórico", async () => {
  const a = await acessos(await cenario({ pago: false, status: "em_espera" }));
  expect(a).toEqual({ ...SEM_ACESSO, prontuario: { bloqueado: true, historico: 0, exames: 0, documentosDeOutro: 0, alergias: 0, anamnese: false } });
});

test.skipIf(!local)("consulta cancelada (mesmo paga antes) não dá acesso", async () => {
  const a = await acessos(await cenario({ pago: true, status: "cancelada" }));
  expect(a).toEqual({ ...SEM_ACESSO, prontuario: { bloqueado: true, historico: 0, exames: 0, documentosDeOutro: 0, alergias: 0, anamnese: false } });
});

test.skipIf(!local)("consulta cancelada não paga não dá acesso", async () => {
  const a = await acessos(await cenario({ pago: false, status: "cancelada" }));
  expect(a.ids || a.pacienteNaLista || a.baixaArquivo || a.documentoDeOutro || a.uploadParaPaciente).toBe(false);
});

test.skipIf(!local)("consulta PAGA dá acesso", async () => {
  const a = await acessos(await cenario({ pago: true, status: "confirmada" }));
  expect(a).toEqual({
    ids: true, vinculado: true, pacienteNaLista: true, documentoDeOutro: true, arquivoNaLista: true,
    baixaArquivo: true, anamneseDaConsulta: true, uploadParaPaciente: true, exameNosResultados: true,
    prontuario: { bloqueado: false, historico: 1, exames: 1, documentosDeOutro: 1, alergias: 1, anamnese: true },
  });
});
