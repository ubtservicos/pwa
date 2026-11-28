/**
 * Wrapper de compatibilidade preservado para imports legados (`AtualizacaoCadastral.tsx`, `Waitlist.test.ts`).
 * A fonte única de verdade do formulário oficial de cadastro é `src/components/CadastroForm.tsx`.
 */
export {
  CadastroForm as default,
  CadastroForm,
  cadastroFormSchema,
  founderFormSchema,
  BAIRROS_LIST,
  PRAIAS_LIST,
  BAIRROS_COM_OUTRA_CIDADE_LIST,
  BAIRROS_RESIDENCIA_LIST,
  BAIRROS_ATUACAO_LIST,
  BAIRROS_HOSPEDAGEM_LIST,
  REGIOES_UBATUBA,
  PERFIS_PF_LIST,
  normalizePerfilItem,
  normalizePerfilList,
  sha256,
  parseUserAgent,
  type CadastroFormProps,
  type CadastroFormData,
  type FounderFormData,
} from "@/components/CadastroForm";
