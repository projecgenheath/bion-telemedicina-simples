/**
 * Testes da conversão "Consulta paga" do Google Ads no navegador.
 * Rodar: bun test ./src/lib/aquisicao/consulta-paga-ads.teste.ts
 */
import { readFileSync } from "node:fs";
import {
  acrescentarPendente,
  conversoesAEnviar,
  lerEnviadas,
  lerPendentes,
  parametrosConversaoConsultaPaga,
  registrarEnviadas,
  transactionIdConsultaPaga,
  VALIDADE_PENDENTE_MS,
} from "./consulta-paga-ads";
import { linkConversao } from "./google-logica";

let ok = 0;
let falhas = 0;
function igual(nome: string, obtido: unknown, esperado: unknown) {
  if (JSON.stringify(obtido) === JSON.stringify(esperado)) ok++;
  else {
    falhas++;
    console.error(`FALHA ${nome}: obtido ${JSON.stringify(obtido)} - esperado ${JSON.stringify(esperado)}`);
  }
}
const semComentarios = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const ler = (p: string) => semComentarios(readFileSync(p, "utf8"));

// transaction_id opaco
igual("transaction_id = compra_<pagamentoId>", transactionIdConsultaPaga("cm123abc456"), "compra_cm123abc456");
igual("id vazio", transactionIdConsultaPaga(""), null);
igual("id com caractere estranho", transactionIdConsultaPaga("abc def/ghi"), null);
igual("id nao texto", transactionIdConsultaPaga(null), null);

// parâmetros: só send_to e transaction_id
const destino = linkConversao("AW-123456789", "RotuloTeste1");
const params = parametrosConversaoConsultaPaga(destino!, "compra_cm123abc456");
igual("so send_to e transaction_id", Object.keys(params).sort(), ["send_to", "transaction_id"]);
igual("send_to", params.send_to, "AW-123456789/RotuloTeste1");
for (const proibido of ["value", "currency", "user_data", "email", "phone_number", "items", "especialidade"]) {
  igual(`sem ${proibido}`, proibido in params, false);
}

// fila
const agora = 1_800_000_000_000;
let p = acrescentarPendente([], [], "compra_cm123abc456", agora);
igual("anota", p, [{ transactionId: "compra_cm123abc456", em: agora }]);
igual("nao repete pendente", acrescentarPendente(p, [], "compra_cm123abc456", agora + 5), p);
igual("nao reabre ja enviada", acrescentarPendente([], ["compra_cm123abc456"], "compra_cm123abc456", agora), []);
const env = registrarEnviadas([], ["compra_cm123abc456", "compra_cm123abc456"]);
igual("enviadas sem repetir", env, ["compra_cm123abc456"]);

// leitura tolerante
igual("pendente vencida sai", lerPendentes(JSON.stringify([{ transactionId: "compra_cm123abc456", em: agora }]), agora + VALIDADE_PENDENTE_MS + 1), []);
igual("pendente valida fica", lerPendentes(JSON.stringify([{ transactionId: "compra_cm123abc456", em: agora }]), agora + 1000).length, 1);
igual("lixo", lerPendentes("{{"), []);
igual("lixo enviadas", lerEnviadas("null"), []);
igual("enviadas filtra estranhos", lerEnviadas(JSON.stringify(["compra_cm123abc456", "x", 3])), ["compra_cm123abc456"]);

// decisão de envio
const base = { pendentes: p, enviadas: [], consentiu: true, paginaPermitida: true, nativo: false, destinoAds: destino };
igual("envia com aceite em pagina permitida", conversoesAEnviar(base), ["compra_cm123abc456"]);
igual("sem consentimento nao envia", conversoesAEnviar({ ...base, consentiu: false }), []);
igual("pagina nao permitida nao envia", conversoesAEnviar({ ...base, paginaPermitida: false }), []);
igual("app nativo nao envia", conversoesAEnviar({ ...base, nativo: true }), []);
igual("sem rotulo nao envia", conversoesAEnviar({ ...base, destinoAds: null }), []);
igual("ja enviada nao reenvia (recarga)", conversoesAEnviar({ ...base, enviadas: ["compra_cm123abc456"] }), []);

// ligações no código
const fonte = ler("src/lib/aquisicao/consulta-paga-ads.ts");
igual("rotulo vem do ambiente, nao fixo", fonte.includes("yqcoCJztyMwdEJTo"), false);
igual("evento conversion do Ads", /gtag\("event", "conversion"/.test(fonte), true);
igual("anota so com consentimento", /if \(!consentiu\) return false;/.test(fonte), true);
const status = ler("src/components/bion/paciente/StatusPagamentoStripe.tsx");
igual("tela de sucesso anota", /anotarConsultaPaga\(estado\.pagamentoId, consentimentoMarketingAtivo\(\)\)/.test(status), true);
igual("tela de sucesso nao chama gtag", /gtag/.test(status), false);
const tag = ler("src/components/bion/rastreamento/GoogleTag.tsx");
igual("tag envia pendentes com rotulo do ambiente", /destinoAds: config\.conversoes\.purchase \?\? null/.test(tag), true);
igual("tag usa o rotulo da consulta paga", /NEXT_PUBLIC_GOOGLE_ADS_LABEL_CONSULTA_PAGA/.test(tag), true);
igual("tag confere pagina permitida", /paginaPermitida: rotaDeCaptacao\(pathname\)/.test(tag), true);
const rast = ler("src/components/bion/rastreamento/Rastreamento.tsx");
igual("recusa descarta pendencia", /escolha !== "recusado"[\s\S]*removeItem\(CHAVE_CONSULTA_PAGA_PENDENTE\)/.test(rast), true);

console.log(`\nconsulta-paga-ads: ${ok} ok, ${falhas} falha(s)`);
if (falhas > 0) process.exit(1);
