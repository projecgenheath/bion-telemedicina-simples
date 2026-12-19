/**
 * Testes unitários de src/lib/cnpj.ts.
 * Rodar: bun src/lib/cnpj.teste.ts
 */
import { digitosCnpj, formatarCnpj, mascararCnpjDigitacao, validarCnpj } from "./cnpj";

let ok = 0;
let falhas = 0;
function igual(nome: string, obtido: unknown, esperado: unknown) {
  if (JSON.stringify(obtido) === JSON.stringify(esperado)) ok++;
  else {
    falhas++;
    console.error(`FALHOU: ${nome}\n  obtido:   ${JSON.stringify(obtido)}\n  esperado: ${JSON.stringify(esperado)}`);
  }
}

igual("digitosCnpj limpa pontuação e corta em 14", digitosCnpj("11.222.333/0001-8199"), "11222333000181");
igual("mascararCnpjDigitacao parcial 2", mascararCnpjDigitacao("11"), "11");
igual("mascararCnpjDigitacao parcial 5", mascararCnpjDigitacao("11222"), "11.222");
igual("mascararCnpjDigitacao parcial 8", mascararCnpjDigitacao("11222333"), "11.222.333");
igual("mascararCnpjDigitacao parcial 12", mascararCnpjDigitacao("112223330001"), "11.222.333/0001");
igual("mascararCnpjDigitacao completo", mascararCnpjDigitacao("11222333000181"), "11.222.333/0001-81");
igual("formatarCnpj nulo", formatarCnpj(null), "");
igual("formatarCnpj 14 dígitos", formatarCnpj("11222333000181"), "11.222.333/0001-81");
igual("formatarCnpj legado curto mantém texto", formatarCnpj("1234"), "1234");

// CNPJs válidos (mod 11)
igual("validarCnpj válido sem máscara", validarCnpj("11222333000181"), {
  ok: true,
  digitos: "11222333000181",
  formatado: "11.222.333/0001-81",
});
igual("validarCnpj válido com máscara", validarCnpj("00.000.000/0001-91"), {
  ok: true,
  digitos: "00000000000191",
  formatado: "00.000.000/0001-91",
});

// CNPJs inválidos
igual("validarCnpj vazio", validarCnpj("").ok, false);
igual("validarCnpj curto", validarCnpj("11222333").ok, false);
igual("validarCnpj todos iguais", validarCnpj("11.111.111/1111-11").ok, false);
igual("validarCnpj DV1 errado", validarCnpj("11.222.333/0001-91").ok, false);
igual("validarCnpj DV2 errado", validarCnpj("11.222.333/0001-82").ok, false);

console.log(`cnpj: ${ok} ok, ${falhas} falha(s)`);
if (falhas > 0) process.exit(1);
