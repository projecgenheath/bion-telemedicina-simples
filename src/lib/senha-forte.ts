/**
 * Regra de senha forte, em um lugar só: o servidor valida com ela e o
 * formulário usa a MESMA regra antes de enviar. Antes o login exigia só 10
 * caracteres, então uma senha só de letras passava na tela e era recusada
 * depois pelo servidor.
 */
export function validarSenhaForte(senha: string): string | null {
  if (senha.length < 10 || senha.length > 64) {
    return "A senha deve ter entre 10 e 64 caracteres.";
  }
  if (!/[A-Za-z]/.test(senha) || !/[0-9]/.test(senha)) {
    return "A senha deve conter letras e números.";
  }
  return null;
}