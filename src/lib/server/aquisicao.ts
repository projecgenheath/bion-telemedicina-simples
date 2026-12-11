/**
 * Origem de aquisição no banco (relatório de campanhas).
 *
 * Grava somente depois do consentimento de medição. É first-party: nada é
 * enviado a terceiros aqui. Nunca recebe CPF, dado de saúde ou dado clínico.
 */

import { db } from "@/lib/db";
import {
  normalizarOrigem,
  resumirOrigem,
  type Origem,
} from "@/lib/aquisicao/atribuicao";
import { VERSAO_CONSENTIMENTO } from "@/lib/aquisicao/consentimento";

export type EntradaRegistroOrigem = {
  usuarioId: string;
  origem: Origem;
  consentimentoVersao?: string | null;
  agora?: Date;
};

/** Valida a origem vinda do corpo da requisição (nunca lança). */
export function lerOrigemDoCorpo(valor: unknown, agora = Date.now()): Origem | null {
  return normalizarOrigem(valor, agora);
}

function versao(valor: string | null | undefined): string {
  return (valor || VERSAO_CONSENTIMENTO).slice(0, 40);
}

/**
 * Cria/atualiza a origem do paciente. Um cadastro posterior (ex.: fim do
 * cadastro com Google) só complementa os dados, sem rebaixar um consentimento
 * já dado.
 */
export async function registrarOrigemAquisicao(entrada: EntradaRegistroOrigem): Promise<void> {
  const resumo = resumirOrigem(entrada.origem);
  const agora = entrada.agora ?? new Date();
  const consentimentoVersao = versao(entrada.consentimentoVersao);
  await db.origemAquisicao.upsert({
    where: { usuarioId: entrada.usuarioId },
    create: {
      usuarioId: entrada.usuarioId,
      ...resumo,
      consentimentoMarketing: true,
      consentimentoVersao,
      consentimentoEm: agora,
    },
    update: {
      ...resumo,
      consentimentoMarketing: true,
      consentimentoVersao,
      consentimentoEm: agora,
    },
  });
}

/**
 * Liga/desliga o consentimento já com conta (tela de privacidade). Ao ligar,
 * aproveita a origem guardada no aparelho; sem ela, registra "direto".
 */
export async function atualizarConsentimentoMarketing(entrada: {
  usuarioId: string;
  aceito: boolean;
  origem?: Origem | null;
  consentimentoVersao?: string | null;
  agora?: Date;
}): Promise<void> {
  const agora = entrada.agora ?? new Date();
  if (!entrada.aceito) {
    await db.origemAquisicao.updateMany({
      where: { usuarioId: entrada.usuarioId },
      data: { consentimentoMarketing: false },
    });
    return;
  }
  const origem =
    entrada.origem ??
    ({
      versao: 1,
      primeiro: toqueDireto(agora),
      ultimo: toqueDireto(agora),
    } satisfies Origem);
  const resumo = resumirOrigem(origem);
  const consentimentoVersao = versao(entrada.consentimentoVersao);
  const existente = await db.origemAquisicao.findUnique({
    where: { usuarioId: entrada.usuarioId },
    select: { campanha: true, origem: true },
  });
  if (existente) {
    // Já existe histórico de campanha: religar a medição não pode apagar a
    // atribuição que trouxe o paciente (ex.: aceitou de novo em outro
    // aparelho, sem UTM). Só completa quando não havia campanha.
    const temCampanha = Boolean(
      existente.campanha || (existente.origem && existente.origem !== "direto"),
    );
    await db.origemAquisicao.update({
      where: { usuarioId: entrada.usuarioId },
      data: {
        ...(temCampanha ? {} : resumo),
        consentimentoMarketing: true,
        consentimentoVersao,
        consentimentoEm: agora,
      },
    });
    return;
  }
  await db.origemAquisicao.create({
    data: {
      usuarioId: entrada.usuarioId,
      ...resumo,
      consentimentoMarketing: true,
      consentimentoVersao,
      consentimentoEm: agora,
    },
  });
}

function toqueDireto(agora: Date) {
  return {
    em: agora.getTime(),
    landing: "/",
    referrer: null,
    utmSource: null,
    utmMedium: null,
    utmCampaign: null,
    utmContent: null,
    utmTerm: null,
    fbclid: null,
    gclid: null,
    ttclid: null,
  };
}