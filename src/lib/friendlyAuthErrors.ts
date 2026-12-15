export interface FriendlySignupError {
  message: string;
  isDuplicate: boolean;
  field?: "email" | "cpf" | "cnpj" | "telefone" | "generic";
  showLoginShortcut: boolean;
}

/**
 * Traduz erros técnicos do Postgres / Supabase Auth (ex.: código 23505,
 * `duplicate key value violates unique constraint "idx_waitlist_email_unique"`,
 * `already registered`) em mensagens claras e amigáveis em português,
 * nunca expondo detalhes técnicos de constraints ao usuário final.
 */
export function translateFriendlySignupError(error: unknown): FriendlySignupError {
  const errObj = (error && typeof error === "object" ? error : {}) as {
    code?: string;
    message?: string;
    details?: string;
    hint?: string;
    error_description?: string;
  };

  const rawText = [
    typeof error === "string" ? error : "",
    errObj.code || "",
    errObj.message || "",
    errObj.details || "",
    errObj.hint || "",
    errObj.error_description || "",
  ]
    .filter(Boolean)
    .join(" ");

  const lower = rawText.toLowerCase();

  const isDuplicateCode =
    errObj.code === "23505" ||
    lower.includes("23505") ||
    lower.includes("duplicate key") ||
    lower.includes("unique constraint") ||
    lower.includes("already registered") ||
    lower.includes("already exists") ||
    lower.includes("user already registered") ||
    lower.includes("já cadastrado") ||
    lower.includes("já está cadastrado");

  if (isDuplicateCode) {
    if (
      lower.includes("idx_waitlist_email_unique") ||
      lower.includes("usuarios_email") ||
      lower.includes("email_key") ||
      lower.includes("already registered") ||
      lower.includes("email")
    ) {
      return {
        message:
          "Este e-mail já está cadastrado na UBT Serviços. Clique em 'Fazer Login' para entrar na sua conta ou recupere sua senha.",
        isDuplicate: true,
        field: "email",
        showLoginShortcut: true,
      };
    }

    if (
      lower.includes("cnpj") ||
      lower.includes("usuarios_cnpj") ||
      lower.includes("waitlist_cnpj")
    ) {
      return {
        message:
          "Este CNPJ já está cadastrado na UBT Serviços. Acesse sua conta pela tela de login.",
        isDuplicate: true,
        field: "cnpj",
        showLoginShortcut: true,
      };
    }

    if (
      lower.includes("cpf") ||
      lower.includes("usuarios_cpf") ||
      lower.includes("waitlist_cpf")
    ) {
      return {
        message:
          "Este CPF já possui cadastro na UBT Serviços. Acesse sua conta pela tela de login.",
        isDuplicate: true,
        field: "cpf",
        showLoginShortcut: true,
      };
    }

    if (lower.includes("telefone") || lower.includes("phone") || lower.includes("whatsapp")) {
      return {
        message:
          "Este telefone já possui cadastro na UBT Serviços. Acesse sua conta pela tela de login.",
        isDuplicate: true,
        field: "telefone",
        showLoginShortcut: true,
      };
    }

    return {
      message:
        "Estes dados já possuem um cadastro ativo na UBT Serviços. Tente entrar pela tela de login.",
      isDuplicate: true,
      field: "generic",
      showLoginShortcut: true,
    };
  }

  // Nunca vazar termos técnicos SQL/PostgREST mesmo em erros não-23505
  if (
    lower.includes("violates") ||
    lower.includes("constraint") ||
    lower.includes("relation ") ||
    lower.includes("column ") ||
    lower.includes("syntax error") ||
    lower.includes("pgrst")
  ) {
    return {
      message:
        "Não foi possível concluir seu cadastro agora. Revise os dados informados e tente novamente.",
      isDuplicate: false,
      showLoginShortcut: false,
    };
  }

  const fallbackMsg =
    typeof errObj.message === "string" && errObj.message.trim()
      ? errObj.message.trim()
      : typeof error === "string" && error.trim()
        ? error.trim()
        : "Não foi possível concluir seu cadastro agora. Tente novamente.";

  return {
    message: fallbackMsg,
    isDuplicate: false,
    showLoginShortcut: false,
  };
}
