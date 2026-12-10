"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import {
  ESPECIALIDADE_OUTRA,
  ESPECIALIDADES_CADASTRO,
  GENEROS_CADASTRO,
  UFS,
  enderecoDaViaCep,
  mascaraCep,
  mascaraCnpj,
  mascaraCpf,
  mascaraNumero,
  mascaraTelefone,
} from "@/lib/cadastro/regras";
import { Campo, Chips, EntradaSenha, propsCampo } from "./ui";

export type Erros = Record<string, string | undefined>;
type Mudar<T> = <K extends keyof T>(campo: K, valor: T[K]) => void;

/* ------------------------------- conta ------------------------------- */

export type FormConta = { nome: string; email: string; senha: string; confirma: string };

export function PassoConta({
  form,
  mudar,
  erros,
  emailFixo,
}: {
  form: FormConta;
  mudar: Mudar<FormConta>;
  erros: Erros;
  /** Cadastro com Google: o e-mail vem do login e não muda. */
  emailFixo?: boolean;
}) {
  return (
    <div className="space-y-4">
      <Campo id="cad-nome" rotulo="Nome completo" erro={erros.nome}>
        <input
          {...propsCampo("cad-nome", erros.nome)}
          name="name"
          autoComplete="name"
          value={form.nome}
          onChange={(e) => mudar("nome", e.target.value)}
          placeholder="Como está no seu documento"
        />
      </Campo>
      <Campo id="cad-email" rotulo="E-mail" erro={erros.email} dica={emailFixo ? "E-mail da sua conta Google." : undefined}>
        <input
          {...propsCampo("cad-email", erros.email, emailFixo)}
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          value={form.email}
          readOnly={emailFixo}
          onChange={(e) => mudar("email", e.target.value)}
          placeholder="seu@email.com"
        />
      </Campo>
      {!emailFixo && (
        <>
          <Campo id="cad-senha" rotulo="Senha" erro={erros.senha} dica="De 10 a 64 caracteres, com letras e números.">
            <EntradaSenha
              {...propsCampo("cad-senha", erros.senha, true)}
              name="new-password"
              autoComplete="new-password"
              value={form.senha}
              onChange={(e) => mudar("senha", e.target.value)}
              placeholder="Crie uma senha"
            />
          </Campo>
          <Campo id="cad-confirma" rotulo="Confirmar senha" erro={erros.confirma}>
            <EntradaSenha
              {...propsCampo("cad-confirma", erros.confirma)}
              name="confirm-password"
              autoComplete="new-password"
              value={form.confirma}
              onChange={(e) => mudar("confirma", e.target.value)}
              placeholder="Repita a senha"
            />
          </Campo>
        </>
      )}
    </div>
  );
}

/* --------------------------- dados pessoais --------------------------- */

export type FormPessoal = {
  cpf: string;
  cnpj: string;
  dataNascimento: string;
  genero: string;
  telefone: string;
};

export function PassoPessoal({
  form,
  mudar,
  erros,
  documento = "cpf",
  onDocumento,
}: {
  form: FormPessoal;
  mudar: Mudar<FormPessoal>;
  erros: Erros;
  /** Paciente informa CPF. Médico informa CPF ou CNPJ (o escolhido). */
  documento?: "cpf" | "cnpj";
  /** Quando presente (médico), mostra a escolha CPF/CNPJ acima do campo. */
  onDocumento?: (v: "cpf" | "cnpj") => void;
}) {
  return (
    <div className="space-y-4">
      {onDocumento && (
        <div>
          <span className="bac-rotulo" id="cad-doc-rotulo">
            Documento
          </span>
          <Chips
            opcoes={["CPF", "CNPJ"] as const}
            valor={documento === "cnpj" ? "CNPJ" : "CPF"}
            onMudar={(v) => onDocumento(v === "CNPJ" ? "cnpj" : "cpf")}
            rotulo="Documento"
          />
        </div>
      )}
      {documento === "cnpj" ? (
        <Campo
          id="cad-cnpj"
          rotulo="CNPJ"
          erro={erros.cnpj}
          dica="Número da empresa. Fica privado: pacientes não veem. Pode ter só números ou números e letras."
        >
          <input
            {...propsCampo("cad-cnpj", erros.cnpj, true)}
            inputMode="text"
            autoCapitalize="characters"
            autoComplete="off"
            maxLength={18}
            value={form.cnpj}
            onChange={(e) => mudar("cnpj", mascaraCnpj(e.target.value))}
            placeholder="00.000.000/0000-00"
          />
        </Campo>
      ) : (
        <Campo id="cad-cpf" rotulo="CPF" erro={erros.cpf} dica="Usado nas receitas, nos atestados e no seu prontuário.">
          <input
            {...propsCampo("cad-cpf", erros.cpf, true)}
            inputMode="numeric"
            autoComplete="off"
            value={form.cpf}
            onChange={(e) => mudar("cpf", mascaraCpf(e.target.value))}
            placeholder="000.000.000-00"
          />
        </Campo>
      )}
      <Campo id="cad-nasc" rotulo="Data de nascimento" erro={erros.dataNascimento}>
        <input
          {...propsCampo("cad-nasc", erros.dataNascimento)}
          type="date"
          autoComplete="bday"
          value={form.dataNascimento}
          max={new Date().toISOString().slice(0, 10)}
          onChange={(e) => mudar("dataNascimento", e.target.value)}
        />
      </Campo>
      <div>
        <span className="bac-rotulo" id="cad-genero-rotulo">
          Sexo
        </span>
        <Chips opcoes={GENEROS_CADASTRO} valor={form.genero} onMudar={(v) => mudar("genero", v)} rotulo="Sexo" idErro={erros.genero ? "cad-genero-erro" : undefined} />
        {erros.genero ? (
          <p id="cad-genero-erro" className="bac-erro-campo" role="alert">
            {erros.genero}
          </p>
        ) : null}
      </div>
      <Campo id="cad-tel" rotulo="Celular (WhatsApp)" erro={erros.telefone} dica="Avisos da consulta e contato da equipe.">
        <input
          {...propsCampo("cad-tel", erros.telefone, true)}
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          value={form.telefone}
          onChange={(e) => mudar("telefone", mascaraTelefone(e.target.value))}
          placeholder="(62) 99999-9999"
        />
      </Campo>
    </div>
  );
}

/* ------------------------------ endereço ------------------------------ */

export type FormEndereco = {
  cep: string;
  logradouro: string;
  numero: string;
  complemento: string;
  bairro: string;
  cidade: string;
  uf: string;
};

/** CEP com preenchimento pela ViaCEP (pública, sem chave). Falhou? Digita à mão. */
export function PassoEndereco({
  form,
  mudar,
  erros,
  onBuscando,
}: {
  form: FormEndereco;
  mudar: Mudar<FormEndereco>;
  erros: Erros;
  /** Avisa o formulário enquanto a ViaCEP responde, para o Continuar esperar o endereço. */
  onBuscando?: (buscando: boolean) => void;
}) {
  const [buscando, setBuscando] = useState(false);
  const [avisoCep, setAvisoCep] = useState<string | null>(null);
  const ultimo = useRef("");
  const numeroRef = useRef<HTMLInputElement>(null);

  const ctrlRef = useRef<AbortController | null>(null);
  useEffect(() => () => ctrlRef.current?.abort(), []);
  useEffect(() => () => onBuscando?.(false), [onBuscando]);

  const buscarCep = (d: string) => {
    if (d.length !== 8 || d === ultimo.current) return;
    ultimo.current = d;
    ctrlRef.current?.abort();
    const ctrl = new AbortController();
    ctrlRef.current = ctrl;
    setBuscando(true);
    onBuscando?.(true);
    setAvisoCep(null);
    fetch(`/api/cep/${d}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((e: ReturnType<typeof enderecoDaViaCep>) => {
        if (!e) {
          setAvisoCep("CEP não encontrado. Confira ou preencha o endereço abaixo.");
          return;
        }
        if (e.logradouro) mudar("logradouro", e.logradouro);
        if (e.bairro) mudar("bairro", e.bairro);
        if (e.cidade) mudar("cidade", e.cidade);
        if (e.uf) mudar("uf", e.uf);
        setTimeout(() => numeroRef.current?.focus(), 50);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setAvisoCep("Não deu para buscar o CEP agora. Preencha o endereço abaixo.");
      })
      .finally(() => {
        if (ctrlRef.current === ctrl) {
          setBuscando(false);
          onBuscando?.(false);
        }
      });
  };

  return (
    <div className="space-y-4">
      <Campo
        id="cad-cep"
        rotulo="CEP"
        erro={erros.cep}
        dica={
          buscando ? (
            <span className="inline-flex items-center gap-1.5">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Buscando endereço…
            </span>
          ) : (
            avisoCep ?? "Digite o CEP e o endereço aparece sozinho."
          )
        }
      >
        <input
          {...propsCampo("cad-cep", erros.cep, true)}
          inputMode="numeric"
          autoComplete="postal-code"
          value={form.cep}
          onChange={(e) => {
            const v = mascaraCep(e.target.value);
            mudar("cep", v);
            buscarCep(v.replace(/\D/g, ""));
          }}
          placeholder="00000-000"
        />
      </Campo>
      <Campo id="cad-rua" rotulo="Rua / avenida" erro={erros.logradouro}>
        <input
          {...propsCampo("cad-rua", erros.logradouro)}
          autoComplete="address-line1"
          value={form.logradouro}
          onChange={(e) => mudar("logradouro", e.target.value)}
          placeholder="Rua, avenida, alameda…"
        />
      </Campo>
      <div className="grid grid-cols-[7rem_1fr] gap-3">
        <Campo id="cad-numero" rotulo="Número" erro={erros.numero}>
          <input
            {...propsCampo("cad-numero", erros.numero)}
            ref={numeroRef}
            inputMode="text"
            value={form.numero}
            onChange={(e) => mudar("numero", e.target.value.slice(0, 8))}
            placeholder="123"
          />
        </Campo>
        <Campo id="cad-compl" rotulo="Complemento" opcional erro={erros.complemento}>
          <input
            {...propsCampo("cad-compl", erros.complemento)}
            autoComplete="address-line2"
            value={form.complemento}
            onChange={(e) => mudar("complemento", e.target.value)}
            placeholder="Apto, bloco, quadra"
          />
        </Campo>
      </div>
      <Campo id="cad-bairro" rotulo="Bairro" erro={erros.bairro}>
        <input {...propsCampo("cad-bairro", erros.bairro)} value={form.bairro} onChange={(e) => mudar("bairro", e.target.value)} />
      </Campo>
      <div className="grid grid-cols-[1fr_6.5rem] gap-3">
        <Campo id="cad-cidade" rotulo="Cidade" erro={erros.cidade}>
          <input
            {...propsCampo("cad-cidade", erros.cidade)}
            autoComplete="address-level2"
            value={form.cidade}
            onChange={(e) => mudar("cidade", e.target.value)}
          />
        </Campo>
        <Campo id="cad-uf" rotulo="UF" erro={erros.uf}>
          <select {...propsCampo("cad-uf", erros.uf)} autoComplete="address-level1" value={form.uf} onChange={(e) => mudar("uf", e.target.value)}>
            <option value="">—</option>
            {UFS.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        </Campo>
      </div>
    </div>
  );
}

/* ----------------------- registro profissional ----------------------- */

export type FormProfissional = {
  crmNumero: string;
  crmUf: string;
  especialidade: string;
  especialidadeOutra: string;
  rqe: string;
};

export function PassoProfissional({ form, mudar, erros }: { form: FormProfissional; mudar: Mudar<FormProfissional>; erros: Erros }) {
  const opcoes = [...ESPECIALIDADES_CADASTRO, ESPECIALIDADE_OUTRA] as const;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-[1fr_6.5rem] gap-3">
        <Campo id="cad-crm" rotulo="Número do CRM" erro={erros.crmNumero}>
          <input
            {...propsCampo("cad-crm", erros.crmNumero)}
            inputMode="numeric"
            value={form.crmNumero}
            onChange={(e) => mudar("crmNumero", mascaraNumero(e.target.value))}
            placeholder="123456"
          />
        </Campo>
        <Campo id="cad-crm-uf" rotulo="UF do CRM" erro={erros.crmUf}>
          <select {...propsCampo("cad-crm-uf", erros.crmUf)} value={form.crmUf} onChange={(e) => mudar("crmUf", e.target.value)}>
            <option value="">—</option>
            {UFS.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        </Campo>
      </div>
      <div>
        <span className="bac-rotulo">Especialidade principal</span>
        <Chips opcoes={opcoes} valor={form.especialidade} onMudar={(v) => mudar("especialidade", v)} rotulo="Especialidade principal" idErro={erros.especialidade ? "cad-esp-erro" : undefined} />
        {erros.especialidade ? (
          <p id="cad-esp-erro" className="bac-erro-campo" role="alert">
            {erros.especialidade}
          </p>
        ) : null}
      </div>
      {form.especialidade === ESPECIALIDADE_OUTRA && (
        <Campo id="cad-esp-outra" rotulo="Qual especialidade?" erro={erros.especialidadeOutra}>
          <input
            {...propsCampo("cad-esp-outra", erros.especialidadeOutra)}
            value={form.especialidadeOutra}
            onChange={(e) => mudar("especialidadeOutra", e.target.value)}
            placeholder="Ex.: Endocrinologia"
          />
        </Campo>
      )}
      <Campo id="cad-rqe" rotulo="RQE" opcional erro={erros.rqe} dica="Registro de Qualificação de Especialista, se você tiver.">
        <input
          {...propsCampo("cad-rqe", erros.rqe, true)}
          inputMode="numeric"
          value={form.rqe}
          onChange={(e) => mudar("rqe", mascaraNumero(e.target.value))}
          placeholder="Só números"
        />
      </Campo>
    </div>
  );
}
