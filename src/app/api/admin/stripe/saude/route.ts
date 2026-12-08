import { exigirPapel } from "@/lib/server/auth";
import { falha, ok } from "@/lib/server/http";
import { stripe } from "@/lib/server/stripe";
import { resumoSaude } from "@/lib/server/stripe-saude";
import { conferirChavesStripe } from "@/lib/stripe-modo";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/stripe/saude — só leitura. Mostra ao admin o modo (teste ou
 * live), chaves misturadas e se a conta da BION no Stripe já pode cobrar
 * (charges_enabled) e sacar (payouts_enabled). Não devolve chave nem segredo
 * e não muda nada no Stripe.
 */
export async function GET() {
  try {
    await exigirPapel("ADMIN");
    const conf = conferirChavesStripe();
    if (!process.env.STRIPE_SECRET_KEY?.trim()) return ok(resumoSaude(null, process.env, "Sem chave do Stripe neste servidor."));
    if (conf.bloqueios.length) return ok(resumoSaude(null, process.env, "Chaves recusadas: a conta não foi lida."));
    try {
      const conta = await stripe().accounts.retrieveCurrent();
      return ok(resumoSaude(conta));
    } catch (e) {
      // Ex.: chave restrita (rk_) sem permissão de leitura da conta.
      const msg = (e instanceof Error ? e.message : "erro").replace(/(sk|rk|pk)_(live|test)_[A-Za-z0-9]+/g, "[chave]").slice(0, 200);
      return ok(resumoSaude(null, process.env, `Não foi possível ler a conta no Stripe: ${msg}`));
    }
  } catch (erro) {
    return falha(erro);
  }
}
