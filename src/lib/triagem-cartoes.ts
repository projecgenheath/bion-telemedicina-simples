import { formatarAltura, formatarPeso } from "@/lib/medidas-paciente";

/** Fatos do perfil que a triagem pode mostrar ao próprio paciente. Sem CPF e sem e-mail. */
export type LinhaPerfilTriagem = { rotulo: string; valor: string };

export type PerfilTriagem = {
  idade?: number | null;
  genero?: string | null;
  telefone?: string | null;
  convenio?: string | null;
  peso?: string | null;
  altura?: string | null;
  profissao?: string | null;
  alergias?: string[] | null;
  comorbidades?: string[] | null;
  medicamentos?: string[] | null;
};

const VAZIO = new Set(["", "—", "-", "nao informada", "não informada", "nao informado", "não informado"]);

function limpo(v: string | null | undefined): string {
  const t = (v ?? "").trim();
  return VAZIO.has(t.toLowerCase()) ? "" : t;
}

function juntar(itens: string[] | null | undefined): string {
  return (itens ?? []).map((x) => x.trim()).filter((x) => x && !VAZIO.has(x.toLowerCase())).join(", ");
}

/** Linhas para o paciente conferir. Nunca inclui CPF nem e-mail. */
export function linhasPerfilTriagem(p: PerfilTriagem | null | undefined): LinhaPerfilTriagem[] {
  if (!p) return [];
  const linhas: LinhaPerfilTriagem[] = [];
  const por = (rotulo: string, valor: string) => {
    if (valor) linhas.push({ rotulo, valor });
  };
  if (typeof p.idade === "number" && p.idade > 0) por("Idade", `${p.idade} anos`);
  por("Gênero", limpo(p.genero));
  por("Peso", formatarPeso(p.peso));
  por("Altura", formatarAltura(p.altura));
  por("Telefone", limpo(p.telefone));
  por("Convênio", limpo(p.convenio));
  por("Profissão", limpo(p.profissao));
  por("Alergias", juntar(p.alergias));
  por("Doenças no perfil", juntar(p.comorbidades));
  por("Medicamentos no perfil", juntar(p.medicamentos));
  return linhas;
}

export function temDoencaNoPerfil(p: PerfilTriagem | null | undefined): boolean {
  return juntar(p?.alergias).length > 0 || juntar(p?.comorbidades).length > 0;
}

export function temMedicamentoNoPerfil(p: PerfilTriagem | null | undefined): boolean {
  return juntar(p?.medicamentos).length > 0;
}

/** Pergunta do card. Null = usar o texto padrão da etapa. */
export function perguntaVisivel(id: string, p: PerfilTriagem | null | undefined): string | null {
  if (id === "identificacao" && linhasPerfilTriagem(p).some((l) => l.rotulo !== "Alergias" && l.rotulo !== "Doenças no perfil" && l.rotulo !== "Medicamentos no perfil")) {
    return "Estes dados do seu perfil estão certos?";
  }
  if (id === "antecedentes" && temDoencaNoPerfil(p)) {
    return "Isto já está no seu perfil. Tem cirurgia, internação ou algo novo?";
  }
  if (id === "medicamentos" && temMedicamentoNoPerfil(p)) {
    return "Estes remédios já estão no seu perfil. Mudou alguma coisa?";
  }
  if (id === "documentos") return "Se tiver um exame, tire uma foto ou escolha o arquivo. Ele fica nesta consulta.";
  if (id === "fechamento") return "Isto é o que vai para o médico.";
  return null;
}

const ATALHOS_BASE: Record<string, string[]> = {
  identificacao: ["Está certo", "Preciso atualizar peso", "Preciso atualizar telefone"],
  queixa: ["Dor", "Cansaço", "Falta de ar", "Check-up"],
  historia: ["Começou hoje", "Há alguns dias", "Há semanas"],
  sistemas: ["Nada além disso", "Também febre", "Também náusea"],
  familia: ["Nada relevante", "Coração na família", "Diabetes na família"],
  habitos: ["Não fumo nem bebo", "Fumo", "Bebo socialmente"],
  gineco: ["Não se aplica", "Ciclo regular", "Gestante"],
  psicossocial: ["Durmo bem", "Ando ansioso", "Durmo mal"],
  documentos: ["Não tenho exame agora", "Vou enviar depois"],
  fechamento: ["Quero acrescentar algo"],
};

export function atalhosVisiveis(id: string, p: PerfilTriagem | null | undefined): string[] {
  if (id === "antecedentes") {
    return temDoencaNoPerfil(p)
      ? ["Sem novidade além do perfil", "Tenho cirurgia ou internação"]
      : ["Nenhuma doença", "Hipertensão", "Diabetes"];
  }
  if (id === "medicamentos") {
    return temMedicamentoNoPerfil(p)
      ? ["Continua igual", "Tem remédio novo"]
      : ["Não tomo nada", "Uso contínuo", "Alérgico a remédio"];
  }
  return ATALHOS_BASE[id] ?? [];
}

/**
 * "Nenhuma" / "não" curto. Se o perfil já tem doença ou remédio, não apaga
 * o sentido: guarda que não há novidade além do perfil.
 */
export function valorRespostaCurtaNegativa(
  etapa: string,
  textoNormalizado: string,
  mensagemOriginal: string,
  temListaNoPerfil: boolean,
): "sem novidade além do perfil" | "nada a registrar" | null {
  if (!(/^(nao|n|nada|nenhum|nenhuma)\b/.test(textoNormalizado) && mensagemOriginal.trim().length < 40)) return null;
  const guarda = (etapa === "antecedentes" || etapa === "medicamentos") && temListaNoPerfil;
  return guarda ? "sem novidade além do perfil" : "nada a registrar";
}

/** Foto da câmera no iOS pode vir sem tipo. Só nesse caso força JPEG. */
export function arquivoParaEnvio(arquivo: File): File {
  if (arquivo.type.trim()) return arquivo;
  return new File([arquivo], "image.jpg", { type: "image/jpeg" });
}
