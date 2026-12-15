"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useBion } from "@/lib/bion-store";
import { estadoJanelaSala } from "@/lib/janela-sala";
import { salaAberta } from "./metricas";
import { ChamadosSuporte } from "@/components/bion/ChamadosSuporte";
import { Ajuda } from "@/components/bion/Ajuda";
import { useDadosMedico } from "./useDadosMedico";
import { useConfirmarSalvamento } from "./sheets/useConfirmarSalvamento";
import { gradeDeCampos, serializarGrade } from "@/lib/grade-semana";
import { TelaInicio } from "./telas/TelaInicio";
import { TelaGestao } from "./telas/TelaGestao";
import { TelaPerfilPublico } from "./telas/TelaPerfilPublico";
import { PerfilMedicoPainel } from "./PerfilMedicoPainel";
import { PacientesPainel } from "./PacientesPainel";
import { ConversaPaciente, type AbaPaciente } from "./ConversaPaciente";
import { NotificacoesMedico } from "./NotificacoesMedico";
import { TelaSobreposta } from "./TelaSobreposta";
import { RenovacoesPendentes } from "./evolucao/RenovacoesPendentes";
import { DicaGestos, IndicadorTelas, useDicaGestos } from "./IndicadorTelas";
import { PrecoSheet } from "./sheets/PrecoSheet";
import { AgendaSheet } from "./sheets/AgendaSheet";
import { AgendaSemanal } from "./agenda/AgendaSemanal";
import { AgendaPreviewSheet } from "./sheets/AgendaPreviewSheet";
import type { PacienteDoMedico } from "./metricas";
import type { NotifTipo } from "@/lib/bion-store";
import { BarraLateralMedico, type DestinoMenu } from "./inicio/BarraLateralMedico";
import { BarraInferiorMedico } from "./inicio/BarraInferiorMedico";
import { AcoesRapidasSheet, type AcaoRapida } from "./sheets/AcoesRapidasSheet";
import { TopoMedicoContexto, type TopoMedico } from "./TopoMedico";
import { PerfilMedicoTopo } from "./ficha/TopoFicha";
import { ultimaConversa } from "./mensagens/mensagens-dados";
import { poppins } from "./inicio/fonte-medico";
import { X } from "lucide-react";
import "./medico.css";

type Sheet = "preco" | "agenda" | "preview" | "acoes" | null;
type Sobreposicao =
  | { tipo: "renovacoes" }
  | { tipo: "suporte" }
  | { tipo: "termos" }
  | { tipo: "notificacoes" }
  | { tipo: "paciente"; p: PacienteDoMedico; acao?: AcaoRapida }
  | null;

const EM_CAMPO = ["INPUT", "TEXTAREA", "SELECT"];
/** Mesmo corte do medico.css: a partir daqui as 3 colunas ficam lado a lado. */
const TELA_LARGA = "(min-width: 1024px)";
const FOCAVEL = 'input, button, a[href], select, textarea, [tabindex]:not([tabindex="-1"])';

/**
 * App do MÉDICO (fase 1 — só front-end, dados existentes).
 * Carrossel horizontal: [Perfil] ← [Coluna central] → [Pacientes].
 * Coluna central com snap vertical: Início → Gestão → Perfil público.
 * Tela larga (≥ 1024 px, ver medico.css): as três colunas ficam lado a lado,
 * sem carrossel; a coluna central rola livre pelas três telas.
 */
const ID_CONSULTA_URL = /^[A-Za-z0-9_-]{1,64}$/;

export function MedicoApp() {
  const dados = useDadosMedico();
  const { medico, minhas } = dados;
  const router = useRouter();
  const { carregando: agendaCarregando, mensagens } = useBion();
  const carrosselRef = useRef<HTMLDivElement>(null);
  const colunaRef = useRef<HTMLDivElement>(null);
  const parametros = useSearchParams();
  // P3-3 (M-12): deep-link ?painel=perfil|pacientes — o menu do médico e as
  // páginas clássicas apontam para cá com o painel de destino. Vira o valor
  // INICIAL do estado (a montagem posiciona o carrossel; rolar depois é do
  // usuário) — sem setState dentro de efeito.
  const [painel, setPainel] = useState(() => {
    const alvo = parametros.get("painel");
    return alvo === "perfil" ? 0 : alvo === "pacientes" ? 2 : 1;
  });
  const painelInicialRef = useRef(painel);
  const painelRef = useRef(painel);
  // Mantém o painel atual para callbacks/assinaturas sem ler a ref no render.
  useEffect(() => {
    painelRef.current = painel;
  }, [painel]);
  // ?consulta= abre a sala quando ela já está na janela (30 min antes até
  // 2 h depois). Fora disso o link só explica, sem entrar na chamada.
  const consultaLink = parametros.get("consulta");
  const [consultaIgnorada, setConsultaIgnorada] = useState(false);
  const consultaUrlValida = !!consultaLink && ID_CONSULTA_URL.test(consultaLink);
  const consultaPedida = consultaUrlValida ? minhas.find((c) => c.id === consultaLink) : undefined;
  const salaDaUrlAberta = consultaPedida ? salaAberta(consultaPedida.ts, dados.agora) : false;
  const mostrarBannerConsulta = !!consultaLink && !consultaIgnorada;
  useEffect(() => {
    if (!consultaPedida || consultaIgnorada || !salaDaUrlAberta) return;
    router.replace(`/consulta?consulta=${encodeURIComponent(consultaPedida.id)}`);
  }, [consultaPedida, consultaIgnorada, salaDaUrlAberta, router]);
  const ignorarConsultaLink = () => {
    setConsultaIgnorada(true);
    const url = new URL(window.location.href);
    url.searchParams.delete("consulta");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  };
  const [secao, setSecao] = useState(0);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [aberturas, setAberturas] = useState(0);
  const [sobreposicao, setSobreposicao] = useState<Sobreposicao>(null);
  // Etapa 4: a agenda fica montada por baixo da ficha aberta a partir dela —
  // fechar a ficha volta à agenda sem trocar a entrada do histórico.
  const [agendaAberta, setAgendaAberta] = useState(false);
  const abrirAgenda = () => {
    setSobreposicao(null);
    setAgendaAberta(true);
  };
  /** Item do menu lateral: sai da agenda antes de navegar. */
  const doMenu = (f: () => void) => {
    setAgendaAberta(false);
    // Rodada do menu: fecha a gaveta (perfil/pacientes) — a tela nova não
    // fica coberta por ela e o item ativo corresponde ao que se vê.
    setPainel(1);
    f();
  };
  const dica = useDicaGestos();
  // Rodada do menu: aba da ficha aberta (conversa → "Mensagens" ativo;
  // triagem/ficha → "Pacientes"). Toda ficha abre na conversa.
  const [abaPaciente, setAbaPaciente] = useState<AbaPaciente>("conversa");
  const abrirPaciente = (p: PacienteDoMedico) => {
    setAbaPaciente("conversa");
    setSobreposicao({ tipo: "paciente", p });
  };

  // Confirmações vivem aqui (sempre montado), não nos sheets que desmontam.
  const confirmarValor = useConfirmarSalvamento(medico?.valor ?? 0, (a, b) => Math.abs(a - b) < 0.005);
  // A chave da grade é a serialização canônica (padrão + dias próprios):
  // a confirmação só chega quando o delta do servidor traz a grade nova.
  const confirmarHorarios = useConfirmarSalvamento(
    medico ? serializarGrade(gradeDeCampos(medico.horariosDisponiveis, medico.horariosPorDia)) : "",
    (a, b) => a === b,
  );
  const confirmarBio = useConfirmarSalvamento(medico?.bio ?? "", (a, b) => a === b);

  const bloqueado = sheet !== null || sobreposicao !== null || agendaAberta;

  // Etapa 5: gaveta (tela larga) saindo — mantém a coluna visível por
  // 200 ms para a animação de fechar; sem movimento reduzido só.
  const [gavetaSaindo, setGavetaSaindo] = useState<"perfil" | "pacientes" | null>(null);
  const saidaRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const irPara = useCallback((p: number) => {
    const deOnde = painelRef.current;
    if (
      p === 1 &&
      deOnde !== 1 &&
      window.matchMedia(TELA_LARGA).matches &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      if (saidaRef.current) clearTimeout(saidaRef.current);
      setGavetaSaindo(deOnde === 0 ? "perfil" : "pacientes");
      saidaRef.current = setTimeout(() => setGavetaSaindo(null), 200);
    }
    // O painel é estado em qualquer largura: na tela larga o indicador de
    // telas (aria-current) e a URL sincronizada abaixo dependem dele, e
    // só o foco/scroll muda com a largura.
    setPainel(p);
    const el = carrosselRef.current;
    if (!el) return;
    // Tela larga: as colunas já estão todas visíveis — só leva o foco ao
    // primeiro controle da coluna (ex.: a busca de pacientes).
    // Redesign azul: na tela larga Perfil e Pacientes abrem como gaveta
    // (data-gaveta no medico.css); o foco vai para o 1º controle dela.
    if (window.matchMedia(TELA_LARGA).matches) {
      requestAnimationFrame(() => el.children[p]?.querySelector<HTMLElement>(FOCAVEL)?.focus());
      return;
    }
    el.scrollTo({ left: p * el.clientWidth, behavior: "smooth" });
  }, []);

  useEffect(() => () => {
    if (saidaRef.current) clearTimeout(saidaRef.current);
  }, []);

  const irSecao = useCallback((i: number) => {
    const col = colunaRef.current;
    const alvo = col?.children[i] as HTMLElement | undefined;
    if (col && alvo) col.scrollTo({ top: alvo.offsetTop, behavior: "smooth" });
  }, []);

  // Começa no painel do deep-link (ou no central, como o app do paciente):
  // posiciona o carrossel no PRIMEIRO frame; o estado `painel` já nasce no
  // destino (P3-3), então aqui é só efeito colateral no DOM (scroll).
  useEffect(() => {
    const el = carrosselRef.current;
    if (!el) return;
    const alvo = painelInicialRef.current;
    const posicionar = () => el.scrollTo({ left: alvo * el.clientWidth, behavior: "instant" as ScrollBehavior });
    posicionar();
    const raf = requestAnimationFrame(posicionar);
    return () => cancelAnimationFrame(raf);
  }, []);

  // Ao cruzar 1024 px (girar o tablet, redimensionar a janela) o painel
  // NÃO é mais forçado para o central: antes, um deep-link ?painel=
  // pacientes/perfil era perdido no primeiro redimensionamento. Agora o
  // painel é preservado; ao voltar para a tela estreita, o carrossel só é
  // reposicionado no painel atual (e na tela larga as colunas já estão
  // todas visíveis, então não há scroll a fazer).
  useEffect(() => {
    const mq = window.matchMedia(TELA_LARGA);
    const aoMudar = () => {
      const el = carrosselRef.current;
      if (el && !mq.matches) el.scrollTo({ left: painelRef.current * el.clientWidth, behavior: "instant" as ScrollBehavior });
    };
    mq.addEventListener("change", aoMudar);
    return () => mq.removeEventListener("change", aoMudar);
  }, []);

  // Sincroniza o painel de volta para a URL (?painel=perfil|pacientes;
  // o central não tem parâmetro, como na leitura inicial). Usa
  // replaceState para não empilhar histórico a cada scroll, preserva os
  // demais parâmetros (?consulta=, etc.) e pula a primeira renderização,
  // que já nasceu do deep-link — escrever o mesmo valor ali só faria
  // barulho na URL.
  const primeiroPainelRef = useRef(true);
  useEffect(() => {
    if (primeiroPainelRef.current) {
      primeiroPainelRef.current = false;
      return;
    }
    const url = new URL(window.location.href);
    const nome = painel === 0 ? "perfil" : painel === 2 ? "pacientes" : null;
    if (nome) url.searchParams.set("painel", nome);
    else url.searchParams.delete("painel");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  }, [painel]);

  const aoRolarCarrossel = () => {
    const el = carrosselRef.current;
    if (!el || !el.clientWidth) return;
    const idx = Math.round(el.scrollLeft / el.clientWidth);
    if (idx !== painel) {
      setPainel(idx);
      dica.dispensar();
    }
  };

  const aoRolarColuna = () => {
    const col = colunaRef.current;
    if (!col) return;
    const meio = col.scrollTop + col.clientHeight / 2;
    let idx = 0;
    Array.from(col.children).forEach((c, i) => {
      if ((c as HTMLElement).offsetTop <= meio) idx = i;
    });
    if (idx !== secao) {
      setSecao(idx);
      dica.dispensar();
    }
  };

  // Teclado: ←/→ trocam de página; PageUp/PageDown (e ↑/↓ fora de campos
  // roláveis) trocam de seção. Nada disso com sheet/sobreposição aberta.
  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => {
      if (bloqueado || e.altKey || e.ctrlKey || e.metaKey) return;
      const alvo = e.target as HTMLElement | null;
      const larga = window.matchMedia(TELA_LARGA).matches;
      // Tela larga: Esc fecha a gaveta aberta (perfil/pacientes).
      if (larga && e.key === "Escape" && painel !== 1) {
        irPara(1);
        return;
      }
      if (alvo && (EM_CAMPO.includes(alvo.tagName) || alvo.isContentEditable)) return;
      // Tela larga: ←/→ não abrem gavetas (o menu lateral faz isso).
      if (larga && (e.key === "ArrowRight" || e.key === "ArrowLeft")) return;
      if (e.key === "ArrowRight") irPara(Math.min(2, painel + 1));
      else if (e.key === "ArrowLeft") irPara(Math.max(0, painel - 1));
      else if (painel === 1) {
        const foraDaColuna = !alvo || !colunaRef.current?.contains(alvo);
        const desce = e.key === "PageDown" || (foraDaColuna && e.key === "ArrowDown");
        const sobe = e.key === "PageUp" || (foraDaColuna && e.key === "ArrowUp");
        if (desce || sobe) {
          e.preventDefault();
          irSecao(desce ? Math.min(2, secao + 1) : Math.max(0, secao - 1));
        }
      }
    };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [bloqueado, painel, secao, irPara, irSecao]);

  // Item 12: destino interno de cada tipo de notificação (a Notificacao não
  // carrega o id da entidade — abre a área onde ela se resolve).
  const navegarNotificacao = useCallback(
    (tipo: NotifTipo) => {
      if (tipo === "mensagem" || tipo === "exame") {
        // Exame/medição nova se resolve na inbox "Resultados para
        // revisar", que mora no painel Pacientes — antes caía no
        // Início, que não tem nada de resultados.
        setSobreposicao(null);
        irPara(2);
      } else if (tipo === "avaliacao") {
        // Avaliação nova aparece em "meu perfil" (perfil público), onde
        // fica a lista de avaliações. Antes vinha como "mensagem" e caía
        // na lista de pacientes.
        setSobreposicao(null);
        irPara(0);
      } else if (tipo === "receita") {
        setSobreposicao({ tipo: "renovacoes" });
      } else if (tipo === "suporte") {
        setSobreposicao({ tipo: "suporte" });
      } else {
        setSobreposicao(null);
        irPara(1);
      }
    },
    [irPara, setSobreposicao],
  );

  const abrirSheet = (s: Exclude<Sheet, null>) => {
    setAberturas((n) => n + 1);
    setSheet(s);
  };
  const fecharSheet = () => setSheet(null);
  const fecharSobreposicao = useCallback(() => setSobreposicao(null), [setSobreposicao]);

  const painelCls = "flex-[0_0_100%] w-full min-w-full h-full";

  /** Item "Mensagens": a conversa mais recente (três colunas no computador);
   *  sem nenhuma conversa ainda, abre a lista de pacientes. Só dados do cliente. */
  const abrirMensagens = () => {
    setAgendaAberta(false);
    const p = ultimaConversa(dados.listaPacientes, mensagens, dados.sessao.id ?? "", dados.naoLidasPorPaciente);
    if (p) abrirPaciente(p);
    else {
      setSobreposicao(null);
      irPara(2);
    }
  };
  const abrirConfiguracoes = () => {
    setSobreposicao(null);
    setAgendaAberta(false);
    irPara(0);
  };
  const totalNaoLidas = [...dados.naoLidasPorPaciente.values()].reduce((a, b) => a + b, 0);

  // Item ativo do menu = tela atual (a camada de cima manda).
  const destinoAtivo: DestinoMenu | null =
    sobreposicao?.tipo === "paciente"
      ? abaPaciente === "conversa"
        ? "mensagens"
        : "pacientes"
      : sobreposicao?.tipo === "renovacoes"
        ? "documentos"
        : sobreposicao?.tipo === "termos" || sobreposicao?.tipo === "suporte"
          ? "ajuda"
          : sobreposicao?.tipo === "notificacoes"
            ? null
            : agendaAberta
              ? "agenda"
              : painel === 0
                ? "configuracoes"
                : painel === 2
                  ? "pacientes"
                  : secao === 1
                    ? "relatorios"
                    : secao === 2
                      ? "configuracoes"
                      : "inicio";

  // Sino + perfil do topo (todas as telas): contagem real de não lidas.
  const topo: TopoMedico = {
    notificacoes: dados.notificacoesNaoLidas,
    onNotificacoes: () => setSobreposicao({ tipo: "notificacoes" }),
    notificacoesAbertas: sobreposicao?.tipo === "notificacoes",
    mensagens: totalNaoLidas,
    onMensagens: abrirMensagens,
    perfil: { nome: dados.sessao.nome, especialidade: medico?.especialidade, foto: medico?.foto, onAbrir: abrirConfiguracoes },
  };

  /** Barra inferior do celular (ref. 03): no app (absoluta) e também dentro
   *  da agenda e das notificações (no rodapé da camada). */
  const barraInferior = (naTela: boolean) => (
    <BarraInferiorMedico
      naTela={naTela}
      ativo={destinoAtivo}
      onInicio={() => doMenu(() => {
        setSobreposicao(null);
        irPara(1);
        irSecao(0);
      })}
      onPacientes={() => doMenu(() => {
        setSobreposicao(null);
        irPara(2);
      })}
      onAcoes={() => abrirSheet("acoes")}
      acoesAbertas={sheet === "acoes"}
      onAgenda={abrirAgenda}
      onRelatorios={() => doMenu(() => {
        setSobreposicao(null);
        irPara(1);
        irSecao(1);
      })}
    />
  );

  return (
    <TopoMedicoContexto.Provider value={topo}>
      <div
        className={`bp-shell bm-app ${poppins.variable} flex flex-col text-bion-ink dark:text-bion-paper`}
        data-gaveta={sobreposicao || agendaAberta ? undefined : painel === 0 ? "perfil" : painel === 2 ? "pacientes" : undefined}
        data-gaveta-saindo={gavetaSaindo ?? undefined}
      >
        <BarraLateralMedico
          agora={dados.agora}
          ativo={destinoAtivo}
          onInicio={() => doMenu(() => {
            setSobreposicao(null);
            irPara(1);
            irSecao(0);
          })}
          onPacientes={() => doMenu(() => {
            setSobreposicao(null);
            irPara(2);
          })}
          onMensagens={() => doMenu(abrirMensagens)}
          onAgenda={() => doMenu(abrirAgenda)}
          onRelatorios={() => doMenu(() => {
            setSobreposicao(null);
            irPara(1);
            irSecao(1);
          })}
          onDocumentos={() => doMenu(() => setSobreposicao({ tipo: "renovacoes" }))}
          onConfiguracoes={abrirConfiguracoes}
          onTermos={() => doMenu(() => setSobreposicao({ tipo: "termos" }))}
          onSuporte={() => doMenu(() => setSobreposicao({ tipo: "suporte" }))}
          naoLidas={totalNaoLidas}
          renovacoes={dados.renovacoesPendentes}
        />
        {mostrarBannerConsulta ? (
          <div className="mx-4 mt-3 rounded-2xl border bg-card p-3 text-sm flex flex-wrap items-center justify-between gap-2" role="status">
            <span className="font-semibold">
              {!consultaUrlValida
                ? "Este link de consulta não é válido."
                : !consultaPedida && agendaCarregando
                  ? "Procurando a consulta deste link…"
                  : !consultaPedida
                    ? "Não encontrei essa consulta na sua agenda."
                    : salaDaUrlAberta
                      ? `Abrindo a sala de ${consultaPedida.paciente}…`
                      : estadoJanelaSala(consultaPedida.ts, dados.agora) === "antes"
                        ? `A sala de ${consultaPedida.paciente} (${consultaPedida.data} · ${consultaPedida.hora}) abre 30 minutos antes do horário.`
                        : `A sala de ${consultaPedida.paciente} já fechou. Ela fica aberta até 2 horas depois do horário.`}
            </span>
            <span className="flex gap-2">
              {consultaPedida && salaDaUrlAberta ? (
                <a
                  href={`/consulta?consulta=${encodeURIComponent(consultaPedida.id)}`}
                  className="px-3 py-1.5 rounded-full bg-primary text-primary-foreground text-xs font-bold"
                >
                  Abrir sala
                </a>
              ) : null}
              <button type="button" onClick={ignorarConsultaLink} className="px-3 py-1.5 rounded-full border text-xs font-bold">
                Ignorar
              </button>
            </span>
          </div>
        ) : null}
        <div
          ref={carrosselRef}
          onScroll={aoRolarCarrossel}
          inert={bloqueado}
          className={`bp-carrossel bm-carrossel flex flex-1 min-h-0 overflow-x-auto ${bloqueado ? "pointer-events-none" : ""}`}
          aria-label="Áreas do app do médico"
        >
          <div className={`${painelCls} bm-lateral-esq`} aria-label="Meu perfil" role="region">
            <PerfilMedicoPainel
              dados={dados}
              onAbrirSuporte={() => setSobreposicao({ tipo: "suporte" })}
              onAbrirTermos={() => setSobreposicao({ tipo: "termos" })}
              onAbrirRenovacoes={() => setSobreposicao({ tipo: "renovacoes" })}
            />
          </div>

          <div
            ref={colunaRef}
            onScroll={aoRolarColuna}
            className={`${painelCls} overflow-y-auto bp-coluna bm-snap-y`}
            aria-label="Início"
            role="region"
          >
            <TelaInicio
              dados={dados}
              onAbrirPerfil={() => irPara(0)}
              onAbrirPacientes={() => irPara(2)}
              onAbrirMensagens={abrirMensagens}
              onAbrirPaciente={(p) => abrirPaciente(p)}
              onAbrirAgenda={abrirAgenda}
              onAbrirGestao={() => irSecao(1)}
              onAbrirRenovacoes={() => setSobreposicao({ tipo: "renovacoes" })}
              onAbrirNotificacoes={() => setSobreposicao({ tipo: "notificacoes" })}
            />
            <TelaGestao dados={dados} onAbrirPreco={() => abrirSheet("preco")} onAbrirAgenda={() => abrirSheet("agenda")} />
            <TelaPerfilPublico
              dados={dados}
              onAgendar={() => abrirSheet("preview")}
              confirmarBio={confirmarBio}
              onEditarFoto={() => irPara(0)}
              onEditarHorarios={() => abrirSheet("agenda")}
            />
          </div>

          <div className={`${painelCls} bm-lateral-dir`} aria-label="Pacientes" role="region">
            <PacientesPainel dados={dados} onAbrirPaciente={(p) => abrirPaciente(p)} />
          </div>
        </div>

        {/* Tela larga: fundo e botão de fechar da gaveta (só aparecem com data-gaveta, ver medico.css) */}
        {painel !== 1 && !bloqueado ? (
          <>
            <button type="button" tabIndex={-1} aria-hidden className="bm2-gaveta-fundo" onClick={() => irPara(1)} />
            <button
              type="button"
              onClick={() => irPara(1)}
              aria-label={painel === 0 ? "Fechar meu perfil" : "Fechar pacientes"}
              className="bm2-gaveta-fechar h-10 w-10 place-items-center rounded-full bg-white text-[#242424] shadow-md"
            >
              <X className="h-5 w-5" aria-hidden />
            </button>
          </>
        ) : null}
        {/* Rodada do menu (tela larga): na Gestão/Perfil público o topo do
          Início rolou para fora, e nas gavetas ele fica sob o fundo escuro —
          sino + perfil ficam fixos no canto, por cima. */}
      {(painel !== 1 || secao > 0) && !bloqueado ? (
        <div className="bm-v2 bm2-topo-flutuante">
          <PerfilMedicoTopo {...topo.perfil} />
        </div>
      ) : null}
      <IndicadorTelas painel={painel} secao={secao} onSecao={irSecao} oculto={bloqueado} />
      {/* Etapa 5: barra inferior do celular (some com sheet/sobreposição aberta, como a pílula antiga; a sala de vídeo é outra página e não a tem). */}
      {!bloqueado ? barraInferior(false) : null}
        {dica.visivel && !bloqueado ? <DicaGestos onDispensar={dica.dispensar} /> : null}

        {medico ? (
          <>
            <PrecoSheet
              key={`preco-${aberturas}`}
              aberto={sheet === "preco"}
              onFechar={fecharSheet}
              medico={medico}
              confirmar={confirmarValor}
            />
            <AgendaSheet
              key={`agenda-${aberturas}`}
              aberto={sheet === "agenda"}
              onFechar={fecharSheet}
              medico={medico}
              confirmar={confirmarHorarios}
            />
            <AcoesRapidasSheet
              key={`acoes-${aberturas}`}
              aberto={sheet === "acoes"}
              onFechar={fecharSheet}
              pacientes={dados.listaPacientes}
              onAcao={(acao, p) => {
                setSheet(null);
                setAgendaAberta(false);
                setAbaPaciente("conversa");
                setSobreposicao({ tipo: "paciente", p, acao });
              }}
              onHorarios={() => abrirSheet("agenda")}
            />
            <AgendaPreviewSheet
              key={`preview-${aberturas}`}
              aberto={sheet === "preview"}
              onFechar={fecharSheet}
              medico={medico}
              consultas={minhas}
            />
          </>
        ) : null}

        {agendaAberta ? (
          <AgendaSemanal
            dados={dados}
            onFechar={() => setAgendaAberta(false)}
            onAbrirPaciente={(p) => abrirPaciente(p)}
            onHorarios={() => abrirSheet("agenda")}
            barra={barraInferior(true)}
            onAbrirPerfil={() => {
              setAgendaAberta(false);
              irPara(0);
            }}
          />
        ) : null}
        {sobreposicao?.tipo === "paciente" ? (
          <ConversaPaciente
            key={`${sobreposicao.p.chave}-${sobreposicao.acao ?? ""}`}
            paciente={sobreposicao.p}
            acaoInicial={sobreposicao.acao}
            dados={dados}
            onFechar={fecharSobreposicao}
            onAbrirPaciente={(p) => abrirPaciente(p)}
            onAbrirPerfil={abrirConfiguracoes}
            onAba={setAbaPaciente}
          />
        ) : null}
        {sobreposicao?.tipo === "notificacoes" ? (
          <TelaSobreposta titulo="Notificações" subtitulo="Novidades das suas consultas, mensagens e avaliações" onFechar={fecharSobreposicao} barra={barraInferior(true)}>
            <NotificacoesMedico onNavegar={navegarNotificacao} />
          </TelaSobreposta>
        ) : null}
        {sobreposicao?.tipo === "renovacoes" ? (
          <TelaSobreposta titulo="Renovações de receita" subtitulo="Pedidos pendentes dos seus pacientes" onFechar={fecharSobreposicao}>
            <RenovacoesPendentes />
          </TelaSobreposta>
        ) : null}
        {sobreposicao?.tipo === "suporte" ? (
          <TelaSobreposta titulo="Suporte" subtitulo="Chamados com a equipe BION" onFechar={fecharSobreposicao}>
            <div className="p-4">
              <ChamadosSuporte />
            </div>
          </TelaSobreposta>
        ) : null}
        {sobreposicao?.tipo === "termos" ? (
          <TelaSobreposta titulo="Termos e ajuda" onFechar={fecharSobreposicao}>
            <div className="p-4 space-y-4">
              <div className="bp-glass p-4 flex items-center justify-between gap-3 bm-animar">
                <div>
                  <div className="text-sm font-bold">Termos de uso do médico</div>
                  <div className="text-xs text-bion-ink/75 dark:text-bion-paper/75">Texto específico para profissionais.</div>
                </div>
                <button type="button" onClick={() => window.open("/termos-medico", "_blank", "noopener,noreferrer")} className="text-xs font-bold text-bion-sea dark:text-[#9dbcf7]">Ler termos</button>
              </div>
              <Ajuda perfil="medico" />
            </div>
          </TelaSobreposta>
        ) : null}
      </div>
    </TopoMedicoContexto.Provider>
  );
}
