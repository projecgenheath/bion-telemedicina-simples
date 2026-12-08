import { BionProvider } from "@/lib/bion-store";
import { ChamadaRecebida } from "@/components/bion/chamada/ChamadaRecebida";
import { SincronizarPreferenciasConta } from "@/components/bion/SincronizarPreferenciasConta";

/**
 * FASE 2 (auditoria front-end): o BionProvider agora vive NESTE grupo de
 * rotas — e não mais no RootLayout. A landing (/) deixa de montar o store
 * inteiro (17 estados + fetch de sessão) e o grupo abrange /entrar e a área
 * autenticada (app), então o login → app NÃO remonta o provider (sem
 * bootstrap duplicado nem flash de carregamento pós-login).
 */
export default function LayoutComBion({ children }: { children: React.ReactNode }) {
  // Chamada recebida (tele v2): comum a paciente e médico; o componente não
  // renderiza (nem ouve os eventos) para admin ou sem sessão.
  return (
    <BionProvider>
      {children}
      <ChamadaRecebida />
      {/* Preferências da conta (tema, densidade, tour, grade da agenda): nuvem ↔ aparelho. */}
      <SincronizarPreferenciasConta />
    </BionProvider>
  );
}
