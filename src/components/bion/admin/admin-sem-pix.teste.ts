/**
 * A área do admin não oferece chave PIX nem comprovante de PIX: o médico
 * recebe só pelo Stripe. Confere o código (comentários ignorados) das telas
 * e rotas do admin e o comportamento do PATCH de repasse (descontinuado).
 * Rodar: bun --conditions=react-server test ./src/components/bion/admin/admin-sem-pix.teste.ts
 */
import { expect, mock, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const RAIZ = join(import.meta.dir, "../../../..");
const PASTAS = ["src/components/bion/admin", "src/app/api/admin"];

function arquivos(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return arquivos(p);
    return /\.(ts|tsx)$/.test(n) && !/\.teste\.ts$/.test(n) ? [p] : [];
  });
}
const semComentarios = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

// Única menção permitida: a mensagem do 410 que diz que o fluxo acabou.
const MENSAGEM_410 = "Repasse por PIX com comprovante foi descontinuado. O pagamento ao médico é feito só pelo Stripe.";

test("telas e rotas do admin não têm chave PIX nem comprovante (fora a mensagem do 410)", () => {
  const achados: string[] = [];
  for (const pasta of PASTAS) {
    for (const f of arquivos(join(RAIZ, pasta))) {
      const rel = f.replace(RAIZ + "/", "");
      const ehModuloCaptador =
        rel.startsWith("src/components/bion/admin/captadores/") ||
        rel.startsWith("src/app/api/admin/captadores/");
      const codigo = semComentarios(readFileSync(f, "utf8")).split(MENSAGEM_410).join("");
      const padrao = ehModuloCaptador
        ? /comprovante|dadosRecebimento|pixChave|pixTipo/i
        : /pix|comprovante|dadosRecebimento|pixChave|pixTipo/i;
      const m = codigo.match(padrao);
      if (m) achados.push(`${rel}: ${m[0]}`);
    }
  }
  expect(achados).toEqual([]);
});

test("a tela de pagar repasse com comprovante foi removida", () => {
  expect(existsSync(join(RAIZ, "src/components/bion/admin/repasses/PagarRepasse.tsx"))).toBe(false);
});

mock.module("@/lib/server/auth", () => ({
  exigirPapel: async () => ({ id: "adm1", nome: "Admin", role: "ADMIN" }),
  registrarAudit: async () => null,
}));
const chamadas: string[] = [];
let repasseDoBanco: unknown = null;
(globalThis as unknown as { prisma: unknown }).prisma = new Proxy(
  {},
  {
    get: (_t, modelo) =>
      new Proxy(
        {},
        {
          get: (_u, metodo) => async () => {
            if (modelo === "repasse" && metodo === "findUnique") return repasseDoBanco;
            chamadas.push(`${String(modelo)}.${String(metodo)}`);
          },
        },
      ),
  },
);

test("PATCH /api/admin/repasses/[id]: 410, sem ler arquivo, sem gravar e sem Storage", async () => {
  const { PATCH } = await import("../../../app/api/admin/repasses/[id]/route");
  const { NextRequest } = await import("next/server");
  const form = new FormData();
  form.set("comprovante", new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])], "c.pdf", { type: "application/pdf" }));
  form.set("pixChaveConferida", "chave");
  const r = await PATCH(new NextRequest("http://x/api/admin/repasses/r1", { method: "PATCH", body: form }), {
    params: Promise.resolve({ id: "r1" }),
  });
  expect(r.status).toBe(410);
  expect(JSON.parse(await r.text()).erro).toBe(MENSAGEM_410);
  expect(chamadas).toEqual([]);
});

test("GET /api/admin/repasses/[id]: a resposta não traz chave PIX, titular nem comprovante", async () => {
  const agora = new Date("2026-12-01T12:00:00Z");
  repasseDoBanco = {
        id: "r1", medicoId: "m1", competencia: "2026-11-30", status: "pago", brutoCentavos: 100, comissaoCentavos: 10,
        taxasCentavos: 0, reembolsosCentavos: 0, multasCentavos: 0, ajustesCentavos: 0, liquidoCentavos: 90,
        fechadoEm: agora, pagoEm: agora, pagoPor: { nome: "Admin" }, medico: { nome: "Dra. Teste", perfilMedico: { cnpj: null } },
        // colunas legadas que ainda existem no banco e NÃO podem vazar:
        pixTipo: "email", pixChave: "dra@exemplo.com", pixTitularNome: "Dra. Teste", pixTitularDocumento: "12345678901",
        comprovantePath: "repasses/m1/2026-11-30.pdf", itens: [], ajustes: [],
  };
  const { GET } = await import("../../../app/api/admin/repasses/[id]/route");
  const { NextRequest } = await import("next/server");
  const r = await GET(new NextRequest("http://x/api/admin/repasses/r1"), { params: Promise.resolve({ id: "r1" }) });
  expect(r.status).toBe(200);
  const texto = await r.text();
  expect(texto).toContain("Dra. Teste");
  expect(texto).not.toMatch(/pix|comprovante|dra@exemplo|12345678901|recebimento/i);
});
