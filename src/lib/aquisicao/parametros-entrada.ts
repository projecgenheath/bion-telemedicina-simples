/**
 * /entrar e /entrar/completar: tira da URL os parâmetros que podem revelar o
 * médico procurado (`voltar`, com o caminho /p/<id>/agendar) ou o tipo de conta
 * (`perfil`), e guarda no sessionStorage da própria aba.
 *
 * O script roda no <head>, antes de qualquer pixel ou tag. Os outros parâmetros
 * (cadastro, erro, utm_*, fbclid, gclid…) continuam na URL, então a captura da
 * origem do anúncio segue igual.
 *
 * Se /entrar abre sem `voltar` numa navegação nova (não recarga nem voltar do
 * navegador), o valor guardado antes é apagado, para não mandar a pessoa a uma
 * agenda antiga.
 */

export const CHAVE_VOLTAR = "bion-entrar-voltar";
export const CHAVE_PERFIL = "bion-entrar-perfil";

/** Script inline do <head>. Sem dependências, roda antes da hidratação. */
export const SCRIPT_PARAMETROS_ENTRADA = `(function(){try{var p=location.pathname.replace(/\\/+$/,"")||"/";if(p!=="/entrar"&&p!=="/entrar/completar")return;var q=new URLSearchParams(location.search);var m=false;if(q.has("voltar")){try{sessionStorage.setItem("${CHAVE_VOLTAR}",q.get("voltar")||"")}catch(e){}q.delete("voltar");m=true}if(p==="/entrar/completar"&&q.has("perfil")){try{sessionStorage.setItem("${CHAVE_PERFIL}",q.get("perfil")||"")}catch(e){}q.delete("perfil");m=true}if(!q.has("voltar")&&!m){var n=performance.getEntriesByType&&performance.getEntriesByType("navigation")[0];if(!n||(n.type!=="reload"&&n.type!=="back_forward")){try{sessionStorage.removeItem("${CHAVE_VOLTAR}");sessionStorage.removeItem("${CHAVE_PERFIL}")}catch(e){}}}if(m){var s=q.toString();history.replaceState(history.state,"",location.pathname+(s?"?"+s:"")+location.hash)}}catch(e){}})();`;

function ler(chave: string): string | null {
  try {
    return sessionStorage.getItem(chave);
  } catch {
    return null;
  }
}

/**
 * `voltar` guardado. Só vale o caminho da agenda pública (/p/<id>/agendar);
 * qualquer outro valor é ignorado, igual à regra de destinoDepoisDeEntrar.
 */
export function voltarGuardado(): string | null {
  const v = ler(CHAVE_VOLTAR);
  return v && /^\/p\/[A-Za-z0-9_-]{1,80}\/agendar$/.test(v) ? v : null;
}

/** `perfil` guardado em /entrar/completar ("paciente", "medico" ou "escolher"). */
export function perfilGuardado(): string | null {
  return ler(CHAVE_PERFIL);
}

export function limparVoltarGuardado(): void {
  try {
    sessionStorage.removeItem(CHAVE_VOLTAR);
  } catch {
    /* aba sem sessionStorage */
  }
}
