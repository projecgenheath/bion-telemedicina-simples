"use client";

import { useEffect, useState, type FormEvent } from "react";
import { chamarApi } from "@/components/bion/acesso-paciente/comum";
import { Turnstile } from "@/components/bion/acesso-paciente/Turnstile";
import { API_PORTAL, ROTA_PORTAL } from "@/lib/acesso-paciente-portal";
import { mascararCpfDigitacao } from "@/lib/cpf";
import { AvisoErro, BotaoPrincipal, Campo, propsCampo } from "./ui";

type Config = { autenticado: boolean; chaveTurnstile: string | null; indisponivel: boolean };
const INDISPONIVEL = "Acesso temporariamente indisponível. Tente novamente mais tarde.";

/**
 * Entrada do paciente: só CPF + data de nascimento. Sem e-mail, senha ou conta.
 *
 * A ida para o portal é sempre com carregamento de página inteira (nunca
 * router.push): /entrar é página de captação e pode ter medição de anúncios; o
 * portal tem de abrir num documento novo, sem nada dela e com a CSP própria.
 */
export function AbaPaciente({ onUsarConta, onCadastro }: { onUsarConta: () => void; onCadastro: () => void }) {
  const [config, setConfig] = useState<Config | null>(null);
  const [cpf, setCpf] = useState("");
  const [nascimento, setNascimento] = useState("");
  const [robo, setRobo] = useState("");
  const [rodada, setRodada] = useState(0);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    let vivo = true;
    void chamarApi<Config>(`${API_PORTAL}/entrar`).then((r) => {
      if (!vivo) return;
      if (r.ok && r.dados.autenticado) return window.location.replace(ROTA_PORTAL);
      if (r.ok) setConfig(r.dados);
      else setErro(r.erro);
    });
    return () => {
      vivo = false;
    };
  }, []);

  const pronto = !!config && cpf.replace(/\D/g, "").length === 11 && !!nascimento && (!config.chaveTurnstile || !!robo);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (!pronto || enviando) return;
    setEnviando(true);
    setErro(null);
    const r = await chamarApi(`${API_PORTAL}/entrar`, {
      method: "POST",
      corpo: { cpf, dataNascimento: nascimento, turnstileToken: robo },
    });
    if (r.ok) return window.location.assign(ROTA_PORTAL); // o botão segue travado até a página abrir
    setEnviando(false);
    setErro(r.erro);
    setRobo(""); // o token do Turnstile só vale uma vez
    setRodada((n) => n + 1);
  }

  return (
    <>
      <div className="space-y-3">
        <h1 className="bac-titulo">
          Acesse suas <b>consultas</b>
        </h1>
        <p className="bac-sub">Use só o CPF e a data de nascimento informados no agendamento. Não precisa de e-mail nem senha.</p>
      </div>
      {config?.indisponivel ? (
        <AvisoErro id="paciente-indisponivel">{INDISPONIVEL}</AvisoErro>
      ) : (
        <form onSubmit={enviar} noValidate autoComplete="off" className="bac-cartao space-y-4">
          <Campo id="paciente-cpf" rotulo="CPF">
            <input
              {...propsCampo("paciente-cpf")}
              inputMode="numeric"
              autoComplete="off"
              placeholder="000.000.000-00"
              value={cpf}
              onChange={(e) => setCpf(mascararCpfDigitacao(e.target.value))}
            />
          </Campo>
          <Campo id="paciente-nascimento" rotulo="Data de nascimento">
            <input
              {...propsCampo("paciente-nascimento")}
              type="date"
              autoComplete="off"
              min="1900-01-01"
              value={nascimento}
              onChange={(e) => setNascimento(e.target.value)}
            />
          </Campo>
          {config?.chaveTurnstile ? (
            <Turnstile
              key={rodada}
              chave={config.chaveTurnstile}
              onToken={setRobo}
              onErro={() => setErro("A verificação de segurança não carregou. Confira sua internet e recarregue a página.")}
            />
          ) : null}
          {erro && <AvisoErro id="paciente-erro">{erro}</AvisoErro>}
          <BotaoPrincipal carregando={enviando} disabled={!pronto}>
            Entrar
          </BotaoPrincipal>
          <p className="bac-dica">Aqui você paga a consulta, entra na chamada de vídeo e baixa seus documentos médicos.</p>
        </form>
      )}
      <div className="flex flex-col items-center">
        <button type="button" className="bac-botao-texto" onClick={onCadastro}>
          Ainda não tem consulta? Crie sua conta e agende
        </button>
        <button type="button" className="bac-botao-texto" onClick={onUsarConta}>
          Entrar com e-mail e senha
        </button>
      </div>
    </>
  );
}
