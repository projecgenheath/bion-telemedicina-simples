/**
 * Conexão P2P de pé, mas o outro lado não manda mídia (entrou recvonly, sem
 * câmera/microfone). O `ontrack` não dispara no lado que só ENVIA, então
 * `remotoPronto` fica false; a tela não pode continuar em "Conectando…".
 * Rodar: bun src/lib/teleconsulta-sem-midia-remota.teste.ts
 */
import { conectadoSemMidiaRemota, textoSemMidiaRemota } from "./teleconsulta-logica";

let ok = 0;
let falhas = 0;
function igual(nome: string, obtido: unknown, esperado: unknown) {
  const a = JSON.stringify(obtido);
  const b = JSON.stringify(esperado);
  if (a === b) ok++;
  else {
    falhas++;
    console.log(`FALHA ${nome}: obtido ${a} — esperado ${b}`);
  }
}

igual("conectado sem mídia remota", conectadoSemMidiaRemota({ status: "conectado", remotoPronto: false }), true);
igual("conectado com mídia remota: vídeo normal", conectadoSemMidiaRemota({ status: "conectado", remotoPronto: true }), false);
igual("negociando: continua conectando", conectadoSemMidiaRemota({ status: "conectando-p2p", remotoPronto: false }), false);
igual("aguardando: continua aguardando", conectadoSemMidiaRemota({ status: "aguardando", remotoPronto: false }), false);
igual("instável (reconectando): não diz conectado", conectadoSemMidiaRemota({ status: "instavel", remotoPronto: false }), false);
igual("encerrada", conectadoSemMidiaRemota({ status: "encerrada", remotoPronto: false }), false);
igual("outro saiu", conectadoSemMidiaRemota({ status: "conectado", remotoPronto: false, outroSaiu: true }), false);

igual("paciente vê", textoSemMidiaRemota("paciente").titulo, "O médico está sem câmera");
igual("médico vê", textoSemMidiaRemota("medico").titulo, "O paciente está sem câmera");

console.log(`teleconsulta-sem-midia-remota: ${ok} ok, ${falhas} falha(s)`);
if (falhas > 0) process.exit(1);
