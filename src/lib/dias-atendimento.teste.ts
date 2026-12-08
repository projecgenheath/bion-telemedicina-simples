/**
 * Dias de atendimento: aceita o formato antigo em texto (["1",…]) sem perder
 * a configuração do médico. Rodar: bun src/lib/dias-atendimento.teste.ts
 */
import { conferirDiasEPausas } from "./server/bloqueio-agenda";
import { lerDiasAtendimentoDoCorpo, normalizarDiasAtendimento, normalizarPausasSemanais } from "./dias-atendimento";

let ok = 0;
let falhas = 0;
function igual(nome: string, atual: unknown, esperado: unknown) {
  if (JSON.stringify(atual) === JSON.stringify(esperado)) ok++;
  else {
    falhas++;
    console.error(`✗ ${nome}\n  atual:    ${JSON.stringify(atual)}\n  esperado: ${JSON.stringify(esperado)}`);
  }
}

// Caso de produção (conta demo do médico): texto no banco.
igual("texto no banco", normalizarDiasAtendimento('["1","2","3","4","5"]'), [1, 2, 3, 4, 5]);
igual("texto vindo do app", normalizarDiasAtendimento(["1", "2", "3", "4", "5"]), [1, 2, 3, 4, 5]);
igual("números", normalizarDiasAtendimento([5, 1, 1]), [1, 5]);
igual("misto", normalizarDiasAtendimento([1, "2"]), [1, 2]);
igual("ausente", normalizarDiasAtendimento(undefined), []);
igual("null", normalizarDiasAtendimento(null), []);
igual("vazio", normalizarDiasAtendimento("[]"), []);
igual("JSON quebrado", normalizarDiasAtendimento("[1,"), []);
igual("item inválido sai, válidos ficam", normalizarDiasAtendimento(["1", "x", 9, 2.5]), [1]);

// PATCH: não transformar lista com conteúdo em "todos os dias".
igual("PATCH texto", lerDiasAtendimentoDoCorpo(["1", "2"]), { ok: true, dias: [1, 2] });
igual("PATCH vazio válido", lerDiasAtendimentoDoCorpo([]), { ok: true, dias: [] });
igual("PATCH lixo", lerDiasAtendimentoDoCorpo(["seg", "ter"]), { ok: false });
igual("PATCH não-lista", lerDiasAtendimentoDoCorpo("1,2"), { ok: false });
igual("PATCH objeto", lerDiasAtendimentoDoCorpo({ 0: 1 }), { ok: false });

igual("pausas com dia texto", normalizarPausasSemanais('[{"dia":"3","inicio":"12:00","fim":"13:00"}]'), [
  { dia: 3, inicio: "12:00", fim: "13:00" },
]);

// Servidor: segunda-feira 14/12/2026 10:00 (São Paulo). Com dias em texto,
// antes recusava; agora libera.
const segunda = new Date("2026-12-14T13:00:00Z");
igual("servidor libera segunda com dias em texto", conferirDiasEPausas({ diasAtendimento: '["1","2","3","4","5"]', pausasSemanais: "[]" }, segunda), null);
const domingo = new Date("2026-12-13T13:00:00Z");
const r = conferirDiasEPausas({ diasAtendimento: '["1","2","3","4","5"]', pausasSemanais: "[]" }, domingo);
igual("servidor recusa domingo (não está na lista)", typeof r === "string" && r.length > 0, true);

console.log(`dias-atendimento: ${ok} ok, ${falhas} falha(s)`);
if (falhas) process.exit(1);
