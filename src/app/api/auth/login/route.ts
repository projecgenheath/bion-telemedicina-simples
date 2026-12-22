import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  criarSessaoLegada,
  verificarSenha,
  registrarAudit,
  garantirUsuarioPrismaDeAuth,
  supabaseAdminOuNull,
} from "@/lib/server/auth";
import { carregarDados } from "@/lib/server/dados";
import {ok, falha, lerCorpoJson} from "@/lib/server/http";
import { emailNorm, isErro } from "@/lib/server/validar";
import {
  limitarAsync,
  consultarAsync,
  resetarAsync,
  obterIp,
  resposta429,
  LIMITE_LOGIN_IP_POR_MIN,
  MAX_FALHAS_LOGIN,
  JANELA_FALHAS_MS,
} from "@/lib/server/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { supabaseConfigurado } from "@/lib/supabase/env";
import { erroEhEmailNaoConfirmado } from "@/lib/login-confirmacao";

export async function POST(req: NextRequest) {
  try {
    const body = (await lerCorpoJson(req)) as { email?: string; senha?: string };
    const emailOk = emailNorm(body.email);
    if (isErro(emailOk) || !body.senha) {
      return NextResponse.json({ erro: "Informe e-mail e senha." }, { status: 400 });
    }
    const senha = body.senha;
    const emailNormado = emailOk;

    const ip = obterIp(req);
    const tetoIp = await limitarAsync(`login:ip:${ip}`, LIMITE_LOGIN_IP_POR_MIN, 60_000);
    if (!tetoIp.permitido) return resposta429(tetoIp.restanteSeg);

    const chaveFalhas = `login:falha:${ip}:${emailNormado}`;
    if ((await consultarAsync(chaveFalhas, JANELA_FALHAS_MS)) >= MAX_FALHAS_LOGIN) {
      await registrarAudit(null, {
        acao: "LOGIN_BLOQUEADO_RATE_LIMIT",
        categoria: "autenticacao",
        severidade: "critical",
        // E-mail e IP ficam fora da trilha: a Auditoria já os omitia na
        // leitura, mas o texto cru continuava gravado (e sobrevivia à
        // anonimização LGPD, que não alcança evento sem usuário/entidade).
        detalhes: `${MAX_FALHAS_LOGIN}+ falhas de login bloqueadas (conta e IP omitidos)`,
      });
      return resposta429(
        JANELA_FALHAS_MS / 1000,
        "Muitas tentativas para esta conta. Aguarde alguns minutos e tente novamente.",
      );
    }

    // --- Caminho principal: Supabase Auth ---
    if (supabaseConfigurado()) {
      const supabase = await createSupabaseServerClient();
      const { data, error } = await supabase.auth.signInWithPassword({
        email: emailNormado,
        password: senha,
      });

      if (!error && data.user) {
        // A5: a senha recém-validada no Auth serve de prova para vincular uma
        // conta legada de mesmo e-mail; sem prova, 409 e a sessão Auth é
        // encerrada (não fica cookie de um Auth sem usuário vinculado).
        // O contador de falhas só é zerado DEPOIS do vínculo dar certo: quem
        // cria no Auth uma conta com o e-mail da vítima não pode usar o login
        // Auth válido para zerar o limite e testar a senha legada à vontade.
        let row: Awaited<ReturnType<typeof garantirUsuarioPrismaDeAuth>>;
        try {
          row = await garantirUsuarioPrismaDeAuth({
            supabaseId: data.user.id,
            email: emailNormado,
            nome: (data.user.user_metadata?.nome as string) || emailNormado.split("@")[0],
            senhaParaVincular: senha,
          });
        } catch (erroVinculo) {
          await supabase.auth.signOut().catch(() => {});
          // 409 (VINCULO_AUTH_RECUSADO) conta como tentativa falha, igual a
          // senha errada.
          if ((erroVinculo as { status?: number })?.status === 409) {
            await limitarAsync(chaveFalhas, MAX_FALHAS_LOGIN, JANELA_FALHAS_MS);
          }
          throw erroVinculo;
        }
        await resetarAsync(chaveFalhas);
        if (row.status !== "ativo") {
          await supabase.auth.signOut();
          return NextResponse.json(
            { erro: row.status === "suspenso" ? "Sua conta está suspensa." : "Sua conta está inativa." },
            { status: 403 },
          );
        }
        const usuario = {
          id: row.id,
          nome: row.nome,
          email: row.email,
          role: row.role as "PACIENTE" | "MEDICO" | "ADMIN" | "CLINICA" | "CAPTADOR",
          precisaTrocarSenha: row.precisaTrocarSenha,
          supabaseId: row.supabaseId,
        };
        await registrarAudit(usuario, {
          acao: "LOGIN",
          categoria: "autenticacao",
          detalhes: "Login via Supabase Auth",
        });
        return ok(await carregarDados(usuario));
      }

      // Senha certa, e-mail ainda não confirmado. Tem de sair ANTES da conta
      // legada: o bcrypt confere e o updateUserById marcaria email_confirm.
      // Não conta como senha errada.
      if (erroEhEmailNaoConfirmado(error)) {
        return NextResponse.json(
          {
            erro: "Confirme seu e-mail para entrar. Abra o link que enviamos no cadastro.",
            precisaConfirmarEmail: true,
          },
          { status: 403 },
        );
      }

      // Conta legada Prisma (bcrypt): valida e provisiona no Auth
      const legado = await db.user.findFirst({ where: { email: emailNormado } });
      if (legado && (await verificarSenha(senha, legado.senhaHash))) {
        if (legado.status !== "ativo") {
          return NextResponse.json(
            {
              erro:
                legado.status === "suspenso"
                  ? "Sua conta está suspensa. Entre em contato com o suporte."
                  : "Sua conta está inativa. Entre em contato com o suporte.",
            },
            { status: 403 },
          );
        }
        const admin = supabaseAdminOuNull();
        let supabaseId = legado.supabaseId;
        if (admin) {
          // Cria no Auth se ainda não existir
          if (!supabaseId) {
            const created = await admin.auth.admin.createUser({
              email: emailNormado,
              password: senha,
              email_confirm: true,
              user_metadata: { nome: legado.nome },
            });
            if (created.data.user) {
              supabaseId = created.data.user.id;
              await db.user.update({
                where: { id: legado.id },
                data: { supabaseId },
              });
            }
          }
          // A senha do Prisma já conferiu, mas o Auth pode estar dessincronizado
          // (a 1ª tentativa de signInWithPassword já falhou). Sem conferir o
          // resultado, o login devolvia 200 sem cookie e as rotas seguintes
          // (ex.: consentimento da BION IA) caíam em 401.
          let { error: erroSessao } = await supabase.auth.signInWithPassword({
            email: emailNormado,
            password: senha,
          });
          if (erroSessao && supabaseId) {
            const upd = await admin.auth.admin.updateUserById(supabaseId, {
              password: senha,
              email_confirm: true,
            });
            if (!upd.error) {
              ({ error: erroSessao } = await supabase.auth.signInWithPassword({
                email: emailNormado,
                password: senha,
              }));
            }
          }
          if (erroSessao) {
            console.warn("[auth/login] Auth não abriu sessão após senha legada válida; usando cookie legado");
            await criarSessaoLegada(legado.id);
          }
        } else {
          // Sem service role: mantém cookie legado
          await criarSessaoLegada(legado.id);
        }
        await resetarAsync(chaveFalhas);
        const usuario = {
          id: legado.id,
          nome: legado.nome,
          email: legado.email,
          role: legado.role as "PACIENTE" | "MEDICO" | "ADMIN" | "CLINICA" | "CAPTADOR",
          precisaTrocarSenha: legado.precisaTrocarSenha,
          supabaseId,
        };
        await registrarAudit(usuario, {
          acao: "LOGIN",
          categoria: "autenticacao",
          detalhes: "Login legado migrado/ Supabase parcial",
        });
        return ok(await carregarDados(usuario));
      }

      await limitarAsync(chaveFalhas, MAX_FALHAS_LOGIN, JANELA_FALHAS_MS);
      return NextResponse.json({ erro: "E-mail ou senha incorretos." }, { status: 401 });
    }

    // --- Fallback sem Supabase configurado (dev) ---
    const user = await db.user.findFirst({ where: { email: emailNormado } });
    if (!user || !(await verificarSenha(senha, user.senhaHash))) {
      await limitarAsync(chaveFalhas, MAX_FALHAS_LOGIN, JANELA_FALHAS_MS);
      return NextResponse.json({ erro: "E-mail ou senha incorretos." }, { status: 401 });
    }
    await resetarAsync(chaveFalhas);
    if (user.status !== "ativo") {
      return NextResponse.json({ erro: "Conta indisponível." }, { status: 403 });
    }
    await criarSessaoLegada(user.id);
    const usuario = {
      id: user.id,
      nome: user.nome,
      email: user.email,
      role: user.role as "PACIENTE" | "MEDICO" | "ADMIN" | "CLINICA" | "CAPTADOR",
      precisaTrocarSenha: user.precisaTrocarSenha,
    };
    await registrarAudit(usuario, { acao: "LOGIN", categoria: "autenticacao", detalhes: "Login legado" });
    return ok(await carregarDados(usuario));
  } catch (erro) {
    return falha(erro);
  }
}
