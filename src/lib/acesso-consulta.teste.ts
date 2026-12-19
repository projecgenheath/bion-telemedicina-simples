/**
 * Testes unitários de src/lib/acesso-consulta.ts + geração/hash de token (B2B PR 3).
 * Rodar: bun src/lib/acesso-consulta.teste.ts
 */
import crypto from "node:crypto";
import {
  AVISO_SIGILO_COMPROVANTE,
  DIAS_EXPIRACAO_ACESSO,
  HEADERS_SEGURANCA_ACESSO,
  calcularExpiracaoAcesso,
  classificarStatusAcesso,
  montarComprovanteConsulta,
  montarUrlAcessoConsulta,
  resumoAcessoConsulta,
} from "./acesso-consulta";

let ok = 0;
let falhas = 0;
function igual(nome: string, obtido: unknown, esperado: unknown) {
  if (JSON.stringify(obtido) === JSON.stringify(esperado)) ok++;
  else {
    falhas++;
    console.error(`FALHOU: ${nome}\n  obtido:   ${JSON.stringify(obtido)}\n  esperado: ${JSON.stringify(esperado)}`);
  }
}

// 1. Entropia, formato base64url e SHA-256 do token opaco
const t1 = crypto.randomBytes(32).toString("base64url");
const t2 = crypto.randomBytes(32).toString("base64url");
igual("token 32 bytes base64url tem 43 chars", t1.length, 43);
igual("token usa apenas alfabeto base64url", /^[A-Za-z0-9_-]{43}$/.test(t1), true);
igual("tokens distintos entre chamadas", t1 !== t2, true);
const h1 = crypto.createHash("sha256").update(t1, "utf8").digest("hex");
igual("hash SHA-256 tem 64 hex chars", /^[0-9a-f]{64}$/.test(h1), true);
igual("hash não contém o token em claro", h1.includes(t1), false);

// 2. URL canônica sem ID, CPF ou nome
const url = montarUrlAcessoConsulta(t1);
igual("URL canônica começa com https://bionsaude.app/c/", url, `https://bionsaude.app/c/${t1}`);

// 3. Expiração curta (15 dias após consulta ou agora — o maior)
const agora = new Date("2026-12-19T18:00:00.000Z");
const consultaFutura = new Date("2026-12-25T14:00:00.000Z");
const consultaPassada = new Date("2026-12-01T14:00:00.000Z");

igual(
  "expiração de consulta futura = consulta + 15 dias",
  calcularExpiracaoAcesso(consultaFutura, agora).toISOString(),
  new Date(consultaFutura.getTime() + DIAS_EXPIRACAO_ACESSO * 86_400_000).toISOString(),
);
igual(
  "expiração ao reemitir consulta passada = agora + 15 dias",
  calcularExpiracaoAcesso(consultaPassada, agora).toISOString(),
  new Date(agora.getTime() + DIAS_EXPIRACAO_ACESSO * 86_400_000).toISOString(),
);

// 4. Classificação de status
igual("sem_link quando nulo", classificarStatusAcesso(null, agora), "sem_link");
igual(
  "ativo quando futuro, não revogado, não bloqueado",
  classificarStatusAcesso({ expiraEm: "2027-01-05T00:00:00.000Z" }, agora),
  "ativo",
);
igual(
  "expirado quando expiraEm <= agora",
  classificarStatusAcesso({ expiraEm: "2026-12-19T18:00:00.000Z" }, agora),
  "expirado",
);
igual(
  "revogado prevalece sobre tudo",
  classificarStatusAcesso(
    { expiraEm: "2027-01-05T00:00:00.000Z", revogadoEm: "2026-12-19T17:00:00.000Z" },
    agora,
  ),
  "revogado",
);
igual(
  "bloqueado quando bloqueadoAte > agora",
  classificarStatusAcesso(
    { expiraEm: "2027-01-05T00:00:00.000Z", bloqueadoAte: "2026-12-19T19:00:00.000Z" },
    agora,
  ),
  "bloqueado",
);
igual(
  "ativo novamente quando bloqueadoAte já passou",
  classificarStatusAcesso(
    { expiraEm: "2027-01-05T00:00:00.000Z", bloqueadoAte: "2026-12-19T17:00:00.000Z" },
    agora,
  ),
  "ativo",
);

// 5. Resumo nunca vaza tokenHash
const resumo = resumoAcessoConsulta(
  {
    expiraEm: "2027-01-05T00:00:00.000Z",
    tentativasFalhas: 2,
    // @ts-expect-error campo extra não deve vazar
    tokenHash: h1,
  },
  agora,
) as Record<string, unknown>;
igual("resumo status ativo", resumo.status, "ativo");
igual("resumo não expõe tokenHash", "tokenHash" in resumo, false);

// 6. Builder do comprovante por whitelist (sem CPF, especialidade, motivo ou dados clínicos)
const entradaComExtras = {
  consultaId: "cons_123",
  clinicaNome: "Clínica Vida",
  medicoNome: "Dr. João Silva",
  medicoCrm: "CRM/GO 12345",
  data: "2026-12-22",
  horario: "09:30",
  pacienteNome: "Maria Oliveira",
  linkAcesso: url,
  qrCodeDataUrl: "data:image/png;base64,AAA",
  expiraEm: "2027-01-06T12:30:00.000Z",
  // Extras proibidos no comprovante:
  cpf: "529.982.247-25",
  pacienteCpf: "52998224725",
  especialidade: "Psiquiatria",
  motivo: "Ansiedade",
  motivoConsulta: "Sigiloso",
  resumoMedico: "Prontuário",
};
const comp = montarComprovanteConsulta(entradaComExtras) as Record<string, unknown>;
igual("comprovante não inclui cpf", "cpf" in comp, false);
igual("comprovante não inclui pacienteCpf", "pacienteCpf" in comp, false);
igual("comprovante não inclui especialidade", "especialidade" in comp, false);
igual("comprovante não inclui motivo", "motivo" in comp, false);
igual("comprovante não inclui motivoConsulta", "motivoConsulta" in comp, false);
igual("comprovante não inclui resumoMedico", "resumoMedico" in comp, false);
igual("comprovante inclui aviso de sigilo", comp.avisoSigilo, AVISO_SIGILO_COMPROVANTE);
igual("headers de segurança obrigatórios", HEADERS_SEGURANCA_ACESSO, {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
});

console.log(`acesso-consulta: ${ok} ok, ${falhas} falha(s)`);
if (falhas > 0) process.exit(1);
