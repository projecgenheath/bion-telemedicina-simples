/* Resquícios de Pix fora das telas e rotas do paciente (03/12/2026: só Stripe, sem Pix).
   Não cobre telas/arquivos de médico e admin (repasse PIX é deles). bun run <arquivo> */
import { readFileSync } from "node:fs";

let ok = 0;
let falhas = 0;
function igual(nome: string, real: unknown, esperado: unknown) {
  if (JSON.stringify(real) === JSON.stringify(esperado)) ok++;
  else {
    falhas++;
    console.error(`FALHA ${nome}: ${JSON.stringify(real)} != ${JSON.stringify(esperado)}`);
  }
}
const ler = (r: string) => readFileSync(new URL(r, import.meta.url), "utf8");

const pagamentos = ler("../../../lib/server/pagamentos.ts");
igual("MetodoPagamento só cartão", /export type MetodoPagamento = "cartao";/.test(pagamentos), true);

// Resposta local da BION IA ao paciente (fallback sem LLM) não oferece Pix.
const chatLocal = ler("../../../lib/server/chat-local.ts");
const respostaPagamento = chatLocal.split("\n").find((l) => l.includes("O pagamento é feito na hora do agendamento")) ?? "";
igual("BION IA local: resposta de pagamento existe", respostaPagamento.length > 0, true);
igual("BION IA local: sem Pix na resposta", /pix/i.test(respostaPagamento), false);
igual("BION IA local: cartão no Stripe", /cartão de crédito/i.test(respostaPagamento) && /Stripe/.test(respostaPagamento), true);

igual("assistente de agendamento sem Pix", /pix/i.test(ler("./consultas/AssistenteAgendamento.tsx")), false);
igual("reembolso do paciente não fala em PIX", /pix/i.test(ler("../../../app/api/consultas/[id]/reembolso/route.ts")), false);
igual("webhook HMAC não fala em PIX", /pix/i.test(ler("../../../app/api/pagamentos/webhook/route.ts")), false);

console.log(`paciente-sem-pix: ${ok} ok, ${falhas} falhas`);
if (falhas) process.exit(1);
