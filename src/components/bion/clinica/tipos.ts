import type { PausaSemanal } from "@/lib/dias-atendimento";
import type { GradeSemana } from "@/lib/grade-semana";
import type { ConsultaAdminClinicaDTO } from "@/lib/clinica-modulo";

export type DadosClinicaMe = {
  usuario: {
    id: string;
    nome: string;
    email: string;
    papel: string;
  };
  clinica: {
    id: string;
    nome: string;
    cnpj: string;
    emailContato: string | null;
    telefoneContato: string | null;
    status: string;
    modoCobranca: string;
    stripeOnboardingCompleto: boolean;
    criadoEm: string;
    contagem: {
      usuarios: number;
      medicos: number;
      consultas: number;
    };
  };
};

export type MedicoClinicaItem = {
  vinculoId: string;
  medicoId: string;
  nome: string;
  email: string;
  crm: string;
  especialidade: string;
  ativo: boolean;
  statusMedico: string;
  valorCentavos: number | null;
  valorEfetivoCentavos: number;
  grade: GradeSemana;
  diasAtendimento: number[];
  pausasSemanais: PausaSemanal[];
  bloqueiosFuturos: { id: string; dia: string; motivo: string }[];
};

export type ConsultaClinicaItem = ConsultaAdminClinicaDTO;

export function formatarReais(centavos: number): string {
  return (centavos / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

export function formatarDataBr(iso: string | null | undefined): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "—";
  const [a, m, d] = iso.split("-");
  return `${d}/${m}/${a}`;
}

export const DIAS_SEMANA_CURTOS = [
  { id: 0, rotulo: "Dom" },
  { id: 1, rotulo: "Seg" },
  { id: 2, rotulo: "Ter" },
  { id: 3, rotulo: "Qua" },
  { id: 4, rotulo: "Qui" },
  { id: 5, rotulo: "Sex" },
  { id: 6, rotulo: "Sáb" },
] as const;
