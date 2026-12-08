/** Rodar: bun --conditions=react-server test ./src/app/api/medico/recebimento/route.teste.ts */
import { expect, mock, test } from "bun:test";

let papel = "MEDICO";
mock.module("@/lib/server/auth", () => ({
  exigirPapel: async (p: string) => {
    if (papel !== p) throw Object.assign(new Error("proibido"), { status: 403 });
    return { id: "m1", role: papel };
  },
}));
let escritas = 0;
const toca = async () => (escritas++, {});
(globalThis as unknown as { prisma: unknown }).prisma = new Proxy({}, { get: () => new Proxy({}, { get: () => toca }) });
const { GET, PUT } = await import("./route");

test("PUT recusa com 410 e não escreve no banco", async () => {
  papel = "MEDICO";
  const r = await PUT();
  expect(r.status).toBe(410);
  expect(((await r.json()) as { codigo: string }).codigo).toBe("pix_desativado");
  expect(escritas).toBe(0);
});
test("GET não devolve chave ao médico", async () => {
  const r = await GET();
  expect(r.status).toBe(200);
  const j = (await r.json()) as { recebimento: unknown; desativado: boolean };
  expect(j.recebimento).toBeNull();
  expect(j.desativado).toBe(true);
  expect(escritas).toBe(0);
});
test("não-médico segue recusado", async () => {
  papel = "PACIENTE";
  expect((await PUT()).status).not.toBe(410);
  expect((await GET()).status).not.toBe(200);
});
