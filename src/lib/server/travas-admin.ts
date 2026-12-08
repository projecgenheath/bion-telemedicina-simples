import { classeChaveSecreta, conferirChavesStripe, type ClasseChave, type ModoStripe } from "@/lib/stripe-modo";

/**
 * Estado das travas de produção, só para leitura. Nunca devolve chave,
 * segredo nem liga cobrança. Testes: travas-admin.teste.ts.
 */
export type { ClasseChave };

export type EstadoTravas = {
  classeChave: ClasseChave;
  /** Classe da chave pública (pk_). */
  classeChavePublica: ClasseChave;
  /** "live" = cobrança real; "teste"; null = sem chave ou prefixo desconhecido. */
  modoStripe: ModoStripe | null;
  /** Problemas que BLOQUEIAM o Stripe (chaves misturadas etc.). Só textos, nunca valores de chave. */
  bloqueiosChaves: string[];
  /** Avisos que não bloqueiam. */
  avisosChaves: string[];
  /** BION_PAGAMENTO_STRIPE=true e existe alguma chave. Com modoStripe "live", é cobrança real. */
  stripeLigado: boolean;
  /** STRIPE_CONNECT=1/true (transferência ao médico pelo Stripe). */
  connectLigado: boolean;
  webhookConfigurado: boolean;
  webhookConnectConfigurado: boolean;
  /** Valor reconhecido, "padrao_plataforma" se a variável está vazia (modelo 21/11), ou "nao_reconhecido". */
  modoCobranca: "plataforma" | "destino" | "direta" | "padrao_plataforma" | "nao_reconhecido";
  cronSecretConfigurado: boolean;
  comprovanteConfigurado: boolean;
};

type Env = Record<string, string | undefined>;

/** Mantido por compatibilidade: classe da chave secreta. */
export function classeChaveStripe(chave: string | undefined): ClasseChave {
  return classeChaveSecreta(chave);
}

export function estadoTravas(env: Env): EstadoTravas {
  const conf = conferirChavesStripe(env);
  const bruto = (env.STRIPE_MODO_COBRANCA ?? "").trim().toLowerCase();
  const modoCobranca =
    bruto === "plataforma" || bruto === "destino" || bruto === "direta"
      ? bruto
      : bruto
        ? "nao_reconhecido"
        : "padrao_plataforma";
  const connect = (env.STRIPE_CONNECT ?? "").trim().toLowerCase();
  return {
    classeChave: conf.classeSecreta,
    classeChavePublica: conf.classePublica,
    modoStripe: conf.modo,
    bloqueiosChaves: conf.bloqueios.map((b) => b.texto),
    avisosChaves: conf.avisos.map((a) => a.texto),
    stripeLigado: env.BION_PAGAMENTO_STRIPE === "true" && conf.classeSecreta !== "ausente",
    connectLigado: connect === "1" || connect === "true",
    webhookConfigurado: conf.webhookConfigurado,
    webhookConnectConfigurado: conf.webhookConnectConfigurado,
    modoCobranca,
    cronSecretConfigurado: !!env.CRON_SECRET?.trim(),
    comprovanteConfigurado: !!env.SUPABASE_SERVICE_ROLE_KEY?.trim(),
  };
}
