import { test, expect, beforeEach } from "bun:test";
import { NextRequest } from "next/server";
import { proxy as middleware } from "./proxy";

beforeEach(() => {
  // Sem Supabase configurado: só o cookie legado conta como sessão.
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
});

const post = (path: string) => new NextRequest(`https://app.test${path}`, { method: "POST" });

test("webhook do Stripe Connect passa sem sessão (a rota valida a assinatura)", async () => {
  const r = await middleware(post("/api/stripe/webhook-connect"));
  expect(r.status).not.toBe(401);
});

test("webhook do Stripe da plataforma continua público", async () => {
  const r = await middleware(post("/api/pagamentos/stripe/webhook"));
  expect(r.status).not.toBe(401);
});

test("outras rotas /api/stripe continuam exigindo sessão", async () => {
  const r = await middleware(post("/api/stripe/outra"));
  expect(r.status).toBe(401);
});

test("prefixo parecido não vira público", async () => {
  const r = await middleware(post("/api/stripe/webhook-connect-falso"));
  expect(r.status).toBe(401);
});

test("rota de admin sem sessão continua 401", async () => {
  const r = await middleware(post("/api/admin/reembolsos"));
  expect(r.status).toBe(401);
});

test("pedido de redefinir senha é público (quem esqueceu está deslogado)", async () => {
  const r = await middleware(post("/api/auth/redefinir-senha"));
  expect(r.status).not.toBe(401);
});

test("troca autenticada de senha continua exigindo sessão", async () => {
  const r = await middleware(post("/api/auth/senha"));
  expect(r.status).toBe(401);
});

test("confirmar redefinição passa pelo portão; a guarda fica na rota (sessão + cookie)", async () => {
  const r = await middleware(post("/api/auth/redefinir-senha/confirmar"));
  expect(r.status).not.toBe(401);
});

test("crons públicos passam sem sessão e sem chamar o Supabase Auth", async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://supabase.invalido";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "chave-falsa";
  const original = globalThis.fetch;
  let chamadas = 0;
  globalThis.fetch = (async () => {
    chamadas++;
    return new Response("{}", { status: 500 });
  }) as unknown as typeof fetch;
  try {
    for (const rota of ["/api/cron/toque", "/api/cron/lembretes", "/api/cron/espera-medico", "/api/cron/emails"]) {
      const r = await middleware(post(rota));
      expect(r.status).not.toBe(401);
    }
    expect(chamadas).toBe(0);
  } finally {
    globalThis.fetch = original;
  }
});

test("cron fora da lista continua exigindo sessão", async () => {
  const r = await middleware(post("/api/cron/inventado"));
  expect(r.status).toBe(401);
});

test("cadastro público do captador passa sem sessão (quem se cadastra está deslogado)", async () => {
  const r = await middleware(post("/api/captador/cadastro"));
  expect(r.status).not.toBe(401);
});

test("perfil do captador logado (/api/captador/me) continua exigindo sessão", async () => {
  const r = await middleware(new NextRequest("https://app.test/api/captador/me"));
  expect(r.status).toBe(401);
});

test("outras rotas /api/captador continuam exigindo sessão", async () => {
  for (const rota of ["/api/captador", "/api/captador/agendar", "/api/captador/cadastro-falso"]) {
    const r = await middleware(post(rota));
    expect(r.status).toBe(401);
  }
});

test("link do paciente (/c/<token>) e /api/c/* passam sem sessão e sem chamar o Supabase Auth", async () => {
  for (const rota of ["/c/abc", "/api/c/abc", "/api/c/abc/validar", "/api/c/abc/documentos/doc1", "/api/c/abc/sair"]) {
    const r = await middleware(new NextRequest(`https://bion.test${rota}`, { method: "POST" }));
    expect(r.status).not.toBe(401);
  }
});

test("rotas que só começam com /api/c continuam privadas", async () => {
  for (const rota of ["/api/consultas", "/api/captador/consultas", "/api/clinica", "/api/cxyz", "/api/telemedicina/c1/sala", "/api/telemedicina/c1/ice"]) {
    const r = await middleware(new NextRequest(`https://bion.test${rota}`));
    expect(r.status).toBe(401);
  }
});

test("portal do paciente (/meu-acesso) e /api/paciente-cpf/* passam sem sessão do Supabase", async () => {
  for (const rota of [
    "/meu-acesso",
    "/api/paciente-cpf/entrar",
    "/api/paciente-cpf/me",
    "/api/paciente-cpf/sair",
    "/api/paciente-cpf/consultas/c1/sala",
    "/api/paciente-cpf/documentos/d1",
  ]) {
    const r = await middleware(new NextRequest(`https://bion.test${rota}`, { method: "POST" }));
    expect(r.status).not.toBe(401);
  }
});

test("rotas parecidas com /api/paciente-cpf continuam privadas", async () => {
  for (const rota of ["/api/paciente", "/api/paciente/conta", "/api/paciente-cpf-falso", "/api/pacientes"]) {
    const r = await middleware(new NextRequest(`https://bion.test${rota}`));
    expect(r.status).toBe(401);
  }
});
