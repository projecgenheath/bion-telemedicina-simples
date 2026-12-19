/**
 * Testes unitários de src/lib/clinicas-validacao.ts.
 * Rodar: bun src/lib/clinicas-validacao.teste.ts
 */
import { validarCadastroClinica } from "./clinicas-validacao";

let ok = 0;
let falhas = 0;
function igual(nome: string, obtido: unknown, esperado: unknown) {
  if (JSON.stringify(obtido) === JSON.stringify(esperado)) ok++;
  else {
    falhas++;
    console.error(`FALHOU: ${nome}\n  obtido:   ${JSON.stringify(obtido)}\n  esperado: ${JSON.stringify(esperado)}`);
  }
}

const validoExterna = validarCadastroClinica({
  nome: "  Clínica Vida  ",
  cnpj: "11.222.333/0001-81",
  emailContato: "Contato@Vida.COM.BR",
  telefoneContato: "(62) 99999-0000",
  gestorNome: "Maria Silva",
  gestorEmail: "MARIA@vida.com.br",
});
igual("cadastro válido default externa", validoExterna, {
  ok: true,
  dados: {
    nome: "Clínica Vida",
    cnpj: "11222333000181",
    emailContato: "contato@vida.com.br",
    telefoneContato: "(62) 99999-0000",
    modoCobranca: "externa",
    gestorNome: "Maria Silva",
    gestorEmail: "maria@vida.com.br",
  },
});

const validoStripe = validarCadastroClinica({
  nome: "Clínica Central",
  cnpj: "00000000000191",
  modoCobranca: "stripe",
  gestorNome: "João Souza",
  gestorEmail: "joao@central.med.br",
});
igual("cadastro válido modo stripe sem opcionais", validoStripe, {
  ok: true,
  dados: {
    nome: "Clínica Central",
    cnpj: "00000000000191",
    emailContato: null,
    telefoneContato: null,
    modoCobranca: "stripe",
    gestorNome: "João Souza",
    gestorEmail: "joao@central.med.br",
  },
});

igual("rejeita corpo não objeto", validarCadastroClinica(null).ok, false);
igual("rejeita nome curto", validarCadastroClinica({ nome: "A", cnpj: "11222333000181", gestorNome: "Maria", gestorEmail: "m@a.com" }).ok, false);
igual("rejeita cnpj inválido", validarCadastroClinica({ nome: "Clínica X", cnpj: "11222333000100", gestorNome: "Maria", gestorEmail: "m@a.com" }).ok, false);
igual("rejeita modoCobranca inválido", validarCadastroClinica({ nome: "Clínica X", cnpj: "11222333000181", modoCobranca: "pix", gestorNome: "Maria", gestorEmail: "m@a.com" }).ok, false);
igual("rejeita gestorEmail inválido", validarCadastroClinica({ nome: "Clínica X", cnpj: "11222333000181", gestorNome: "Maria", gestorEmail: "sem-arroba" }).ok, false);
igual("rejeita emailContato inválido", validarCadastroClinica({ nome: "Clínica X", cnpj: "11222333000181", emailContato: "invalido", gestorNome: "Maria", gestorEmail: "m@a.com" }).ok, false);
igual("rejeita gestorNome curto", validarCadastroClinica({ nome: "Clínica X", cnpj: "11222333000181", gestorNome: "M", gestorEmail: "m@a.com" }).ok, false);

console.log(`clinicas-validacao: ${ok} ok, ${falhas} falha(s)`);
if (falhas > 0) process.exit(1);
