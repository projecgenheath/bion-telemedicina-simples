import "server-only";
import crypto from "node:crypto";
import QRCode from "qrcode";
import { NextResponse } from "next/server";
import {
  HEADERS_SEGURANCA_ACESSO,
  ORIGEM_LINK_ACESSO_PADRAO,
} from "@/lib/acesso-consulta";

/** Gera token opaco de 32 bytes em base64url (43 caracteres, alta entropia). */
export function gerarTokenAcessoOpaco(): string {
  return crypto.randomBytes(32).toString("base64url");
}

/** SHA-256 hex do token opaco — único valor persistido em AcessoConsulta.tokenHash. */
export function hashTokenAcesso(token: string): string {
  return crypto.createHash("sha256").update(token, "utf8").digest("hex");
}

/** Origem canônica dos links de acesso (/c/<token>). */
export function origemPublicaAcesso(): string {
  const env = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (env && /^https?:\/\//.test(env)) return env.replace(/\/+$/, "");
  return ORIGEM_LINK_ACESSO_PADRAO;
}

/** Gera PNG Data URL de alta nitidez para impressão A4/A5 (correção de erro M). */
export async function gerarQrCodeDataUrl(linkAcesso: string): Promise<string> {
  return QRCode.toDataURL(linkAcesso, {
    errorCorrectionLevel: "M",
    margin: 3,
    width: 320,
    color: {
      dark: "#000000",
      light: "#FFFFFF",
    },
  });
}

/** Resposta JSON com os headers de segurança obrigatórios (no-store, no-referrer, noindex). */
export function respostaComHeadersAcesso(dados: unknown, status = 200): NextResponse {
  return NextResponse.json(dados, {
    status,
    headers: HEADERS_SEGURANCA_ACESSO,
  });
}
