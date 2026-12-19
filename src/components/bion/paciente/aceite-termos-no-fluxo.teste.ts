/**
 * Aceite dos termos atualizados dentro do agendamento/renovação/pagamento.
 * Rodar: bun src/components/bion/paciente/aceite-termos-no-fluxo.teste.ts
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  CODIGO_ACEITE_TERMOS_PENDENTE,
  ERRO_ACEITE_TERMOS_PENDENTE,
  VERSAO_PRIVACIDADE,
  VERSAO_TERMOS_PACIENTE,
  aceiteTermosPayload,
  ehRecusaAceiteTermos,
} from "../../../lib/aceite-termos";

let ok = 0;
let falhas = 0;
function checa(nome: string, cond: boolean) {
  if (cond) ok++;
  else {
    falhas++;
    console.error("FALHA:", nome);
  }
}
const ler = (p: string) => readFileSync(path.join(process.cwd(), p), "utf8");

// Reconhece o bloqueio pelo código ou pelo texto fixo.
checa("reconhece pelo código", ehRecusaAceiteTermos({ codigo: CODIGO_ACEITE_TERMOS_PENDENTE }));
checa("reconhece pelo texto", ehRecusaAceiteTermos({ erro: ERRO_ACEITE_TERMOS_PENDENTE }));
checa("outro erro não é bloqueio de termos", !ehRecusaAceiteTermos({ erro: "Horário ocupado.", codigo: "OUTRO" }));
checa("resposta vazia não é bloqueio", !ehRecusaAceiteTermos(null));

// O aceite enviado é o das versões vigentes do paciente (mesma API do portão).
const payload = aceiteTermosPayload("PACIENTE");
checa("payload com versões vigentes", payload.aceito === true && payload.versaoTermos === VERSAO_TERMOS_PACIENTE && payload.versaoPrivacidade === VERSAO_PRIVACIDADE);

const caixa = ler("src/components/bion/paciente/AceiteTermosNoFluxo.tsx");
checa("caixa usa a API real de aceite do paciente", caixa.includes('"/api/paciente/aceite-termos"') && /method: "POST"/.test(caixa));
checa("caixa envia o payload do paciente", caixa.includes('aceiteTermosPayload("PACIENTE")'));
checa("links dos Termos e da Privacidade em nova aba", (caixa.match(/target="_blank" rel="noopener noreferrer"/g) ?? []).length === 2 && caixa.includes("URL_TERMOS_PACIENTE") && caixa.includes("URL_POLITICA_PRIVACIDADE"));
checa("caixa tem checkbox e botão Aceitar e continuar", caixa.includes('type="checkbox"') && caixa.includes("Aceitar e continuar"));
checa("conferência proativa pelo GET", /export async function consultarAceitePendentePaciente/.test(caixa) && /fetch\(ROTA_ACEITE_PACIENTE, \{ cache: "no-store"/.test(caixa));

// Servidor continua bloqueando sem aceite (não afrouxado).
checa("POST /api/consultas segue exigindo aceite", ler("src/app/api/consultas/route.ts").includes("exigirAceiteTermosPaciente"));
checa("POST /api/renovacoes segue exigindo aceite", ler("src/app/api/renovacoes/route.ts").includes("exigirAceiteTermosPaciente"));

// Nova consulta: agenda própria e assistente da BION IA.
const hook = ler("src/components/bion/paciente/consultas/useAgendamentoPaciente.ts");
checa("hook do agendamento marca a recusa por termos", hook.includes("termos: json.codigo === CODIGO_ACEITE_TERMOS_PENDENTE") && hook.includes("termos: true"));
for (const tela of ["src/components/bion/paciente/consultas/TelaAgendaPaciente.tsx", "src/components/bion/paciente/ChatBion.tsx"]) {
  const t = ler(tela);
  checa(tela + ": caixa de aceite no fluxo", t.includes("<CaixaAceiteTermosNoFluxo") && t.includes("useAceiteTermosNoFluxo("));
  checa(tela + ": recusa por termos liga a caixa", /(if \(r\.termos\)|\.termos\)) [\s\S]{0,300}?(aceite|aceiteTermos)\.marcarPendente\(\)/.test(t));
}

// Renovação.
const renov = ler("src/components/bion/paciente/RenovarReceitaSheet.tsx");
checa("renovação: caixa de aceite na folha", renov.includes("<CaixaAceiteTermosNoFluxo") && renov.includes("useAceiteTermosNoFluxo()"));
checa("renovação: recusa por termos liga a caixa sem fechar a folha", /if \(!r\.ok && r\.termos\) \{\s*aceite\.marcarPendente\(\);\s*return;/.test(renov));
checa("renovação: hook repassa o bloqueio de termos", ler("src/components/bion/paciente/usePedidosRenovacao.ts").includes("termos: ehRecusaAceiteTermos(j)"));

// Outros caminhos que batem no mesmo bloqueio.
checa("retorno: caixa de aceite", ler("src/components/bion/paciente/MarcarRetornoSheet.tsx").includes("<CaixaAceiteTermosNoFluxo"));
checa("agenda pública /p: caixa de aceite", ler("src/app/p/[id]/agendar/page.tsx").includes("<CaixaAceiteTermosNoFluxo"));
const pag = ler("src/components/bion/paciente/PagamentoNoApp.tsx");
checa("pagamento no app: caixa de aceite e nova tentativa depois do aceite", pag.includes("<CaixaAceiteTermosNoFluxo") && pag.includes("setTentativa((t) => t + 1)"));
checa("checkout repassa o código do erro", ler("src/components/bion/paciente/pagamento-stripe-cliente.ts").includes("return codigo ? { erro, codigo } : { erro }"));

// Textos jurídicos intocados: a caixa só aponta para as páginas.
checa("caixa não embute texto jurídico", !/src\/conteudo\/juridico/.test(caixa));

console.log(`${ok} ok, ${falhas} falha(s)`);
if (falhas) process.exit(1);
