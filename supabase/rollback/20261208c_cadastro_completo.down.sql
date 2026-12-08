-- Rollback de 20261208c_cadastro_completo.sql.
-- ⚠️ Apaga os endereços dos pacientes e o CPF/RQE dos médicos gravados pelo
-- cadastro novo. Antes de rodar, volte o app para a versão anterior ao PR do
-- cadastro completo (o Prisma dessa versão não lê estas colunas).

ALTER TABLE public."PerfilPaciente"
  DROP COLUMN IF EXISTS "cep",
  DROP COLUMN IF EXISTS "logradouro",
  DROP COLUMN IF EXISTS "numero",
  DROP COLUMN IF EXISTS "complemento",
  DROP COLUMN IF EXISTS "bairro",
  DROP COLUMN IF EXISTS "cidade",
  DROP COLUMN IF EXISTS "uf";

ALTER TABLE public."PerfilMedico"
  DROP COLUMN IF EXISTS "cpf",
  DROP COLUMN IF EXISTS "rqe";
