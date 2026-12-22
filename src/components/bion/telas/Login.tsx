"use client";
import { useEffect, useState } from "react";
import { TelaLogin, type AbaLogin } from "@/components/bion/acesso/TelaLogin";
import { FormularioCadastro } from "@/components/bion/acesso/FormularioCadastro";

type Modo = "login" | "paciente" | "medico";

/**
 * /entrar — login e cadastros (redesign dez/2026). `?cadastro=1` abre o
 * cadastro do paciente (Agendar do perfil público, botões da página
 * inicial) e `?cadastro=medico`, o do médico.
 */
export function Login({
  comecarNoCadastro = false,
  cadastro = null,
  voltar = null,
  abaInicial,
}: {
  /** Vindo do Agendar do perfil público: o cadastro abre primeiro. */
  comecarNoCadastro?: boolean;
  /** Qual cadastro abrir (tem prioridade sobre comecarNoCadastro). */
  cadastro?: "paciente" | "medico" | null;
  /** Só a agenda /p/[id]/agendar. Outro valor é ignorado. */
  voltar?: string | null;
  /** Aba do login. Padrão: paciente (CPF + data de nascimento). */
  abaInicial?: AbaLogin;
}) {
  const [modo, setModo] = useState<Modo>(cadastro ?? (comecarNoCadastro ? "paciente" : "login"));

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [modo]);

  if (modo === "login") return <TelaLogin voltar={voltar} abaInicial={abaInicial} onCadastro={setModo} />;
  return <FormularioCadastro key={modo} perfil={modo} voltar={voltar} onSair={() => setModo("login")} />;
}
