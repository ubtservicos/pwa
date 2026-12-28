# Especificação Técnica Consolidada: Ecossistema de Apadrinhamento, Rastreabilidade e Governança Administrativa (Fases 1 e 2)

> **Ambientes Oficiais:**
> - **Produção:** [ubtservicos.vercel.app](https://ubtservicos.vercel.app) | Supabase Project: `bfqidoduceusbqlnrsol`
> - **Homologação:** [ubt-homologacao.vercel.app](https://ubt-homologacao.vercel.app) | Supabase Project: `xqujubbqcfqxkfczbidq`
>
> **Status:** HOMOLOGADO E CONGELADO EM PRODUÇÃO (CODE FREEZE)  
> **Tag de Release:** `v1.2.0-apadrinhamento-freeze` (Commit `885be9d` na branch `prod`)  
> **Documento Complementar:** [`especificacao_cadastro_fundador_enxuto.md`](./especificacao_cadastro_fundador_enxuto.md)  
> **Data de Consolidação:** 18 de Novembro de 2026  

---

## 1. Visão Geral e Regras de Negócio

### 1.1 Objetivo do Ciclo (Fases 1 e 2)
Construir a infraestrutura ponta a ponta de **captura, resolução segura, persistência relacional, auditoria administrativa e visibilidade para o usuário** do programa **Padrinho / Madrinha UBT**, cobrindo indicações bilaterais de **Pessoa Física (PF)** e **Pessoa Jurídica / Entidades (PJ / Associações)**.

Este ciclo garante que todo membro captado via link de indicação (`/?ref=[slug]` ou `/r/:slug`) carregue de forma íntegra o vínculo com o seu padrinho/madrinha (`padrinho_id`) desde a entrada na `public.waitlist` até a consolidação do usuário ativo em `public.usuarios`, deixando o banco de dados pronto para o acionamento do repasse financeiro na **Fase 3 (Split Financeiro)**.

### 1.2 Fluxo de Indicação Bilateral e Rastreabilidade de Origem

```mermaid
flowchart TD
    A["Link Compartilhado<br/>/?ref=[slug] ou /r/:slug"] --> B["Index.tsx / ReferralRedirect<br/>Sanitiza e salva ubt_ref em localStorage & sessionStorage"]
    B --> C["FounderForm.tsx<br/>Chama RPC public.resolver_padrinho_slug(ubt_ref)"]
    C -->|Padrinho Válido| D["Exibe Banner Verde de Confirmação<br/>(PF: Padrinho | PJ: Entidade Madrinha)"]
    C -->|Slug Inexistente| E["Segue Fluxo Direto Sem Bloqueio"]
    D --> F{"Proteção Anti-Fraude<br/>(Auto-Indicação)"}
    F -->|Telefone Lead == Telefone Padrinho| G["Descarta padrinho_id = NULL<br/>origem = 'direto'"]
    F -->|Telefones Distintos| H["Mantém padrinho_id<br/>origem = 'indicacao'"]
    G --> I["Persiste em public.waitlist"]
    H --> I
    I --> J["Moderação (/admin/waitlist)<br/>ou Cadastro Completo (/atualizacao-cadastral)"]
    J -->|Trigger sync_waitlist_to_usuarios| K["Promove/Atualiza public.usuarios<br/>preservando padrinho_id e metadata.origem"]
    K --> L["Painel /app/indicacao<br/>Lista rede via RPC obter_meus_apadrinhados"]
```

### 1.3 Regras de Negócio Estabelecidas

1. **Indicação Bilateral (PF ↔ PJ):**
   - Tanto usuários Pessoa Física (`role: 'tomador'` / `'prestador'`) quanto Entidades Jurídicas (`role: 'associacao'`) podem atuar como padrinhos/madrinhas e gerar links exclusivos com Vanity Slug.
   - Da mesma forma, tanto leads PF quanto leads PJ podem ser apadrinhados ao ingressarem por meio de um link com `?ref=`.
2. **Rastreabilidade Estrita de Origem (`origem`):**
   - Todo cadastro gravado em `public.usuarios.metadata.origem` recebe o marcador explícito:
     - `'indicacao'` quando vinculado a um `padrinho_id` válido.
     - `'direto'` quando ingressa sem indicação ou após bloqueio anti-fraude.
   - O campo relacional `padrinho_id` em `public.waitlist` e `public.usuarios` nunca é sobrescrito acidentalmente por atualizações posteriores se já houver um padrinho consolidado (`COALESCE(public.usuarios.padrinho_id, NEW.padrinho_id)`).
3. **Proteção Anti-Fraude Contra Auto-Indicação:**
   - Durante a submissão em `FounderForm.tsx`, o telefone informado pelo novo lead é normalizado (apenas dígitos) e comparado com `padrinho_telefone` retornado pela RPC `resolver_padrinho_slug`.
   - Caso haja coincidência numérica (`cleanLeadPhone === cleanPadrinhoPhone`), o front-end anula automaticamente `padrinho_id` para `null` e registra `origem: 'direto'`, impedindo que o usuário utilize o próprio link para autopromoção no futuro split financeiro.

---

## 2. Arquitetura de Banco de Dados (Homologação & Produção)

Todas as alterações de banco foram aplicadas de forma idempotente via migrações versionadas em `supabase/migrations/` nos projetos **Homologação (`xqujubbqcfqxkfczbidq`)** e **Produção (`bfqidoduceusbqlnrsol`)**, sem contaminação por dados fictícios em Produção.

### 2.1 Inventário de Migrações Aplicadas no Ciclo

| Arquivo de Migração | Responsabilidade Principal |
| :--- | :--- |
| `20261110171500_add_padrinho_waitlist_and_resolver_rpc.sql` | Adiciona `padrinho_id`, `referral_slug` e `idx_waitlist_padrinho_id` em `public.waitlist`; cria RPC `resolver_padrinho_slug(text)`; atualiza trigger `sync_waitlist_to_usuarios`. |
| `20261110174000_create_obter_meus_apadrinhados_rpc.sql` | Garante coluna `created_at` em `public.waitlist` e cria RPC `obter_meus_apadrinhados(uuid)`. |
| `20261111150000_fix_sync_waitlist_to_usuarios_role_mapping.sql` | Corrige erro `23514` (`usuarios_role_check`) mapeando papéis de entrada (`morador`, `turista`) para `tomador` na trigger `sync_waitlist_to_usuarios`. |
| `20261112123000_alter_system_logs_user_id_fkey_to_auth_users.sql` | Recria `system_logs_user_id_fkey` apontando para `auth.users(id) ON DELETE SET NULL`, permitindo telemetria com `user_id = NULL`. |
| `20261112183000_equalize_prod_schema_columns.sql` | Equaliza colunas entre ambientes: `associacao_id` em `associacao_membros`, `slug` em `waitlist`, e `razao_social`, `nome_fantasia`, `num_associados` em `usuarios`. |
| `20261117185000_fix_admin_rls_and_sync_waitlist.sql` | Equaliza `is_admin()` / `check_is_admin()` (`SECURITY DEFINER`), adiciona políticas RLS `admin_manage_usuarios` e `admin_manage_waitlist`, atualiza `usuarios_role_check` e torna `sync_waitlist_to_usuarios` resiliente a conflitos por ID, telefone ou e-mail. |

### 2.2 Alterações DDL em `public.waitlist`, `public.usuarios` e `public.associacao_membros`

- **`public.waitlist`:**
  - `padrinho_id uuid REFERENCES public.usuarios(id) ON DELETE SET NULL`
  - `idx_waitlist_padrinho_id` (índice B-Tree sobre `waitlist(padrinho_id)`)
  - `referral_slug text` e `slug text` (sincronizados com `COALESCE(referral_slug, referral_code)`)
  - `created_at timestamptz DEFAULT now()` (sincronizado com `created_at_utc` para registros legados)
- **`public.usuarios`:**
  - `padrinho_id uuid REFERENCES public.usuarios(id) ON DELETE SET NULL`
  - Colunas corporativas equalizadas para entidades PJ: `razao_social text`, `nome_fantasia text`, `num_associados text`
  - Check constraint `usuarios_role_check` equalizada aceitando: `('tomador', 'prestador', 'admin', 'superadmin', 'super_admin', 'cocoecia', 'associacao', 'user')`
- **`public.associacao_membros`:**
  - Coluna `associacao_id uuid` garantida e sincronizada com a coluna legada `association_id` presente em Produção.

### 2.3 Funções `SECURITY DEFINER` (Anti-Exposição PII)

#### A. `public.resolver_padrinho_slug(p_slug text)`
- **Finalidade:** Converter um código/slug textual em dados mínimos de vinculação sem liberar acesso irrestrito à tabela `public.usuarios` para visitantes anônimos.
- **Lógica de Busca:** Normaliza `lower(trim(p_slug))` e realiza `LEFT JOIN` entre `public.usuarios` e `public.waitlist` comparando em ordem case-insensitive contra:
  - `w.referral_slug`
  - `w.referral_code`
  - `u.referral_code`
  - `u.metadata->>'referral_slug'`
  - `u.metadata->>'referral_code'`
- **Retorno:** `TABLE (padrinho_id uuid, nome_exibicao text, tipo_padrinho text, padrinho_telefone text)` (`LIMIT 1`).
- **Permissões:** `GRANT EXECUTE ... TO anon, authenticated`.

#### B. `public.obter_meus_apadrinhados(p_padrinho_id uuid)`
- **Finalidade:** Alimentar a tela `/app/indicacao` e as abas de rede administrativa com a relação de indicados de um padrinho específico, sem expor telefones, CPFs ou e-mails na camada pública.
- **Retorno:** `TABLE (id uuid, nome text, tipo_cadastro text, status text, cadastro_completo boolean, criado_em timestamptz)` ordenados de forma decrescente por `COALESCE(w.created_at, w.created_at_utc, now())`.
- **Permissões:** `GRANT EXECUTE ... TO anon, authenticated`.

### 2.4 Trigger `public.sync_waitlist_to_usuarios()`

Executada em `AFTER INSERT OR UPDATE ON public.waitlist` com `SECURITY DEFINER`:

1. **Auto-Confirmação de E-mail:** Atualiza `auth.users.email_confirmed_at = COALESCE(email_confirmed_at, now())` para evitar falhas de login por e-mail pendente de confirmação.
2. **Vínculo de `user_id`:** Se `NEW.user_id` estiver nulo, tenta localizar o ID correspondente em `auth.users` pelo e-mail (respeitando a FK `waitlist_user_id_fkey`).
3. **Mapeamento Seguro de Papéis (Resolução do Erro `23514`):**
   - Se `tipo_cadastro IN ('pj', 'associacao', 'PJ')` ou `cnpj IS NOT NULL` ou `razao_social IS NOT NULL` $\rightarrow$ `v_role := 'associacao'`.
   - Se `NEW.role IN ('prestador', 'trabalhador')` $\rightarrow$ `v_role := 'prestador'`.
   - Se `NEW.role IN ('admin', 'superadmin', 'super_admin')` $\rightarrow$ `v_role := 'admin'`.
   - Demais papéis de entrada (como `'morador'`, `'turista'`) $\rightarrow$ `v_role := 'tomador'`.
4. **Resolução Multi-Chave de Duplicidades:**
   - Disparada quando `NEW.cadastro_completo = true` ou `NEW.status IN ('aprovado', 'approved', 'completo')`.
   - Localiza registro pré-existente em `public.usuarios` em cascata por `id = NEW.user_id`, `telefone = NEW.telefone` ou `LOWER(email) = LOWER(NEW.email)`.
   - Quando encontrado, executa `UPDATE` preservando papéis administrativos (`admin`, `superadmin`, `super_admin`) e mantendo `padrinho_id` já consolidado (`COALESCE(public.usuarios.padrinho_id, NEW.padrinho_id)`).
   - Quando inexistente, executa `INSERT` gravando `padrinho_id` e enriquecendo `metadata` com `origem`, `tipo_cadastro`, `role_waitlist`, `status_waitlist` e `cadastro_completo`.

### 2.5 Segurança, RLS e Integridade de Telemetria (`system_logs`)

1. **Resolução do Bloqueio RLS em `/admin/clientes`:**
   - **Diagnóstico:** Em Produção, a função `check_is_admin()` consultava `public.profiles` (onde o Super Admin `ubt.servicos@gmail.com` não possuía linha) e `is_admin()` comparava `role IN (..., 'super_admin')` (com underscore), enquanto a conta em `public.usuarios` possuía `role = 'superadmin'` (sem underscore). Consequentemente, todas as linhas de clientes (`role = 'tomador'`) eram ocultadas pelo RLS, retornando apenas a linha do próprio administrador.
   - **Solução (`20261117185000_fix_admin_rls_and_sync_waitlist.sql`):**
     - `public.is_admin()` e `public.check_is_admin()` reescritas com `SECURITY DEFINER SET search_path = public` (prevenindo erro de recursão `42P17`), verificando o e-mail administrativo no JWT (`ubt.servicos@gmail.com`, `admin@ubt.app`), os papéis `('admin', 'superadmin', 'super_admin', 'operator', 'financeiro', 'moderador')` em `public.usuarios` e fallback em `auth.users` / `public.profiles`.
     - Políticas explícitas `admin_manage_usuarios` (em `public.usuarios`) e `admin_manage_waitlist` (em `public.waitlist`) criadas com `FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin())`.
2. **Correção de Logs Anônimos (`409 Conflict` em `system_logs`):**
   - Alterada `system_logs_user_id_fkey` para referenciar `auth.users(id) ON DELETE SET NULL`, permitindo que eventos disparados antes da autenticação (como na tela `/login`) persistam normalmente com `user_id = null`.

---

## 3. Camada de Front-End e Experiência do Usuário

### 3.1 Captura Resiliente na Entrada (`src/pages/Index.tsx` & `src/App.tsx`)
- **`src/pages/Index.tsx`:** No carregamento inicial (`useEffect`), lê `?ref=` de `window.location.search`, remove barras, contrabarras e espaços residuais (`rawRef.trim().replace(/[\\/\s]/g, "")`) e armazena de forma redundante em:
  - `localStorage.setItem("ubt_ref", cleanRef)`
  - `sessionStorage.setItem("ubt_ref", cleanRef)`
- **`src/App.tsx` (`ReferralRedirect`):** A rota curta `/r/:slug` salva o `slug` tanto em `sessionStorage` quanto em `localStorage` sob a chave `ubt_ref` e redireciona imediatamente para `/?ref=${encodeURIComponent(slug)}#cadastro-fundadores-cap`.

### 3.2 Resolução, Banner e Bloqueio Anti-Fraude (`src/components/FounderForm.tsx`)
- No mount do formulário, recupera o slug (priorizando a URL `?ref=` e usando `localStorage`/`sessionStorage` como fallback) e executa `supabase.rpc("resolver_padrinho_slug", { p_slug: cleanSlug })`.
- Quando resolvido com sucesso, exibe **banner esmeralda de confirmação** acima do formulário:
  - Para Padrinho PF: `"Convidado por [Nome]"` — *"Membro Fundador Padrinho UBT"*.
  - Para Entidade PJ: `"Convidado por [Nome]"` — *"Entidade Madrinha: [Nome]"*.
- Na submissão (`onSubmit`), valida se `cleanLeadPhone === cleanPadrinhoPhone`:
  - Em caso de tentativa de auto-indicação, anula `finalPadrinhoId = null` e envia `origem: "direto"`.
  - Caso contrário, envia `padrinho_id: finalPadrinhoId` e `origem: "indicacao"` no payload de `public.waitlist`.
- No modal de boas-vindas pós-cadastro, exibe o feedback visual: *"Apadrinhado com sucesso por: [Nome do Padrinho]"*.

### 3.3 Feedback na Esteira de Atualização (`src/pages/AtualizacaoCadastral.tsx`)
- Ao carregar os dados do lead na esteira `/atualizacao-cadastral`, se `waitlist.padrinho_id` estiver preenchido, resolve e exibe um banner informativo no topo do wizard confirmando o vínculo de apadrinhamento com o nome do padrinho ou entidade madrinha.

### 3.4 Painel do Usuário — "Sua Rede de Apadrinhados" (`src/pages/IndicacaoPage.tsx`)
- A página `/app/indicacao` resolve o usuário ativo (por parâmetro `tel`, `supabase.auth.getUser()`, `getSession()` ou `onAuthStateChange`) e invoca `supabase.rpc("obter_meus_apadrinhados", { p_padrinho_id })`.
- Renderiza o card **Sua Rede de Apadrinhados** com:
  - **KPIs Resumidos:** Total de Indicados, Cadastros Completos/Ativos e Pendentes na Esteira.
  - **Lista Detalhada:** Nome de exibição, tag diferenciada `PF` ou `PJ`, status de completude cadastral e data de ingresso formatada, além de estado vazio amigável incentivando o primeiro compartilhamento do link/QR Code.

### 3.5 Auditoria Administrativa e Resiliência (`/admin/*`)

| Tela Administrativa | Arquivo | Recursos de Auditoria e Resiliência Implementados |
| :--- | :--- | :--- |
| **Waitlist** | `src/pages/admin/AdminWaitlistPage.tsx` | Enriquecimento dos leads resolvendo `padrinho_id` em `public.usuarios`; coluna de origem com badge esmeralda (`[Nome Padrinho] · PF/PJ`) ou badge neutra (`Direto (Sem Padrinho)`); card de origem no modal de detalhes. |
| **Clientes (PF)** | `src/pages/admin/AdminClientesPage.tsx`<br/>`src/pages/admin/AdminClienteDetailPage.tsx` | Queries auxiliares isoladas via `Promise.allSettled` (garantindo que nenhuma falha secundária bloqueie a listagem principal); suporte bidirecional a `associacao_id` e `association_id`; coluna de origem (`Padrinho` vs `Direto`); seção dedicada de **Apadrinhados** na página de detalhes do cliente via `obter_meus_apadrinhados`. |
| **Entidades (PJ)** | `src/pages/admin/AdminEntidadesPage.tsx` | Importação corrigida dos ícones `Users`, `User`, `Handshake`; exibição da origem/padrinho da entidade e listagem da rede de apadrinhados da associação no modal de detalhes via `obter_meus_apadrinhados`. |

### 3.6 Higienização de Telemetria (`AnalyticsService.ts` & `LoggingService.ts`)
- Criada e aplicada a função utilitária `isValidUuid` antes de persistir eventos em `analytics_events` e `system_logs`. Valores não-UUID, vazios ou inválidos são convertidos em `null`, evitando erros `409 Conflict` por violação de chave estrangeira durante sessões anônimas.

---

## 4. Qualidade e Testes Automatizados

A bateria de validação da versão congelada (`v1.2.0-apadrinhamento-freeze`) foi executada na íntegra antes do release freeze:

```text
================================================================================
RELATÓRIO DE VALIDAÇÃO DA BASELINE CONGELADA (v1.2.0-apadrinhamento-freeze)
================================================================================
Type-check (TypeScript):    npx tsc --noEmit     -> 0 erros (PASS)
Suíte de Testes (Vitest):   npm test -- --run    -> 20/20 arquivos, 236/236 testes PASS
Build de Produção (Vite):   npm run build        -> Sucesso em 28.61s (dist/ gerado)
Commit em Produção (prod):  885be9d              -> Sincronizado com origin/prod
Tag de Congelamento:        v1.2.0-apadrinhamento-freeze -> Publicada em origin
================================================================================
```

### Cobertura Específica de Apadrinhamento (`src/test/referral/referralResolution.test.ts`)
Os 7 cenários unitários implementados validam:
1. Resolução bem-sucedida de slug válido retornando `padrinho_id`, `nome_exibicao` e `tipo_padrinho`.
2. Sanitização de slugs com barras e espaços residuais (ex.: `" /associacao-ubt/ \n"` $\rightarrow$ `"associacao-ubt"`).
3. Tratamento gracioso de slug inexistente retornando `null` sem exceções.
4. Tratamento gracioso de erro de rede/RPC retornando `null`.
5. Bloqueio de auto-indicação quando o telefone do lead coincide com o telefone do padrinho (`padrinho_id: null`, `origem: "direto"`, `isAutoIndicacao: true`).
6. Persistência de `origem: "indicacao"` e `padrinho_id` válido quando telefones são distintos.
7. Persistência de `origem: "direto"` e `padrinho_id: null` na ausência de padrinho.

---

## 5. Baseline Congelada e Próximo Passo (Fase 3 — Split Financeiro)

### 5.1 Política de Code Freeze
- A tag anotada **`v1.2.0-apadrinhamento-freeze`** marca a linha de base imutável das Fases 1 e 2 em Produção (`885be9d`).
- **Bloqueio de Alterações:** Nenhuma modificação nos diretórios `src/` ou `supabase/` deve ser promovida para a branch `prod` até a abertura formal da **Fase 3 (Split Financeiro)**.

### 5.2 Arquitetura Preparada para a Fase 3
O modelo de dados de split (`supabase/migrations/20260904_split_padrinho_split.sql`) já dispõe das colunas necessárias em `public.split_config` e `public.pagamentos_split`:
- **`public.split_config`:**
  - `padrinho_tomador_pct`: `0.500` (0,5% destinado ao padrinho do tomador)
  - `padrinho_prestador_pct`: `0.500` (0,5% destinado ao padrinho do prestador)
- **`public.pagamentos_split`:**
  - `godparent_tomador_id uuid` / `godparent_tomador_amount numeric`
  - `godparent_prestador_id uuid` / `godparent_prestador_amount numeric`

Na **Fase 3**, o motor financeiro e o webhook de liquidação consultarão `public.usuarios.padrinho_id` tanto para o `tomador_id` quanto para o `prestador_id` envolvidos na transação, populando automaticamente `godparent_tomador_id` e `godparent_prestador_id` em `pagamentos_split` e efetuando o crédito/redirecionamento do respectivo repasse quando o padrinho existir e estiver ativo (ou revertendo a cota conforme regra de negócio quando `padrinho_id IS NULL`).


---

## 6. Fase 3 — Split Financeiro de Apadrinhamento, Contingenciamento por Chave PIX e Mercado Pago (Produção)

> **Status:** HOMOLOGADO E PROMOVIDO PARA PRODUÇÃO  
> **Tag de Release:** `v1.3.0-split-apadrinhamento-prod`  
> **Migração Aplicada (Homologação & Produção):** `supabase/migrations/20261119120000_fase3_split_apadrinhamento_contingenciamento.sql`  
> **Edge Function Implantada (Homologação & Produção):** `supabase/functions/payment-gateway/index.ts`  
> **Data de Promoção:** 19 de Novembro de 2026  

### 6.1 Regras de Alocação e Contingenciamento no Split
- **Sem Padrinho (`padrinho_id IS NULL`):** A cota de 0,5% segue a regra padrão destinada ao fundo de reserva da plataforma, com `status_repasse_* = 'nao_aplicavel'`.
- **Com Padrinho e COM Chave PIX cadastrada:** Preenche `godparent_tomador_id` / `godparent_prestador_id`, aloca os 0,5% correspondentes e define `status_repasse_* = 'pendente_repasse'` (pronto para liquidação).
- **Com Padrinho e SEM Chave PIX cadastrada:** Preenche `godparent_tomador_id` / `godparent_prestador_id`, retém os 0,5% integralmente para o padrinho (sem redirecionar ao fundo de reserva) e define `status_repasse_* = 'contingenciado'`.
- **Liberação Automática:** Assim que o padrinho (ou o administrador) salva uma `chave_pix` válida em `public.usuarios`, a trigger `trg_liberar_contingenciamento_pix` converte automaticamente todos os repasses `'contingenciado'` daquele padrinho para `'pendente_repasse'`.

### 6.2 Objetos de Banco de Dados da Fase 3
- **Colunas em `public.usuarios`:** `chave_pix`, `tipo_chave_pix`, `possui_mercadopago boolean NOT NULL DEFAULT false` (com backfill a partir de `waitlist`, `profiles.pix_key` e `marketplace_accounts`).
- **Colunas e Constraints em `public.pagamentos_split`:** `tomador_id`, `status_repasse_godparent_tomador`, `status_repasse_godparent_prestador`, `repasse_godparent_tomador_em`, `repasse_godparent_prestador_em`, FKs para `public.usuarios(id)`, check constraints (`'nao_aplicavel'`, `'pendente_repasse'`, `'contingenciado'`, `'pago'`) e índices `idx_pagamentos_split_godparent_tomador` / `idx_pagamentos_split_godparent_prestador`.
- **Funções e Triggers (`SECURITY DEFINER`):**
  - `public.usuario_possui_chave_pix(uuid)`
  - `public.resolve_godparent_split_contingency()` + trigger `trg_resolve_godparent_split_contingency` (`BEFORE INSERT OR UPDATE ON pagamentos_split`)
  - `public.liberar_contingenciamento_ao_salvar_pix()` + trigger `trg_liberar_contingenciamento_pix` (`AFTER INSERT OR UPDATE OF chave_pix ON usuarios`)
  - `public.obter_resumo_financeiro_apadrinhamento(p_padrinho_id uuid)`
  - `public.salvar_chave_pix_usuario(p_user_id uuid, p_chave_pix text, p_tipo_chave_pix text)`
  - `public.atualizar_status_mercadopago_usuario(p_user_id uuid, p_possui boolean)`
- **RLS:** Política `godparent_read_own_pagamentos_split` em `public.pagamentos_split` permitindo leitura autenticada aos participantes (`godparent_tomador_id`, `godparent_prestador_id`, `godparent_id`, `tomador_id`, `provider_id`) e administradores (`is_admin()`).

### 6.3 Motor de Split, UI do Usuário e Painéis Administrativos
- **Motor Puro (`src/lib/finance/splitEngine.ts`):** Funções `resolveGodparentAllocation` e `releaseContingencyRepasses` cobertas por 5 testes unitários dedicados em `src/test/split/godparentSplit.test.ts` (suíte total: **21 arquivos, 241 testes PASS**).
- **Gateway (`supabase/functions/payment-gateway/index.ts`):** Função `resolveGodparentSplitContext` resolve automaticamente os padrinhos do tomador e do prestador no servidor, verifica chave PIX e grava os status de contingenciamento em `pagamentos_split`.
- **`/app/indicacao` (`IndicacaoPage.tsx`):** Cards financeiros de **Ganhos por Apadrinhamento** (Saldo Liberado/Disponível, Saldo Contingenciado e Histórico dos Repasses) + banner de alerta/cadastro rápido `PixContingencyBanner.tsx`.
- **`/app/gerenciar` (`GerenciarPage.tsx` + `MercadoPagoOnboardingCard.tsx`):** Alert compacto no **topo** da página com identidade visual gamer/bets (`#0b0f14` / `#111827`, borda neon âmbar/esmeralda) que expande suavemente ao clicar, explicando que **a abertura da conta no Mercado Pago é fundamental para movimentar e receber na plataforma e é totalmente gratuita**, com CTA oficial (`https://www.mercadopago.com.br/hub/registration/landing`), confirmação *"Já possuo conta"* e cadastro rápido de chave PIX.
- **`/admin/clientes`, `/admin/clientes/:id` e `/admin/entidades`:** Alerta **`⚠️ Sem chave PIX`**, editor rápido inline `AdminPixQuickEditor.tsx` e filtro toggle **`⚠️ Sem chave PIX`** nas barras de filtros de Clientes e Entidades.


---

## 7. Ecossistema Côco & Cia, Slug/ID UBT Editável e Operação em Campo (Produção)

> **Status:** HOMOLOGADO E PROMOVIDO PARA PRODUÇÃO  
> **Tag de Release:** `v1.4.0-coco-cia-prod`  
> **Ambientes:** Produção ([ubtservicos.vercel.app](https://ubtservicos.vercel.app) / `bfqidoduceusbqlnrsol`) e Homologação ([ubt-homologacao.vercel.app](https://ubt-homologacao.vercel.app) / `xqujubbqcfqxkfczbidq`)  
> **Data de Promoção:** 19 de Novembro de 2026  

### 7.1 Migrações Aplicadas de Forma Idempotente (Homologação & Produção — Apenas DDL/Funções/RLS)

| Arquivo de Migração | Responsabilidade Principal |
| :--- | :--- |
| `20261119171000_fix_coco_dicas_materiais_rls.sql` | Garante colunas `is_active`/`updated_at`, função `public.can_manage_coco_manuais()` e RLS completa para CRUD em `public.coco_dicas_materiais`. |
| `20261119175500_simplify_coco_colaboradores.sql` | Torna `veiculo` e `bairro_atuacao` opcionais em `public.coco_colaboradores`, adiciona `is_ativo`/`updated_at` e policy `coco_colaboradores_manage_policy`. |
| `20261119181000_restructure_coco_frota.sql` | Adiciona `colaboradores_ids uuid[]`, `hora_saida` e `expectativa_retorno` em `public.coco_caminhoes` e policy `coco_caminhoes_manage_policy`. |
| `20261119201000_coco_colaboradores_perfil_e_requerimento.sql` | Adiciona `user_id`, `perfil`, `status_aprovacao`, `aprovado_por`, `aprovado_em` em `public.coco_colaboradores`; amplia `usuarios_role_check`; cria RPC `gerenciar_vinculo_colaborador_coco` e policies de requerimento próprio. |
| `20261119210000_coco_slug_perfil_prestador_coleta.sql` | Adiciona `ubt_slug` e perfil `'prestador'` em `public.coco_colaboradores`; adiciona `coletado_por`/`coletado_por_nome` em `public.coco_pontos`; cria `is_coco_field_collaborator()`, `resolver_usuario_por_slug_ubt(text)` e `confirmar_coleta_ponto_coco(uuid, uuid)`; atualiza RLS de `coco_pontos` e `coco_caminhoes`. |
| `20261119213000_atualizar_meu_slug_ubt.sql` | Cria RPC `SECURITY DEFINER` `public.atualizar_meu_slug_ubt(text)` com validação de formato, checagem de unicidade case-insensitive em `public.usuarios.referral_code` e sincronização automática em `public.coco_colaboradores.ubt_slug`. |

### 7.2 Geolocalização Local-First e Endereço Completo Editável
- **Tratamento Seguro da Geocoding API (`src/lib/googleMapsConfig.ts`, `src/lib/geoService.ts`, `src/hooks/useGeolocation.ts`):**
  - Introduzida flag `GOOGLE_GEOCODING_ENABLED` (default `false`) e circuit-breaker em memória contra `REQUEST_DENIED`, eliminando erros de Geocoding API no console.
  - `reverseGeocode(lat, lng)` opera em cascata local-first: **Cache local** $\rightarrow$ **`ceps_ubatuba` mais próximo** $\rightarrow$ **OpenStreetMap Nominatim** (`zoom=18&addressdetails=1&accept-language=pt-BR`, retornando logradouro, número aproximado e bairro em Ubatuba - SP) $\rightarrow$ Google Geocoder (apenas se explicitamente ativado) $\rightarrow$ fallback estruturado por bairro + coordenadas.
- **Botão Alvo (`target`) Editável em `/app/coco` (`src/pages/CocoPage.tsx`):**
  - Captura GPS de alta precisão (`enableHighAccuracy: true`), resolve o endereço completo via `reverseGeocode` e foca o campo mantendo-o 100% editável para o Tomador ajustar número exato ou ponto de referência.

### 7.3 Manuais Educativos, Colaboradores, Perfis e RBAC do Menu Côco & Cia
- **Manuais Educativos (`/admin/coco/manuais`):** CRUD completo persistido em `public.coco_dicas_materiais` (criar, editar, ativar/inativar, excluir e limpeza de duplicados) protegido por `public.can_manage_coco_manuais()`.
- **Colaboradores (`/admin/coco/colaboradores`):**
  - Formulário simplificado com **Nome Completo** e **Telefone / WhatsApp** com máscara e validação REGEX (`(XX) XXXXX-XXXX`).
  - Vínculo administrativo por **ID / Slug UBT** (`resolver_usuario_por_slug_ubt`), removendo a opção pública de auto-vinculação por placa de caminhão em `CocoOnboardingPage.tsx`.
  - Bloco de **Requerimentos Pendentes** com aprovação/rejeição via `gerenciar_vinculo_colaborador_coco`.
  - **Perfis e RBAC (`AdminLayout.tsx`, `AdminRoute.tsx`, `App.tsx`):**
    - **Superadmin UBT e Alta Gestão (`alta_gestao` / `cocoecia-dirigentes`):** visão completa das 8 rotas do menu **Côco & Cia** (Dashboard, Mapa Operacional, Agenda, Manuais, Captação, Frota, Colaboradores e Configurações).
    - **Colaborador Administrativo (`colaborador_administrativo` / `cocoecia-colaborador`):** acesso restrito exclusivamente às 5 páginas operacionais (**Mapa**, **Agenda**, **Manuais**, **Colaboradores** e **Frota**).
    - **Prestador (`prestador`):** **sem acesso** ao painel `/admin/coco/*`; mantém seu acesso normal de `tomador` no app e opera rotas/coletas exclusivamente em `/app/prestador/coco/online`.
    - Removido papel `"tomador"` das rotas administrativas `/admin/coco/*` e restringido o atalho **Côco & Cia** em `/app/prestador/home` apenas a colaboradores ativos em `public.coco_colaboradores`.

### 7.4 Reestruturação de Frota (`/admin/coco/frota`)
- Removida completamente a chave PIX do caminhão em `/admin/coco/frota`, `CocoOnlinePage.tsx` e `ConfigCocoPage.tsx`.
- Implementado componente **`DualListboxColaboradores.tsx`** (duas colunas responsivas: *Disponíveis* com busca rápida e *Vinculados ao Caminhão* com remoção rápida), persistindo `colaboradores_ids` em `public.coco_caminhoes`.
- Adicionada ordenação sequencial de **Rotas Bairro a Bairro** (`1º → 2º → ...` com controles subir/descer) e horários de **Saída** (`hora_saida`) e **Expectativa de Retorno** (`expectativa_retorno`).

### 7.5 Operação em Campo, Confirmação ao Tomador, Visual Gamer/Bets e Slug Editável
- **Operação em `/app/prestador/coco/online` (`CocoOnlinePage.tsx`):**
  - Corrigida importação de `useSimpleToast`.
  - Colaboradores vinculados via `colaboradores_ids` ou `prestador_id` visualizam a rota ordenada, horários de saída/retorno e pontos pendentes ordenados conforme a sequência de bairros, podendo clicar em **OK / Confirmar Coleta** em cada endereço (`confirmar_coleta_ponto_coco`).
- **Confirmação ao Tomador em `/app/coco` (`CocoPage.tsx`):**
  - Ao confirmar a coleta, `public.coco_pontos` é atualizado (`status = 'coletado'`, `coletado_at`, `coletado_por`, `coletado_por_nome`) e uma notificação é gravada em `public.in_app_notifications` para o `tomador_id`.
  - A aba **Acompanhar** e o listener realtime exibem banner verde neon confirmando que o pacote foi recolhido no endereço informado.
- **Identidade Visual Gamer / Bets:**
  - Aplicada em `/app/coco`, `/app/prestador/coco/online` e `/app/prestador/coco/onboarding`: fundo dark profundo (`#0B0F14` / `#111827`), bordas neon esmeralda (`rgba(16,185,129,0.35)`), badges e tabs em `uppercase` com `tracking-wider` e alto contraste.
- **ID / Slug UBT Genérico e Editável (`/app/config/perfil` — `ConfigPerfilPage.tsx`):**
  - Card institucional neutro **`SEU ID / SLUG NA PLATAFORMA UBT`** (sem menções à Côco & Cia), com botões **Copiar** e **Editar** (sanitização automática, validação de formato e unicidade via `atualizar_meu_slug_ubt`).

### 7.6 Baseline de Produção (`v1.4.0-coco-cia-prod`)
- **Type-check:** `npx tsc --noEmit` $\rightarrow$ `0` erros.
- **Testes:** `npm test -- --run` $\rightarrow$ `21/21` arquivos, `241/241` testes PASS.
- **Build:** `npm run build` $\rightarrow$ sucesso.
- **Tag de Release:** `v1.4.0-coco-cia-prod` publicada em `origin/prod`.


---

## 8. Pagamentos do Módulo Mototaxistas (PIX Presencial no Motorista, Wallet de Cartões, Repasse de Taxas e Webhook Mercado Pago — `v1.5.0-mototaxi-pagamentos-prod`)

> **Status:** HOMOLOGADO E PROMOVIDO PARA PRODUÇÃO  
> **Tag de Release:** `v1.5.0-mototaxi-pagamentos-prod`  
> **Ambientes:** Produção ([ubtservicos.vercel.app](https://ubtservicos.vercel.app) / `bfqidoduceusbqlnrsol`) e Homologação ([ubt-homologacao.vercel.app](https://ubt-homologacao.vercel.app) / `xqujubbqcfqxkfczbidq`)  
> **Data de Promoção:** 24 de Novembro de 2026  

### 8.1 Migração Idempotente Aplicada (Homologação & Produção — Apenas DDL/RLS/Taxas Padrão)

| Arquivo de Migração | Responsabilidade Principal |
| :--- | :--- |
| `20261124120000_mototaxi_payments_wallet_fees_rls.sql` | Registra `taxa_pix` (`0.99%`) e `taxa_cartao` (`4.98%`) via `ON CONFLICT DO NOTHING` em `public.system_settings`; adiciona colunas `base_amount`, `payment_method_fee_pct`, `payment_method_fee_amount` e `payment_method` em `public.pagamentos_split`; cria `public.mp_customer_wallets` com RLS restrita ao dono (`auth.uid() = user_id`) e `service_role`; endurece RLS de `public.mototaxi_corridas` e `public.pagamentos_split` e executa `NOTIFY pgrst, 'reload schema'` / `'reload config'`. |

### 8.2 Cálculo Canônico, Transparência de Taxas ao Tomador e Split Mercado Pago
- **Taxas dinâmicas (`system_settings` + `FinancialFeeService.ts` + `payment-gateway/index.ts`):**
  - `taxa_pix` (`0,99%`) e `taxa_cartao` (`4,98%`) são lidas dinamicamente de `public.system_settings` com normalização segura (sem multiplicar percentuais `< 1%` como `0.99` por `100`).
  - Na tela de pagamento do Passageiro (`MototaxiTomador.tsx` / `CompletedScreen`), são exibidos de forma explícita: **Valor base da corrida**, **Taxa do meio de pagamento arcada pelo Tomador** (comparando PIX vs. Cartão já nos botões de escolha) e **Total a pagar** (`base + taxa`).
  - No servidor (`supabase/functions/payment-gateway/index.ts`), o valor canônico da corrida é sempre obtido de `public.mototaxi_corridas` (`final_price ?? estimated_price`). O split de 7 vias incide sobre `base_amount`, preservando integralmente **90% líquidos da tarifa base ao Mototaxista** (`prestador_pct`), enquanto `transaction_amount` enviado ao Mercado Pago inclui a taxa do meio de pagamento e `application_fee` (no modo `seller_oauth_split`) equivale a `total_amount - prestador_amount` (cota de 10% do ecossistema + cobertura da taxa do gateway).
  - O detalhamento financeiro completo é persistido em `public.pagamentos_split` (`base_amount`, `payment_method_fee_pct`, `payment_method_fee_amount`, `payment_method`, `total_amount`, `provider_amount`, `application_fee_amount`).

### 8.3 PIX Presencial Automático no Motorista, `notification_url` e `payment-webhook`
- **Geração automática e idempotência por tentativa (`PrestadorMototaxiActive.tsx`):**
  - Ao concluir a corrida (`status = 'completed'`) e o Passageiro selecionar **PIX**, a tela do Motorista dispara automaticamente `create_mototaxi_pix_charge` e exibe em destaque o **QR Code PIX** (PNG base64 do Mercado Pago com fallback SVG), o código Copia e Cola e o valor total com taxa PIX.
  - Se já existir cobrança PIX pendente e não expirada em `mototaxi_corridas`, ela é reaproveitada; em novas tentativas ou após expiração, um novo `payment_attempt_id` (`crypto.randomUUID()`) é gerado, eliminando colisões de idempotência do antigo `ride.id` fixo.
  - Removidos o botão de baixa manual no cliente (`UPDATE status = 'paid'`) e o código morto de pagamento em dinheiro (`cash`).
- **Webhook real e sincronização do Tomador (`payment-gateway`, `payment-webhook`, `MototaxiTomador.tsx`):**
  - `payment-gateway` envia explicitamente `notification_url` (`MP_WEBHOOK_URL` ou `${supabaseUrl}/functions/v1/payment-webhook`) no payload `POST /v1/payments`.
  - `payment-webhook` (deployado com `--no-verify-jwt`, autenticado por HMAC-SHA256 `x-signature` + verificação server-side na API do MP) atualiza `pagamentos_split` (`status = 'approved'`, `gateway_status = 'approved'`, `gateway_status_detail`) e `mototaxi_corridas` (`status = 'paid'`, `pix_charge_status = 'approved'`, preservando `final_price` com a tarifa base `base_amount`).
  - `MototaxiTomador.tsx` trata `status === 'paid'` tanto via Realtime quanto via polling, encerra o polling ao entrar em `rating` e recupera automaticamente corrida ativa ou concluída pendente de pagamento caso a página seja recarregada.

### 8.4 Carteira de Cartões Salvos (Wallet) e Blindagem do `CheckoutUniversal.tsx`
- **API oficial de Clientes e Cartões do Mercado Pago (`/v1/customers` e `/v1/customers/{customer_id}/cards`):**
  - `public.mp_customer_wallets` vincula `(user_id, environment, collector_scope)` ao `mp_customer_id`, suportando tanto a rota `seller_oauth_split` quanto `platform_fallback`.
  - Novas actions autenticadas em `payment-gateway`: `list_saved_cards`, `save_card`, `delete_saved_card`, além de suporte em `create_payment_intent` para pagamento com cartão salvo (`saved_card_id` + `payer.type = "customer"`) e salvamento não-bloqueante de novo cartão após aprovação (`save_card: true` + `save_card_token` separado).
- **Blindagem e UX em `CheckoutUniversal.tsx`:**
  - Eliminado o crash síncrono no render quando `VITE_MP_ENVIRONMENT` não está presente no bundle (resolução segura via `get_checkout_config` e fallback por hostname); em Sandbox, aceita credenciais `APP_USR-` e `TEST-` sem falso bloqueio de `live_mode` (mantendo fail-closed em Produção).
  - Permite alternar entre **Carteira (cartões salvos)** — selecionando cartão salvo e informando apenas o CVV para tokenização via SDK MP (`createCardToken({ cardId, securityCode })`) — e **Novo cartão** (PCI Fields com checkbox para salvar na carteira).
  - Só avança `onSuccess` quando `status === 'approved'`, trata `in_process`/`pending` como aguardando confirmação assíncrona do webhook e traduz recusas (`status_detail`) do Mercado Pago.

### 8.5 Endurecimento de RLS e Isolamento de Produção (`bfqidoduceusbqlnrsol`)
- **`public.mototaxi_corridas`:** removidas policies permissivas abertas ao público/anônimos; `UPDATE` autenticado exige participação na corrida e `WITH CHECK (... AND status <> 'paid')`, mantendo promoção para `'paid'` exclusiva de `service_role` (Edge Functions).
- **`public.pagamentos_split`:** removida a policy de `INSERT` aberto para `authenticated` (escrita restrita a `service_role`).
- **`public.mp_customer_wallets`:** `SELECT` restrito ao próprio `auth.uid() = user_id` e escrita exclusiva de `service_role`.
- **Isolamento de ambientes:** Produção (`bfqidoduceusbqlnrsol` / `ubtservicos.vercel.app`) mantém `MP_ENVIRONMENT=production` e credenciais reais exclusivas, sem qualquer secret ou dado de Sandbox/Homologação (`xqujubbqcfqxkfczbidq`).
- **Edge Functions em Produção:** `payment-gateway` (`v10`, `ACTIVE`, `verify_jwt: true`) e `payment-webhook` (`v5`, `ACTIVE`, `verify_jwt: false`).
- **Validação & Release (`v1.5.0-mototaxi-pagamentos-prod`):** `npx tsc --noEmit` (`0` erros), `npm test -- --run` (`21/21` arquivos, `241/241` testes PASS) e `npm run build` OK.


---

## 9. Reestruturação Cadastral de Clientes e Entidades (PJ) no Superadmin, Bloqueio, Exclusão com Senha e Histórico Auditável (`v1.6.0-admin-clientes-entidades-prod`)

> **Status:** HOMOLOGADO E PROMOVIDO PARA PRODUÇÃO  
> **Tag de Release:** `v1.6.0-admin-clientes-entidades-prod`  
> **Ambientes:** Produção ([ubtservicos.vercel.app](https://ubtservicos.vercel.app) / `bfqidoduceusbqlnrsol`) e Homologação ([ubt-homologacao.vercel.app](https://ubt-homologacao.vercel.app) / `xqujubbqcfqxkfczbidq`)  
> **Data de Promoção:** 24 de Novembro de 2026  

### 9.1 Migração Idempotente e Edge Function de Exclusão Segura (Homologação & Produção)

| Artefato | Responsabilidade Principal |
| :--- | :--- |
| `20261124140000_admin_clientes_bloqueio_e_auditoria.sql` | Adiciona colunas de controle de bloqueio em `public.usuarios` (`is_blocked`, `blocked_until`, `block_duration_label`, `blocked_reason`, `blocked_by`, `blocked_at`), índice parcial `idx_usuarios_is_blocked`, cria a RPC `SECURITY DEFINER` `public.admin_bloquear_desbloquear_cliente(p_user_id, p_action, p_duration, p_reason)` com gravação automática em `public.admin_audit_logs`, concede `EXECUTE` a `authenticated` e executa reload de schema/config no PostgREST. |
| `supabase/functions/admin-delete-client/index.ts` | Edge Function (`verify_jwt: true`) que autentica o chamador, confirma permissão de `admin`/`super_admin`, valida a senha atual do Superadmin via Supabase Auth (`signInWithPassword` com `SUPABASE_ANON_KEY`), grava trilha completa de auditoria em `public.admin_audit_logs` e remove definitivamente o cadastro (`public.usuarios`, `public.profiles` e `auth.users` via `service_role`), impedindo autoexclusão administrativa. |

### 9.2 Listagens 100% Cadastrais, Paleta Preto & Cinza, Ordenação (`Order by`) e Congelamento Horizontal (`sticky`)
- **Remoção de dados financeiros:** as telas `/admin/clientes` (`AdminClientesPage.tsx`), `/admin/clientes/:id` (`AdminClienteDetailPage.tsx`), `/admin/entidades` (`AdminEntidadesPage.tsx`) e `/admin/entidades/:id` (`AdminEntidadeDetailPage.tsx`) passaram a operar com foco 100% cadastral, sem exibição de saldos, extratos ou valores monetários.
- **Identidade visual neutra preto e cinza:** adotada paleta de alto contraste (`#09090B` / `bg-zinc-950`, `#121215` / `bg-zinc-900`, bordas `border-zinc-800`, textos `text-zinc-100` / `text-zinc-400`), reservando cores de acento exclusivamente para semântica funcional (esmeralda para ativo/sucesso, vermelho para bloqueio/exclusão e âmbar para alertas/incompleto).
- **Ordenação clicável em todos os cabeçalhos (`Order by`):** todos os cabeçalhos de coluna de `/admin/clientes` e `/admin/entidades` alternam ordenação crescente/decrescente com indicador visual (`ArrowUpDown`, `ArrowUp`, `ArrowDown`).
- **Congelamento horizontal (`sticky`) das duas primeiras colunas:**
  - `/admin/clientes`: **1ª coluna (`Nome`)** fixa em `sticky left-0` (`240px`) e **2ª coluna (`Slug`)** fixa em `sticky left-[240px]` (`170px`).
  - `/admin/entidades`: **1ª coluna (`Entidade / Razão Social`)** fixa em `sticky left-0` (`260px`) e **2ª coluna (`CNPJ`)** fixa em `sticky left-[260px]` (`175px`), seguidas por `Slug`, `Responsável Legal`, `Contato`, `Cadastro`, `Entidade desde`, `Status` e `Ações`.
  - Ambas as tabelas usam `overflow-x-auto`, `border-separate border-spacing-0`, fundos sólidos opacos (`bg-zinc-950` no `<thead>`, `bg-zinc-900` / `group-hover:bg-zinc-800` no `<tbody>`, e tom sólido escuro avermelhado para linhas bloqueadas), `z-30` / `z-20` e divisor direito `border-r border-zinc-800` na 2ª coluna fixa.
- **Filtro de Chave PIX em 3 estados e datas de entrada:**
  - Seletor unificado `Chave PIX: Todos` / `Com chave PIX` / `Sem chave PIX` em ambas as telas.
  - Colunas dedicadas **`Cliente desde`** (`/admin/clientes`) e **`Entidade desde`** (`/admin/entidades`) formatadas em `dd/MM/yyyy` e ordenáveis.

### 9.3 Páginas Cadastrais Dedicadas (`/admin/clientes/:id` e `/admin/entidades/:id`)
- Substituíram os antigos modais de visualização rápida por páginas completas com breadcrumb, ações administrativas no cabeçalho e edição inline assistida.
- **Separação explícita entre `Slug UBT` e `Link de Apadrinhamento`:** cada ficha exibe em blocos independentes o identificador **Slug UBT** (editável inline + cópia rápida) e o **Link de Apadrinhamento / Convite** completo (com botão de cópia dedicado), eliminando ambiguidades operacionais.
- **`/admin/entidades/:id` (`AdminEntidadeDetailPage.tsx`):** organizada em 6 seções cadastrais — *Dados da Pessoa Jurídica* (com Slug e Link de Apadrinhamento separados), *Responsável Legal*, *Contato & Localização*, *Membros / Apadrinhados Vinculados*, *Situação Cadastral PIX & Mercado Pago* (indicadores `Sim`/`Não` + `AdminPixQuickEditor`) e *Status de Acesso / Bloqueio*.

### 9.4 As 5 Ações Administrativas Padronizadas (`AdminClienteActionsModals.tsx`)
1. **Visualizar:** navega diretamente para `/admin/clientes/:id` ou `/admin/entidades/:id`.
2. **Histórico (`ClientHistoryModal`):** consulta `public.admin_audit_logs` do registro e apresenta linha do tempo amigável (cadastro, alterações, bloqueios, desbloqueios e ações administrativas com responsável e data/hora).
3. **Bloquear / Desbloquear (`BlockClientModal`):** acionamento visual com botão em borda avermelhada (`border-red-500 text-red-400`), suportando durações **`24 horas`**, **`1 semana`**, **`1 mês`** e **`Tempo indefinido`** via RPC `admin_bloquear_desbloquear_cliente`, com enforcement ativo de sessão (`AuthContext.tsx` / `ProtectedRoute.tsx`) que desconecta e exibe motivo/prazo ao usuário bloqueado.
4. **WhatsApp (`WhatsAppClientModal`):** oferece **5 templates** prontos (adaptados para PF em Clientes e PJ em Entidades) com preenchimento automático do link dinâmico de atualização cadastral (`${origin}/atualizacao-cadastral?telefone=<digitos>`).
5. **Deletar (`DeleteClientAlertModal`):** exibe *Alert de Prevenção de Erros* com resumo dos dados do alvo (PF ou PJ: Razão Social, CNPJ, E-mail e Slug) e exige confirmação da **senha atual do Superadmin**, validada server-side pela Edge Function `admin-delete-client`.

### 9.5 Isolamento de Produção (`bfqidoduceusbqlnrsol`) e Validação (`v1.6.0-admin-clientes-entidades-prod`)
- **Zero transferência de dados:** aplicação exclusiva de DDL/RPC em `bfqidoduceusbqlnrsol` comprovada por contagem idêntica pré e pós-migração (`public.usuarios`: `12 → 12`, `auth.users`: `10 → 10`, `public.admin_audit_logs`: `11 → 11`, Superadmin intacto).
- **Isolamento de credenciais:** `MP_ENVIRONMENT=production` preservado, nenhum secret de Sandbox/Homologação presente em `bfqidoduceusbqlnrsol`, e `SUPABASE_URL` / `SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY` nativos apontando exclusivamente para `bfqidoduceusbqlnrsol`.
- **Edge Functions em Produção:** `admin-delete-client` (`v1`, `ACTIVE`, `verify_jwt: true`) adicionada sem impacto em `payment-gateway` (`v10`), `payment-webhook` (`v5`) e `checkout` (`v4`).
- **Validação & Release (`v1.6.0-admin-clientes-entidades-prod`):** `npx tsc --noEmit` (`0` erros), `npm test -- --run` (`21/21` arquivos, `241/241` testes PASS) e `npm run build` OK.

### 9.6 Adendo `v1.6.1-atualizacao-cadastral-prod`: Fluxo Unificado de Atualização Cadastral (PF/PJ) e Link nas Fichas Admin
- **Link de Atualização Cadastral nas fichas do Superadmin (`/admin/clientes/:id` e `/admin/entidades/:id`):**
  - Adicionado em `AdminClienteDetailPage.tsx` e `AdminEntidadeDetailPage.tsx`, logo abaixo do bloco **Link de Apadrinhamento**, um bloco dedicado intitulado **Link de Atualização Cadastral** com botão **Copiar Link** (`Copiado!`).
  - Formato dinâmico da URL: `${origin}/atualizacao-cadastral?telefone=<digitos>` (com fallback para `?email=<email>` quando não houver telefone cadastrado, ou `/atualizacao-cadastral`).
- **Fluxo unificado de `/atualizacao-cadastral` (`AtualizacaoCadastral.tsx`) + RPC `public.resolve_cadastral_login_email`:**
  - Migração idempotente `20261124160000_resolve_cadastral_login_email_rpc.sql` aplicada em Homologação e Produção (`bfqidoduceusbqlnrsol`, zero transferência de dados — `usuarios`: `11 → 11`, `auth.users`: `9 → 9`, `waitlist`: `9 → 9`), criando `public.resolve_cadastral_login_email(p_cnpj, p_telefone)` (`SECURITY DEFINER`, `GRANT EXECUTE TO anon, authenticated`), que retorna estritamente `{ email, tipo_pessoa, has_auth_account }`.
  - Alternância clara na entrada entre **Pessoa Física (E-mail + Senha)** e **Entidade / PJ (CNPJ + Senha)**, com pré-seleção automática para PJ quando `?telefone=` pertence a uma entidade e pré-preenchimento opcional de e-mail sem nunca bloquear usuários fora da `waitlist`.
  - **PF:** autentica diretamente via `signInWithPassword({ email, password })` e carrega/persiste dados diretamente em `public.usuarios` (com `waitlist` apenas como complemento opcional).
  - **PJ:** resolve o e-mail exato do Supabase Auth via `resolve_cadastral_login_email({ p_cnpj })` antes de autenticar; para contas legadas sem senha no Auth (`has_auth_account = false`), orienta e disponibiliza envio de link de definição/redefinição de senha (`resetPasswordForEmail`).
- **Validação & Release (`v1.6.1-atualizacao-cadastral-prod`):** `npx tsc --noEmit` (`0` erros), `npm test -- --run` (`21/21` arquivos, `241/241` testes PASS) e `npm run build` OK.

### 9.7 Adendo `v1.6.2-atualizacao-cadastral-pf-prod`: Diagnóstico PF, Contas Legadas sem Auth, Google OAuth e Vínculo Seguro
- **Extensão da RPC `public.resolve_cadastral_login_email` + RPCs de vínculo seguro (`20261124170000_extend_cadastral_login_and_legacy_link.sql`):**
  - Adicionado parâmetro opcional `p_email text DEFAULT NULL` (mantendo retrocompatibilidade com `p_cnpj` e `p_telefone`) e novos campos de diagnóstico `{ has_password, auth_provider, has_legacy_profile }`.
  - Criadas as RPCs `SECURITY DEFINER` `public.get_my_cadastral_profile()` e `public.save_my_cadastral_profile(p_data jsonb)` (`GRANT EXECUTE TO authenticated`) para localizar e atualizar o cadastro existente em `public.usuarios` por `auth.uid()` ou e-mail autenticado (`auth.jwt() ->> 'email'`), garantindo vínculo seguro de contas legadas sem jamais duplicar registros em `public.usuarios`.
- **Melhoria do fluxo PF em `/atualizacao-cadastral` (`AtualizacaoCadastral.tsx`):**
  - Pré-verifica o estado da conta (na carga por `?telefone=`/`?email=` e na submissão do login PF) antes de disparar `signInWithPassword`.
  - Para contas criadas via **Google OAuth** ou sem senha definida (`has_auth_account = true, has_password = false`), exibe orientação clara com botão de envio de link de criação de senha (`resetPasswordForEmail`) e opção **Entrar com Google**.
  - Para cadastros legados presentes em `public.usuarios` sem linha em `auth.users` (`has_auth_account = false, has_legacy_profile = true`), aciona `signInWithOtp` (`shouldCreateUser: true`) ou **Entrar com Google** para criar/vincular a identidade no Auth e carregar/atualizar o perfil legado sem duplicação.
- **Validação & Release (`v1.6.2-atualizacao-cadastral-pf-prod`):** migração aplicada de forma idempotente em Homologação e Produção (`bfqidoduceusbqlnrsol`, zero alteração de dados de usuários), `npx tsc --noEmit` (`0` erros), `npm test -- --run` (`21/21` arquivos, `241/241` testes PASS) e `npm run build` OK.
- **Hotfix `v1.6.3-atualizacao-cadastral-fix-wizard`:** restaurado o import `Search` de `lucide-react` em `src/pages/AtualizacaoCadastral.tsx` (eliminando `ReferenceError: Search is not defined` nos campos de busca das etapas internas do wizard), auditados todos os demais ícones/componentes JSX do arquivo e preservados os parâmetros (`email`/`telefone`) no `redirectTo` do login via Google OAuth (`${window.location.origin}/atualizacao-cadastral`).


---

## 10. Unificação de `/sou-fundador`, Persistência da Chave PIX, Adequação LGPD (`?id=<uuid>`) e Login Unificado (`v1.7.0-fundador-unificado-lgpd-prod`)

> **Status:** HOMOLOGADO E PROMOVIDO PARA PRODUÇÃO  
> **Tag de Release:** `v1.7.0-fundador-unificado-lgpd-prod`  
> **Ambientes:** Produção ([ubtservicos.vercel.app](https://ubtservicos.vercel.app) / `bfqidoduceusbqlnrsol`) e Homologação ([ubt-homologacao.vercel.app](https://ubt-homologacao.vercel.app) / `xqujubbqcfqxkfczbidq`)  
> **Data de Promoção:** 24 de Novembro de 2026  

### 10.1 Migrações Idempotentes Aplicadas (Homologação & Produção — Apenas DDL/RPC)

| Arquivo de Migração | Responsabilidade Principal |
| :--- | :--- |
| `20261124180000_fundador_unificacao_pix_slug_e_waitlist.sql` | Adiciona a coluna booleana `cadastro_completo` em `public.usuarios` (com backfill seguro de `metadata->>'cadastro_completo'`); cria `public.generate_unique_referral_slug(...)`; atualiza `public.save_my_cadastral_profile(p_data)` (persistência explícita de `chave_pix`, `tipo_chave_pix`, `cadastro_completo = true`, slug único e sincronização com `public.profiles`) e `public.get_my_cadastral_profile()` (fonte única em `public.usuarios`); cria `public.update_my_referral_slug(p_slug)` com validação de formato/unicidade; adiciona `p_cpf` em `resolve_cadastral_login_email`; e atualiza a trigger `sync_waitlist_to_usuarios()` para garantir `referral_code` único e `tipo_pessoa` consistente na aprovação da Waitlist. |
| `20261124190000_lgpd_cadastral_link_uuid_rpc.sql` | Adiciona `p_user_id uuid DEFAULT NULL` em `public.resolve_cadastral_login_email` retornando **estritamente** metadados não-sensíveis (`email = NULL`, `tipo_pessoa`, `has_auth_account`, `has_password`, `auth_provider`, `has_legacy_profile`) quando chamada apenas por UUID (zero vazamento de PII pré-login); cria `public.verify_my_cadastral_link_owner(p_target_user_id uuid)` (`SECURITY DEFINER`, `GRANT EXECUTE TO authenticated`) para bloqueio de acesso cruzado pós-login. |

### 10.2 Unificação de `/sou-fundador` (Identidade Dark Gamer / Bets)
- **Roteamento consolidado (`App.tsx`):** `/sou-fundador` passa a ser a página única oficial do Fundador/Membro; acessos legados a `/app/indicacao` e `/indicacao` redirecionam diretamente via `<Navigate to="/sou-fundador" replace />`.
- **Estrutura de 5 blocos exatos (`SouFundadorPage.tsx`):**
  1. **Boas-vindas personalizadas** com **Nome** real (ou **Razão Social** se PJ), badge `Membro Fundador`, indicador da conta autenticada (com badge `Admin` quando aplicável) e botão **Sair** (validação server-side via `supabase.auth.getUser()`, zero bypass por `localStorage`).
  2. **Botão condicional de Atualização Cadastral** (*"Completar Atualização Cadastral"* → `/atualizacao-cadastral` com `state: { fromSouFundador: true }`), exibido **apenas** quando `cadastro_completo === false`.
  3. **Breve explicação sobre o Apadrinhamento** (card enxuto sem percentuais ou dados financeiros).
  4. **Customizador de Slug (`@slug`)** com sanitização em tempo real, preview de `${origin}/cadastro?ref=<slug>` e salvamento via `update_my_referral_slug`.
  5. **Compartilhamento via WhatsApp** em verde esmeralda neon (`#00E676` / `#10B981` com texto `text-zinc-950`) + botão secundário **Copiar Link** (`Copiado!`).
- **Remoções definitivas:** eliminados todos os blocos financeiros (`0,5%`, ganhos, saldos liberados/contingenciados), lista de apadrinhados, card escuro de PIX pendente e fallbacks artificiais (`"Olá, Membro!"` / `membro-722`).

### 10.3 Persistência Definitiva da Chave PIX e Garantia de Slug na Waitlist
- `AtualizacaoCadastral.tsx` valida e envia explicitamente `chave_pix`, `tipo_chave_pix`, `cadastro_completo = true` e `referral_code` para `save_my_cadastral_profile`, atualiza o estado local com o registro canônico retornado e redireciona de forma limpa para `/sou-fundador` (sem query strings poluídas).
- Na aprovação de leads via `/admin/waitlist` (`approve_waitlist_leads` → trigger `sync_waitlist_to_usuarios()`), todo cadastro PF ou PJ promovido para `public.usuarios` recebe imediatamente um `referral_code` único válido (`0` usuários sem slug em Homologação e Produção).

### 10.4 Adequação LGPD (`?id=<uuid>`), Gate Obrigatório de Login + Senha e Validação de Titularidade
- **Zero PII nas URLs:** todos os geradores de link de Atualização Cadastral (`AdminClienteDetailPage.tsx`, `AdminEntidadeDetailPage.tsx` e template de WhatsApp **"1. Completar o cadastro"** em `AdminClienteActionsModals.tsx`) foram padronizados para `${origin}/atualizacao-cadastral?id=<uuid>`.
- **Gate obrigatório de Login + Senha (`AtualizacaoCadastral.tsx`):** ao abrir `/atualizacao-cadastral?id=<uuid>` ou `/atualizacao-cadastral`, a tela exige sempre autenticação (**E-mail, CPF ou Telefone + Senha** para PF; **CNPJ + Senha** para Entidade/PJ) com campos limpos (zero pré-preenchimento de PII e zero reaproveitamento de sessão antiga do navegador), abrindo exceção exclusivamente para retorno de callback Auth (`recovery` / `magiclink` / OAuth) ou clique interno autenticado em `/sou-fundador` (`fromSouFundador === true`).
- **Bloqueio de acesso cruzado:** após autenticar com `?id=<uuid>`, `verify_my_cadastral_link_owner` confirma no servidor que o usuário autenticado é o titular do link; em caso de divergência, a sessão cruzada é encerrada com erro explícito.

### 10.5 Comprovação de Zero Transferência de Dados e Validação (`v1.7.0-fundador-unificado-lgpd-prod`)
- **Produção (`bfqidoduceusbqlnrsol`):** contagens idênticas antes e depois das migrações (`public.usuarios`: `11 → 11`, `auth.users`: `10 → 10`, `public.waitlist`: `9 → 9`, `usuarios_sem_slug: 0`), mantendo isolamento total de secrets/credenciais.
- **Validação & Release (`v1.7.0-fundador-unificado-lgpd-prod`):** `npx tsc --noEmit` (`0` erros), `npm test -- --run` (`21/21` arquivos, `241/241` testes PASS) e `npm run build` OK.
- **Hotfix `v1.7.1-fix-cpf-input-prod`:** destravados os campos **CPF** (PF) e **CNPJ** (PJ) em `src/pages/AtualizacaoCadastral.tsx` quando ainda não preenchidos no banco (`!hasInitialCpf` / `!hasInitialCnpj`), mantendo proteção `readOnly` apenas para documentos já salvos (editáveis via *"Editar dados pessoais"*) e garantindo envio explícito de `cpf`/`cnpj` em `save_my_cadastral_profile`.


---

## 11. Tarifas & Preço Dinâmico de Mototaxistas, Regra de Ida e Volta e Redesign Dark Gamer/Bets (`v1.8.0-mototaxi-tarifas-ida-volta-prod`)

> **Status:** HOMOLOGADO E PROMOVIDO PARA PRODUÇÃO  
> **Tag de Release:** `v1.8.0-mototaxi-tarifas-ida-volta-prod`  
> **Ambientes:** Produção ([ubtservicos.vercel.app](https://ubtservicos.vercel.app) / `bfqidoduceusbqlnrsol`) e Homologação ([ubt-homologacao.vercel.app](https://ubt-homologacao.vercel.app) / `xqujubbqcfqxkfczbidq`)  
> **Data de Promoção:** 25 de Novembro de 2026  

### 11.1 Migração Idempotente Aplicada (Homologação & Produção — Apenas DDL/RPC + Seed `'default'`)

| Arquivo de Migração | Responsabilidade Principal |
| :--- | :--- |
| `20261124200000_mototaxi_tarifas_e_preco_dinamico.sql` | Cria a tabela `public.mototaxi_pricing_config` com seed idempotente `'default'` (`taxa_unica = 4.00`, `valor_por_km = 2.50`, `km_gatilho_ida_volta = 8.00`, `fator_demanda = 1.00`, `fator_horario = 1.00`, `fator_clima = 1.00`), habilita RLS (leitura pública para cotação; escrita restrita a admins), cria a RPC `SECURITY DEFINER` `public.admin_update_mototaxi_pricing_config(...)` (`GRANT EXECUTE TO authenticated`) com gravação automática em `public.admin_audit_logs` e executa reload de schema/config no PostgREST. |

### 11.2 Movimentação para Mototaxistas e Redesign Dark Gamer / Bets
- **Menu lateral e roteamento (`AdminLayout.tsx` + `App.tsx`):**
  - Removido **Preço Dinâmico** da seção **Financeiro** e movido como **Tarifas & Preço Dinâmico** dentro de **Mototaxistas** (logo abaixo de `Dashboard`).
  - Rota oficial: `/admin/mototaxistas/preco-dinamico`, mantendo `/admin/preco` com `<Navigate to="/admin/mototaxistas/preco-dinamico" replace />`.
- **Redesign Dark Gamer / Bets (`AdminPrecoPage.tsx`):**
  - Eliminados 100% dos cards brancos (`#fff`); adotados fundo `#09090B`, cards `#121215` / `bg-zinc-950` com `border-zinc-800`, textos `text-zinc-50` / `text-zinc-300` e destaques/CTA em **verde esmeralda neon** (`#00E676` / `#10B981`).
  - Organizada em: **Fórmula Canônica ao Vivo**, **Bloco 1 (Taxa Única R$, Valor/km R$ e Gatilho de Ida e Volta km)**, **Bloco 2 (Multiplicadores Demanda, Horário e Clima)**, **Bloco 3 (Simulador Interativo em Tempo Real com slider `1–30 km`, atalhos rápidos e badge `SOMENTE IDA` vs. `IDA E VOLTA ATIVADA`)** e CTA **Salvar Configuração de Tarifas**.

### 11.3 Fórmula Canônica no Motor de Cotação (`ride.ts` + `MototaxiPricingService.ts` + `MototaxiTomador.tsx`)
- `calculateMototaxiQuote(distanceKm, config)` e `calcPrice(distanceKm, config)` em `src/utils/ride.ts` implementam a fórmula canônica conectada às tarifas reais carregadas via `fetchMototaxiPricingConfig()` (`src/services/MototaxiPricingService.ts`):
  - Quando `km_gatilho_ida_volta > 0` e `distancia_km >= km_gatilho_ida_volta`, o sistema dobra automaticamente a distância cobrada (`km_cobrados = distancia_km * 2`) para cobrir o retorno vazio do mototaxista; caso contrário, `km_cobrados = distancia_km`.
  - `preco_base = taxa_unica + (valor_por_km * km_cobrados)`
  - `preco_final = preco_base * fator_demanda * fator_horario * fator_clima`
  - `repasse_mototaxista = preco_final * 0.90` (90% líquidos garantidos ao mototaxista) e `taxa_plataforma = preco_final * 0.10`.
- Cobertura de testes ampliada em `src/test/MototaxiJourney.test.ts` (3 novos testes cobrindo Ida e Volta `2× km`, multiplicadores dinâmicos e desativação com gatilho `0`).

### 11.4 Comprovação de Zero Transferência de Dados e Validação (`v1.8.0-mototaxi-tarifas-ida-volta-prod`)
- **Produção (`bfqidoduceusbqlnrsol`):** contagens preservadas integralmente antes e depois da migração (`public.usuarios`: `13 → 13`, `auth.users`: `10 → 10`, `public.waitlist`: `9 → 9`, `public.admin_audit_logs`: `13 → 13`), configuração `'default'` criada e isolamento total de credenciais mantido.
- **Validação & Release (`v1.8.0-mototaxi-tarifas-ida-volta-prod`):** `npx tsc --noEmit` (`0` erros), `npm test -- --run` (`21/21` arquivos, `244/244` testes PASS) e `npm run build` OK.
- **Adendo `v1.8.1-pix-chave-aleatoria-prod` (Liberação de Chave PIX Aleatória / EVP em Configuração → Financeiro):**
  - **Banco de Dados (Homologação `xqujubbqcfqxkfczbidq` e Produção `bfqidoduceusbqlnrsol`):** auditoria confirmou ausência de constraints `CHECK`/`ENUM` bloqueando `tipo_chave_pix = 'aleatoria'` em `public.usuarios`, `public.profiles` e `public.waitlist`. Aplicada a migração idempotente `20261125100000_allow_pix_chave_aleatoria.sql` em ambos os bancos atualizando a RPC `public.salvar_chave_pix_usuario` (normalizando aliases `evp`, `random`, `chave_aleatoria`, `aleatória` → `'aleatoria'`, validando contra `('cpf','cnpj','email','telefone','aleatoria')`, espelhando em `waitlist` e `profiles.pix_key` e recarregando o PostgREST).
  - **Teste Transacional Seguro (`BEGIN; ... ROLLBACK;`):** comprovada escrita e releitura de `tipo_chave_pix = 'aleatoria'` (`550e8400-e29b-41d4-a716-446655440000`) em ambos os bancos com `0` registros residuais alterados e zero transferência de dados/credenciais.
  - **Front-End & Testes:** liberada a opção **Chave Aleatória (EVP)** (`aleatoria`) e **CNPJ** em `ConfigFinanceiroPage.tsx` (modal *Nova Chave PIX* em identidade Dark Gamer/Bets `#09090B`/`#121215`/`#00E676`, recarga limpa via `get_my_cadastral_profile()` e validação estrita por tipo); `isValidEVP` (`src/utils/masks.ts`) atualizado para aceitar UUID de 36 caracteres com hífens e chave hexadecimal de 32 caracteres sem hífens, integrado também a `AtualizacaoCadastral.tsx` e coberto em `src/test/pixValidation.test.ts`.
  - **Validação & Release (`v1.8.1-pix-chave-aleatoria-prod`):** `npx tsc --noEmit` (`0` erros), `npm test -- --run` (`21/21` arquivos, `244/244` testes PASS) e `npm run build` OK.
- **Adendo `v1.8.2-fix-mototaxi-kyc-prod` (Correção Definitiva de Submissão de Cadastro/KYC de Mototaxista + Suporte a Contas Legadas):**
  - **Causa Raiz Identificada:** (1) `public.prestador_mototaxi` não possuía constraint `UNIQUE (user_id)`, fazendo o `upsert(..., { onConflict: "user_id" })` falhar com erro `42P10`; (2) contas legadas com `auth.users.id ≠ public.usuarios.id` falhavam na FK `prestador_mototaxi_user_id_fkey` (`REFERENCES usuarios(id)`) ou na RLS `user_id = auth.uid()`; (3) em `PrestadorMototaxiOnboarding.tsx`, o botão **"Salvar Configurações"** ficava `disabled` silenciosamente quando campos de outras abas estavam pendentes, e o `catch` engolia erros redirecionando para `/kyc-pending`.
  - **Migração Idempotente Aplicada em Homologação (`xqujubbqcfqxkfczbidq`) e Produção (`bfqidoduceusbqlnrsol`):** `20261125120000_fix_mototaxi_kyc_submission.sql` adicionou `brand_model` e `UNIQUE (user_id)` em `public.prestador_mototaxi`, criou `public.is_current_usuario(uuid)` atualizando as políticas RLS de `prestador_mototaxi` e `mototaxi_sessoes` para contas legadas, e criou as RPCs `SECURITY DEFINER` `public.get_my_mototaxi_profile()` e `public.submit_mototaxi_kyc(...)` (`GRANT EXECUTE TO authenticated`) com reload do PostgREST.
  - **Front-End (`PrestadorMototaxiOnboarding.tsx`, `useCurrentUser.ts`, `AdminKycListPage.tsx`):** eliminadas falhas silenciosas em **"Salvar Configurações"** (estado `Salvando...`, validação explícita redirecionando para a aba faltante, exibição de erro real de RPC/banco, confirmação e retorno automático para a aba **Status KYC**); `useCurrentUser.ts` atualizado para resolver perfil/KYC via `get_my_mototaxi_profile()` (garantindo operação de contas legadas também em `/app/prestador/mototaxi/online`); `/admin/kyc-pendentes` exibindo e-mail/telefone diretamente de `public.usuarios`.
  - **Liberação Pontual em Produção (`bfqidoduceusbqlnrsol`):** exclusivamente `fepasantander@gmail.com` (`usuarios.id = 72dfbb97-1933-4406-b6cd-755746bec68d`) habilitado como Mototaxista aprovado/ativo (`role = 'prestador'`, `kyc_status = 'approved'`, `modalidade = 'carona_entrega'`) para teste de corrida, preservando integralmente os demais registros (`total_usuarios = 13`, `total_prestador_mototaxi = 1`).
  - **Validação & Release (`v1.8.2-fix-mototaxi-kyc-prod`):** `npx tsc --noEmit` (`0` erros), `npm test -- --run` (`21/21` arquivos, `244/244` testes PASS) e `npm run build` OK.
- **Adendo `v1.8.3-fix-mototaxi-autocomplete-e2e-prod` (Autocomplete de Endereços Ubatuba no Tomador, Auditoria E2E do Prestador e Validação Pagamento/Split 90%/10%):**
  - **Causa Raiz do Autocomplete (`geoService.ts` + `MototaxiTomador.tsx`):** `searchAddressesWithSessionToken` dependia exclusivamente do Google Places API (New) sem fallback gratuito, retornando lista vazia (`[]`) quando a chave/API do Google não estava habilitada ou restringida em Produção; além disso, o campo **"De onde?"** não possuía autocomplete e **"Confirmar pedido"** ficava desabilitado sem geocodificação automática para endereços digitados manualmente.
  - **Autocomplete Resiliente & Rota Viária (`src/lib/geoService.ts` + `src/pages/MototaxiTomador.tsx`):** adicionados fallbacks gratuitos em cascata com foco geográfico em Ubatuba-SP (**Photon Komoot** → **Nominatim/OSM** → `ceps_ubatuba` → bairros locais), cálculo de rota viária real via **OSRM** com fallback **Haversine × 1,3**, autocomplete em tempo real em **"De onde?"** e **"Para onde?"** (dropdown Dark Gamer/Bets `#121215` `z-50` sem recorte), badge **Ida e Volta (2× km)** conectado a `calculateMototaxiQuote` e geocodificação automática ao tocar em **"Confirmar pedido"**.
  - **Auditoria & Blindagem do Prestador (`src/pages/PrestadorMototaxiOnline.tsx`):** adicionada verificação explícita de erro no toggle **Online/Offline** (`mototaxi_sessoes` upsert com fallback Ubatuba) e troca de modalidade, **polling de segurança a cada 4s** complementar ao Supabase Realtime para recebimento de chamados em redes 4G/5G, aceite atômico (`status IN ('searching',...) AND prestador_id IS NULL`) sem race condition e alinhamento do repasse exibido/rendimento do dia para **90% líquidos** (`status IN ('completed','paid')`).
  - **Banco de Dados & Financeiro (Homologação `xqujubbqcfqxkfczbidq` & Produção `bfqidoduceusbqlnrsol`):** aplicada a migração idempotente `20261125140000_fix_mototaxi_corridas_rls_and_realtime.sql` atualizando as políticas RLS de `public.mototaxi_corridas` com `public.is_current_usuario(...)` (suporte integral a contas legadas) e publicando `public.mototaxi_sessoes` no `supabase_realtime`. Auditoria financeira confirmou `split_config` em Produção configurado em **90% prestador / 10% plataforma** (7,5% UBT + 1% padrinhos + 0,5% comunidade + 1% prêmios), `payments`/`payment_splits`/`pagamentos_split` íntegros e `payment-gateway` recebendo `precoFinal` canônico + taxa de meio de pagamento arcada pelo Tomador.
  - **Validação & Release (`v1.8.3-fix-mototaxi-autocomplete-e2e-prod`):** `npx tsc --noEmit` (`0` erros), `npm test -- --run` (`21/21` arquivos, `244/244` testes PASS) e `npm run build` OK.
- **Adendo `v1.8.4-fix-pix-split-100pct-prod` (Hotfix Crítico — Arredondamento de Split em Centavos Inteiros para Valores Baixos como `R$ 1,35` / `R$ 1,36`):**
  - **Causa Raiz:** `public.split_config` já totalizava exatamente `100,0%` (`90%` prestador + `7,5%` UBT + `0,5%` padrinho prestador + `0,5%` padrinho tomador + `0,5%` comunidade + `0,5%` prêmio trabalhador + `0,5%` prêmio consumidor). Porém, em `calculateSplitAmounts` (`supabase/functions/payment-gateway/index.ts`), o arredondamento individual de cada bucket para `baseAmount = R$ 1,35` (corrida com total PIX `R$ 1,36`) arredondava os 4 buckets de `0,5%` (`0,00675 → R$ 0,01`) e o prestador (`1,215 → R$ 1,22`), somando `R$ 1,36` antes do bucket residual (`padrinhoTomadorAmount = 1,35 - 1,36 = -0,01 < 0`) e disparando `"A configuração de split ultrapassa 100%."`.
  - **Correção Aplicada (`payment-gateway/index.ts` + `src/lib/finance/splitEngine.ts`):** substituído o arredondamento sequencial pelo **Método dos Maiores Restos (Hamilton) em centavos inteiros** com tolerância de ponto flutuante (`Math.round(totalPct * 100) > 10000`), garantindo soma exata ao centavo (`Σ buckets === baseAmount`) e zero buckets negativos em qualquer valor (inclusive `R$ 0,50`, `R$ 1,00`, `R$ 1,35` e `R$ 1,36`).
  - **Deploy & Testes:** Edge Function `payment-gateway` reimplantada em **Produção (`bfqidoduceusbqlnrsol`)** e **Homologação (`xqujubbqcfqxkfczbidq`)** sem alterar a corrida em andamento; adicionados 4 testes de regressão em `src/test/finance/splitEngine.test.ts` (`R$ 1,35`, `R$ 1,36`, `R$ 1,00`, `R$ 0,50`).
  - **Validação & Release (`v1.8.4-fix-pix-split-100pct-prod`):** `npx tsc --noEmit` (`0` erros), `npm test -- --run` (`21/21` arquivos, `248/248` testes PASS) e `npm run build` OK.
- **Adendo `v1.8.5-fix-mp-pix-e2e-prod` (Credenciais MP Produção, Chave PIX UBT, Correções E2E PIX/Webhook e Alinhamento de Centavos):**
  - **Credenciais & Isolamento:** credenciais oficiais de Produção do Mercado Pago (conta `3593998633` / `ubt.servicos@gmail.com` / `MLB`) injetadas exclusivamente nos Supabase Secrets de Produção (`bfqidoduceusbqlnrsol`: `MP_ACCESS_TOKEN_PRODUCTION`, `MP_ACCESS_TOKEN`, `MERCADOPAGO_ACCESS_TOKEN`, `MP_PUBLIC_KEY`, `MERCADOPAGO_CLIENT_ID`/`MP_CLIENT_ID`, `MERCADOPAGO_CLIENT_SECRET`/`MP_CLIENT_SECRET`, `MP_ENVIRONMENT=production`, `MP_WEBHOOK_URL` e `UBT_PIX_KEY`), mantendo isolamento total de Homologação (`xqujubbqcfqxkfczbidq`).
  - **Chave PIX Oficial da Plataforma UBT:** CNPJ `68.394.558/0001-32` (`tipo = 'cnpj'`) configurado em `public.usuarios` (`ubt.servicos@gmail.com`) e `public.system_settings` (`ubt_pix_key` / `ubt_pix_tipo`) em Produção e Homologação, além do secret `UBT_PIX_KEY` em Produção.
  - **Hardening E2E (`payment-gateway/index.ts`, `PrestadorMototaxiActive.tsx`, `MototaxiTomador.tsx`):**
    - Tradução amigável em PT-BR dos erros do Mercado Pago e eliminação da concatenação `rendernull`.
    - Proteção automática `payer ≠ collector` (fallback `tomador+<id>@ubtservicos.com.br` quando o e-mail do Tomador coincide com o e-mail da conta MP recebedora) e leitura do CPF real de `public.usuarios`.
    - `handleGetCheckoutConfig` retornando `MP_PUBLIC_KEY` da plataforma quando em `platform_fallback`.
    - Nova action `check_mototaxi_pix_status` em `payment-gateway` permitindo verificação ativa no Mercado Pago (botões **"Verificar pagamento agora"** no Prestador e **"Já paguei · Verificar pagamento"** no Tomador) com promoção server-authoritative para `status = 'paid'` caso o webhook atrase.
    - Sincronização de `pix_qr_code_base64` e `pix_copy_paste` no celular do Tomador (Realtime + polling 4s) e alinhamento visual de **"Você recebeu"** em `PrestadorMototaxiActive.tsx` ao valor canônico `split.prestador` (eliminando divergência de 1 centavo).
    - `payment-gateway` e `payment-webhook` implantados com `--no-verify-jwt` em Produção e Homologação; `payouts` auditado confirmando compatibilidade plena com `tipo_chave_pix = 'aleatoria'` (EVP).
  - **Validação & Release (`v1.8.5-fix-mp-pix-e2e-prod`):** `npx tsc --noEmit` (`0` erros), `npm test -- --run` (`21/21` arquivos, `248/248` testes PASS) e `npm run build` OK.
- **Adendo `v1.8.6-fix-mototaxi-accept-sync-prod` (Hotfix Crítico — Tela Preta no Prestador ao Aceitar Corrida + Tomador Preso em "Buscando mototaxista..."):**
  - **Diagnóstico Real em Produção (`bfqidoduceusbqlnrsol`):** (1) em `PrestadorMototaxiActive.tsx`, o hook `verifyPixPaymentNow = useCallback(...)` fora declarado após `if (!ride) return null;`, disparando **React Error #310** (*Rendered more hooks than during the previous render*) no instante em que a corrida carregava — deixando a tela do Prestador completamente preta; (2) no banco, o Prestador aceitou um pedido órfão anterior (`0edd22ee...`, `status = 'accepted'`) enquanto o Tomador criou novo pedido 37s depois (`0eae3ae7...`, `status = 'searching'`), além de `MototaxiTomador.tsx` usar `.single()` em leituras auxiliares e não mapear status intermediários (`arriving`/`en_route`/`arrived`).
  - **Correções Aplicadas:**
    - **Prestador (`PrestadorMototaxiActive.tsx` + `PrestadorMototaxiOnline.tsx` + `MototaxiErrorBoundary.tsx`):** movido `useCallback` acima do early return (zero violação de Hooks), substituído `return null` por tela explícita de loading/erro com **"Tentar novamente"** e **"Voltar para Online"**, suporte à rota `/app/prestador/mototaxi/active/:id` com recuperação automática da corrida ativa no banco, validação estrita de retorno do `UPDATE` atômico antes da navegação e `MototaxiErrorBoundary` (com auto-recuperação de `ChunkLoadError`) envolvendo todas as rotas de Mototáxi em `App.tsx`.
    - **Tomador (`MototaxiTomador.tsx`):** cancelamento automático de pedidos `searching` órfãos do mesmo Tomador ao confirmar novo pedido, polling de segurança de **3s** complementar ao Realtime usando `.maybeSingle()` (tolerante a ausência de sessão GPS ou perfil auxiliar) e mapeamento completo dos status (`accepted`, `arriving`, `en_route`, `arrived`, `in_progress`, `completed`, `paid`, `cancelled`).
  - **Validação & Release (`v1.8.6-fix-mototaxi-accept-sync-prod`):** nova suíte `src/test/mototaxiAcceptSync.test.tsx` (`4/4` testes PASS); `npx tsc --noEmit` (`0` erros), `npm test -- --run` (`22/22` arquivos, `252/252` testes PASS) e `npm run build` OK.
- **Adendo `v1.8.7-fix-pix-idempotency-dedup-prod` (Idempotência de Cobrança/Confirmação PIX, Deduplicação do Extrato/Split e Saneamento em Produção):**
  - **Diagnóstico Real em Produção (`bfqidoduceusbqlnrsol`):** para a transferência única `mpqrinter190516276225` (`R$ 1,57`, repasse `+ R$ 1,39`), existia apenas **1** registro `approved` em `public.pagamentos_split` (`a3082bd5-...`, `19:32:44Z`) e **5** tentativas `rejected` (HTTP 400 `code 13253` antes da ativação da chave PIX). Porém, `get_user_payment_history()` não filtrava `rejected`, `PaymentHistoryService.ts` promovia qualquer linha para `"confirmed"` se `row.ride_status === "paid"` (transformando a falha de `16:31` em segundo `Confirmado` e as 4 falhas de `15:44`/`15:45` em `Pendente`) e `GerenciarPage.tsx` gerava 4 linhas de `Split` para cada entrada (`6 × 4 = 24`).
  - **Migração Idempotente Aplicada em Produção (`bfqidoduceusbqlnrsol`) e Homologação (`xqujubbqcfqxkfczbidq`):** `20261126120000_enforce_pix_payment_idempotency.sql` criou índices únicos parciais garantindo no máximo 1 pagamento confirmado por serviço (`uq_pagamentos_split_one_approved_per_service`, `uq_payments_one_approved_per_service`), unicidade por `gateway_payment_id`, unicidade em `payment_splits` (`uq_payment_splits_payment_recipient`) e `payouts` (`uq_payouts_gateway_payout_id`), além de atualizar `public.get_user_payment_history()` para excluir `rejected`/`failed`/`cancelled`/`expired` e suportar `is_current_usuario(...)`.
  - **Blindagem de Edge Functions & Front-End:** `payment-gateway` agora verifica pagamento já confirmado (`already_paid`), reutiliza PIX `pending` não expirado (`idempotent_reuse`), remove pré-reservas não confirmadas em erros 4xx/5xx do MP e promove exclusivamente pelo `gateway_payment_id` exato cancelando tentativas `pending` residuais (também reforçado em `payment-webhook`). `PaymentHistoryService.ts` e `GerenciarPage.tsx` filtram tentativas falhas/canceladas, exibem ID curto da corrida (`#0EAE3AE7`) e só emitem splits para pagamentos efetivamente confirmados; `PrestadorMototaxiActive.tsx` ganhou trava síncrona `pixInFlightRef` contra duplo clique.
  - **Saneamento Cirúrgico em Produção:** removidas as 5 tentativas `rejected` (`gateway_payment_id IS NULL`) e canceladas as 2 corridas órfãs não pagas de `25/11`, preservando integralmente o pagamento único `190516276225` (`+ R$ 1,39`, `1` entrada confirmada e `4` splits únicos).
  - **Validação & Release (`v1.8.7-fix-pix-idempotency-dedup-prod`):** Edge Functions `payment-gateway` e `payment-webhook` implantadas com `--no-verify-jwt` em Produção e Homologação; nova suíte `src/test/finance/pixIdempotency.test.ts` (`3/3` PASS); `npx tsc --noEmit` (`0` erros), `npm test -- --run` (`23/23` arquivos, `255/255` testes PASS) e `npm run build` OK.
- **Adendo `v1.8.8-fix-admin-pix-mp-oauth-prod` (Correção Seção 4 de `/admin/clientes/:id` + Diagnóstico & Hardening do Vínculo OAuth Mercado Pago):**
  - **Seção 4 de `/admin/clientes/:id` (`AdminClienteDetailPage.tsx` + `AdminPixQuickEditor.tsx`):**
    - Corrigida a divergência de props (`initialPix`/`initialTipo` → `chavePix`/`tipoChavePix`) que fazia `AdminPixQuickEditor` exibir falsamente `⚠️ Sem chave PIX` abaixo do card que mostrava a chave cadastrada.
    - Card **CHAVE PIX CADASTRADA** agora exibe status (`Cadastrada`/`Não cadastrada`), tipo formatado (`ALEATÓRIA (EVP)`, `CPF`, `CNPJ`, `E-MAIL`, `TELEFONE`) e a própria chave em fonte monoespaçada com botão rápido **Copiar**.
    - Eliminado o falso positivo de **CONTA MERCADO PAGO** (`userData.possui_mercadopago`): agora consulta exclusivamente registros `CONNECTED` com `mercado_pago_user_id` em `public.marketplace_accounts`, exibindo **`Vinculada ao Mercado Pago`** (com `MP User ID`, data e status do token) ou **`Não vinculada ao Mercado Pago`** com subtítulo explicativo sobre repasses via PIX.
  - **Diagnóstico & Hardening OAuth Mercado Pago (`payment-gateway/index.ts` + `ConfigFinanceiroPage.tsx`):**
    - Inspeção via `GET /applications/5666434739617625` comprovou que o aplicativo `UBT Servicos` em Mercado Pago Developers estava configurado com `callback_url: "https://httpbin.org/get"` (`redirect_uri: null`), causando a rejeição `"Desculpe, não foi possível conectar o aplicativo à sua conta"` ao abrir a URL com `redirect_uri=https://ubtservicos.vercel.app/app/config/financeiro`.
    - `payment-gateway` atualizado para usar `https://auth.mercadopago.com.br/authorization` (domínio oficial Brasil `MLB`), resolver o `usuario_id` canônico em `marketplace_oauth_connections` e `marketplace_accounts` (suporte a contas legadas) e traduzir erros de troca OAuth em PT-BR; implantado com `--no-verify-jwt` em Produção (`bfqidoduceusbqlnrsol`) e Homologação (`xqujubbqcfqxkfczbidq`).
    - `ConfigFinanceiroPage.tsx` atualizado para tratar `?error=` / `?error_description=` do callback OAuth em PT-BR, exibir aviso preventivo contra auto-conexão com a conta administradora da UBT e exibir dinamicamente `Ativo (Produção)` vs `Ativo (Homologação)`.
  - **Validação & Release (`v1.8.8-fix-admin-pix-mp-oauth-prod`):** nova suíte `src/test/adminPixAndMpOAuth.test.tsx` (`3/3` PASS); `npx tsc --noEmit` (`0` erros), `npm test -- --run` (`24/24` arquivos, `258/258` testes PASS) e `npm run build` OK.
- **Adendo `v1.8.9-admin-contas-ubt-and-mp-status-prod` (Diagnóstico OAuth `fepasantander@gmail.com` + Novo Módulo Multi-Conta "Contas UBT & PIX"):**
  - **Diagnóstico OAuth Mercado Pago em Produção (`bfqidoduceusbqlnrsol`):** `public.marketplace_accounts` estava vazia e `public.financial_audit_logs` (`16:09:46Z`) registrou `"OAuth state ausente, expirado ou já utilizado."` na troca do código (`exchange_oauth_code`) porque o `state` havia excedido o TTL de 10 minutos (ou sofrido dupla chamada de callback em `ConfigFinanceiroPage.tsx`). Ampliado o TTL do `state` OAuth em `payment-gateway` para **60 minutos**, adicionada guarda `oauthCodeHandledRef` contra dupla submissão do mesmo `code` em `ConfigFinanceiroPage.tsx`, adicionada leitura case-insensitive (`CONNECTED`/`ACTIVE`) em `AdminClienteDetailPage.tsx` e política RLS de `SELECT` para Admins em `marketplace_accounts` e `marketplace_oauth_connections`.
  - **Novo Módulo Multi-Conta "Contas UBT & PIX" (`/admin/financeiro/contas-ubt`):**
    - **Migração Idempotente (`20261126150000_platform_bank_accounts.sql`) aplicada em Produção (`bfqidoduceusbqlnrsol`) e Homologação (`xqujubbqcfqxkfczbidq`):** criada `public.platform_bank_accounts` com índice único parcial `uq_platform_bank_accounts_single_primary` (no máximo 1 conta principal ativa), RLS restrita a Admins, RPCs auditadas (`admin_upsert_platform_bank_account`, `admin_set_primary_platform_bank_account`, `admin_toggle_platform_bank_account`) com sincronização automática de `system_settings` (`ubt_pix_key` / `ubt_pix_tipo`) e seed da conta oficial UBT (`68.394.558/0001-32`, `Mercado Pago (323)`, `mp_user_id = 3593998633` apenas em Produção).
    - **Front-End (`AdminContasUbtPage.tsx` + `AdminLayout.tsx` + `App.tsx`):** novo item **Contas UBT & PIX** em **Financeiro** (abaixo de *Taxa de Serviço*), card destaque da Conta Principal Ativa com botão **Copiar**, filtro por finalidade, definição de conta principal, edição, ativação/desativação e modal **Adicionar Nova Conta UBT** em identidade Dark Gamer/Bets (`#09090B`/`#121215`/`#00E676`).
  - **Validação & Release (`v1.8.9-admin-contas-ubt-and-mp-status-prod`):** `payment-gateway` reimplantada em Produção e Homologação; nova suíte `src/test/adminContasUbt.test.tsx` (`3/3` PASS); `npx tsc --noEmit` (`0` erros), `npm test -- --run` (`25/25` arquivos, `261/261` testes PASS) e `npm run build` OK.
- **Adendo `v1.8.10-fix-card-dedup-and-admin-financeiro-prod` (Blindagem de Idempotência Cartão/PIX + Saneamento Produção + Comunicação Real de `/admin/financeiro` e `/admin/payments`):**
  - **Causa-raiz da duplicação no Cartão (`+ R$ 3,06` às `17:08` e `17:10`):** na corrida `6523d066-aa97-420f-802e-30ab0cfd9a39`, o pagamento PIX gerado às `17:08` (`19cc6fb5`, `pending`) não foi cancelado quando o passageiro liquidou no Cartão às `17:10` (`85cdbfa2`, `approved`, MP `191805808594`) porque: (a) a constraint `pagamentos_split_status_check` não permitia `'cancelled'`, fazendo os `UPDATE status = 'cancelled'` falharem silenciosamente; (b) `payment-gateway` não cancelava tentativas `pending` anteriores na aprovação síncrona do cartão; (c) `payment-webhook` pulava o cancelamento quando `splitAlreadyApproved === true`; e (d) `get_user_payment_history()` retornava linhas `pending` mesmo quando o `service_id` já tinha pagamento aprovado.
  - **Correção definitiva (Banco + Edge Functions + Front-end):**
    - Migração `20261127130000_fix_card_dedup_and_admin_financeiro.sql` aplicada em Produção (`bfqidoduceusbqlnrsol`) e Homologação (`xqujubbqcfqxkfczbidq`): adicionados `'cancelled'` e `'expired'` em `pagamentos_split_status_check`, endurecida `get_user_payment_history()` com `NOT EXISTS` contra `pending` superadas e criada RPC canônica `SECURITY DEFINER` `admin_list_financial_transactions()`.
    - Saneamento cirúrgico em Produção: `19cc6fb5` marcada como `cancelled` (`superseded_by_card_payment`) e corrida abandonada `006fcc65` (`14:35`, `accepted`) cancelada, preservando integralmente as 3 transações reais aprovadas (GMV `R$ 6,40`, Receita UBT `R$ 0,45`, Prestador `R$ 5,57`).
    - `payment-gateway` e `payment-webhook` atualizados e reimplantados com `--no-verify-jwt` nos 2 ambientes; `PaymentHistoryService.ts` (`deduplicatePaymentHistory`), `GerenciarPage.tsx` e `CheckoutUniversal.tsx` (`inFlightRef`) blindados contra duplicidade e duplo clique.
  - **Integração Real de `/admin/financeiro` e `/admin/payments`:**
    - `AdminFinanceiroPage.tsx` deixou de consultar `public.payments`/`public.payment_splits` (0 registros em Produção) e passou a consumir `admin_list_financial_transactions()` (fonte real `pagamentos_split`), exibindo GMV real, Receita UBT, gráfico diário, filtro de status corrigido e colunas de **Meio** (`PIX`/`Cartão`), **Prestador** e **Taxa UBT**; `AdminPaymentsPage.tsx` sincronizada na mesma RPC.
  - **Validação & Release (`v1.8.10-fix-card-dedup-and-admin-financeiro-prod`):** nova suíte `src/test/cardDedupAndAdminFinanceiro.test.tsx` (`3/3` PASS); `npx tsc --noEmit`, `npm test -- --run` (`26/26` arquivos, `264/264` testes PASS) e `npm run build` OK.
- **Adendo `v1.8.11-fix-pricing-edit-receipt-pdf-and-login-autofill-prod` (Edição Inline em Preço Dinâmico + Comprovante PDF/WhatsApp em Gerenciar + Autofill Dark no Login):**
  - **Preço Dinâmico (`/admin/mototaxistas/preco-dinamico` — `AdminPrecoPage.tsx`):** as pílulas da barra **FÓRMULA CANÔNICA ATIVA** (`Taxa Única`, `Valor/km` e `Gatilho Ida e Volta`), antes renderizadas como `<span>` estáticos, foram convertidas em inputs numéricos editáveis inline sincronizados em tempo real com os cards abaixo (aceitando vírgula e ponto sem travar cursor), acompanhados de botão rápido **Salvar Tarifas** no topo.
  - **Comprovante de Serviço em Gerenciar (`TransacaoDetailPage.tsx` + `src/utils/receiptPdf.ts`):** adicionada geração 100% client-side de PDF com `jspdf` (**`Baixar Comprovante (PDF)`**) contendo cabeçalho UBT, status, data/horário, ID do serviço, rastreio, forma de pagamento, duração, origem/destino, valor e tabela completa **Como foi dividido**; e botão **`Enviar por WhatsApp`** mobile-first usando Web Share API com `File` PDF anexo e fallback automático (download do PDF + abertura de `https://wa.me/?text=...`).
  - **Autofill & Focus Dark no Login (`src/index.css` + `FormField.tsx`):** adicionadas regras globais `color-scheme: dark` e `:-webkit-autofill` (`box-shadow: 0 0 0 1000px #121215 inset`, `-webkit-text-fill-color: #ffffff`, `caret-color: #00e676`) e padronizado o foco no container pai (`focus-within:border-[#00E676] focus-within:ring-1 focus-within:ring-[#00E676]/40`) com `<input>` interno transparente.
  - **Validação & Release (`v1.8.11-fix-pricing-edit-receipt-pdf-and-login-autofill-prod`):** nova suíte `src/test/pricingEditAndReceiptPdf.test.tsx` (`3/3` PASS); `npx tsc --noEmit`, `npm test -- --run` (`27/27` arquivos, `267/267` testes PASS) e `npm run build` OK.
- **Adendo `v1.8.12-admin-mototaxi-associacoes-prod` (Módulo "Admin de Associações de Mototaxistas" + Escopo de Dashboard por Associação + Mensagens em Massa In-App):**
  - **Migração SQL Idempotente (`20261127160000_mototaxi_associacoes_admin.sql`) aplicada em Produção (`bfqidoduceusbqlnrsol`) e Homologação (`xqujubbqcfqxkfczbidq`):**
    - Enriquecida `public.associations` com os 7 campos cadastrais (`cnpj`, `nome`, `endereco_sede`, `presidente_nome`, `presidente_cpf`, `email_oficial`, `telefone_responsavel`), `categoria` (`'mototaxi'`) e `gestor_user_id`; adicionadas `associacao_id` e `associacao_filiacao_at` em `public.usuarios`.
    - Criadas `public.associacao_mensagens` e `public.associacao_mensagens_destinatarios` com controle de leitura (`lida_em`) e entrega automática em tempo real para `public.in_app_notifications` (exibida no `InAppNotificationBell` da Home do motorista).
    - Isolamento estrito por perfil (`super_admin`/`admin` vs `associacao`) via RLS e 3 RPCs `SECURITY DEFINER` auditadas: `admin_get_mototaxi_associacao_overview`, `admin_update_mototaxi_associacao_dados` e `admin_send_associacao_mass_message`.
  - **Menu, Rotas & Nova Página (`AdminMototaxiAssociacaoPage.tsx` + `AdminLayout.tsx` + `App.tsx` + `AdminMototaxistasDashboardPage.tsx`):**
    - Menu **Mototaxistas**: Superadmin/Admin visualiza `Dashboard`, `Tarifas & Preço Dinâmico` e **`Associação`** (`/admin/mototaxistas/associacao`); Perfil `associacao` visualiza exclusivamente `Dashboard` (escopado com badge `Visão da Associação · <Nome>` e KPIs filtrados pelos motoristas da associação) e **`Associação`** (ocultando `Tarifas & Preço Dinâmico` também na guarda de rota).
    - Página `/admin/mototaxistas/associacao` em Dark Gamer/Bets (`#09090B`/`#121215`/`#00E676`) com dropdown **Filtrar Associação** (Superadmin), coluna **`Associação`** automática em `"Todas as Associações"`, card editável com os 7 campos cadastrais, tabela de motoristas com `desde DD/MM/AAAA`, botão individual **`WhatsApp`** e modal **`Enviar Mensagem em Massa (App)`** com histórico de comunicados recentes.
  - **Validação & Release (`v1.8.12-admin-mototaxi-associacoes-prod`):** nova suíte `src/test/adminMototaxiAssociacao.test.tsx` (`3/3` PASS); `npx tsc --noEmit`, `npm test -- --run` (`28/28` arquivos, `270/270` testes PASS) e `npm run build` OK.
- **Adendo `v1.8.13-hide-ambulantes-diaristas-prod` (Feature Flag de Ambiente para Ocultar "Ambulantes" e "Diaristas" Exclusivamente em Produção):**
  - **Helper Canônico (`src/config/verticalFlags.ts`):** `isProductionEnv()` detecta deterministicamente Produção via `VITE_APP_ENV === 'production'`, hostname de Produção (`ubtservicos.vercel.app` / `ubtservicos.com.br`, excluindo `ubt-homologacao.vercel.app`, previews `-git-` e `localhost`) ou `VITE_SUPABASE_URL` contendo `bfqidoduceusbqlnrsol`. `isVerticalEnabled(vertical)` retorna `false` para `'diaristas'` e `'ambulantes'` em Produção e `true` para todas as verticais em Homologação e Local — suportando reativação futura em 1 linha via env (`VITE_ENABLE_DIARISTAS=true` / `VITE_ENABLE_AMBULANTES=true`) sem alterar código nem divergir branches `main`/`prod`.
  - **Pontos Cobertos + Guardas de Rota (`VerticalRouteGuard.tsx`):**
    - **App do Usuário:** `AppHome.tsx` (catálogo de serviços), `PrestadorHome.tsx` (serviços ativos/onboarding), `ConfigServicosPage.tsx` (configuração de categorias), `Cadastro.tsx` (opção Ambulante), `GuidedOnboarding.tsx` (slide Diaristas) e `App.tsx` (redirecionamento de `/app/ambulantes*`, `/app/prestador/ambulantes*`, `/app/diaristas*`, `/app/prestador/diaristas*` para `/app/home` em Produção).
    - **Admin:** `AdminLayout.tsx` (oculta grupos **Diaristas** e **Ambulantes** no menu lateral em Produção) e `App.tsx` (redireciona `/admin/diaristas*` e `/admin/ambulantes*` para `/admin` em Produção).
    - **Landing Page:** `src/components/landing/Services.tsx` (oculta cards Ambulantes e Diaristas em Produção).
  - **Validação & Release (`v1.8.13-hide-ambulantes-diaristas-prod`):** nova suíte `src/test/verticalFlags.test.tsx` (`4/4` PASS); `npx tsc --noEmit`, `npm test -- --run` (`29/29` arquivos, `274/274` testes PASS) e `npm run build` OK.
- **Adendo `v1.8.14-coming-soon-ambulantes-diaristas-prod` (Vitrine "Em breve" para Ambulantes e Diaristas em Produção — Padrão Beleza/Praia):**
  - **Vitrine "Em breve" em Produção (`AppHome.tsx`, `PrestadorHome.tsx` e `Services.tsx`):** em vez de remover os cards quando `isVerticalEnabled('diaristas' | 'ambulantes') === false`, as vitrines de Tomador, Prestador e Landing Page exibem **Ambulantes** e **Diaristas** no padrão escurecido/desabilitado com selo **`Em breve`** (`disabled`, `aria-disabled="true"`, `cursor-not-allowed`, sem navegação), idêntico aos cards **Beleza** e **Praia**. Em Homologação e Local permanecem 100% ativos e clicáveis.
  - **Bloqueios preservados:** `VerticalRouteGuard.tsx` (`App.tsx`), menu `AdminLayout.tsx`, `Cadastro.tsx`, `ConfigServicosPage.tsx` e `GuidedOnboarding.tsx` permanecem bloqueados/ocultos em Produção.
  - **Validação & Release (`v1.8.14-coming-soon-ambulantes-diaristas-prod`):** suíte `src/test/verticalFlags.test.tsx` ampliada (`6/6` PASS); `npx tsc --noEmit`, `npm test -- --run` (`29/29` arquivos, `276/276` testes PASS) e `npm run build` OK.
- **Adendo `v1.8.15-new-home-saiba-mais-and-legal-modals-prod` (Nova Home Enxuta `/` + Home Antiga em `/saiba-mais` + Logotipo Vetorial + Modais Legais Oficiais):**
  - **Nova Home (`/` — `src/pages/Index.tsx`):** Hero mantida com CTAs atualizados para **`CADASTRE-SE`** (scroll suave até `#cadastro`), **`FAZER LOGIN`** (`/login`) e **`SAIBA MAIS`** (`/saiba-mais`); formulário de cadastro (`FounderForm`) posicionado logo abaixo da dobra (`#cadastro`, mantendo alias legado `#cadastro-fundadores-cap` e captura de `?ref=...`); zero menções a "Fundador" / "Fundadores".
  - **Home Antiga → `/saiba-mais` (`src/pages/SaibaMaisPage.tsx` + `App.tsx`):** narrativa completa preservada em `/saiba-mais` (respeitando `isVerticalEnabled` com selo **"Em breve"** em Diaristas e Ambulantes em Produção), **Capítulo V • O Começo** oculto via flag `SHOW_CHAPTER_V_FOUNDERS = false`, seção de cadastro renomeada para **`O Cadastro`** e removidos os 3 textos de Fundadores em `FounderForm.tsx` (`SHOW_FOUNDER_HEADER = false`). Rota legada `/sou-fundador` preservada sem 404.
  - **Logotipo Vetorial & Footer Compartilhado (`UbtVectorLogo.tsx` + `PublicFooter.tsx`):** substituído o raster serrilhado no Footer por logotipo SVG vetorial nítido (`geometricPrecision`, sem halo branco em fundo `#09090B`) compartilhado entre `/` e `/saiba-mais`.
  - **Modais Legais (`LegalDocumentModal.tsx` + `src/content/legalDocuments.ts`):** modais Dark Gamer/Bets (`#121215`, `border-zinc-800`, scroll `max-h-[75vh]`, fechamento via `ESC`, backdrop ou botão Fechar) com os textos oficiais completos de **Termos de Uso da Plataforma UBT** e **Política de Privacidade e Proteção de Dados (LGPD) – UBT**, acionados pelo Footer e pelo aceite LGPD no formulário de cadastro.
  - **Validação & Release (`v1.8.15-new-home-saiba-mais-and-legal-modals-prod`):** nova suíte `src/test/homeAndLegalModals.test.tsx` (`3/3` PASS); `npx tsc --noEmit`, `npm test -- --run` (`30/30` arquivos, `279/279` testes PASS) e `npm run build` OK.
- **Adendo `v1.9.0-carros-core-db-and-edge-functions` (Fase 1 de 3 da Nova Vertical "Carros" — Fundação de Banco de Dados, RLS, Triggers, RPCs e Edge Functions):**
  - **Migração SQL Idempotente (`supabase/migrations/20261127190000_carros_vertical_foundation.sql`) aplicada em Homologação (`xqujubbqcfqxkfczbidq`) e Produção (`bfqidoduceusbqlnrsol`):**
    - Criadas as 5 tabelas isoladas com RLS (`relrowsecurity = true`), índices e Realtime (`supabase_realtime`: `carro_corridas`, `carro_sessoes`, `carro_mensagens`): `public.carro_corridas`, `public.prestador_carro` (com atributos descritivos não impeditivos `cor`, `ano`, `portas`, `ar_condicionado`, `cnh_categoria`, `possui_ear`, `alvara_municipal`, `carro_interno_photo_url` e `vehicle_subtype DEFAULT 'padrao'`), `public.carro_sessoes`, `public.carro_pricing_config` (com `subtype_multipliers` e seed idempotente copiando os valores ativos locais de `mototaxi_pricing_config` de forma isolada em cada ambiente: Homologação `R$ 4,00 / R$ 2,50 / 8 km`; Produção `R$ 8,50 / R$ 2,00 / 10 km`) e `public.carro_mensagens`.
    - Instaladas triggers dedicadas (`evaluate_carro_ghost_ride_trigger`, `trigger_carro_analytics`, `trigger_carro_fraud_check`, `on_carro_updated`, `trg_sync_carro_kyc`), com alertas antifraude gravados em `public.operational_flags` (evitando FK estrita de `telemetry_flags.ride_id` para `mototaxi_corridas`).
    - Expandida constraint `pagamentos_split_service_type_check` para aceitar `'carro'`; atualizadas `get_user_payment_history()` e `admin_list_financial_transactions()` com `LEFT JOIN public.carro_corridas` e checagem robusta `public.is_admin()`/`'superadmin'` (zero regressão validada em Produção: 3 transações aprovadas de Mototáxi intactas, GMV `R$ 6,40`, UBT `R$ 0,45`, Prestador `R$ 5,57`).
    - Criadas RPCs `SECURITY DEFINER` de Carros com grant `authenticated`: `submit_carro_kyc`, `get_my_carro_profile`, `admin_update_carro_pricing_config`, `_resolve_caller_assoc_context`, `get_my_association_scope`, `admin_get_carro_associacao_overview`, `admin_update_carro_associacao_dados` e `admin_send_carro_associacao_mass_message` (isoladas por `associations.categoria = 'carro'` e compatíveis com o schema de `associacao_membros` em Homologação e Produção).
  - **Edge Functions Parametrizadas & Publicadas (`--no-verify-jwt`) em Homologação e Produção:**
    - `payment-gateway`, `payment-webhook`, `checkout` e `admin-delete-client` atualizadas para suportar `service_type = 'carro'` (`carro_corridas`, `create_carro_pix_charge`, `check_carro_pix_status`, `create_ride_pix_charge`, `check_ride_pix_status`, limpeza em cascata de `carro_sessoes` e `prestador_carro`) preservando 100% dos aliases e fluxos legados de Mototáxi.
  - **Validação & Release (`v1.9.0-carros-core-db-and-edge-functions`):** nova suíte `src/test/carrosFoundationContract.test.ts` (`7/7` PASS) + contrato atualizado em `src/test/finance/mercadoPagoRoutingContract.test.ts` (`13/13` PASS); `npx tsc --noEmit`, `npm test -- --run` (`31/31` arquivos, `286/286` testes PASS) e `npm run build` OK.
- **Adendo `v1.9.1-carros-app-tomador-prestador-kyc` (Fase 2 de 3 da Vertical "Carros" — App Tomador, App Prestador, KYC Descritivo, Vitrines, Checkout/Extrato + Ocultação Temporária do Botão Público de Login):**
  - **Ocultação Temporária do Botão Público de Login (`SHOW_PUBLIC_LOGIN_BUTTON` em `src/config/verticalFlags.ts`):** flag `SHOW_PUBLIC_LOGIN_BUTTON = import.meta.env.VITE_ENABLE_PUBLIC_LOGIN_BUTTON === "true"` (default `false`, reativação em 1 linha via env Vercel) aplicada na Nova Home (`src/pages/Index.tsx`), em `/saiba-mais` (`src/pages/SaibaMaisPage.tsx`) e em `src/components/landing/Navbar.tsx`; rotas `/login` e `/admin/login` mantidas 100% desobstruídas via link direto.
  - **Feature Flag, Pricing, Mapas & Chat Rápido de Carros:** `VerticalKey` ampliado com `"carros"` ativo em Produção, Homologação e Local (`VITE_ENABLE_CARROS`); `calculateMobilityQuote`/`calculateCarroQuote` (`src/utils/ride.ts`) + `src/services/CarroPricingService.ts` lendo `carro_pricing_config` (com suporte a `subtype_multipliers`); `CarMarker`/`carIcon` (`src/lib/mapIcons.tsx`/`.ts`), `CarroMap.tsx`, `MototaxiMap.tsx` (`vehicleType`) e `PrestadorMapLight.tsx` (`providerType="carro"`); `src/hooks/useCarroQuickMessages.ts` conectado a `carro_mensagens`.
  - **App do Tomador (`/app/carros` — `CarroTomador.tsx` + `CarVehicleDetailsCard.tsx`):** espelho completo e isolado de Mototáxi (`carro_corridas`, `carro_sessoes`, `carro_mensagens`, `vehicle_subtype = 'padrao'`, PIX presencial `check_carro_pix_status`, Cartão via `CheckoutUniversal` com `serviceType="carro"` e `RidePaymentSummary` parametrizado), exibindo os atributos descritivos do carro (`brand_model`, `plate`, fotos externa/interna, `cor`, `ano`, `portas`, `ar_condicionado`, `cnh_categoria`, `possui_ear`, `alvara_municipal`, `vehicle_subtype`) em `accepted`, `arriving`, `in_progress` e `completed` omitindo campos opcionais vazios sem exibir `null`/`undefined`.
  - **App do Prestador & KYC Descritivo (`/app/prestador/carros/*`):** `PrestadorCarroOnboarding.tsx` (RPC `submit_carro_kyc` + uploads em `kyc-documents` + seção de detalhes opcionais não impeditivos do veículo), `PrestadorCarroOnline.tsx` (sessão `carro_sessoes`, polling 4s + Realtime + broadcast `carro_chamados_broadcast` + aceite atômico gravando `vehicle_snapshot`), `PrestadorCarroActive.tsx` (`arriving → in_progress → completed → paid`, PIX `create_carro_pix_charge`/`check_carro_pix_status`) e `CarroIncomingRideListener.tsx` montado em `PrestadorHome.tsx`; `useCurrentUser.ts`, `PrestadorKycPending.tsx`, `ConfigServicosPage.tsx` e `ConfigFinanceiroPage.tsx` atualizados para `get_my_carro_profile()`/`prestador_carro`.
  - **Vitrines, Checkout & Extrato/PDF:** cards **`Carros`** ativos em `AppHome.tsx` (incluindo pedidos ativos de `carro_corridas`), `PrestadorHome.tsx`, `Services.tsx` e `SaibaMaisPage.tsx`; `CheckoutUniversal` (`ServiceType` ampliado com `"carro"`); `PaymentHistoryService.ts`, `GerenciarPage.tsx` e `TransacaoDetailPage.tsx` exibindo `Corrida Carros UBT` / `Entrega Carros UBT` com dedup, split 90/10, PDF (`receiptPdf.ts`) e WhatsApp.
  - **Validação & Release (`v1.9.1-carros-app-tomador-prestador-kyc`):** nova suíte `src/test/carrosAppFlow.test.tsx` (`5/5` PASS) + `src/test/homeAndLegalModals.test.tsx` atualizada (`4/4` PASS); `npx tsc --noEmit`, `npm test -- --run` (`32/32` arquivos, `292/292` testes PASS) e `npm run build` OK.
- **Adendo `v1.9.2-carros-admin-dashboard-tarifas-associacoes` (Fase 3 de 3 — Final — da Vertical "Carros": Painel Administrativo Completo, RBAC por Categoria de Associação e Integração Transversal):**
  - **Menu Lateral, Login & RBAC Isolado por Categoria (`AdminLayout.tsx`, `AdminRoute.tsx`, `AdminLoginPage.tsx`, `App.tsx`):**
    - Adicionado grupo **`Carros`** (`CARROS_NAV_ITEMS`, ícone `Car`) logo abaixo de **`Mototaxistas`** (controlado por `isVerticalEnabled("carros")`), contendo `Dashboard` (`/admin/carros`), `Tarifas & Preço Dinâmico` (`/admin/carros/preco-dinamico`) e `Associação` (`/admin/carros/associacao`), além do redirecionamento `/admin/carros/dashboard` → `/admin/carros` e `/admin/mototaxistas` → `/admin/mototaxistas/dashboard`.
    - Isolamento estrito de perfis `associacao` / `associacao_lider` via RPC `get_my_association_scope()` (`associacao_categoria`): gestores de `categoria = 'carro'` visualizam exclusivamente **`Carros`** (`Dashboard` + `Associação`, nunca `Tarifas` nem `Mototaxistas`), sendo redirecionados automaticamente para `/admin/carros` ao tentar acessar `/admin`, `/admin/mototaxistas*` ou `/admin/carros/preco-dinamico`; gestores de `categoria = 'mototaxi'` permanecem estritamente restritos a **`Mototaxistas`** (`Dashboard` + `Associação`) e são redirecionados para `/admin/mototaxistas/dashboard` ao tentar `/admin/carros*`.
  - **3 Novas Telas Dedicadas da Vertical Carros (Dark Gamer `#09090B` / `#121215` / `#00E676`):**
    - `AdminCarrosDashboardPage.tsx` (`/admin/carros`): consulta isolada em `carro_corridas`, `prestador_carro`, `carro_sessoes`, `pagamentos_split` (`service_type = 'carro'`) e `profiles`, com escopo dinâmico por associação (`admin_get_carro_associacao_overview` + badge `Visão da Associação · <Nome>`), KPIs de corridas, frota online/aprovada, GMV, repasse 90%, taxas de conclusão/cancelamento, demanda 24h, modalidades, rotas frequentes e listagem da frota com atributos descritivos.
    - `AdminCarrosPrecoPage.tsx` (`/admin/carros/preco-dinamico`): conectada a `CarroPricingService.ts` (`carro_pricing_config` / RPC `admin_update_carro_pricing_config`), com edição direta inline nas pílulas da barra `FÓRMULA CANÔNICA ATIVA` (vírgula e ponto sem travar cursor), multiplicadores dinâmicos (`Demanda`, `Horário`, `Clima`), simulador interativo (`calculateCarroQuote`), botões de salvar no topo e rodapé e bloco informativo **Subtipos de Veículo (`subtype_multipliers`)** (`Padrão 1.0×`) estruturado para expansão futura.
    - `AdminCarrosAssociacaoPage.tsx` (`/admin/carros/associacao`): conectada às RPCs `admin_get_carro_associacao_overview`, `admin_update_carro_associacao_dados` e `admin_send_carro_associacao_mass_message`, com dropdown `Filtrar Associação` e coluna `Associação` para Superadmin, visão direta de 7 campos cadastrais + modal de edição para Associações, filiação (`desde DD/MM/AAAA`), WhatsApp individual e disparo de comunicados in-app em massa com histórico recente.
  - **Integração nas Telas Transversais do Admin:**
    - **KYC (`AdminKycListPage.tsx`, `AdminKycDetailPage.tsx`):** listagem e filtro unificados de `prestador_carro` + `prestador_mototaxi` com selo `Carros`; página de detalhe exibindo os 5 documentos obrigatórios + foto interna opcional (`carro_interno_photo_url`, não impeditiva) + bloco dedicado **Atributos Descritivos do Veículo (Informativos · Não Impeditivos)**; aprovação/reprovação persistindo em `prestador_carro` com notificação in-app.
    - **Clientes (`AdminClientesPage.tsx`, `AdminClienteDetailPage.tsx`):** filtro e badge `Carros` + painel de **Perfis de Mobilidade Cadastrados** exibindo `Mototáxi` e `Carros` lado a lado (placa, modelo, KYC, online e atributos descritivos) sem conflito quando o mesmo usuário atua nas duas verticais.
    - **Financeiro & Pagamentos (`AdminFinanceiroPage.tsx`, `AdminPaymentsPage.tsx`, `AdminPaymentDetailPage.tsx`):** mapeamento completo de `service_type = 'carro'` como **`Carros`** em filtros, badges, GMV por categoria, tabelas e detalhe de transação/recibo (hidratando origem/destino/distância/associação a partir de `carro_corridas`).
    - **Operação, Compliance & Ecossistema (`AdminDashboardPage.tsx`, `AdminOperacoesPage.tsx`, `AdminAntifraudePage.tsx`, `AdminAnalyticsPage.tsx`, `AdminCancellationsPage.tsx`, `AdminDisputesPage.tsx`, `AdminMensageriaPage.tsx`, `AdminSorteioTrabPage.tsx`):** card `Carros` e listener Realtime de `carro_corridas` no Dashboard Executivo e Operações Realtime, enriquecimento antifraude para `carro_corridas`, filtros `Carros` em Analytics/Cancelamentos/Disputas, nicho `Motoristas de Carros` na Mensageria e categoria `Carros` no Sorteio 1/5.
  - **Validação & Release (`v1.9.2-carros-admin-dashboard-tarifas-associacoes`):** nova suíte `src/test/adminCarrosModule.test.tsx` (`6/6` PASS cobrindo RBAC Superadmin vs Associação Carro vs Associação Mototáxi, edição inline + persistência de tarifas, Superadmin/Associação + comunicado em massa, Financeiro e KYC de Carros); `npx tsc --noEmit`, `npm test -- --run` (`33/33` arquivos, `298/298` testes PASS) e `npm run build` OK.
- **Adendo `v1.9.3-enable-admin-ambulantes-diaristas` (Liberação Administrativa de Diaristas & Ambulantes em Produção + Proteção Pública "Em breve"):**
  - **Helper Administrativo (`src/config/verticalFlags.ts`):** criado `isAdminVerticalEnabled(vertical)` retornando `true` para `"diaristas"` e `"ambulantes"` tanto em Homologação quanto em Produção, preservando integralmente `isVerticalEnabled("diaristas" | "ambulantes") === false` em Produção para o App público, Vitrine (`AppHome`, `PrestadorHome`, `Services`, `SaibaMaisPage`) e `VerticalRouteGuard` nas rotas `/app/*`.
  - **Menu & Rotas Admin (`AdminLayout.tsx`, `App.tsx`):** sidebar administrativa passou a usar `isAdminVerticalEnabled(...)` e as rotas `/admin/diaristas*` e `/admin/ambulantes*` foram liberadas em Produção mantendo estritamente a proteção `AdminRoute` (`operator`, `admin`, `super_admin`, `superadmin`).
  - **Validação & Release (`v1.9.3-enable-admin-ambulantes-diaristas`):** `src/test/verticalFlags.test.tsx` atualizado para comprovar liberação no Admin + manutenção do selo `"Em breve"` e bloqueio de `/app/diaristas` e `/app/ambulantes` em Produção; `npx tsc --noEmit`, `npm test -- --run` (`33/33` arquivos, `298/298` testes PASS) e `npm run build` OK.
- **Adendo `v1.10.0-ambulantes-core-db-and-edge-functions` (Fase 1 de 3 da Reforma Completa da Vertical "Ambulantes" — Fundação DB, Fechamento de RLS, Estoque Atômico, RPCs e Edge Functions):**
  - **Migração SQL Idempotente (`supabase/migrations/20261127220000_ambulantes_vertical_foundation.sql`) aplicada em Homologação (`xqujubbqcfqxkfczbidq`) e Produção (`bfqidoduceusbqlnrsol`):**
    - **Fechamento Crítico de RLS:** removidas todas as policies abertas `USING (true) WITH CHECK (true)` de `public.fornecedores_padrao`, `public.produtos_padrao`, `public.estoque_ambulante` e do bucket `storage.objects` (`catalogo-ambulantes`, incluindo policy legada `"Public Access Catalogo Ambulantes"` em Homologação). Escrita de catálogo/fornecedores/bucket restrita a `public.is_admin()`; escrita de `estoque_ambulante` restrita ao próprio ambulante (`auth.uid() = id_ambulante`) ou Admin.
    - **Tabelas Core Versionadas & Blindadas:** criada `public.prestador_ambulante` (KYC de identidade obrigatório + `delivery_fee >= 0` individual + selos descritivos não impeditivos: alvará, vigilância sanitária, tipo/foto de estrutura e MEI + trigger `trg_sync_ambulante_kyc` sincronizando `usuarios`, `profiles` e `kyc_profiles`); versionadas e blindadas `public.ambulante_sessions` (gate de `kyc_status = 'approved'` para ficar online), `public.pedidos` (colunas financeiras/PIX/snapshot + status `pending → confirmed → preparing → ready → completed → paid` / `cancelled` + Realtime) e `public.pedido_itens`; criadas `public.ambulante_mensagens` (chat real + Realtime) e `public.ambulante_avaliacoes`; adicionada coluna `praias_atuacao text[]` em `public.associations`.
    - **RPCs `SECURITY DEFINER`:** `submit_ambulante_kyc`, `get_my_ambulante_profile`, `update_my_ambulante_delivery_fee`, `confirm_ambulante_order` (baixa atômica de estoque com `FOR UPDATE` + `prestador_snapshot`), `cancel_ambulante_order` (estorno atômico de estoque antes de `paid`), atualização de `get_user_payment_history()` e `admin_list_financial_transactions()` com `LEFT JOIN public.pedidos` (zero regressão validada em Produção: 3 transações aprovadas de Mototáxi, GMV `R$ 6,40`, UBT `R$ 0,45`, Prestador `R$ 5,57`), e RPCs de Associação isoladas por `categoria = 'ambulante'` (`admin_get_ambulante_associacao_overview`, `admin_update_ambulante_associacao_dados`, `admin_send_ambulante_associacao_mass_message`).
  - **Edge Functions Parametrizadas & Publicadas (`--no-verify-jwt`) em Homologação e Produção:**
    - `payment-gateway` (suporte completo a `service_type = 'ambulante'` sobre `public.pedidos`, pagamento somente ao final `completed`/`ready`, valor canônico server-side `pedidos.total`, idempotência `already_paid`/PIX pendente, `create_ambulante_pix_charge`, `check_ambulante_pix_status`, descrição `"Pedido UBT Ambulantes <idCurto>"`), `payment-webhook` (baixa autoritativa em `public.pedidos` para `status = 'paid'`, `paid_at = now()`) e `admin-delete-client` (limpeza em cascata de `ambulante_sessions`, `estoque_ambulante` e `prestador_ambulante`).
  - **Validação & Release (`v1.10.0-ambulantes-core-db-and-edge-functions`):** nova suíte `src/test/ambulantesFoundationContract.test.ts` (`6/6` PASS); `npx tsc --noEmit`, `npm test -- --run` (`34/34` arquivos, `304/304` testes PASS) e `npm run build` OK.


- **2026-11-27 (`v1.10.1-ambulantes-app-tomador-prestador-kyc` — Fase 2 de 3 da Reforma Completa da Vertical Ambulantes):**
  - **App do Tomador (100% real, sem mocks e sem timers falsos):**
    - `AmbulantesDiscoveryPage.tsx` e `AmbulantesCategoriaAmbulantesPage.tsx`: substituído `"Praia Grande, Ubatuba"` hardcoded e `~1.2km` por geolocalização real + `reverseGeocode` (`@/lib/geoService`) e distância Haversine real; filtro estrito exibindo apenas ambulantes com `ambulante_sessions.is_online = true`, `prestador_ambulante.kyc_status = 'approved'` e `estoque_ambulante.quantidade > 0` (`disponivel = true`); exibição dos selos não impeditivos via `src/components/ambulantes/AmbulanteTrustBadges.tsx` (`Alvará Verificado`, `Vigilância Sanitária`, tipo de estrutura, praia/ponto e `delivery_fee` individual / `Entrega grátis`).
    - `AmbulanteCatalogPage.tsx`, `AmbulantePedidoContext.tsx` e `AmbulanteCarrinhoPage.tsx`: foto opcional da estrutura + selos de confiança no cabeçalho; limite de estoque (`maxStock`) travado nos botões `+`; removida constante hardcoded `DELIVERY_FEE = 3` em favor de `delivery_fee` individual para `'entrega'` e `R$ 0,00` para `'retirada'`, gravando `subtotal`, `delivery_fee`, `total`, `modalidade` e `prestador_snapshot` em `public.pedidos` + `public.pedido_itens`.
    - `AmbulantePedidoPage.tsx`: eliminado o timer falso de auto-avanço (100% Realtime em `public.pedidos`), eliminado `QR PIX MOCK` e chamada legada `checkout` (HTTP 410); cancelamento via RPC `cancel_ambulante_order`; checkout real (`CheckoutUniversal` com `serviceType="ambulante"` + PIX real via `payment-gateway` `create_ambulante_pix_charge`/`check_ambulante_pix_status`) exibido **somente ao final** (`ready`/`completed`); chat rápido real via `src/hooks/useAmbulanteQuickMessages.ts` (`public.ambulante_mensagens`) e avaliação persistida em `public.ambulante_avaliacoes`.
  - **App do Prestador & KYC (`kyc-documents` + Aceite Atômico + Cobrar PIX Presencial):**
    - `AmbulantesOnboardingPage.tsx`: integrado à RPC `submit_ambulante_kyc(...)` com upload exclusivo no bucket `kyc-documents` (`ambulante/${uid}/...`), dados obrigatórios + 3 documentos de identidade (`rg_cnh_frente_url`, `rg_cnh_verso_url`, `selfie_url`), taxa individual (`delivery_fee`) e seção claramente marcada como opcional/não impeditiva (*Selos de Confiança & Estrutura*), redirecionando para `/app/prestador/ambulantes/kyc-pending`.
    - `useCurrentUser.ts`, `PrestadorKycPending.tsx`, `PrestadorHome.tsx`, `ConfigServicosPage.tsx` e `App.tsx`: carregamento de `get_my_ambulante_profile()`, bloqueio de online sem `kyc_status = 'approved'`, rota `/app/prestador/ambulantes/kyc-pending` sob `VerticalRouteGuard`, e edição rápida de `delivery_fee` via `update_my_ambulante_delivery_fee`.
    - `AmbulantesOnlinePage.tsx` e `AmbulantesGerenciarPedidoPage.tsx`: removido mock `demoPedido`, fila ativa corrigida para `['pending','confirmed','preparing','ready','completed']`, métricas reais de hoje (`completed`/`paid`), aceite atômico via `confirm_ambulante_order`, recusa/cancelamento via `cancel_ambulante_order`, **Cobrar PIX Presencial** via `create_ambulante_pix_charge` + polling `check_ambulante_pix_status`, chat real e avaliação do cliente em `ambulante_avaliacoes`.
  - **Checkout, Extrato (`Gerenciar`), PDF/WhatsApp & `AppHome`:**
    - `src/components/Payment/types.ts`, `PaymentHistoryService.ts`, `GerenciarPage.tsx`, `TransacaoDetailPage.tsx`: suporte completo a `service_type = 'ambulante'` com descrição padronizada **`Pedido Ambulantes UBT`**, remoção do split fabricado localmente para Ambulantes (leitura estrita de `pagamentos_split` 90/10 para Tomador e Prestador), hidratação dos itens do pedido para PDF (`receiptPdf.ts`) e WhatsApp; `AppHome.tsx` exibindo pedidos ativos de Ambulantes em `"PEDIDOS EM ANDAMENTO"` quando `isVerticalEnabled('ambulantes') === true`.
  - **Proteção de Produção preservada:** `isVerticalEnabled('ambulantes')` permanece `false` em Produção (`Em breve` + `VerticalRouteGuard`) e `true` em Homologação/Local.
  - **Validação & Release (`v1.10.1-ambulantes-app-tomador-prestador-kyc`):** nova suíte `src/test/ambulantesAppFlow.test.tsx` (`6/6` PASS); `npx tsc --noEmit`, `npm test -- --run` e `npm run build` verdes, promovido em fast-forward `main` → `prod`.


- **2026-11-28 (`v1.10.2-ambulantes-admin-dashboard-associacoes-kyc` — Fase 3 de 3 / Final da Reforma Completa da Vertical Ambulantes):**
  - **Menu Lateral, Rotas e Isolamento RBAC de 3 Categorias (`mototaxi` vs `carro` vs `ambulante`):**
    - `AdminLayout.tsx`: grupo **`Ambulantes`** estruturado com `Dashboard` (`/admin/ambulantes/dashboard`), `Produtos & Catálogo` (`/admin/ambulantes/produtos`, restrito a `operator`/`admin`/`super_admin` e oculto para `associacao`) e `Associação` (`/admin/ambulantes/associacao`); isolamento estrito entre gestores de associação de `mototaxi`, `carro` e `ambulante`.
    - `AdminRoute.tsx`, `AdminLoginPage.tsx` e `App.tsx`: `associationCategory` estendido para `"mototaxi" | "carro" | "ambulante"`, login de gestor `associacao` de Ambulantes roteando direto para `/admin/ambulantes/dashboard`, bloqueio cruzado redirecionando ao próprio dashboard, adição da rota `/admin/ambulantes/associacao` e remoção do import órfão `AdminAmbulantesCardapiosPage`.
  - **Reforma 100% Real do Dashboard (`AdminAmbulantesDashboardPage.tsx`):**
    - Eliminadas todas as leituras de tabelas inexistentes (`ambulante_pedidos`, `ambulante_cardapios_padrao`) e blocos estáticos/mockados (`topPraias`, `chartBars`, nota `5.0 ★` fixa); conectado 100% a `pedidos`, `pedido_itens`, `prestador_ambulante`, `ambulante_sessions`, `estoque_ambulante`, `produtos_padrao`, `pagamentos_split` (`service_type = 'ambulante'`) e `ambulante_avaliacoes`, com escopo automático `Visão da Associação · <Nome>` para gestores de associação, **Ambulantes Online por Praia**, **Top Produtos Vendidos** e **Alertas de Estoque Zerado**.
  - **Nova Página `AdminAmbulantesAssociacaoPage.tsx` (`/admin/ambulantes/associacao`):**
    - Conectada às RPCs `admin_get_ambulante_associacao_overview`, `admin_update_ambulante_associacao_dados` e `admin_send_ambulante_associacao_mass_message`; visão Superadmin com dropdown `Filtrar Associação` + resumo consolidado + coluna `Associação`; visão Associação com os 7 campos cadastrais + chips editáveis de `praias_atuacao`; tabela de ambulantes com `desde DD/MM/AAAA`, Praia de Referência, badge de **Status do Alvará** (`Verificado`, `Informado`, `Vencendo`, `Sem alvará`), status Online + itens em estoque e botão WhatsApp; Comunicado In-App em Massa com **3 Modelos Rápidos da Orla** (`Aviso de Clima / Ressaca`, `Assembleia da Praia`, `Aviso de Fiscalização / Alvará`).
  - **Integração nas Telas Transversais do Admin:**
    - `AdminKycListPage.tsx` e `AdminKycDetailPage.tsx`: listagem/filtro de `prestador_ambulante` (`Ambulantes`), exibição dos 3 documentos obrigatórios + bloco `Selos de Confiança & Estrutura (Informativos · Não Impeditivos)` + checkbox **`Alvará Verificado`** persistindo `kyc_status`, `kyc_notes` e `alvara_verificado` com auditoria e notificação in-app.
    - `AdminClientesPage.tsx` e `AdminClienteDetailPage.tsx`: filtro/selo `Ambulantes` e card de perfil convivendo com Mototáxi e Carros.
    - `AdminPaymentsPage.tsx`, `AdminPaymentDetailPage.tsx`, `AdminFinanceiroPage.tsx`, `AdminOperacoesPage.tsx` (correção de `is_active` → `is_online` em `ambulante_sessions`), `AdminDashboardPage.tsx`, `AdminDisputesPage.tsx` e `AdminSorteioTrabPage.tsx` consolidando dados reais de `Ambulantes`.
  - **Proteção preservada:** `isAdminVerticalEnabled('ambulantes') === true` no Admin em Produção/Homologação e `isVerticalEnabled('ambulantes') === false` no App público de Produção (`Em breve` + `VerticalRouteGuard`), preservando integralmente `AdminAmbulantesProdutosPage.tsx`.
  - **Validação & Release (`v1.10.2-ambulantes-admin-dashboard-associacoes-kyc`):** nova suíte `src/test/adminAmbulantesModule.test.tsx` (`5/5` PASS); `npx tsc --noEmit`, `npm test -- --run` e `npm run build` verdes, promovido em fast-forward `main` → `prod`.


- **2026-11-28 (`v1.11.0-diaristas-core-db-and-edge-functions` — Fase 1 de 3 da Reforma Completa da Vertical Diaristas):**
  - **Migração SQL Idempotente (`supabase/migrations/20261128120000_diaristas_vertical_foundation.sql`) aplicada em Homologação (`xqujubbqcfqxkfczbidq`) e Produção (`bfqidoduceusbqlnrsol`):**
    - **Versionamento e RLS estrita:** `diarista_perfis` (colunas KYC obrigatórias + selos opcionais não impeditivos `anos_experiencia`, `leva_kit_proprio`, `atende_pets`, `referencias_texto`, `antecedentes_photo_url`, `antecedentes_verificado`, `certificado_photo_url`, `mei_cnpj`; triggers `trg_guard_diarista_kyc` anti auto-aprovação/anti-online sem KYC e `trg_sync_diarista_kyc`), `diarista_agendamentos` (status expandido com `'paid'`, check-in/out, `diarista_snapshot`, colunas `pix_*`, Realtime), `diarista_materiais_padrao` (escrita exclusiva Admin), `diarista_materiais_precos_declarados` (escrita exclusiva dona/Admin) + `vw_diarista_materiais_media_7d`, `diarista_mensagens` (Realtime), `diarista_avaliacoes` (unique `(agendamento_id, reviewer_id)` + trigger de média) e `associations.bairros_atuacao text[]`.
    - **12 RPCs SECURITY DEFINER:** `submit_diarista_kyc`, `get_my_diarista_profile`, `create_diarista_agendamento` (anti *double-booking* com `pg_advisory_xact_lock`), `confirm_diarista_agendamento`, `checkin_diarista_agendamento` (validando data local em `America/Sao_Paulo`, eliminando bug UTC-3), `checkout_diarista_agendamento`, `cancel_diarista_agendamento`, `get_user_payment_history` e `admin_list_financial_transactions` (incluindo `LEFT JOIN diarista_agendamentos` sem regressão nas verticais existentes), e `admin_get_diarista_associacao_overview` / `admin_update_diarista_associacao_dados` / `admin_send_diarista_associacao_mass_message` (`categoria = 'diarista'`, isolamento estrito de 4 categorias).
  - **Correção Crítica das 3 Edge Functions (`--no-verify-jwt`) em Homologação e Produção:**
    - `payment-gateway`: removido apontamento legado `services_requests` → conectado a `public.diarista_agendamentos`, exigindo `status = 'completed'` (pagamento somente ao final), valor canônico server-side de `valor_total`, idempotência (`already_paid` + reuso PIX), suporte a `create_diarista_pix_charge` / `check_diarista_pix_status` / `verify_pix_payment` e descrição `"Diária UBT Diaristas <idCurto>"`.
    - `payment-webhook`: removido `services_requests` → baixa autoritativa em `public.diarista_agendamentos` (`status = 'paid'`, `pix_charge_status = 'approved'`, `paid_at`).
    - `admin-delete-client`: limpeza em cascata de `diarista_materiais_precos_declarados`, agendamentos não pagos (`status <> 'paid'`) e `diarista_perfis`.
  - **Validação & Release (`v1.11.0-diaristas-core-db-and-edge-functions`):** verificadas todas as 6 tabelas com RLS + Realtime + 12 RPCs nos dois bancos; execução real de `admin_list_financial_transactions()` em Produção (`4` linhas, `3` aprovadas, GMV R$ 6,40, `mototaxi`) e Homologação (`7` linhas, `3` aprovadas, GMV R$ 22,42, `diarista` + `mototaxi`) confirmou zero regressão; nova suíte `src/test/diaristasFoundationContract.test.ts` (`6/6` PASS); `npx tsc --noEmit`, `npm test -- --run` e `npm run build` verdes, promovido em fast-forward `main` → `prod`.
- **Reforma Completa da Vertical Diaristas — Fase 2 de 3 (`v1.11.1-diaristas-app-tomador-prestador-kyc` — App Tomador, App Diarista/KYC, Checkout Real ao Final, Chat, Avaliações e Extrato/PDF):**
  - **Remoção total de mocks, bugs e checkout legado:** eliminados o botão `[DEBUG] Simular Tomador: Mulher/Homem` e coordenadas fixas (`-23.432, -45.083`) em `DiaristasBuscaPage.tsx`, `AVALIACOES_MOCK` e código morto `showKitModal` em `DiaristaPerfilPage.tsx`, fallback silencioso em `localStorage` em `DiaristaAgendarPage.tsx`, payload PIX falso, cartões em `localStorage` e invocação da Edge Function legada `checkout` (HTTP 410) em `DiaristaAgendamentoPage.tsx`, `PRECOS_MATERIAIS` hardcoded em `DiaristaAgendaPage.tsx`, bug UTC-3 em `isToday` e mensagem prematura `"Você recebeu"` antes de `paid` em `DiaristaGerenciarPage.tsx`, além do split legado fabricado (`2% / 1,5% / 1,5% / 1%`) em `GerenciarPage.tsx` e `TransacaoDetailPage.tsx`.
  - **App do Tomador:** novo componente `src/components/diaristas/DiaristaTrustBadges.tsx` (selos não impeditivos + utilitários `getTodaySaoPauloIso` / `isTodayInSaoPaulo` em `America/Sao_Paulo`), busca real filtrando exclusivamente `is_online = true` e `kyc_status = 'approved'` com GPS real + `reverseGeocode` + Haversine, perfil com avaliações reais de `diarista_avaliacoes`, agendamento atômico via RPC `create_diarista_agendamento(...)` com tratamento de conflito *double-booking* (`23505`), acompanhamento em tempo real com cancelamento via `cancel_diarista_agendamento`, chat rápido real (`useDiaristaQuickMessages.ts` → `diarista_mensagens`), pagamento real **somente ao final (`completed`)** via `CheckoutUniversal` (`serviceType="diarista"`) + PIX (`create_diarista_pix_charge` / `check_diarista_pix_status`) e avaliação real em `diarista_avaliacoes`.
  - **App da Diarista & KYC:** `DiaristaOnboardingPage.tsx` conectado a `submit_diarista_kyc(...)` com 4 documentos obrigatórios no bucket `kyc-documents` (`diarista/<uid>/...`) e seção opcional não impeditiva de Selos de Confiança; gate de KYC em `useCurrentUser.ts` (`get_my_diarista_profile`), `PrestadorKycPending.tsx`, `PrestadorHome.tsx`, `ConfigServicosPage.tsx`, `DiaristaAgendaPage.tsx` e rota `/app/prestador/diaristas/kyc-pending` protegida por `VerticalRouteGuard vertical="diaristas"`; `DiaristaGerenciarPage.tsx` operando via RPCs (`confirm_diarista_agendamento`, `cancel_diarista_agendamento`, `checkin_diarista_agendamento`, `checkout_diarista_agendamento`), cronômetro persistido em `checkin_at`, cobrança PIX presencial em `completed` e exibição de recebimento apenas em `paid`.
  - **Extrato, PDF/WhatsApp e Visibilidade:** `PaymentHistoryService.ts`, `GerenciarPage.tsx` e `TransacaoDetailPage.tsx` integrados para `service_type === 'diarista'` (`Diária Diaristas UBT`) para Tomador e Diarista com split canônico 90/10 real de `pagamentos_split` e emissão de PDF/WhatsApp (`receiptPdf.ts`); `AppHome.tsx` exibe agendamentos ativos de `diarista_agendamentos` quando `isVerticalEnabled('diaristas') === true`, mantendo `"Em breve"` e `VerticalRouteGuard` intactos em Produção.
  - **Testes & Release (`v1.11.1-diaristas-app-tomador-prestador-kyc`):** nova suíte `src/test/diaristasAppFlow.test.tsx` (`6/6` PASS), `npx tsc --noEmit`, `npm test -- --run` e `npm run build` verdes, promovido via fast-forward `main` → `prod`.


- **2026-11-28 (`v1.11.2-diaristas-admin-dashboard-associacoes-kyc` — Fase 3 de 3 / Final da Reforma Completa da Vertical Diaristas):**
  - **Menu Lateral, Rotas e Isolamento RBAC de 4 Categorias (`mototaxi` vs `carro` vs `ambulante` vs `diarista`):**
    - `AdminLayout.tsx`: grupo **`Diaristas`** estruturado com `Dashboard` (`/admin/diaristas/dashboard`), `Materiais & Kit` (`/admin/diaristas/materiais`, restrito a `operator`/`admin`/`super_admin` e oculto para `associacao`) e `Associação` (`/admin/diaristas/associacao`); isolamento estrito entre gestores de associação das 4 categorias (`mototaxi`, `carro`, `ambulante`, `diarista`).
    - `AdminRoute.tsx`, `AdminLoginPage.tsx` e `App.tsx`: `associationCategory` estendido para `"mototaxi" | "carro" | "ambulante" | "diarista"`, login de gestor `associacao` de Diaristas roteando direto para `/admin/diaristas/dashboard`, bloqueio cruzado redirecionando ao próprio dashboard, adição da rota `/admin/diaristas/associacao`, preservação integral de `AdminDiaristasMateriaisPage.tsx` e remoção do import órfão `AdminDiaristasPage`.
  - **Reforma 100% Real do Dashboard (`AdminDiaristasDashboardPage.tsx`):**
    - Eliminados todos os mocks e hardcoded (`5.0 ★`, `100%`, filtro incorreto `status === 'pending'`, bairros genéricos); conectado 100% a `diarista_agendamentos`, `pagamentos_split` (`service_type = 'diarista'`), `diarista_perfis` e `diarista_avaliacoes`, adotando a identidade Dark Gamer/Bets (`#09090B`/`#121215`/`#00E676`), exibindo `"Sem avaliações"` quando vazio, taxa real de conclusão, status `pending_confirm`/`confirmed`/`in_progress`, **Diaristas & Demanda por Bairro** real e escopo automático `Visão da Associação · <Nome>` para gestores de associação.
  - **Nova Página `AdminDiaristasAssociacaoPage.tsx` (`/admin/diaristas/associacao`):**
    - Conectada às RPCs `admin_get_diarista_associacao_overview`, `admin_update_diarista_associacao_dados` e `admin_send_diarista_associacao_mass_message`; visão Superadmin com dropdown `Filtrar Associação` + resumo consolidado + coluna `Associação`; visão Associação com os 7 campos cadastrais + chips editáveis de `bairros_atuacao`; tabela de diaristas com `desde DD/MM/AAAA`, bairros atendidos, valor/m², badge de **Antecedentes** (`Antecedentes Verificados`, `Informado`, `Não informado`) + KYC, status Online + serviços realizados e botão WhatsApp; Comunicado In-App em Massa com **3 Modelos Rápidos** (`Tabela de Materiais / Referência`, `Assembleia da Associação`, `Boas Práticas & Segurança no Atendimento`).
  - **Integração nas Telas Transversais do Admin:**
    - `AdminKycListPage.tsx` e `AdminKycDetailPage.tsx`: listagem/filtro de `diarista_perfis` (`Diaristas`), exibição dos 4 documentos obrigatórios (`RG/CNH Frente`, `RG/CNH Verso`, `Selfie`, `Comprovante de Residência`) + 2 opcionais + bloco `Selos de Confiança & Experiência (Informativos · Não Impeditivos)` + checkbox **`Antecedentes Verificados`** persistindo `kyc_status`, `kyc_notes`/`kyc_rejection_reason` e `antecedentes_verificado` com auditoria e notificação in-app.
    - `AdminClientesPage.tsx` e `AdminClienteDetailPage.tsx`: filtro/selo `Diaristas` e card completo de perfil convivendo com Mototáxi, Carros e Ambulantes.
    - `AdminPaymentsPage.tsx`, `AdminPaymentDetailPage.tsx` (comprovante `Diária Diaristas UBT`), `AdminFinanceiroPage.tsx`, `AdminOperacoesPage.tsx` (correção de `status = 'pending'` → `['pending_confirm', 'confirmed', 'in_progress']`), `AdminDashboardPage.tsx` e `AdminDisputesPage.tsx` consolidando dados reais de `Diaristas`.
  - **Proteção preservada:** `isAdminVerticalEnabled('diaristas') === true` no Admin em Produção/Homologação e `isVerticalEnabled('diaristas') === false` no App público de Produção (`Em breve` + `VerticalRouteGuard`).
  - **Validação & Release (`v1.11.2-diaristas-admin-dashboard-associacoes-kyc`):** nova suíte `src/test/adminDiaristasModule.test.tsx` (`5/5` PASS); `npx tsc --noEmit`, `npm test -- --run` e `npm run build` verdes, promovido em fast-forward `main` → `prod`.


- **2026-11-28 (`v1.12.0-coco-security-db-rbac-hardening` — Fase 1 de 2 da Blindagem e Reforma de Côco & Cia):**
  - **Migração SQL Idempotente (`supabase/migrations/20261128160000_coco_security_db_hardening.sql`) aplicada em Homologação (`xqujubbqcfqxkfczbidq`) e Produção (`bfqidoduceusbqlnrsol`):**
    - **Versionamento & Realtime:** versionadas `public.coco_pontos` e `public.coco_colaboradores` com `CREATE TABLE IF NOT EXISTS`, publicadas `public.coco_pontos` e `public.coco_caminhoes` em `supabase_realtime`, e trancadas as tabelas legadas vazias `public.coco_agenda` e `public.coco_manuais` (`public.is_admin()`).
    - **Eliminação de `is_coco_admin()` (zero `user_metadata`):** removida `public.is_coco_admin()` e criadas as funções canônicas `SECURITY DEFINER` `public.is_coco_alta_gestao()` e `public.is_coco_operacional()` (com suporte a `super_admin`, `superadmin`, `admin`, `operator`, `cocoecia`, `cocoecia-dirigentes`, `cocoecia-colaborador`, vínculos em `coco_colaboradores` e contas legadas via `is_current_usuario`), atualizando `can_manage_coco_manuais()` e `is_coco_field_collaborator()`.
    - **Fechamento P0 de RLS e Storage:** removidas `Auth_Write_Coco_Config`, `Auth_Write_Coco_Caminhoes`, `Admin_Full_Access_coco_agenda`, `Admin_Full_Access_coco_manuais`, `Leitura pública permitida` (`coco_colaboradores`), `Leitura pública para coco_pontos`, `Cidadão insere, admin gerencia` e policies abertas do bucket `entidades`; adicionadas policies de escrita em `coco_agenda_bairros` (`is_coco_operacional()`), triggers anti auto-aprovação/anti-escalação (`trg_guard_coco_caminhoes_approval` e `trg_guard_coco_colaboradores_escalation`) e criado o bucket privado **`coco-pontos`** (limite 5 MB, upload restrito à pasta `<uid>/*`).
    - **RPCs blindadas:** `gerenciar_vinculo_colaborador_coco` bloqueando escalação para `alta_gestao` por colaboradores operacionais (`SQLSTATE 42501`), protegendo `super_admin`/`superadmin`/`admin` e gravando em `admin_audit_logs`; nova RPC `resolve_padrinho_by_vanity_slug(p_slug)` (`anon, authenticated`) para resolução segura de `/cadastro?ref=<slug>` (usuários + `coco_config.vanity_slug`).
  - **Blindagem de RBAC, Login e Edge Function (`App.tsx`, `AdminRoute.tsx`, `AdminLayout.tsx`, `AdminLoginPage.tsx`, `Login.tsx`, `admin-delete-client`):**
    - Removidos `"associacao"` e `"associacao_lider"` de todas as 8 rotas `/admin/coco/*` (zero acesso cruzado de associações de Mototáxi, Carros, Ambulantes ou Diaristas); aplicadas guardas `<VerticalRouteGuard vertical="coco_cia">` nas rotas públicas e administrativas de Côco & Cia.
    - Fim do lockout de `cocoecia-colaborador`: `AdminLoginPage.tsx`, `Login.tsx` e `AdminRoute.tsx` agora consultam `coco_colaboradores` aprovados e redirecionam `cocoecia-colaborador` diretamente para `/admin/coco/mapa-operacional` (e `cocoecia`/`cocoecia-dirigentes` para `/admin/coco`); `AdminLayout.tsx` exibe os 5 itens operacionais para colaborador e os 8 itens para Alta Gestão/Superadmin, sem flash inicial e com auto-expansão.
    - `admin-delete-client/index.ts` atualizada e implantada com `--no-verify-jwt` em Homologação e Produção para desvincular `coco_caminhoes.colaboradores_ids`/`prestador_id` e limpar `coco_pontos` pendentes do usuário removido.
  - **Validação & Release (`v1.12.0-coco-security-db-rbac-hardening`):** nova suíte `src/test/cocoSecurityAndRbac.test.tsx` (`5/5` PASS); verificação SQL ao vivo nos dois bancos (zero policies abertas, `is_coco_admin` removida, Realtime ativo, `coco_agenda_bairros` gravável, zero regressão financeira); `npx tsc --noEmit`, `npm test -- --run` e `npm run build` verdes, promovido via fast-forward `main` → `prod`.


- **2026-11-28 (`v1.12.1-coco-app-admin-realtime-and-cleanup` — Fase 2 de 2 / Final da Reforma de Côco & Cia):**
  - **App Tomador & Campo (Mapa Real, Storage Privado `coco-pontos`, Toasts e Zero Mocks):**
    - Novo utilitário `src/utils/cocoStorage.ts` (`uploadCocoPontoPhoto`, `resolveCocoPontoPhotoUrl` com signed URL e fallback legado, `stripHtmlToParagraphs`, `BAIRROS_UBATUBA_COCO`) e alinhamento canônico de IDs em `src/mocks/cocoMateriais.ts` (`plastico`, `vidro`, `papelao`, `latinhas`, `oleo`, `coco`, `eletronico`, `misto`).
    - `CocoPage.tsx`: removido `mapRef` legado de Leaflet (substituído por `<MapFlyTo>` em `<UBTMap>` + card flutuante de detalhes ao clicar em caminhões ou pontos); aba **Contribuir** 100% conectada a `public.coco_config` (`pix_key`, `missao`, `descricao`, `logo_url`) com cópia direta da Chave PIX (sem pagamento UBT), removendo `MOCK_COCO_CONFIG`, `"312 toneladas recicladas"` e `alert("Redes sociais em breve!")`; fotos enviadas ao bucket privado `coco-pontos` em vez de base64; remoção de `dangerouslySetInnerHTML`.
    - `CocoOnlinePage.tsx`: corrigidos toasts (`toastState.msg`), ampliado `isAdminOrGestao` (`super_admin`, `superadmin`, `cocoecia`) e renderizada a foto do ponto selecionado via signed URL.
    - `CocoSmartBanner.tsx` (guarda contra bairro vazio), `ConfigCocoPage.tsx` (remoção de código morto + consulta real de caminhões vinculados e 28 bairros), `AppHome.tsx` (pontos `aguardando` em `"PEDIDOS EM ANDAMENTO"`), `PrestadorHome.tsx` e `GuidedOnboarding.tsx` (respeitando `isVerticalEnabled("coco_cia")`).
  - **Reforma das 8 Telas Administrativas & Apadrinhamento Real (`?ref=<vanity_slug>`):**
    - `AdminCocoPage.tsx`: redesenhado em Dark Gamer/Bets (`#09090B`/`#121215`/`#00E676`) com KPIs 100% reais (Pontos Coletados/Aguardando, Cidadãos Únicos Atendidos, Caminhões Online/Aprovados, Colaboradores Ativos, Usuários Apadrinhados), eliminando heurística fictícia de kg (`parseFloat || 10`) e coluna inexistente `total_doacoes_reais`.
    - `AdminCocoMapa.tsx`: substituído o placeholder desativado por `<UBTMap>` real em tempo real (`coco_caminhoes` + `coco_pontos` via Realtime) com foto via signed URL ao clicar nos pins.
    - `AdminCocoAgenda.tsx`: eliminado o fallback em memória (`local-...`, `"salva localmente"`), persistindo 100% em `public.coco_agenda_bairros`.
    - `AdminCocoCaptacao.tsx` e `Cadastro.tsx`: `/cadastro?ref=<slug>` agora resolve o padrinho via RPC `resolve_padrinho_by_vanity_slug` gravando UUID válido em `usuarios.padrinho_id`, com contagem real exibida em Captação.
    - `AdminCocoFrota.tsx` (removido `UPDATE` direto em `usuarios`/`profiles` no `handleAprovar`), `AdminCocoColaboradores.tsx` (bloqueio na UI de criação/edição de `alta_gestao` para `cocoecia-colaborador` e remoção de `SELECT usuarios` amplo) e `AdminCocoSettings.tsx` (**corrigido bug destrutivo** que sobrescrevia `profiles`/`usuarios` do admin logado, liberado `canManagePix` para `super_admin`/`superadmin` e upload exclusivo no bucket `entidades`).
  - **Telas Transversais:** removido bloco legado quebrado `"Reciclagem"` de `AdminKycDetailPage.tsx`; integrado `coco_colaboradores` em `AdminClientesPage.tsx` e `AdminClienteDetailPage.tsx`; adicionada contagem Realtime de `coco_pontos` pendentes em `AdminOperacoesPage.tsx`; limpos mocks residuais e garantido rótulo `"Côco & Cia"` em `AdminFinanceiroPage.tsx`, `AdminPaymentDetailPage.tsx` e `PaymentHistoryService.ts`.
  - **Validação & Release (`v1.12.1-coco-app-admin-realtime-and-cleanup`):** nova suíte `src/test/cocoAppAndAdminFlow.test.tsx` (`7/7` PASS); `npx tsc --noEmit`, `npm test -- --run` e `npm run build` verdes, promovido via fast-forward `main` → `prod`.


- **2026-11-28 (`v1.13.0-referral-links-vanity-slug-and-toggle` — Correção Definitiva do Sistema de Link de Apadrinhamento `/:slug`, Fonte Única Côco & Cia e Toggle `referral_link_enabled`):**
  - **Migração SQL Idempotente (`supabase/migrations/20261128190000_referral_vanity_slug_and_toggle.sql`) aplicada em Homologação (`xqujubbqcfqxkfczbidq`) e Produção (`bfqidoduceusbqlnrsol`):**
    - Adicionada coluna `public.usuarios.referral_link_enabled boolean NOT NULL DEFAULT true` (100% dos usuários existentes ativos por padrão) + índice único parcial case-insensitive `idx_usuarios_referral_code_lower_unique`.
    - Criada coluna `public.coco_config.entidade_user_id uuid REFERENCES public.usuarios(id)` com backfill automático ligando a entidade oficial da Côco & Cia (`cocoeciacooperativa@gmail.com` em Produção e `cocoeciateste@gmail.com` em Homologação) e unificando `usuarios.referral_code = 'cocoecia'` ↔ `coco_config.vanity_slug = 'cocoecia'` via triggers bidirecionais (`trg_sync_usuario_referral_to_coco_config` e `trg_sync_coco_config_slug_to_usuario`).
    - Novas/atualizadas RPCs `SECURITY DEFINER`: `resolve_referral_slug_details(p_slug)` (retorna `{ found, allowed, padrinho_id, canonical_slug, display_name }` respeitando `referral_link_enabled`), `resolve_padrinho_by_vanity_slug(p_slug)` (retorna `NULL` quando desativado), `admin_update_user_referral_settings(p_user_id, p_referral_code, p_referral_link_enabled)` (valida formato, palavras reservadas, unicidade, permissão admin/alta gestão Côco & Cia e grava auditoria em `admin_audit_logs`) e `update_my_referral_slug(p_slug)` (proteção de palavras reservadas e unicidade).
  - **Resolução de URL Curta `/:slug` & Cadastro (`src/lib/referralLink.ts`, `src/pages/VanitySlugRedirectPage.tsx`, `src/App.tsx`, `src/pages/Cadastro.tsx`):**
    - Centralizado `buildReferralLink(slug, origin)` (`${origin}/${cleanSlug}`), `normalizeReferralSlug`, `isValidVanitySlugFormat` e `RESERVED_VANITY_SLUGS`.
    - Adicionada rota dinâmica `<Route path="/:slug" element={<VanitySlugRedirectPage />} />` antes do fallback `*` (`<NotFound />`): resolve via `resolve_referral_slug_details`, grava `sessionStorage("ubt_pending_ref")`, redireciona para `/cadastro?ref=<canonical_slug>`, exibe aviso limpo se `allowed === false` e retorna `<NotFound />` (404 real) para URLs inválidas/inexistentes.
    - `Cadastro.tsx` lê `?ref=` (ou `ubt_pending_ref`), valida via `resolve_referral_slug_details`, exibe selo de confirmação `"Convite de <nome> (@<slug>)"` quando ativo e vincula `padrinho_id` **exclusivamente** quando `allowed === true`.
  - **Unificação de Links e Toggle no Admin e no App (PF e PJ):**
    - `AdminClienteDetailPage.tsx` (CPF) e `AdminEntidadeDetailPage.tsx` (CNPJ): toggle **"Permitido link de apadrinhamento"** (`referral_link_enabled`, padrão `ON`) + badge `"Desativado"` + persistência via `admin_update_user_referral_settings` + URL curta via `buildReferralLink`.
    - `AdminCocoCaptacao.tsx` e `AdminCocoPage.tsx`: leitura e escrita unificadas na fonte única `usuarios` (via `coco_config.entidade_user_id`), exibição/cópia/WhatsApp/QR Code no formato curto `/${slug}` e banner quando o link estiver desativado.
    - `database.types.ts`, `useCurrentUser.ts`, `SouFundadorPage.tsx`, `ConfigPerfilPage.tsx`, `JaSouFundadorModal.tsx`, `WelcomeFundadorModal.tsx`, `IndicacaoPage.tsx`, `AtualizacaoCadastral.tsx`, `Index.tsx` e `SaibaMaisPage.tsx`: 100% unificados em `buildReferralLink`, respeitando `referral_link_enabled` na UI.
  - **Validação & Release (`v1.13.0-referral-links-vanity-slug-and-toggle`):** nova suíte `src/test/referralVanityLink.test.tsx` (`7/7` PASS); `npx tsc --noEmit`, `npm test -- --run` e `npm run build` verdes, promovido via fast-forward `main` → `prod`.


- **2026-11-28 (`v1.13.1-unified-cadastro-form-component` — Componentização e Unificação do Formulário Oficial de Cadastro `<CadastroForm />`):**
  - **Extração da Fonte Única de Verdade (`src/components/CadastroForm.tsx`):**
    - Extraído integralmente o formulário oficial de cadastro da Home (PF `Usuário` / PJ `Associação / ONG`, máscaras, validações Zod, termos legais LGPD, upsert em `waitlist` + `supabase.auth.signUp` + sincronização de `usuarios.padrinho_id`, confetes, modal `"Cadastro em Aprovação!"`, card pós-cadastro com link curto unificado `buildReferralLink` + WhatsApp + CTA PWA e `WelcomeFundadorModal`) para o componente reutilizável **`<CadastroForm />`** (export nomeado `CadastroForm` e export default; `src/components/FounderForm.tsx` mantido apenas como re-export de compatibilidade para `AtualizacaoCadastral.tsx` e `Waitlist.test.ts`).
    - **API de Props (`CadastroFormProps`):** `initialRefSlug?: string | null`, `variant?: "embedded" | "standalone"`, `onSuccess?: (result: { userId?: string | null; padrinhoId?: string | null; canonicalSlug?: string | null }) => void`, `className?: string`.
    - **Apadrinhamento embutido em qualquer página:** resolve automaticamente na ordem `initialRefSlug` → `?ref=` da URL → `sessionStorage("ubt_pending_ref")` via `resolve_referral_slug_details`, exibe selo integrado `Convite de <display_name> (@<canonical_slug>)`, grava `padrinho_id` (em `waitlist` e `usuarios`) exclusivamente quando `allowed === true`, limpa `ubt_pending_ref` após concluir e não bloqueia o cadastro quando `allowed === false`.
  - **Substituição em 100% das Páginas (Zero Duplicação):**
    - `src/pages/Index.tsx`: passou a renderizar `<CadastroForm variant="embedded" />` (removendo estado/modal/bloco pós-cadastro duplicados).
    - `src/pages/Cadastro.tsx`: removido 100% do formulário legado divergente (`"Morador / Turista | Mototaxista | Associação B2B"`), substituído por casca limpa em tema escuro `#09090B` com logo UBT, botão Voltar para Home, `<CadastroForm variant="standalone" />` e `<PublicFooter />`.
    - `src/pages/SaibaMaisPage.tsx`: passou a renderizar `<CadastroForm variant="embedded" />` (removendo duplicação idêntica à Home).
  - **Validação & Release (`v1.13.1-unified-cadastro-form-component`):** nova suíte `src/test/cadastroFormUnified.test.tsx` (`3/3` PASS) + atualização de `src/test/cocoAppAndAdminFlow.test.tsx` (`7/7` PASS) + `src/test/referralVanityLink.test.tsx` (`7/7` PASS); `npx tsc --noEmit`, `npm test -- --run` e `npm run build` verdes, promovido via fast-forward `main` → `prod`.


- **2026-11-28 (`v1.14.0-activation-journey-db-mp-vault` — Fase 1 de 2 da Trilha de Ativação Progressiva, Cofre KYC no BD e Contingência Real por OAuth Mercado Pago):**
  - **Migração SQL Idempotente (`supabase/migrations/20261129100000_activation_journey_kyc_vault_and_mp_contingency.sql`) aplicada e verificada em Homologação (`xqujubbqcfqxkfczbidq`) e Produção (`bfqidoduceusbqlnrsol`):**
    - **Cofre Unificado de Documentos KYC (`public.kyc_profiles`):** adicionadas 13 colunas reaproveitáveis (`cpf`, `telefone`, `chave_pix`, `gender`, `rg_cnh_frente_url`, `rg_cnh_verso_url`, `cnh_numero`, `cnh_categoria`, `cnh_frente_url`, `cnh_verso_url`, `selfie_url`, `comprovante_residencia_url`, `mei_cnpj`), índice único por `user_id` (`idx_kyc_profiles_user_id_unique`), backfill idempotente (`9` registros populados em Homologação, `11` em Produção; `cnh_frente_url`/`cnh_verso_url` restritos a Mototáxi/Carros) e triggers automáticos `sync_provider_docs_to_kyc_vault()` anexados às 4 tabelas de prestadores (`prestador_mototaxi`, `prestador_carro`, `prestador_ambulante`, `diarista_perfis`).
    - **Associações:** adicionada coluna `public.associations.marketplace_account_id uuid REFERENCES public.marketplace_accounts(id) ON DELETE SET NULL` preservando `pix_key` (Homol) e `chave_pix` (Prod).
    - **5 RPCs / Triggers Canônicos (`SECURITY DEFINER`):** `get_my_activation_status()`, `get_my_kyc_vault()`, `usuario_possui_mp_conectado(p_user_id)`, `release_my_godparent_contingency(p_user_id)`, atualização de `resolve_godparent_split_contingency()` para exigir OAuth Mercado Pago `CONNECTED` (Opção A) e `obter_resumo_financeiro_apadrinhamento(p_padrinho_id)` expondo `mp_connected`.
  - **Edge Function `payment-gateway` implantada com `--no-verify-jwt` em Homologação e Produção:**
    - `exchange_oauth_code` agora sincroniza `usuarios.possui_mercadopago = true` e invoca `release_my_godparent_contingency(canonicalUserId)` (não bloqueante) para liberar automaticamente comissões contingenciadas após o vínculo OAuth; `resolveGodparentSplitContext` alinhado a `marketplace_accounts.status = 'CONNECTED'`.
  - **Frontend — Home 1 Passo por Vez & Conexão Guiada Mercado Pago:**
    - `src/hooks/useActivationStatus.ts`: hook centralizado com cache leve e `clearActivationStatusCache()` consumindo `get_my_activation_status()`.
    - `src/components/ActivationNextStepCard.tsx`: card Dark Gamer/Bets exibindo **somente a próxima missão pendente** (`Passo 2 de 3` → `Passo 3 de 3` → oculto ao concluir), montado em `AppHome.tsx` e `PrestadorHome.tsx`.
    - `src/components/MercadoPagoConnectModal.tsx`: fluxo guiado *"Você já tem conta no Mercado Pago?"* (caminho "Sim" chama `get_oauth_url` preservando `/app/config/financeiro` como `redirect_uri`; caminho "Não" exibe aviso transparente obrigatório *"A UBT Serviços não é uma empresa do Mercado Pago..."*, link oficial de cadastro e botão *"Já criei minha conta, vincular agora"*).
    - `ConfigFinanceiroPage.tsx` e `AtualizacaoCadastral.tsx`: suporte a retorno automático (`ubt_mp_return_to` no `sessionStorage` e `?returnTo=` na URL) devolvendo o usuário à Home com cache invalidado.
  - **Validação & Release (`v1.14.0-activation-journey-db-mp-vault`):** nova suíte `src/test/activationJourney.test.tsx` (`5/5` PASS); `admin_list_financial_transactions()` verificado em Produção (`4` registros, `3` aprovados, GMV R$ 6,40); `npx tsc --noEmit`, `npm test -- --run` e `npm run build` verdes, promovido via fast-forward `main` → `prod`.


- **2026-11-28 (`v1.14.1-activation-kyc-vault-gates-and-option-a` — Fase 2 de 2 / Final da Trilha de Ativação Progressiva):**
  - **Micro-migration Idempotente (`supabase/migrations/20261129110000_association_mp_status_rpc.sql`) aplicada em Homologação (`xqujubbqcfqxkfczbidq`) e Produção (`bfqidoduceusbqlnrsol`):**
    - Criada RPC `SECURITY DEFINER` `public.get_association_mp_status(p_associacao_id uuid)` para leitura segura sob RLS do status de vínculo Mercado Pago da Associação (`associations.marketplace_account_id` ou conta `CONNECTED` do `gestor_user_id`), sem expor tokens e preservando integralmente o contrato das 4 RPCs `admin_get_*_associacao_overview`.
  - **Cofre KYC Reaproveitado Automaticamente nos 4 Onboardings (Passo 4):**
    - Criados `src/hooks/useKycVault.ts` (`get_my_kyc_vault()`) e `src/components/KycReusedDocBadge.tsx` (selo `✓ Reaproveitado do seu cadastro` + botão `Substituir arquivo`).
    - **Regra estrita de segurança CNH vs RG:** `PrestadorMototaxiOnboarding.tsx` e `PrestadorCarroOnboarding.tsx` pré-carregam apenas `cpf`, `gender`, `cnh_categoria`, `cnh_frente_url`, `cnh_verso_url` e `selfie_url` (**nunca** `rg_cnh_*` oriundo de Ambulantes/Diaristas); `AmbulantesOnboardingPage.tsx` e `DiaristaOnboardingPage.tsx` pré-carregam `nome`, `cpf`, `telefone`, `chave_pix`, `gender`, `mei_cnpj`, `rg_cnh_frente_url || cnh_frente_url`, `rg_cnh_verso_url || cnh_verso_url`, `selfie_url` e `comprovante_residencia_url`, permitindo submissão sem re-upload obrigatório.
  - **Gate de Ativação para Prestadores (`src/components/ProviderActivationGate.tsx`):**
    - Aplicado em `src/App.tsx` exclusivamente nas 10 rotas de onboarding/config/online das 4 verticais transacionais (Mototáxi, Carros, Ambulantes e Diaristas), direcionando 1 passo por vez (Passo 2 → `/atualizacao-cadastral?returnTo=...`; Passo 3 → `<MercadoPagoConnectModal />`), **sem nunca bloquear Tomador nem Côco & Cia**.
  - **Opção A no Apadrinhamento & Status MP nas 4 Associações:**
    - `SouFundadorPage.tsx` e `ConfigPerfilPage.tsx`: link `/slug` permanece 100% copiável/compartilhável antes do Passo 3, com aviso discreto de comissões reservadas e CTA direto para `<MercadoPagoConnectModal />`.
    - `GerenciarPage.tsx`: alerta de contingência alinhado ao campo real `mp_connected` de `obter_resumo_financeiro_apadrinhamento`, exibindo valor retido e CTA direto para liberar automaticamente via OAuth.
    - `src/components/admin/AssociationMpStatusBanner.tsx`: montado em `AdminMototaxiAssociacaoPage.tsx`, `AdminCarrosAssociacaoPage.tsx`, `AdminAmbulantesAssociacaoPage.tsx` e `AdminDiaristasAssociacaoPage.tsx`.
  - **Validação & Release (`v1.14.1-activation-kyc-vault-gates-and-option-a`):** nova suíte `src/test/activationPhase2VaultAndGates.test.tsx` (`5/5` PASS); `npx tsc --noEmit`, `npm test -- --run` e `npm run build` verdes, promovido via fast-forward `main` → `prod`.


- **2026-11-29 (`v1.15.0-ledger-split-75-05-and-card-fee-grossup` — Fase 1 de 3 da Nova Arquitetura Financeira: Configuração Parametrizável, Livro-Razão Imutável do Split 7,5% + 5×0,5%, Resolução Automática de Associação e Taxa de Cartão por Gross-Up):**
  - **Migração SQL Idempotente (`supabase/migrations/20261129150000_financial_ledger_split_and_card_fee.sql`) aplicada e validada em Homologação (`xqujubbqcfqxkfczbidq`) e Produção (`bfqidoduceusbqlnrsol`):**
    - **Configuração Financeira Única (`public.platform_financial_settings`):** tabela singleton (`id = 1`) com RLS (`SELECT` público para leitura das taxas/regras; `UPDATE`/`INSERT` restritos a `public.is_admin()`), semeada com `ubt_total_fee_percent = 10.00`, `ubt_profit_percent = 7.50`, 5 fatias de `0.50%` (`premio_trabalhador`, `premio_consumidor`, `godparent_tomador`, `godparent_prestador`, `associacao`), `credit_card_fee_percent = 4.99`, `min_payout_amount = 0.00` e dias úteis `10` (prêmios/caixinhas) e `15` (padrinhos, associações e restos), mais trigger `trg_log_platform_financial_settings_update` gravando `'settings_updated'` em Compliance.
    - **Padronização de Chave Pix em `public.associations`:** garantidas `chave_pix` e `tipo_chave_pix` em ambos os bancos com backfill automático de `pix_key` em Homologação (`3/3` associações preenchidas) preservando `pix_key` para zero quebra de queries legadas.
    - **Colunas de Transparência em `public.pagamentos_split`:** adicionadas `base_amount`, `card_fee_amount`, `charged_amount`, `card_fee_percent_applied` e `status_repasse_entity`, preservando integralmente `total_amount` e `admin_list_financial_transactions()` (Produção: `4` transações, `3` aprovadas, GMV R$ 6,40, zero regressão).
    - **Livro-Razão Imutável (`public.split_ledger_entries`) + Data Útil + Compliance Append-Only (`public.financial_compliance_logs`):** criada função pura `public.calc_next_business_day(p_year, p_month, p_day)` (sábado +2d → segunda; domingo +1d → segunda), tabela `split_ledger_entries` com `UNIQUE(pagamento_id, role_origem)` e RLS admin/beneficiário, tabela `financial_compliance_logs` protegida por trigger `BEFORE UPDATE OR DELETE` (`SQLSTATE 42501`, append-only), RPC `populate_split_ledger_for_payment(p_pagamento_id)` fechando exatamente `SUM(amount) = round(base_amount * 0.10, 2)` com ajuste de arredondamento exclusivamente em `ubt-lucro` e roteamento automático de ausência para `"Caixinha Desapadrinhados"` / `"Caixinha Sem Associação de Trabalhadores"`, RPC `reverse_split_ledger_for_payment` + trigger `trg_sync_split_ledger_on_payment_status` para estornos (`cancelado_estorno` + `chargeback_reversed`), RPC pública `get_public_checkout_fee_config()` (`anon, authenticated`) e backfill idempotente (`18` lançamentos em Homologação e `18` em Produção, 100% com fechamento exato no centavo).
  - **Edge Functions `payment-gateway` & `payment-webhook` implantadas com `--no-verify-jwt` em Homologação e Produção:**
    - `payment-gateway`: lê `platform_financial_settings`, aplica gross-up no Cartão de Crédito (`charged_amount = round_cents(base_amount / (1 - cardFeePercent / 100))`, `card_fee_amount = charged_amount - base_amount`), mantém PIX no valor base (`card_fee_amount = 0`), envia `application_fee = +(base_amount * 0.10).toFixed(2)` ao Mercado Pago preservando 90% líquidos ao Prestador e 10% íntegros à UBT, resolve automaticamente a associação do prestador (`usuarios.associacao_id` / `provider_associations`) gravando `entity_id`, `entity_amount` e `status_repasse_entity`, e invoca `populate_split_ledger_for_payment` na aprovação síncrona e na verificação PIX.
    - `payment-webhook`: invoca `populate_split_ledger_for_payment` na confirmação `approved` e `reverse_split_ledger_for_payment` em `refunded`/`cancelled`/`charged_back`.
  - **Frontend — Checkout Transparente (PIX vs. Cartão de Crédito — Lei 13.455/2017):**
    - Criados `src/lib/checkoutPricing.ts` (`calculateCheckoutBreakdown` puro em centavos), `src/hooks/useCheckoutFeeConfig.ts` (`get_public_checkout_fee_config` com fallback `4.99%`) e `src/components/Payment/CheckoutPriceTransparencyCard.tsx`.
    - Atualizados `CheckoutUniversal.tsx`, `MototaxiTomador.tsx`, `CarroTomador.tsx`, `AmbulantePedidoPage.tsx`, `DiaristaAgendamentoPage.tsx`, `PrestadorMototaxiActive.tsx` e `PrestadorCarroActive.tsx`: PIX exibe `Valor do serviço` + selo verde **`Sem acréscimo`**; Cartão de Crédito discrimina `Valor do serviço`, `Taxa do cartão de crédito (X,XX%): + R$ X,XX` e **`Total no cartão: R$ YY,YY`** antes do botão Pagar, enviando `base_amount` + `payment_method` para recálculo autoritativo no backend.
  - **Validação & Release (`v1.15.0-ledger-split-75-05-and-card-fee-grossup`):** nova suíte `src/test/financialLedgerAndCardFee.test.tsx` (`11/11` PASS; total `46/46` arquivos, `375/375` testes PASS); `npx tsc --noEmit`, `npm test -- --run`, `npm run build` e varredura de segredos verdes, promovido via fast-forward `main` → `prod`.



- **2026-12-02 (`v1.15.1-zero-friction-pix-trilha-and-audit-contingency` — Fase 2 de 3 da Nova Arquitetura Financeira: Trilha Zero-Atrito com Chave Pix para Padrinhos e Associações, Trava de Auditoria `aguardando_auditoria` e OAuth Mercado Pago Exclusivo para Prestadores):**
  - **Migração SQL Idempotente (`supabase/migrations/20261129170000_pix_zero_friction_and_audit_contingency.sql`) aplicada e validada em Homologação (`xqujubbqcfqxkfczbidq`) e Produção (`bfqidoduceusbqlnrsol`):**
    - **Chave Pix & Trava de Auditoria (`public.usuario_possui_chave_pix`, `public.normalize_pix_key_type`, `public.release_user_pix_contingency_to_audit`, `public.save_my_pix_key`):** salva `usuarios.chave_pix` + `tipo_chave_pix` (espelhando `profiles.pix_key`), promove automaticamente lançamentos `contingenciado` em `public.split_ledger_entries` para **`aguardando_auditoria`** (exigindo conferência humana antes do repasse do dia 15) e grava log amigável append-only em `public.financial_compliance_logs` (`event_type = 'contingency_released'`).
    - **Triggers Automáticos de Contingência por Chave Pix:** `trg_usuarios_pix_release_contingency` (`AFTER UPDATE OF chave_pix ON public.usuarios`) e `trg_associations_pix_release_contingency` (`AFTER UPDATE OF chave_pix ON public.associations` via `release_association_pix_contingency_to_audit`), cobrindo atualizações diretas via `AtualizacaoCadastral`, `ConfigPerfilPage` e Admin; `resolve_godparent_split_contingency()` e `release_my_godparent_contingency()` realinhados a `usuario_possui_chave_pix()` sem exigir OAuth Mercado Pago para Padrinhos.
    - **RPCs de Estado & Associações:** `get_my_activation_status()` agora separa `next_step` (`complementary` → `pix` → `completed`) de `provider_next_step` (`complementary` → `mercadopago` → `completed`) expondo `has_pix_key`, `chave_pix`, `tipo_chave_pix` e `step3_pix_done`; `obter_resumo_financeiro_apadrinhamento(p_padrinho_id)` agrega totais reais de `split_ledger_entries` (`total_contingenciado`, `total_aguardando_auditoria`, `total_pendente_repasse`, `total_pago`, `proxima_data_repasse`); criadas `get_association_pix_status(p_associacao_id)` e `admin_update_association_pix_key(p_associacao_id, p_chave_pix, p_tipo_chave_pix)` (restrita a admin/super_admin/gestor_user_id, espelhando `pix_key` quando existente e gravando log em `financial_compliance_logs`).
  - **Edge Function `payment-gateway` implantada com `--no-verify-jwt` em Homologação e Produção:**
    - `resolveGodparentSplitContext` atualizado para validar `usuarios.chave_pix` dos padrinhos (100% alinhado a `split_ledger_entries`), mantendo OAuth Mercado Pago (`get_oauth_url` / `exchange_oauth_code`) intacto para Prestadores (90%).
  - **Frontend — Trilha Zero-Atrito, `<PixKeyQuickModal />`, Apadrinhamento e 4 Telas de Associação:**
    - Criado `src/components/PixKeyQuickModal.tsx` (Dark Gamer/Bets, seletor CPF/CNPJ/E-mail/Telefone/Chave Aleatória, validação, aviso de titularidade e fechamento dia 15, chamada a `save_my_pix_key`, limpeza do cache de ativação e feedback imediato de envio para auditoria).
    - `useActivationStatus.ts` e `ActivationNextStepCard.tsx` (`mode?: "general" | "provider"`): `AppHome` (`mode="general"`) orienta Passo 3 para **Chave Pix** sem jamais mencionar Mercado Pago; `PrestadorHome` (`mode="provider"`) e `ProviderActivationGate` preservam 100% da exigência de **Mercado Pago OAuth** + `<MercadoPagoConnectModal />`.
    - `SouFundadorPage.tsx` e `ConfigPerfilPage.tsx`: aviso discreto baseado em `!has_pix_key` mantendo link `/slug` 100% liberado e abrindo `<PixKeyQuickModal />`.
    - `GerenciarPage.tsx`: painel de apadrinhamento exibindo os 4 estados claros do ledger (**Reservado sem Chave Pix**, **Em Auditoria Financeira (dia 15)** com explicação transparente, **Previsto para o Dia 15** com data e **Já Recebido**).
    - `src/components/admin/AssociationPixStatusBanner.tsx` (com re-export compatível em `AssociationMpStatusBanner.tsx`) montado nas 4 telas de Associação (`AdminMototaxiAssociacaoPage`, `AdminCarrosAssociacaoPage`, `AdminAmbulantesAssociacaoPage`, `AdminDiaristasAssociacaoPage`), exibindo alerta âmbar + cadastro inline via `admin_update_association_pix_key` ou badge verde **`Chave Pix Configurada · Repasse Dia 15`**.
  - **Validação & Release (`v1.15.1-zero-friction-pix-trilha-and-audit-contingency`):** nova suíte `src/test/pixZeroFrictionAndAudit.test.tsx` (`6/6` PASS; total `47/47` arquivos, `381/381` testes PASS); `npx tsc --noEmit`, `npm test -- --run`, `npm run build` e varredura de segredos verdes; zero regressão em Produção (`admin_list_financial_transactions()` = `4`, `split_ledger_entries` = `18`); promovido via fast-forward `main` → `prod`.


- **2026-12-02 (`v1.15.2-admin-payout-closing-and-compliance-log` — Fase 3 de 3 / Final da Nova Arquitetura Financeira: Painel Operacional de Fechamento & Repasses Assistido, Dossiê de Auditoria, Configurador de Piso/Taxas e Feed Amigável em Compliance & Risco):**
  - **Migração SQL Idempotente (`supabase/migrations/20261129190000_admin_payout_closing_and_compliance.sql`) aplicada e validada ao vivo em Homologação (`xqujubbqcfqxkfczbidq`) e Produção (`bfqidoduceusbqlnrsol`):**
    - Criadas as 6 RPCs `SECURITY DEFINER` restritas a `public.is_admin()`:
      1. `public.admin_list_payout_closing(p_competencia, p_categoria, p_tipo_repasse, p_status, p_search, p_sort_by, p_sort_dir)`: consolida `public.split_ledger_entries` (excluindo `ubt-lucro` e `cancelado_estorno`), cruza `usuarios` e `associations` em tempo real para `chave_pix`, `tipo_chave_pix` e documento (`cpf`/`cnpj`), aplica whitelist estrita de `ORDER BY`, compara com `platform_financial_settings.min_payout_amount` (`below_min_payout`) e retorna `settings`, `competencias`, `kpis` e `rows` (validado ao vivo: Homologação `8` grupos consolidados / Produção `4` grupos consolidados, `has_ubt_lucro_in_rows = false`).
      2. `public.admin_get_payout_group_details(p_entry_ids)`: retorna composição detalhada linha a linha dos lançamentos + `pagamentos_split` para o Dossiê de Auditoria.
      3. `public.admin_confirm_payout_group(p_entry_ids, p_e2e_comprovante, p_notes)`: bloqueia estorno/contingência/retenção, marca lançamentos elegíveis como `'pago'` com `paid_at`, `paid_by` e `e2e_comprovante`, espelha `'pago'` em `pagamentos_split` e grava log amigável `'payout_confirmed'` em `financial_compliance_logs` + trilha em `admin_audit_logs` (validado via prova atômica com rollback em Homologação, zero resíduos).
      4. `public.admin_set_payout_group_compliance_hold(p_entry_ids, p_hold, p_reason)`: bloqueia repasses (`'retido_compliance'` + `'audit_blocked'`) exigindo motivo mínimo de 5 caracteres ou libera de volta para `'pendente'` (`'audit_approved'`).
      5. `public.admin_update_financial_settings(p_min_payout_amount, p_credit_card_fee_percent, p_caixinhas_payout_day, p_third_party_payout_day)`: atualiza `platform_financial_settings (id = 1)` com validação de limites e auditoria automática `'settings_updated'` em `financial_compliance_logs` + `admin_audit_logs`.
      6. `public.admin_list_financial_compliance_logs(p_event_type, p_competencia, p_search, p_limit)`: retorna feed append-only ordenado por `created_at DESC` com totalizador por `event_type`.
  - **Frontend — Painel `Admin → Financeiro → Fechamento & Repasses` (`/admin/financeiro/fechamento`):**
    - Criada `src/pages/admin/AdminFechamentoRepassesPage.tsx` (tema Dark Gamer/Bets `#09090B` / `#121215` / `#00E676`), registrada em `App.tsx`, adicionada ao grupo **Financeiro** em `src/layouts/AdminLayout.tsx` e com atalho direto no topo de `AdminFinanceiroPage.tsx`.
    - Contém cabeçalho com seletor de competência, atalho para Logs de Compliance, modal **Configurar Piso & Taxas** (`admin_update_financial_settings`), **Exportar CSV** (pronto para conciliação contábil e futura integração CNAB/Pix em lote), 4 cards KPI (Dia 10 Caixinhas, Dia 15 Pix & Restos, Aguardando Auditoria/Contingenciado, Já Repassado), barra completa de filtros (busca, 6 categorias exatas, tipo `pix`/`caixinhas`, status e ordenação) e tabela com **todas as 8 colunas obrigatórias** e cabeçalhos clicáveis (`ORDER BY` asc/desc): *Nome Usuário*, *Valor Consolidado* (com cópia rápida), *Qtd. Serviços* (abre Modal Dossiê de Auditoria), *Data Prevista* (Dia 10/Dia 15), *Categoria*, *Tipo de Repasse*, *Chave-Pix* (botão **Copiar** em 1 clique / nome da caixinha MP) e *Repasse Feito (Checkbox)* abrindo **Modal de Confirmação Assistida** com comprovante/E2E e opção de retenção para Compliance.
  - **Frontend — Feed Amigável em `Compliance & Risco` (`/admin/compliance/logs-financeiros`):**
    - Criados `src/components/admin/FinancialComplianceLogFeed.tsx` e `src/pages/admin/AdminComplianceLogsFinanceirosPage.tsx`, vinculados ao grupo **Compliance & Risco** em `AdminLayout.tsx` com filtros por tipo de evento, competência, busca textual, datas em `America/Sao_Paulo` e exportação CSV.
  - **Validação & Release (`v1.15.2-admin-payout-closing-and-compliance-log`):** nova suíte `src/test/adminPayoutClosingAndCompliance.test.tsx` (`4/4` PASS; total `48/48` arquivos, `385/385` testes PASS); `npx tsc --noEmit`, `npm test -- --run`, `npm run build` e varredura de segredos verdes; zero regressão em Produção (`admin_list_financial_transactions()` = `4`, `SHOW_PUBLIC_LOGIN_BUTTON = false`); promovido via fast-forward `main` → `prod`.



- **2026-12-03 (`v1.16.0-unified-login-roles-and-assoc-matrix` — Fase 1 de 2 da Nova Arquitetura de Acessos, Login Único `/login` e Matriz N:N de Associações):**
  - **Migração SQL Idempotente (`supabase/migrations/20261203120000_unified_roles_and_association_matrix.sql`) aplicada e validada ao vivo em Homologação (`xqujubbqcfqxkfczbidq`) e Produção (`bfqidoduceusbqlnrsol`):**
    - **7 Roles Globais Oficiais (`public.usuarios.role`, Fonte Única de Verdade sincronizada com `public.profiles.role`):** `usuario` (unifica os antigos `tomador`, `prestador`, `user`, `associacao*` e `cocoecia*`), `super_admin`, `admin`, `financeiro`, `operator`, `moderador` e `marketing`, protegidas por `CHECK` constraint limpa, trigger defensivo `trg_normalize_global_role` e `0` divergências entre `usuarios.role` e `profiles.role` em ambos os ambientes (Homologação: `12 usuario`, `1 admin`, `1 super_admin`; Produção: `12 usuario`, `1 super_admin`).
    - **Matriz N:N de Associações (`public.association_memberships`) + Trava Estrita de Nicho + Coleta Seletiva (`Côco & Cia`):** criada tabela `association_memberships` (`gestao`, `gerencia`, `colaborador`) com índice parcial único `idx_assoc_memberships_user_categoria_active` (`UNIQUE (user_id, categoria) WHERE is_active = true`), tabela de auditoria/troca de associação `public.association_unlink_requests`, oficialização da **Côco & Cia** em `public.associations` (`categoria = 'coleta_seletiva'`, `slug = 'cocoecia'`) com backfill automático de gestores e colaboradores (Homologação: `cocoeciateste@gmail.com` como `gestao` + `fepasantander@gmail.com` como `colaborador`; Produção: `cocoeciacooperativa@gmail.com` como `gestao`), e atualização de `handle_new_user()`, `sync_waitlist_to_usuarios()` e `trg_associations_sync_gestor_membership` para auto-vincular novas associações PJ como `gestao`.
    - **8 Funções/RPCs `SECURITY DEFINER`:** `is_strict_super_admin()`, `has_association_role(...)`, `get_my_access_context()` (payload único com `is_cnpj`, `global_role`, `has_admin_access`, `has_app_access`, `memberships` e `pending_unlink_requests`), `admin_update_user_role()`, `admin_upsert_association_membership()` (retornando `NICHE_CONFLICT` amigável com nome da associação atual e alvo), `admin_remove_association_membership()`, `request_association_unlink()` e `admin_resolve_association_unlink()` — validadas ao vivo em Homologação via prova atômica com rollback (zero resíduos).
  - **Login Único (`/login`), Separação Estrita CPF vs. CNPJ e Switchers:**
    - Removida `src/pages/admin/AdminLoginPage.tsx`; `/admin/login` redireciona `<Navigate to="/login" replace />`; `AdminRoute`, logout do `AdminLayout` e `useCurrentUser` apontam exclusivamente para `/login`; rotas legadas `/app/associacao/*` e `/admin/associacao/dashboard` redirecionam via `LegacyAssociacaoRedirect` para o `AdminLayout` oficial da categoria.
    - Criados `src/lib/accessControl.ts`, `src/hooks/useAccessContext.ts` e `src/components/AreaSwitcherDropdown.tsx`.
    - **CPF (PF):** sempre cai em `/app/home` após login; se `has_admin_access`, exibe aba mobile **`Admin`** (`BottomNav` / `BottomNavLight`, abrindo seletor de áreas quando houver múltiplas áreas) e dropdown desktop `<AreaSwitcherDropdown />` no topo (`AppHome`, `PrestadorHome` e `AdminLayout`).
    - **CNPJ (PJ):** `has_app_access = false`; sempre cai direto na sua área Admin, é redirecionado para fora de `/app/*` por `LgpdGuard` e `AppHome`, e nunca visualiza a opção `App (Visão Usuário)` no switcher.
  - **Reorganização do `AdminLayout` & Gestão de Roles/Associações:**
    - Menu lateral reorganizado com **Comunicação & Marketing** (`/admin/conteudo`, `/admin/mensageria`), **Financeiro** (agora contendo **Logs Financeiros** `/admin/compliance/logs-financeiros`), **Compliance & Risco** (sem Logs Financeiros), **Wiki** (grupo exclusivo de `super_admin`, `admin`, `marketing` e `moderador`), **Sistema & Config** (exclusivo de `super_admin`), **Operações & Entidades** (com Waitlist) e os 5 grupos de categorias (com **`Côco & Cia`** renomeado para **`Coleta Seletiva`**) + banner superior **`Área Administrativa da Associação <Nome>`** com badge do papel na associação.
    - Criados `src/components/admin/UserRoleSelect.tsx` e `src/components/admin/UserAssociationMembershipModal.tsx` (com alerta de `NICHE_CONFLICT` + botão **`Solicitar Desvinculação de <Associação>`**) integrados em `AdminClientesPage.tsx` (PF) e `AdminEntidadesPage.tsx` (PJ).
  - **Validação & Release (`v1.16.0-unified-login-roles-and-assoc-matrix`):** nova suíte `src/test/unifiedLoginAndAssocMatrix.test.tsx` (`6/6` PASS; total `49/49` arquivos, `391/391` testes PASS); `npx tsc --noEmit`, `npm test -- --run`, `npm run build` e varredura de segredos verdes; zero regressão em `SHOW_PUBLIC_LOGIN_BUTTON = false` e flags de verticais; promovido via fast-forward `main` → `prod`.



- **2026-12-03 (`v1.16.1-assoc-collaborators-and-granular-guards` — Fase 2 de 2 / Final da Arquitetura de Acessos e Matriz de Associações: Aba `Colaboradores` + Fila de Desvinculação nas 5 Categorias, Travas Granulares e Isolamento Estrito por `associacao_id`):**
  - **Migração SQL Idempotente (`supabase/migrations/20261203160000_assoc_collaborators_rpcs_and_strict_isolation.sql`) aplicada e validada ao vivo em Homologação (`xqujubbqcfqxkfczbidq`) e Produção (`bfqidoduceusbqlnrsol`):**
    - Criados helpers canônicos `public.is_admin_or_super_admin()` (somente `super_admin`/`admin`, excluindo `operator`), `public.has_association_role(p_associacao_id, p_roles)`, `public.mask_cpf_center(p_cpf)` e `public._resolve_caller_assoc_context_for_category(p_categoria)`.
    - Criadas as 2 novas RPCs `SECURITY DEFINER`:
      1. `public.admin_list_association_collaborators(p_categoria, p_associacao_id)`: impõe isolamento estrito por `associacao_id` (membro da Associação X recebe `42501` ao tentar consultar Associação Y), mascara CPF central para `colaborador`/`operator` e retorna `{ associacao, caller_effective_role, collaborators, unlink_requests, associations_options }`.
      2. `public.admin_search_users_for_association(p_query, p_associacao_id)`: restrita a `super_admin`, `admin`, `gestao` e `gerencia` da própria associação (bloqueada para `colaborador`/`operator`), retornando até 15 candidatos com detecção imediata de vínculo no mesmo nicho.
    - Hierarquia rígida consolidada em `admin_upsert_association_membership` (com reativação segura sob índice parcial único `WHERE is_active = true`), `admin_remove_association_membership`, `request_association_unlink` e `admin_resolve_association_unlink` (`super_admin`/`admin` global > `gestao` na própria associação > `gerencia` exclusivamente sobre `colaborador` > `colaborador`/`operator` somente leitura).
    - Blindagem estrita em `get_association_pix_status` e `admin_update_association_pix_key` (somente `super_admin`, `admin` ou `gestao` da própria associação — bloqueando explicitamente `gerencia`, `colaborador`, `operator` e terceiros com `42501`), nas 4 RPCs `admin_get_*_associacao_overview` (reconhecendo `association_memberships` com isolamento por `associacao_id` e mascaramento de CPF) e nas 4 RPCs `admin_update_*_associacao_dados` (bloqueando `colaborador` e `operator` com `42501`).
    - Prova atômica com rollback executada ao vivo em Homologação (zero resíduos): `gerencia_pix_blocked=t`, `gerencia_pix_status_blocked=t`, `own_assoc_list_ok=t`, `gerencia_add_colab_ok=t`, `gerencia_remove_colab_ok=t`, `gerencia_edit_gestao_blocked=t`, `cross_assoc_collab_blocked=t`, `cross_assoc_overview_blocked=t`.
  - **Frontend — Hook `useAssociationPermissions` & Componente Unificado `AssociationCollaboratorsPanel` nas 5 Categorias:**
    - Criados `src/hooks/useAssociationPermissions.ts` (`resolveAssociationPermissions` + hook `useAssociationPermissions`) e `src/components/admin/AssociationCollaboratorsPanel.tsx` (Dark Gamer/Bets, Equipe Administrativa + Pedidos de Desvinculação Pendentes, modo somente leitura para `colaborador`/`operator`, hierarquia de `gerencia`, alerta `NICHE_CONFLICT` com botão **`Solicitar Desvinculação`** e aprovação/rejeição via `admin_resolve_association_unlink`).
    - Conectadas as 5 rotas e itens de menu `Colaboradores` em `AdminLayout.tsx`, `App.tsx` e `AdminCocoColaboradores.tsx`: `/admin/mototaxistas/colaboradores`, `/admin/carros/colaboradores`, `/admin/ambulantes/colaboradores`, `/admin/diaristas/colaboradores` e `/admin/coco/colaboradores`.
  - **Frontend — Travas Granulares de Tela nas 5 Categorias:**
    - `AdminMototaxiAssociacaoPage`, `AdminCarrosAssociacaoPage`, `AdminAmbulantesAssociacaoPage` e `AdminDiaristasAssociacaoPage`: ocultam `<AssociationPixStatusBanner />` para `gerencia`, `colaborador` e `operator`; ocultam `Editar Dados` para `colaborador` e `operator`; fixam `scopedAssociationId` sem seletor de terceiros para membros de associação.
    - `AdminMototaxistasDashboardPage`, `AdminCarrosDashboardPage`, `AdminAmbulantesDashboardPage` e `AdminDiaristasDashboardPage`: ocultam cards financeiros (GMV/Faturamento/Repasse) quando `!canViewFinancial`.
    - `AdminPrecoPage` e `AdminCarrosPrecoPage`: bloqueados no menu (`accessControl.ts`) e com guard `<Navigate />` para `gerencia`, `colaborador` e `operator`.
    - Coleta Seletiva (`AdminCocoPage`, `AdminCocoSettings`, `AdminCocoCaptacao`): `gestao` com visão 100% idêntica à do `super_admin`; `gerencia`, `colaborador` e `operator` bloqueados em `/admin/coco/config` e `/admin/coco/captacao` e sem cards de atalho financeiros/slug no Dashboard.
  - **Validação & Release (`v1.16.1-assoc-collaborators-and-granular-guards`):** nova suíte `src/test/assocCollaboratorsAndGranularGuards.test.tsx` (`6/6` PASS; total `50/50` arquivos, `397/397` testes PASS); `npx tsc --noEmit`, `npm test -- --run`, `npm run build` e varredura de segredos verdes; promovido via fast-forward `main` → `prod`.



- **2026-12-03 (`v1.17.0-prelaunch-founder-hub-and-pwa-entry` — Modo Pré-Lançamento `PRE_LAUNCH_MODE = true`, Botão "Já sou cadastrado", Nova Tela `/sou-fundador` em 3 Seções e Entrada Inteligente PWA):**
  - **Configuração & Roteamento de Pré-Lançamento:**
    - Adicionada constante `export const PRE_LAUNCH_MODE = true;` em `src/config/verticalFlags.ts` (preservando `SHOW_PUBLIC_LOGIN_BUTTON = false` e todas as flags de verticais; ao virar para `false`, o destino PF retorna automaticamente a `/app/home`).
    - Atualizado `resolvePostLoginDestination(ctx, { preLaunchMode })` em `src/lib/accessControl.ts`: contas **CNPJ (PJ)** continuam indo sempre direto para sua Área Administrativa; contas **CPF (PF)** em `PRE_LAUNCH_MODE = true` caem em `/sou-fundador` (com `<AreaSwitcherDropdown />` + botão mobile `Admin` no topo quando `ctx.has_admin_access === true`).
  - **Entrada Inteligente para App Instalado (PWA) & Home Pública (`/`):**
    - Criado `src/lib/pwaStandalone.ts` (`isStandalonePwa()` cobrindo `display-mode: standalone`, iOS `navigator.standalone`, `android-app://` e `?source=pwa` do `start_url` do manifesto).
    - `src/pages/Index.tsx`: mantém `SHOW_PUBLIC_LOGIN_BUTTON = false` e exibe o botão acessível **"Já sou cadastrado"** levando para `/login` (navbar, menu mobile e CTA principal); quando aberta em modo PWA standalone, redireciona deslogados para `/login` e usuários com sessão persistida diretamente para `/sou-fundador` (PF) ou Admin (CNPJ).
    - `src/pages/Login.tsx`: detecta sessão persistida do Supabase no mount e redireciona automaticamente via `resolvePostLoginDestination(ctx)` sem exigir novo login.
  - **Nova Tela `/sou-fundador` (`src/pages/SouFundadorPage.tsx`) & Fluxo Direto em `AtualizacaoCadastral.tsx`:**
    - Removido o formulário de login embutido; visitantes sem sessão são redirecionados automaticamente para `/login`, e contas CNPJ para sua área Admin.
    - Estruturada nas 3 seções Dark Gamer/Bets (`#09090B` / `#121215` / `#00E676`):
      1. **Lançamento UBT:** expectativa do lançamento oficial em Ubatuba com as 3 frentes ativadas (**Coleta Seletiva**, **Mototaxistas** e **Carros por app**).
      2. **Apadrinhamento:** personalização de vanity slug (`/:slug` via `update_my_referral_slug`), link oficial copiável, botão principal de **compartilhamento via WhatsApp** e alerta transparente de **Chave Pix** (`<PixKeyQuickModal />`) para Padrinhos/Madrinhas (dia 15).
      3. **Atualização Cadastral:** consulta `useActivationStatus()` (`get_my_activation_status()`), exibindo card positivo de parabéns + resumo de Chave Pix quando completo, ou CTA **"Completar meu cadastro"** (`/atualizacao-cadastral?returnTo=/sou-fundador`, entrando direto no wizard autenticado sem re-solicitar login e retornando a `/sou-fundador` após salvar), além da nota explícita de que **Mercado Pago (gratuito)** é obrigatório apenas para **Prestadores** e **Chave Pix** basta para **Padrinhos/Madrinhas**.
  - **Validação & Release (`v1.17.0-prelaunch-founder-hub-and-pwa-entry`):** nova suíte `src/test/preLaunchFounderHubAndPwa.test.tsx` (`5/5` PASS; total `51/51` arquivos, `402/402` testes PASS); `npx tsc --noEmit`, `npm test -- --run`, `npm run build` e varredura de segredos verdes; zero migration SQL necessária; promovido via fast-forward `main` → `prod`.



- **2026-12-03 (`v1.17.1-founder-hub-mobile-polish` — Ajustes Finos de UI Mobile e Copy em `/sou-fundador`):**
  - **Saudação com Primeiro Nome (`src/pages/SouFundadorPage.tsx`):** extração segura do primeiro nome (`rawName.split(/\s+/)[0] || "Fundador"`) exibindo `Olá, <PrimeiroNome>!` sem sobrenome no cabeçalho principal (`data-testid="founder-greeting-heading"`).
  - **Botão "Compartilhar no WhatsApp" (Seção 2 — Apadrinhamento):** refinado espaçamento interno (`px-5 py-3.5 min-h-[48px]`), `gap-2.5`, centralização (`flex items-center justify-center text-center`) e tipografia `text-xs sm:text-sm leading-snug tracking-wide` para legibilidade confortável no mobile.
  - **Respiro Inferior & Copy (Seção 3 — Atualização Cadastral):** adicionado respiro inferior `pb-32 sm:pb-16` no container principal acima da barra de navegação inferior fixa no mobile e removida a expressão `"na hora"` no aviso de Mercado Pago (`"para receber os 90% em cada serviço"`).
  - **Validação & Release (`v1.17.1-founder-hub-mobile-polish`):** asserções adicionadas em `src/test/preLaunchFounderHubAndPwa.test.tsx`; `npx tsc --noEmit`, `npm test -- --run` (`51/51` arquivos, `402/402` testes PASS), `npm run build` e varredura de segredos verdes; preservados `SHOW_PUBLIC_LOGIN_BUTTON = false` e `PRE_LAUNCH_MODE = true`; promovido via fast-forward `main` → `prod`.



- **2026-12-03 (`v1.17.2-founder-hub-cta-buttons-polish` — Padronização dos Botões CTA e Ajuste de Copy em `/sou-fundador`):**
  - **Botões CTA padronizados (`src/pages/SouFundadorPage.tsx`):** **"Compartilhar no WhatsApp"**, **"Cadastrar Chave Pix agora"** (corrigindo contraste) e **"Completar meu cadastro"** agora compartilham exatamente o mesmo padrão visual (`w-full rounded-2xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] font-display font-extrabold uppercase min-h-[48px] px-5 py-3.5 flex items-center justify-center text-center gap-2.5 text-xs sm:text-sm leading-snug tracking-wide`) com ícones `w-4 h-4 sm:w-5 sm:h-5 shrink-0`.
  - **Copy da Seção 3:** removido o trecho `"(para receber os 90% em cada serviço)"`, deixando o aviso limpo: *"Importante: o vínculo com o Mercado Pago é gratuito e obrigatório apenas para quem desejar atuar como Prestador. Para Padrinhos e Madrinhas (e Associações), basta cadastrar a Chave Pix."*
  - **Validação & Release (`v1.17.2-founder-hub-cta-buttons-polish`):** `src/test/preLaunchFounderHubAndPwa.test.tsx` atualizado; `npx tsc --noEmit`, `npm test -- --run` (`51/51` arquivos, `402/402` testes PASS), `npm run build` e varredura de segredos verdes; promovido via fast-forward `main` → `prod`.



- **2026-12-04 (`v1.18.0-ux-errors-menu-utf8-and-superadmin-edit` — Mensagens Amigáveis de Duplicidade no Cadastro, Ajustes no Menu Lateral do Admin, Correção Definitiva de UTF-8 & Duplicatas em `/admin/coco/agenda` e Edição Cadastral Exclusiva de `super_admin` em Entidades e Clientes):**
  - **1. Tradutor Amigável de Erros de Cadastro (`src/lib/friendlyAuthErrors.ts`, `CadastroForm.tsx`, `OnboardingPage.tsx`):**
    - Criado `translateFriendlySignupError(err)` interceptando códigos Postgres `23505`, constraints (`idx_waitlist_email_unique`, `usuarios_email_key`, `usuarios_cpf_key`, `usuarios_cnpj_key`, `waitlist_telefone_key`) e erros de Auth (`User already registered`), retornando mensagem limpa em português + flag `showLoginShortcut` que exibe atalho direto para `/login` no `CadastroForm.tsx` (sem jamais expor mensagens técnicas cruas de banco).
  - **2. Ajustes no Menu Lateral do Admin (`src/layouts/AdminLayout.tsx`):**
    - Grupo **`Wiki`** movido para a **última posição absoluta** do menu lateral (abaixo de todos os 5 grupos de categorias).
    - Todos os 12 grupos expansíveis agora inicializam **100% fechados por padrão** (removido o `useEffect` de auto-expansão por rota).
    - Grupo **`Comunicação & Marketing`** renomeado para **`Comunicação & Mkt`**.
  - **3. Correção Definitiva de UTF-8 e Duplicatas em `/admin/coco/agenda` (`20261204120000` + `AdminCocoAgenda.tsx`):**
    - Migração `supabase/migrations/20261204120000_utf8_agenda_cleanup_and_superadmin_profile_edit.sql` aplicada e validada ao vivo em Homologação (`xqujubbqcfqxkfczbidq`) e Produção (`bfqidoduceusbqlnrsol`): corrigidos registros com mojibake/`U+FFFD` (`Itaguá`, `Perequê-Açu`, `Tenório`, `Terça-feira`), removidas duplicatas exatas (`18` → `10` registros limpos, `0` erros UTF-8, `0` duplicatas em ambos os ambientes) e criado índice único `idx_coco_agenda_bairros_unique_dia_bairro`.
    - `AdminCocoAgenda.tsx` blindado com normalização UTF-8 (`NFC`), validação pré-envio contra duplicidade `(dia_semana, bairro_nome)` e tratamento amigável do erro `23505`.
  - **4. Edição Cadastral Exclusiva para `super_admin` em `/admin/entidades/:id` e `/admin/clientes/:id`:**
    - Criadas as RPCs `SECURITY DEFINER` `public.superadmin_update_entidade_details(p_user_id, p_payload)` e `public.superadmin_update_cliente_details(p_user_id, p_payload)`, estritamente restritas a `public.is_strict_super_admin()` (`SQLSTATE 42501` para qualquer outra role, inclusive `admin` e `operator`), com trilha automática em `public.admin_audit_logs` (validadas via prova atômica com rollback em Homologação, zero resíduos).
    - `AdminEntidadeDetailPage.tsx` e `AdminClienteDetailPage.tsx`: verificam `accessCtx?.global_role === "super_admin"`, exibindo o botão **"Editar Dados"** e o painel inline Dark Gamer/Bets com **"Salvar Alterações"** / **"Cancelar"** exclusivamente para `super_admin`; demais roles permanecem 100% somente leitura.
  - **Validação & Release (`v1.18.0-ux-errors-menu-utf8-and-superadmin-edit`):** nova suíte `src/test/uxErrorsMenuUtf8AndSuperadminEdit.test.tsx` (`7/7` PASS; total `52/52` arquivos, `409/409` testes PASS); `npx tsc --noEmit`, `npx vitest run --maxWorkers=4`, `npm run build` e varredura de segredos verdes; preservados `SHOW_PUBLIC_LOGIN_BUTTON = false`, `PRE_LAUNCH_MODE = true` e `supabase/.temp/project-ref = xqujubbqcfqxkfczbidq`; promovido via fast-forward `main` → `prod`.



- **2026-12-04 (`v1.18.1-fix-pf-pj-phone-collision-and-restore-carolina` — Prevenção Definitiva de Colisão PF × PJ por Telefone, Partição Exata `Clientes ∪ Entidades = 100%` e Restauração Cirúrgica em Produção):**
  - **Migração SQL Idempotente (`supabase/migrations/20261204160000_fix_pf_pj_phone_collision_and_sync.sql`) aplicada e validada ao vivo em Homologação (`xqujubbqcfqxkfczbidq`) e Produção (`bfqidoduceusbqlnrsol`):**
    - Removidas constraints/índices globais apenas em `(telefone)` (`usuarios_telefone_key`, `usuarios_telefone_unique_idx`, `waitlist_telefone_key`, `waitlist_telefone_unique_idx`), substituídos por índices parciais compostos segregados por tipo de pessoa (`idx_usuarios_telefone_tipo_pessoa_unique` e `idx_waitlist_telefone_tipo_pessoa_unique`), permitindo legitimamente 1 conta PF e 1 conta PJ com o mesmo número de WhatsApp.
    - Blindadas `public.sync_waitlist_to_usuarios()` e `public.handle_new_user()` para **nunca** fazer match/merge por telefone entre PF e PJ (priorizando `user_id` → `lower(email)` → `cpf`/`cnpj`, sempre respeitando `tipo_pessoa`).
    - Restauração cirúrgica e idempotente executada em Produção (no-op em Homologação): descontaminada **Cooperativa Côco & Cia (PJ)** (`f815934e-f889-483c-80c8-61e8c61aded3`, `email = cocoeciacooperativa@gmail.com`, `cpf = NULL`, `cnpj = 48986033000189`, `associations.email_oficial` restaurado e `waitlist` `fd276966-...` 100% PJ); restaurada **Carolina Veloso (PF)** (`c6d18cf6-5002-45ed-896a-e59a8a268740`, `ocvelosoambiental@gmail.com`, `cpf = 41485501890`, slug `carolina-veloso`, linha PF limpa na `waitlist` e `profiles` sincronizado) + log em `admin_audit_logs` (`acao = 'restore_pf_pj_phone_collision'`).
    - Verificado ao vivo em Produção: `total_usuarios = 17` (`16` Clientes PF + `1` Entidade PJ, `0` invisíveis) e `2` linhas íntegras na `waitlist` para `(11) 97362-2368`. Prova atômica com rollback em Homologação aprovada (`residual_rows = 0`).
  - **Frontend — Partição Exata e Remoção do `onConflict: 'telefone'`:**
    - Criado `src/lib/entityClassification.ts` (`isEntidadePJ`) utilizado em `AdminClientesPage.tsx` (`!isEntidadePJ(u)`) e `AdminEntidadesPage.tsx` (`isEntidadePJ(u)`), removendo o bug `wlPhoneMap` que ocultava usuários PF compartilhando telefone com PJ na `waitlist`.
    - `CadastroForm.tsx`: substituído `.upsert(waitlistPayload, { onConflict: "telefone" })` por `.insert(waitlistPayload)` com `tipo_cadastro` explícito.
  - **Validação & Release (`v1.18.1-fix-pf-pj-phone-collision-and-restore-carolina`):** nova suíte `src/test/pfPjPhoneCollisionAndPartition.test.tsx` (`4/4` PASS; total `53/53` arquivos, `413/413` testes PASS); `npx tsc --noEmit`, `npx vitest run --maxWorkers=4`, `npm run build` e varredura de segredos verdes; promovido via fast-forward `main` → `prod`.



- **2026-12-04 (`v1.18.2-coleta-seletiva-split-colaboradores-and-prestadores` — Padronização da Categoria Coleta Seletiva: Separação Definitiva entre `Colaboradores` e `Prestadores`, Fim dos Rótulos Legados "Alta Gestão" e "Colaborador Administrativo"):**
  - **`/admin/coco/colaboradores` (`src/pages/admin/AdminCocoColaboradores.tsx`):** 100% padronizada às demais 4 categorias, renderizando exclusivamente `<AssociationCollaboratorsPanel categoria="coleta_seletiva" title="Colaboradores — Associação de Coleta Seletiva" />` (Equipe Administrativa `Gestão` / `Gerência` / `Colaborador` + Pedidos de Desvinculação), removendo completamente o bloco legado `"Colaboradores & Aprovações — Côco & Cia"`.
  - **Nova Tela `/admin/coco/prestadores` (`src/pages/admin/AdminCocoPrestadoresPage.tsx`):**
    - Conectada em `App.tsx`, `AdminLayout.tsx` (item **`Prestadores`** no grupo **Coleta Seletiva**) e coberta por `accessControl.ts` (`super_admin`, `admin`, `operator` e vínculos de `coleta_seletiva`).
    - Design System Dark Gamer/Bets (`#09090B` / `#121215` / `#00E676`), título dinâmico **`Prestadores — Coleta Seletiva`** com nome da associação carregado dinamicamente, filtro estrito em `perfil = 'prestador'` (excluindo registros históricos legados de `alta_gestao` / `colaborador_administrativo`), gravação automática com `perfil = 'prestador'` no cadastro e travas granulares via `useAssociationPermissions('coleta_seletiva')` (`super_admin`/`admin`/`gestao`/`gerencia` gerenciam; `colaborador`/`operator` em **Modo Somente Leitura**).
    - Links internos atualizados (`AdminCocoFrota.tsx` aponta para `/admin/coco/prestadores`) e nomenclatura legada `"Alta Gestão"` removida também de `AdminCocoSettings.tsx`; nenhuma migration ou alteração destrutiva em `coco_colaboradores`.
  - **Validação & Release (`v1.18.2-coleta-seletiva-split-colaboradores-and-prestadores`):** nova suíte `src/test/coletaSeletivaSplitColaboradoresPrestadores.test.tsx` (`3/3` PASS; total `54/54` arquivos, `416/416` testes PASS); `npx tsc --noEmit`, `npx vitest run --maxWorkers=4`, `npm run build` e varredura de segredos verdes; promovido via fast-forward `main` → `prod`.



- **2026-12-04 (`v1.19.0-unify-prestador-in-colaboradores-droplist` — Unificação do Papel `Prestador` no Droplist de `Colaboradores`, Remoção da Página Separada `/admin/coco/prestadores` e Sincronia Automática com Gestão de Frota):**
  - **Migração SQL Idempotente (`supabase/migrations/20261204190000_add_prestador_role_to_association_memberships.sql`) aplicada e validada ao vivo em Homologação (`xqujubbqcfqxkfczbidq`) e Produção (`bfqidoduceusbqlnrsol`):**
    - Constraint `association_memberships_role_check` expandida para `('gestao', 'gerencia', 'colaborador', 'prestador')`.
    - RPCs `admin_upsert_association_membership`, `admin_remove_association_membership` e `admin_resolve_association_unlink` atualizadas para que `gerencia` gerencie `('colaborador', 'prestador')` (mantendo bloqueio `42501` sobre `gestao` e `gerencia`), com sincronia automática de prestadores de `coleta_seletiva` em `public.coco_colaboradores` (para visibilidade imediata em Gestão de Frota) + backfill idempotente.
    - `get_my_access_context()` atualizado para garantir `has_admin_access = false` quando o usuário possui apenas vínculo `role = 'prestador'` (atuação exclusiva na ponta pelo App), e `admin_list_association_collaborators()` ordenando os 4 papéis por hierarquia.
    - Prova atômica com `ROLLBACK` validada ao vivo em Homologação (`HOMOL_PROOF_V1190_EXIT = 0`).
  - **Frontend Unificado nas 5 Categorias:**
    - `accessControl.ts`, `useAccessContext.ts` e `useAssociationPermissions.ts`: papel `'prestador'` (`"Prestador"`) integrado ao tipo `AssociationRole`, `assignableRoles` (`gerencia` → `['colaborador', 'prestador']`) e bloqueio de acesso ao `AdminLayout` para `prestador`.
    - `AssociationCollaboratorsPanel.tsx` & `UserAssociationMembershipModal.tsx`: droplist unificado com `Gestão`, `Gerência`, `Colaborador` e `Prestador`, filtro rápido por papel (`Todos`, `Gestão`, `Gerência`, `Colaborador`, `Prestador`) e suporte a `headerActions`.
    - Removida `AdminCocoPrestadoresPage.tsx` e o item `Prestadores` do menu **Coleta Seletiva** (`AdminLayout.tsx`); `/admin/coco/prestadores` redireciona para `/admin/coco/colaboradores` em `App.tsx`; `AdminCocoColaboradores.tsx` exibe atalho **`Gestão de Frota`** no cabeçalho e `AdminCocoFrota.tsx` aponta de volta para `/admin/coco/colaboradores`.
  - **Validação & Release (`v1.19.0-unify-prestador-in-colaboradores-droplist`):** nova suíte `src/test/unifyPrestadorInColaboradores.test.tsx` (`4/4` PASS; total `54/54` arquivos, `417/417` testes PASS); `npx tsc --noEmit`, `npx vitest run --maxWorkers=4`, `npm run build` e varredura de segredos verdes; promovido via fast-forward `main` → `prod`.



- **2026-12-04 (`v1.19.1-coco-5step-modal-multiselect-and-gps-number-modal` — Fluxo da Coleta Seletiva em Modal de 5 Etapas Clicáveis + Multi-Seleção + Menu Superior Padronizado + Modal Compartilhado de Confirmação de Rua & Número via GPS em Coleta Seletiva, Mototaxistas e Carros):**
  - **1. Menu Superior da Coleta Seletiva (`src/pages/CocoPage.tsx`):** abas **`Informar`**, **`Acompanhar`** e **`Contribuir`** padronizadas em `flex-col items-center justify-center gap-1` (ícone acima do texto em todas as 3) com tipografia compacta `text-[10px] sm:text-xs font-bold tracking-wide uppercase whitespace-nowrap`.
  - **2. Modal Compartilhado de Confirmação de Rua & Número via GPS (`src/components/shared/GpsAddressNumberModal.tsx`):**
    - Criado componente reutilizável Dark Gamer/Bets (`z-[2200]`) com parser `parseGpsReverseAddress` e formatador `buildFullGpsAddress`: exibe **"A rua identificada está correta?"** com **Rua / Logradouro** editável, **Bairro** e **Cidade**, campo destacado de **Número** (auto-focado) com checkbox **"Sem número (S/N)"** e **Complemento** opcional.
    - Integrado no botão de alvo/GPS em **Coleta Seletiva** (`CocoPage.tsx`), **Mototaxistas** (`MototaxiTomador.tsx`) e **Carros** (`CarroTomador.tsx`).
  - **3. Novo Fluxo da Coleta Seletiva em Modal de 5 Etapas Clicáveis (`src/components/coco/CocoCollectionWizardModal.tsx`):**
    - Abertura direta pelo botão **`Marcar Ponto →`** (`CocoSmartBanner`) e pelo CTA **`Informar Reciclável / Marcar Ponto`** na aba `Informar` (removendo o formulário longo inline).
    - Barra superior com 5 etapas numeradas e clicáveis na ordem exata: **`1. Tipo de material reciclável` (multi-seleção + ícone ⓘ preservado)** → **`2. Quantidade de materiais` (multi-seleção + detalhe opcional)** → **`3. Local da coleta`** → **`4. Foto ou tipo da embalagem` (câmera + multi-seleção com chips removíveis)** → **`5. Endereço para coleta & Confirmação`** (com GPS abrindo `GpsAddressNumberModal`, aviso de rota e resumo editável).
    - Persistência 100% compatível com as colunas `text` existentes em `public.coco_pontos` (zero migration destrutiva) e `getMaterial` / `formatMaterialsLabel` em `src/mocks/cocoMateriais.ts` adaptados para listas separadas por vírgula.
  - **Validação & Release (`v1.19.1-coco-5step-modal-multiselect-and-gps-number-modal`):** nova suíte `src/test/cocoWizardMultiselectAndGpsModal.test.tsx` (`3/3` PASS; total `55/55` arquivos, `420/420` testes PASS); `npx tsc --noEmit`, `npx vitest run --maxWorkers=4`, `npm run build` e varredura de segredos verdes; promovido via fast-forward `main` → `prod`.


- **2026-12-04 (`v1.19.2-coco-wizard-footer-nav-and-concluir-cta` — Rodapé Fixo de Navegação com Setas Voltar/Próximo + CTA `Concluir`, Portal `document.body` Acima da `nav-bottom` e Polimento Mobile em `CocoCollectionWizardModal`):**
  - **Camada & Layout 3 Zonas (`src/components/coco/CocoCollectionWizardModal.tsx` e `src/components/shared/GpsAddressNumberModal.tsx`):**
    - `CocoCollectionWizardModal` (`z-[1500]`) e `GpsAddressNumberModal` (`z-[2200]`) renderizados via `createPortal(..., document.body)` escapando de qualquer contexto de empilhamento interno e garantindo hierarquia sempre acima da `nav-bottom` (e abaixo do Manual de Descarte `z-[9999]`).
    - Estrutura em 3 zonas com `max-h-[92dvh]`: Header fixo (`shrink-0`), Body rolável (`flex-1 overflow-y-auto min-h-0`) e Footer fixo sempre visível (`shrink-0 border-t border-zinc-800 bg-[#09090B]/95 px-4 pt-3 pb-[calc(0.875rem+env(safe-area-inset-bottom))]`).
  - **Navegação Inferior com Setas + Botão `Concluir`:**
    - Etapas 1–4: botão esquerdo `← Voltar` (desabilitado na Etapa 1) e botão direito verde neon `#00E676` `Próximo →`.
    - Etapa 5: botão esquerdo `← Voltar` e botão direito verde neon `#00E676` **`Concluir`** com ícone `CheckCircle2` e estado de loading (`Loader2`) durante envio.
  - **Polimentos Mobile:**
    - Rótulos curtos sem truncamento nas 5 pílulas superiores (`Material`, `Qtd.`, `Local`, `Embalagem`, `Endereço` em `text-[9px] sm:text-[10px] whitespace-nowrap`).
    - Resumo da Etapa 5 (e botão da câmera na Etapa 4) exibindo **`Foto anexada`** em vez do nome bruto longo do arquivo da câmera.
  - **Validação & Release (`v1.19.2-coco-wizard-footer-nav-and-concluir-cta`):** suíte `src/test/cocoWizardMultiselectAndGpsModal.test.tsx` expandida para `4/4` PASS (`55/55` arquivos, `421/421` testes PASS); `npx tsc --noEmit`, `npx vitest run --maxWorkers=4`, `npm run build` e varredura de segredos verdes; promovido via fast-forward `main` → `prod`.


- **2026-12-04 (`v1.19.3-fix-coco-wizard-zindex-above-navbottom` — Correção Definitiva de Camada `z-index` Acima da `BottomNav` + Auto-Update Seguro do Cache PWA):**
  - **Causa Raiz Corrigida (`BottomNav.tsx` e `BottomNavLight.tsx`):** ambas as barras inferiores possuíam `style={{ zIndex: 9999 }}` inline, sobrepondo os ~64px do footer fixo do `CocoCollectionWizardModal` (`z-[1500]`).
  - **Hierarquia Inquebrável de `z-index`:**
    - `BottomNav.tsx` e `BottomNavLight.tsx`: reduzidos para `zIndex: 50` (`z-50`).
    - `CocoCollectionWizardModal.tsx` (via `createPortal` em `document.body`): elevado para `z-[10050]` (`style={{ zIndex: 10050 }}`), com footer `pb-[calc(1rem+env(safe-area-inset-bottom))]` e botões **`← Voltar`**, **`Próximo →`** e **`Concluir`** em `min-h-[48px]`.
    - `GpsAddressNumberModal.tsx` (via `createPortal` em `document.body`): elevado para `z-[10100]` (`style={{ zIndex: 10100 }}`).
    - Manual de Descarte `(i)` em `CocoPage.tsx`: elevado para `zIndex: 10200`.
  - **Auto-Update do Cache PWA (`public/sw.js` e `index.html`):**
    - `CACHE_VERSION` atualizado para `'ubt-v6-prod-20261204'` (purga automática de caches antigos em `activate`, com `skipWaiting()` e `clients.claim()` ativos).
    - `index.html` atualizado para `/sw.js?v=20261204_v6` (`updateViaCache: 'none'`) + listener seguro de `controllerchange` (com guarda `hadController && !swRefreshing` para evitar loop) e `reg.update()` automático no `visibilitychange` ao reabrir o PWA instalado.
  - **Validação & Release (`v1.19.3-fix-coco-wizard-zindex-above-navbottom`):** suíte `src/test/cocoWizardMultiselectAndGpsModal.test.tsx` expandida para `5/5` PASS (`55/55` arquivos, `422/422` testes PASS); `npx tsc --noEmit`, `npx vitest run --maxWorkers=4`, `npm run build` e varredura de segredos verdes; promovido via fast-forward `main` → `prod`.


- **2026-12-04 (`v1.20.0-restore-navbottom-and-pwa-webauthn-biometrics` — Restauração da `nav-bottom` em `z-[1500]` Acima do Google Maps/Sheets + Login Real por Biometria Digital / Face ID via WebAuthn / Passkeys + Supabase Auth):**
  - **1. Restauração da `nav-bottom` (`BottomNav.tsx`, `BottomNavLight.tsx`, `CocoPage.tsx`):**
    - Auditado `CocoPage.tsx` (100% Google Maps via `UBTMap`, zero resíduo de Leaflet): o bottom sheet (`data-testid="coco-bottom-sheet"`) opera em `z-[1010]` e o card flutuante em `z-[1015]`.
    - `BottomNav.tsx` e `BottomNavLight.tsx` restaurados para **`z-[1500]` (`zIndex: 1500`)**, consolidando a pilha definitiva: `CocoPage Sheet (1010)` < `BottomNav/BottomNavLight (1500)` < `CocoCollectionWizardModal (10050)` < `GpsAddressNumberModal (10100)` < `Manual de Descarte (10200)`.
    - Aplicado respiro inferior `pb-28` no bottom sheet de `CocoPage.tsx` para manter *Caminhões Online* e *Seus Pontos Ativos* 100% visíveis acima da `nav-bottom`.
  - **2. Login Real por Biometria (Digital / Face ID) via WebAuthn / Passkeys:**
    - **Migration SQL (`supabase/migrations/20261204210000_pwa_webauthn_biometrics.sql`) aplicada em Homologação (`xqujubbqcfqxkfczbidq`) e Produção (`bfqidoduceusbqlnrsol`):** tabelas `public.user_webauthn_credentials` (RLS `SELECT`/`DELETE` próprio) e `public.user_webauthn_challenges` (RLS sem policies públicas, restrita a `service_role`) + `NOTIFY pgrst, 'reload schema'`.
    - **Edge Function `supabase/functions/webauthn-biometrics/index.ts` deployada em Homologação e Produção (`--no-verify-jwt`):** usa `@simplewebauthn/server@13` com allowlist segura de `origin`/`rpID`, 4 ações (`register-options`, `register-verify`, `login-options`, `login-verify`) e emissão de sessão real via `supabaseAdmin.auth.admin.generateLink({ type: 'magiclink', email })` → `token_hash` (smoke test HTTP 200 validado em ambos os ambientes).
    - **Frontend (`src/lib/webauthnBiometrics.ts`, `Login.tsx`, `ConfigIndexPage.tsx`, `BiometricsSettingsCard.tsx`, `SouFundadorPage.tsx`):** removido definitivamente o aviso `"Biometria disponível no app instalado"`; login biométrico aciona Digital/Face ID nativos e conclui sessão via `supabase.auth.verifyOtp({ token_hash, type: 'magiclink' })`; gerenciamento de aparelhos vinculados (ativar/remover) em Configurações + banner discreto pós-login em `/sou-fundador`.
    - **Service Worker PWA:** `CACHE_VERSION` atualizado para `ubt-v7-prod-20261204` (`/sw.js?v=20261204_v7`) com auto-update seguro.
  - **Validação & Release (`v1.20.0-restore-navbottom-and-pwa-webauthn-biometrics`):** nova suíte `src/test/pwaWebauthnBiometrics.test.tsx` (`4/4` PASS) + `src/test/cocoWizardMultiselectAndGpsModal.test.tsx` (`5/5` PASS); `npx tsc --noEmit`, `npx vitest run --maxWorkers=4`, `npm run build` e varredura de segredos verdes; promovido via fast-forward `main` → `prod`.


- **2026-12-04 (`v1.20.1-remove-login-sms-link` — Remoção do Botão/Fluxo "Receber link por SMS" na Tela de Login + Bump do Service Worker para `v8`):**
  - **Login limpo (`src/pages/Login.tsx`):** removido o botão **"Receber link por SMS"** e o import órfão `MessageSquare`, mantendo apenas E-mail, Senha, "Esqueci minha senha", "Entrar", divisor "ou", **"Acessar com biometria"** e rodapé "Não tem conta? Cadastre-se".
  - **PWA Service Worker:** `CACHE_VERSION` atualizado para `ubt-v8-prod-20261204` (`public/sw.js`) e registro `/sw.js?v=20261204_v8` (`index.html`).
  - **Validação & Release (`v1.20.1-remove-login-sms-link`):** asserção explícita adicionada em `src/test/pwaWebauthnBiometrics.test.tsx`; `npx tsc --noEmit`, `npx vitest run --maxWorkers=4`, `npm run build` e varredura de segredos verdes; promovido via fast-forward `main` → `prod`.


- **2026-12-04 (`v1.21.0-ambulantes-phase-a-critical-fixes-db-pix-rbac` — Vertical Ambulantes Fase A: Correções Críticas de Banco/RLS/Seed, Schema Real, PIX Cliente/Prestador, `z-index` Mobile e RBAC Admin):**
  - **1. Migration Idempotente (`supabase/migrations/20261204220000_ambulantes_phase_a_rls_seed_and_integrity.sql`) aplicada e verificada ao vivo em Homologação (`xqujubbqcfqxkfczbidq`) e Produção (`bfqidoduceusbqlnrsol`):**
    - Removida definitivamente a policy permissiva `Allow all ambulante_cardapios_padrao`; `public.ambulante_cardapios_padrao` agora possui `SELECT` público/autenticado e escrita restrita a `public.is_admin()`.
    - Semeado catálogo canônico idempotente (`6` registros em `fornecedores_padrao` sem URLs de ambiente + `31` produtos em `produtos_padrao` com `ON CONFLICT DO NOTHING`) sincronizando Produção com Homologação (zero dados de usuários).
    - Expandida a constraint `prestador_ambulante_tipo_estrutura_check` e atualizada a RPC `submit_ambulante_kyc` para aceitar `'outro'`.
    - Tabelas legadas `ambulante_messages`, `ambulante_session_produtos` e `ambulante_pedidos` marcadas como `DEPRECATED` via `COMMENT ON TABLE` (não destrutivo).
  - **2. Alinhamento 100% ao Schema Real (App + Admin):**
    - `AmbulantesDiscoveryPage.tsx`, `AmbulantesCategoriaAmbulantesPage.tsx` e `AmbulanteCatalogPage.tsx`: consultas à tabela inexistente `categorias_ambulante` substituídas por `ambulante_cardapios_padrao`; `estoque_ambulante` alinhado para `id_ambulante`/`id_produto_padrao`; `produtos_padrao` alinhado para `nome_produto`/`imagem_url`/`categoria`.
    - `ambulante_avaliacoes`: todos os 5 pontos de leitura/escrita (App + `AdminAmbulantesDashboardPage.tsx`) alinhados às colunas reais (`reviewer_id`, `reviewed_id`, `reviewer_role`, `rating`, `comment`), e Dashboard corrigido para `produtos_padrao.nome_produto`.
    - `AmbulantesOnlinePage.tsx` e `PrestadorHome.tsx`: `upsert`/`insert` em `ambulante_sessions` passando `prestador_id: user.uid` e `modalidade` canônica (`delivery` / `local_fixo` / `both`).
    - `AmbulanteCarrinhoPage.tsx`: erro no insert de `pedido_itens` agora reverte/cancela o pedido órfão em `pedidos`, exibe toast amigável e bloqueia navegação.
    - `AmbulantePedidoPage.tsx` e `AmbulantesGerenciarPedidoPage.tsx`: leitura corrigida para `row.pix_copy_paste`.
  - **3. Conserto Definitivo do PIX (`supabase/functions/payment-gateway/index.ts` deployada em Homologação e Produção):**
    - Ação `create_ambulante_pix_charge` separa corretamente chamador **Cliente (`pedido.tomador_id === customerId`)** e **Prestador (`pedido.prestador_id === customerId`)**, validando `provider_id` contra `pedido.prestador_id` e mantendo bloqueio HTTP 403 para terceiros.
    - `AmbulantesGerenciarPedidoPage.tsx` envia payload completo (`order_id`, `pedido_id`, `base_amount`, `amount`, `provider_id`).
  - **4. Camadas `z-index` Mobile & RBAC Admin + SW v9:**
    - CTAs fixos em `AmbulanteCatalogPage.tsx`, `AmbulanteCarrinhoPage.tsx` e `AmbulantesCatalogoPage.tsx` elevados para `z-[1600]` acima de `BottomNav (1500)`; `pb-28` aplicado em Discovery, Categoria e Online.
    - Guard de `/admin/ambulantes/produtos` em `App.tsx` alinhado a `accessControl.ts` (liberando `associacao`/`associacao_lider`); `AdminAmbulantesProdutosPage.tsx` conectado a `useAssociationPermissions("ambulantes")` em Modo Somente Leitura para `colaborador`/`operator`; botão **Mensagem em Massa** oculto para read-only em `AdminAmbulantesAssociacaoPage.tsx`.
    - Feature flag pública de Ambulantes preservada inalterada (`false` em Produção até Fase B); Service Worker atualizado para `ubt-v9-prod-20261204`.
  - **Validação & Release (`v1.21.0-ambulantes-phase-a-critical-fixes-db-pix-rbac`):** nova suíte `src/test/ambulantesPhaseAFixes.test.tsx` (`4/4` PASS) + `ambulantesAppFlow.test.tsx` e `adminAmbulantesModule.test.tsx` alinhadas; `npx tsc --noEmit`, `npx vitest run --maxWorkers=4`, `npm run build` e varredura de segredos verdes; promovido via fast-forward `main` → `prod`.


- **2026-12-04 (`v1.21.1-ambulantes-phase-b-remove-mocks-map-pricing-ux` — Vertical Ambulantes Fase B: Remoção Definitiva de Mocks/Código Morto, Google Maps `UBTMap` + Filtro por Praia, Preço Próprio do Ambulante, `GpsAddressNumberModal` no Carrinho e Modal Dark Gamer/Bets no Admin):**
  - **1. Remoção de Mocks, Código Morto & Desacoplamento:**
    - Deletados 7 arquivos: `src/mocks/ambulantesSessions.ts`, `src/mocks/ambulantesProdutos.ts`, `src/pages/admin/AdminAmbulantesCardapiosPage.tsx`, `src/components/ambulantes/AmbulantesMap.tsx`, `src/pages/AmbulantesOnboardingPage.tsx.bak`, `refactor_ambulantes.cjs` e `refactor_ambulantes.py`.
    - Removido fallback `findProduto` em `AmbulantePedidoContext.tsx`.
    - Extraído `src/lib/associationFormatters.ts` (`formatPhoneBR`, `buildWhatsAppLink`, `formatDataFiliacao`) desacoplando `AdminAmbulantesAssociacaoPage.tsx` e `AdminDiaristasAssociacaoPage.tsx` de `AdminCarrosAssociacaoPage.tsx`.
    - Centralizado `src/lib/ambulantesCatalog.ts` (`CATEGORIAS_MACRO`, `slugify`, `normalizeAmbulanteSlug`, `matchesMacroCategory`), eliminando duplicação entre App e Admin.
  - **2. Refinamentos UX & Funcionalidades Reais no App:**
    - **Google Maps (`UBTMap`) + Filtro por Praia:** criado `src/components/ambulantes/AmbulantesLiveMapView.tsx` (zero Leaflet, zero mocks) e integrado em `AmbulantesDiscoveryPage.tsx` e `AmbulantesCategoriaAmbulantesPage.tsx` com alternância **Lista / Mapa**, filtro por praia (`Todas as praias` + praias reais online), pins clicáveis com card de prévia e empty state honesto.
    - **Preço Próprio do Ambulante (`AmbulantesCatalogoPage.tsx`):** edição individual de `preco_venda` com validação `> 0`, referência do `preco_sugerido` e persistência em `estoque_ambulante.preco_venda` sem sobrescrever de volta pelo preço sugerido.
    - **`GpsAddressNumberModal` no Carrinho (`AmbulanteCarrinhoPage.tsx`):** botão de alvo GPS conectado ao modal compartilhado (`z-[10100]`) para confirmar/editar rua, número (ou `S/N`) e complemento/referência.
    - **Chat Rápido (`useAmbulanteQuickMessages.ts`):** removida menção a `"troco/maquininha"`, alinhando copy ao pagamento 100% in-app (PIX/Cartão).
  - **3. Refinamento do Admin & SW v10:**
    - `AdminAmbulantesProdutosPage.tsx`: todos os `confirm()` nativos substituídos por modal de confirmação Dark Gamer/Bets (`#09090B` / `#121215` / ação destrutiva vermelha), preservando `useAssociationPermissions("ambulantes")`.
    - Service Worker atualizado para `ubt-v10-prod-20261204` (`/sw.js?v=20261204_v10`); `verticalFlags.ts` mantido inalterado (`false` em Produção).
  - **Validação & Release (`v1.21.1-ambulantes-phase-b-remove-mocks-map-pricing-ux`):** nova suíte `src/test/ambulantesPhaseBRefinement.test.tsx` (`4/4` PASS); `npx tsc --noEmit`, `npx vitest run --maxWorkers=4`, `npm run build` e varredura de segredos verdes; promovido via fast-forward `main` → `prod`.


- **2026-12-04 (`v1.22.0-ambulantes-prod-launch-ux-beach-zone-and-payments` — Liberação Oficial de Ambulantes em Produção + Ordenação Alfabética de Categorias + Entrada "O que você deseja?" + Ocultação de Sorvetes + Posição na Faixa de Areia + Transparência Total de Taxas):**
  - **1. Liberação de Ambulantes em Produção (`src/config/verticalFlags.ts`):** `isVerticalEnabled("ambulantes")` ativado em Produção (`true` em Homologação e Produção), mantendo `diaristas` em modo `"Em breve"` em Produção.
  - **2. Ordenação Alfabética Determinística (`sortVerticalItems`):** aplicada em `AppHome.tsx`, `Services.tsx`, `SaibaMaisPage.tsx` e `ConfigServicosPage.tsx` (1º bloco: Ativos A→Z `Ambulantes`, `Carros`, `Côco & Cia`, `Mototaxi`; 2º bloco: Em breve A→Z `Beleza`, `Diaristas`, `Praia`).
  - **3. Entrada de Produtos ("O que você deseja?") & Ocultação de Sorvetes (`src/lib/ambulantesCatalog.ts` + App/Admin):**
    - `AmbulantesDiscoveryPage.tsx` exibe subtítulo **`"O que você deseja?"`** destacando a lista/grid de produtos disponíveis reais (`produtos_padrao` + `estoque_ambulante`, zero mocks), mantendo busca, filtro por praia e alternância Lista/Mapa (`UBTMap`).
    - Centralizados `HIDDEN_AMBULANTE_SLUGS`, `isAmbulanteCategoryHidden` e `isAmbulanteProductHidden` ocultando **Sorvetes/Picolés** no App (Tomador e Prestador) sem apagar nada do banco, enquanto `/admin/ambulantes/produtos` exibe o badge **`Oculto no App (Negociação)`**.
  - **4. Posição na Faixa de Areia (`Beira-mar` vs `Orla / Entrada da praia`):**
    - Seletor obrigatório em `AmbulanteCarrinhoPage.tsx` com microcopy operacional e campo opcional de ponto de referência visual, persistido de forma estruturada em `delivery_referencia` (`[FAIXA:BEIRA_MAR]` / `[FAIXA:ORLA_ENTRADA]`, zero migration destrutiva).
    - Badge de alto contraste exibido tanto em `AmbulantePedidoPage.tsx` (Tomador) quanto em `AmbulantesGerenciarPedidoPage.tsx` (Ambulante) + 2 presets dedicados em `useAmbulanteQuickMessages.ts`.
  - **5. Paridade de Pagamentos com Mototaxistas e Carros:**
    - `AmbulanteCarrinhoPage.tsx` e `AmbulantePedidoPage.tsx` exibem `CheckoutPriceTransparencyCard` + seletores explícitos de **PIX (QR Code + Copia e Cola, Sem acréscimo)** e **Cartão de Crédito (+taxa configurável via gross-up)** alinhados 100% ao `payment-gateway`.
  - **6. SW v11, Validação & Release (`v1.22.0-ambulantes-prod-launch-ux-beach-zone-and-payments`):** Service Worker atualizado para `ubt-v11-prod-20261204`; nova suíte `src/test/ambulantesProdLaunchAndPaymentUX.test.tsx` (`3/3` PASS) + suítes existentes atualizadas; `npx tsc --noEmit`, `npx vitest run --maxWorkers=4`, `npm run build` e varredura de segredos verdes; promovido via fast-forward `main` → `prod`.


- **2026-12-04 (`v1.22.1-ambulantes-gamerbet-categories-and-auto-provider-sync` — Entrada de Ambulantes por Categorias + Dark Gamer/Bet 100% Tomador/Prestador + Clearance `nav-bottom` + Persistência Automática de Prestadores nas 5 Categorias no Admin):**
  - **1. Visão Tomador (`AmbulantesDiscoveryPage.tsx`, `AmbulantesCategoriaAmbulantesPage.tsx`, `AmbulanteCatalogPage.tsx`, `AmbulanteCarrinhoPage.tsx`, `AmbulantePedidoPage.tsx`, `AmbulanteTrustBadges.tsx`):**
    - `AmbulantesDiscoveryPage.tsx` mantém o subtítulo **`"O que você deseja?"`** e exibe exclusivamente a grade/lista de **categorias de produtos** (carregadas de `ambulante_cardapios_padrao` / `CATEGORIAS_MACRO`, sem vitrine individual de `produtos_padrao`), preservando ocultação de **Sorvetes**, busca, filtro por praia e alternância Lista/Mapa (`UBTMap`).
    - Padronização visual 100% **Dark Gamer/Bet** (`#09090B` fundo, `#121215` / `#18181B` cards, `border-zinc-800`, `#00E676` neon com texto `#09090B`), eliminando integralmente fundos azul-marinho/slate legados (`#0B1B3E`, `#0A1628`, `bg-slate-900`, `bg-blue-950`).
  - **2. Visão Prestador Ambulante (`AmbulantesOnlinePage.tsx`, `AmbulantesCatalogoPage.tsx`, `AmbulantesOnboardingPage.tsx`, `AmbulantesGerenciarPedidoPage.tsx`):**
    - Padronização visual 100% **Dark Gamer/Bet** (`#09090B` / `#121215` / `border-zinc-800` / `#00E676`).
    - Correção definitiva do corte atrás da `nav-bottom` (`BottomNav` `z-[1500]`): wrappers com `min-h-dvh overflow-y-auto` (sem `h-screen overflow-hidden`) e respiro inferior seguro `pb-32 pb-[calc(8rem+env(safe-area-inset-bottom))]` (`pb-40 pb-[calc(10rem+env(safe-area-inset-bottom))]` no catálogo com barra fixa).
  - **3. Banco de Dados & Admin — Persistência Automática de Todo Prestador nas 5 Categorias (`20261204233000_auto_persist_providers_in_category_memberships.sql`, aplicada em Homologação e Produção):**
    - `public.association_memberships`: `associacao_id` tornado nullable exclusivamente para `role = 'prestador'` (`CHECK (associacao_id IS NOT NULL OR role = 'prestador')`), unicidade ativa em `(user_id, categoria)` e `get_my_access_context()` preservado (`prestador` nunca recebe `has_admin_access = true`).
    - Função `SECURITY DEFINER` idempotente `public.sync_provider_category_membership(p_user_id, p_categoria, p_associacao_id)` com regra de proteção contra rebaixamento de papéis administrativos (`gestao`, `gerencia`, `colaborador`) + triggers `AFTER INSERT OR UPDATE` nas 5 tabelas de prestadores (`prestador_ambulante`, `prestador_mototaxi`, `prestador_carro`, `diarista_perfis`, `coco_colaboradores`) e `provider_associations` + backfill imediato em Homologação e Produção.
    - RPC `admin_list_association_collaborators(p_categoria, p_associacao_id)` atualizada para retornar `associacao_id`, `associacao_nome` e `kyc_status`, exibindo todos os membros da categoria (incluindo prestadores sem associação vinculada) na visão global de `super_admin`/`admin`/`operator` e preservando isolamento multi-tenant estrito para gestores locais.
    - `AssociationCollaboratorsPanel.tsx`: exibe coluna **Vínculo / KYC** com badge Dark Gamer/Bet **`Sem associação vinculada`** para autônomos e badge de status KYC, mantendo todos os filtros rápidos (`Todos`, `Gestão`, `Gerência`, `Colaborador`, `Prestador`) funcionais.
  - **4. SW v12, Provas & Release (`v1.22.1-ambulantes-gamerbet-categories-and-auto-provider-sync`):** Service Worker atualizado para `ubt-v12-prod-20261204` (`/sw.js?v=20261204_v12`); prova atômica com `ROLLBACK` aprovada em Homologação (`ATOMIC_ROLLBACK_PROOF_PASSED`); nova suíte `src/test/ambulantesGamerBetAndAutoProviderSync.test.tsx` (`4/4` PASS); `npx tsc --noEmit`, `npx vitest run --maxWorkers=4`, `npm run build` e varredura de segredos verdes; promovido via fast-forward `main` → `prod`.


- **2026-12-04 (`v1.23.0-ambulantes-single-col-typography-and-hierarchical-menu-tree` — Tipografia Sans-Serif + Coluna Única na Entrada de Ambulantes + Árvore Hierárquica de Cardápios em 3 Níveis):**
  - **1. Visão Tomador (`AmbulantesDiscoveryPage.tsx`, `AmbulantesCategoriaAmbulantesPage.tsx`, `src/lib/ambulantesCatalog.ts`):**
    - Títulos dos cards de categoria padronizados com tipografia sans-serif legível (`font-sans font-bold tracking-normal`), eliminando a fonte display alargada.
    - Layout convertido de 2 colunas para **coluna única (`grid-cols-1`)** no padrão Dark Gamer/Bet dos cards do Prestador (ícone à esquerda, título + subtítulo + indicador `X online` ao centro, `ChevronRight` à direita).
    - **`Itens de Praia`** normalizado no banco e no helper `splitCategoryTitleAndSubtitle`: título estritamente **`Itens de Praia`** e subtítulo sem parênteses **`Cadeiras, Mesas, Guarda-sóis`**.
  - **2. Banco de Dados (`20261205000000_ambulantes_hierarchical_menu_tree.sql`, aplicada em Homologação e Produção):**
    - Criadas tabelas `public.ambulante_menu_tree` (níveis `1`, `2` e `3`, nós canônicos globais `prestador_id IS NULL` + nós customizados por prestador `prestador_id = auth.uid()`) e `public.prestador_ambulante_menu_config` (overrides de `nome_custom`, `subtitulo_custom`, `preco_venda`, `ativo` por prestador) com RLS completa.
    - Seed canônico idempotente validado em Homologação e Produção com exatamente **53 nós** (**8 categorias nível 1**, **35 sub-categorias/itens nível 2** e **10 sub-sub-categorias/opções nível 3**): Açaí, Bebidas, Churrasco, Itens de Praia, Milho, Porções, Sobremesas e Vestuário.
    - Prova atômica com `ROLLBACK` aprovada em Homologação (`HIERARCHICAL_MENU_ROLLBACK_PROOF_PASSED`).
  - **3. Gestão 3 Níveis no Prestador & Consumo Real no Tomador (`src/lib/ambulanteMenuTree.ts`, `AmbulantesCatalogoPage.tsx`, `AmbulanteCatalogPage.tsx`, `AmbulanteCarrinhoPage.tsx`):**
    - Prestador gerencia **Toggle Ativo/Inativo**, **Editar** (modal Dark Gamer/Bet `z-[10050]`) e **Adicionar** (`+ Nova Categoria`, `+ Adicionar Sub-categoria / Item`, `+ Adicionar Opção / Sub-sub-categoria`) em todos os 3 níveis sem mutar registros canônicos globais.
    - Tomador visualiza apenas nós efetivamente ativos (com ocultação em cascata quando o pai é desativado), monta combinações (ex.: **Açaí → Tamanho + Complementos**, **Bebidas → Batida de frutas → Maracujá/Morango**) e envia ao carrinho com rótulo completo e `produto_id` compatível com FK de `pedido_itens`.
  - **4. SW v13, Validação & Release (`v1.23.0-ambulantes-single-col-typography-and-hierarchical-menu-tree`):** Service Worker atualizado para `ubt-v13-prod-20261204` (`/sw.js?v=20261204_v13`); nova suíte `src/test/ambulantesHierarchicalMenuAndTypography.test.tsx` (`3/3` PASS); `npx tsc --noEmit`, `npx vitest run --maxWorkers=4`, `npm run build` e varredura de segredos verdes; promovido via fast-forward `main` → `prod`.



- **2026-12-04 (`v1.24.0-ambulantes-item-option-groups-and-admin-catalog-sync` — Motor Unificado de Cardápio 4 Níveis + Sincronização Admin Global ↔ Prestador + Terminologia & Configurador do Tomador):**
  - **1. Banco de Dados 4 Níveis & Dupla Autonomia (`20261205010000_ambulantes_items_option_groups_and_admin_sync.sql`, aplicada em Homologação e Produção):**
    - Evolução não-destrutiva de `public.ambulante_menu_tree` para suportar `nivel IN (1, 2, 3, 4)` (**Categoria → Item → Grupo de Opções → Opção**) + colunas `obrigatorio boolean` e `modo_preco text CHECK (modo_preco IN ('base', 'adicional'))`.
    - RLS de dupla autonomia: nós globais (`prestador_id IS NULL`) gerenciáveis por `super_admin`/`admin` e `gestao`/`gerencia` ativos de `ambulantes`; nós individuais (`prestador_id = auth.uid()`) exclusivos do próprio prestador.
    - Seed canônico idempotente validado em Homologação e Produção com exatamente **102 nós globais** (**8 Categorias**, **30 Itens**, **13 Grupos de Opções** e **51 Opções**), preservando **100%** dos nós customizados já existentes em Produção (como `Tipo` sob `Caipirinha`).
    - Prova atômica com `ROLLBACK` aprovada em Homologação (`DUAL_AUTONOMY_ROLLBACK_PROOF_PASSED`).
  - **2. Visão Prestador Ambulante (`src/pages/AmbulantesCatalogoPage.tsx`, `src/lib/ambulanteMenuTree.ts`):**
    - Terminologia 100% limpa: removida qualquer menção a `sub-categoria` / `sub-sub-categoria`, padronizando em **`Item`**, **`Grupo de Opções`** e **`Opção`**, busca com placeholder **`Buscar item ou opção...`** e título de seção **`ITENS & OPÇÕES (N)`**.
    - Botão **`+ Adicionar Item`** removido do topo ao lado de `← Categorias` e posicionado em largura total neon verde imediatamente **abaixo do campo de busca**.
    - CTA fixo de rodapé (`z-[1600]`, acima da `BottomNav` `z-[1500]`) alterado estritamente para **`CONCLUIR`**.
    - Cada Item exibe seus **Grupos de Opções** (`Obrigatório`/`Opcional`, `1 escolha`/`Múltiplas`) e **Opções** com Toggle Ativo/Inativo, Editar (nome, subtítulo, preço base ou `+ R$`), `+ Adicionar Opção` e `+ Novo Grupo de Opções` salvos exclusivamente no perfil individual do prestador.
  - **3. Admin Global (`/admin/ambulantes/produtos` — `src/pages/admin/AdminAmbulantesProdutosPage.tsx`):**
    - Conectado diretamente à `public.ambulante_menu_tree` (`prestador_id IS NULL`) como aba principal **Cardápio Oficial — Itens & Opções (Reflete para Todos os Ambulantes)**, com CRUD completo nos 4 níveis (`+ Nova Categoria`, `+ Adicionar Item`, `+ Adicionar Grupo de Opções`, `+ Adicionar Opção`, Editar, Toggle `ativo_padrao`, Excluir via modal Dark Gamer/Bet sem `window.confirm()`).
    - Preserva **Sorvete** visível no Admin com badge **`Oculto no App (Negociação)`**, respeita RBAC somente leitura de `colaborador`/`operator` e mantém a tabela legada `produtos_padrao`/XLSX/Marcas em aba secundária discreta.
  - **4. Configurador do Tomador & Motor de Preço (`src/pages/AmbulanteCatalogPage.tsx`, `calculateConfiguredItemPrice`):**
    - Itens simples adicionam ao carrinho com 1 toque; itens configuráveis abrem modal Dark Gamer/Bet (`z-[10050]`) listando os Grupos de Opções na ordem, bloqueando a confirmação até que todos os grupos obrigatórios sejam escolhidos, recalculando o preço ao vivo (`base` + `adicional`) e enviando descrição legível ao carrinho (ex.: `Copão — Whisky · Morango · Tropical`).
  - **5. SW v14, Validação & Release (`v1.24.0-ambulantes-item-option-groups-and-admin-catalog-sync`):** Service Worker atualizado para `ubt-v14-prod-20261204` (`/sw.js?v=20261204_v14`); nova suíte `src/test/ambulantesOptionGroupsAndAdminSync.test.tsx` (`4/4` PASS); `npx tsc --noEmit`, `npx vitest run --maxWorkers=4`, `npm run build` e varredura de segredos verdes; promovido via fast-forward `main` → `prod`.



- **2026-12-04 (`v1.25.0-menu-reset-women-only-rides-and-new-categories` — Reset do Cardápio Ambulantes + Recurso "De Mulher para Mulher" em Moto/Carro + Novas Categorias Profissionais):**
  - **1. Cardápio Ambulantes (`AmbulantesCatalogoPage.tsx`):**
    - Adicionado botão discreto Dark Gamer/Bet **`Voltar para configuração padrão`** (`RotateCcw`) na tela raiz (`Meu Cardápio de Praia`) e na categoria aberta, com modal de confirmação Dark Gamer/Bet (`z-[10050]`, zero `window.confirm()`) explicando o escopo exato e preservando 100% dos nós globais (`prestador_id IS NULL`) e de outros prestadores (deleta exclusivamente `prestador_id = auth.uid()` em `prestador_ambulante_menu_config` e `ambulante_menu_tree`).
    - Adicionada micro-explicação objetiva no card de cada Item e no modal de criação diferenciando **Grupo de Opções** (*"Agrupa escolhas com regra — ex.: 'Tamanho' obrigatório ou 'Adicionais' opcionais"*) de **Opção** (*"Adiciona uma escolha direta ao item — ex.: 'Com queijo + R\$ 3,00'"*).
  - **2. Moto e Carro — "De Mulher para Mulher" (`20261205020000_women_to_women_moto_carro.sql` aplicada em Homologação e Produção + Frontend):**
    - `public.profiles.genero` padronizado (`'feminino'`, `'masculino'`, `'outro'`, `'nao_informado'`) com trigger anti-fraude bloqueando alteração pós-KYC aprovado em `prestador_mototaxi`/`prestador_carro` por usuário não-admin (`post_kyc_gender_change_forbidden`).
    - `atender_somente_mulheres boolean` em `prestador_mototaxi` e `prestador_carro` com trava rígida (`only_female_providers_allowed`).
    - `somente_mulheres boolean` e `tomador_genero text` em `mototaxi_corridas` e `carro_corridas`, triggers de criação (`only_female_passengers_allowed`) e aceite (`only_female_driver_allowed` / `provider_women_only_mismatch`) e RLS `SELECT`/`UPDATE` com `public.can_provider_view_ride(...)`.
    - Frontend: seleção de gênero em `ConfigPerfilPage.tsx` (com badge **`Validado no KYC`** quando travado pós-KYC) e `CadastroForm.tsx`; toggle **"De Mulher para Mulher"** exibido **exclusivamente** para `genero === 'feminino'` em `MototaxiTomador.tsx`, `CarroTomador.tsx`, `PrestadorMototaxiOnline.tsx` e `PrestadorCarroOnline.tsx` + filtro em tempo real (`shouldProviderSeeRide`) e badges discretos nas corridas/chamados.
    - Prova atômica com `ROLLBACK` aprovada em Homologação (`WOMEN_ONLY_AND_MENU_RESET_ROLLBACK_PROOF_PASSED`, 6/6 cenários confirmados, `leftover_proof_users = 0`).
  - **3. Categorias Profissionais (`AppHome.tsx`, `ConfigServicosPage.tsx`, `Services.tsx`):**
    - Removida definitivamente **`Praia`** e incluídas **`Adegas`**, **`Casa & Reparos`** e **`Esportes & Bem-estar`** como **`Em breve`**, preservando a ordenação alfabética estrita `sortVerticalItems` (Produção Ativos: `Ambulantes`, `Carros`, `Côco & Cia`, `Mototaxi`; Em breve: `Adegas`, `Beleza`, `Casa & Reparos`, `Diaristas`, `Esportes & Bem-estar`; Homologação Ativos: `Ambulantes`, `Carros`, `Côco & Cia`, `Diaristas`, `Mototaxi`; Em breve: `Adegas`, `Beleza`, `Casa & Reparos`, `Esportes & Bem-estar`).
  - **4. SW v15, Validação & Release (`v1.25.0-menu-reset-women-only-rides-and-new-categories`):** Service Worker atualizado para `ubt-v15-prod-20261204` (`/sw.js?v=20261204_v15`); nova suíte `src/test/womenOnlyRidesResetMenuAndCategories.test.tsx` (`4/4` PASS); `npx tsc --noEmit`, `npx vitest run --maxWorkers=4`, `npm run build` e varredura de segredos verdes; promovido via fast-forward `main` → `prod`.



- **2026-12-04 (`v1.26.0-admin-db-scaffold-adegas-casa-reparos-esportes-bem-estar` — Estruturação no Banco de Dados e Painel Admin das 3 Novas Categorias "Em breve": Adegas, Casa & Reparos e Esportes & Bem-estar):**
  - **1. Banco de Dados (`20261205030000_scaffold_new_verticals_adegas_casa_reparos_esportes.sql`, aplicada em Homologação e Produção):**
    - Criadas as 3 novas tabelas de prestadores com **RLS habilitada** (4 policies cada) e trava anti-autoaprovação de KYC (`kyc_self_approval_forbidden`): `public.prestador_adega` (`adegas`), `public.prestador_casa_reparos` (`casa_reparos`) e `public.prestador_esportes_bem_estar` (`esportes_bem_estar`).
    - Expandida `public.normalize_association_categoria()` para aceitar `adegas`, `casa_reparos` e `esportes_bem_estar` (e variações com hífen/singular), estendendo automaticamente todo o motor multi-tenant (`association_memberships`, `associations`, `get_my_access_context`, `admin_upsert_association_membership`, `_resolve_caller_assoc_context_for_category`).
    - Criados os 3 triggers `AFTER INSERT OR UPDATE` (`trg_sync_provider_adega_membership`, `trg_sync_provider_casa_reparos_membership`, `trg_sync_provider_esportes_membership`) chamando `public.sync_provider_category_membership()` para persistir automaticamente todo prestador cadastrado (com ou sem associação vinculada) em `public.association_memberships` sem elevar acesso administrativo.
    - Atualizada a RPC `public.admin_list_association_collaborators()` com resolução real de `kyc_status` nas 3 novas tabelas + `NOTIFY pgrst, 'reload schema'`.
    - Prova atômica com `ROLLBACK` aprovada em Homologação (`NEW_VERTICALS_SCAFFOLD_ROLLBACK_PROOF_PASSED`, `leftover_proof_users = 0`).
  - **2. Painel Admin, RBAC & Dashboards Reais (`accessControl.ts`, `AdminRoute.tsx`, `AdminLayout.tsx`, `AdminVerticalScaffoldDashboardPage.tsx`, `App.tsx`):**
    - Registrados os 3 grupos no menu lateral do Admin com badge discreto **`Em breve`** e subitens **`Dashboard`** e **`Colaboradores`**: `/admin/adegas/*`, `/admin/casa-reparos/*` e `/admin/esportes-bem-estar/*`.
    - Criado `AdminVerticalScaffoldDashboardPage.tsx` (Dark Gamer/Bet `#09090B` / `#121215` / `#00E676`, zero mocks), consultando ao vivo `prestador_*`, `association_memberships` e `associations` com 4 KPIs reais (`Total de Prestadores`, `KYC Aprovado`, `KYC Pendente`, `Equipe & Associações`), badge **`EM BREVE NO APP`**, modo somente leitura para `colaborador`/`operator` e CTA direto para `AssociationCollaboratorsPanel`.
    - Preservado bloqueio **`Em breve`** no App público (`AppHome.tsx` / `verticalFlags.ts`) sem liberar nenhuma das 3 verticais ao público final.
  - **3. SW v16, Validação & Release (`v1.26.0-admin-db-scaffold-adegas-casa-reparos-esportes-bem-estar`):** Service Worker atualizado para `ubt-v16-prod-20261204` (`/sw.js?v=20261204_v16`); nova suíte `src/test/adminNewVerticalsScaffold.test.tsx` (`4/4` PASS); `npx tsc --noEmit`, `npx vitest run --maxWorkers=4`, `npm run build` e varredura de segredos verdes; promovido via fast-forward `main` → `prod`.



- **2026-12-04 (`v1.26.1-prestador-area-new-coming-soon-categories` — Espelhamento das Novas Categorias "Em breve" na Área do Prestador + Ordenação Alfabética Determinística, Frontend-Only):**
  - **1. Área do Prestador (`PrestadorHome.tsx`, `ConfigServicosPage.tsx`, `ConfigIndexPage.tsx`):**
    - Espelhadas **`Adegas`** (`Wine`), **`Beleza`** (`Scissors`), **`Casa & Reparos`** (`Wrench`) e **`Esportes & Bem-estar`** (`Dumbbell`) no mesmo padrão visual Dark Gamer/Bet, badge **`Em breve`** e bloqueio de clique/navegação já aplicados a **`Diaristas`** em Produção (zero abertura de onboarding/KYC e zero resíduo de `Praia`).
    - Aplicada ordenação alfabética determinística via `sortVerticalItems` (`localeCompare("pt-BR")`) em dois blocos (**Ativos A→Z → Em breve A→Z**) tanto em **Meus Serviços Ativos** quanto em **Mais Oportunidades** (`PrestadorHome.tsx`), em **Serviços que Presto** (`ConfigServicosPage.tsx`, incluindo `Diaristas` no bloco `"Em breve"` em Produção) e na seção **Categorias** do Prestador (`ConfigIndexPage.tsx`).
    - Reforçado o respiro inferior seguro (`pb-32 pb-[calc(8rem+env(safe-area-inset-bottom))]`) nas 3 telas para clearance acima da `BottomNav (z-[1500])`.
  - **2. SW v17, Validação & Release (`v1.26.1-prestador-area-new-coming-soon-categories`):** Service Worker atualizado para `ubt-v17-prod-20261204` (`/sw.js?v=20261204_v17`); nova suíte `src/test/prestadorComingSoonCategories.test.tsx` (`4/4` PASS); `npx tsc --noEmit`, `npx vitest run --maxWorkers=4`, `npm run build` e varredura de segredos verdes; zero migrations; promovido via fast-forward `main` → `prod`.



- **2026-12-05 (`v1.27.0-unified-kyc-wizard-modal-all-categories` — Release 1 do Fluxo Unificado de KYC em Modais para Todas as Categorias + Banco Padronizado + Reuso do Box Mercado Pago com Retomada OAuth):**
  - **1. Banco de Dados (`20261205040000_unified_kyc_wizard_schema.sql`, aplicada e verificada em Homologação e Produção):**
    - `public.profiles`: adicionadas/garantidas `cpf`, `data_nascimento` e `genero` (mantendo a trava anti-fraude `post_kyc_gender_change_forbidden`).
    - `public.prestador_beleza`: criada com RLS ativa (4 policies), trava `kyc_self_approval_forbidden`, trigger `trg_sync_provider_beleza_membership` chamando `sync_provider_category_membership(..., 'beleza', NULL)` e inclusão de `'beleza'` em `normalize_association_categoria()` e `admin_list_association_collaborators()`.
    - Colunas KYC padronizadas não-destrutivas em `prestador_mototaxi`, `prestador_carro`, `prestador_ambulante` (expandindo `tipo_estrutura` para `quiosque`/`bicicleta` e atualizando `submit_ambulante_kyc` mantendo retrocompatibilidade), `diarista_perfis`, `prestador_beleza`, `prestador_esportes_bem_estar`, `prestador_casa_reparos` e `prestador_adega` (`cep`, `rua`, `numero`, `bairro`, `cidade`, `estado`, `cnpj`, `cnpj_doc_url`, `inscricao_estadual`, `inscricao_estadual_doc_url`, `alvara_funcionamento_url`, `bairros_atendidos`, `possui_veiculo_entrega`, `veiculos_entrega`), além das policies de storage `kyc-documents` + `NOTIFY pgrst, 'reload schema'`.
    - Prova atômica com `ROLLBACK` aprovada em Homologação (`UNIFIED_KYC_WIZARD_ROLLBACK_PROOF_PASSED`, `leftover_proof_users = 0`).
  - **2. Reuso do Box Mercado Pago & Catálogos de Ubatuba (`MercadoPagoConnectBox.tsx`, `ConfigFinanceiroPage.tsx`, `ubatubaLocations.ts`):**
    - Extraído `src/components/financeiro/MercadoPagoConnectBox.tsx` reutilizado tanto em `/app/config/financeiro` quanto no Passo 2 do Wizard KYC (zero duplicação e zero `window.confirm()`), com persistência `sessionStorage` (`ubt_kyc_wizard_resume`) para retomada automática pós-OAuth.
    - Criado `src/lib/ubatubaLocations.ts` com `PRAIAS_UBATUBA` (60+ praias em ordem alfabética + `"Outra"`) e `BAIRROS_UBATUBA` (54 bairros em ordem alfabética).
  - **3. Motor Unificado `<ProviderKycWizardModal />` (`z-[10050]`, Dark Gamer/Bet) & Integração nos Fluxos do Prestador:**
    - Etapas exatas por família: **Mototaxistas/Carros** (6 etapas, com `qtd_portas` e `ar_condicionado` exclusivos de Carros), **Ambulantes** (6 etapas, com `Entrega` + taxa e `Praia de Atuação` + `"Outra"` manual + estrutura), **Diaristas/Beleza/Esportes & Bem-estar/Casa & Reparos** (4 etapas) e **Adegas** (7 etapas, com CEP/ViaCEP + GPS opcional, CNPJ/IE/Alvará, busca/autocomplete + checkboxes de `BAIRROS_UBATUBA` e veículos de entrega Moto/Carro/Não).
    - Integrado em `PrestadorHome.tsx`, `ProviderActivationGate.tsx`, `PrestadorMototaxiOnboarding.tsx`, `PrestadorCarroOnboarding.tsx`, `AmbulantesOnboardingPage.tsx` e `DiaristaOnboardingPage.tsx` mantendo as categorias "Em breve" bloqueadas no App público.
  - **4. SW v18, Validação & Release (`v1.27.0-unified-kyc-wizard-modal-all-categories`):** Service Worker atualizado para `ubt-v18-prod-20261205` (`/sw.js?v=20261205_v18`); nova suíte `src/test/unifiedKycWizardModal.test.tsx` (`4/4` PASS); `npx tsc --noEmit`, `npx vitest run --maxWorkers=4`, `npm run build` e varredura de segredos verdes; promovido via fast-forward `main` → `prod`.



- **2026-12-05 (`v1.27.1-post-kyc-dossier-config-admin-tabs-and-pdf` — Release 2 do Fluxo Unificado de KYC: Dossiê Pós-KYC Editável no Config + Abas Dinâmicas no Admin Clientes + Consulta Isolada em Colaboradores + PDF Único):**
  - **1. Banco de Dados & Storage (`20261205050000_post_kyc_dossier_rpcs_and_storage.sql`, aplicada e verificada em Homologação e Produção):**
    - Criada RPC `public.admin_list_client_kyc_categories(p_user_id uuid)` (`SECURITY DEFINER`, restrita a `is_admin()` ou próprio usuário) listando todas as categorias em que o cliente possui cadastro/KYC para montagem das abas dinâmicas em `/admin/clientes/:id`.
    - Criada RPC `public.admin_get_provider_category_kyc_dossier(p_user_id uuid, p_categoria text)` (`SECURITY DEFINER`) com isolamento rigoroso por categoria (`category_scope_forbidden` para gestores/colaboradores tentando consultar categoria diferente ou prestador de outra associação) retornando exclusivamente `dados_pessoais`, status resumido de `mercado_pago` (sem tokens/segredos) e `categoria_dados` da tabela específica solicitada.
    - Policy `Authorized KYC dossier viewers can read kyc documents` aplicada em `storage.objects` (`kyc-documents`) + `NOTIFY pgrst, 'reload schema'`.
    - Prova atômica com `ROLLBACK` aprovada em Homologação (`POST_KYC_DOSSIER_ROLLBACK_PROOF_PASSED`, `leftover_proof_users = 0`), comprovando 2 abas dinâmicas, zero vazamento cross-category e bloqueio `category_scope_forbidden`.
  - **2. PDF Único & Componente Compartilhado `<ProviderKycDossierView />` (`src/lib/kycPdfExport.ts`, `src/components/kyc/ProviderKycDossierView.tsx`):**
    - `exportKycDossierToSinglePdf(dossier)` via `jspdf` gerando 1 único arquivo `.pdf` (`ubt-kyc-<categoria>-<nome-slug>.pdf`) com cabeçalho oficial UBT, Dados Pessoais + Mercado Pago, Dados Específicos da Categoria e incorporação segura de imagens/anexos.
    - `<ProviderKycDossierView />` (Dark Gamer/Bet) em 3 modos estritos: `self_edit` (edição + upload + `Exportar PDF`), `admin_full_tab` (visualização ampliável + `Exportar PDF`) e `category_readonly` (badge **`Modo Consulta · Apenas leitura (sem edição e sem exportação)`**, zero inputs editáveis, zero botão Salvar, zero `Exportar PDF` e zero links `download`).
  - **3. Integração nas 3 Telas de Destino:**
    - **App Config:** criada `ConfigCategoriaKycPage.tsx` na rota `/app/config/servicos/:categoria` (com fallback automático para `<ProviderKycWizardModal />` quando KYC ainda não concluído e clearance `pb-32` / `safe-area-inset-bottom`), integrada em `ConfigServicosPage.tsx` e `ConfigIndexPage.tsx`.
    - **Admin Clientes (`/admin/clientes/:id` — `AdminClienteDetailPage.tsx`):** barra de abas dinâmicas (`Dados Gerais` + 1 aba por categoria KYC) renderizando `<ProviderKycDossierView mode="admin_full_tab" />` com `Exportar PDF`.
    - **Admin Colaboradores (`/admin/:categoria/colaboradores` — `AssociationCollaboratorsPanel.tsx`):** botão **`Ver Ficha`** (ícone `Eye`, disponível inclusive para `colaborador` read-only) abrindo modal fullscreen Dark Gamer/Bet (`z-[10050]`) em `mode="category_readonly"`.
  - **4. SW v19, Validação & Release (`v1.27.1-post-kyc-dossier-config-admin-tabs-and-pdf`):** Service Worker atualizado para `ubt-v19-prod-20261205` (`/sw.js?v=20261205_v19`); nova suíte `src/test/postKycDossierAndPdf.test.tsx` (`4/4` PASS); `npx tsc --noEmit`, `npx vitest run --maxWorkers=4`, `npm run build` e varredura de segredos verdes; promovido via fast-forward `main` → `prod`.



- **2026-12-05 (`v1.27.2-config-kyc-cleanup-and-admin-eye-icon` — Refinamento do Menu Config para Exibir Somente Categorias Cadastradas + Página Única KYC Limpa + Botão Circular Icon-Only `Eye` em Colaboradores do Admin, Frontend-Only):**
  - **1. Menu Config (`useMyRegisteredKycCategories.ts`, `ConfigServicosPage.tsx`, `ConfigIndexPage.tsx`, `ConfigCategoriaKycPage.tsx`):**
    - Criado hook compartilhado `useMyRegisteredKycCategories(user.uid)` consultando `admin_list_client_kyc_categories(user.uid)` (com fallback seguro nas tabelas de prestador do próprio `auth.uid()`).
    - `ConfigServicosPage.tsx` e a seção **Categorias** de `ConfigIndexPage.tsx` passam a exibir **exclusivamente** as categorias onde o usuário realmente possui cadastro (1 único botão/card Dark Gamer/Bet por categoria em ordem alfabética → `/app/config/servicos/:categoria`), removendo categorias não cadastradas, itens "Em breve" e sub-opções operacionais (`Taxa de Entrega Individual`, `Cardápio & Estoque Diário`, switches/toggles), com empty state honesto levando para `Mais Oportunidades` (`/app/prestador/home`).
    - `ConfigCategoriaKycPage.tsx` simplificada com cabeçalho limpo (`← Voltar` + nome da categoria) exibindo diretamente `<ProviderKycDossierView mode="self_edit" />` em página única contínua (sem abas/pílulas superiores e sem banners de cadastro guiado), mantendo `PrestadorHome.tsx` intocado.
  - **2. Admin Colaboradores (`AssociationCollaboratorsPanel.tsx`):**
    - Botão da coluna **Ações** ajustado para botão circular **icon-only (`Eye`, `w-9 h-9 rounded-full`)** em verde `#00E676` alinhado exatamente às mesmas dimensões e estética Dark Gamer/Bet do botão circular `Trash2` ao lado, com `aria-label="Ver Ficha"` e `title="Ver Ficha"`, preservando integralmente o modal `mode="category_readonly"`.
  - **3. SW v20, Validação & Release (`v1.27.2-config-kyc-cleanup-and-admin-eye-icon`):** Service Worker atualizado para `ubt-v20-prod-20261205` (`/sw.js?v=20261205_v20`); suítes `prestadorComingSoonCategories.test.tsx` e `postKycDossierAndPdf.test.tsx` atualizadas; `npx tsc --noEmit`, `npx vitest run --maxWorkers=4`, `npm run build` e varredura de segredos verdes; zero migrations; promovido via fast-forward `main` → `prod`.



- **2026-12-05 (`v1.28.0-adegas-db-seed-admin-and-prestador-app` — Release 1 da Vertical Adegas: Banco + Seed Canônico 122 Itens + Admin `/admin/adegas/produtos` com Média dos Prestadores + App do Prestador Adega):**
  - **1. Banco de Dados & Seed Canônico (`20261205060000_adegas_catalog_orders_and_seed.sql`, aplicada e verificada em Homologação e Produção):**
    - `public.prestador_adega` evoluída com `latitude`, `longitude`, `online`, `aceita_entrega`, `aceita_retirada`, `taxa_entrega`, `aviso_frete_ativo` e `horario_funcionamento`.
    - Criadas `public.adega_catalogo_itens` (dupla autonomia: globais `prestador_id IS NULL` + próprios do prestador `prestador_id = auth.uid()`), `public.prestador_adega_cardapio_config`, `public.adega_pedidos` e `public.adega_pedido_itens` com RLS completa.
    - Criada RPC `public.admin_list_adega_catalog_with_avg()` retornando `media_preco_prestadores` (`ROUND(AVG(preco_venda), 2)`) e `total_prestadores_ativos` em tempo real.
    - Seed canônico idempotente validado em Homologação e Produção com exatamente **122 itens globais**: `bebidas_alcoolicas` (**38**), `bebidas_nao_alcoolicas` (**17**), `cigarros_tabacaria` (**32**), `snacks_doces` (**24**) e `gelos_churrasco` (**11**).
    - Prova atômica com `ROLLBACK` aprovada em Homologação (`ADEGAS_PHASE1_ROLLBACK_PROOF_PASSED`, `leftover_proof_users = 0`), confirmando média exata (`10.00` + `14.00` → `12.00`, `total_prestadores_ativos = 2`) e isolamento do reset individual.
  - **2. Painel Admin (`/admin/adegas/produtos` — `AdminAdegasProdutosPage.tsx` + `AdminLayout.tsx` + `App.tsx`):**
    - Adicionado item **`Produtos & Cardápio`** no submenu de Adegas e tabela Dark Gamer/Bet com abas das 5 seções, busca, colunas lado a lado **`Preço Sugerido (R$)`** e **`Média dos Prestadores (R$)`**, CRUD completo global (zero `window.confirm()`) e modo somente leitura para `colaborador`/`operator`.
  - **3. App Prestador Adega (`PrestadorAdegaOnlinePage.tsx` e `PrestadorAdegaCardapioPage.tsx`):**
    - Painel operacional `/app/prestador/adegas/online`: toggle Online/Offline, switch rápido **`Fazendo Entregas`** vs **`Somente Retirada no Local`**, checkboxes Entrega (com **Valor do Frete** e aviso de acréscimo) & Retirada no balcão, lista de pedidos ativos e botão destacado **`Chamar Mototaxista UBT para Entrega`** (`/app/mototaxi?modo=entrega` com endereços/coordenadas).
    - Cardápio `/app/prestador/adegas/cardapio`: preço sugerido discreto exclusivo da área Prestador (`Sugerido: R$ XX,XX`), edição de preço/nome/descrição, `+ Adicionar Item Próprio`, botão **`Resetar Cardápio Padrão`** com modal Dark Gamer/Bet (`z-[10050]`) e CTA fixo **`CONCLUIR`** (`z-[1600]`).
    - Mantida flag pública de **Adegas** como **`Em breve`** no App do Tomador até a Release 2.
  - **4. SW v21, Validação & Release (`v1.28.0-adegas-db-seed-admin-and-prestador-app`):** Service Worker atualizado para `ubt-v21-prod-20261205` (`/sw.js?v=20261205_v21`); nova suíte `src/test/adegasPhase1DbAdminAndPrestador.test.tsx` (`4/4` PASS); `npx tsc --noEmit`, `npx vitest run --maxWorkers=4`, `npm run build` e varredura de segredos verdes; promovido via fast-forward `main` → `prod`.


- **2026-12-05 (`v1.28.1-adegas-tomador-maps-checkout-and-prod-launch` — Release 2 & Lançamento Oficial da Vertical Adegas em Produção e Homologação: App Tomador + Google Maps `UBTMap` + Checkout Mercado Pago PIX/Cartão + Ativação Pública):**
  - **1. Edge Functions Mercado Pago (`payment-gateway` & `payment-webhook`, publicadas em Homologação `xqujubbqcfqxkfczbidq` e Produção `bfqidoduceusbqlnrsol`):**
    - Adicionado `ServiceType = "adega"` em `src/components/Payment/types.ts`, `payment-gateway/index.ts` e `payment-webhook/index.ts`.
    - Implementadas ações `create_adega_pix_charge` e `check_adega_pix_status` + suporte completo a pagamento de cartão via `CheckoutUniversal` (`serviceType="adega"` / `order_type: "adega"`), com validação rígida de ownership (`403 customer_not_assigned` / `403 provider_mismatch`), guarda de idempotência (`already_paid`), persistência de `pix_copy_paste`/`mp_payment_id`/`payment_method` e liquidação automática no `payment-webhook` promovendo `payment_status = 'paid'` e `status: 'pending' -> 'confirmed'` em `public.adega_pedidos`.
    - Prova atômica com `ROLLBACK` aprovada em Homologação (`ADEGAS_PHASE2_ROLLBACK_PROOF_PASSED`, `leftover_proof_users = 0`), confirmando inserção real em `adega_pedidos` + `adega_pedido_itens` (com modalidade e frete) e isolamento rígido de RLS (terceiro não participante: `0/0`; tomador: `1/2`; prestador: `1/2`).
  - **2. App do Tomador Adegas (`src/lib/adegaCart.ts`, `AdegasDiscoveryPage.tsx`, `AdegaCatalogPage.tsx`, `AdegaCarrinhoPage.tsx`, `AdegaPedidoPage.tsx` e rotas em `src/App.tsx`):**
    - `/app/adegas` (`AdegasDiscoveryPage.tsx`): consulta real em `prestador_adega` (`kyc_status='approved'`, `online=true`), alternância **Lista / Mapa** com Google Maps `<UBTMap>` + `<AdvancedMarker>` (zero Leaflet), filtro de distância Haversine (`Até 2 km`, `Até 5 km`, `Até 10 km`, `Até 20 km`, `Todas`, ordenação por proximidade), toggle **`Somente entrega`** (`aceita_entrega = true`) e empty state honesto.
    - `/app/adegas/:prestadorId` (`AdegaCatalogPage.tsx`): regra rígida de vitrine exibindo **exclusivamente** itens ativos e em estoque configurados pelo prestador (`prestador_adega_cardapio_config`), **sem nunca exibir `preco_sugerido` ou `"Sugerido"` no DOM do Tomador**, com abas por seção, busca, badge `+18` e barra flutuante **`Ver carrinho`** em `z-[1600]` acima da `BottomNav (1500)`.
    - `/app/adegas/carrinho` (`AdegaCarrinhoPage.tsx`): seletor Entrega vs. Retirada no balcão respeitando `aceita_entrega`/`aceita_retirada`, aviso explícito de frete na entrega, `<GpsAddressNumberModal />` (`z-[10100]`) + campo de referência, checkbox obrigatório **`+18`** quando houver itens `proibido_menores`, resumo transparente (Subtotal + **Preço do frete** + `<CheckoutPriceTransparencyCard />` PIX Sem acréscimo vs. Cartão +4,99%), gravação segura em `adega_pedidos` + `adega_pedido_itens` (com reversão em caso de falha) e CTA fixo **`Finalizar Pedido`** em `z-[1600]`.
    - `/app/adegas/pedido/:id` (`AdegaPedidoPage.tsx`): linha do tempo em tempo real + checkout unificado Mercado Pago (PIX com QR Code, Copia e Cola e polling automático + Cartão via `<CheckoutUniversal serviceType="adega" />`) e cancelamento via modal customizado (zero `window.confirm()`).
  - **3. Ativação Oficial em Produção & Homologação (`verticalFlags.ts`, `AppHome.tsx`, `PrestadorHome.tsx`, `Services.tsx`, `SaibaMaisPage.tsx`, `AdminLayout.tsx`, `AdminVerticalScaffoldDashboardPage.tsx`):**
    - Vertical `adegas` ativada simultaneamente em Produção e Homologação (`isVerticalEnabled("adegas") === true`): 1ª categoria ativa em ordem alfabética no grid do Tomador (`Adegas`, `Ambulantes`, `Carros`, `Côco & Cia`, `Mototaxi`) e na Área do Prestador (`Meus Serviços Ativos` com toggle online + `Mais Oportunidades` acionando `<ProviderKycWizardModal category="adegas" />`).
    - Removida a tag `"Em breve"` de **Adegas** no menu lateral do Admin (`AdminLayout.tsx`) e promovido o Dashboard Admin de Adegas para o badge **`ATIVA NO APP`** exibindo contagem real de `adega_pedidos`.
  - **4. SW v22, Validação & Release (`v1.28.1-adegas-tomador-maps-checkout-and-prod-launch`):** Service Worker atualizado para `ubt-v22-prod-20261205` (`/sw.js?v=20261205_v22`); nova suíte `src/test/adegasPhase2TomadorMapsCheckoutAndLaunch.test.tsx` (`5/5` PASS) e atualização das suítes de ordenação/flags; `npx tsc --noEmit`, `npx vitest run --maxWorkers=4`, `npm run build` e varredura de segredos verdes; promovido via fast-forward `main` → `prod`.


- **2026-12-05 (`v1.29.0-pizzas-db-seed-kyc-admin-and-prestador-app` — Release 1 da Vertical Pizzas: Banco de Dados + Seed Canônico 57 Itens + KYC 7 Etapas + Painel Admin `/admin/pizzas/*` + App Prestador Pizzaria):**
  - **1. Banco de Dados & Seed Canônico (`20261205070000_pizzas_vertical_catalog_orders_and_seed.sql`, aplicada em Homologação `xqujubbqcfqxkfczbidq` e Produção `bfqidoduceusbqlnrsol`):**
    - Criada `public.prestador_pizza` (identidade/KYC 7 etapas, coordenadas Maps, online, entrega/retirada, frete, `tempo_medio_preparo_min`, `permite_meio_a_meio`, `tamanhos_ativos` e multiplicadores Broto/Média/Família) com RLS completa, trava `kyc_self_approval_forbidden` e trigger automático `sync_provider_category_membership(NEW.user_id, 'pizzas', NULL)`.
    - Expandidas `normalize_association_categoria()`, `admin_list_association_collaborators()`, `admin_list_client_kyc_categories()` e `admin_get_provider_category_kyc_dossier()` para suportar `'pizzas'` com isolamento estrito por categoria.
    - Criadas `public.pizza_catalogo_itens` (dupla autonomia + `ingrediente_principal` + `ingredientes_tags`), `public.prestador_pizza_cardapio_config`, RPC `public.admin_list_pizza_catalog_with_avg()`, `public.pizza_pedidos` e `public.pizza_pedido_itens` (com `CHECK` constraint `chk_pizza_meio_a_meio_maior_valor` garantindo no banco que `preco_unitario >= GREATEST(sabor_1_preco, COALESCE(sabor_2_preco, 0)) + borda_preco`).
    - Seed canônico idempotente validado em Homologação e Produção com exatamente **57 itens globais** nas 6 seções: `tradicionais` (**15**), `especiais` (**13**), `vegetarianas` (**7**), `doces` (**8**), `bordas` (**6**) e `bebidas` (**8**).
    - Prova atômica com `ROLLBACK` aprovada em Homologação (`PIZZAS_PHASE1_ROLLBACK_PROOF_PASSED`, `leftover_proof_users = 0`), confirmando trigger de membership + dossiê KYC, média exata (`58.00` + `66.00` → `62.00`), bloqueio via `CHECK` de Meio a Meio abaixo do maior valor e isolamento do reset individual.
  - **2. Helper de Domínio, KYC Unificado (7 Etapas) & Painel Admin (`pizzasCatalog.ts`, `ProviderKycWizardModal.tsx`, `ProviderKycDossierView.tsx`, `kycPdfExport.ts`, `useMyRegisteredKycCategories.ts`, `ConfigCategoriaKycPage.tsx`, `accessControl.ts`, `AdminRoute.tsx`, `AdminLayout.tsx`, `AdminVerticalScaffoldDashboardPage.tsx`, `AdminPizzasProdutosPage.tsx`):**
    - Criado `src/lib/pizzasCatalog.ts` com `calculatePizzaHalfAndHalfPrice()` (maior valor sempre predomina + borda + escala de tamanho) e `filterAndSortPizzas()` (ordem alfabética, por preço e por ingrediente principal).
    - Integrado `'pizzas'` no Wizard KYC (7 etapas de estabelecimento físico), dossiê Config/Admin + PDF único e painel Admin (`/admin/pizzas/dashboard`, `/admin/pizzas/colaboradores` e `/admin/pizzas/produtos` com Preço Sugerido + Média dos Prestadores lado a lado e Modo Somente Leitura).
  - **3. App Prestador Pizzaria (`PrestadorPizzaOnlinePage.tsx` e `PrestadorPizzaCardapioPage.tsx`):**
    - Painel operacional `/app/prestador/pizzas/online`: Online/Offline, Fazendo Entregas vs. Somente Retirada no Local, Valor do Frete com aviso, regras de Meio a Meio / Tamanhos ativos / Tempo médio de preparo, lista de pedidos ativos exibindo `½ Sabor 1 + ½ Sabor 2` + tamanho + borda e botão destacado `Chamar Mototaxista UBT para Entrega`.
    - Cardápio `/app/prestador/pizzas/cardapio`: preço sugerido discreto exclusivo do prestador (`Sugerido: R$ XX,XX`), edição/toggle/item próprio, `Resetar Cardápio Padrão` com modal Dark Gamer/Bet (`z-[10050]`, zero `window.confirm()`) e CTA fixo `CONCLUIR` (`z-[1600]`).
    - Mantida `pizzas` ainda não exposta como ativa no App público do Tomador durante a Release 1.
  - **4. SW v23, Validação & Release (`v1.29.0-pizzas-db-seed-kyc-admin-and-prestador-app`):** Service Worker atualizado para `ubt-v23-prod-20261205` (`/sw.js?v=20261205_v23`); nova suíte `src/test/pizzasPhase1DbKycAdminAndPrestador.test.tsx` (`5/5` PASS); `npx tsc --noEmit`, `npx vitest run --maxWorkers=4`, `npm run build` e varredura de segredos verdes; promovido via fast-forward `main` → `prod`.


- **2026-12-05 (`v1.29.1-pizzas-tomador-maps-checkout-and-prod-launch` — Release 2 & Lançamento Oficial da Vertical Pizzas em Produção e Homologação: App Tomador + Google Maps `UBTMap` + 3 Filtros + Montador Meio a Meio + Checkout Mercado Pago PIX/Cartão + Ativação Pública):**
  - **1. Edge Functions Mercado Pago (`payment-gateway` & `payment-webhook`, publicadas em Homologação `xqujubbqcfqxkfczbidq` e Produção `bfqidoduceusbqlnrsol`):**
    - Adicionado `ServiceType = "pizza"` em `src/components/Payment/types.ts`, `payment-gateway/index.ts` e `payment-webhook/index.ts`.
    - Implementadas ações `create_pizza_pix_charge` e `check_pizza_pix_status` + suporte completo a Cartão via `CheckoutUniversal` (`serviceType="pizza"` / `order_type: "pizza"`), com validação rígida de ownership (`403 customer_not_assigned` / `403 provider_mismatch`), guarda de idempotência (`already_paid`) e liquidação automática no `payment-webhook` promovendo `payment_status = 'paid'` e `status: 'pending' -> 'confirmed'` em `public.pizza_pedidos`.
    - Prova atômica com `ROLLBACK` aprovada em Homologação (`PIZZAS_PHASE2_ROLLBACK_PROOF_PASSED`, `leftover_proof_users = 0`), confirmando inserção completa de pedido Meio a Meio + bebida em `pizza_pedidos` + `pizza_pedido_itens` e isolamento rígido de RLS (`intruder = 0/0`, `tomador = 1/2`, `provider = 1/2`).
  - **2. App do Tomador Pizzas (`src/lib/pizzaCart.ts`, `PizzasDiscoveryPage.tsx`, `PizzaCatalogPage.tsx`, `PizzaCarrinhoPage.tsx`, `PizzaPedidoPage.tsx` e rotas em `src/App.tsx`):**
    - `/app/pizzas` (`PizzasDiscoveryPage.tsx`): consulta real em `prestador_pizza` (`kyc_status='approved'`, `online=true`), alternância **Lista / Mapa** com Google Maps `<UBTMap>` + `<AdvancedMarker>` (zero Leaflet), filtro de distância Haversine (`Até 2 km`, `Até 5 km`, `Até 10 km`, `Até 20 km`, `Todas`), toggle **`Somente entrega`**, tempo médio de preparo e badge **`Meio a Meio`**.
    - `/app/pizzas/:prestadorId` (`PizzaCatalogPage.tsx`): vitrine exclusiva exibindo somente itens ativos configurados pela pizzaria (zero exposição de `preco_sugerido` ou `"Sugerido"`), os **3 filtros combináveis** via `filterAndSortPizzas` (**Ordem Alfabética `A→Z` vs. Menor/Maior Preço**, **Ingrediente Principal + busca instantânea**, **Abas de Seção**) e **Modal Montador Dark Gamer/Bet (`z-[10050]`)** para Inteira/Meio a Meio (tamanhos com multiplicadores da pizzaria, seletor de 2ª metade, destaque transparente da predominância do maior valor via `calculatePizzaHalfAndHalfPrice` e bordas recheadas), com barra flutuante **`Ver carrinho`** em `z-[1600]`.
    - `/app/pizzas/carrinho` (`PizzaCarrinhoPage.tsx`): exibição detalhada `Pizza <Tam> · ½ Sabor 1 + ½ Sabor 2 · Borda`, entrega com aviso explícito de frete + `<GpsAddressNumberModal />` (`z-[10100]`) vs. retirada `R$ 0,00`, `<CheckoutPriceTransparencyCard />` (PIX Sem acréscimo vs. Cartão +4,99%), gravação segura em `pizza_pedidos` + `pizza_pedido_itens` (com cancelamento automático em caso de falha nos itens) e CTA fixo **`Finalizar Pedido`** em `z-[1600]`.
    - `/app/pizzas/pedido/:id` (`PizzaPedidoPage.tsx`): linha do tempo em tempo real + checkout unificado Mercado Pago (PIX `create_pizza_pix_charge` + polling `check_pizza_pix_status` e Cartão `<CheckoutUniversal serviceType="pizza" />`) + cancelamento em modal próprio.
  - **3. Ativação Oficial em Produção & Homologação (`verticalFlags.ts`, `AppHome.tsx`, `PrestadorHome.tsx`, `Services.tsx`, `SaibaMaisPage.tsx`, `AdminLayout.tsx`, `App.tsx`):**
    - Vertical `pizzas` ativada simultaneamente em Produção e Homologação (`isVerticalEnabled("pizzas") === true`):
      - Produção Ativos: `Adegas`, `Ambulantes`, `Carros`, `Côco & Cia`, `Mototaxi`, `Pizzas` | Em breve: `Beleza`, `Casa & Reparos`, `Diaristas`, `Esportes & Bem-estar`.
      - Homologação Ativos: `Adegas`, `Ambulantes`, `Carros`, `Côco & Cia`, `Diaristas`, `Mototaxi`, `Pizzas` | Em breve: `Beleza`, `Casa & Reparos`, `Esportes & Bem-estar`.
    - Removida a tag `"Em breve"` de **Pizzas** na barra lateral do Admin (`AdminLayout.tsx`) e ativado o badge **`ATIVA NO APP`** com contagem real de `pizza_pedidos` no Dashboard Admin de Pizzas.
  - **4. SW v24, Validação & Release (`v1.29.1-pizzas-tomador-maps-checkout-and-prod-launch`):** Service Worker atualizado para `ubt-v24-prod-20261205` (`/sw.js?v=20261205_v24`); nova suíte `src/test/pizzasPhase2TomadorMapsHalfAndHalfAndLaunch.test.tsx` (`5/5` PASS) e atualização das suítes de grids; `npx tsc --noEmit`, `npx vitest run --maxWorkers=4`, `npm run build` e varredura de segredos verdes; promovido via fast-forward `main` → `prod`.


- **2026-12-05 (`v1.30.0-admin-sidebar-dividers-arte-cultura-pets-and-social-contrast` — Divisores + 11 Categorias A→Z na Sidebar Admin, Novas Verticais Arte & Cultura (Social 0% Taxa) e Pets, e Contraste Invertido de Responsabilidade Social na Home):**
  - **1. Banco de Dados (`20261205080000_scaffold_arte_cultura_and_pets_verticals.sql`, aplicada e verificada em Homologação `xqujubbqcfqxkfczbidq` e Produção `bfqidoduceusbqlnrsol`):**
    - Criadas `public.arte_cultura_organizacoes`, `public.arte_cultura_doacoes` (com constraint de banco `CHECK (taxa_plataforma_ubt = 0)` garantindo 0% de comissão/lucro da UBT e doação direta ao CNPJ do evento cultural/arte) e `public.prestador_pet`, todas com RLS ativa, trava anti-autoaprovação `kyc_self_approval_forbidden` e triggers automáticos chamando `sync_provider_category_membership(...)`.
    - Expandidas `normalize_association_categoria()`, `admin_list_association_collaborators()`, `admin_list_client_kyc_categories()` e `admin_get_provider_category_kyc_dossier()` para suportar `'arte_cultura'` e `'pets'`.
    - Prova atômica com `ROLLBACK` aprovada em Homologação (`ARTE_CULTURA_PETS_ROLLBACK_PROOF_PASSED`, `leftover_proof_users = 0`), validando triggers automáticos + `admin_list_association_collaborators()` e o bloqueio de `taxa_plataforma_ubt > 0` em `arte_cultura_doacoes`.
  - **2. Sidebar do Admin (`AdminLayout.tsx`), RBAC & Dashboards Reais (`accessControl.ts`, `AdminRoute.tsx`, `AdminVerticalScaffoldDashboardPage.tsx`, `App.tsx`):**
    - Inserido traço separador superior (`border-t border-zinc-800` + rótulo `CATEGORIAS`) abaixo dos itens globais, bloco central com as **11 categorias rigorosamente em ordem alfabética A→Z** (`Adegas`, `Ambulantes`, `Arte & Cultura`, `Carros`, `Casa & Reparos`, `Coleta Seletiva`, `Diaristas`, `Esportes & Bem-estar`, `Mototaxistas`, `Pets`, `Pizzas`) e traço separador inferior isolando a `Wiki`.
    - Adicionadas rotas `/admin/arte-cultura/dashboard`, `/admin/arte-cultura/colaboradores`, `/admin/pets/dashboard` e `/admin/pets/colaboradores`, com destaque **`Responsabilidade Social · 0% Taxa UBT`** e soma real de doações no Dashboard de Arte & Cultura.
  - **3. App Home, Prestador & Landing — Contraste Social Invertido (`verticalFlags.ts`, `AppHome.tsx`, `PrestadorHome.tsx`, `Services.tsx`):**
    - Registradas **Arte & Cultura** (`Palette`, `socialImpact: true`) e **Pets** (`PawPrint`) como **`Em breve`** em Produção e Homologação, mantendo ordenação alfabética Ativos A→Z → Em breve A→Z.
    - Aplicada inversão de cores na Home do App (`AppHome.tsx`) para **Côco & Cia** e **Arte & Cultura**: fundo verde bets `#00E676`, caixa do ícone `#09090B` com ícone `#00E676`, tipografia escura `#09090B` e micro-selo **`Responsabilidade Social`**, contrastando imediatamente com todos os cards comerciais escuros.
  - **4. SW v25, Validação & Release (`v1.30.0-admin-sidebar-dividers-arte-cultura-pets-and-social-contrast`):** Service Worker atualizado para `ubt-v25-prod-20261205` (`/sw.js?v=20261205_v25`); nova suíte `src/test/adminSidebarAndSocialVerticals.test.tsx` (`4/4` PASS) e atualização das suítes de grids; `npx tsc --noEmit`, `npx vitest run --maxWorkers=4`, `npm run build` e varredura de segredos verdes; promovido via fast-forward `main` → `prod`.


---

### v1.31.0 — Ativação Oficial de Arte & Cultura (Cadastro Leve Antifraude 3 Etapas sem Mercado Pago, Painel de Eventos, Agenda Pública UBTMap) & Cards Sociais Limpos (`v1.31.0-arte-cultura-launch-light-kyc-events-and-clean-social-cards`)
- **Home do App (`AppHome.tsx`):** removida completamente a label `"Responsabilidade Social"` dos cards de **Côco & Cia** e **Arte & Cultura**, preservando intacto o contraste invertido (`#00E676` fundo/borda + `#09090B` caixa de ícone e tipografia, `data-social-impact="true"`).
- **Banco de Dados (`20261205090000_arte_cultura_light_kyc_and_events.sql` — HML & PROD):**
  - `public.arte_cultura_organizacoes`: `cnpj_responsavel` tornado opcional (`DROP NOT NULL`), adicionados `tipo_atuacao`, `segmento_cultural`, `link_rede_social`, `titular_pix_doacao`, `declaracao_veracidade_aceita` e `declaracao_veracidade_em`;
  - `public.arte_cultura_eventos`: tabela de eventos culturais com RLS antifraude exigindo `kyc_status = 'approved'` na organização vinculada para publicar/editar/excluir;
  - `public.arte_cultura_denuncias`: tabela de denúncias comunitárias antifraude com RLS (`reporter_id = auth.uid()` e moderação admin);
  - RPC pública `public.list_published_arte_cultura_eventos()` (sem expor documentos KYC privados) e atualização de `admin_get_provider_category_kyc_dossier()`.
- **KYC Leve de 3 Etapas sem Mercado Pago (`ProviderKycWizardModal.tsx`, `ProviderKycDossierView.tsx`, `kycPdfExport.ts`, `useMyRegisteredKycCategories.ts`, `ConfigCategoriaKycPage.tsx`):**
  - 3 etapas exclusivas para `arte_cultura` (Responsável + Documentos, Troupe/Coletivo/Entidade com prova social obrigatória e CNPJ opcional, Apoio Direto opcional + Declaração de Veracidade) — zero etapa/box do Mercado Pago.
- **Painel da Troupe & Agenda Pública (`PrestadorArteCulturaEventosPage.tsx`, `ArteCulturaDiscoveryPage.tsx`):**
  - Gestão completa de eventos em `/app/prestador/arte-cultura/eventos` (Criar, Editar, Pausar/Reativar, Cancelar com modal próprio, GPS via `GpsAddressNumberModal`);
  - Agenda cultural pública em `/app/arte-cultura` com Lista/Mapa (`UBTMap` + `AdvancedMarker`), filtros de período/segmento/busca, modal de apoio 100% direto fora da UBT (cópia de chave Pix, titular, CNPJ verificado, aviso *"Nenhum valor passa pela UBT"*, zero checkout Mercado Pago) e denúncia comunitária.
- **Ativação Oficial (PROD & HML) & Admin (`verticalFlags.ts`, `PrestadorHome.tsx`, `SaibaMaisPage.tsx`, `AdminLayout.tsx`, `AdminVerticalScaffoldDashboardPage.tsx`):**
  - `arte_cultura` ativa em Produção e Homologação (`pets` mantida como `"Em breve"`); removido badge `"Em breve"` de Arte & Cultura na sidebar do Admin; Dashboard `/admin/arte-cultura/dashboard` com badge `ATIVA NO APP`, contadores reais de Troupes, Eventos publicados e Denúncias em aberto.
- **Service Worker & Testes:** SW atualizado para `v26` (`ubt-v26-prod-20261205`) e nova suíte `src/test/arteCulturaLaunchAndLightKyc.test.tsx`.


---

### v1.32.0 — Reformulação de Diaristas (5 Faixas por Quartos + Legenda m², Banheiros, Limpeza, Produtos e Recado Obrigatório de Honestidade) & Ativação Oficial em Produção (`v1.32.0-diaristas-rooms-tiers-honesty-alert-and-prod-launch`)
- **Banco de Dados (`20261206010000_diaristas_room_tiers_and_honesty_rule.sql` — HML & PROD):**
  - `public.diarista_agendamentos`: adicionadas colunas `faixa_imovel`, `qtd_quartos`, `qtd_banheiros`, `area_estimada_label`, `tipo_limpeza`, `fornece_produtos`, `taxa_produtos`, `declaracao_honestidade_aceita`, `declaracao_honestidade_em` e trava `CHECK (faixa_imovel IS NULL OR declaracao_honestidade_aceita = true)` (compatível com registros históricos antigos);
  - `public.diarista_perfis`: adicionados parâmetros de precificação por faixa (`valor_kitnet`, `valor_ate_1_quarto`, `valor_ate_2_quartos`, `valor_ate_3_quartos`, `valor_quarto_extra`, `adicional_limpeza_pesada_pct`, `taxa_levar_produtos`), preservando colunas legadas;
  - RPC `public.create_diarista_agendamento()` evoluída com validação de honestidade e gravação completa das faixas; corrigida trigger legada `public.log_diaristas_analytics()` (`NEW.valor_total` / `NEW.diarista_id` + isolamento de erro).
- **Helper de Domínio (`src/lib/diaristasSizing.ts`):**
  - 5 faixas oficiais (`Kitnet / Studio`, `Até 1 quarto`, `Até 2 quartos`, `Até 3 quartos`, `Mais de 3 quartos` com legenda dinâmica `Acima de 120 m² (~{120 + (qtdQuartos - 3) * 35} m² estimados)`) e função pura `calculateDiaristaEstimate(...)`.
- **App do Tomador & App da Diarista (`DiaristaAgendarPage.tsx`, `DiaristaPerfilPage.tsx`, `DiaristasBuscaPage.tsx`, `DiaristaOnboardingPage.tsx`, `DiaristaAgendaPage.tsx`, `DiaristaGerenciarPage.tsx`):**
  - Substituído campo seco de m² pelo seletor visual de 5 faixas com legenda aproximada de m², seletor numérico em `Mais de 3 quartos`, chips de banheiros/limpeza/produtos, `<GpsAddressNumberModal />`, `<CheckoutPriceTransparencyCard />` e caixa obrigatória de honestidade bloqueando o envio sem aceite;
  - Diarista configura preços por faixa (com sugeridos exclusivos da visão Prestador) e visualiza faixa + legenda de m², quartos, banheiros, limpeza e produtos nos chamados recebidos;
  - Paridade de `payment-gateway` e `payment-webhook` auditada e confirmada 100% aderente (PIX + Cartão + ownership + idempotência + liquidação em `diarista_agendamentos`).
- **Ativação Oficial em Produção (`verticalFlags.ts`):**
  - `diaristas` ativada em Produção e Homologação — grade unificada: **8 Ativos** (`Adegas`, `Ambulantes`, `Arte & Cultura`, `Carros`, `Côco & Cia`, `Diaristas`, `Mototaxi`, `Pizzas`) e **4 Em breve** (`Beleza`, `Casa & Reparos`, `Esportes & Bem-estar`, `Pets`).
- **Service Worker & Testes:** SW atualizado para `v27` (`ubt-v27-prod-20261206`) e nova suíte `src/test/diaristasRoomTiersAndProdLaunch.test.tsx`.



---

### v1.33.0 — Release 1 da Nova Classe Estabelecimentos (PJ): Fundação do Banco de Dados + Hierarquia de Colaboradores + Apadrinhamento Real + Formulário da Home em 3 Abas (`v1.33.0-estabelecimentos-db-schema-and-3-tab-home-signup`)
- **Banco de Dados (`20261206020000_establishments_class_and_memberships.sql` — HML & PROD):**
  - `public.estabelecimentos`: entidade dedicada para Estabelecimentos (PJ) com CNPJ único normalizado (`idx_estabelecimentos_cnpj_digits_unique`), geração automática de `codigo_apadrinhamento` único via trigger `trg_estabelecimentos_set_codigo_apadrinhamento`, campos cadastrais/operacionais completos e RLS com `UPDATE`/`DELETE` restritos exclusivamente a `Gestão` (`is_establishment_gestor`) e `Super Admin`;
  - `public.estabelecimento_memberships`: hierarquia rígida de colaboradores espelhada de Côco & Cia (`gestao`, `gerencia`, `colaborador`, `prestador`) com RLS + RPCs `SECURITY DEFINER` (`admin_list_establishment_collaborators`, `admin_upsert_establishment_membership`, `admin_remove_establishment_membership`, `admin_update_establishment`, `admin_delete_establishment`) aplicando trava `gestor_only_forbidden` em edição/exclusão cadastral;
  - Rastreio real de Apadrinhamento & Marketing: tabela `public.estabelecimento_apadrinhamentos`, colunas `indicado_por_estabelecimento_id` em `public.waitlist` e `public.profiles`, RPC pública `resolve_establishment_referral_code(p_code)`, RPC `admin_get_establishment_marketing_stats(p_estabelecimento_id)` (total + 30d + série mensal), RPC `register_pending_estabelecimento_from_signup(...)` e evolução retrocompatível de `get_my_access_context()` incluindo `establishment_memberships` sem tocar `associations`/`association_memberships`.
- **Formulário Canônico da Home (`CadastroForm.tsx` + `accessControl.ts`):**
  - Refatorado seletor de cadastro para **3 abas** em todas as entradas (`Index.tsx`, `Cadastro.tsx`, `SaibaMaisPage.tsx`): **`Pessoa Física`** (*Comprador ou vendedor (PF)*), **`Estabelecimentos`** (*Empresas (PJ)*) e **`Associações`** (*ONGs e Entidades Profissionais*), eliminando `"Associação / ONG"`;
  - Aba **`Estabelecimentos`** grava `tipo_cadastro = 'estabelecimento'`, `role = 'estabelecimento'` em `waitlist`/`usuarios` e aciona `register_pending_estabelecimento_from_signup`;
  - Captura automática de `?ref=<codigo_apadrinhamento>` via `resolve_establishment_referral_code`, exibição discreta do selo *"Indicado por `<Nome do Estabelecimento>`"* e persistência real em `waitlist.indicado_por_estabelecimento_id`, `profiles.indicado_por_estabelecimento_id` e `estabelecimento_apadrinhamentos`.
- **Service Worker & Testes:** SW atualizado para `v28` (`ubt-v28-prod-20261206`), nova suíte `src/test/establishmentsPhase1DbAndHomeSignup.test.tsx`, atualização de `src/test/cadastroFormUnified.test.tsx` e prova atômica `BEGIN; ... ROLLBACK;` aprovada em Homologação com `0` resíduos.



---

### v1.33.1 — Release 2 da Nova Classe Estabelecimentos (PJ): Menu `Operações & Cadastro` (1→5), Listagem `/admin/estabelecimentos` e Página Única `/admin/estabelecimentos/:id` com 4 Abas + Marketing Operacional (`v1.33.1-admin-estabelecimentos-menu-tabs-and-marketing`)
- **Migration Idempotente (`20261206030000_establishments_update_bairros_and_user_search.sql` — HML & PROD):**
  - Evolução de `public.admin_update_establishment` para persistir `bairros_atendidos` (`text[]`);
  - Nova RPC `SECURITY DEFINER` `public.admin_search_users_for_establishment(p_query, p_estabelecimento_id)` com isolamento estrito para Gestão/Gerência/Admin.
- **Menu Admin, RBAC & Fila de Espera (`AdminLayout.tsx`, `accessControl.ts`, `useAccessContext.ts`, `App.tsx`, `AdminWaitlistPage.tsx`):**
  - Grupo renomeado de `"Operações & Entidades"` para **`Operações & Cadastro`** na ordem exata 1→5: `Fila de Espera`, `KYCs Pendentes`, `Associações`, `Estabelecimentos`, `Clientes` (preservando os 2 divisores horizontais + 11 categorias A→Z + `Wiki`);
  - `useAccessContext` e `accessControl.ts` evoluídos para suportar `establishment_memberships` com escopo rígido por `:id`, impedindo vazamento para outros estabelecimentos ou demais módulos do Admin global;
  - Fila de Espera atualizada com filtro `Estabelecimento (PJ)`, badge dedicada **`Estabelecimento · PJ`** e enriquecimento de indicações feitas por estabelecimento.
- **Listagem `/admin/estabelecimentos` (`AdminEstabelecimentosPage.tsx`):**
  - KPIs reais (Total, Ativos, Pendentes, Colaboradores vinculados), busca completa, filtros por Status e Categoria Principal, modal `+ Novo Estabelecimento` (Super Admin) e ações rápidas com modais próprios Dark Gamer/Bet (zero `window.confirm()`).
- **Página Única `/admin/estabelecimentos/:id` (`AdminEstabelecimentoDetailPage.tsx`, `EstablishmentCollaboratorsTab.tsx`, `EstablishmentMarketingTab.tsx`, `establishmentMarketingPdf.ts`):**
  - **4 Abas:** `Dados do Estabelecimento` (ViaCEP + `BAIRROS_UBATUBA`, edição/exclusão e seção **`Gestão de senha`** via `updateUser`/`resetPasswordForEmail` **exclusivamente renderizadas no DOM para `gestao` e `Super Admin`**), `Colaboradores` (hierarquia espelhada de Côco & Cia), `Dashboard (Em breve)` (honesto, zero mocks) e `Marketing` (stats reais via `admin_get_establishment_marketing_stats`, QR Code `QRCodeCanvas` + link `?ref=` + download PNG, 3 templates editáveis de WhatsApp com `wa.me`, legenda Instagram e gerador de **Display de Balcão / Cartaz PDF** via `jsPDF`).
- **Service Worker & Testes:** SW atualizado para `v29` (`ubt-v29-prod-20261206`) e nova suíte `src/test/establishmentsPhase2AdminAndMarketing.test.tsx`.



---

### v1.34.0 — Release Consolidada de Correções da Bateria de Testes: Trava Pré-Lançamento + Allowlist, Correção 404 Apadrinhamento, iPhone 16, Reuso Automático de Docs KYC e Botão `Admin` na `BottomNav` + Operação Adegas/Pizzas (`v1.34.0-prelaunch-guard-referral-fix-kyc-doc-reuse-and-admin-nav`)
- **Banco de Dados (`20261206040000_profile_kyc_docs_reuse_and_establishment_provider_link.sql` — HML & PROD):**
  - Colunas canônicas em `public.profiles`: `doc_tipo` (`rg`/`cnh`/`passaporte`/`rne`), `doc_frente_url`, `doc_verso_url`, `selfie_doc_url`, `cnh_frente_url`, `cnh_verso_url`, `cnh_selfie_url`, `kyc_docs_updated_at` + backfill seguro via `COALESCE` a partir das 10 tabelas de prestador (priorizando CNH de Moto/Carro);
  - RPC `SECURITY DEFINER` `public.get_my_saved_kyc_personal_docs()` isolada em `auth.uid()` (prova atômica `ROLLBACK` aprovada em HML, `leftover_proof_users = 0`);
  - Evolução retrocompatível de `resolve_referral_slug_details()` com fallback em `public.waitlist.referral_code`;
  - RPC `public.get_my_operational_establishment_provider(p_categoria)` + helper/policies RLS `is_establishment_operator_for_owner` liberando operação de Adegas e Pizzas para membros ativos em `estabelecimento_memberships`.
- **Trava Estrita `PRE_LAUNCH_MODE` + Blindagem `BottomNav` + Botão `Admin` (`preLaunchAccess.ts`, `LgpdGuard.tsx`, `GlobalBottomNav.tsx`, `BottomNav.tsx`, `BottomNavLight.tsx`):**
  - `PRE_LAUNCH_ALLOWED_EMAILS = ["fepasantander@gmail.com"]` e `canBypassPreLaunchAppLock({ email, isSuperAdmin })`;
  - Rotas `/app/*` redirecionam não-autenticados para `/` e autenticados fora da allowlist estritamente para `/sou-fundador`;
  - `GlobalBottomNav` convertida para allowlist estrita `/app/*` + trava `PRE_LAUNCH_MODE` (zero vazamento na Home `/`, `/sou-fundador`, `/admin/*` e página 404);
  - Botão `Admin` restaurado na `BottomNav`/`BottomNavLight` **exclusivamente** para Super Admin, `gestao` e `gerencia` (oculto para `colaborador`, `prestador` e tomadores), com roteamento inteligente.
- **Pós-Cadastro → `/sou-fundador`, Fim do 404 de Apadrinhamento & Responsividade iPhone 16 (`CadastroForm.tsx`, `referralLink.ts`, `VanitySlugRedirectPage.tsx`, `SouFundadorPage.tsx`):**
  - `CadastroForm` persiste `referral_code` na `waitlist` e direciona **`Concluir →`** do `WelcomeFundadorModal` diretamente para `/sou-fundador`;
  - Links padronizados em `https://<origem>/?ref=<slug>` + rota `/:slug` (`VanitySlugRedirectPage.tsx`) resolvendo fundadores (`usuarios`/`waitlist`) e estabelecimentos (`resolve_establishment_referral_code`) → `/?ref=<slug>` sem 404;
  - `SouFundadorPage` ajustada para `393×852` (`overflow-x-hidden`, `max-w-full`, `min-w-0`, `break-words`) e texto atualizado das frentes de Ubatuba.
- **Reuso Automático de Documentos Pessoais KYC (`ProviderKycWizardModal.tsx`):**
  - Consulta `get_my_saved_kyc_personal_docs()` ao abrir em qualquer categoria, exibe card verde **`Documento já cadastrado no seu perfil`** + badges **`Já cadastrado ✓`**, libera `Próximo →` imediatamente sem reupload e sincroniza documentos pessoais em `public.profiles` ao finalizar.
- **Operação Adegas/Pizzas & Atalho Admin→App (`PrestadorHome.tsx`, `establishmentProviderScope.ts`, `PrestadorAdega*Page.tsx`, `PrestadorPizza*Page.tsx`, `AdminEstabelecimentoDetailPage.tsx`):**
  - Botões diretos **`Editar Cardápio`** e **`Painel & Pedidos`** nos cards ativos de Adegas/Pizzas em `PrestadorHome.tsx` (incluindo vínculo via `estabelecimento_memberships`) + atalho **`Ir para o App (Gerenciar)`** em `/admin/estabelecimentos/:id`.
- **Service Worker & Testes:** SW atualizado para `v30` (`ubt-v30-prod-20261207`) e nova suíte `src/test/prelaunchGuardReferralKycReuseAndAdminNav.test.tsx`.



---

### v1.34.1 — Hotfix Cirúrgico: Destravamento de `/login` + Exceção `fepasantander@gmail.com`, Restauração Imediata de `BottomNav` & Botão `Admin`, Pós-Cadastro Direto para `/sou-fundador` e Garantia de Persistência ao Renomear Slug (`v1.34.1-fix-login-prelaunch-exception-bottomnav-admin-and-fundador-flow`)
- **Destravamento de `/login` e Bypass Imediato da Allowlist (`preLaunchAccess.ts`, `Login.tsx`, `LgpdGuard.tsx`):**
  - `isPreLaunchAllowedEmail(email)` + `canBypassPreLaunchAppLock({ email, isSuperAdmin })` avaliam `email === "fepasantander@gmail.com"` de forma síncrona (sem depender de RPC assíncrona);
  - `Login.tsx` (`resolveLoginRedirect`) mantém `/login` sempre acessível pela URL (mesmo com `SHOW_PUBLIC_LOGIN_BUTTON = false` e `PRE_LAUNCH_MODE = true`) e direciona `fepasantander@gmail.com` e `super_admin` diretamente para `/app/home`, mantendo usuários comuns PF em `/sou-fundador` e PJ em `resolveAdminDestination`;
  - `LgpdGuard.tsx` avalia `instantEmailBypass` imediatamente após `supabase.auth.getUser()`, eliminando redirects falsos durante hidratação.
- **Restauração de `BottomNav` e Botão `Admin` (`BottomNav.tsx`, `BottomNavLight.tsx`, `preLaunchAccess.ts`):**
  - `BottomNav` e `BottomNavLight` leem também `useCurrentUser()` (`effectiveEmail = context?.email || user?.email`) para renderizar imediatamente em `/app/*` mesmo antes da RPC `get_my_access_context()` concluir, preservando ocultação total em `/`, `/login`, `/cadastro`, `/sou-fundador`, `/admin/*` e `404`;
  - `getBottomNavAdminAreas(ctx, fallbackEmail)` libera o 4º botão `Admin` (`/admin`) imediatamente para `fepasantander@gmail.com` e `super_admin`/`admin`, além de `gestao`/`gerencia` em `establishment_memberships` e `association_memberships`, mantendo oculto para `colaborador`, `prestador` e tomadores comuns.
- **Pós-Cadastro → `/sou-fundador` e Garantia de Persistência de Apadrinhamento (`CadastroForm.tsx`, `SouFundadorPage.tsx`):**
  - `CadastroForm.tsx` grava estado transitório `RECENT_FOUNDER_SIGNUP_KEY` em `sessionStorage` ao concluir cadastro; `SouFundadorPage.tsx` reconhece o estado recém-criado (válido por 30 min) evitando bounce para `/login` ou `/` quando o Supabase Auth ainda aguarda confirmação de e-mail, permitindo renomear o slug de imediato;
  - Confirmado via `public.update_my_referral_slug(p_slug)` que apadrinhamentos já concluídos ficam vinculados ao UUID imutável (`padrinho_id` / `estabelecimento_id`) e adicionado aviso explícito (`data-testid="slug-persistence-notice"`) abaixo do campo de slug.
- **Service Worker & Testes (Frontend-only, zero migration SQL):** SW atualizado para `v31` (`ubt-v31-prod-20261207` / `/sw.js?v=20261207_v31`) e 4 novos testes adicionados em `src/test/prelaunchGuardReferralKycReuseAndAdminNav.test.tsx`.



---

### v1.34.2 — Hotfix Consolidado: Botão `Admin` Direto para `/admin`, Redirecionamento Determinístico Pós-Cadastro para `/sou-fundador` e Persistência + Pré-preenchimento Global Canônico (`v1.34.2-fix-admin-nav-fundador-redirect-and-global-prefill-persistence`)
- **Botão `Admin` na `BottomNav` & Acesso Estável a `/admin` (`preLaunchAllowlist.ts`, `BottomNav.tsx`, `BottomNavLight.tsx`, `AdminRoute.tsx`, `accessControl.ts`):**
  - `fepasantander@gmail.com` e `super_admin` navegam em **1 clique direto para `/admin`** (sem menu intermediário quebrado mesmo possuindo múltiplos vínculos de associação); `gestao`/`gerencia` (não Super Admin) navegam diretamente para seu destino permitido;
  - `AdminRoute.tsx` e `accessControl.ts` (`canSeeAdminGroup` / `canSeeAdminItem`) autorizam imediatamente `fepasantander@gmail.com` e `super_admin` em `/admin` e todas as subrotas sem redirecionar de volta para `/app/home` durante hidratação.
- **Redirecionamento Determinístico Pós-Cadastro → `/sou-fundador?boas-vindas=1` (`CadastroForm.tsx`, `SouFundadorPage.tsx`):**
  - Removida a sequência de modais locais sobre `/` (`showApprovalModal` → `WelcomeFundadorModal`); ao concluir o cadastro (PF, Estabelecimento ou Associação), grava `RECENT_FOUNDER_SIGNUP_KEY` em `sessionStorage`, sincroniza dados completos em `profiles` e chama imediatamente `navigate("/sou-fundador?boas-vindas=1", { replace: true })`;
  - `<WelcomeFundadorModal />` renderiza já dentro de `/sou-fundador` com CTA **"Personalizar meu link / Continuar"** revelando e focando imediatamente o customizador de slug.
- **Banco de Dados — Persistência & Pré-preenchimento Global (`20261207010000_canonical_user_prefill_and_sync_rpc.sql` — HML & PROD):**
  - Colunas canônicas adicionadas em `public.profiles` (`email`, `cep`, `rua`, `numero`, `complemento`, `bairro`, `cidade`, `estado`, `latitude`, `longitude`) + backfill idempotente via `COALESCE` a partir de `auth.users`, `usuarios`, `waitlist`, `estabelecimentos` e todas as 11 tabelas de prestadores (`HML: 13/13 perfis`, `PROD: 19/19 perfis`);
  - Criadas RPCs `SECURITY DEFINER` isoladas em `auth.uid()`: `public.get_my_canonical_prefill_data()` (retornando `personal`, `documents`, `address`, `business`, `gender_locked_by_kyc` e `sources_found`) e `public.sync_my_canonical_profile_data(p_data jsonb)` (sem nunca sobrescrever campos preenchidos por vazio e respeitando a trava de imutabilidade de `genero` pós-KYC aprovado);
  - Prova atômica com `ROLLBACK` aprovada em Homologação (`HML_PROOF_EXIT=0`, `leftover_proof_users=0`).
- **Frontend — Hook Único `useCanonicalUserPrefill.ts` & Correção Definitiva de Todos os Formulários:**
  - Corrigido o bug crítico em `ProviderKycWizardModal.tsx` (`.rpc(...).catch(...)` lançando `TypeError` no builder thenable do `@supabase/supabase-js` v2 e abortando o carregamento da Etapa 3 de Adegas);
  - Conectados `useCanonicalUserPrefill` + `syncCanonicalProfile` em: `ProviderKycWizardModal` (todas as 10 categorias: Dados Pessoais, Docs KYC com banner verde + badge `Já cadastrado ✓`, Localização e Dados PJ), `CadastroForm`, `ConfigPerfilPage`, `DiaristaOnboardingPage`, `PrestadorArteCulturaEventosPage`, `AdegaCarrinhoPage`, `PizzaCarrinhoPage`, `DiaristaAgendarPage`, `AmbulanteCarrinhoPage` e `CocoPage`.
- **Service Worker & Testes:** SW atualizado para `v32` (`ubt-v32-prod-20261207` / `/sw.js?v=20261207_v32`) e nova suíte `src/test/globalPrefillAdminNavAndFundadorRedirect.test.tsx`.



---

### v1.34.3 — Hotfix Focado em 4 Bugs: Restauração de `can_view_provider_category_kyc(text)`, Isolamento Estrito por Tipo de Documento (`kyc_docs_by_type`), Link Social Opcional em Arte & Cultura e Correção de `"Olá, Visitante"` / `"Meus Serviços Ativos"` em `PrestadorHome` (`v1.34.3-fix-kyc-dossier-rpc-doc-type-isolation-arte-link-and-prestador-home`)
- **Banco de Dados (`20261207020000_fix_kyc_view_rpc_doc_type_map_and_visitante_name.sql` — HML & PROD):**
  - Restaurada `public.can_view_provider_category_kyc(p_categoria text)` (`SECURITY DEFINER`, `STABLE`) liberando `public.is_admin()`, `fepasantander@gmail.com` e membros com permissão em `association_memberships`/`estabelecimento_memberships` para o dossiê KYC no Admin;
  - Adicionada `public.profiles.kyc_docs_by_type jsonb NOT NULL DEFAULT '{}'::jsonb` + helper `_build_user_kyc_docs_by_type` com backfill segregado por origem real (`cnh` ≠ `rg` ≠ `passaporte` ≠ `rne`); atualizadas `get_my_canonical_prefill_data()` (`documents.by_type`) e `sync_my_canonical_profile_data(jsonb)`;
  - Criado helper `_clean_non_placeholder_name` rejeitando `'Visitante'`/`'Usuário'` e saneados registros em `profiles` e `usuarios` em HML e PROD (`visitante_profiles = 0`, `visitante_usuarios = 0`); prova atômica com `ROLLBACK` aprovada em HML (`leftover_proof_users = 0`).
- **Isolamento por Tipo de Documento & Arte & Cultura (`useCanonicalUserPrefill.ts`, `ProviderKycWizardModal.tsx`):**
  - Botões de tipo de documento exibem micro-check `✓` exclusivamente para tipos com documento salvo; alternar de `CNH` para `RG`/`Passaporte`/`RNE` limpa previews, oculta badge `Já cadastrado ✓` e banner verde, e voltar para `CNH` restaura imediatamente;
  - Em `arte_cultura` (Etapa 2), rótulo alterado para **`Link público de rede social ou portfólio (Opcional)`** e obrigatoriedade removida.
- **Correção de `"Olá, Visitante"` e `"Meus Serviços Ativos"` (`useCurrentUser.ts`, `PrestadorHome.tsx`):**
  - Removida chamada `.rpc(...).catch(...)` sobre o builder thenable PostgREST em `PrestadorHome.tsx` que abortava `Promise.all` deixando `Meus Serviços Ativos` vazio;
  - `useCurrentUser.ts` e `PrestadorHome.tsx` filtram placeholders (`'Visitante'`), exibem o nome real (`Olá, Felipe 👋`) e listam todos os serviços aprovados e pendentes (`Em análise`) em `Meus Serviços Ativos` sem duplicar em `Mais Oportunidades`.
- **Service Worker & Testes:** SW atualizado para `v33` (`ubt-v33-prod-20261207` / `/sw.js?v=20261207_v33`) e nova suíte `src/test/kycDossierDocTypeIsolationArteLinkAndPrestadorHome.test.tsx`.



---

### v1.34.4 — Hotfix Cirúrgico: Orientação a Objetos nos Documentos Pessoais KYC (`profiles.kyc_docs_by_type` como SSOT), Remoção da Engrenagem Legada em Moto/Carro e Arte & Cultura Artista Solo + Aprovação em `/admin/kyc-pendentes` (`v1.34.4-oop-canonical-kyc-docs-remove-legacy-gear-and-arte-cultura-solo-kyc`)
- **Banco de Dados (`20261207030000_oop_unified_kyc_docs_resolution.sql` — HML & PROD):**
  - Backfill reverso idempotente via `COALESCE` a partir de `public.profiles.kyc_docs_by_type` para colunas nulas de `prestador_mototaxi`, `prestador_carro`, `prestador_ambulante`, `prestador_adega`, `prestador_pizza`, `diarista_perfis`, `arte_cultura_organizacoes` e demais tabelas de prestador (respeitando estritamente o `doc_tipo` de cada registro);
  - Evolução OOP de `public.admin_get_provider_category_kyc_dossier(uuid, text)`: retorna `kyc_docs_by_type` no payload e injeta via `COALESCE` os documentos pessoais do objeto `Usuário` (`profiles.kyc_docs_by_type`) nos campos da categoria quando nulos (sem nunca cruzar `cnh` ↔ `rg`), garantindo zero `"Não enviado"` falso no Admin e em `Config`;
  - Prova atômica com `ROLLBACK` aprovada em Homologação (`HML_PROOF_EXIT=0`, `leftover_proof_users=0`) e verificação live em PROD e HML confirmando as 3 URLs de CNH preenchidas em `prestador_mototaxi` de `fepasantander@gmail.com`.
- **Herança OOP no Frontend (`kycPdfExport.ts`, `ProviderKycDossierView.tsx`):**
  - `getCategoryDossierAttachments` e `exportKycDossierToSinglePdf` recebem `fallbackDocsByType` e resolvem anexos pessoais direto de `kyc_docs_by_type` quando a coluna legada da categoria está vazia;
  - `ProviderKycDossierView` conecta `useCanonicalUserPrefill` e aciona `syncCanonicalProfile(...)` em toda substituição de documento ou salvamento em `Config`, atualizando o objeto `Usuário` em uma única fonte de verdade para todas as categorias.
- **Remoção da Engrenagem Legada (`PrestadorMototaxiOnline.tsx`, `PrestadorCarroOnline.tsx`):**
  - Removido o ícone `<Settings size={18} />` do cabeçalho das telas operacionais de Mototáxi e Carros que levava às rotas legadas `/app/prestador/*/config`; acesso a documentos centralizado exclusivamente em `Config` na `BottomNav`.
- **Arte & Cultura — Copy Neutra para Artista Solo & Fila `/admin/kyc-pendentes` (`PrestadorArteCulturaEventosPage.tsx`, `AdminKycListPage.tsx`):**
  - Atualizadas todas as mensagens da tela `Meus Eventos — Arte & Cultura` para linguagem neutra (*"Assim que a verificação do seu cadastro cultural ... for aprovada"* / *"Artista verificado na UBT"*), eliminando referência a `"troupe"` para artistas solo;
  - Adicionada consulta à tabela `arte_cultura_organizacoes` (`kyc_status = 'pending'`) em `/admin/kyc-pendentes`, filtro `Arte & Cultura`, abertura do dossiê em `/admin/clientes/:id` e aprovação/reprovação em 1 clique pelo Super Admin (`kyc_status: 'approved', ativo: true` / `rejected`) sem exigir nenhuma associação.
- **Service Worker & Testes:** SW atualizado para `v34` (`ubt-v34-prod-20261207` / `/sw.js?v=20261207_v34`) e nova suíte `src/test/oopKycDocsRemoveGearAndArteSoloKyc.test.tsx`.



---

### v1.35.0 — Toggle de Ativação/Desativação de Categorias no Admin com Modal de Confirmação e Persistência em Banco (`v1.35.0-admin-vertical-activation-toggle-db-and-confirmation-modal`)
- **Banco de Dados (`20261207040000_vertical_activation_flags_table_and_rpc.sql` — HML & PROD):**
  - Criada tabela `public.vertical_feature_flags` (`vertical_key`, `label`, `is_active`, `updated_at`, `updated_by`) com seed idempotente das 12 verticais (8 ativas + 4 `Em breve`) e RLS ativa (`SELECT` público seguro; escrita direta bloqueada para usuários comuns);
  - Criada RPC `SECURITY DEFINER` `public.admin_set_vertical_active_status(p_vertical_key text, p_is_active boolean)` restrita exclusivamente a `public.is_admin()` ou `fepasantander@gmail.com` (`permission_denied` para usuários comuns), com normalização de aliases (`coleta_seletiva` → `coco_cia`);
  - Prova atômica com `ROLLBACK` aprovada em Homologação (`HML_PROOF_EXIT=0`, `leftover_proof_users=0`) e verificação live confirmada em HML e PROD (`rls_enabled=true`, `total_flags=12`, `active_flags=8`, `inactive_flags=4`).
- **Estado Global Dinâmico (`src/config/verticalFlags.ts`, `src/hooks/useVerticalFlags.tsx`, `src/components/VerticalRouteGuard.tsx`, `src/App.tsx`):**
  - `VerticalFlagsProvider` + `useVerticalFlags()` carregam `vertical_feature_flags` com fallback síncrono (zero flash/layout shift) e expõem `flagsMap`, `isVerticalActive` e `setVerticalActive`;
  - Conectado em tempo real em `AppHome.tsx` (separação Ativas / Em breve A→Z + preservação dos cards sociais invertidos), `PrestadorHome.tsx` (bloqueio `"Em breve"` em `Mais Oportunidades` + badge discreto `"Categoria pausada pelo Admin"` para serviços já cadastrados sem apagar dados), `Services.tsx`, `SaibaMaisPage.tsx`, `AdminLayout.tsx` (badges dinâmicos na sidebar) e `AdminVerticalScaffoldDashboardPage.tsx`;
  - Removido `<VerticalRouteGuard>` das rotas `/admin/coco/*` e `/admin/carros/*` garantindo acesso total do Admin para gerenciar e reativar qualquer categoria desativada no App.
- **Componente Reutilizável + Modal de Confirmação (`src/components/admin/AdminVerticalActivationToggle.tsx`):**
  - Renderizado automaticamente no topo de todas as 11 categorias acessadas via `AdminLayout.tsx` (`Adegas`, `Ambulantes`, `Arte & Cultura`, `Carros`, `Casa & Reparos`, `Coleta Seletiva`, `Diaristas`, `Esportes & Bem-estar`, `Mototaxistas`, `Pets` e `Pizzas`);
  - Switch acessível (`role="switch"`, `aria-checked`) exclusivo para Super Admin / `fepasantander@gmail.com` abrindo sempre modal Dark Gamer/Bet (`z-[10050]`, zero `window.confirm()`) para confirmação de ativação ou desativação.
- **Service Worker & Testes:** SW atualizado para `v35` (`ubt-v35-prod-20261207` / `/sw.js?v=20261207_v35`) e nova suíte `src/test/adminVerticalActivationToggle.test.tsx`.



---

### v1.36.0 — Remoção de `"Documentos do Local"` para Pessoa Física em Pizzas/Adegas + App & `BottomNav` Exclusiva de Estabelecimento (CNPJ) com Trava Financeira do Gestor (`v1.36.0-pf-kyc-no-local-docs-and-establishment-app-shell`)
- **Banco de Dados (`20261207050000_pf_pizza_adega_optional_pj_docs_and_establishment_payment_guard.sql` — HML & PROD):**
  - Garantido `DROP NOT NULL` idempotente nas colunas PJ do local (`cnpj`, `cnpj_doc_url`, `inscricao_estadual`, `inscricao_estadual_doc_url`, `alvara_funcionamento_url`) em `public.prestador_pizza` e `public.prestador_adega` para compatibilidade plena com cadastros PF (CPF) sem perda de dados;
  - Adicionadas colunas `chave_pix`, `titular_pix`, `mp_connected`, `mp_user_id` e `aberto_para_pedidos` em `public.estabelecimentos`;
  - Evolução de `public.admin_update_establishment` mantendo trava estrita `gestor_only_forbidden` (somente `gestao` ou `public.is_admin()` alteram cadastro ou dados financeiros/pagamento; `gerencia` bloqueada em escrita);
  - Nova RPC `SECURITY DEFINER` `public.establishment_set_open_status(p_estabelecimento_id uuid, p_aberto boolean)` acessível a `gestao`, `gerencia` (daquele estabelecimento) e `public.is_admin()`, sincronizando `aberto_para_pedidos` e `online` em `prestador_pizza`/`prestador_adega`;
  - Prova atômica com `ROLLBACK` aprovada em Homologação (`HML_PROOF_EXIT=0`, `leftover_proof_users=0`) e verificação live confirmada em Produção.
- **KYC PF sem `"Documentos do Local"` (`ProviderKycWizardModal.tsx`, `kycPdfExport.ts`, `ProviderKycDossierView.tsx`):**
  - Para usuários PF (`!isEstablishmentAccount`) em **`pizzas`** e **`adegas`**, removida a etapa `adega_business_docs` (`"Documentos do Local"`), ajustando automaticamente o fluxo para **6 etapas** e preservando o reuso OOP de documentos pessoais;
  - Dossiê KYC e `Config` de PF em Pizzas/Adegas não acusam ausência de CNPJ, Inscrição Estadual ou Alvará (concentrados na classe Estabelecimento).
- **App & `BottomNav` Exclusiva de Estabelecimento (`EstabelecimentoBottomNav.tsx`, `EstabelecimentoHomePage.tsx`, `EstabelecimentoGerenciarPage.tsx`, `EstabelecimentoCardapioPage.tsx`, `GlobalBottomNav.tsx`, `LgpdGuard.tsx`, `App.tsx`, `AdminEstabelecimentoDetailPage.tsx`):**
  - **`BottomNav` do Estabelecimento (`z-[1500]`):** exatamente 4 itens (`Home`, `Gerenciar`, `Cardápio` e `Admin` visível somente para `gestao`/`gerencia`/Super Admin, oculto para `colaborador`/`prestador`);
  - **`EstabelecimentoHomePage` (`/app/estabelecimento/:id/home`):** header de boas-vindas com nome fantasia (zero `"Visitante"`), toggle **`Aberto para pedidos`**, **`Ganhos do dia`** real de `pizza_pedidos`/`adega_pedidos` e as **3 abas na ordem exata** (`Pedidos na fila`, `Pedidos em entrega` com botão `Chamar Mototaxista UBT`, `Pedidos finalizados`);
  - **`EstabelecimentoGerenciarPage` (`/app/estabelecimento/:id/gerenciar`):** operação estritamente escopada ao estabelecimento + seção `Dados de Pagamento & Recebimento` editável apenas por `gestao`, somente leitura para `gerencia` e oculta para `colaborador`/`prestador`;
  - **`EstabelecimentoCardapioPage` (`/app/estabelecimento/:id/cardapio`):** reuso direto de `PrestadorPizzaCardapioPage` / `PrestadorAdegaCardapioPage` vinculado ao `owner_user_id` do estabelecimento;
  - **`AdminEstabelecimentoDetailPage` (`/admin/estabelecimentos/:id`):** atalho **`Abrir App do Estabelecimento`** no cabeçalho + seção **`Dados de Pagamento & Recebimento`** com trava estrita (somente visualização para `gerencia`; edição financeira + `Gestão de senha` exclusivas de `gestao`/Super Admin).
- **Service Worker & Testes:** SW atualizado para `v36` (`ubt-v36-prod-20261207` / `/sw.js?v=20261207_v36`) e nova suíte `src/test/pfKycNoLocalDocsAndEstablishmentAppShell.test.tsx`.



---

### v1.36.1 — Hotfix Cirúrgico: Remoção da Etapa de Bairros/Logística no KYC PF de Pizzas e Adegas (5 Etapas) + Edge Function `admin-sync-user-email` (HML & PROD) + Reparo de `estabelecimento.pizzas@ubt.com.br` (`v1.36.1-pf-kyc-remove-logistics-step-and-admin-auth-email-sync`)
- **KYC PF em Pizzas & Adegas (`ProviderKycWizardModal.tsx`, `kycPdfExport.ts`, `ProviderKycDossierView.tsx`):**
  - Removida também a etapa `adega_logistics` (*Bairros atendidos & Logística/Motos próprias*) para Pessoa Física (`!isEstablishmentAccount`), consolidando o fluxo PF em **5 etapas limpas** (enviando defaults seguros `bairros_atendidos: []`, `possui_veiculo_entrega: false`, `veiculos_entrega: []`), enquanto bairros atendidos e frota permanecem exclusivos da classe Estabelecimento (`/admin/estabelecimentos/:id` e `/app/estabelecimento/:id/gerenciar`);
  - Dossiê e `Config` de PF em Pizzas/Adegas omitem blocos vazios de bairros atendidos e veículos de entrega.
- **Sincronização Definitiva de E-mail Auth no Admin (`supabase/functions/admin-sync-user-email/index.ts`, `src/lib/adminEmailSync.ts`, `AdminClienteDetailPage.tsx`, `AdminEntidadeDetailPage.tsx`, `AdminEstabelecimentoDetailPage.tsx`):**
  - Edge Function `admin-sync-user-email` publicada em **Homologação (`xqujubbqcfqxkfczbidq`)** e **Produção (`bfqidoduceusbqlnrsol`)** com validação estrita de JWT, RBAC (`Super Admin` ou `gestao` exclusivamente sobre o `owner_user_id` do próprio estabelecimento → `403` para os demais), validação de conflito (`409`), atualização oficial via `supabaseAdmin.auth.admin.updateUserById(..., { email, email_confirm: true })` e espelhamento em `profiles`, `usuarios`, `waitlist` e `estabelecimentos`;
  - Conectada em `/admin/clientes/:id`, `/admin/entidades/:id` e `/admin/estabelecimentos/:id` (seção explícita **E-mail de Acesso / Login da Conta** + sincronização automática ao alterar `email_comercial`, abortando em caso de erro para impedir split-brain);
  - Conta real `estabelecimento.pizzas@ubt.com.br` (`d59df33b-5b1f-492f-9e45-dd4fedbf177d` / `Teste Pizzaria`) reconciliada em Produção com alinhamento 100% verificado em `auth.users`, `auth.identities`, `profiles`, `usuarios`, `waitlist` e `estabelecimentos`.
- **Login de Estabelecimento com `PRE_LAUNCH_MODE = true` (`Login.tsx`):**
  - `resolveLoginRedirect` direciona contas de Estabelecimento (PJ ou membro ativo em `estabelecimento_memberships`) diretamente para `/app/estabelecimento/:id/home` mesmo em pré-lançamento, sem redirecionar para `/sou-fundador` ou `/`.
- **Service Worker & Testes:** SW atualizado para `v37` (`ubt-v37-prod-20261207` / `/sw.js?v=20261207_v37`) e nova suíte `src/test/pfKycNoLogisticsAndAdminEmailSync.test.tsx`.




---

### v1.36.2 — Experiência 100% Mobile-First do App de Estabelecimento, Rota Mobile `/app/estabelecimento/:id/admin`, Bloqueio do Admin Desktop para Contas PJ e Matriz Completa dos 4 Perfis (`v1.36.2-establishment-mobile-first-entry-bottomnav-and-4-role-ux`)
- **Escopo 100% Frontend (Zero Migration SQL):** todas as colunas (`categoria_principal`, `chave_pix`, `aberto_para_pedidos`) e RPCs (`admin_update_establishment`, `establishment_set_open_status`, `admin-sync-user-email`) já estavam ativas em Homologação e Produção.
- **Entrada Pós-Login & Bloqueio da Tabela Desktop Multi-Tenant (`src/lib/accessControl.ts`, `src/components/admin/AdminRoute.tsx`, `src/components/app/LgpdGuard.tsx`, `src/pages/AppHome.tsx`):**
  - Adicionados `resolveEstablishmentAppHomeRoute(ctx)` e `resolveEstablishmentMobileAdminRoute(ctx, requestedEstabId?)` em `accessControl.ts`; `resolvePostLoginDestination(ctx)` agora direciona qualquer membro ativo de estabelecimento (não Super Admin) diretamente para `/app/estabelecimento/:id/home` (jamais `/admin/estabelecimentos`), preservando intacto o fluxo desktop de Super Admin (`fepasantander@gmail.com`) e Associações (ex.: Côco & Cia);
  - `AdminRoute.tsx` intercepta tentativas de contas de Estabelecimento (não Super Admin) em `/admin/*` e redireciona `/admin/estabelecimentos*` → `/app/estabelecimento/:id/admin` (`gestao`/`gerencia`) ou `/app/estabelecimento/:id/home` (`colaborador`/`prestador`);
  - `LgpdGuard.tsx` e `AppHome.tsx` mantêm contas de Estabelecimento ancoradas dentro de `/app/estabelecimento/:id/*`.
- **Rota Mobile-First `/app/estabelecimento/:id/admin` & `EstabelecimentoBottomNav` (`EstabelecimentoAdminMobilePage.tsx`, `AdminEstabelecimentoDetailPage.tsx`, `EstabelecimentoBottomNav.tsx`, `App.tsx`):**
  - Criada `src/pages/estabelecimento/EstabelecimentoAdminMobilePage.tsx` (protegida por guard que redireciona `colaborador`/`prestador` para `/app/estabelecimento/:id/home`) renderizando `<AdminEstabelecimentoDetailPage mobileMode />` sem sidebar desktop nem botão `"Voltar para Estabelecimentos"`, com botão discreto **`Sair da conta`** e as 4 abas reais (`Dados do Estabelecimento`, `Colaboradores`, `Dashboard (Em breve)`, `Marketing`);
  - Aba `Admin` da `EstabelecimentoBottomNav` (`z-[1500]`) conectada a `/app/estabelecimento/:id/admin`, mantendo a barra inferior fixa nas 4 rotas do estabelecimento.
- **Matriz Completa dos 4 Perfis (`gestao`, `gerencia`, `colaborador`, `prestador`) & Seletor de Segmento no Cardápio (`EstabelecimentoHomePage.tsx`, `EstabelecimentoGerenciarPage.tsx`, `EstabelecimentoCardapioPage.tsx`, `PrestadorPizzaCardapioPage.tsx`, `PrestadorAdegaCardapioPage.tsx`):**
  - **Home:** badge de cargo (`Gestor`, `Gerente`, `Colaborador`, `Operador`), botão `Sair` no header para `colaborador`/`prestador`, toggle interativo `"Aberto para pedidos"` e `"Ganhos do dia"` restritos a `gestao`/`gerencia`, e as 3 abas na ordem exata (`Pedidos na fila`, `Pedidos em entrega`, `Pedidos finalizados`);
  - **Gerenciar:** `gestao` (operação + pagamento editável), `gerencia` (operação + pagamento somente leitura), `colaborador` (turno operacional + Mototaxista UBT sem financeiro), `prestador` (resumo simples do turno + `Sair da conta`, sem controles de frete/financeiro);
  - **Cardápio:** quando `categoria_principal` estiver vazia ou `'outro'`, exibe seletor Dark Gamer/Bet (**`Pizzas (57 itens padrão)`** e **`Adegas (122 itens padrão)`**) persistindo via `admin_update_establishment`; permissões por perfil via `menuAccessMode`: `gestao`/`gerencia` (`"full"`), `colaborador` (`"stock_only"`, somente disponibilidade/estoque) e `prestador` (`"read_only"`, visualização somente leitura).
- **Service Worker & Testes:** SW atualizado para `v38` (`ubt-v38-prod-20261207` / `/sw.js?v=20261207_v38`) e nova suíte `src/test/establishmentMobileFirstAnd4RoleUx.test.tsx`.




---

### v1.36.3 — Hotfix Cirúrgico: Fim do Loop `/app/estabelecimento/:id/home` ↔ `/app/pendente`, Visibilidade Garantida da `EstabelecimentoBottomNav` em `PRE_LAUNCH_MODE` e Polimento Mobile 375px nas 3 Abas (`v1.36.3-fix-establishment-pendente-loop-and-bottomnav-visibility`)
- **Escopo 100% Frontend (Zero Migration SQL).**
- **Fim Definitivo do Loop `/app/estabelecimento/:id/home` ↔ `/app/pendente` (`src/components/app/LgpdGuard.tsx`, `src/pages/PendingApprovalPage.tsx`, `src/pages/estabelecimento/EstabelecimentoHomePage.tsx`):**
  - `LgpdGuard.tsx`: membros ativos de estabelecimento acessando `/app/estabelecimento/:id/*` (`isAllowedInEstabApp = true`) **nunca** são expulsos para `/app/pendente` por `usuarios.status = 'pending'/'pendente'` ou `estabelecimentos.status = 'pending'`, encerrando o ping-pong entre a linha de `userStatus === "pending"` e o redirect PJ de volta para `/app/estabelecimento/:id/home`;
  - `EstabelecimentoHomePage.tsx`: exibe banner informativo discreto (*"Estabelecimento aguardando ativação pela UBT"*) quando `estabelecimentos.status !== 'active'`, permitindo configurar cardápio, equipe, dados e marketing normalmente;
  - `PendingApprovalPage.tsx`: aplica `cleanNonPlaceholderName` eliminando o texto `"Olá, Visitante!"` (exibindo nome real ou saudação neutra `"Olá!"`).
- **Visibilidade Garantida da `EstabelecimentoBottomNav` (`src/hooks/useAccessContext.ts`, `src/components/app/GlobalBottomNav.tsx`, `src/components/estabelecimento/EstabelecimentoBottomNav.tsx`):**
  - `useAccessContext.ts` agora sincroniza todas as instâncias montadas via `accessContextListeners` e `supabase.auth.onAuthStateChange` (`SIGNED_IN`, `TOKEN_REFRESHED`, `USER_UPDATED`, `SIGNED_OUT`), garantindo que `<GlobalBottomNav />` (montado na raiz do App antes do login) hidrate `establishment_memberships` imediatamente após o login sem exigir reload;
  - `GlobalBottomNav.tsx` renderiza `<EstabelecimentoBottomNav />` (`fixed bottom-0 inset-x-0 z-[1500]`) em `/app/estabelecimento/:id/*` para qualquer membro ativo ou Super Admin/Admin independentemente de `PRE_LAUNCH_MODE = true` (preservando o bloqueio estrito para PF comum em `/app/*`).
- **Polimento Mobile 375px (`EstabelecimentoHomePage.tsx`):** removido `truncate` das 3 abas (`Pedidos na fila`, `Pedidos em entrega`, `Pedidos finalizados`), usando `text-[11px] leading-tight text-center whitespace-normal break-words` para leitura completa sem reticências.
- **Service Worker & Testes:** SW atualizado para `v39` (`ubt-v39-prod-20261208` / `/sw.js?v=20261208_v39`) e testes de regressão adicionados em `src/test/establishmentMobileFirstAnd4RoleUx.test.tsx`.




---

### v1.36.4 — Refinamento do App de Estabelecimento: Auto-Provisionamento PJ, Logotipo, Abas Curtas, Preços por Tamanho em Pizzas, Gerenciar Editável e Nomenclatura `Equipe` / `Entregador` (`v1.36.4-estab-home-header-tabs-menu-sizes-manage-and-equipe-entregador`)
- **Banco de Dados (`20261208010000_estab_logo_operational_provisioning_and_pizza_sizes_prices.sql` — HML & PROD):**
  - `estabelecimentos.logo_url text` adicionada e liberada para atualização por `gestao`/`is_admin()` em `public.admin_update_establishment`;
  - `prestador_pizza_cardapio_config.precos_tamanhos jsonb NOT NULL DEFAULT '{}'::jsonb` adicionada preservando sincronia de `preco_venda` com o tamanho padrão;
  - Novas RPCs `SECURITY DEFINER`: `public.ensure_establishment_operational_profile(p_estabelecimento_id)` (provisiona automaticamente `prestador_pizza`/`prestador_adega` + semeia idempotentemente os `57` itens padrão de Pizzas ou `122` itens padrão de Adegas) e `public.establishment_update_operational_config(p_estabelecimento_id, p_config)` (acesso estrito a `gestao`/`gerencia`/`is_admin()`, bloqueando `colaborador` e `prestador` com `42501`);
  - Prova atômica com `ROLLBACK` aprovada em Homologação (`HML_PROOF_EXIT=0`, `leftover_proof_users=0`, `57` itens semeados) e colunas/RPCs verificadas ao vivo em Produção (`has_logo_url=1`, `has_precos_tamanhos=1`, `rpc_count=2`).
- **Home Mobile-First & Logotipo (`EstabelecimentoHomePage.tsx`, `AdminEstabelecimentoDetailPage.tsx`, `AdminEstabelecimentosPage.tsx`):**
  - Header limpo exibindo apenas o nome do estabelecimento sem `"Olá, "` (`text-base sm:text-lg leading-snug line-clamp-2`) com foto/logotipo (`logo_url`, upload via bucket público `entidades` na aba Dados) e fallback de iniciais;
  - 3 abas de pedidos padronizadas para **`Fila`**, **`Entrega`** e **`Finalizados`** (100% legíveis em 375px com contadores reais).
- **Cardápio PJ Auto-Provisionado & Preços por Tamanho (`EstabelecimentoCardapioPage.tsx`, `PrestadorPizzaCardapioPage.tsx`, `PizzaCatalogPage.tsx`, `pizzasCatalog.ts`):**
  - Auto-provisionamento via `ensure_establishment_operational_profile` ao abrir `/app/estabelecimento/:id/cardapio` e ao escolher segmento;
  - Abas de grupo (**`Todos`**, **`Sabores`**, **`Bordas`**, **`Bebidas`**) e grade compacta com todos os tamanhos ativos (`Broto`, `Média`, `Grande`, `Família`) editáveis diretamente no card de cada sabor de pizza (`precos_tamanhos` + sincronia de `preco_venda`), refletindo na vitrine `/app/pizzas` preservando a regra do maior valor no Meio a Meio.
- **Gerenciar Editável (`EstabelecimentoGerenciarPage.tsx`):**
  - Controles interativos e persistentes para `gestao`/`gerencia` via `establishment_update_operational_config` (`Entrega`, `Retirada no balcão`, `Taxa de Entrega (Frete)`, `Aceitar Pizza Meio a Meio` e multi-seleção de `Tamanhos Disponíveis`), mantendo visão enxuta para `colaborador` e `entregador`.
- **Padronização de Nomenclatura (`accessControl.ts`, `AdminLayout.tsx`, `App.tsx`, `AdminEstabelecimentosPage.tsx`, `AdminEstabelecimentoDetailPage.tsx`, `EstablishmentCollaboratorsTab.tsx`, `AdminCoco*.tsx`, `AdminVerticalScaffoldDashboardPage.tsx`):**
  - Troca global dos rótulos de navegação/abas/seções `"Colaboradores"` → **`Equipe`** (mantendo todas as URLs `/colaboradores` e preservando integralmente o cargo **`Colaborador`**);
  - Helper centralizado `getEstablishmentRoleLabel(role, categoria)` exibindo **`Entregador`** para `role = 'prestador'` em Pizzas e Adegas.
- **Service Worker & Testes:** SW atualizado para `v40` (`ubt-v40-prod-20261208` / `/sw.js?v=20261208_v40`) e nova suíte `src/test/estabHomeMenuSizesManageAndEquipeLabels.test.tsx`.




---

### v1.36.5 — Fix 403 no Gerenciar PJ, Switches de Modalidade para Colaborador e Fluxo Multi-Loja + Despacho do Entregador (`v1.36.5-fix-gerenciar-403-colaborador-toggles-and-multi-store-entregador-dispatch`)
- **Banco de Dados (`20261208020000_fix_estab_kyc_trigger_colaborador_and_entregador_dispatch.sql` — HML & PROD):**
  - **Fix `403 / kyc_self_approval_forbidden`:** `public.trg_fn_guard_new_vertical_provider_kyc()` agora permite o auto-provisionamento operacional interno de estabelecimentos já `active` via contexto transacional local `current_setting('ubt.allow_estab_operational_provision', true) = '1'` definido exclusivamente dentro de `ensure_establishment_operational_profile` e `establishment_update_operational_config`, preservando 100% da trava antifraude para PF direta;
  - **Permissão Granular de `Colaborador`:** `establishment_update_operational_config` libera apenas `faz_entrega` e `faz_retirada` para `colaborador`, bloqueando qualquer tentativa de alterar `taxa_entrega`, `aceita_meio_a_meio`, `tamanhos_ativos` ou `tempo_preparo_min` com `42501` (e bloqueando `prestador` por completo);
  - **Vínculo Multi-Loja & Turno Exclusivo:** criada tabela `public.estabelecimento_entregador_vinculos` (RLS ativado) + 5 RPCs `SECURITY DEFINER` (`entregador_list_available_establishments`, `entregador_request_establishment_link`, `establishment_list_entregador_vinculos`, `establishment_review_entregador_link`, `entregador_set_active_shift`);
  - **Despacho Bilateral por Pedido:** adicionadas 5 colunas em `pizza_pedidos` e `adega_pedidos` (`entregador_user_id`, `entregador_nome`, `entregador_assignment_status`, `entregador_assigned_at`, `entregador_frete_valor`) + 4 RPCs `SECURITY DEFINER` (`establishment_assign_order_entregador`, `cancel_order_entregador_assignment`, `entregador_list_my_assigned_orders`, `entregador_update_assigned_order_status`);
  - Prova atômica com `ROLLBACK` aprovada em Homologação (`HML_PROOF_EXIT=0`, `leftover_proof_users=0`) e aplicada + verificada ao vivo em Produção (`PROD_MIG_EXIT=0`, `vinculos_rls=true`, `dispatch_cols_cnt=10`, `dispatch_rpcs_cnt=9`).
- **Gerenciar, Home & Equipe do Estabelecimento (`EstabelecimentoGerenciarPage.tsx`, `EstabelecimentoHomePage.tsx`, `EstablishmentCollaboratorsTab.tsx`):**
  - Removido completamente o botão geral `"Chamar Mototaxista UBT para Entrega"` de `EstabelecimentoGerenciarPage.tsx` (mantido exclusivamente dentro dos cards de pedidos de entrega na `EstabelecimentoHomePage.tsx`);
  - `colaborador` passa a operar switches interativos `Entrega` e `Retirada no balcão` com botão `Salvar Modalidades` (sem frete, meio a meio ou financeiro);
  - `EstabelecimentoHomePage.tsx` exibe contador de entregadores online no turno, card `"Solicitações de Entregadores"` com Aprovar/Recusar em 1 clique e despacho por pedido (`Designar Entregador`, `Trocar Entregador`, `Cancelar Designação` com modal Dark Gamer/Bet, zero `window.confirm()`); `EstablishmentCollaboratorsTab.tsx` adiciona gestão de vínculos de entregadores em Pizzas e Adegas.
- **App PF do Entregador & Painel Multi-Loja Online (`accessControl.ts`, `Login.tsx`, `LgpdGuard.tsx`, `GlobalBottomNav.tsx`, `PrestadorHome.tsx`, `EntregadorMultiStorePanel.tsx`, `PrestadorPizzaOnlinePage.tsx`, `PrestadorAdegaOnlinePage.tsx`):**
  - Contas exclusivas `Entregador` (`prestador`) entram no App normal de PF (`BottomNav`: `Início`, `Gerenciar`, `Config`; nunca `/app/estabelecimento/:id/*`, sem `Cardápio`, sem `Admin`), liberadas em `PRE_LAUNCH_MODE = true` sem flexibilizar o bloqueio estrito de PF comum em `/sou-fundador`;
  - `PrestadorHome.tsx` oculta `Editar Cardápio` para Entregador PF em Pizzas/Adegas (CTA único `Painel de Entregas (Online)`), mantendo `Editar Cardápio` para equipe PJ (`gestao`/`gerencia`/`colaborador`) e Super Admin;
  - Novo componente `EntregadorMultiStorePanel.tsx` em `/app/prestador/pizzas/online` e `/app/prestador/adegas/online`: seletor multi-loja `"Trabalhando agora em"` com turno exclusivo, modal `+ Vincular a outra Pizzaria/Adega` com busca e solicitação de aprovação, e fila `"Entregas Designadas para Você"` exibindo exclusivamente entregas designadas com frete em `#00E676`, itens/observações completos, endereço, distância Haversine km/min, link Google Maps, `Sair para Entrega` → `Finalizar Entrega` e modal `Cancelar Designação`.
- **Service Worker & Testes:** SW atualizado para `v41` (`ubt-v41-prod-20261208` / `/sw.js?v=20261208_v41`) e nova suíte `src/test/gerenciarFixColaboradorAndEntregadorDispatch.test.tsx`.




---

### v1.37.0 — Infraestrutura Fiscal NFS-e Padrão Nacional em Homologação (`v1.37.0-nfse-nacional-homologacao-infrastructure`)
- **Trava Estrita de Ambiente:** aplicado **EXCLUSIVAMENTE em Homologação (`main` / `xqujubbqcfqxkfczbidq`)** apontando para a **Produção Restrita** oficial (`tpAmb = 2`, `sefin.producaorestrita.nfse.gov.br` e `adn.producaorestrita.nfse.gov.br`). Branch `prod` e projeto Produção (`bfqidoduceusbqlnrsol`) **100% intocados**.
- **Banco de Dados & Storage Privado (`20261208030000_nfse_nacional_homologacao_infrastructure.sql` — SOMENTE HML):**
  - Criada tabela singleton `public.nfse_config_fiscal` (RLS ativo, seed oficial UBT `68394558000132`, Ubatuba/SP `3555406`, CNAE `7490104`, `cTribNac = 100202`, `cNBS = 102010000`, `aliquota_simples_nacional = 15.50`, `taxa_intermediacao_padrao_pct = 10.00`, `categorias_isentas = ['arte_cultura']`, `serie_dps = '900'`, ambiente travado em `'homologacao'`);
  - Criada tabela auditável `public.nfse_emissoes` (RLS ativo, `idempotency_key UNIQUE`, `dps_id UNIQUE`, colunas de auditoria `valor_transacao_bruta`, `valor_frete_retido` e `valor_servico_nfse > 0`);
  - Criadas RPCs `SECURITY DEFINER`: `public.nfse_next_dps_number()` (sequência atômica `UPDATE ... RETURNING`) e `public.admin_update_nfse_config(p_config)` (restrita a admin, trava dura contra `'producao'`, validação de faixas);
  - Criado bucket privado `nfse-docs` (`public = false`) com acesso restrito a Super Admin / `service_role`;
  - Prova atômica com `ROLLBACK` aprovada em Homologação (`HML_PROOF_EXIT=0`, `ultimo_numero_dps = 0` preservado após rollback).
- **Motor Fiscal & 4 Edge Functions em Homologação (`supabase/functions/_shared/nfseNacional.ts`, `nfse-cert-health`, `nfse-emitir`, `nfse-consultar`, `nfse-cancelar`):**
  - Trava dura `production_locked_in_v1370` contra qualquer tentativa fora de `'homologacao'`;
  - Carregamento exclusivo em memória do Certificado A1 via Secrets `NFSE_CERT_PFX_B64` e `NFSE_CERT_PASSWORD` (zero logs de senha/chave, zero `.pfx` em código/banco/frontend);
  - Suporte mTLS (`Deno.createHttpClient`) + assinatura **XML-DSig Enveloped + Inclusive C14N** para DPS v1.00 (`Id` 45 chars, `tpAmb = 2`) e Cancelamento (`e101101`), compressão GZip Base64 (`dpsXmlGZipB64`) e download automático de DANFSe PDF na ADN;
  - Todas as 4 Edge Functions implantadas exclusivamente em `xqujubbqcfqxkfczbidq` e `nfse-cert-health` validada ao vivo retornando HTTP `200` (`configured: false`, `ambiente: "homologacao"`) antes da subida dos Secrets e `401` para chamadas anônimas.
- **Painel Fiscal no Admin (`/admin/financeiro/nfse` — Exclusivo Super Admin):**
  - Nova página `src/pages/admin/AdminNfseNacionalPage.tsx` (Dark Gamer/Bet `#09090B` / `#121215` / `#00E676`), vinculada ao grupo Financeiro (`AdminLayout.tsx`, `AdminFinanceiroPage.tsx`, `App.tsx`, `accessControl.ts`) com faixa fixa de Homologação, Card Saúde do Certificado A1 (alertas 30/15/7 dias), Parâmetros Fiscais Dinâmicos, Emissão de Teste Controlada (bloqueando `Arte & Cultura` 0% e excluindo frete da base), Tabela Auditável com download assinado (60s) de XML/DANFSe e Modal de Cancelamento (mín. 15 caracteres, zero `window.confirm()`).
- **Service Worker & Testes:** SW atualizado para `v42` (`ubt-v42-prod-20261208` / `/sw.js?v=20261208_v42`) e nova suíte `src/test/nfseHomologacaoInfrastructure.test.tsx`.




---

### v1.37.1 — Fix `HTTP 546 (WORKER_LIMIT)` em `nfse-emitir`, Criptografia Nativa, Persistência Imediata de Auditoria e Diagnóstico mTLS TLS 1.2 (`v1.37.1-fix-nfse-emitir-546-native-crypto-mtls-and-audit-resilience`)
- **Trava Estrita de Ambiente:** aplicado **EXCLUSIVAMENTE em Homologação (`main` / `xqujubbqcfqxkfczbidq`)**; `prod` e `bfqidoduceusbqlnrsol` permanecem **100% intocados**.
- **Causa Raiz do `HTTP 546 (WORKER_LIMIT)` Diagnósticada ao Vivo:**
  - `node-forge` em JS puro gastava ~1.588 ms de CPU só no PBKDF2 do `.pfx` somado à assinatura RSA-2048 em JS puro (`privateKeyObj.sign`), estourando o limite de CPU de 2s do Supabase Edge Runtime antes do `INSERT` em `nfse_emissoes`;
  - Além disso, o transporte `Deno.createHttpClient` padrão negociava HTTP/2 (rejeitado pela SEFIN com `endpoint requires HTTP/1.1`), `node:https` no edge-runtime derrubava o isolate com `503` e o servidor governamental **Microsoft-IIS/10.0** (`sefin.producaorestrita.nfse.gov.br`) exige **renegociação TLS 1.2 (`HelloRequest`, RFC 5746)** após o request HTTP/1.1 para solicitar o Certificado A1 — recurso não suportado pelo motor `rustls` do Deno (`os error 104`).
- **Correções no Motor Fiscal (`supabase/functions/_shared/nfseNacional.ts`, `nfse-cert-health`, `nfse-emitir`, `nfse-consultar`, `nfse-cancelar`):**
  - Bridge PBKDF2 nativo (`node:crypto.pbkdf2Sync`) + cache em memória por isolate: abertura do `.pfx` caiu de **1.588 ms → 33 ms** (cold) e **0 ms** (warm);
  - Assinatura XML-DSig e Digest migrados 100% para `node:crypto` nativo (`createHash`/`createSign`, `< 1 ms`) e GZip para `node:zlib.gzipSync` nativo;
  - Persistência imediata em `nfse_emissoes` (`status = 'processing'`) logo após `nfse_next_dps_number()`, garantindo que qualquer falha subsequente atualize a linha para `status = 'error'` com `erro_codigo`, `erro_mensagem` e `resposta_bruta` (zero `nDPS` órfão);
  - Transporte mTLS via `Deno.createHttpClient({ cert, key, http2: false })` com timeout de 15s (`AbortController`), removendo `node:https` (evita crash `503`) e devolvendo erro estruturado `502 / mtls_tls12_renegotiation_unsupported` (zero `546` / `503`) quando o `rustls` recebe reset de renegociação TLS 1.2 do IIS.
- **UI Admin (`AdminNfseNacionalPage.tsx`):** adicionado banner visual destacado `nfse-operation-error-banner` com código/mensagem reais para qualquer erro de `nfse-emitir`, `nfse-consultar` ou `nfse-cancelar` + recarga automática garantida da tabela `Notas Emitidas — Auditoria`.
- **Service Worker & Testes:** SW atualizado para `v43` (`ubt-v43-prod-20261208` / `/sw.js?v=20261208_v43`) e suíte `src/test/nfseHomologacaoInfrastructure.test.tsx` expandida.




---

### v1.37.2 — Micro-Relay mTLS OpenSSL (Node.js / Vercel) para SEFIN & ADN Produção Restrita (`v1.37.2-nfse-mtls-openssl-relay-homologacao`)
- **Trava Estrita de Ambiente:** aplicado **EXCLUSIVAMENTE em Homologação (`main` / `xqujubbqcfqxkfczbidq` / `ubt-homologacao.vercel.app`)**; `prod` e `bfqidoduceusbqlnrsol` permanecem **100% intocados**.
- **Serverless Function Node.js & `vercel.json` (`api/nfse-mtls-relay.ts`, `vercel.json`):**
  - `vercel.json`: rewrite SPA ajustado para `/((?!api/|manifest-prod-v2\.json|manifest\.json|sw\.js|assets/|favicon\.ico).*)`, impedindo interceptação de `/api/*`;
  - Criado `api/nfse-mtls-relay.ts` (Node.js Runtime com `node:https` + `node:crypto` OpenSSL):
    - Aceita somente `POST` (`405`), autentica header `x-nfse-relay-secret` com `crypto.timingSafeEqual` (`401`), exige `NFSE_AMBIENTE === 'homologacao'` (`403 / production_locked_in_v1372`) e retorna `503 / relay_not_configured` (somente nomes de env vars) se ausentes;
    - Allowlist fechada anti-SSRF restrita a `sefin.producaorestrita.nfse.gov.br` (`/SefinNacional/*`) e `adn.producaorestrita.nfse.gov.br` (`/danfse/*`, `/DFe/*`, `/parametros_municipais/*`);
    - `https.Agent` em cache por fingerprint SHA-256 com `minVersion: 'TLSv1.2'`, `maxVersion: 'TLSv1.2'`, `rejectUnauthorized: true` (cadeia `*.producaorestrita.nfse.gov.br` → `AC SERPRO AR46 OV TLS CA 2025` → `GlobalSign Root R46` confiável nativamente no OpenSSL do Node.js), timeout 15s, suporte binário (`body_base64`) para PDF DANFSe e modo `probe` (`/__probe` sem emitir nota).
- **Integração nas 4 Edge Functions em Homologação (`_shared/nfseNacional.ts`, `nfse-cert-health`, `nfse-emitir`, `nfse-consultar`, `nfse-cancelar`):**
  - Todas as chamadas `sefin` e `adn` passam pelo relay via Secrets `NFSE_MTLS_RELAY_URL` + `NFSE_MTLS_RELAY_SECRET` (timeout 20s, jamais trafegando `.pfx`/senha no corpo HTTP); sem os secrets configurados, devolvem erro limpo `502 / mtls_relay_not_configured`;
  - Implantadas exclusivamente em `xqujubbqcfqxkfczbidq` e validadas ao vivo (`nfse-cert-health` HTTP `200`, `relay_configured: false`, `parse_ms: 0` warm).
- **Painel Admin (`AdminNfseNacionalPage.tsx`):** badge de status **`Relay mTLS OpenSSL: Ativo`** / **`Relay mTLS: Aguardando Secrets`** e botão secundário **`Testar Conexão SEFIN (mTLS)`** exibindo HTTP status, `TLSv1.2`, cipher e latência ms.
- **Service Worker & Testes:** SW atualizado para `v44` (`ubt-v44-prod-20261208` / `/sw.js?v=20261208_v44`) e suíte `src/test/nfseHomologacaoInfrastructure.test.tsx` expandida com testes de segurança do relay (`405`, `401`, `403`, `503`, anti-SSRF, probe, DANFSe binário e UI).




---

### v1.37.3 — Correção `Unsupported PKCS12 PFX data` no Micro-Relay mTLS OpenSSL (`v1.37.3-fix-nfse-relay-pkcs12-legacy-pem-extract`)
- **Trava Estrita de Ambiente:** aplicado **EXCLUSIVAMENTE em Homologação (`main` / `xqujubbqcfqxkfczbidq` / `ubt-homologacao.vercel.app`)**; `prod` e `bfqidoduceusbqlnrsol` permanecem **100% intocados**.
- **Extração PEM Compatível com OpenSSL 3.x (`api/nfse-mtls-relay.ts`, `package.json`):**
  - Adicionado `node-forge` nas `dependencies` (e `@types/node-forge` em `devDependencies`) para empacotamento limpo na Vercel Serverless Function Node.js;
  - Substituído `{ pfx, passphrase }` direto no `https.Agent` (rejeitado pelo OpenSSL 3.x em certificados ICP-Brasil com cifras PKCS#12 legadas como `RC2-40-CBC`) pela função `extractPemFromPkcs12(pfxB64, passphrase)` com bridge PBKDF2 nativo (`node:crypto.pbkdf2Sync`) e cache por fingerprint SHA-256:
    - Extrai e ordena a cadeia **`certPem` leaf-first** (certificado do CNPJ correspondente à chave privada primeiro, seguido pelos intermediários ICP-Brasil);
    - Normaliza a chave privada para PKCS#8 PEM padrão (`node:crypto.createPrivateKey(...).export({ type: 'pkcs8', format: 'pem' })`);
    - Instancia `new https.Agent({ cert: certPem, key: keyPem, minVersion: 'TLSv1.2', maxVersion: 'TLSv1.2', rejectUnauthorized: true, keepAlive: false })` preservando 100% das travas (`405`, `401 timingSafeEqual`, `403 homologacao`, allowlist anti-SSRF, `probe` e `expectBinary`).
- **Sincronização do Badge Relay na UI (`AdminNfseNacionalPage.tsx`):**
  - `loadData()` preserva `prev.relayConfigured` (evitando resetar o badge após clicar em `Verificar Certificado A1`) e a abertura da tela realiza sincronização silenciosa inicial de `nfse-cert-health`, exibindo **`Relay mTLS OpenSSL: Ativo`** imediatamente.
- **Service Worker & Testes:** SW atualizado para `v45` (`ubt-v45-prod-20261209` / `/sw.js?v=20261209_v45`) e teste de regressão PKCS#12 legado + validação nativa `tls.createSecureContext` OpenSSL 3.x adicionado em `src/test/nfseHomologacaoInfrastructure.test.tsx`.




---

### v1.37.4 — Correção do Schema XML `[E1235]` na DPS `v1.01` em Homologação (`v1.37.4-fix-nfse-dps-xml-schema-e1235-homologacao`)
- **Trava Estrita de Ambiente:** aplicado **EXCLUSIVAMENTE em Homologação (`main` / `xqujubbqcfqxkfczbidq` / `ubt-homologacao.vercel.app`)**; `prod` e `bfqidoduceusbqlnrsol` permanecem **100% intocados** e os dados salvos em `public.nfse_config_fiscal` de HML (`emitente_inscricao_municipal = '09359771'`, `aliquota_simples_nacional = 6.00`, `taxa_intermediacao_padrao_pct = 10.00`, `serie_dps = '900'`) permanecem intactos.
- **Diagnóstico ao Vivo da DPS #2 (`SefinNacional_1.8.0`):**
  - `resposta_bruta` da SEFIN Produção Restrita (`HTTP 400`, `elapsed_ms: 869`, `openssl_mtls_relay`) apontou `Codigo: "E1235"` + `Complemento: "The 'versao' attribute is invalid - The value '1.00' is invalid according to its datatype 'http://www.sped.fazenda.gov.br/nfse:TVerNFSe' - The Pattern constraint failed."`.
- **Conformidade XSD `v1.01` (`supabase/functions/_shared/nfseNacional.ts`, `src/lib/nfseNacional.ts`):**
  - Atualizado atributo raiz de `<DPS>` e `<pedRegEvento>` para **`versao="1.01"`** (`NFSE_SCHEMA_VERSION = "1.01"`) e `<verAplic>UBT_NFSE_1.37.4</verAplic>`;
  - Adicionada tag obrigatória **`<regApTribSN>1</regApTribSN>`** dentro de `<prest><regTrib>` para Optante Simples Nacional ME/EPP (`opSimpNac = 3`, apuração unificada DAS);
  - Adicionado `sanitizeXmlText()` (remove `\r`, `\n`, `\t` e espaços duplicados em `xNome`, `xDescServ`, `IM` e `xMotivo`) e validação de regex em `<email>` (omitindo a tag quando vazio ou inválido);
  - Atualizado `pedRegEvento` (`e101101` cancelamento) para o XSD `v1.01`: `Id` com **59 caracteres** exatos (`PRE` + `chNFSe(50)` + `101101`) e remoção definitiva de `<nPedRegEvento>`.
- **Diagnóstico Completo de Erros SEFIN (`_shared/nfseNacional.ts`, `src/lib/nfseNacional.ts`, `AdminNfseNacionalPage.tsx`):**
  - `extractSefinError()` passa a concatenar `Descricao + Complemento` (e múltiplos itens em `erros[]` separados por ` | `), salvando o motivo integral em `nfse_emissoes.erro_mensagem` e exibindo sem truncamento na tabela de auditoria e no banner de erro.
- **Deploy HML, Service Worker & Testes:** 4 Edge Functions (`nfse-emitir`, `nfse-consultar`, `nfse-cancelar`, `nfse-cert-health`) reimplantadas exclusivamente em `xqujubbqcfqxkfczbidq`; SW atualizado para `v46` (`ubt-v46-prod-20261209` / `/sw.js?v=20261209_v46`); suíte `src/test/nfseHomologacaoInfrastructure.test.tsx` expandida com validação estrutural `xs:sequence` da DPS `v1.01`, `pedRegEvento` `v1.01` e `extractSefinError` com `Complemento`.




---

### v1.37.5 — Alinhamento ao Pacote XSD Oficial `v1.02` da Produção Restrita + Validação Local `.NET XmlSchemaSet` (`v1.37.5-fix-nfse-dps-xsd-official-version-validation`)
- **Trava Estrita de Ambiente:** aplicado **EXCLUSIVAMENTE em Homologação (`main` / `xqujubbqcfqxkfczbidq` / `ubt-homologacao.vercel.app`)**; `prod` e `bfqidoduceusbqlnrsol` permanecem **100% intocados** e `public.nfse_config_fiscal` em HML preservou integralmente `IM = '09359771'`, `aliquota_simples_nacional = 6.00`, `taxa_intermediacao_padrao_pct = 10.00`, `serie_dps = '900'` e `ultimo_numero_dps = 3`.
- **Descoberta Determinística no Pacote XSD Oficial Vigente (`gov.br/nfse`):**
  - Baixado e auditado `https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/producao-restrita/esquemas-xsd-producao-restrita-20261208.zip` (publicado em `2026-12-08`, pasta `1.02/`):
    - `tiposSimples_v1.02.xsd` → `TVerNFSe`: `<xs:pattern value="1\.02"/>`;
    - `tiposComplexos_v1.02.xsd` → `TCInfDPS`: exige `<finNFSe>0</finNFSe>` (NFS-e regular, após `<tpEmit>`) e `<indDest>0</indDest>` (destinatário = próprio tomador, após `</toma>`); grupo `IBSCBS` permanece `minOccurs="0"` para optantes do Simples Nacional até 2027;
    - `tiposComplexos_v1.02.xsd` → `TCCServ`: ordem estrita `<cTribNac>` → `<cNBS>` → `<xDescServ>` (`<cNBS>` antecede `<xDescServ>` no `v1.02`);
    - `pedRegEvento_v1.02.xsd` / `tiposEventos_v1.02.xsd`: `versao="1.02"`, `Id` de 59 caracteres (`PRE` + `chNFSe(50)` + `101101`) e ausência de `<nPedRegEvento>`.
- **Prova Local `.NET System.Xml.Schema.XmlSchemaSet` (mesmo motor do IIS/10.0 da Receita):**
  - XMLs assinados sintéticos (DPS `v1.02` + `pedRegEvento` `e101101` `v1.02`, com bloco `<Signature xmlns="http://www.w3.org/2000/09/xmldsig#">`) validados contra `DPS_v1.02.xsd` e `pedRegEvento_v1.02.xsd` com **`0` erros e `0` avisos**.
- **Deploy HML, Service Worker & Testes:** 4 Edge Functions (`nfse-emitir`, `nfse-consultar`, `nfse-cancelar`, `nfse-cert-health`) reimplantadas exclusivamente em `xqujubbqcfqxkfczbidq`; SW atualizado para `v47` (`ubt-v47-prod-20261209` / `/sw.js?v=20261209_v47`); `src/test/nfseHomologacaoInfrastructure.test.tsx` atualizado para o leiaute oficial `v1.02`.




---

### v1.37.6 — Suporte Integral à Chave Alfanumérica `v1.02` (`[E2406]`), Diagnóstico DANFSe e Charset UTF-8 nos XMLs (`v1.37.6-fix-nfse-alphanumeric-key-danfse-and-utf8`)
- **Trava Estrita de Ambiente:** aplicado **EXCLUSIVAMENTE em Homologação (`main` / `xqujubbqcfqxkfczbidq` / `ubt-homologacao.vercel.app`)**; `prod` e `bfqidoduceusbqlnrsol` permanecem **100% intocados**; `public.nfse_config_fiscal` (`IM = null`, `aliquota_simples_nacional = 6.00`, `taxa_intermediacao_padrao_pct = 10.00`, `serie_dps = '900'`, `ultimo_numero_dps = 5`) e a DPS #5 (`Autorizada`, chave `355540622683945580001320000000000001261200900M3HL9`) permanecem preservados.
- **Chave Alfanumérica de 50 Caracteres (`TSChaveNFSe` / `TSIdPedRegEvt` `v1.02`):**
  - Substituído `onlyDigits(chaveAcesso)` (que removia letras como `M`, `H`, `L` truncando para 47 chars e gerando `[E2406]`) por `normalizeChaveAcesso()` (`strip` opcional do prefixo `NFS` + validação `[0-9A-Z]{50}`) em `supabase/functions/_shared/nfseNacional.ts`, `src/lib/nfseNacional.ts`, `nfse-emitir`, `nfse-consultar` e `nfse-cancelar`;
  - Evento `pedRegEvento` (`e101101`, `Id = PRE355540622683945580001320000000000001261200900M3HL9101101`, 59 chars) validado localmente no `.NET System.Xml.Schema.XmlSchemaSet` contra `pedRegEvento_v1.02.xsd` com **`0` erros e `0` avisos**.
- **Evidência ao Vivo (Read-Only) na DPS #5 (`...M3HL9`):**
  - `GET https://sefin.producaorestrita.nfse.gov.br/SefinNacional/nfse/355540622683945580001320000000000001261200900M3HL9`: **HTTP `200 OK`** (`1099 ms`, `openssl_mtls_relay`, `[E2406]` eliminado);
  - `GET https://adn.producaorestrita.nfse.gov.br/danfse/355540622683945580001320000000000001261200900M3HL9`: **HTTP `404`** (0 bytes); fallback `GET https://sefin.producaorestrita.nfse.gov.br/SefinNacional/danfse/...M3HL9`: **HTTP `501 Not Implemented`** (0 bytes) — evidenciando que a rota remota de PDF da DANFSe encontra-se indisponível/desativada na Produção Restrita.
- **Charset UTF-8 nos XMLs (`nfse-docs`):**
  - Todos os uploads de `dps.xml`, `nfse.xml` e `cancelamento_e101101.xml` agora usam `NFSE_XML_CONTENT_TYPE = "application/xml; charset=utf-8"` (`nfse.xml` da DPS #5 já regravado no storage com `mimetype: application/xml; charset=utf-8`).
- **Deploy HML, Service Worker & Testes:** 4 Edge Functions reimplantadas em `xqujubbqcfqxkfczbidq`; SW atualizado para `v48` (`ubt-v48-prod-20261209` / `/sw.js?v=20261209_v48`); teste de regressão `9` adicionado em `src/test/nfseHomologacaoInfrastructure.test.tsx`.




---

### v1.37.7 — Fechamento Fiscal em Homologação: Fix Mojibake UTF-8, DANFSe PDF Local e Sentinela XSD (`v1.37.7-nfse-utf8-fix-local-danfse-and-schema-watch`)
- **Trava Estrita de Ambiente:** aplicado **EXCLUSIVAMENTE em Homologação (`main` / `xqujubbqcfqxkfczbidq` / `ubt-homologacao.vercel.app`)**; `prod` e `bfqidoduceusbqlnrsol` permanecem **100% intocados**; `public.nfse_config_fiscal` (`IM = null`, `aliquota_simples_nacional = 6.00`, `taxa_intermediacao_padrao_pct = 10.00`, `serie_dps = '900'`, `ultimo_numero_dps = 5`) e todo o histórico de `public.nfse_emissoes` (incluindo DPS #5 `cancelled`, chave `355540622683945580001320000000000001261200900M3HL9`) permanecem preservados.
- **Correção Definitiva do Mojibake UTF-8 (`_shared/nfseNacional.ts`, `AdminNfseNacionalPage.tsx`):**
  - Diagnóstico ao vivo dos bytes/headers de `nfse.xml` da DPS #5 comprovou que os bytes no storage estavam em UTF-8 puro (`Serviços` = `53 65 72 76 69 C3 A7 6F 73`), porém o CDN do Supabase Storage reescreve `application/xml; charset=utf-8` para `Content-Type: text/plain` (sem `charset`) em signed URLs por proteção XSS, induzindo o navegador a decodificar como Windows-1252 (`Ã§`/`Ã£`);
  - Reforçada decodificação binária estrita em `gunzipBase64ToString` (`new TextDecoder("utf-8").decode(zlib.gunzipSync(Buffer.from(b64, "base64")))`) e ajustado `handleDownloadSignedDoc` na UI para abrir XMLs via `Blob([utf8Text], { type: "application/xml; charset=utf-8" })`, preservando os bytes assinados originais intactos no Storage e eliminando 100% o mojibake no navegador.
- **Gerador Local de DANFSe PDF (`supabase/functions/_shared/danfsePdfGenerator.ts`):**
  - Motor PDF 1.4 puro zero-dependências (< 2 ms, WinAnsiEncoding com escape octal para acentuação portuguesa nítida), integrado como fallback automático em `nfse-emitir`, `nfse-consultar` e `nfse-cancelar` (que regera o PDF com carimbo **`NOTA CANCELADA`** + motivo e data);
  - Validado ao vivo na DPS #5 (`...M3HL9`): `danfse.pdf` salvo em `nfse-docs` (`6.494 bytes`, `application/pdf`, cabeçalho `%PDF-1.4`, faixa `AMBIENTE DE HOMOLOGAÇÃO (PRODUÇÃO RESTRITA) — SEM VALIDADE FISCAL`, carimbo `NOTA CANCELADA`, dados da `UBT PLATAFORMA DIGITAL LTDA`, chave de 50 chars e rodapé `nfse.gov.br`).
- **Sentinela Fiscal de Versão XSD (`20261209010000_nfse_schema_watch_homologacao.sql`, `nfse-schema-watch`, `AdminNfseNacionalPage.tsx`):**
  - Migration aplicada exclusivamente em HML (`xqujubbqcfqxkfczbidq`) com prova atômica `ROLLBACK`;
  - Nova Edge Function `nfse-schema-watch` consulta ao vivo `gov.br/nfse` (Produção Restrita e Produção) e persiste em `nfse_config_fiscal` (validado ao vivo: `schema_version_gov_hml = "1.02 (20261208)"`, `schema_version_gov_prod = "1.02 (20261208)"`, `schema_watch_status = "ok"`);
  - Alarme reativo `recordSchemaDriftIfDetected()` em `nfse-emitir` e `nfse-cancelar` marca `drift_detected` automaticamente diante de `[E1235]` com `TVerNFSe`/`versao`, exibindo alerta destacado + card **Sentinela de Versão XSD (gov.br)** no Admin.
- **Deploy HML, Service Worker & Testes:** 5 Edge Functions implantadas em `xqujubbqcfqxkfczbidq`; SW atualizado para `v49` (`ubt-v49-prod-20261209` / `/sw.js?v=20261209_v49`); teste `10` adicionado em `src/test/nfseHomologacaoInfrastructure.test.tsx`.




---

### v1.38.0 — Preparação Dual-Ambiente Fail-Closed (Homologação + Produção) & Auditoria Pré-Release (`v1.38.0-nfse-dual-env-production-ready`)
- **Trava Estrita de Ambiente (Etapa 1 — Somente `main` e Homologação):** aplicado **EXCLUSIVAMENTE em `main` / Homologação (`xqujubbqcfqxkfczbidq` / `ubt-homologacao.vercel.app`)**; `prod` (`6e94797b`) e Produção (`bfqidoduceusbqlnrsol`) permanecem **100% intocados** até aprovação final da Etapa 2; `public.nfse_config_fiscal` em HML preservou `ambiente = 'homologacao'`, `IM = null`, `aliquota_simples_nacional = 6.00`, `taxa_intermediacao_padrao_pct = 10.00`, `serie_dps = '900'`, `ultimo_numero_dps = 5` e a DPS #5 (`cancelled`, chave `355540622683945580001320000000000001261200900M3HL9`).
- **Micro-Relay mTLS OpenSSL Dual-Ambiente (`api/nfse-mtls-relay.ts`) + Verificação CA de Produção:**
  - Allowlist estrita anti-SSRF por ambiente: `homologacao` (`sefin.producaorestrita.nfse.gov.br` / `adn.producaorestrita.nfse.gov.br`) e `producao` (`sefin.nfse.gov.br` / `adn.nfse.gov.br`); qualquer outro valor ou vazio em `NFSE_AMBIENTE` retorna `403 / invalid_nfse_environment`; campo `ambiente` retornado no JSON de `probe`.
  - Prova TLS 1.2 ao vivo (read-only, `rejectUnauthorized: true`) em `sefin.nfse.gov.br:443`: `authorized = true` nativo no Node.js OpenSSL (`*.nfse.gov.br` → `AC SERPRO AR46 OV TLS CA 2025` → `GlobalSign Root R46`, `TLSv1.2`, `TLS_ECDHE_RSA_WITH_AES_256_GCM_SHA384`) — zero CA customizada necessária.
- **Trava Cruzada Fail-Closed no Backend (`_shared/nfseNacional.ts`, 5 Edge Functions, `src/lib/nfseNacional.ts` e Migration `20261209020000`):**
  - `resolveNfseRuntimeAmbiente(config.ambiente)` compara `Deno.env.get("NFSE_AMBIENTE")` com `public.nfse_config_fiscal.ambiente`; se divergirem, aborta imediatamente com HTTP **`409`** (`nfse_environment_mismatch`), definindo dinamicamente `tpAmb` (`1` ou `2`), endpoints SEFIN/ADN e prefixo de Storage (`producao/...` ou `homologacao/...`);
  - `nfse-schema-watch` compara `NFSE_SCHEMA_VERSION` contra `schema_version_gov_prod` quando em Produção e contra `schema_version_gov_hml` quando em Homologação;
  - Migration idempotente `20261209020000_nfse_dual_env_config_rpc_preserve_ambiente.sql` (aplicada somente em HML nesta etapa) corrige `admin_update_nfse_config` para preservar `v_current.ambiente` (sem resetar Produção para Homologação).
- **Polimento da DANFSe PDF (`supabase/functions/_shared/danfsePdfGenerator.ts`):**
  - Omite automaticamente a faixa amarela de Homologação quando `ambiente === 'producao'`, preservando o carimbo vermelho `NOTA CANCELADA (EVENTO e101101)` quando cancelada;
  - Cabeçalho ampliado (`headerH = 88`) separando o rótulo `Chave de Acesso (50 caracteres):` e a chave de 50 chars em linha própria abaixo da caixa verde `NÚMERO DA NFS-e` (eliminando qualquer proximidade com a borda esquerda da caixa).
- **UI Dinâmica e Segura para Produção (`src/pages/admin/AdminNfseNacionalPage.tsx`):**
  - Faixa superior, títulos, subtítulos (`tpAmb = 1` vs `tpAmb = 2`) e textos adaptam-se dinamicamente a `ambiente`;
  - Banner vermelho crítico (`nfse-env-mismatch-banner`) bloqueia emissão diante de `409 / nfse_environment_mismatch`;
  - Em Produção, o botão `Emitir NFS-e Oficial (Produção)` abre modal Dark Gamer/Bet de confirmação explícita (`nfse-prod-confirm-modal`, zero `window.confirm()`) antes de disparar `nfse-emitir`.
- **Deploy HML, Service Worker `v50` & Testes:** 5 Edge Functions implantadas exclusivamente em `xqujubbqcfqxkfczbidq` e validadas ao vivo (`nfse-cert-health` + `probe_mtls`, `nfse-schema-watch` `status = ok`, `nfse-consultar` na DPS #5 `HTTP 200` + regeneração da DANFSe PDF `v1.38.0`); SW atualizado para `v50` (`ubt-v50-prod-20261209` / `/sw.js?v=20261209_v50`); teste `11` adicionado em `src/test/nfseHomologacaoInfrastructure.test.tsx`.




---

### v1.39.0 — Motor Mercado Pago Delivery (Frete 100% Estabelecimento, Taxa UBT Dinâmica sobre Produtos, Fix Pix/Cartão Pizza & Adega, Gatilho Automático NFS-e, Estorno Coordenado e Labels HML/Prod) (`v1.39.0-mp-delivery-split-freight-exempt-and-auto-nfse`)
- **Migration Idempotente (`supabase/migrations/20261209030000_mp_delivery_split_and_auto_nfse.sql`) aplicada em Homologação (`xqujubbqcfqxkfczbidq`) e Produção (`bfqidoduceusbqlnrsol`):**
  - `public.pagamentos_split`: adicionadas `subtotal_produtos`, `taxa_entrega` e `taxa_ubt_pct_aplicada` (com backfill seguro `subtotal_produtos = COALESCE(base_amount, total_amount)`);
  - `public.pizza_pedidos` & `public.adega_pedidos`: adicionadas `taxa_ubt_pct_aplicada`, `taxa_ubt_valor`, `nfse_emissao_id` e `nfse_dispatch_status` (`not_eligible | queued | authorized | cancelled | pending_tomador_cpf | exempt | error`) + índices parciais de recuperação;
  - Unificação dinâmica: `admin_update_nfse_config()` sincroniza `taxa_intermediacao_padrao_pct` → `platform_financial_settings.ubt_total_fee_percent` preservando a trava fail-closed sobre `ambiente`;
  - `populate_split_ledger_for_payment()` atualizado para calcular a cota UBT estritamente sobre `subtotal_produtos` (frete isento), somando exatamente `application_fee_amount` para qualquer taxa UBT configurada dinamicamente.
- **Motor Mercado Pago Delivery & Espelhos (`payment-gateway/index.ts`, `src/lib/checkoutPricing.ts`, `src/lib/finance/splitEngine.ts`):**
  - Corrigidos Bug A (leitura canônica de `subtotal`/`taxa_entrega`/`total` + gross-up no cartão em `pizza`/`adega`) e Bug B (`create_pizza_pix_charge`/`create_adega_pix_charge` funcionando apenas com `{ pedido_id }`, preservando `effectiveTomadorId`);
  - Fórmula definitiva em centavos (Hamilton): `application_fee` incide exclusivamente sobre `subtotal_produtos` (`0%` sobre `taxa_entrega`), e o Estabelecimento recebe `(100% - taxa_ubt_pct) × subtotal_produtos + 100% × taxa_entrega`;
  - Novo helper puro `computeDeliverySplit()` espelhando a matemática server-side no frontend.
- **Gatilho Automático Não-Bloqueante de NFS-e (`supabase/functions/nfse-order-dispatch/index.ts`):**
  - Dispara `nfse-emitir` via `service_role` exclusivamente quando `payment_status = 'paid'` **E** `status = 'completed'`, com `idempotency_key = '<pizza|adega>_pedido:<pedido_id>'`, base exclusiva `application_fee_amount`, `valor_frete_retido = taxa_entrega` (fora da base) e Tomador = Cliente (`tomador_tipo: 'cpf'`); clientes sem CPF válido marcam `pending_tomador_cpf` sem bloquear a conclusão do pedido;
  - Integrado em fire-and-forget em `EstabelecimentoHomePage.tsx` e `EntregadorMultiStorePanel.tsx`, + painel de recuperação `Emitir NFS-e Pendente` em `AdminNfseNacionalPage.tsx`.
- **Estorno Coordenado (`supabase/functions/refund/index.ts`, `payment-webhook/index.ts`, `AdminDisputesPage.tsx`):**
  - Nova Edge Function `refund` (JWT Super Admin obrigatório) executando `POST /v1/payments/{id}/refunds` no MP, revertendo ledger (`reverse_split_ledger_for_payment`), marcando pedido como `refunded`/`cancelled` e disparando `nfse-cancelar` (`e101101`) quando houver NFS-e autorizada;
  - `payment-webhook` (`orchestrateReversedPayment`) sincronizado para atualizar `pizza_pedidos`/`adega_pedidos` e acionar `nfse-cancelar` (`e101101`) sem bloquear HTTP `200`;
  - `AdminDisputesPage.tsx` atualizado para enviar o token JWT da sessão autenticada ao chamar `/functions/v1/refund`.
- **Fix dos 3 Labels Hardcoded `(Homologação)`/`(HML)`:** removidos de `AdminLayout.tsx` (sidebar e breadcrumb) e `AdminFinanceiroPage.tsx` (atalho).
- **Testes, SW `v51` & Release Dual-Env:** nova suíte `src/test/deliverySplitAutoNfseAndRefund.test.tsx` (`5/5` PASS); SW atualizado para `v51` (`ubt-v51-prod-20261209` / `/sw.js?v=20261209_v51`); promovido via fast-forward `main` → `prod` com paridade de migrations e Edge Functions em HML e PROD (zero pedidos/cobranças/NFS-e criados em Produção).




---

### v1.39.1 — Fix 503 PIX de Pizzas, Geolocalização Estrita (Rua Exata + ViaCEP), Novo Fluxo de Modais do Cardápio de Pizzarias (com Otimizador de Metades Mais Baratas) e PIN de 4 Dígitos na Entrega (`v1.39.1-pizza-pix-503-street-gps-modal-ux-and-pin`)
- **Trava Estrita de Ambiente (Exclusivamente Homologação — `main` / `xqujubbqcfqxkfczbidq`):** aplicado somente em `main` e Homologação; `prod` e Produção (`bfqidoduceusbqlnrsol`) permanecem 100% intocados aguardando validação do fundador; `public.nfse_config_fiscal` e `public.nfse_emissoes` 100% preservados.
- **Diagnóstico & Correção do `HTTP 503` no PIX de Pizzas (`payment-gateway` + Migration `20261209040000`):**
  - Causa raiz: constraint `pagamentos_split_service_type_check` não incluía `'pizza'` nem `'adega'`, fazendo `reserveSplitRecord` falhar com `23514` → `HTTP 503 (split_reservation_failed)`.
  - Corrigida a constraint para incluir `'pizza'` e `'adega'`, endurecido o log/detalhe em `payment-gateway/index.ts` (com `qr_code`/`pix_copy_paste` também no nível raiz), vinculado Seller Sandbox OAuth à `Teste Pizzaria` em HML e provada geração ao vivo de PIX `HTTP 200` no pedido `d79b6d33-e09a-4d13-bd81-04bc4f473f8f` (`payment_id = 1329058162`, `seller_oauth_split`, `subtotal = R$ 50,00`, `frete = R$ 12,00`, `application_fee = R$ 5,00`, `prestador = R$ 57,00`).
  - Criado `src/lib/edgeFunctionError.ts` (`extractEdgeFunctionErrorMessage`) integrado em `PizzaPedidoPage.tsx` e `AdegaPedidoPage.tsx` para sempre exibir a mensagem estruturada do corpo JSON em falhas non-2xx.
- **Fix de Geolocalização Estrita (Rua Real + Busca por CEP ViaCEP):**
  - Criado `src/lib/addressParser.ts` (`mapStrictNominatimAddress`, `isKnownUbatubaBairroName`, `isKnownCityName`, `lookupAddressByCep`) integrado a `src/lib/geoService.ts` (`reverseGeocodeStructured` + `zoom=18&addressdetails=1`) e `src/components/shared/GpsAddressNumberModal.tsx`: elimina definitivamente o deslocamento `"Estufa II"` → `Rua` e `"Ubatuba"` → `Bairro`, exibe aviso com foco automático quando o GPS não retorna nome de rua, oferece busca rápida por CEP (8 dígitos via ViaCEP + fallback `ceps_ubatuba`) com foco automático em `Número *`, e bloqueia confirmação se `Rua` estiver vazia ou idêntica a `Bairro`/`Cidade`.
- **Novo Fluxo de Modais do Cardápio de Pizzarias + Otimizador de Metades Mais Baratas:**
  - Migration `20261209040000_pizza_menu_promo_groups_and_delivery_pin.sql` adicionou `grupo_cardapio`, `em_promocao`, `promo_badge`, `ingredientes_tags`, `ordem_exibicao` e `foto_url` em `prestador_pizza_cardapio_config`, com suporte de edição em `PrestadorPizzaCardapioPage.tsx`.
  - `src/lib/pizzaComboOptimizer.ts` (`optimizeHalfAndHalfPizzas`): agrupa exclusivamente pizzas meia-a-meia de mesmo tamanho (`>= 2`), ordena metades por preço decrescente e forma pares adjacentes garantindo mínimo global sob a regra do maior valor.
  - `src/pages/PizzaCatalogPage.tsx` reconstruída em fluxo de 3 modais sobre a tela: lista compacta com busca sticky por sabor/ingrediente, abas horizontais de grupos (`Promoção 1/2/3`, `Tradicionais`, `Especiais`, `Frutos do Mar`, `Doces`) e chips rápidos; **Modal 1** (detalhes com absorção total de espaço quando `foto_url` é `null`, tabela interativa de tamanhos, `Adicionar Inteira` e `Fazer ½ deste sabor` com troca/remoção de metades); **Modal 2** (Otimizador automático de economia com botão `Trocar e economizar` vs `Manter minha montagem`); **Modal 3** (Carrinho em overlay com retirada de itens, `← Escolher mais sabores`, Entrega + modal de rua/CEP vs Retirada e comparativo transparente PIX `0%` vs Cartão `+4,99%`).
  - Seed realista de **26 sabores** agrupados na `Teste Pizzaria` exclusivamente em Homologação (`xqujubbqcfqxkfczbidq`).
- **PIN de 4 Dígitos Anti-Disputa na Entrega (Cliente ↔ Entregador / Estabelecimento):**
  - Colunas `delivery_pin`, `delivery_pin_verified_at` e `delivery_pin_attempts` + trigger `BEFORE INSERT` em `pizza_pedidos` e `adega_pedidos` (com backfill para entregas em aberto em HML);
  - `entregador_list_my_assigned_orders` nunca expõe `delivery_pin` em texto claro (retorna apenas `requires_delivery_pin`);
  - Validação server-side obrigatória em `entregador_update_assigned_order_status` e nova RPC `establishment_complete_delivery_with_pin` (incrementando `delivery_pin_attempts` e retornando `invalid_delivery_pin` sem concluir pedido em PIN inválido; `retirada` segue sem exigir PIN);
  - Cartão destacado de 4 dígitos em `PizzaPedidoPage.tsx` e `AdegaPedidoPage.tsx` + modal Dark Gamer/Bet `src/components/shared/DeliveryPinConfirmModal.tsx` integrado em `EntregadorMultiStorePanel.tsx` e `EstabelecimentoHomePage.tsx`.
- **Testes, SW `v52` & Release HML:** nova suíte `src/test/pizzaPix503GpsModalOptimizerAndPin.test.tsx`; SW atualizado para `v52` (`ubt-v52-prod-20261209` / `/sw.js?v=20261209_v52`); publicado exclusivamente em `main` com tag `v1.39.1-pizza-pix-503-street-gps-modal-ux-and-pin`.




---

### v1.39.2 — Upgrade UX "Pizza Forge" (Game Wizard com Disco SVG, Floating Cart HUD Persistente, Mesa de Troca Manual de Metades, Fix Contraste WCAG AAA nas Abas de Promoção e Fix Multi-Pizza `localStorage`) (`v1.39.2-pizza-forge-game-wizard-hud-and-swap-workbench`)
- **Trava Estrita de Ambiente (Exclusivamente Homologação — `main` / `xqujubbqcfqxkfczbidq`):** 100% frontend (zero alteração de banco/migrations/Edge Functions/Produção); `prod` e Produção (`bfqidoduceusbqlnrsol`) seguem 100% intocados aguardando validação visual do fundador em Homologação.
- **Fix de Contraste WCAG AAA nas Abas & Chips (`tailwind.config.ts`, `src/index.css`, `src/pages/PizzaCatalogPage.tsx`):**
  - Causa raiz do texto escuro sobre fundo escuro na aba `🔥 Promoção 1`: `tailwind.config.ts` sobrescrevia a cor `amber` com uma string plana (`amber: "hsl(var(--amber))"`), anulando toda a escala `amber-200/300/400/500`; restaurada a escala completa `amber` (`50..950` preservando `DEFAULT: "hsl(var(--amber))"`) e criada a utility `.no-scrollbar` / `.scrollbar-none` em `src/index.css` ocultando barras horizontais nos carrosséis.
  - Abas selecionadas em contraste AAA: Promoção ativa (`bg-amber-400 text-zinc-950 font-extrabold`), abas normais ativas (`bg-emerald-400 text-zinc-950 font-extrabold`), chips ativos (`bg-emerald-500 text-zinc-950 font-bold` + ícone check), altura tátil mínima `40–42px`.
- **Fix Definitivo Multi-Pizza + Persistência em `localStorage` (`src/lib/pizzaCart.ts`, `src/pages/PizzaCatalogPage.tsx`):**
  - Append funcional imutável (`setCartItems(prev => [...prev, forgedPizza])`) com `cartItemId` único (`crypto.randomUUID()`) e persistência automática por pizzaria em `localStorage` sob `ubt_pizza_cart_v2:${prestadorId}` (com suporte a Editar, Duplicar `+1`, Diminuir `-1`, Remover e Esvaziar com confirmação inline).
- **Pizza Forge Game Wizard (`src/components/pizza/PizzaForgeWizardModal.tsx`):**
  - Disco SVG interativo dividido ao meio (`½ Esquerda` em esmeralda + `½ Direita` em âmbar pulsante até completar), stepper visual (`1. Tamanho` → `2. Sabores` → `3. Confirmar`), foto condicional (100% absorvida se `foto_url` for `null`), 4 cards de tamanho, seletor de 2ª metade com busca instantânea, mini-filtros (`Todos`, `🔥 Promoções`, `🌿 Sem Carne`, `🍫 Doces`), delta de preço transparente (`+R$ 0,00` vs `+R$ X,XX`) e rodapé fixo sem corte.
- **Floating Cart HUD Persistente (`src/components/pizza/PizzaFloatingCartHud.tsx`):**
  - Fixado acima da `BottomNav` (`z-[1600]`), exibindo badge de contagem (`🍕 N pizzas`), mini-preview real das pizzas montadas, pílula âmbar pulsante **`⚡ Economize R$ XX,XX`** quando aplicável e CTA `Ver Carrinho · R$ XXX,XX ›`.
- **Mesa de Troca Manual de Metades ("Swap Workbench") + Otimizador (`src/lib/pizzaComboOptimizer.ts`, `src/components/pizza/PizzaCartCheckoutModal.tsx`):**
  - Novo helper puro `swapPizzaHalves(cartItems, sourceRef, targetRef)` com etiquetas dietéticas automáticas (`🌿 Sem carne`, `🦐 Frutos do Mar`, `🍫 Doce`), troca em 2 toques com preview ao vivo do delta de preço, botão `Desfazer troca`, banner de otimização 1-clique, botão `+ Adicionar outra pizza` e checkout transparente (`Entrega` + GPS/ViaCEP vs `Retirada`, `PIX 0%` vs `Cartão +4,99%`).
- **Testes, SW `v53` & Release HML:** nova suíte `src/test/pizzaForgeHudAndSwapWorkbench.test.tsx`; SW atualizado para `v53` (`ubt-v53-prod-20261209` / `/sw.js?v=20261209_v53`); publicado exclusivamente em `main` com tag `v1.39.2-pizza-forge-game-wizard-hud-and-swap-workbench`.




---

### v1.39.3 — Fix 502 PIX de Pizzas, Vitrine com Faixa Dinâmica de Preço Grande + Estrelas, e Novo Wizard Game em 5 Steps + Carrinho com Drag & Drop de Metades, Bordas e Bebidas (`v1.39.3-fix-pix-502-discovery-price-range-and-5step-pizza-wizard`)
- **Trava Estrita de Ambiente (Exclusivamente Homologação — `main` / `xqujubbqcfqxkfczbidq`):** aplicado exclusivamente em `main` e Homologação; `prod` (`14e836e8fe3b7da68327045f3f75e5271a4f5113`) e Produção (`bfqidoduceusbqlnrsol`) permanecem 100% intocados; `public.nfse_config_fiscal` e `public.nfse_emissoes` 100% preservados.
- **Diagnóstico & Correção do `HTTP 502 (Bad Gateway)` / `internal_error` no PIX (`supabase/functions/payment-gateway/index.ts`):**
  - Causa raiz: a API Sandbox do Mercado Pago devolveu erro transitório `HTTP 500 {"error":"internal_error","message":"internal_error"}`; `createMercadoPagoPayment` não aplicava retry idempotente em `5xx`, devolvia `502` imediato e `translateMercadoPagoError` deixava vazar `"internal_error"` cru para a UI.
  - Adicionado retry idempotente (`maxAttempts = 2`, backoff `550 ms` usando exatamente a mesma `X-Idempotency-Key`) em falhas `5xx` ou de rede do MP, tradução PT-BR limpa para `internal_error` / `bad gateway` / `service unavailable`, e resposta estruturada com `gateway_transient_error` e `retryable: true`.
  - Implantado em Homologação (`--no-verify-jwt`) e provado ao vivo no pedido multi-pizza `58ff7e20-a7ca-4534-8e4b-0f394e22c6ed` (`R$ 148,90 + R$ 12,00 = R$ 160,90`): `HTTP 200`, `payment_id = 1356955243`, rota `seller_oauth_split`, `qr_code` (173 chars) + `qr_code_base64` (3708 chars), split exato em centavos: `application_fee = R$ 14,89` (`10%` sobre `subtotal_produtos`, `0%` sobre frete) e `provider_amount = R$ 146,01`.
- **Upgrade da Vitrine de Pizzas (`src/pages/PizzasDiscoveryPage.tsx`, `src/lib/pizzaCart.ts`):**
  - Cálculo dinâmico da faixa de preços no tamanho **Grande** por pizzaria (excluindo bordas/bebidas), exibindo `Grandes: de R$ 44,90 a R$ 84,00` (ou valor único quando só há 1 preço);
  - Badge de estrelas com média e total de avaliações (`★ 4,9 (24)` ou `★ Novo` quando sem avaliações);
  - Remoção de scrollbar cinza nos chips de distância via `.no-scrollbar`.
- **Schema de Bordas, Bebidas & Avaliações + Seed HML (`supabase/migrations/20261210010000_pizza_bordas_bebidas_and_rating_hml.sql`):**
  - Criadas tabelas `public.prestador_pizza_bordas` e `public.prestador_pizza_bebidas` com RLS completa (leitura pública de ativos + gestão pelo prestador/estabelecimento/admin), adicionadas colunas `avaliacao_media` e `total_avaliacoes` em `prestador_pizza`, `itens_detalhados jsonb` em `pizza_pedidos`, e `borda_custom_id` / `bebida_id` em `pizza_pedido_itens` (com `sabor_1_id` anulável para bebidas de tabela dedicada sem quebrar FKs).
  - Seed em Homologação para `Teste Pizzaria`: 5 bordas (Tradicional Grátis, Catupiry Original, Cheddar Cremoso, Chocolate ao Leite, Cream Cheese), 7 bebidas e nota `4.90 (24)`.
- **Novo Wizard Game em 5 Steps + Carrinho Final (`src/pages/PizzaCatalogPage.tsx` + `src/components/pizza/PizzaWizardTypes.ts`, `PizzaStep2AssemblyBoard.tsx`, `PizzaStep3ReorderBoard.tsx`, `PizzaStep4And5BordasBebidas.tsx`):**
  - **Step 1 (Sabores):** busca sticky, abas de grupos AAA (`Promoção 1/2/3`, `Tradicionais`, `Especiais`, `Frutos do Mar`, `Doces`), chips rápidos, acordeão de ingredientes/foto condicional/preços por tamanho, contador `- / N / +` e bandeja fixa com chips removíveis + `Avançar: Tamanhos & Montagem (N) →`;
  - **Step 2 (Tamanhos & Montagem):** mini disco SVG, seletor de tamanho, atalho 1-toque `Combinar em ½ + ½`, combinar com outro sabor ou escolher 2ª metade, desmembrar em 2 inteiras, `+ Escolher mais sabores` e remover;
  - **Step 3 (Reorganizar):** **Drag & Drop real** (HTML5 DnD no desktop + Touch Pointer Drag na alça `⠿` com `elementFromPoint` no mobile) + fallback 2-toques, tags dietéticas (`🌿`, `🦐`, `🍫`), botão `⚡ Otimizar e Economizar` e `Desfazer`;
  - **Step 4 (Bordas):** seleção individual por pizza + atalho `Aplicar mesma borda em todas`;
  - **Step 5 (Bebidas):** contadores `- / 0 / +` opcionais + `Ir para carrinho`;
  - **Carrinho Final:** resumo completo (pizzas + bordas + bebidas), `Entrega` (+ modal estrito GPS/ViaCEP) vs `Retirada no Balcão (Grátis)`, `PIX (0%)` vs `Cartão (+4,99%)`, persistência de rascunho em `localStorage` (`ubt_pizza_wizard_v3:${prestadorId}`), botão **`Editar pedido`** (preservando 100% do estado) e **`Concluir Pedido`**.
- **Testes, SW `v54` & Release HML:** nova suíte `src/test/pizza502DiscoveryAnd5StepWizard.test.tsx`; SW atualizado para `v54` (`ubt-v54-prod-20261210` / `/sw.js?v=20261210_v54`); publicado exclusivamente em `main` com tag `v1.39.3-fix-pix-502-discovery-price-range-and-5step-pizza-wizard`.




---

### v1.39.4 — Polimento Final UX do Fluxo de Pizzas (Vitrine, Filtro 4 Opções, 7 Chips + 2 Promoções Liga/Desliga, Sem Botão `½` no Step 1, Títulos Full-Width e Dock de Ação Ouro/Âmbar) + Promoção Dual-Env HML & Produção (`v1.39.4-pizza-ux-polish-and-dual-env-sync`)
- **Vitrine de Pizzas ([PizzasDiscoveryPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/PizzasDiscoveryPage.tsx)):**
  - Removida a pílula redundante `Meio a Meio` dos cards de lista e mapa;
  - Equiparado o peso visual de `Retirada no balcão` ao lado de `Entrega · Frete R$ XX,XX` (mesmo contraste esmeralda, borda e tipografia `font-bold`).
- **Barra Fixa Organizada em 3 Linhas no Step 1 ([PizzaCatalogPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/PizzaCatalogPage.tsx), [pizzasCatalog.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/lib/pizzasCatalog.ts)):**
  - **Linha 1:** Busca instantânea (`flex-1`) + botão dedicado **`Filtro`** abrindo popover com as 4 ordenações explícitas (`Listar: A–Z`, `Listar: Z–A`, `+ Baratas`, `+ Caras`), removendo os antigos chips inline de ordenação;
  - **Linha 2:** Exatamente 7 chips de sabores (`.no-scrollbar`, sem `"Todos"`) com comportamento **Liga/Desliga**: `Frango`, `Calabresa`, `Queijos`, `Bacon`, `Frutos do Mar`, `Vegetariana`, `Doces`;
  - **Linha 3:** Exatamente 2 promoções **Liga/Desliga** em `grid grid-cols-2 gap-2` abaixo dos chips de sabores (`🔥 Promoção 1` e `🔥 Promoção 2`, estado ativo em `bg-amber-400 text-zinc-950 font-extrabold`), cabendo 100% na tela sem scroll horizontal (seed HML da `Teste Pizzaria` ajustado movendo os 4 sabores da antiga `Promoção 3` para `Especiais`, mantendo todos os 26 sabores ativos).
- **Cards do Step 1 Limpos, Títulos Full-Width e Dock de Ação Ouro/Âmbar Sem Sobreposição:**
  - Removido completamente o botão circular `½` dos cards do Step 1 (mantendo apenas `+ Quero` / `- N +` e acordeão de ingredientes);
  - Títulos `w-full` em todos os 5 steps e no Carrinho, sem badges competindo na mesma linha (`Frete R$ XX,XX` movido para a sublinha da pizzaria no topo);
  - Arquitetura de container full-viewport sem sobreposição (`h-[calc(100dvh-64px)] flex flex-col overflow-hidden`): Bloco 1 fixo (`shrink-0`), Bloco 2 rolável exclusivo (`flex-1 min-h-0 overflow-y-auto`) e Bloco 3 **`Dock de Ação`** dedicado (`shrink-0 bg-zinc-950 border-t-2 border-amber-500/45`) com CTA principal em **Ouro/Âmbar (`bg-amber-400 text-zinc-950 font-extrabold`)** em todos os steps.
- **Testes, SW `v55` & Promoção Dual-Ambiente (`main` + `prod`):**
  - Nova suíte `src/test/pizzaUxPolishAndDualEnv.test.tsx` cobrindo todos os ajustes de UX e auditando que as migrations `20261209040000` e `20261210010000` são 100% DDL/RLS puras (zero seed de teste);
  - SW atualizado para **`v55`** (`ubt-v55-prod-20261210` / `/sw.js?v=20261210_v55`);
  - Fase A validada e publicada em `main` (`v1.39.4-pizza-ux-polish-and-dual-env-sync`); Fase B promovida via fast-forward `main → prod`, aplicando exclusivamente as 2 migrations DDL/RLS puras e reimplantando `payment-gateway` (`--no-verify-jwt`) em Produção (`bfqidoduceusbqlnrsol`) com zero dados fictícios/pedidos/NFS-e criados em Produção.




---

### v1.39.5 — Correções de Usabilidade da Tester Real (Pointer DnD com Ghost Animado, "Ordenar", Scroll-to-Top, Busca com Auto-Resgate "Caprese", Hero Economia Step 2/3, GPS Chamativo, Fim do "Localização/Distância indisponível", Fix Banner Pós-Pago e Simulador PIX Exclusivo HML) (`v1.39.5-pizza-usability-dnd-focus-gps-and-payment-banner-fix`)
- **Drag & Drop Real com Animação Fluida em Mobile/Emulador/Desktop ([PizzaStep3ReorderBoard.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/pizza/PizzaStep3ReorderBoard.tsx)):**
  - Substituído por Pointer Events unificados (`onPointerDown` + `setPointerCapture` + `onPointerMove` + `onPointerUp`, limiar `6px`), renderizando Card Ghost Flutuante animado (`fixed z-[9999] pointer-events-none`, borda e glow ouro/âmbar), origem semi-transparente tracejada, alvo sob o dedo/cursor detectado via `document.elementsFromPoint` acendendo em esmeralda (`ring-2 ring-emerald-400 scale-[1.03]`) com selo **`Solte para trocar`** e preview do delta de preço, preservando 100% do fallback em 2 toques.
- **Impossível Passar Batido na Economia Meia-a-Meia ([PizzaCatalogPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/PizzaCatalogPage.tsx), [PizzaStep3ReorderBoard.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/pizza/PizzaStep3ReorderBoard.tsx)):**
  - Dock do Step 2 antecipa `⚡ ECONOMIA DISPONÍVEL DE R$ XX,XX NO PRÓXIMO PASSO!` e altera o CTA para `Reorganizar e economizar R$ XX,XX`;
  - Topo do Step 3 exibe Hero Card em gradiente âmbar/esmeralda (`💰 Economize R$ XX,XX mantendo os mesmos sabores!`, `Atual → Reorganizado`, botão grande `Aplicar combinação mais barata (-R$ XX,XX)`) e dica visual curta com `⠿`.
- **Rótulo `"Ordenar"`, Scroll-to-Top & Busca com Foco Chamativo + Auto-Resgate ([PizzaCatalogPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/PizzaCatalogPage.tsx)):**
  - Botão renomeado de `"Filtro"` para **`"Ordenar"`**; scroll automático para o topo (`scrollContainerRef.scrollTo` + `window.scrollTo(0, 0)`) em toda troca de step;
  - Campo de busca com foco/estado ativo em anel ouro/âmbar + botão `Limpar ✕` visível, resgate automático ao clicar em chips/promoções limpando buscas como `"Caprese"` com aviso temporário, e empty state amigável (`Não encontramos "Caprese" neste cardápio` + botão `Limpar busca e ver todos os sabores`).
- **Botão GPS Chamativo & Fim do `"Distância/Localização indisponível"` ([PizzaCatalogPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/PizzaCatalogPage.tsx), [PizzaCartCheckoutModal.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/pizza/PizzaCartCheckoutModal.tsx), [GpsAddressNumberModal.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/shared/GpsAddressNumberModal.tsx), [PizzasDiscoveryPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/PizzasDiscoveryPage.tsx), [AdegasDiscoveryPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/AdegasDiscoveryPage.tsx), [pizzaCart.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/lib/pizzaCart.ts), [adegaCart.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/lib/adegaCart.ts)):**
  - Botão largura total **`📍 Usar meu GPS para preencher a rua exata`** (com subtexto explicativo) no Carrinho e no modal de endereço;
  - Removido `"Distância indisponível"` / `"Localização indisponível"` dos formatadores e cards de loja com endereço cadastrado, exibindo atalho clicável **`Ative o GPS para ver a distância`** no topo quando o GPS do cliente ainda não foi ativado.
- **Fix do Banner de Erro Pós-Pago & Simulador PIX Exclusivo de Homologação ([PizzaPedidoPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/PizzaPedidoPage.tsx), [AdegaPedidoPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/AdegaPedidoPage.tsx), [supabase/functions/payment-gateway/index.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/supabase/functions/payment-gateway/index.ts)):**
  - Erro anterior é limpo ao trocar aba, tentar novamente, confirmar pagamento ou avançar status, e o banner vermelho **jamais** é renderizado quando `payment_status === 'paid'`;
  - Nova action `simulate_hml_pizza_pix_approval` (e `adega`) em `payment-gateway` com **trava tripla fail-closed** (`NFSE_AMBIENTE === 'homologacao'` + `paymentEnvironment() === 'sandbox'`, JWT Super Admin e pedido elegível — retornando sempre **`HTTP 403 / forbidden_in_production`** em Produção) e botão discreto `⚡ Simular Pagamento PIX (Somente HML)` restrito a Super Admin em HML.
- **Testes, SW `v56` & Release Concomitante (Fase A HML → Fase B Produção):**
  - Nova suíte `src/test/pizzaUsabilityDndFocusGpsAndBannerFix.test.tsx`; SW atualizado para **`v56`** (`ubt-v56-prod-20261210` / `/sw.js?v=20261210_v56`); publicado em `main` + `prod` e `payment-gateway` reimplantado em HML e Produção.




---

### v1.39.6 — Fechamento Financeiro & Operacional de Delivery: Sync `/app/gerenciar` (Pizzas/Adegas + Fuso São Paulo), `/admin/financeiro` (8 Categorias sem Fallback "Geral", Filtro Limpo de Tentativas e KPIs Reais do Split), Blindagem da Cozinha para Pedidos Não Pagos e Entregador Vinculado em HML (`v1.39.6-finance-sync-breakdown-categories-gerenciar-and-kitchen-guard`)
- **Migration DDL Pura (`supabase/migrations/20261210020000_get_user_payment_history_include_pizza_adega.sql` — HML & PROD, zero seed):**
  - Atualizadas `public.get_user_payment_history()` e `public.admin_list_financial_transactions()` para incluir `public.pizza_pedidos` e `public.adega_pedidos` (com fallback seguro por `ps.provider_id`), mantendo 100% da assinatura de retorno e devolvendo pedidos pagos de Pizzas e Adegas tanto para o cliente (`tomador`) quanto para o estabelecimento (`prestador`).
- **Fix `/app/gerenciar` & `Entradas` do Estabelecimento ([PaymentHistoryService.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/services/PaymentHistoryService.ts), [dateFilter.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/utils/dateFilter.ts), [GerenciarPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/GerenciarPage.tsx), [EstabelecimentoGerenciarPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/estabelecimento/EstabelecimentoGerenciarPage.tsx)):**
  - `paymentToTransaction` formata explicitamente `Pizzas · Pedido #XXXX` e `Adegas · Pedido #XXXX` (além de `Arte & Cultura` e `Côco & Cia`);
  - `getSaoPauloDateKey` + `filterTransactions` (`dia` / `Hoje` / `groupByDay` / `formatTime`) passaram a respeitar estritamente o fuso **`America/Sao_Paulo`** (eliminando deslocamento UTC);
  - `GerenciarPage.tsx` complementa o histórico com fallback seguro em `pizza_pedidos`/`adega_pedidos` sem duplicar `paidServiceIds`; `EstabelecimentoGerenciarPage.tsx` passa a exibir o bloco **`Entradas (Pedidos Pagos)`** para `gestao`/`gerencia`.
- **Fix `/admin/financeiro` ([AdminFinanceiroPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/admin/AdminFinanceiroPage.tsx)):**
  - `mapServiceTypeToCategory()` mapeia todas as 8 categorias oficiais da UBT (`Pizzas`, `Adegas`, `Mototáxi`, `Carros`, `Diarista`, `Ambulante`, `Coco & Cia / Reciclagem` e `Arte & Cultura` marcada como `Isento 0%`), eliminando o fallback `"Geral"` e fazendo o `Breakdown Categorias` fechar **100%** do GMV confirmado;
  - Filtro de status padrão alterado para **`Confirmados (Padrão)`** (exibindo confirmados + estornados e ocultando tentativas PIX abandonadas e cartões recusados por padrão), com opções explícitas `Confirmados (Padrão)`, `Estornados`, `Pendentes`, `Tentativas Canceladas/Recusadas` (`Tentativa não concluída (PIX)` / `Cartão recusado`) e `Todos os Logs`;
  - Cards KPI atualizados para a regra real do split: **`UBT Líquido (7,5%)`** (subtítulo `Taxa UBT Total (10% · NFS-e)`), **`Fundo Prêmios (1%)`**, **`Entidades Sociais (0,5%)`** e **`Repassado Prestadores (90% + Frete)`**.
- **Blindagem da Fila da Cozinha & UX de Despacho ([EstabelecimentoHomePage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/estabelecimento/EstabelecimentoHomePage.tsx)):**
  - Badge explícito por pedido na aba `Fila`: **`✓ PAGO`** (esmeralda) vs **`⏳ AGUARDANDO PAGAMENTO`** (âmbar);
  - Pedidos não pagos têm `Iniciar Preparo`, `Despachar Entrega` / `Despachar para Entregador`, `Designar Entregador` e `Chamar Mototaxista UBT` desabilitados (além de guarda nos handlers); `Ganhos do dia` contabiliza apenas pedidos efetivamente pagos no fuso `America/Sao_Paulo`;
  - Ao despachar entrega paga, exibe toast claro (`Pedido #XXXX saiu para entrega — confirme o PIN de 4 dígitos na aba Entrega`), alterna automaticamente para a aba **`Entrega`** destacando o card, e oferece **`Despachar para Entregador (<Nome>)`** ao lado de **`Entrega Própria da Loja`** quando há entregadores vinculados online.
- **Seed de Entregador de Teste (EXCLUSIVO Homologação `xqujubbqcfqxkfczbidq`, zero dado em Produção):**
  - Conta `entregador.pizzas@ubt.com.br` (`Entregador Teste UBT`, UID `d71e6c49-2c26-4ac1-9c2c-c468743c6993`) vinculada à `Teste Pizzaria` (`estabelecimento_entregador_vinculos` `approved` + `is_online_shift = true` e `estabelecimento_memberships` `role = 'prestador'`), autenticada ao vivo em HML com acesso imediato à rota `/app/prestador/pizzas/online` e contador **`1 online`** na loja.
- **Testes, SW `v57` & Release Concomitante (Fase A HML → Fase B Produção):**
  - Nova suíte `src/test/financeSyncBreakdownGerenciarAndKitchenGuard.test.tsx`; SW atualizado para **`v57`** (`ubt-v57-prod-20261210` / `/sw.js?v=20261210_v57`); publicado em `main` + `prod` com a migration DDL pura aplicada em HML e Produção.




---

### v1.39.7 — Destrava de Coletor PF da Côco & Cia em `PRE_LAUNCH_MODE`, Polimento Operacional do Caminhão (Sem `alert()`, Multi-Materiais, Ocorrência/Recusa e GPS Destacado no Step 5) + Ativação/Vínculo de `José Coleta` em HML e Produção (`v1.39.7-coco-collector-prelaunch-bypass-truck-ux-and-jose-coleta-prod`)
- **Migration DDL Pura (`supabase/migrations/20261211010000_coco_field_collaborator_and_occurrence_rpc.sql` — HML & PROD, zero seed):**
  - Adicionada coluna `coco_pontos.motivo_ocorrencia text`;
  - Atualizada `public.is_coco_field_collaborator()` para reconhecer automaticamente vínculos ativos em `public.association_memberships` (`categoria = 'coleta_seletiva'`, `role IN ('prestador','colaborador','gerencia','gestao')`, `is_active = true`);
  - Criada RPC `SECURITY DEFINER` `public.registrar_ocorrencia_ponto_coco(p_ponto_id, p_motivo, p_caminhao_id)` gravando `status = 'recusado'`, `motivo_ocorrencia` e notificando o morador via `in_app_notifications`.
- **Bypass de Coletor PF em `PRE_LAUNCH_MODE = true` ([accessControl.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/lib/accessControl.ts), [Login.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/Login.tsx), [LgpdGuard.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/app/LgpdGuard.tsx), [GlobalBottomNav.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/app/GlobalBottomNav.tsx), [BottomNav.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/app/BottomNav.tsx), [BottomNavLight.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/prestador/BottomNavLight.tsx), [PrestadorHome.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/PrestadorHome.tsx)):**
  - Novos helpers `isCocoCollectorAccount(ctx)` e `isCocoCollectorOnlyAccount(ctx)` liberam login direto para `/app/prestador/coco/online` (sem cair em `/sou-fundador`), liberam `LgpdGuard` (incluindo fallback via `coco_colaboradores`) e exibem `BottomNavLight` para coletores da Côco & Cia, preservando o bloqueio estrito de PF comum em `/sou-fundador`.
- **Polimento Operacional da Côco & Cia ([CocoPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/CocoPage.tsx), [CocoOnlinePage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/CocoOnlinePage.tsx), [CocoCollectionWizardModal.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/coco/CocoCollectionWizardModal.tsx), [cocoMateriais.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/mocks/cocoMateriais.ts)):**
  - Removidos todos os 3 `alert()` nativos de `CocoPage.tsx`, substituídos por `toast.error` (Sonner) + banner inline Dark Gamer/Bet (`coco-wizard-error-banner`);
  - Novo helper `getMaterialsList(raw)` renderiza badges individuais coloridos para cada material em `CocoOnlinePage.tsx` (ex.: `"plastico, vidro"` → `♻️ Plástico` + `🫙 Vidro`, sem cair em fallback genérico);
  - Adicionado botão secundário **`Ocorrência / Não encontrado`** + modal Dark Gamer/Bet (`coco-occurrence-modal`, zero `window.confirm()`) com 3 motivos rápidos atualizando `coco_pontos.status = 'recusado'`;
  - Step 5 do `CocoCollectionWizardModal` atualizado com botão full-width **`📍 Usar meu GPS para preencher a rua exata`** conectado ao `GpsAddressNumberModal` (GPS + ViaCEP).
- **Ativação & Vínculo de `José Coleta` (`coco.coleta@ubt.com.br`) em Homologação e Produção:**
  - Conta regularizada (`status = 'active'`, `cadastro_completo = true`, consentimentos LGPD), vinculada à associação **Côco & Cia** (`coleta_seletiva:prestador`), `coco_colaboradores` (`aprovado` / `is_ativo = true`) e `coco_caminhoes.colaboradores_ids` em ambos os ambientes, com módulo fiscal NFS-e de Produção 100% preservado.
- **Testes, SW `v58` & Release Dual-Env:** nova suíte `src/test/cocoCollectorPrelaunchAndTruckUx.test.tsx`; SW atualizado para **`v58`** (`ubt-v58-prod-20261211` / `/sw.js?v=20261211_v58`); publicado em `main` e promovido fast-forward para `prod`.




---

### v1.39.8 — Agenda Inteligente Côco & Cia (Planilha Oficial `Controle: 07.2025`, Motor de Apelidos/Fuzzy + Desambiguação Geográfica dos Dois "Sumarés", Modalidades Porta a Porta / PEV / Ponto de Coleta / Quinzenal, UI Morador, Caminhão e Admin) (`v1.39.8-coco-smart-agenda-aliases-and-modalities`)
- **Migration Idempotente Oficial (`supabase/migrations/20261211020000_coco_agenda_modalities_aliases_and_official_schedule.sql` — HML & PROD):**
  - Evoluiu `public.coco_agenda_bairros` com `modalidade` (`porta_a_porta`, `pev`, `ponto_coleta`, `coleta_pontual`), `turno` (`manha`, `tarde`), `frequencia` (`semanal`, `quinzenal`), `apelidos text[]`, `referencia_geo`, `lat_ref`/`lng_ref`, `ordem_rota`, `ativo` (sincronizado via trigger com `is_active`) e `versao_controle = '07.2025'`;
  - Atualizou índice único para `(dia_semana, turno, bairro_nome, modalidade)` permitindo dois turnos no mesmo dia (`Perequê Açu`, `Itaguá`, `Estufa II`, `Centro`) e sincronizou todos os **57 registros oficiais** da planilha `Controle: 07.2025` (`37 porta_a_porta`, `5 pev`, `13 ponto_coleta`, `2 coleta_pontual`), removendo os antigos placeholders desatualizados;
  - Dry-run `BEGIN; ... ROLLBACK;` aprovado e aplicado em **Homologação** e **Produção** com 100% de preservação do módulo fiscal (`nfse_config_fiscal`, `nfse_emissoes = 0`).
- **Motor Inteligente Puro ([cocoAgendaMatcher.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/lib/cocoAgendaMatcher.ts)):**
  - `normalizeLocationText` + `normalizeCoreLocationText` + `matchCocoAgendaEntries`: match exato/apelido canônico, desambiguação geográfica automática por Haversine para homônimos (`Sumaré (ao lado Samambaia)` Terça 08:00 vs `Sumaré (ao lado Silop)` Sexta 13:00 — ou opção 1-toque quando sem GPS) e fuzzy Levenshtein `>= 0.78`, retornando todos os dias/turnos/modalidades consolidados (`Estufa 2` → Manhã + Tarde; `Toninhas` → Porta a Porta + Ponto de Coleta; `PEV Almada` → `quinzenal / 15x15 dias`).
- **Integração UI Morador, Caminhão & Admin:**
  - **Morador ([CocoPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/CocoPage.tsx), [CocoSmartBanner.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/notifications/CocoSmartBanner.tsx), [CocoCollectionWizardModal.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/coco/CocoCollectionWizardModal.tsx)):** badges de modalidade (`🟢 Porta a Porta`, `🟡 PEV`, `🟡 Ponto de Coleta`, `🔵 Coleta Pontual`), alerta **`⏱ Coleta a cada 15 dias`**, escolha em 1 toque para `Sumaré` sem GPS e bloco interativo de consulta da Agenda Oficial na aba `Informar` com busca ao vivo por apelido e filtros `Todos` / `Porta a Porta` / `PEVs & Pontos`;
  - **Caminhão ([CocoOnlinePage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/CocoOnlinePage.tsx)):** card **`Rota Oficial do Dia`** (no fuso `America/Sao_Paulo`) separando `☀️ Manhã (08:00)` e `🌤️ Tarde (13:00)` com badges coloridos por modalidade;
  - **Admin ([AdminCocoAgenda.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/admin/AdminCocoAgenda.tsx)):** CRUD completo de `modalidade`, `turno`, `frequencia`, `apelidos`, `referencia_geo` e `ordem_rota`, KPIs por modalidade, filtros por Dia e Modalidade, cabeçalhos clicáveis de ordenação e modal customizado de exclusão (zero `window.confirm()`).
- **Testes, SW `v59` & Release Concomitante (HML + PROD):** nova suíte `src/test/cocoSmartAgendaAliasesAndModalities.test.tsx`; SW atualizado para **`v59`** (`ubt-v59-prod-20261211` / `/sw.js?v=20261211_v59`); publicado em `main` e promovido fast-forward para `prod`.


---

### v1.39.9 — Fluxo Completo de Estorno na UI do Admin (`/admin/refunds` + `/admin/financeiro` Conectados à Edge Function `refund` + Cancelamento Automático NFS-e `e101101`) e Conferência Oficial da Agenda Côco & Cia (`v1.39.9-admin-refund-ui-and-coco-agenda-verify`)
- **Conferência Oficial da Agenda Côco & Cia (`Controle: 07.2025`):**
  - Consulta read-only ao vivo em `public.coco_agenda_bairros` confirmou fidelidade 100% à planilha `07.2025` (zero divergência no banco e nos fixtures de `src/test/cocoSmartAgendaAliasesAndModalities.test.tsx`): `PEV PVSul` (`Quinta-feira · 08:00 · pev`), `PEV Quilombo Itamambuca` (`Sexta-feira · 08:00 · pev`), `PEV Almada` (`Sexta-feira · 08:00 · pev · quinzenal`) e `Morro da Moças` (`Terça-feira · 13:00 · porta_a_porta`).
- **Modal Reutilizável de Confirmação de Estorno ([AdminRefundConfirmModal.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/admin/AdminRefundConfirmModal.tsx)):**
  - Padrão Dark Gamer/Bet com zero `window.confirm()` / `window.alert()`, exibindo `#ID do Pedido`, `Categoria` (mapa canônico das 8 verticais), `Meio`, `Valor Total`, `Data/Hora` e badge da **NFS-e autorizada vinculada** (`DPS #N`);
  - Bloco transparente listando os 3 efeitos automáticos (reembolso integral no Mercado Pago, reversão do split ledger + cancelamento do pedido, e cancelamento automático da NFS-e na SEFIN `e101101`);
  - Validação obrigatória de motivo com 4 sugestões clicáveis, envio `POST /functions/v1/refund` com `Authorization: Bearer <session.access_token>` e payload canônico (`payment_id`, `split_id`, `gateway_payment_id`, `service_type`, `service_id`, `reason`), e feedback detalhado de sucesso (ID do reembolso MP + status do evento `e101101`) ou erro JSON estruturado.
- **Evolução de `/admin/refunds` ([AdminRefundsPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/admin/AdminRefundsPage.tsx)) e `/admin/financeiro` ([AdminFinanceiroPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/admin/AdminFinanceiroPage.tsx)):**
  - `/admin/refunds` evoluída com 2 abas (**`Elegíveis para Estorno`** e **`Histórico de Estornos`** enriquecido com `financial_audit_logs` + `nfse_emissoes` + `refunds`), KPIs, busca, filtro pelas 8 categorias, ordenação clicável (`OrderBy`) nos títulos de colunas e recarga imediata após estorno (migrando o item automaticamente para o histórico);
  - `/admin/financeiro` recebeu atalho discreto **`Estornar`** na tabela de transações exclusivamente em pagamentos confirmados (oculto em estornados/pendentes/recusados), conectado ao mesmo `AdminRefundConfirmModal`.
- **Testes, SW `v60` & Release Concomitante (HML + PROD):** nova suíte `src/test/adminRefundUiAndFlow.test.tsx`; SW atualizado para **`v60`** (`ubt-v60-prod-20261213` / `/sw.js?v=20261213_v60`); publicado em `main` e promovido fast-forward para `prod` com preservação fiscal total (`ultimo_numero_dps = 0`, `nfse_emissoes = 0`).


---

### v1.39.10 — Fix do Erro 502 (`mp_refund_rejected / internal_error`) na Edge Function `refund` (Retry Idempotente + OAuth Seller + Contorno HML Fail-Closed) & Fix de Layout Mobile no `AdminRefundConfirmModal` (`v1.39.10-fix-refund-502-oauth-retry-and-mobile-modal`)
- **Diagnóstico & Hardening da Edge Function `refund` ([refundPolicy.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/supabase/functions/_shared/refundPolicy.ts) + [supabase/functions/refund/index.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/supabase/functions/refund/index.ts)):**
  - Causa raiz confirmada via `financial_audit_logs` no pagamento `1356955903` (`seller_oauth_split`, conta `ce27cdd4-2e3e-4972-ac9f-ee743eaf2c86`, ambiente `sandbox`): o token OAuth descriptografado do vendedor foi enviado corretamente, mas a API Mercado Pago Sandbox devolveu `HTTP 500 {"message": "internal_error"}` sem retry nem tradução;
  - Adicionado lookup de credencial OAuth por `marketplace_account_id` com fallback por `provider_id` em `marketplace_accounts` (reservando token da plataforma apenas para `platform_fallback`), **retry idempotente** (`maxAttempts = 2`, backoff `550 ms`, `X-Idempotency-Key` determinístico), logs estruturados sem exposição de tokens (`mp_http_status`, `mp_error_body`, `token_route`, `gateway_payment_id`) e mensagens de erro traduzidas em PT-BR (`mp_http_status`, `retryable`);
  - Adicionada trava fail-closed tripla (+ validação prévia de `5xx/internal_error`) para o flag opcional `allow_hml_sandbox_mp_bypass: true`: liberado exclusivamente com `NFSE_AMBIENTE === 'homologacao'`, `MP_ENVIRONMENT === 'sandbox'` + token `TEST-...`, JWT autenticado de Super Admin e falha `5xx/internal_error` prévia do MP Sandbox (qualquer envio fora dessas condições ou em Produção retorna imediatamente `HTTP 403 / forbidden_in_production`). Quando acionado em HML, grava `mp_refund_status = 'sandbox_simulated_after_mp_5xx'` e executa toda a cadeia real (`reverse_split_ledger_for_payment`, cancelamento do pedido e `nfse-cancelar` `e101101`).
- **Fix de Layout Mobile & Contorno HML em [AdminRefundConfirmModal.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/admin/AdminRefundConfirmModal.tsx):**
  - Reestruturado o overlay (`z-[2000] p-3 sm:p-4 overflow-y-auto`) e card (`max-w-lg max-h-[90dvh] flex flex-col overflow-hidden`) com cabeçalho fixo (`shrink-0`), corpo rolável (`flex-1 min-h-0 overflow-y-auto`) e rodapé fixo (`shrink-0 border-t`), eliminando cortes no topo e rodapé em viewports mobile (`360px`–`393×852`);
  - Adicionado botão secundário discreto **`Forçar estorno HML (contornar 5xx do MP Sandbox e testar ledger + NFS-e e101101)`** renderizado exclusivamente em runtime de Homologação + Super Admin após erro `5xx` do MP (nunca renderizado em Produção).
- **Testes, SW `v61` & Deploy Concomitante (HML + PROD):** suíte `src/test/adminRefundUiAndFlow.test.tsx` expandida para 7 testes; SW atualizado para **`v61`** (`ubt-v61-prod-20261213` / `/sw.js?v=20261213_v61`); Edge Function `refund` (`--no-verify-jwt`) reimplantada em Homologação e Produção com preservação fiscal intacta (`ultimo_numero_dps = 0`, `nfse_emissoes = 0`).


---

### v1.40.0 — Abertura Geral para Toda Ubatuba: Abas `"Comprar"` / `"Vender"`, Eliminação da Wishlist com Roteamento Direto (Clientes / Estabelecimentos / Associações), Funil de 3 Steps (`Onboard` → `Chave-Pix` → `Vínculo MP`) sem Step de Bairros/Praias, `OrderBy` Universal no Admin e Auto-Scroll de Erro no Modal de Estorno (`v1.40.0-open-launch-comprar-vender-3step-funnel-no-wishlist-and-admin-orderby`)
- **Abas Principais `"Comprar"` / `"Vender"` ([AppHome.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/AppHome.tsx), [PrestadorHome.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/PrestadorHome.tsx), [ProviderActivationGate.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/ProviderActivationGate.tsx), [ConfigServicosPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/ConfigServicosPage.tsx)):**
  - Rótulos de alternância de modo principal atualizados na camada de UX (`Tomador` → **`Comprar`**, `Prestador` → **`Vender`**), preservando 100% dos nomes internos de banco, RLS e rotas (`/app/prestador/...`, `tomador_id`, `provider_id`).
- **Abertura Geral & Eliminação da Wishlist ([verticalFlags.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/config/verticalFlags.ts), [CadastroForm.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/CadastroForm.tsx), [AdminLayout.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/layouts/AdminLayout.tsx), [App.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/App.tsx)):**
  - `PRE_LAUNCH_MODE = false`: qualquer usuário CPF entra imediatamente ativo em `/app/home` (rotas legadas `/sou-fundador`, `/wishlist`, `/waitlist` redirecionam para `/app/home`; `/admin/waitlist` e `/admin/wishlist` redirecionam para `/admin/clientes`);
  - Removido o item **`Fila de Espera` / Wishlist** da sidebar do Admin (`Operações & Cadastro`) e eliminada a passagem obrigatória por `public.waitlist` no cadastro: CPF grava direto em **Clientes** (`usuarios`), CNPJ Estabelecimento em **Estabelecimentos** (`estabelecimentos` + `usuarios`), e Associação/ONG em **Associações** (`usuarios` PJ `associacao` → `/admin/entidades`).
- **Funil de 3 Steps (`Onboard` → `Chave-Pix` → `Vínculo MP`) + Remoção do Step Bairros/Praias (`supabase/migrations/20261213010000_open_launch_3step_funnel_columns_and_backfill.sql`):**
  - Migration DDL pura + backfill seguro (`onboard_completed_at`, `welcome_modal_seen_at`, `pix_key_completed_at`, `mp_linked_at`), triggers automáticos de sincronização, RPC `mark_my_welcome_modal_seen()` e `get_my_activation_status()` atualizada (incluindo detecção de 1ª comissão de apadrinhamento via `split_ledger_entries`);
  - Removido completamente o step `"Localização — Bairros e Praias"` de `ActivationNextStepCard`, `ProviderActivationGate` e `AtualizacaoCadastral`;
  - Criados os 3 modais Dark Gamer/Bet mobile-first: [UserWelcomeOnboardModal.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/funnel/UserWelcomeOnboardModal.tsx) (Step 1 pós-cadastro), [UserPixKeyStepModal.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/funnel/UserPixKeyStepModal.tsx) (Step 2 disparado por 1ª comissão de apadrinhamento ou tentativa de cadastro em categoria na aba `Vender`) e [UserMpLinkStepModal.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/funnel/UserMpLinkStepModal.tsx) (Step 3 disparado ao tentar vender após concluir `Chave-Pix`);
  - Página **Clientes** ([AdminClientesPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/admin/AdminClientesPage.tsx)) agora exibe KPIs do funil, filtro por etapa e os 3 badges (`Onboard`, `Chave-Pix`, `Vínculo MP`) em cada linha.
- **`OrderBy` Universal no Admin & Micro-Polimento ([useTableSort.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/hooks/useTableSort.ts), [SortableTableHeader.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/admin/SortableTableHeader.tsx), [AdminRefundConfirmModal.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/admin/AdminRefundConfirmModal.tsx)):**
  - `OrderBy` clicável nos cabeçalhos de 20 telas de listagem do Admin (Clientes, Estabelecimentos, Associações, Financeiro, Transações, Saques, Fechamento, Estornos, NFS-e, Logs Financeiros, KYCs Pendentes, Disputas, Cancelamentos, Auditoria, Antifraude, Operações, Agenda Côco, Frota Côco, Produtos Pizzas e Produtos Adegas);
  - Adicionado auto-scroll suave (`scrollIntoView`) no banner de erro/botão de contorno HML de `AdminRefundConfirmModal`.
- **Testes, SW `v62` & Release Concomitante (HML + PROD):** nova suíte `src/test/openLaunchComprarVenderFunnelAndAdminOrderBy.test.tsx`; SW atualizado para **`v62`** (`ubt-v62-prod-20261213` / `/sw.js?v=20261213_v62`); publicado em `main` e promovido fast-forward para `prod` com preservação fiscal total (`ultimo_numero_dps = 0`, `nfse_emissoes = 0`).

---

### v1.40.1 — Modal de Instruções do Pedido de Pizza (6 Passos, Auto-Abertura `< 5` Pedidos e Botão Fixo `"Instruções"`) (`v1.40.1-pizza-instructions-onboarding-modal`)
- **Componente & Regra Pura ([PizzaInstructionsModal.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/pizza/PizzaInstructionsModal.tsx), [pizzaInstructionsPolicy.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/lib/pizzaInstructionsPolicy.ts), [usePizzaInstructionsModal.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/hooks/usePizzaInstructionsModal.ts)):**
  - Modal Dark Gamer/Bet mobile-first (`max-h-[90dvh] flex flex-col overflow-hidden`, cabeçalho e rodapé fixos + corpo rolável, zero `window.alert`/`window.confirm`) com título **`Como pedir sua pizza na UBT`**, subtítulo **`Em 6 passos rápidos, do sabor até a entrega`**, lista numerada `1` a `6` de alto contraste e CTA ouro/âmbar **`Entendi, vamos lá!`**;
  - Consulta contagem real de pedidos válidos em `public.pizza_pedidos` (`tomador_id = currentUser.uid`, `status != 'cancelled'`, `count: 'exact', head: true`): abre automaticamente 1 vez por sessão (`sessionStorage` `ubt_pizza_instructions_seen_session_v1:${userId || 'anon'}`) quando `orderCount < 5` e não abre automaticamente para `orderCount >= 5`.
- **Integração & Botão `"Instruções"` ([PizzasDiscoveryPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/PizzasDiscoveryPage.tsx), [PizzaCatalogPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/PizzaCatalogPage.tsx)):**
  - Conectado tanto em `/app/pizzas` quanto em `/app/pizzas/:prestadorId` compartilhando a mesma flag de sessão (evitando abertura duplicada na mesma jornada);
  - Botão explícito **`Instruções`** (`data-testid="pizza-instructions-btn"`) sempre visível no cabeçalho da Vitrine e do Wizard de Pizzas para reabertura manual a qualquer momento.
- **Testes, SW `v63` & Release Concomitante (HML + PROD):** nova suíte `src/test/pizzaInstructionsModal.test.tsx` (`5/5` PASS); SW atualizado para **`v63`** (`ubt-v63-prod-20261213` / `/sw.js?v=20261213_v63`); publicado em `main` e promovido fast-forward para `prod` com preservação fiscal total (`ultimo_numero_dps = 0`, `nfse_emissoes = 0`).

---

### v1.41.0 — Upgrade Completo do Módulo Adegas no Padrão UX Pizzas (Vitrine, Catálogo 3-Blocos, Temperatura `Gelada`/`Natural`, `localStorage` por Adega, `reverseGeocode`, Simulador PIX HML, Blindagem da Loja & Seed `Teste Adega` Exclusivo HML) (`v1.41.0-adegas-pizza-grade-ux-temperature-promos-and-hml-seed`)
- **Migration DDL Pura (`supabase/migrations/20261213020000_adegas_ratings_promos_temperature_and_notes.sql`, HML + PROD, zero seed de loja/usuário):**
  - `prestador_adega`: `tempo_medio_preparo_min` (default `25`), `avaliacao_media`, `total_avaliacoes`;
  - `adega_catalogo_itens`: `suporta_temperatura`, `is_combo` (+ backfill automático `suporta_temperatura = true` para `bebidas_alcoolicas` e `bebidas_nao_alcoolicas`);
  - `prestador_adega_cardapio_config`: `em_promocao`, `preco_promocional`, `is_combo`, `oferece_temperatura`;
  - `adega_pedidos`: `observacoes`; `adega_pedido_itens`: `temperatura` (`CHECK ('gelada', 'natural')`).
- **Vitrine ([AdegasDiscoveryPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/AdegasDiscoveryPage.tsx)):** faixa dinâmica de preços efetivos (`Itens: de R$ X a R$ Y`), estrelas `★ 4,9 (18)` / `★ Novo`, `~25 min`, badges `Entrega` e `Retirada no balcão` com mesmo peso esmeralda, `.no-scrollbar` e botão clicável `Ative o GPS para ver a distância`.
- **Catálogo 3-Blocos ([AdegaCatalogPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/AdegaCatalogPage.tsx)):** Dock de Ação dedicado ouro/âmbar sem flutuar sobre cards, barra fixa de 3 linhas (busca com foco chamativo + `Limpar` + auto-resgate + popover `Ordenar` `A–Z`/`Z–A`/`+ Baratos`/`+ Caras`; chips de seção liga/desliga sem `"Todos"`; 2 botões `🔥 Promoções` e `🧊 Combos` abaixo dos chips), preço original riscado + promocional, selo `+18` e seletor `❄️ Gelada` / `🌡️ Natural` gerando linhas distintas no carrinho.
- **Carrinho, Pedido & Loja ([adegaCart.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/lib/adegaCart.ts), [AdegaCarrinhoPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/AdegaCarrinhoPage.tsx), [AdegaPedidoPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/AdegaPedidoPage.tsx), [PrestadorAdegaOnlinePage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/PrestadorAdegaOnlinePage.tsx), [PrestadorAdegaCardapioPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/PrestadorAdegaCardapioPage.tsx), [EstabelecimentoHomePage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/estabelecimento/EstabelecimentoHomePage.tsx)):**
  - Persistência isolada em `localStorage` por adega (`ubt_adega_cart_v2:<id>`), `reverseGeocode` real no botão GPS, campo `observacoes`, compliance `+18` preservado, suporte a `?pay=pix|card`, simulador `⚡ Simular Pagamento PIX (Somente HML)` restrito a HML + Super Admin, blindagem de pedidos não pagos no painel standalone da loja e toggles de Promoção/Combo/Temperatura na gestão de cardápio.
- **Seed Exclusivo HML (`Teste Adega` — `estabelecimento.adegas@ubt.com.br`, fora da migration):** 28 itens ativos nas 5 seções (7 promoções, 4 combos, 16 bebidas com Gelada/Natural), OAuth Mercado Pago Sandbox `CONNECTED` e entregador online vinculado.
- **Testes, SW `v64` & Release Concomitante (HML + PROD):** nova suíte `src/test/adegasPizzaGradeUxAndTemperature.test.tsx` (`6/6` PASS); SW **`v64`** (`ubt-v64-prod-20261213` / `/sw.js?v=20261213_v64`); promovido `main → prod` com aplicação exclusivamente da migration DDL pura em Produção e integridade fiscal preservada (`ultimo_numero_dps = 0`, `nfse_emissoes = 0`, zero `Teste Adega` em PROD).


---

### v1.42.0 — Diaristas: Fix P0 PIX do Cliente, PIN de 4 Dígitos no Check-in, NFS-e Automática, Estorno Coordenado, Upgrade UX/Admin & Seed `Diarista Teste` Exclusivo HML (`v1.42.0-diaristas-pin-nfse-refund-ux-and-hml-seed`)
- **Migration DDL Pura (`supabase/migrations/20261213030000_diaristas_pin_nfse_and_refund_support.sql`, HML + PROD, ZERO seed):**
  - Adiciona em `public.diarista_agendamentos`: `checkin_pin` (4 dígitos `^[0-9]{4}$`), `pin_verified_at`, `pin_attempts`, `taxa_ubt_pct_aplicada`, `taxa_ubt_valor`, `nfse_emissao_id`, `nfse_dispatch_status` e `refunded_at`; atualiza `status CHECK` para incluir `'refunded'` e `'cancelled'`;
  - Trigger `trg_diarista_agendamentos_assign_checkin_pin` + `create_diarista_agendamento` geram `checkin_pin` automaticamente;
  - `checkin_diarista_agendamento(p_agendamento_id, p_pin)` exige e valida os 4 dígitos **exclusivamente no check-in** (`confirmed → in_progress`), incrementa `pin_attempts`, grava `pin_verified_at` e omite `checkin_pin` do payload de retorno (`to_jsonb(v_ag) - 'checkin_pin'`); `checkout_diarista_agendamento` permanece sem PIN (`in_progress → completed`).
- **4 Edge Functions Reimplantadas em HML & PROD (`--no-verify-jwt`):**
  - `payment-gateway`: **Fix P0** liberando tanto o Tomador quanto a Diarista atribuída em `create_diarista_pix_charge` (eliminando `403 provider_not_assigned` para o cliente), persistência/reúso de `pix_copy_paste` + `taxa_ubt_pct_aplicada`/`taxa_ubt_valor` sobre `valor_total` completo (`valor_base + taxa_produtos`), e `simulate_hml_diarista_pix_approval` com trava tripla fail-closed (`403 forbidden_in_production` fora de HML/Sandbox + Super Admin);
  - `nfse-order-dispatch`: suporte completo a `diarista` / `diaristas` (`idempotency_key = 'diarista_pedido:<id>'`, base fiscal exclusiva `taxa_ubt_valor`, disparo não-bloqueante ao confirmar pagamento);
  - `payment-webhook` e `refund`: sincronização completa de `diarista_agendamentos` (aprovação + disparo NFS-e; estorno/reembolso com `status = 'refunded'`, `refunded_at` e cancelamento automático `e101101` da NFS-e + suporte integral no `/admin/refunds` com badge `DPS #N`).
- **Upgrade UX Mobile-First & Admin ([DiaristasBuscaPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/DiaristasBuscaPage.tsx), [DiaristaAgendarPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/DiaristaAgendarPage.tsx), [DiaristaAgendamentoPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/DiaristaAgendamentoPage.tsx), [DiaristaGerenciarPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/DiaristaGerenciarPage.tsx), [DiaristaAgendaPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/DiaristaAgendaPage.tsx), [AdminDiaristasMateriaisPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/admin/AdminDiaristasMateriaisPage.tsx), [AdminDiaristasDashboardPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/admin/AdminDiaristasDashboardPage.tsx), [AdminDiaristasAssociacaoPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/admin/AdminDiaristasAssociacaoPage.tsx)):**
  - Vitrine com busca em foco esmeralda + auto-resgate, popover `Ordenar`, chips liga/desliga sem `"Todas"`, botão GPS e `.no-scrollbar`; `GpsAddressNumberModal` conectado ao `reverseGeocode` real;
  - `checkin_pin` exibido exclusivamente ao cliente em `status = 'confirmed'` e nunca selecionado/exibido nas telas da diarista; `DiaristaGerenciarPage` protegida por `ProviderActivationGate`, com input numérico de 4 dígitos para check-in e `extractEdgeFunctionErrorMessage`;
  - Removido `window.confirm()` de `AdminDiaristasMateriaisPage` (substituído por modal dark), adicionado `useTableSort`/`SortableTableHeader` + `.no-scrollbar` nas 3 telas Admin de Diaristas e removido arquivo morto `AdminDiaristasPage.tsx`.
- **Seed Exclusivo HML (`diarista.teste@ubt.com.br`, fora da migration):** conta aprovada, online, `has_pix = true`, OAuth MP Sandbox `CONNECTED`, tabela de preços preenchida e limpeza dos 2 UUIDs mock órfãos exclusivamente em Homologação (`0` em Produção).
- **Testes, SW `v65` & Release Concomitante (HML + PROD):** nova suíte `src/test/diaristasV142PinNfseRefundAndUx.test.tsx`; SW **`v65`** (`ubt-v65-prod-20261213` / `/sw.js?v=20261213_v65`); promovido `main → prod` com integridade fiscal preservada (`ultimo_numero_dps = 0`, `nfse_emissoes = 0`, `0` `diarista.teste@ubt.com.br` em Produção).

---

### v1.43.0 — Cadastro Guiado de Cardápio (Wizard 3-Steps + Live Preview + Anti-Duplicidade de Subgrupos/Marcas + Duplicar Item) e Sincronização Real de Bordas & Bebidas em Pizzarias (`v1.43.0-guided-menu-wizard-taxonomy-live-preview-and-pizza-borders-sync`)
- **Migration DDL Pura (`supabase/migrations/20261213040000_estab_members_catalog_items_rls_and_bordas_bebidas_sync.sql`, HML + PROD, ZERO seed):**
  - Amplia políticas RLS de `public.adega_catalogo_itens` e `public.pizza_catalogo_itens` para autorizar operadores de estabelecimento (`is_establishment_operator_for_owner`) em itens próprios da loja, e garante de forma idempotente as políticas de gestão de `public.prestador_pizza_bordas` e `public.prestador_pizza_bebidas` (além de `NOTIFY pgrst, 'reload schema'`).
- **Normalizador Anti-Duplicidade & Taxonomia ([catalogTaxonomy.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/lib/catalogTaxonomy.ts), [pizzasCatalog.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/lib/pizzasCatalog.ts)):**
  - Resolução canônica case/accent/whitespace-insensitive para `tipo_produto` e `marca` de Adegas (evitando duplicidade como `"cerveja"` vs `"Cerveja"` ou `"HÉINEKEN"` vs `"Heineken"`), extratores em cascata (`Seção → Subgrupo → Marca`), agrupamento por subgrupo com contadores, inferência de vitrine de Pizzas e tags clicáveis de ingredientes;
  - Removido **`Promoção 3`** de `PIZZA_GRUPOS_CARDAPIO` (mantendo apenas **`Promoção 1`** e **`Promoção 2`** alinhados à vitrine do cliente).
- **Wizards Guiados 3-Steps Mobile-First com Breadcrumb e Live Preview ([AdegaMenuWizardModal.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/menu/AdegaMenuWizardModal.tsx), [PizzaMenuWizardModal.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/menu/PizzaMenuWizardModal.tsx)):**
  - Layout `max-h-[90dvh] flex flex-col overflow-hidden` (cabeçalho + stepper + breadcrumb fixos, corpo rolável, rodapé fixo, `.no-scrollbar`, zero `window.alert()`/`window.confirm()`) com card de **Pré-visualização ao Vivo** mostrando exatamente como o cliente final verá o item na vitrine;
  - **Adegas Admin & Loja ([AdminAdegasProdutosPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/admin/AdminAdegasProdutosPage.tsx), [PrestadorAdegaCardapioPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/PrestadorAdegaCardapioPage.tsx)):** Admin agora expõe `suporta_temperatura`, `is_combo` e `ordem`; Loja agora permite definir `+18`, `❄️ Gelada/Natural`, `🧊 Combo`, `🔥 Promoção` (`preco_promocional`) e editar `tipo_produto` em itens próprios; filtros em cascata (`Seção → Subgrupo → Marca`), visão agrupada colapsável por subgrupo com contagem e botão **`Duplicar item`**;
  - **Pizzas Admin & Loja ([AdminPizzasProdutosPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/admin/AdminPizzasProdutosPage.tsx), [PrestadorPizzaCardapioPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/PrestadorPizzaCardapioPage.tsx)):** Passo 1 (`🍕 Sabor` / `🧀 Borda` / `🥤 Bebida` + aba da vitrine), Passo 2 (tags clicáveis de ingredientes), Passo 3 (grade de 4 tamanhos + Live Preview) e botão **`Duplicar item`**; corrigido bug de criação de sabor próprio na loja para persistir imediatamente `grupo_cardapio`, `em_promocao`, `promo_badge` e `precos_tamanhos`; abas **Bordas** e **Bebidas** agora gerenciam diretamente `public.prestador_pizza_bordas` e `public.prestador_pizza_bebidas` com botão 1-clique **`Importar padrão UBT`** quando vazias e respeito integral a RBAC (`full`, `stock_only`, `read_only`).
- **Step 4 (Bordas) sem Fallback Genérico ([PizzaCatalogPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/PizzaCatalogPage.tsx), [PizzaStep4And5BordasBebidas.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/pizza/PizzaStep4And5BordasBebidas.tsx)):**
  - Quando a pizzaria possuir `0` bordas recheadas ativas em `prestador_pizza_bordas`, **não** injeta bordas genéricas de catálogo — exibe **`Sem borda recheada`** pré-selecionada e travada (`disabled`) com aviso claro (*"Esta pizzaria trabalha sem borda recheada no momento"*), mantendo **Avançar para Bebidas** liberado.
- **Testes, SW `v66` & Release Concomitante (HML + PROD):** nova suíte `src/test/guidedMenuWizardTaxonomyAndPizzaBordersSync.test.tsx`; SW **`v66`** (`ubt-v66-prod-20261213` / `/sw.js?v=20261213_v66`); promovido `main → prod` com aplicação exclusivamente da migration DDL pura em Produção e integridade fiscal preservada (`ultimo_numero_dps = 0`, `nfse_emissoes = 0`).

---

### v1.44.0 — Faxina do UBT Admin, Painel Executivo 5 Segundos, Alinhamento Oficial do Split, Paridade UI/OrderBy/Modais e Saneamento Cirúrgico em Produção (`v1.44.0-admin-cleanup-executive-dashboard-parity-and-prod-hygiene`)
- **Faxina de Arquivos Mortos, Sidebar & Redirecionamentos ([App.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/App.tsx), [AdminLayout.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/layouts/AdminLayout.tsx), [accessControl.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/lib/accessControl.ts)):**
  - Removidos 6 arquivos mortos/órfãos: `AdminWaitlistPage.tsx`, `AdminAprovacoesPage.tsx`, `AdminSorteioTrabPage.tsx`, `AdminSorteioConsPage.tsx`, `AssociationMpStatusBanner.tsx` e `PermissionGate.tsx`;
  - Ocultados da sidebar e redirecionados com segurança: `/admin/arbitragem` → `/admin/disputes`, `/admin/payouts` e `/admin/sorteio/*` → `/admin/financeiro/fechamento`, `/app/admin/aprovacoes` → `/admin/kyc-pendentes` e `/admin/conteudo` → `/admin/mensageria` (`marketing` roteado diretamente para `/admin/mensageria`).
- **Alinhamento Oficial do Split ([AdminSplitPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/admin/AdminSplitPage.tsx)):**
  - Eliminada completamente a dependência da tabela legada `split_config` e de `localStorage` (`ubt_split_config`); agora lê e atualiza exclusivamente `public.platform_financial_settings` via RPC auditada `admin_update_financial_settings` (100% alinhado a `payment-gateway` e `/admin/financeiro/fechamento`).
- **Painel Executivo 5 Segundos & Monitor Realtime ([AdminDashboardPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/admin/AdminDashboardPage.tsx), [AdminOperacoesPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/admin/AdminOperacoesPage.tsx)):**
  - `/admin` ganha badge explícito `PRODUÇÃO` / `HOMOLOGAÇÃO`, card **Prontidão Fiscal · NFS-e Nacional** (`aliquota_simples_nacional`, `ultimo_numero_dps`, emissões/erros do dia, sentinela XSD), card **Funil 3-Steps** (`Onboard → Chave-Pix → Vínculo MP`), **Operação Hoje nas 8 Verticais Ativas** (incluindo Pizzas, Adegas e Arte & Cultura + link corrigido de Ambulantes), taxa dinâmica real sem `4%` hardcoded, barra de **Atalhos Rápidos** e remoção da função morta `setKyc`;
  - `/admin/operacoes` agora monitora `pizza_pedidos` e `adega_pedidos` em tempo real com cards dedicados e feed ao vivo.
- **Paridade Técnica & Higiene UI no Admin:**
  - Eliminados os **3 últimos `window.confirm()`** de toda a árvore Admin ([AdminCocoFrota.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/admin/AdminCocoFrota.tsx) × 2 e [AdminCocoManuais.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/admin/AdminCocoManuais.tsx) × 1), substituídos por modais Dark Gamer/Bet;
  - `.no-scrollbar` aplicado em todos os wrappers `overflow-x-auto` do Admin, `useTableSort`/`SortableTableHeader` adicionados em `AdminAmbulantesProdutosPage`, `AdminAmbulantesAssociacaoPage`, `AdminCarrosDashboardPage`, `AdminCarrosAssociacaoPage`, `AdminMototaxiAssociacaoPage`, `AdminMensageriaPage` e `AdminAnalyticsPage`, modais principais padronizados em `max-h-[90dvh] flex flex-col overflow-hidden`, e copy operacional alinhada a `Comprar`/`Vender` preservando obrigatoriamente `"Tomador"` em `AdminNfseNacionalPage.tsx`.
- **Saneamento Cirúrgico em Produção (`bfqidoduceusbqlnrsol`, fora da migration, não-destrutivo):**
  - Desativados exclusivamente `Teste Pizzaria` (`estabelecimentos.status = 'inactive'`, `prestador_pizza` `online = false`, `kyc_status = 'suspended'`), `TESTE Adega` (`estabelecimentos.status = 'inactive'`) e `prestador_pizza.online = false` de `fepasantander@gmail.com`, preservando 100% intactos `Jose Coleta` / `Côco & Cia` / `Caminhão Côco & Cia 01` e `nfse_config_fiscal` (`ambiente = 'producao'`, `ultimo_numero_dps = 0`, `nfse_emissoes = 0`).
- **Testes, SW `v67` & Release Concomitante (HML + PROD):** nova suíte `src/test/adminCleanupExecutiveDashboardAndParity.test.tsx`; SW **`v67`** (`ubt-v67-prod-20261213` / `/sw.js?v=20261213_v67`); promovido `main → prod` via fast-forward.

---

### v1.44.1 — Alinhamento de Copy: `"Seu link UBT"` + Explicação Clara de Ganhos sobre Compra e/ou Venda (`v1.44.1-seu-link-ubt-copy-alignment`)
- **Padronização Completa na Camada de UI (ZERO Migration SQL / chaves técnicas 100% preservadas):**
  - Substituídas todas as ocorrências visíveis de `"Link de apadrinhamento"`, `"Link de indicação"` e variantes em `src/pages/**` e `src/components/**` por **`Seu link UBT`** (e **`Link UBT`** em telas administrativas de terceiros, além de **`Copiar seu link UBT`** / **`Compartilhar seu link UBT`** nos CTAs);
  - Adicionada a explicação oficial clara em [ConfigPerfilPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/ConfigPerfilPage.tsx), [IndicacaoPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/IndicacaoPage.tsx), [SouFundadorPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/SouFundadorPage.tsx), [AtualizacaoCadastral.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/AtualizacaoCadastral.tsx), [CadastroForm.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/CadastroForm.tsx), [WelcomeFundadorModal.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/WelcomeFundadorModal.tsx) e [JaSouFundadorModal.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/JaSouFundadorModal.tsx): *"É o seu link pessoal na UBT: quem entrar por ele garante a você uma parte do valor de compra e/ou venda de produtos e serviços dentro da plataforma."*;
  - Alinhados [UserPixKeyStepModal.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/funnel/UserPixKeyStepModal.tsx), [GerenciarPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/GerenciarPage.tsx), [VanitySlugRedirectPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/VanitySlugRedirectPage.tsx), [ActivationNextStepCard.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/ActivationNextStepCard.tsx), [PixKeyQuickModal.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/PixKeyQuickModal.tsx), [MercadoPagoConnectModal.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/MercadoPagoConnectModal.tsx), [MercadoPagoOnboardingCard.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/finance/MercadoPagoOnboardingCard.tsx), [PixContingencyBanner.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/finance/PixContingencyBanner.tsx), [EstablishmentMarketingTab.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/admin/EstablishmentMarketingTab.tsx), [establishmentMarketingPdf.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/lib/establishmentMarketingPdf.ts) e telas Admin (`AdminClienteDetailPage`, `AdminEntidadeDetailPage`, `AdminCocoCaptacao`, `AdminEstabelecimentosPage`, `AdminPixQuickEditor`, `AdminClienteActionsModals`), além de mensagens prontas de WhatsApp mais naturais e convidativas.
- **Testes, SW `v68` & Release Concomitante (HML + PROD):** nova suíte `src/test/seuLinkUbtCopyAlignment.test.tsx`; SW **`v68`** (`ubt-v68-prod-20261213` / `/sw.js?v=20261213_v68`); promovido `main → prod` via fast-forward preservando 100% da integridade fiscal em Produção (`ultimo_numero_dps = 0`, `nfse_emissoes = 0`).


---

### v1.44.2 — Splash Circular Branco Puro com Brilho Animado, Layout do ID em `/app/config/perfil` e Specs Definitivos de Comunicação Sem Data no Nome (`v1.44.2-splash-logo-shine-profile-id-layout-and-comms-specs`)
- **Splash & Ícones PWA Limpos + Brilho Diagonal GPU ([UbtSplashLogo.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/app/UbtSplashLogo.tsx), [index.css](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/index.css), [index.html](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/index.html), [manifest.json](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/public/manifest.json), [vite.config.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/vite.config.ts)):**
  - Regenerados `public/favicon.png` (512×512), `public/pwa-512x512.png` (512×512), `public/pwa-192x192.png` (192×192) e `public/apple-touch-icon.png` (180×180) com fundo **branco puro (`#FFFFFF`)**, **zero xadrez/quadriculado** e logotipo `UBT` reduzido em `60%` com respiro confortável dentro da zona segura circular maskable (redução de ~1.7 MB para ~47 KB); extraído também `public/ubt-logo-mark.png` transparente limpo;
  - Criado componente reutilizável **`UbtSplashLogo`** / **`UbtSplashScreen`** montado no boot HTML (`index.html`), loader PWA (`Index.tsx`), `LgpdGuard.tsx` e `AdminRoute.tsx`, exibindo círculo `#FFFFFF` sobre `#0B1B3E`, logo centralizado em `64%` e brilho diagonal contínuo (`@keyframes ubt-logo-shine` / `ubt-boot-shine`, 2.8s GPU-accelerated, respeitando `prefers-reduced-motion`) mascarado estritamente sobre as letras da marca.
- **Layout Limpo do Card `SEU ID NA UBT` ([ConfigPerfilPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/ConfigPerfilPage.tsx)):**
  - Título atualizado para **`SEU ID NA UBT`** em linha única (`whitespace-nowrap`);
  - Identificador (`{colaboradorSlug}`) em largura total (`w-full whitespace-nowrap overflow-x-auto no-scrollbar text-xl sm:text-2xl`), removendo `wordBreak: "break-all"` para eliminar quebras no meio do slug em telas mobile (360px–393px);
  - Botões **`Editar`** e **`Copiar`** realocados em linha própria logo abaixo do identificador (`flex items-center gap-2.5 mt-3`) e texto explicativo alinhado à `v1.44.1` (removendo `"apadrinhar pessoas"` em favor de **`Seu link UBT`**).
- **Governança Permanente — Specs de Comunicação & Marketing (`C:\Users\MacInBox\Documents\profissional\ubt\comunicacao\mds`):**
  - **Regra Obrigatória daqui em diante:** os 9 documentos oficiais de Comunicação & Marketing (`00-spec-geral-plataforma-ubt.md`, `01-spec-adegas.md`, `02-spec-ambulantes.md`, `03-spec-arte-e-cultura.md`, `04-spec-carros.md`, `05-spec-coco-e-cia.md`, `06-spec-diaristas.md`, `07-spec-mototaxi.md`, `08-spec-pizzas.md`) são **Documentos Vivos — Fonte da Verdade** com **nomes fixos sem data e sem sufixo de versão**. Toda evolução relevante da plataforma UBT (novas verticais, regras financeiras, UX ou glossário) deve atualizar diretamente o respectivo arquivo fixo, **nunca criando cópias datadas ou duplicadas**;
  - Todos os 9 arquivos foram reescritos e sincronizados com o estado real `v1.44.2` (Abertura Geral sem Wishlist, `Comprar`/`Vender`, funil de 3 passos, **`Seu link UBT`**, frete 100% do estabelecimento com 0% taxa UBT no frete + NFS-e automática, Pizza Wizard 5 steps + Instruções 6 passos + bordas zero-fallback, Adegas 3-blocos + Gelada/Natural, Diaristas `checkin_pin`, Côco & Cia Agenda Inteligente `Controle: 07.2025` com 57 rotas e desambiguação dos dois *Sumarés*, e glossário *"Use isso / Não use isso"*).
- **Testes, SW `v69` & Release Concomitante (HML + PROD):** nova suíte `src/test/splashLogoShineAndProfileIdLayout.test.tsx`; SW **`v69`** (`ubt-v69-prod-20261213` / `/sw.js?v=20261213_v69`) e ícones do manifest com `?v=69`; promovido `main → prod` via fast-forward com integridade fiscal intacta em Produção (`ultimo_numero_dps = 0`, `nfse_emissoes = 0`).


---

### v1.45.0 — Perfil Enxuto, Sentinela XSD Resiliente, Impacto Entidades 100% Real, Separação `/admin/entidades` e Coleta Côco & Cia por Inferência GPS + Aviso após 18h (`v1.45.0-profile-id-clean-xsd-sentinel-real-entities-and-coco-gps-inference`)
- **Perfil ([ConfigPerfilPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/ConfigPerfilPage.tsx)):**
  - Removido completamente o botão `Copiar` do card **`SEU ID NA UBT`**, mantendo exclusivamente o botão **`Editar`** na linha abaixo do identificador (`whitespace-nowrap` sem quebra).
- **Sentinela de Versão XSD (`gov.br/nfse`) ([nfse-schema-watch/index.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/supabase/functions/nfse-schema-watch/index.ts), [nfseSchemaWatchParser.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/lib/nfseSchemaWatchParser.ts)):**
  - Corrigida a extração de links XSD de Produção Oficial (`documentacao-atual`) e Produção Restrita (`producao-restrita`) no portal `gov.br/nfse`, passando a aceitar caminhos relativos (`/nfse/pt-br/...`), separadores `.` ou `-` (`v1.02` / `v1-02`), sufixo opcional `/@@download/file` e fallback por texto âncora, resolvendo URLs absolutas com `https://www.gov.br` — reimplantada em HML e Produção e validada ao vivo com status verde sincronizado (`1.02`).
- **Financeiro — Aba `Impacto Entidades` 100% Real ([AdminFinanceiroPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/admin/AdminFinanceiroPage.tsx)):**
  - Eliminados integralmente os dados mockados (`Lar dos Velhinhos de Ubatuba`, `Santa Casa de Ubatuba`, `Côco & Cia 30%`, `BASELINE_VOLUME` e `generateBaselineTransactions`); agora consulta associações reais ativas em `public.associations` e exibe um empty state honesto quando não há repasses registrados no período.
- **Separação Estrita `/admin/entidades` vs. `/admin/estabelecimentos` ([AdminEntidadesPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/admin/AdminEntidadesPage.tsx), [entityClassification.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/lib/entityClassification.ts)):**
  - Adicionado filtro `isCommercialEstablishmentUser` cruzando contra `public.estabelecimentos` (`owner_user_id`, `cnpj`, `email_comercial`, `responsavel_legal_email` e categorias comerciais `pizzas`/`adegas`), garantindo que `/admin/entidades` exiba exclusivamente Associações, ONGs e Cooperativas.
- **Côco & Cia — Coleta por Inferência Automática de GPS + Botão `NÃO HOUVE COLETA` após as 18h ([20261214010000_coco_gps_inference_and_after_18h_report.sql](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/supabase/migrations/20261214010000_coco_gps_inference_and_after_18h_report.sql), [cocoGpsInference.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/lib/cocoGpsInference.ts), [CocoOnlinePage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/CocoOnlinePage.tsx), [CocoPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/CocoPage.tsx)):**
  - Migration 100% DDL pura adiciona colunas `coleta_inferida*` e `nao_houve_coleta*` em `public.coco_pontos`, amplia `coco_pontos_status_check` com `'nao_coletado'` e cria as RPCs atômicas `coco_infer_collections_from_truck_gps` (raio Haversine padrão `80m`, apenas pontos já indicados no dia em `America/Sao_Paulo`) e `coco_report_not_collected` (trava horária no servidor `>= 18:00` em `America/Sao_Paulo` com erro `before_18h_not_allowed`);
  - Tela do coletor no caminhão removeu todos os botões manuais de confirmação, aciona inferência GPS automaticamente em background (com throttle) e exibe selo discreto **`✓ Coleta inferida (GPS)`**;
  - Tela do morador exibe status da passagem do caminhão e libera o botão **`NÃO HOUVE COLETA`** exclusivamente após as 18h (`America/Sao_Paulo`) com modal Dark Gamer/Bet (zero `window.confirm()`);
  - Atualizado [05-spec-coco-e-cia.md](file:///C:/Users/MacInBox/Documents/profissional/ubt/comunicacao/mds/05-spec-coco-e-cia.md) (mantendo nome fixo sem data).
- **Testes, SW `v70` & Release Concomitante (HML + PROD):** nova suíte `src/test/profileCleanXsdSentinelRealEntitiesAndCocoGps.test.tsx`; SW **`v70`** (`ubt-v70-prod-20261214` / `/sw.js?v=20261214_v70`); promovido `main → prod` via fast-forward com integridade fiscal preservada em Produção (`ultimo_numero_dps = 0`, `nfse_emissoes = 0`).


---

### v1.46.0 — Feedback de Usuários com Print + Inferência Automática, Página Admin "Feedback usuários" e Alertas Sensoriais 3x para Prestador/Vendedor (`v1.46.0-user-feedback-auto-screenshot-and-provider-sensory-alerts`)
- **Migration 100% DDL Pura ([20261214020000_user_feedbacks_and_provider_alert_prefs.sql](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/supabase/migrations/20261214020000_user_feedbacks_and_provider_alert_prefs.sql)):**
  - Criada tabela `public.user_feedbacks` com RLS (usuário insere/lê os próprios registros; Admin via `public.is_admin()` lê e faz triagem de todos), índices por `(status, created_at desc)`, `(tipo, created_at desc)` e `(user_id, created_at desc)`;
  - Criado bucket privado `feedback-screenshots` (`public = false`, limite 3 MB, `jpeg`/`png`/`webp`) com policies RLS por prefixo `${auth.uid()}/...` + leitura Admin para Signed URLs;
  - Adicionada coluna `public.usuarios.notification_prefs jsonb not null default '{"sound": true, "visual": true, "vibration": true}'::jsonb`.
- **Botão `"Informar problemas"` + Print Automático + Inferência de Ação ([feedbackContextTracker.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/lib/feedbackContextTracker.ts), [autoScreenshotCapture.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/lib/autoScreenshotCapture.ts), [ReportProblemModal.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/feedback/ReportProblemModal.tsx), [GlobalFeedbackTrigger.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/feedback/GlobalFeedbackTrigger.tsx), [ConfigIndexPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/ConfigIndexPage.tsx)):**
  - Ring buffer global (20 eventos) sanitizando JWTs, senhas, CPFs e cartões, rastreando rotas, cliques, erros JS e falhas de rede `>= 400` + `inferFailingAction` em PT-BR;
  - Captura automática de print leve (`html2canvas` JPEG ~0.72) disparada **antes** da montagem do modal, com falha graciosa garantida;
  - Modal mobile-first `max-h-[90dvh] flex flex-col overflow-hidden` com 3 opções (`Informar erro`, `Sugestão`, `Tenho uma dúvida`), badge transparente do print/contexto capturados e acionadores no topo global do App autenticado (pílula discreta central que não colide com botões laterais nem docks) e em `Configurações`.
- **Página Admin `Operações & Cadastro → Feedback usuários` ([AdminFeedbacksPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/admin/AdminFeedbacksPage.tsx), [AdminLayout.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/layouts/AdminLayout.tsx), [accessControl.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/lib/accessControl.ts), [App.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/App.tsx)):**
  - Rota `/admin/feedbacks` com contador discreto de itens `novo` na sidebar, KPIs, filtros por tipo/status/busca, `OrderBy` (`SortableTableHeader`) e modal de detalhes com Signed URL do print, bloco **Inferência da Ação**, depoimento, diagnóstico técnico (timeline + erros JS/API) e triagem da equipe.
- **Alertas Sensoriais 3x para Prestador/Vendedor + `Config > Notificações` ([notificationPreferences.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/lib/notificationPreferences.ts), [providerOrderAlert.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/lib/providerOrderAlert.ts), [ProviderOrderAlertOverlay.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/ProviderOrderAlertOverlay.tsx), [ConfigNotificacoesPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/ConfigNotificacoesPage.tsx)):**
  - Disparo deduplicado por `orderId` (ignorando carga inicial): som em voz `pt-BR` **`"UBT"` 3x** (fallback Web Audio 3 bipes), borda verde-neon `#00E676` piscando **3x** em overlay global não-bloqueante (`@keyframes ubt-neon-border-flash-3x`) e vibração `[280, 180, 280, 180, 280]` (3 pulsos);
  - Integrado em todos os 7 painéis realtime do Prestador/Vendedor (`EstabelecimentoHomePage`, `PrestadorPizzaOnlinePage`, `PrestadorAdegaOnlinePage`, `EntregadorMultiStorePanel`, `DiaristaAgendaPage`, `PrestadorMototaxiOnline`, `PrestadorCarroOnline`) e gerenciado em `/app/config/notificacoes` com 3 toggles individuais + botão **`Testar alertas agora`**.
- **Testes, SW `v71`, Docs & Release Concomitante (HML + PROD):** nova suíte `src/test/userFeedbackAndProviderSensoryAlerts.test.tsx`; SW **`v71`** (`ubt-v71-prod-20261214` / `/sw.js?v=20261214_v71`); `00-spec-geral-plataforma-ubt.md` sincronizado; promovido `main → prod` via fast-forward com integridade fiscal preservada em Produção (`ultimo_numero_dps = 0`, `nfse_emissoes = 0`).


---

### v1.46.1 — Alerta Sonoro do Prestador com Canto do Tangará Dançarino (*Chiroxiphia caudata*) (`v1.46.1-tangara-dancarino-provider-sound-alert`)
- **Asset Oficial & Pré-Cache Offline ([tangara-dancarino.mp3](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/public/sounds/tangara-dancarino.mp3), [sw.js](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/public/sw.js)):**
  - Adicionado áudio oficial do Tangará Dançarino (`62,8 KB`, MP3 compatível com Android/Chrome e iOS/Safari) em `public/sounds/tangara-dancarino.mp3` e pré-cacheado na instalação do Service Worker **`v72`** (`ubt-v72-prod-20261214` / `/sw.js?v=20261214_v72`).
- **Motor Sonoro & `Config > Notificações` ([providerOrderAlert.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/lib/providerOrderAlert.ts), [ConfigNotificacoesPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/ConfigNotificacoesPage.tsx)):**
  - Substituída a síntese de voz (`speechSynthesis`) por `HTMLAudioElement` pré-carregado (`preload = "auto"`, `currentTime = 0`, sem sobreposição), mantendo fallback Web Audio de 3 bipes somente em caso de bloqueio/falha e preservando integralmente os 7 painéis realtime, deduplicação por `orderId`, borda verde-neon 3x e vibração 3 pulsos;
  - Toggle atualizado para **`Sinal sonoro (Tangará Dançarino)`** — *"Toca o canto do Tangará Dançarino, pássaro símbolo de Ubatuba, ao receber um novo pedido."*, com teste ao vivo em **`Testar alertas agora`**;
  - Atualizados testes ([userFeedbackAndProviderSensoryAlerts.test.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/test/userFeedbackAndProviderSensoryAlerts.test.tsx)) e [00-spec-geral-plataforma-ubt.md](file:///C:/Users/MacInBox/Documents/profissional/ubt/comunicacao/mds/00-spec-geral-plataforma-ubt.md); promovido `main → prod` via fast-forward (ZERO migration SQL).


---

### v1.47.0 — Go-Live Oficial, Fix P0 Modal Onboard, "Sem Associações Vinculadas", Flag `is_teste` Exclusiva do Fundador e Agenda Oficial Côco & Cia (`v1.47.0-go-live-launch-onboard-fix-test-flag-and-coco-agenda-cleanup`)
- **Fix P0 Crítico — Modal Onboard (`M.rpc(...).catch is not a function`) & Varredura Global ([UserWelcomeOnboardModal.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/funnel/UserWelcomeOnboardModal.tsx), [AppHome.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/AppHome.tsx)):**
  - Eliminada a chamada direta `supabase.rpc("mark_my_welcome_modal_seen").catch(...)` sobre `PostgrestFilterBuilder` (que não possui `.catch()` nativo), substituída por fechamento garantido/otimista em `try / catch / finally` com persistência imediata em `localStorage` e guarda de sessão em `AppHome.tsx` para impedir qualquer trava ou loop;
  - Confirmadas **0 ocorrências** remanescentes de `.rpc(...).catch(` ou `.from(...).catch(` diretos em toda a árvore `src/`.
- **Go-Live Oficial — Login Liberado, Remoção de `"Já sou cadastrado"` & Nova Copy Acolhedora ([verticalFlags.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/config/verticalFlags.ts), [Index.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/Index.tsx), [CadastroForm.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/CadastroForm.tsx), [AtualizacaoCadastral.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/AtualizacaoCadastral.tsx), [friendlyAuthErrors.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/lib/friendlyAuthErrors.ts)):**
  - Liberado `SHOW_PUBLIC_LOGIN_BUTTON = true` por padrão (mantendo override via `VITE_ENABLE_PUBLIC_LOGIN_BUTTON=false`) e removidos os botões legados `"Já sou cadastrado"` / `"Já sou Fundador"` das telas de entrada;
  - Modal `Etapa 1 de 3 · Onboard` atualizado com a mensagem acolhedora de chegada oficial em Ubatuba e prévia visual fiel (não-clicável) da pílula **`Informar problemas`** no topo da tela.
- **Financeiro — Categoria Oficial `"Sem associações vinculadas"` ([AdminFinanceiroPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/admin/AdminFinanceiroPage.tsx)):**
  - Aba `Impacto Entidades` → `Repasses Proporcionais por Entidade` calcula em tempo real a fração destinada às associações vinculadas (`entity_id`) e exibe sempre a linha/card oficial **`Sem associações vinculadas`** com o percentual real (`%`) e valor real (`R$`) não vinculado (zero mocks).
- **Flag `is_teste` + Toggle Exclusivo `fepasantander@gmail.com` na Vitrine & Admin ([20261215010000_test_records_flag_and_coco_official_agenda_only.sql](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/supabase/migrations/20261215010000_test_records_flag_and_coco_official_agenda_only.sql), [testModeAccess.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/lib/testModeAccess.ts), [TestModeControls.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/common/TestModeControls.tsx), [PizzasDiscoveryPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/PizzasDiscoveryPage.tsx), [AdegasDiscoveryPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/AdegasDiscoveryPage.tsx), [DiaristasBuscaPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/DiaristasBuscaPage.tsx), [AdminEstabelecimentosPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/admin/AdminEstabelecimentosPage.tsx), [AdminEntidadesPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/admin/AdminEntidadesPage.tsx), [AdminClientesPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/admin/AdminClientesPage.tsx)):**
  - Migration 100% DDL pura adiciona `is_teste boolean NOT NULL DEFAULT false` + índices parciais em `estabelecimentos`, `prestador_pizza`, `prestador_adega`, `diarista_perfis` e `usuarios` + RPC `public.admin_set_record_is_teste(text, uuid, boolean)` (Admin/Super Admin);
  - Em Produção, registros `is_teste = true` ficam 100% ocultos do público geral; apenas `fepasantander@gmail.com` enxerga o toggle **`🧪 Modo Teste: Mostrar lojas de teste`** (desligado por padrão em Produção) revelando registros de teste com badge **`🧪 TESTE`**;
  - No Admin (`/admin/estabelecimentos`, `/admin/entidades`, `/admin/clientes`), adicionados badges **`🧪 TESTE`** / **`✓ REAL`**, filtro rápido (**`Somente Reais`** / **`Incluir Testes`** / **`Somente Testes`**) e toggle por registro sem exclusão de dados.
- **Côco & Cia — Fonte Única Oficial (`Controle: 07.2025`, 57 registros) ([cocoAgendaMatcher.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/lib/cocoAgendaMatcher.ts), [cocoStorage.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/utils/cocoStorage.ts), [CocoPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/CocoPage.tsx), [CocoOnlinePage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/CocoOnlinePage.tsx), [CocoSmartBanner.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/notifications/CocoSmartBanner.tsx), [AdminCocoAgenda.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/admin/AdminCocoAgenda.tsx), [AdminCocoFrota.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/admin/AdminCocoFrota.tsx)):**
  - Removidas listas hardcoded antigas de bairros pré-`07.2025` e consolidado `filterOfficialCocoAgendaEntries` (`versao_controle = '07.2025'`) em 100% das telas de Morador, Caminhão e Admin.
- **Testes, SW `v73`, Docs & Release Concomitante (HML + PROD):** nova suíte [goLiveOnboardFixTestFlagAndCocoAgendaOnly.test.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/test/goLiveOnboardFixTestFlagAndCocoAgendaOnly.test.tsx); SW **`v73`** (`ubt-v73-prod-20261215` / `/sw.js?v=20261215_v73`); specs vivos `00-spec-geral-plataforma-ubt.md` e `05-spec-coco-e-cia.md` atualizados; promovido `main → prod` via fast-forward com integridade fiscal e 57 registros oficiais Côco & Cia preservados em Produção.


---

### v1.47.1 — Contador Discreto de Prestadores/Estabelecimentos Online nos Cards da Home (`v1.47.1-home-category-online-counters`)
- **RPC Única & Blindada (`SECURITY DEFINER`) ([20261215020000_home_online_providers_count_rpc.sql](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/supabase/migrations/20261215020000_home_online_providers_count_rpc.sql)):**
  - Migration 100% DDL pura cria `public.get_home_online_provider_counts(p_include_test boolean DEFAULT false)` retornando `jsonb` (`pizzas`, `adegas`, `diaristas`, `mototaxi`, `carros`, `ambulantes`, `coco`, `arte_cultura`) sem expor PII;
  - Blindagem de `is_teste` no servidor: somente `fepasantander@gmail.com` ou admin/super_admin podem honrar `p_include_test = true`; para todos os demais usuários e sessões anônimas, registros `is_teste = true` são sempre excluídos;
  - Critérios alinhados 1:1 às queries reais de descoberta/operação de cada vertical ativa (`prestador_pizza`, `prestador_adega`, `diarista_perfis`, `mototaxi_sessoes` + `prestador_mototaxi`, `carro_sessoes` + `prestador_carro`, `ambulante_sessions` + `prestador_ambulante`, `coco_caminhoes` e `arte_cultura_organizacoes`).
- **Hook & Exibição Discreta na Home ([useHomeOnlineProviderCounts.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/hooks/useHomeOnlineProviderCounts.ts), [AppHome.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/AppHome.tsx)):**
  - Hook dedicado via `await supabase.rpc(...)` dentro de `try / catch` (zero `.rpc(...).catch(`), sincronizado com o estado do Modo Teste do fundador, atualização no mount, `visibilitychange` e polling suave a cada 45s;
  - Rodapé discreto em 1 linha (`whitespace-nowrap`, `min-h-[16px]` sem layout shift) em cada card de vertical ativa (`{count} online` com ponto verde quando `> 0` e `0 online` em tom neutro quando `=== 0`, com contraste adaptado nos cards invertidos `#00E676`); verticais `"Em breve"` não exibem contador.
- **Testes, SW `v74` & Docs:** nova suíte [homeCategoryOnlineCounters.test.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/test/homeCategoryOnlineCounters.test.tsx); SW **`v74`** (`ubt-v74-prod-20261215` / `/sw.js?v=20261215_v74`); `00-spec-geral-plataforma-ubt.md` sincronizado.


---

### v1.47.2 — Hotfix Cirúrgico dos Erros `HTTP 400` no Console de `/admin/clientes` (`v1.47.2-admin-clientes-400-queries-fix`)
- **Diagnóstico & Correção via Schema Real (`information_schema.columns` em HML e Produção — ZERO migration SQL):**
  - **[AdminClientesPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/admin/AdminClientesPage.tsx):** substituída a coluna inexistente `model` por **`brand_model`** na consulta de `prestador_carro` e **removida integralmente** a consulta legada à tabela `waitlist` (que requisitava `data_nascimento` — inexistente em HML e Produção — além de `slug`/`pix_chave` ausentes em HML, após a aposentadoria da Wishlist na `v1.40.0`);
  - **[AdminClienteDetailPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/admin/AdminClienteDetailPage.tsx):** substituída a coluna inexistente `model` por **`brand_model`** nas consultas de `prestador_mototaxi` e `prestador_carro`;
  - **[AdminCarrosDashboardPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/admin/AdminCarrosDashboardPage.tsx):** substituída `model` por **`brand_model`** e removida a coluna inexistente `rating` na consulta de `prestador_carro`.
- **Testes, SW `v75` & Release Dual-Ambiente (HML + PROD):** nova suíte de regressão [adminClientes400QueriesFix.test.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/test/adminClientes400QueriesFix.test.tsx); SW **`v75`** (`ubt-v75-prod-20261215` / `/sw.js?v=20261215_v75`); promovido `main → prod` via fast-forward com integridade fiscal preservada em Produção.



---

### v1.48.0 — Correção Mobile de "Notificações In-App", Notificação Fixa "Seu link UBT" com Âncora em `Config > Perfil` e Opção `5. Redefinir senha` no WhatsApp do Admin (`v1.48.0-notifications-seu-link-ubt-tip-and-whatsapp-password-reset`)
- **Layout Responsivo Mobile & Desktop das Notificações In-App ([InAppNotificationBell.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/notifications/InAppNotificationBell.tsx)):**
  - Eliminado o corte na borda esquerda em telas estreitas (`360px–430px`): no mobile (`< sm`) o painel agora ancora na viewport (`fixed left-3 right-3 top-[72px] z-[80] mx-auto max-w-md max-h-[75dvh] flex flex-col overflow-hidden`) com backdrop suave (`fixed inset-0 z-[79] bg-black/40 sm:hidden`), lista rolável `.no-scrollbar` e `break-words`; no desktop (`sm:`) mantém dropdown alinhado à direita (`sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[380px] sm:max-w-[calc(100vw-24px)]`).
- **Notificação Fixa Educativa `"Conheça o Seu link UBT"` & Âncora `#seu-link-ubt` ([InAppNotificationBell.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/notifications/InAppNotificationBell.tsx), [notificationPreferences.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/lib/notificationPreferences.ts), [ConfigPerfilPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/ConfigPerfilPage.tsx)):**
  - Notificação fixa exibida no topo do sininho (contabilizada no badge) para todos os usuários que ainda não a desligaram; clicar no card navega via SPA para `/app/config/perfil#seu-link-ubt` sem desligá-la, e `"Marcar lidas"` afeta apenas notificações comuns do banco;
  - Desativação definitiva somente pelo botão explícito **`Já aprendi o caminho - config>perfil -, desligar essa notificação`**, com merge seguro em `public.usuarios.notification_prefs.seu_link_ubt_tip_dismissed = true` (preservando `sound`, `visual` e `vibration`) + espelho imediato em `localStorage`;
  - Em `ConfigPerfilPage.tsx`, a seção **`SEU ID NA UBT` + `Seu link UBT`** recebeu `id="seu-link-ubt"` (`scroll-mt-20`), rolagem suave automática (`scrollIntoView`) e destaque esmeralda temporário (~2,5s) quando aberta via hash `#seu-link-ubt`.
- **Opção `5. Redefinir senha` no Modal WhatsApp do Admin + Fluxo Público `/redefinir-senha` Validado por E-mail ([20261215030000_admin_whatsapp_password_reset_tokens.sql](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/supabase/migrations/20261215030000_admin_whatsapp_password_reset_tokens.sql), [password-reset-link/index.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/supabase/functions/password-reset-link/index.ts), [AdminClienteActionsModals.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/admin/AdminClienteActionsModals.tsx), [RedefinirSenhaPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/RedefinirSenhaPage.tsx), [App.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/App.tsx)):**
  - Migration 100% DDL pura cria `public.password_reset_tokens` com RLS ativo, zero policies públicas e `REVOKE ALL FROM anon, authenticated` (acesso exclusivo `service_role`), armazenando apenas hash SHA-256 hex do token com validade de 24h e bloqueio após 5 tentativas falhas;
  - Edge Function `password-reset-link` (`--no-verify-jwt`, publicada em HML e Produção) implementa `create` (restrito a Admin, invalida tokens anteriores não usados), `validate` (público sem vazamento de PII) e `confirm` (exige correspondência exata do e-mail cadastrado da conta, atualiza a senha via `auth.admin.updateUserById` e invalida o token em uso único);
  - Modal `"Enviar Mensagem por WhatsApp"` reorganizado com **`5. Redefinir senha`** (gera link seguro automaticamente, preenche mensagem editável com aviso de 24h e confirmação de e-mail, e botão **`Gerar novo link`**) e **`6. Mensagem livre`**;
  - Página pública `/redefinir-senha` Dark Gamer/Bet mobile-first com validação de token no mount, confirmação de **`E-mail cadastrado`**, **`Nova senha`** + **`Repetir nova senha`** com mostrar/ocultar, feedback de erro exato e confirmação com **`Ir para o Login →`**.
- **Testes, SW `v76` & Release Dual-Ambiente (HML + PROD):** nova suíte [notificationsSeuLinkUbtAndWhatsappPasswordReset.test.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/test/notificationsSeuLinkUbtAndWhatsappPasswordReset.test.tsx); SW **`v76`** (`ubt-v76-prod-20261215` / `/sw.js?v=20261215_v76`); spec vivo [00-spec-geral-plataforma-ubt.md](file:///c:/Users/MacInBox/Documents/profissional/ubt/comunicacao/mds/00-spec-geral-plataforma-ubt.md) sincronizado.



---

### v1.48.1 — Fix do 404 & Loop `/login ↔ /admin`, Fix do Avatar no Header, Atalho `"Seu link"` no `BottomNav` e Diagnóstico Completo + Gerador de Prompt em `/admin/feedbacks` (`v1.48.1-fix-404-avatar-bottomnav-link-and-feedback-diagnostics`)
- **Causa Raiz Real em Produção & Eliminação do Loop `/login ↔ /admin` ([accessControl.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/lib/accessControl.ts), [AdminRoute.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/admin/AdminRoute.tsx), [Login.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/Login.tsx), [LgpdGuard.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/app/LgpdGuard.tsx), [AppHome.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/AppHome.tsx), [AssociacaoRoute.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/associacao/AssociacaoRoute.tsx), [AtualizacaoCadastral.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/AtualizacaoCadastral.tsx)):**
  - Contas PJ recém-cadastradas sem vínculo ativo em `association_memberships` / `estabelecimento_memberships` (caso real `tropicalgroovesongs@gmail.com`) caíam no fallback `/admin` em `resolveAdminDestination`, eram devolvidas a `/login` por `AdminRoute`, e reenviadas para `/admin` pelo `checkPersistedSession` de `Login.tsx` a cada ~35ms;
  - Introduzidos `hasEffectiveAdminDestination(ctx)` e `sanitizePostAuthRoute(rawTarget, ctx, fallback)` garantindo que somente contas com vínculo/role administrativo efetivo sejam encaminhadas para `/admin*`; usuários autenticados sem permissão administrativa vão sempre para `/app/home`.
- **Tela `NotFound.tsx` (`404`) em PT-BR & Rastreabilidade ([NotFound.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/NotFound.tsx)):**
  - Substituída a tela genérica em inglês por UI Dark Gamer/Bet em PT-BR (*"Página não encontrada"*), exibindo a rota tentada, registrando evento `[404]` no `feedbackContextTracker` e oferecendo retorno seguro para `/app/home` (autenticado) ou `/` (deslogado).
- **Fix do Avatar no Header & Atalho `"Seu link"` (`Seu link UBT`) no `BottomNav` ([AppHome.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/AppHome.tsx), [App.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/App.tsx), [BottomNav.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/app/BottomNav.tsx), [BottomNavLight.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/prestador/BottomNavLight.tsx)):**
  - Avatar no header da Home corrigido de `/app/perfil` (inexistente) para **`/app/config/perfil`** + redirects de blindagem `/app/perfil` e `/perfil` → `/app/config/perfil` em `App.tsx`;
  - Adicionado item dedicado **`Seu link`** (`Share2`, `aria-label="Seu link UBT"`) no `BottomNav` / `BottomNavLight` (4 itens para usuário comum, 5 itens para Admin, sem quebra de linha em `360px–430px`), navegando para `/app/config/perfil#seu-link-ubt` com estado ativo exclusivo.
- **Diagnóstico Técnico Completo & Gerador de Prompt em `/admin/feedbacks` ([feedbackContextTracker.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/lib/feedbackContextTracker.ts), [GlobalFeedbackTrigger.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/feedback/GlobalFeedbackTrigger.tsx), [feedbackPromptBuilder.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/lib/feedbackPromptBuilder.ts), [AdminFeedbacksPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/admin/AdminFeedbacksPage.tsx)):**
  - `technical_context` expandido (zero migration SQL) com `device` (OS + versão, modelo, navegador + versão, PWA vs navegador, touch points, User-Agent completo via Client Hints + parser UA), `screen`, `network`, `locale`, `navigation` (`current_url_path`, `previous_route`, `referrer_path`, `is_404_page`) e `session_summary`, com timeline ampliada para 25 eventos;
  - Modal em `/admin/feedbacks` atualizado com grade completa sem truncamento, timeline integral com `HH:mm:ss` e badges `[404]`/`[http]`/`[err]`, User-Agent expansível, compatibilidade retroativa para feedbacks antigos e card **`Prompt de Diagnóstico do Erro`** com botão **`Copiar Prompt do Erro`**.
- **Testes, SW `v77` & Release Dual-Ambiente (HML + PROD):** nova suíte [postLogin404AvatarBottomNavAndFeedbackPrompt.test.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/test/postLogin404AvatarBottomNavAndFeedbackPrompt.test.tsx); SW **`v77`** (`ubt-v77-prod-20261215` / `/sw.js?v=20261215_v77`); zero migration SQL; spec vivo [00-spec-geral-plataforma-ubt.md](file:///C:/Users/MacInBox/Documents/profissional/ubt/comunicacao/mds/00-spec-geral-plataforma-ubt.md) sincronizado.



---

### v1.48.2 — Melhorias em `/admin/feedbacks`: Cabeçalhos Compactos, Filtro Multi-Select ON/OFF e Botão `"Responder via WhatsApp"` (`v1.48.2-admin-feedbacks-compact-headers-multiselect-and-whatsapp-reply`)
- **Cabeçalhos Compactos sem Quebra ([AdminFeedbacksPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/admin/AdminFeedbacksPage.tsx), [SortableTableHeader.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/admin/SortableTableHeader.tsx)):**
  - Padronizados os títulos de coluna da tabela de `/admin/feedbacks` em `text-[11px] font-semibold uppercase tracking-wider text-zinc-400 whitespace-nowrap` (com `activeKey`/`direction`/`onSort` corretamente conectados ao `useTableSort`), eliminando quebras de linha em `VERTICAL / ROTA` e `AÇÃO INFERIDA`.
- **Filtro Multi-Select ON/OFF por Tipo ([AdminFeedbacksPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/admin/AdminFeedbacksPage.tsx)):**
  - Substituído o filtro exclusivo pelo padrão UBT de toggles independentes (`Informar erro`, `Sugestão`, `Tenho uma dúvida` sem chip `"Todos os tipos"`), permitindo ligar 1, 2 ou 3 tipos simultaneamente com cores semânticas e atalho **`Limpar`**, combinado com Status, Busca e `OrderBy`.
- **Botão `"Responder via WhatsApp"` no Modal de Detalhes ([AdminFeedbacksPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/admin/AdminFeedbacksPage.tsx)):**
  - Busca segura da coluna real **`public.usuarios.telefone`** (fallback `profiles.phone`) via `await` em `try / catch`, normalizando para `55 + DDD + número` e abrindo `https://wa.me/55...` com saudação contextualizada por tipo (`erro`, `sugestao`, `duvida`) usando o primeiro nome do usuário (ou estado desabilitado `"Sem WhatsApp cadastrado"` quando ausente).
- **Testes, SW `v78` & Release Dual-Ambiente (HML + PROD):** expandida a suíte [postLogin404AvatarBottomNavAndFeedbackPrompt.test.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/test/postLogin404AvatarBottomNavAndFeedbackPrompt.test.tsx); SW **`v78`** (`ubt-v78-prod-20261215` / `/sw.js?v=20261215_v78`); zero migration SQL.



---

### v1.49.0 — Coleta Seletiva: Nova Página Admin `"Materiais e Coletas"` & Catálogo Dinâmico no App (`v1.49.0-coco-admin-materiais-e-coletas-catalog`)
- **Banco de Dados Idempotente ([20261215040000_coco_materiais_e_coletas_catalog.sql](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/supabase/migrations/20261215040000_coco_materiais_e_coletas_catalog.sql)):**
  - Criada tabela `public.coco_opcoes_coleta` (`grupo IN ('material', 'quantidade', 'local_coleta', 'embalagem')`, `UNIQUE (grupo, codigo)`, índice `(grupo, ativo, ordem)`, trigger `updated_at`), com RLS ativo (`SELECT` para `anon, authenticated`; gestão para `public.is_admin() OR public.is_coco_operacional()`) e carga inicial idempotente (`ON CONFLICT DO NOTHING`) dos 22 itens canônicos atuais (`8` materiais, `4` quantidades, `6` locais de coleta e `4` embalagens);
  - Adicionada coluna opcional `embalagem text` em `public.coco_pontos` para preservar os tipos de embalagem selecionados mesmo quando o morador também anexa foto.
- **Página Admin `Coleta Seletiva → Materiais e Coletas` ([AdminCocoMateriaisColetasPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/admin/AdminCocoMateriaisColetasPage.tsx), [AdminLayout.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/layouts/AdminLayout.tsx), [App.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/App.tsx)):**
  - Subitem **`Materiais e Coletas`** adicionado em `Coleta Seletiva` (`/admin/coco/materiais-coletas`);
  - 4 abas com contador `Ativos / Total` (**Tipos de materiais**, **Tipos de Quantidade**, **Local de coleta**, **Tipos de embalagem**), busca, filtro (`Todos`/`Ativos`/`Inativos`), `OrderBy` com cabeçalhos compactos (`text-[11px] whitespace-nowrap`), toggle ON/OFF imediato com reversão em erro, edição sem alterar `codigo` histórico e modal `+ Adicionar novo` com geração de slug único.
- **Integração Dinâmica no App ([cocoOptionsCatalog.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/lib/cocoOptionsCatalog.ts), [useCocoColetaOptions.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/hooks/useCocoColetaOptions.ts), [CocoCollectionWizardModal.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/coco/CocoCollectionWizardModal.tsx), [CocoPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/CocoPage.tsx), [CocoOnlinePage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/CocoOnlinePage.tsx)):**
  - Wizard de `/app/coco` consome em tempo real apenas opções `ativo = true` dos 4 grupos, persistindo `material`, `quantidade_estimada`, `local_armazenamento`, `embalagem` e `foto_url` em `public.coco_pontos`; histórico do morador e painel do caminhão (`CocoOnlinePage`) resolvem rótulos/ícones tanto de itens antigos quanto de novos itens criados no Admin.
- **Testes, SW `v79` & Docs:** nova suíte [adminCocoMateriaisColetas.test.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/test/adminCocoMateriaisColetas.test.tsx); SW **`v79`** (`ubt-v79-prod-20261215` / `/sw.js?v=20261215_v79`); spec vivo [05-spec-coco-e-cia.md](file:///C:/Users/MacInBox/Documents/profissional/ubt/comunicacao/mds/05-spec-coco-e-cia.md) sincronizado.



---

### v1.50.0 — Ambiente de Testes em Homologação: Seletor de 14 Personas do Fundador & Branding Visual "HOMOLOGAÇÃO" (`v1.50.0-hml-founder-persona-switcher-and-hml-branding`) — **EXCLUSIVO HOMOLOGAÇÃO (`main` / `xqujubbqcfqxkfczbidq`)**
- **Isolamento Fail-Closed em 3 Camadas (Zero Vazamento em Produção `bfqidoduceusbqlnrsol`):**
  1. **Zero Personas em `supabase/migrations/`:** nenhuma migration SQL cria ou altera usuários de teste; o seed vive exclusivamente em [seed-hml-personas.mjs](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/scripts/hml/seed-hml-personas.mjs), que aborta com `process.exit(1)` se detectar `bfqidoduceusbqlnrsol` ou qualquer domínio de Produção (`ubtservicos.*`);
  2. **Edge Function `hml-persona-switcher` Exclusiva de HML ([index.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/supabase/functions/hml-persona-switcher/index.ts)):** implantada exclusivamente em `xqujubbqcfqxkfczbidq`, valida na primeira linha do handler que `SUPABASE_URL` contém `xqujubbqcfqxkfczbidq` e NÃO contém `bfqidoduceusbqlnrsol` (retornando `403`), autentica estritamente `fepasantander@gmail.com` (JWT direto ou `founder_switch_token` HMAC-SHA256 válido por 8h), exige `target_email` na allowlist fechada das 14 personas e gera OTP `magiclink` via `auth.admin.generateLink` (zero senha no frontend);
  3. **Gate Frontend Fail-Closed ([hmlOnlyGate.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/lib/hmlOnlyGate.ts)):** `isHomologacaoEnv()` e `isHmlFounderSwitcherEnabled()` retornam `false` em qualquer host/URL de Produção ou para qualquer usuário não-fundador em HML.
- **Identidade Visual "HOMOLOGAÇÃO" (PWA, Ícones & Splash — Exclusivo HML):**
  - Novos ícones âmbar/laranja (`#F59E0B`) com tarja `HML` ([icon-hml-192.png](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/public/icons/icon-hml-192.png), [icon-hml-512.png](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/public/icons/icon-hml-512.png), [apple-touch-icon-hml.png](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/public/icons/apple-touch-icon-hml.png), [icon-hml.svg](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/public/icons/icon-hml.svg)) e manifesto [manifest-hml.json](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/public/manifest-hml.json) (`UBT Homologação` / `UBT HML` / `#F59E0B`);
  - Plugin build-time em [vite.config.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/vite.config.ts) injeta título, ícones, `manifest-hml.json`, `theme-color="#F59E0B"` e boot splash com selo `HOMOLOGAÇÃO` **somente** quando `VITE_SUPABASE_URL` aponta para `xqujubbqcfqxkfczbidq` (em Produção, `dist/index.html` permanece 100% intacto com `manifest-prod-v2.json` e `#0B1B3E`);
  - [UbtSplashLogo.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/app/UbtSplashLogo.tsx) adiciona anel âmbar (`ring-4 ring-amber-500/90`) e selo `HOMOLOGAÇÃO · Ambiente de Testes` apenas em HML.
- **14 Personas de Teste em Homologação & Seletor na Bolinha do Perfil ([hmlPersonasRegistry.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/lib/hmlPersonasRegistry.ts), [HmlPersonaSwitcherModal.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/hml/HmlPersonaSwitcherModal.tsx), [HmlPersonaSwitcherHost.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/hml/HmlPersonaSwitcherHost.tsx), [AppHome.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/AppHome.tsx), [AdminLayout.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/layouts/AdminLayout.tsx)):**
  - Registro canônico das 14 personas cobrindo Super Admin, Admin, Cliente Morador, Estabelecimentos (Pizzas/Adegas), Entregador, Diarista, Mototaxista, Carro, Ambulante, Gestor Côco & Cia, Coletor Caminhão, Arte & Cultura e PJ sem vínculo;
  - Na Home em HML (exclusivo para o fundador / sessão com `founder_switch_token`), clicar na bolinha do perfil abre `HmlPersonaSwitcherModal` (com busca, botão **`Ir para Config > Perfil`** e **`Voltar para Felipe (Super Admin)`**); fora da Home durante impersonação, exibe chip discreto flutuante de retorno rápido; em Produção ou para usuários comuns, o avatar navega direto para `/app/config/perfil`.
- **REGRA PERMANENTE DE GOVERNANÇA PARA FUTURAS VERTICAIS (OBRIGATÓRIA):**
  - Toda vez que uma nova categoria/vertical for ativada na plataforma (**Beleza**, **Casa & Reparos**, **Esportes & Bem-estar**, **Pets** ou qualquer futura vertical/perfil), é **obrigatório** cadastrar a respectiva persona de teste em Homologação no mesmo ciclo de entrega, atualizando simultaneamente: (1) [src/lib/hmlPersonasRegistry.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/lib/hmlPersonasRegistry.ts), (2) [scripts/hml/seed-hml-personas.mjs](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/scripts/hml/seed-hml-personas.mjs) (executado exclusivamente em `xqujubbqcfqxkfczbidq`), e (3) a allowlist da Edge Function [supabase/functions/hml-persona-switcher/index.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/supabase/functions/hml-persona-switcher/index.ts) (reimplantada somente em HML) — **NUNCA** em `supabase/migrations/` nem em Produção.
- **Testes, SW `v80` & Entrega Exclusiva HML:** nova suíte [hmlFounderSwitcherAndBranding.test.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/test/hmlFounderSwitcherAndBranding.test.tsx); SW **`v80`** (`ubt-v80-prod-20261216` / `/sw.js?v=20261216_v80`); publicado **exclusivamente** em `main` (`xqujubbqcfqxkfczbidq`), mantendo branch `prod` e projeto `bfqidoduceusbqlnrsol` intocados.


### v1.50.1 — Hotfix Cirúrgico do Gatilho da Bolinha de Perfil HML (`v1.50.1-fix-hml-persona-switcher-avatar-trigger`) — **EXCLUSIVO HOMOLOGAÇÃO (`main` / `xqujubbqcfqxkfczbidq`)**
- **Causa Raiz Corrigida ([hmlOnlyGate.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/lib/hmlOnlyGate.ts)):** substituído `(import.meta as any)?.env?.VITE_SUPABASE_URL` (não substituído estaticamente pelo `define` do Vite no build de produção da Vercel, retornando `""`) por acesso estático direto `import.meta.env.VITE_SUPABASE_URL`, garantindo inlining literal do ref `xqujubbqcfqxkfczbidq` em HML e `bfqidoduceusbqlnrsol` em Produção (fail-closed, bloqueando também qualquer subdomínio `*.ubtservicos.com.br`).
- **Blindagem de Trigger & Host ([HmlPersonaSwitcherHost.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/hml/HmlPersonaSwitcherHost.tsx), [AppHome.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/AppHome.tsx), [PrestadorHome.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/PrestadorHome.tsx)):** listener do `HmlPersonaSwitcherHost` sempre montado em HML com fallback imediato de e-mail via `supabase.auth.getSession()`, `e.preventDefault()` / `e.stopPropagation()` no avatar de `AppHome` e botão de avatar integrado também na aba `Vender` (`PrestadorHome`, `prestador-home-header-avatar`).
- **Testes & SW `v81`:** adicionado teste de integração real clicando na bolinha de perfil em `AppHome + HmlPersonaSwitcherHost` (HML abre modal com 14 personas sem navegar; PROD navega direto para `/app/config/perfil`); SW **`v81`** (`ubt-v81-prod-20261216` / `/sw.js?v=20261216_v81`).


### v1.51.0 — Redesign Completo de UX da Tela de Cardápio da Pizzaria & Editores Estruturados (`v1.51.0-pizza-menu-ux-redesign-and-structured-editors`) — **EXCLUSIVO HOMOLOGAÇÃO (`main` / `xqujubbqcfqxkfczbidq`)**
- **Migration 100% DDL Pura em HML ([20261216010000_pizza_menu_structured_fields.sql](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/supabase/migrations/20261216010000_pizza_menu_structured_fields.sql)):** `categoria_sabor` e `permite_meio_a_meio` em `prestador_pizza_cardapio_config`, `ingredientes_tags` em `prestador_pizza_bordas` e `nacionalidade` em `prestador_pizza_bebidas` (`ADD COLUMN IF NOT EXISTS`, validada com `ROLLBACK` atômico e aplicada somente em HML).
- **Redesign da Tela de Cardápio ([PrestadorPizzaCardapioPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/PrestadorPizzaCardapioPage.tsx), [pizzasCatalog.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/lib/pizzasCatalog.ts)):**
  - 3 botões claros lado a lado (**`+ Sabor`**, **`+ Borda`**, **`+ Bebidas`**), chips multi-select ON/OFF (**`Sabores`**, **`Bordas`**, **`Bebidas`**, **`Outros`** — sem `"Todos"`), chips de ingredientes ON/OFF com ícone + texto, seletor **`Mostrar`** (`Card completo`, `Card resumido`, `Card simples`), busca posicionada imediatamente antes da lista, remoção do botão fixo `"CONCLUIR"` e coluna vertical fixa à direita em cada card com **`ON / OFF`**, **`Editar`**, **`Duplicar`** e **`Excluir`** (modal Dark Gamer/Bet sem `window.confirm()`).
- **Editores Estruturados Unificados ([PizzaStructuredItemModal.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/menu/PizzaStructuredItemModal.tsx)):**
  - **Sabor (7 boxes):** Promoção (`Promoção 1`/`Promoção 2`/`Vazio`), 7 Categorias, Ingredientes em ordem alfabética A→Z com busca/autocomplete e `+ Adicionar`, Descrição auto-gerada e editável manualmente sem ruído (`Regerar pelos ingredientes`), checkbox `Permite meio a meio`, 4 tamanhos (`Broto`/`Média`/`Grande`/`Família`) e Live Preview;
  - **Borda (4 boxes):** Ingredientes A→Z + custom, Descrição editável, Valor e Live Preview;
  - **Bebida (3 boxes):** Dados (`Nome`, `Volume`, `Categoria`, com condicional **`Vinhos`** exibindo 7 Nacionalidades + **`Adicionar Nacionalidade`**), Valor e Live Preview;
  - Botão **`Salvar`** inicia `disabled` e habilita somente após alteração efetiva (dirty-check real); **`Duplicar`** sempre insere uma nova linha independente.
- **Testes & SW `v82`:** nova suíte [pizzaMenuUxRedesign.test.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/test/pizzaMenuUxRedesign.test.tsx); SW **`v82`** (`ubt-v82-prod-20261216` / `/sw.js?v=20261216_v82`).


### v1.51.1 — Hotfix Simulação PIX HML para Cliente Autenticado + 4 Ajustes Mobile/UX (`v1.51.1-fix-hml-pix-sim-and-mobile-ux-overlays`) — **EXCLUSIVO HOMOLOGAÇÃO (`main` / `xqujubbqcfqxkfczbidq`)**
- **Correção P0 Simular Pagamento PIX (HML) ([payment-gateway/index.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/supabase/functions/payment-gateway/index.ts), [PizzaPedidoPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/PizzaPedidoPage.tsx), [AdegaPedidoPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/AdegaPedidoPage.tsx), [DiaristaAgendamentoPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/DiaristaAgendamentoPage.tsx)):**
  - `payment-gateway` (implantada exclusivamente em `xqujubbqcfqxkfczbidq`) mantém bloqueio fail-closed contra Produção (`bfqidoduceusbqlnrsol` → `HTTP 403`), agora permitindo em HML que tanto Super Admin quanto o próprio cliente autenticado dono do pedido (`isOrderOwner` / `isBookingOwner`, ex.: persona `#3 hml.cliente@ubt.com.br`) simule a aprovação PIX retornando `delivery_pin`/`checkin_pin`;
  - Frontend unificado sobre `isHomologacaoEnv()` com `toast.error` / `toast.success` explícitos (zero falha silenciosa) e `await fetchPedido()` / `await fetchAgendamento()` imediatos.
- **4 Ajustes Mobile / UX:**
  1. Novo componente fail-closed [HmlHeaderAvatarButton.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/hml/HmlHeaderAvatarButton.tsx) (anel âmbar `ring-2 ring-amber-400`, invisível em Produção) integrado no header de [EstabelecimentoHomePage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/estabelecimento/EstabelecimentoHomePage.tsx), [EstabelecimentoGerenciarPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/estabelecimento/EstabelecimentoGerenciarPage.tsx), [PrestadorPizzaCardapioPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/PrestadorPizzaCardapioPage.tsx), [PrestadorAdegaCardapioPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/PrestadorAdegaCardapioPage.tsx), [AmbulantesOnlinePage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/AmbulantesOnlinePage.tsx), [CocoOnlinePage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/CocoOnlinePage.tsx), [DiaristaAgendaPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/DiaristaAgendaPage.tsx), [PrestadorMototaxiOnline.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/PrestadorMototaxiOnline.tsx) e [PrestadorCarroOnline.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/PrestadorCarroOnline.tsx);
  2. `pb-[max(0.75rem,env(safe-area-inset-bottom))]` em [BottomNav.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/app/BottomNav.tsx), [BottomNavLight.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/prestador/BottomNavLight.tsx) e [EstabelecimentoBottomNav.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/estabelecimento/EstabelecimentoBottomNav.tsx);
  3. Respiro superior `pt-12` (`calc(3rem + env(safe-area-inset-top))`) para evitar sobreposição com a pílula global `Informar problemas`;
  4. Bloco `DESPACHO DE ENTREGA` em `EstabelecimentoHomePage.tsx` alterado para `flex-col sm:flex-row` (`w-full sm:flex-1 min-w-0` + `w-full sm:w-auto shrink-0`), eliminando corte do botão `Designar Entregador` em 360px–393px.
- **Testes & SW `v83`:** nova suíte [hmlPixSimAndMobileUxOverlays.test.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/test/hmlPixSimAndMobileUxOverlays.test.tsx); SW **`v83`** (`ubt-v83-prod-20261216` / `/sw.js?v=20261216_v83`).


### v1.51.2 — Fix P0 Erro 500 no Simular PIX HML + Refinamentos do Cardápio (`+ Outros`, `font-sans`, Accordion, Categorias Múltiplas e Checkboxes de Tamanhos) (`v1.51.2-fix-hml-pix-500-and-pizza-menu-refinements`) — **EXCLUSIVO HOMOLOGAÇÃO (`main` / `xqujubbqcfqxkfczbidq`)**
- **Correção P0 `HTTP 500` em `handleSimulateHmlDeliveryPixApproval` ([payment-gateway/index.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/supabase/functions/payment-gateway/index.ts)):**
  - Causa raiz no pedido `#D79B6D33`: consulta da coluna inexistente `application_fee` (real: `application_fee_amount`) em `pagamentos_split` caía no ramo `else`, que invocava funções inexistentes `roundCents` / `computeSplitAmounts` e 11 nomes legados de colunas (`prestador_id`, `prestador_amount`, etc.);
  - Alinhado 100% a `roundMoney`, `fetchSplitConfig`, `calculateSplitAmounts` e colunas reais de `pagamentos_split`, com geração automática de `delivery_pin` se ausente e retorno diagnóstico seguro (`error_step`/`detail`) exclusivo em HML (implantada apenas em `xqujubbqcfqxkfczbidq`, mantendo trava `403` contra `bfqidoduceusbqlnrsol`).
- **DDL Pura em HML + Script Fail-Closed de Exemplos `Outros` ([20261216020000_pizza_menu_multicat_sizes_and_outros_desc.sql](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/supabase/migrations/20261216020000_pizza_menu_multicat_sizes_and_outros_desc.sql), [seed-hml-pizza-outros.mjs](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/scripts/hml/seed-hml-pizza-outros.mjs)):**
  - Adicionadas `categorias_sabor text[]` e `tamanhos_disponiveis text[]` em `prestador_pizza_cardapio_config` e `descricao text` em `prestador_pizza_bebidas` (dry-run `ROLLBACK` + apply exclusivo HML);
  - Injetados `"Bombom Sonho de Valsa"` (`R$ 4,50`) e `"Copos descartáveis"` (`R$ 5,00`) na `Teste Pizzaria` exclusivamente em HML via script fail-closed.
- **Refinamentos de Cardápio & Editores ([PrestadorPizzaCardapioPage.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/pages/PrestadorPizzaCardapioPage.tsx), [PizzaStructuredItemModal.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/components/menu/PizzaStructuredItemModal.tsx), [pizzasCatalog.ts](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/lib/pizzasCatalog.ts)):**
  - 4 botões **`+ Sabor`**, **`+ Borda`**, **`+ Bebidas`**, **`+ Outros`** (`grid-cols-2 sm:grid-cols-4`) e seletor **`Mostrar`** em **`font-sans`** limpa com peso reduzido (`font-medium`/`font-semibold`), mais editor estruturado de `Outros` (3 boxes);
  - **`Card resumido`** e **`Card simples`** exibem apenas `ON / OFF` + botão accordion (`Abrir`/`Fechar`) que expande inline os detalhes e as ações `Editar`, `Duplicar` e `Excluir`;
  - Editor de **Sabor** suporta **múltiplas categorias simultâneas** (multi-select ON/OFF) e **checkbox individual por tamanho** (`Broto`, `Média`, `Grande`, `Família`), ocultando o valor de tamanhos desmarcados e bloqueando `Salvar` se nenhum tamanho estiver marcado.
- **Testes & SW `v84`:** expandidas as suítes [pizzaMenuUxRedesign.test.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/test/pizzaMenuUxRedesign.test.tsx) e [hmlPixSimAndMobileUxOverlays.test.tsx](file:///c:/Users/MacInBox/Documents/profissional/ubt/pwa/src/test/hmlPixSimAndMobileUxOverlays.test.tsx); SW **`v84`** (`ubt-v84-prod-20261216` / `/sw.js?v=20261216_v84`).


---

### v1.52.0 — Reestruturação Operacional de Delivery (Pizzaria 4 Abas + Modal 2 Etapas, `Config` + `Gerenciar` 3 Abas), Recebimento Direto na Home do Entregador, Financeiro Admin + Persistência do Split `17,50% / 82,50%`, Switcher HML em `localStorage` e Refinamento Final do Cardápio (`v1.52.0-delivery-ops-entregador-financeiro-split-persistence-and-hml-switcher`)
- **Trava Estrita de Ambiente:** aplicado **EXCLUSIVAMENTE em Homologação (`main` / `xqujubbqcfqxkfczbidq`)** — branch `prod` e projeto Produção (`bfqidoduceusbqlnrsol`) **100% intocados**.
- **Banco de Dados & Split HML (`20261216030000_v152_delivery_ops_previsao_retirada.sql` + `scripts/hml/apply-hml-split-1750.mjs`):**
  - Migration **100% DDL pura** (zero seeds, validada com `BEGIN; ... ROLLBACK;` + aplicada somente em HML) adicionando `previsao_retirada_minutos integer` e `previsao_retirada_em timestamptz` em `public.pizza_pedidos` e `public.adega_pedidos`;
  - Script fail-closed `scripts/hml/apply-hml-split-1750.mjs` (aborta com `exit 1` se detectar Produção) persistindo e sincronizando `15,00%` UBT líquido + `5 × 0,50%` = **`17,50%` UBT / `82,50%` Parceiro** + **`4,99%` Gross-up Cartão** em `public.platform_financial_settings` e `public.nfse_config_fiscal.taxa_intermediacao_padrao_pct = 17.50`.
- **Tradução 100% PT-BR de Status (`src/lib/orderStatusPtBr.ts`, `AppHome.tsx`, `EstabelecimentoHomePage.tsx`, `EstabelecimentoGerenciarPage.tsx`):**
  - Helper canônico `formatOrderStatusPtBr(status)` eliminando status técnicos em inglês (`out_for_delivery` → `Saiu para entrega`, `preparing` → `Em preparo`, `ready_for_pickup` → `Pronto`, `pending` → `Aguardando pagamento`, `confirmed`/`paid` → `Confirmado`, `completed`/`delivered` → `Entregue`, `cancelled` → `Cancelado`).
- **Estabelecimento — `Config` na `BottomNav` + `Gerenciar` em 3 Abas (`EstabelecimentoBottomNav.tsx`, `EstabelecimentoConfigPage.tsx`, `EstabelecimentoGerenciarPage.tsx`, `App.tsx`):**
  - Adicionado item **`Config`** (`/app/estabelecimento/:id/config`) na `EstabelecimentoBottomNav` contendo Dados do Estabelecimento, Dados Financeiros & Recebimento (PIX / Mercado Pago, RBAC estrito `gestao` edita / `gerencia` somente leitura) e Notificações & Sair;
  - `EstabelecimentoGerenciarPage.tsx` reorganizada em **3 abas limpas** (`Operação`, `Equipe`, `Extrato`) com tamanhos padrão `Broto` e `Grande` + botão `+ Adicionar` para `Média` e `Família`.
- **Pizzaria Home — 4 Abas (`Fila` | `Prontas` | `Entrega` | `Finalizados`) + Modal Bottom-Sheet de 2 Etapas (`EstabelecimentoHomePage.tsx`, `EstabelecimentoPrepDispatchModal.tsx`, `PizzaPedidoPage.tsx`):**
  - Card enxuto na `Fila` abrindo o modal de 2 etapas ao clicar em `Iniciar Preparo`: Etapa 1 (Comanda Completa + WhatsApp + Impressão térmica 58mm/80mm `@media print` / Web Bluetooth/USB) e Etapa 2 (`Retirada` com previsão em horas/minutos refletida em tempo real em `PizzaPedidoPage.tsx`, ou `Entrega` com lista clicável de entregadores disponíveis);
  - `SHOW_MOTOTAXI_DISPATCH_CTA = false` oculta temporariamente `"Chamar Mototaxista UBT"`.
- **Entregador — Recebimento Direto na Home (`PrestadorHome.tsx`, `EntregadorHomeIncomingSection.tsx`):**
  - Adicionado `pt-12` no topo da `PrestadorHome` para livrar a pílula `"Informar problemas"`;
  - Assinatura Realtime + polling abaixo de `Recebendo Pedidos...` com alerta sensorial (`tangara-dancarino.mp3`), `Aceitar Entrega` / `Recusar` e fila ativa (`Abrir rota`, `Confirmar PIN`) direto na Home.
- **Financeiro Admin & `payment-gateway` (`AdminFinanceiroPage.tsx`, `AdminSplitPage.tsx`, `supabase/functions/payment-gateway/index.ts`):**
  - Corrigida visibilidade de pedidos pagos posteriormente (ex.: `#D79B6D33`) usando data efetiva de liquidação (`updated_at || created_at`);
  - Chips de período em **Dark Gamer/Bet** com **`Hoje`** em 1º lugar; KPIs dinâmicos lendo `platform_financial_settings`; `Split & Simulador` com persistência real no banco + sincronização em `nfse_config_fiscal`;
  - `payment-gateway` (implantada **somente em HML**) corrigida para usar `platform_financial_settings` como fonte primária (sem ser sobrescrita por `nfse_config_fiscal`).
- **Switcher HML Persistente & Cardápio Final (`hmlOnlyGate.ts`, `HmlHeaderAvatarButton.tsx`, `PrestadorPizzaCardapioPage.tsx`, `PizzaStructuredItemModal.tsx`):**
  - `founder_switch_token` migrado para `localStorage` com TTL de 8h + evento `ubt:hml-token-changed` (mantendo 100% fail-closed em Produção);
  - Removido `"Card simples"` de `Mostrar` (mantendo apenas `Card completo` e `Card resumido`); novos sabores abrem com `Broto` e `Grande` por padrão + `+ Adicionar tamanho` para `Média`/`Família`.
- **Service Worker & Testes:** SW atualizado para **`v85`** (`ubt-v85-prod-20261216` / `/sw.js?v=20261216_v85` / `feedbackContextTracker.ts` `v1.52.0`/`v85`) e nova suíte `src/__tests__/v152DeliveryOpsFinanceiroAndHmlSwitcher.test.tsx`.


---

### v1.52.1 — Hotfix Cirúrgico HML: Alertas no Config da Loja, Broto/Grande nos Itens Atuais, Nome Real em Equipe, Touch Drag/Swap em Meias-Pizzas, Extrato do Entregador, Cartão HML + Copy Dinâmica, CPFs Módulo 11 e % Real no Financeiro (`v1.52.1-hml-ops-fixes-dnd-driver-ledger-card-and-cpf`)
- **Trava Estrita de Ambiente:** aplicado **EXCLUSIVAMENTE em Homologação (`main` / `xqujubbqcfqxkfczbidq`)** — branch `prod` e projeto Produção (`bfqidoduceusbqlnrsol`) **100% intocados**.
- **1. Alertas no Config da Loja (`LgpdGuard.tsx`, `App.tsx`, `EstabelecimentoConfigPage.tsx`, `ConfigNotificacoesPage.tsx`):**
  - Liberada rota `/app/config/notificacoes` em `LgpdGuard.tsx`, adicionada rota dedicada `/app/estabelecimento/:id/config/notificacoes` e embutidos os 3 toggles sensoriais + `Testar Alertas Agora` direto em `EstabelecimentoConfigPage.tsx` (zero redirect para Home, `pt-12` no topo).
- **2. Tamanhos Padrão `Broto` e `Grande` nos Itens & Loja Atuais (`scripts/hml/normalize-hml-pizza-default-sizes.mjs`, `EstabelecimentoGerenciarPage.tsx`, `PrestadorPizzaCardapioPage.tsx`):**
  - Script fail-closed atualizou `Teste Pizzaria` + 68 sabores em HML para `['broto', 'grande']`; `Gerenciar > Operação` diferencia visualmente `Média`/`Família` opcionais desmarcados e os cards do Cardápio exibem apenas tamanhos efetivamente ativos na loja/sabor.
- **3. Nome Real em `Gerenciar > Equipe` (`EstabelecimentoGerenciarPage.tsx`):**
  - Lookup batch em `public.usuarios` / `public.profiles` via `estabelecimento_memberships.user_id` substituindo fragmentos de UUID (`#5762b708`) pelo nome completo + contato discreto e corrigindo espaçamento `"Equipe Vinculada" + badge`.
- **4. Drag'n Drop & Swap Touch de Meias-Pizzas (`PizzaStep3ReorderBoard.tsx`, `PizzaCatalogPage.tsx`):**
  - Eliminado closure stale no arraste touch via `pointerGhostRef`/`dragOverSlotKeyRef`, reforçado `touch-action: none` + destaque esmeralda de 1 toque `"Toque em outra metade ou pizza para trocar"`, e adicionado `pt-12` no cabeçalho da montagem de pizza.
- **5. Extrato do Entregador (`GerenciarPage.tsx`):**
  - Incluído `entregador_user_id.eq.${user.uid}` em `pizza_pedidos` e `adega_pedidos`, contabilizando o frete das entregas finalizadas (`completed`/`delivered`) como `entrada` confirmada em `Gerenciar` + `pt-12` no header.
- **6. Pagamento com Cartão HML + Copy Dinâmica + Chip HML (`payment-gateway/index.ts`, `CheckoutUniversal.tsx`, `CheckoutPriceTransparencyCard.tsx`, `HmlPersonaSwitcherHost.tsx`):**
  - Isolamento por `user_id` em `mp_customer_wallets` (removido vazamento de carteira sandbox de `hml.cliente@ubt.com.br`), geração garantida de `delivery_pin` na aprovação por cartão, fallback determinístico HML-only para cartão teste `APRO`, `toast.error` + auto-scroll no erro;
  - Substituído `"90% líquidos"` hardcoded por percentual líquido dinâmico (`82,5%`) em `CheckoutPriceTransparencyCard.tsx`;
  - Pílula flutuante HML reposicionada em `top-2.5 left-3` (e oculta onde já existe avatar switcher no header).
- **7. CPFs/CNPJs Módulo 11 Válidos nas 14 Personas HML (`scripts/hml/seed-hml-personas.mjs`):**
  - Adicionados geradores/validadores Módulo 11 e atualizadas todas as personas em HML (`hml.cliente@ubt.com.br` → `11122233396`) em `usuarios`, `profiles` e `auth.users`, eliminando `[E0206]` na SEFIN.
- **8. Percentual Efetivo Real em `/admin/financeiro` (`AdminFinanceiroPage.tsx`):**
  - Substituído `"Total 10%:"` fixo pelo percentual efetivo real de cada lançamento (`Total 17,5%:` nos novos, `Total 10%:` nos anteriores).
- **Service Worker & Testes:** SW atualizado para **`v86`** (`ubt-v86-prod-20261216` / `/sw.js?v=20261216_v86` / `feedbackContextTracker.ts` `v1.52.1`/`v86`) e nova suíte `src/__tests__/v1521HmlOpsFixesDndDriverLedgerCardAndCpf.test.tsx`.


---

### v1.52.2 — Micro-Hotfix HML: TTL de 30 Dias + Fallback de Reautenticação no Switcher HML e Percentual Real Sobre Base de Produtos + Fechamento Contábil Visual em `/admin/financeiro` (`v1.52.2-hml-switcher-ttl-and-financeiro-card-display`)
- **Trava Estrita de Ambiente:** aplicado **EXCLUSIVAMENTE em Homologação (`main` / `xqujubbqcfqxkfczbidq`)** — branch `prod` e projeto Produção (`bfqidoduceusbqlnrsol`) **100% intocados**. **ZERO migration SQL.**
- **1. Fim do Sumiço do Switcher HML Após 8h (`supabase/functions/hml-persona-switcher/index.ts`, `src/lib/hmlOnlyGate.ts`, `HmlHeaderAvatarButton.tsx`, `HmlPersonaSwitcherHost.tsx`, `HmlPersonaSwitcherModal.tsx`):**
  - Aumentado TTL do `founder_switch_token` de `8h` para **30 dias (`30 * 24 * 60 * 60`)** na Edge Function `hml-persona-switcher` (implantada **somente em `xqujubbqcfqxkfczbidq`**) e no frontend (`HML_FOUNDER_SWITCH_TOKEN_TTL_MS`), renovando automaticamente a cada troca;
  - Adicionado `shouldShowHmlHeaderSwitcher(email)` reconhecendo as 14 `KNOWN_HML_PERSONA_EMAILS` em Homologação (mantendo `isHmlFounderSwitcherEnabled` estrito e `false` 100% fail-closed em Produção): caso o token expire em HML, o botão âmbar continua visível no header e abre banner explícito com botão **`Reautenticar como Fundador`** → `/login`.
- **2. Percentual Real Sobre Base de Produtos & Fechamento Contábil Visual em `/admin/financeiro` (`src/pages/admin/AdminFinanceiroPage.tsx`):**
  - Criado helper puro `computeEffectiveUbtFeePercent(...)` e lookup auxiliar não-bloqueante em `pagamentos_split` (`taxa_ubt_pct_aplicada`, `subtotal_produtos`, `taxa_entrega`, `card_fee_amount`), corrigindo pedidos com frete + cartão (ex.: `#FDD38711`, `R$ 124,00` produtos + `R$ 12,00` frete + `R$ 7,14` cartão) de `Total 15,2%` para **`Total 17,5%: R$ 21,70`** (preservando `Total 10%` nos pedidos legados);
  - Adicionado subtexto **`Taxa cartão (MP): R$ X,XX`** (quando `> 0`) no card `Volume Total (GMV)` e card dedicado **`Padrinhos (1,0%)`** (`0,5% Cliente + 0,5% Vendedor`) na grade da Visão Geral, fechando visualmente `GMV = Taxa UBT Total + Repassado Prestadores + Taxa Cartão (MP)`.
- **Service Worker & Testes:** SW atualizado para **`v87`** (`ubt-v87-prod-20261217` / `/sw.js?v=20261217_v87` / `feedbackContextTracker.ts` `v1.52.2`/`v87`) e nova suíte `src/__tests__/v1522HmlSwitcherTtlAndFinanceiroCardDisplay.test.tsx`.


---

### v1.52.3 — Micro-Release HML: Côco & Cia Real-Time em Campo (Fix Flood `reverseGeocode`, Screen Wake Lock & Telemetria Ao Vivo no Admin) (`v1.52.3-coco-realtime-field-wakelock-and-admin-telemetry`)
- **Trava Estrita de Ambiente:** aplicado **EXCLUSIVAMENTE em Homologação (`main` / `xqujubbqcfqxkfczbidq`)** — branch `prod` e projeto Produção (`bfqidoduceusbqlnrsol`) **100% intocados**. **ZERO migration SQL, ZERO alteração de Edge Functions.**
- **1. Eliminação de Flood de `reverseGeocode` em Rota (`src/hooks/useGeolocation.ts`, `src/pages/CocoOnlinePage.tsx`):**
  - Adicionada opção retrocompatível `skipReverseGeocode?: boolean` (default `false`) + campos `accuracy` e `timestamp` em `useGeolocation`; `CocoOnlinePage` passa `{ skipReverseGeocode: true }`, eliminando chamadas desnecessárias de geocodificação durante todo o trajeto do caminhão.
- **2. Screen Wake Lock + Aviso de Tela Aberta (`src/pages/CocoOnlinePage.tsx`):**
  - Solicitação automática de `navigator.wakeLock?.request("screen")` ao ficar ONLINE, re-aquisição automática no evento `visibilitychange` ao retornar ao primeiro plano e liberação ao ficar OFFLINE/desmontar;
  - Card de telemetria em campo exibindo `GPS ativo · último envio há Xs` (ticker 1s), badge **`Tela mantida acesa`** e orientação clara para manter a tela aberta no painel do caminhão.
- **3. Telemetria Ao Vivo no Admin (`src/lib/cocoGpsInference.ts`, `src/pages/admin/AdminCocoMapa.tsx`, `src/pages/admin/AdminCocoPage.tsx`):**
  - `/admin/coco/mapa-operacional`: exibe **Último sinal GPS** relativo (ticker 1s), alerta **`Sinal GPS parado (>2 min)`**, distância até o ponto aguardando mais próximo, sincronização automática de `selectedCaminhao`/`selectedPonto` via Realtime e filtros rápidos (`Aguardando` | `Inferidos hoje` | `Não coletado`) com pins/badges diferenciados para **`NÃO HOUVE COLETA`** e **`Coletado (GPS)`**;
  - `/admin/coco`: adicionada assinatura Realtime em `coco_caminhoes`/`coco_pontos` (badge `Ao vivo`) e correção de badges (`Não coletado (pós-18h)` em vermelho e `Coletado (GPS) · Xm` em esmeralda).
- **Service Worker & Testes:** SW atualizado para **`v88`** (`ubt-v88-prod-20261217` / `/sw.js?v=20261217_v88` / `feedbackContextTracker.ts` `v1.52.3`/`v88`) e nova suíte `src/test/v1523CocoRealtimeFieldWakeLockAndAdminTelemetry.test.tsx`.


---

### v1.52.4 — Release HML: Painel do Caminhão Côco & Cia em 3 Abas (`Coletar` | `Coletados` | `Rota do dia`), Reordenação Viva por GPS com Histerese e Baixa Manual vs Automático (GPS) (`v1.52.4-coco-truck-3-tabs-gps-reordering-and-manual-confirm`)
- **Trava Estrita de Ambiente:** aplicado **EXCLUSIVAMENTE em Homologação (`main` / `xqujubbqcfqxkfczbidq`)** — branch `prod` (`1b6a1830`) e projeto Produção (`bfqidoduceusbqlnrsol`) **100% intocados**. **ZERO migration SQL, ZERO alteração de Edge Functions.**
- **1. 3 Abas Operacionais com Contadores Ao Vivo (`CocoOnlinePage.tsx`):**
  - Preservados intactos o toggle Online/Offline, Screen Wake Lock, telemetria GPS (`skipReverseGeocode: true`) e aviso de tela aberta da `v1.52.3`;
  - Área operacional organizada em **`Coletar`** (pendentes + `nao_coletado`), **`Coletados`** (concluídos hoje em `America/Sao_Paulo`) e **`Rota do dia`** (agenda oficial `07.2025`).
- **2. Reordenação Viva por GPS com Histerese (`sortCocoPointsByTruckProximity` em `src/lib/cocoGpsInference.ts`):**
  - Distância Haversine ao vivo, prioridade para pontos na **mesma rua** quando `≤ 300 m`, badge esmeralda **`Próximo`** (`≤ 250 m`) e **histerese anti-pulo (`≥ 25 m`)** impedindo trocas instáveis por ruído de GPS durante o toque.
- **3. Baixa Manual Explícita (`Confirmar coleta`) & Distinção Visual Nítida (`CocoOnlinePage.tsx`, `AdminCocoPage.tsx`, `AdminCocoMapa.tsx`):**
  - Botão **`Confirmar coleta`** executa `UPDATE public.coco_pontos` gravando `status = 'coletado'`, **`coleta_inferida = false`**, `coletado_at`, `coletado_por`, `coletado_por_nome`, `caminhao_id` e `nao_houve_coleta = false` (colunas e RLS `coco_pontos_update_restricted` confirmadas no schema real);
  - Aba **`Coletados`** exibe resumo de auditoria **`X por GPS · Y manuais`** e diferencia visualmente **Coleta Manual** (faixa lateral/borda âmbar + badge **`✋ Coleta Manual`** + `Confirmada manualmente às HH:mm`) de **Coleta GPS** (faixa lateral esmeralda + badge **`📡 Automático (GPS)`** + distância + `Inferida por GPS às HH:mm`);
  - Reflexo sincronizado em `/admin/coco` e `/admin/coco/mapa-operacional` com badge/pin âmbar **`✋ Manual`** vs esmeralda **`Coletado (GPS)`**.
- **4. Aba `Rota do dia` (`07.2025`) com Progresso Ao Vivo e Filtro por Bairro:**
  - Lista os bairros e turnos do dia da semana atual (`America/Sao_Paulo`) com contagem ao vivo (`X para coletar · Y coletados`) e filtro rápido em 1 toque para a aba `Coletar`.
- **Service Worker & Testes:** SW atualizado para **`v89`** (`ubt-v89-prod-20261217` / `/sw.js?v=20261217_v89` / `feedbackContextTracker.ts` `v1.52.4`/`v89`) e nova suíte `src/test/v1524CocoTruck3TabsGpsReordering.test.tsx`.


---

### v1.53.0 — Fase 1 Redesign de Adegas Exclusivo em Homologação: Desbloqueio RLS Vitrine, App-Compras (Multi-select, OrderBy, Combos, Número Manual), App-Vendas (Accordions Fechados, Construtor de Combos, Preço Médio) e Extrato com Recibo, NFS-e PDF e WhatsApp (`v1.53.0-adegas-hml-unlock-compras-vendas-combos-and-extrato`)
- **Trava Estrita de Ambiente:** aplicado **EXCLUSIVAMENTE em Homologação (`main` / `xqujubbqcfqxkfczbidq`)** — branch `prod` (`f2d81166`) e projeto Produção (`bfqidoduceusbqlnrsol`) **100% intocados**.
- **1. Banco de Dados — Migration 100% DDL Pura (`20261218010000_adega_combos_itens_and_rls_unlock.sql` — SOMENTE HML):**
  - Adicionadas colunas `combo_itens jsonb NOT NULL DEFAULT '[]'::jsonb`, `produto_padrao_id uuid` e `nome_normalizado text` em `public.prestador_adega_cardapio_config` (e `combo_itens` / `nome_normalizado` em `public.adega_catalogo_itens`) + índices para cálculo de preço médio;
  - **Desbloqueio RLS da Vitrine (`prestador_adega_select_own_admin_or_public_online`):** causa raiz identificada da Premissa #2 (`prestador_adega` possuía apenas `user_id = auth.uid() OR is_admin()`, bloqueando clientes comuns como `#3 Cliente Morador` na vitrine `/app/adegas`). Alinhada em paridade exata com `prestador_pizza` (`OR (kyc_status = 'approved' AND online = true)`);
  - Adicionadas políticas RLS de leitura para estabelecimentos em `adega_pedido_itens`, `nfse_emissoes` e `storage.objects` (`bucket_id = 'nfse-docs'`), viabilizando Recibo e download da DANFSe PDF diretamente no Extrato;
  - Dry-run atômico `BEGIN; ... ROLLBACK;` (`DRY_RUN_EXIT=0`) + apply em HML (`APPLY_EXIT=0`).
- **2. Ativação Operacional da `Teste Adega` Exclusiva HML (`scripts/hml/seed-hml-adega-ops.mjs`):**
  - Script com trava fail-closed contra `bfqidoduceusbqlnrsol` e domínios de Produção garantindo `Teste Adega` ativa/online, `#5 Estabelecimento Adegas` (`gestao`) e `#6 Entregador Delivery` (`prestador`) vinculados, normalização de nomes, promoções ativas e **3 Combos estruturados** com `combo_itens` reais.
- **3. App-Compras (`src/lib/adegasCatalog.ts`, `AdegaCatalogPage.tsx`, `AdegaCarrinhoPage.tsx`):**
  - Chips **multi-select ON/OFF** combináveis (`Alcoólicas`, `Não Alcoólicas`, `Gelos & Churrasco`, `Snacks & Doces`, `Tabacaria` + `Promoções` e `Combos`), controle direto **`A–Z` / `Z–A`** + popover `Ordenar`, barra de busca na base do bloco de filtros;
  - Cards com breakdown detalhado dos itens de **Combo** + badge automático de economia (`Economize R$ X · Y% OFF`) e badge **`Promoção`** (`de R$ X por R$ Y`);
  - Carrinho (`AdegaCarrinhoPage.tsx`): campo explícito obrigatório **`Número * (manual)`** (`adega-numero-input`) aliado ao GPS (`reverseGeocode`) + complemento/referência.
- **4. App-Vendas (`PrestadorAdegaCardapioPage.tsx`, `AdegaComboBuilderModal.tsx`, `AdegaMenuWizardModal.tsx`):**
  - Grupos/accordions iniciam **FECHADOS por padrão** com contador `ativos/total`, expandindo sob clique ou automaticamente ao buscar;
  - Chips multi-select ON/OFF (`Seções`, `Combos`, `Promoções`) + OrderBy **`A–Z` / `Z–A`**;
  - Botão **`+ Combo`** ao lado de **`+ Produto`** abrindo `AdegaComboBuilderModal` (`max-h-[90dvh]`) com seletor de 2+ itens do próprio cardápio, soma automática dos itens avulsos, preço do combo, toggle Promoção e cálculo automático de economia (`Economize R$ X · Y% OFF`);
  - Card de **Preço Médio nas Adegas da UBT** em tempo real na criação e edição (`AdegaMenuWizardModal.tsx`), com fallback `"Produto inédito — sem média cadastrada ainda"`.
- **5. Extrato do Estabelecimento (`src/lib/establishmentReceipt.ts`, `EstabelecimentoGerenciarPage.tsx`):**
  - Para cada pedido pago em `Gerenciar > Extrato`: **Modal de Recibo** completo (download `.txt` + impressão), botão **`Baixar NFS-e (PDF)`** via signed URL no bucket `nfse-docs` (ou badge discreto `NFS-e pendente` / `Não emitida`) e botão **`Enviar via WhatsApp`** abrindo `https://wa.me/55...` com resumo formatado + link/chave NFS-e (e toast amigável quando sem telefone).
- **Service Worker & Testes:** SW atualizado para **`v90`** (`ubt-v90-prod-20261218` / `/sw.js?v=20261218_v90` / `feedbackContextTracker.ts` `v1.53.0`/`v90`) e nova suíte `src/test/v1530AdegasComprasVendasCombosAndExtrato.test.tsx`.


---

### v1.53.1 — Fase 2 Redesign de Adegas + Precificação Bidirecional Bruto ↔ Líquido (Adegas e Pizzas): Admin Padrão & Novos/Homólogos, Equipe por Estabelecimento e Dashboard com RBAC `super_admin` (`v1.53.1-admin-adegas-homologos-dashboard-and-bruto-liquido`)
- **Trava Estrita de Ambiente:** aplicado **EXCLUSIVAMENTE em Homologação (`main` / `xqujubbqcfqxkfczbidq`)** — branch `prod` (`f2d81166`) e projeto Produção (`bfqidoduceusbqlnrsol`) **100% intocados**. **ZERO migration SQL** (reaproveitados `produto_padrao_id` e `nome_normalizado` da `v1.53.0`; preço líquido derivado ao vivo de `platform_financial_settings`).
- **1. Precificação Bidirecional `Bruto (Cliente) ↔ Líquido (Estabelecimento)` (`src/lib/splitPriceCalculator.ts`, `src/hooks/useActivePlatformSplit.ts`, `src/components/SplitBrutoLiquidoInputs.tsx`):**
  - Leitura dinâmica de `ubt_total_fee_percent` / `parceiro_percent` em `public.platform_financial_settings` (com cache leve em memória e fallback `17,50%` / `82,50%`);
  - Funções puras `grossToNetPrice` e `netToGrossPrice` com arredondamento financeiro exato (2 casas) e componente `SplitBrutoLiquidoInputs` (modos padrão e compacto);
  - Integrado nos 4 pontos: **App Gestor Adega** (`AdegaMenuWizardModal.tsx` e `AdegaComboBuilderModal.tsx`), **App Gestor Pizzaria** (`PizzaStructuredItemModal.tsx` em cada tamanho ativo + Borda/Bebida/Outros), **Admin Adegas** (Catálogo Padrão + Modal de Homólogos) e **Admin Pizzas** (`PizzaMenuWizardModal.tsx`).
- **2. Admin Adegas — Cardápio em 2 Abas (`Padrão` & `Novos` com Sanitizador de Homólogos — `src/lib/adegaHomologosSanitizer.ts`, `src/pages/admin/AdminAdegasProdutosPage.tsx`):**
  - **Aba `Padrão`:** chips multi-select ON/OFF (`Seções`, `Combos`, `Promoções`, `Ativos`/`Inativos`), **Preço Médio** real (bruto + líquido estimado), **Unidades Vendidas** agregadas (incluindo homólogos vinculados) e exatamente 4 ações (**`Editar`**, **`ON/OFF`**, **`Ver Adegas`**, **`Excluir`** em modal Dark Gamer/Bet);
  - **Aba `Novos`:** agrupamento determinístico de homólogos (`"Heineken 600 ml"`, `"Cerveja Heineken 600ml"`, `"HEINEKEN 600ML"` → `"Heineken 600ml"`), exibindo Qtd. Adegas, Unidades Vendidas, Preço Médio e ação **`Add ao cardápio Padrão`** com modal de mesclagem que atualiza `produto_padrao_id`/`nome_normalizado` preservando o preço individual de cada Adega.
- **3. Admin Adegas — Equipe por Estabelecimento (`src/pages/admin/AdminAdegasEquipePage.tsx` em `/admin/adegas/colaboradores`):**
  - Filtro por Estabelecimento (`Todos os estabelecimentos` + cada Adega), papel/cargo (`Gestor`, `Gerente`, `Colaborador`, `Entregador`) e busca, exibindo nomes reais dos funcionários, loja vinculada e contato.
- **4. Admin Adegas — Dashboard Analítico & Financeiro (`src/pages/admin/AdminAdegasDashboardPage.tsx` em `/admin/adegas/dashboard`):**
  - Filtros de período (`Hoje` | `Últimos 7 dias` | `Último mês` | `Último ano` | `Todo o período`), KPIs operacionais/financeiros, **blindagem RBAC fail-closed (`super_admin` ONLY)** na fatia financeira da UBT (`Taxa UBT Total / Base NFS-e`, `UBT Líquido` e composição do split), Top 10 Campeões, Bottom 10 Piores Vendas, Dias e Horários Mais Lucrativos (`America/Sao_Paulo`), Mix PIX/Cartão, Entrega/Retirada e Participação de Combos & Promoções.
- **Service Worker & Testes:** SW atualizado para **`v91`** (`ubt-v91-prod-20261220` / `/sw.js?v=20261220_v91` / `feedbackContextTracker.ts` `v1.53.1`/`v91`) e nova suíte `src/test/v1531AdminAdegasHomologosDashboardAndBrutoLiquido.test.tsx`.

- **2026-12-20 (`v1.54.0-barcos-schema-kyc-admin-and-operational-map` — Fase 1 da Nova Categoria `Barcos` Exclusiva em Homologação `main` / `xqujubbqcfqxkfczbidq`):**
  - **Migration 100% DDL Pura (`supabase/migrations/20261220010000_barcos_category_schema_rls_realtime.sql`):** criadas `public.barco_embarcacoes` (tipos `lancha`, `escuna`, `voadeira`, `chatinha`, `flexboat`, `veleiro_catamara`, `trainera_bote`, `outro`, KYC náutico TIE/TIEM + habilitação + lotação min/max + modalidades Passeio/Táxi Boat/Encomenda + telemetria GPS `lat/lng/heading/speed_knots/gps_updated_at`), `public.barco_roteiros` (paradas, horários, dias, min/max pax, Individual, Grupo Fechado e `combos jsonb`) e `public.barco_reservas` (Passeio/Táxi Boat/Encomenda, quórum, PIN, split financeiro e status), índices, RLS estrita via `public.is_admin()` e publicação Realtime (`supabase_realtime`) para `barco_embarcacoes` e `barco_reservas`. Validada com dry-run atômico `ROLLBACK` e aplicada exclusivamente em HML.
  - **Regras Náuticas Puras (`src/lib/barcosCatalog.ts`):** catálogos `BOAT_TYPES` e `UBATUBA_BOARDING_POINTS` (8 píeres oficiais de Ubatuba), `calculateBarcoBookingPrice` (Individual, Grupo Fechado e Combos com economia automática), `evaluatePasseioQuorum` e `formatBoatGpsStatus` (detecção de sinal GPS parado > 2 min).
  - **Painel Admin `Barcos` — 5 Rotas Sem Módulo de Equipe (`AdminLayout.tsx`, `accessControl.ts`, `App.tsx`):**
    - Grupo `Barcos` (ícone `Anchor`) inserido em ordem alfabética entre `Arte & Cultura` e `Carros` com exatamente 5 rotas (ZERO Equipe/colaboradores): `/admin/barcos` (`AdminBarcosDashboardPage.tsx` com blindagem RBAC fail-closed exibindo a fatia financeira UBT somente para `super_admin`), `/admin/barcos/embarcacoes` (`AdminBarcosEmbarcacoesPage.tsx` — fila de KYC Náutico + edição com `SplitBrutoLiquidoInputs`), `/admin/barcos/roteiros` (`AdminBarcosRoteirosPage.tsx` — Individual, Grupo Fechado e Combos com `SplitBrutoLiquidoInputs`), `/admin/barcos/reservas` (`AdminBarcosReservasPage.tsx` — monitor de quórum + reserva manual) e `/admin/barcos/mapa-operacional` (`AdminBarcosMapaPage.tsx` — `<UBTMap>` Realtime em `barco_embarcacoes` e `barco_reservas`, ticker 1s e alerta `Sinal GPS parado (>2 min)`).
  - **Seed Exclusivo HML (`scripts/hml/seed-hml-barcos.mjs`):** script isolado fora de migrations com trava fail-closed contra Produção (`bfqidoduceusbqlnrsol`), populando 3 embarcações (`Caiçara Express 28`, `Flecha das Couves`, `Maré Mansa` pendente KYC), 2 roteiros e 3 reservas de demonstração apenas em HML.
  - **Qualidade & SW:** nova suíte `src/test/v1540BarcosSchemaKycAdminAndOperationalMap.test.tsx`, Service Worker atualizado para `v92` (`ubt-v92-prod-20261220` / `v1.54.0`); `prod` (`bfqidoduceusbqlnrsol`) preservada 100% intacta.

- **2026-12-20 (`v1.54.1-barcos-app-compras-vendas-kyc-gps-and-checkout` — Fase 2 da Categoria `Barcos` Exclusiva em Homologação `main` / `xqujubbqcfqxkfczbidq`):**
  - **Migration 100% DDL Pura (`supabase/migrations/20261220020000_barcos_checkout_nfse_and_slot_occupancy.sql`):** colunas de pagamento/split/NFS-e em `barco_reservas`, expansão do CHECK `pagamentos_split_service_type_check` para `'barcos'`/`'barco'`, RPC `SECURITY DEFINER` sem PII `get_barco_roteiro_slot_occupancy` (vagas e quórum por saída) e RLS `nfse_emissoes_barco_participant_select`. Validada com dry-run `ROLLBACK` e aplicada apenas em HML.
  - **Ativação nas Homes & Persona HML (`AppHome.tsx`, `PrestadorHome.tsx`, `verticalFlags.ts`, `App.tsx`, `scripts/hml/seed-hml-barcos.mjs`):** card oficial `Barcos` (ícone `Anchor`) em ordem alfabética em Comprar (`/app/barcos`) e Vender (`/app/vender/barcos`); Persona `#10 — Ambulante (PF)` (`hml.ambulante@ubt.com.br`) vinculada como comandante titular de `Caiçara Express 28` e `Flecha das Couves` exclusivamente em HML.
  - **App-Vendas do Comandante (`src/pages/prestador/PrestadorBarcosPage.tsx` — SEM Equipe):** 4 abas (`Operação`, `Roteiros`, `Embarcação & KYC`, `Extrato`) com modo Online (`useGeolocation(isOnline, { skipReverseGeocode: true })` + `navigator.wakeLock.request("screen")` com re-aquisição em `visibilitychange`), fila Realtime com quórum e conclusão por PIN de 4 dígitos, CRUD de Roteiros/Combos e KYC Náutico com `SplitBrutoLiquidoInputs` e Extrato com Recibo, `Baixar NFS-e (PDF)` e WhatsApp.
  - **App-Compras do Passageiro/Remetente (`src/pages/BarcosDiscoveryPage.tsx`):** 3 abas (`Passeios`, `Táxi Boat`, `Encomendas`) + `Minhas Reservas` com filtros ON/OFF por tipo de embarcação/píer/combo/privativo, quórum ao vivo, seleção Individual / Combo (economia automática) / Grupo Fechado, PIN de confirmação e mapa ao vivo em embarque/navegação.
  - **CheckoutUniversal, `payment-gateway`, `nfse-order-dispatch` e `AdminFinanceiroPage`:** suporte completo a `service_type = 'barcos'` (PIX real, Simulador PIX HML com trava fail-closed HTTP 403 em Produção, Cartão sandbox/real com gross-up `4,99%`, split dinâmico `17,50% / 82,50%` gravado em `pagamentos_split`, categoria `Barcos` em `/admin/financeiro` e despacho NFS-e na conclusão). Edge Functions implantadas **apenas em HML** (`xqujubbqcfqxkfczbidq`).
  - **Testes & SW:** nova suíte `src/test/v1541BarcosAppComprasVendasKycGpsAndCheckout.test.tsx`, SW atualizado para `v93` (`ubt-v93-prod-20261220` / `v1.54.1`); `prod` (`bfqidoduceusbqlnrsol`) preservada 100% intocada.

- **2026-12-20 (`v1.54.2-barcos-coming-soon-lock` — Trava `Em breve` na Categoria `Barcos` Exclusiva em Homologação `main` / `xqujubbqcfqxkfczbidq`):**
  - **Feature Flag (`src/config/verticalFlags.ts`, `src/hooks/useVerticalFlags.tsx`):** categoria `barcos` marcada como `Em breve` (`enabled: false` / incluída em `NEW_COMING_SOON_KEYS`), preservando 100% do código, banco, migrations e Edge Functions para futura liberação.
  - **Bloqueio no App & Admin (`AppHome.tsx`, `PrestadorHome.tsx`, `AdminLayout.tsx`, `App.tsx`):** card `Barcos` mantido em ordem alfabética no bloco `Em breve` (desabilitado, sem navegação), guarda fail-closed `<VerticalRouteGuard vertical="barcos">` redirecionando acessos diretos em `/app/barcos` → `/app/home`, `/app/vender/barcos` & `/app/prestador/barcos` → `/app/prestador/home` e `/admin/barcos/*` → `/admin`, além do badge amarelo `Em breve` e bloqueio de expansão na sidebar do Admin.
  - **Testes & SW:** nova suíte `src/test/v1542BarcosComingSoonLock.test.tsx`, SW atualizado para `v94` (`ubt-v94-prod-20261220` / `v1.54.2`); ZERO migration SQL, ZERO deploy de Edge Function e `prod` (`bfqidoduceusbqlnrsol`) 100% intocada.

---

### Release `v1.54.3-pizzas-admin-dashboard-and-bruto-liquido-parity` (2026-12-20 · Exclusiva Homologação · SW `v95`)
- **Dashboard Analítico & Financeiro de Pizzas (`AdminPizzasDashboardPage.tsx` em `/admin/pizzas/dashboard`):** paridade integral com `AdminAdegasDashboardPage` utilizando as tabelas reais de Pizzas (`pizza_pedidos`, `pizza_pedido_itens`, `prestador_pizza`, `pizza_catalogo_itens`, `prestador_pizza_bordas`, `prestador_pizza_bebidas`), filtros de período (`Hoje`, `Últimos 7 dias`, `Último mês`, `Último ano`, `Todo o período` em `America/Sao_Paulo`), KPIs (GMV Bruto, Total de Pedidos, Ticket Médio com Líquido, Repasse Líquido às Pizzarias, Frete Total 100% Loja, Taxa de Conclusão e Pizzarias Ativas/Online), blindagem RBAC estrita `super_admin` fail-closed para Fatia Financeira UBT, Mix de Pagamento, Modalidade (Entrega vs Retirada), Distribuição por Tamanho/Tipo, Top 10 Campeões (Bruto + Líq.), Bottom 10 Piores Resultados (incluindo `0` vendas) e Dias/Horários mais lucrativos (Bruto + Líq.).
- **Equipe de Pizzarias (`AdminPizzasEquipePage.tsx` em `/admin/pizzas/colaboradores`):** espelho dedicado de `AdminAdegasEquipePage` com filtro por Estabelecimento (`categoria_principal IN ('pizzas', 'pizza', 'pizzaria')`), cargo, busca e nomes reais via `usuarios`/`profiles`.
- **Valor Bruto & Valor Líquido Dinâmicos (`useActivePlatformSplit` / `grossToNetPrice`) em Toda a Gestão de Pizzas:**
  - **Admin (`AdminPizzasProdutosPage.tsx`):** legenda do split vigente, exibição de Bruto + `Líq. R$ ...` no Preço Sugerido (com referência por tamanhos `Broto`/`Família`) e na Média dos Prestadores, além de nova coluna ordenável `Vendidos`;
  - **App Gestor (`PrestadorPizzaCardapioPage.tsx`):** micro-badge esmeralda `Líq. R$ ...` sob cada tamanho no `Card completo`, nos itens de Bordas/Bebidas/Outros e em linha compacta Bruto + Líquido no `Card resumido` (confirmado `SplitBrutoLiquidoInputs` bidirecional nos 4 editores de `PizzaStructuredItemModal.tsx`);
  - **Extrato da Loja (`EstabelecimentoGerenciarPage.tsx`):** corrigido bug HTTP 400 em `pizza_pedido_itens` (substituição da coluna inexistente `nome_snapshot` pelas colunas reais `tipo_item, tamanho, is_meio_a_meio, sabor_1_nome, sabor_2_nome, borda_nome`), leitura de `taxa_ubt_pct_aplicada`/`taxa_ubt_valor` e exibição clara de **Bruto**, **Taxa UBT** e **Líquido recebido** (com frete 100% loja) preservando Recibo, Baixar NFS-e (PDF) e WhatsApp.
- **Zero migration SQL, zero deploy de Edge Functions, zero alteração em `prod`/`bfqidoduceusbqlnrsol`.**

---

### Release `v1.55.0-menu-smart-import-photo-and-excel` (2026-12-20 · Exclusiva Homologação · SW `v96`)
- **Edge Function Segura de Visão IA (`supabase/functions/menu-ocr-import/index.ts` — implantada exclusivamente em HML `xqujubbqcfqxkfczbidq`):** valida JWT via `supabase.auth.getUser()` (rejeitando `401` anônimos), aceita de 1 a 5 fotos base64 (`pizzas | adegas | ambulantes`), utiliza `GEMINI_API_KEY` (Gemini Flash Vision) com fallback para `OPENAI_API_KEY` (`gpt-4o-mini`), sanitiza estritamente o JSON retornado e devolve `AI_VISION_KEY_MISSING` (HTTP `503`) de forma graciosa quando nenhuma chave de IA está cadastrada ainda.
- **Parser Client-Side Excel/CSV & Modelos (`src/lib/menuSpreadsheetParser.ts`):** leitura de `.xlsx`, `.xls` e `.csv` (separador `;` ou `,` e preços BR `R$ 54,90`), mapeamento automático + ajuste manual de colunas e download de Planilha Modelo (`.xlsx`) específica para cada vertical (`Pizzas`, `Adegas`, `Ambulantes`).
- **Motor Unificado de Match no Cardápio Padrão (`src/lib/menuImportMatcher.ts`):** cruza itens extraídos contra o catálogo default da vertical (`pizza_catalogo_itens`, `adega_catalogo_itens`, `ambulante_menu_tree`), deduplica sobreposições e classifica cada item em `MATCH_PADRAO` ou `NOVO_ITEM`.
- **Modal Unificado `MenuSmartImportModal.tsx` integrado às 3 verticais (`PrestadorPizzaCardapioPage.tsx`, `PrestadorAdegaCardapioPage.tsx` e `AmbulantesCatalogoPage.tsx`):** abas `Foto do Cardápio` (câmera/galeria com compressão `<canvas>` 1600px) e `Planilha Excel / CSV`, tela de revisão com placar `Do Padrão · Itens Novos · Selecionados`, alternador `Vincular ao Padrão` / `Adicionar como Novo`, preços **Bruto e Líquido ao vivo** via `useActivePlatformSplit()`/`grossToNetPrice`, modo seguro (soma/atualiza sem apagar itens atuais) e gravação real em lote (em Adegas, itens novos gravam `produto_padrao_id = null` + `nome_normalizado` integrando direto em `Admin > Adegas > Cardápio > Novos`).
- **Zero migration SQL (100% compatível com schema real), zero alteração em `prod`/`bfqidoduceusbqlnrsol`.**

---

### Release `v1.55.1-home-online-badge-and-coco-tabs-typography` (2026-12-21 · HML + PROD `v1.55.1-prod-release` · SW `v97`)
- **Home (`AppHome.tsx`):** removido o contador `"N online"` (e indicador de contagem) nos cards sociais de **`Arte & Cultura`** e **`Côco & Cia`**, preservando-o intacto nas demais verticais ativas (Carros, Mototaxi, Pizzas, Adegas, Ambulantes, Diaristas).
- **Prestador Côco & Cia (`CocoOnlinePage.tsx`):** substituída a fonte `Syne` esticada por `font-sans font-semibold tracking-normal text-[11px] leading-tight whitespace-nowrap` nas 3 abas (`Coletar`, `Coletados`, `Rota do dia`) com badges `text-[10px] px-1.5 py-0.5 shrink-0`, e aplicada `font-sans font-semibold text-sm tracking-normal` no CTA `✓ Confirmar coleta`.
- **100% frontend (0 migrations SQL, 0 deploys de Edge Functions, 0 escritas em banco).**

---

### Release `v1.56.0-barcos-official-launch` (2026-12-21 · HML + PROD `v1.56.0-prod-release` · SW `v98`)
- **Migration 100% DDL Pura (`supabase/migrations/20261221010000_barcos_launch_routes_policies_kyc_encomendas.sql` — ZERO seeds):**
  - Criada `public.barco_rotas_tarifas` (rotas origem → destino com preço fechado para Táxi Boat e Encomendas, tempo estimado, observações, índices e RLS);
  - Adicionadas colunas em `public.barco_embarcacoes` (`prazo_antecedencia_horas` default `2`, `cancel_full_hours` default `24`, `cancel_partial_hours` default `12`, `cancel_partial_pct` default `50`, `kyc_docs_status jsonb`), `public.barco_roteiros` (`itens_inclusos jsonb`) e `public.barco_reservas` (`rota_tarifa_id`, `encomenda_fotos jsonb`, `encomenda_dimensoes_cm jsonb`, `cancelamento_tipo`, `cancelamento_motivo`, `reembolso_pct_aplicado`, `reagendamento_solicitado`, `saida_autorizada_sem_quorum`);
  - Adicionadas políticas Storage RLS em `storage.objects` (`bucket_id = 'kyc-documents'`, prefixo `barcos-encomendas/<auth.uid()>/...`). Validada com dry-run atômico `ROLLBACK` em HML e Produção.
- **Liberação Oficial da Categoria `Barcos` (`verticalFlags.ts`, `useVerticalFlags.tsx`, `AppHome.tsx`, `PrestadorHome.tsx`, `AdminLayout.tsx`):** destravadas as 3 modalidades juntas (**Passeios** + **Táxi Boat** + **Encomendas**) em HML e Produção (mantendo `Pets`, `Beleza`, `Casa & Reparos` e `Esportes & Bem-Estar` em `Em breve`).
- **Centralização do KYC Náutico Não Restritivo (`AdminBarcosEmbarcacoesPage.tsx`, `AdminKycListPage.tsx`, `AdminLayout.tsx`):** menu lateral renomeado para **`Embarcações / Frota`**, link discreto para `Operações & Cadastro > KYCs Pendentes` (`/admin/kyc-pendentes?vertical=barcos`) e conferência centralizada dos 5 documentos náuticos (TIE/TIEM, Habilitação, Seguro DPEM/Passageiros, Coletes/Embarcação e Alvará Turismo) com opção **`Não possui`** e aviso explícito de não bloqueio operacional.
- **App-Vendas do Comandante (`PrestadorBarcosPage.tsx` — 5 abas sem Equipe):** `Operação` (decisão de quórum insuficiente `"Confirmar saída mesmo assim"` vs `"Cancelar e reembolsar 100%"`, ação `"Mau Tempo"` sem penalidade com reagendamento ou reembolso 100%, fotos + dimensões `C×L×A cm` em encomendas), `Roteiros` (chips multi-seleção de `itens_inclusos`), `Rotas` (CRUD completo de `barco_rotas_tarifas` com `SplitBrutoLiquidoInputs`), `Gestão & Docs` (regras configuráveis de antecedência/cancelamento + 5 docs não restritivos com `"Não possui"`) e `Extrato`.
- **App-Compras (`BarcosDiscoveryPage.tsx`):** `itens_inclusos` nos cards e modal de Passeios, bloqueio automático do prazo mínimo de antecedência (`prazo_antecedencia_horas`), resumo transparente da política de cancelamento antes do pagamento + modal de cancelamento em `Minhas Reservas` com cálculo de reembolso, rotas publicadas de Táxi Boat e Encomendas com tarifa fechada e validação obrigatória de 1–4 fotos + dimensões `C×L×A cm` + peso `kg` em Encomendas.
- **Qualidade & Isolamento:** suíte dedicada `src/test/v1560BarcosOfficialLaunch.test.tsx`, SW **`v98`** (`ubt-v98-prod-20261221`), seed `scripts/hml/seed-hml-barcos.mjs` executado exclusivamente em HML (`xqujubbqcfqxkfczbidq`), ZERO seeds em Produção (`bfqidoduceusbqlnrsol`) e `hml-persona-switcher` mantida AUSENTE em Produção.

---

### Release `v1.56.1-barcos-test-fixes-toggle-and-escrow-pin` (2026-12-22 · HML + PROD `v1.56.1-prod-release` · SW `v99`)
- **Migration 100% DDL/Config Pura (`supabase/migrations/20261222010000_barcos_escrow_pin_boarding_and_vertical_flag.sql` — ZERO seeds de usuários/barcos/reservas):**
  - Adicionadas `endereco_embarque` e `contato_confirmacao` em `public.barco_embarcacoes`, e colunas de escrow/PIN (`repasse_liberado`, `repasse_liberado_em`, `pin_validado_em`, `pin_attempts`) em `public.barco_reservas`;
  - Registrada a feature flag do sistema `('barcos', 'Barcos', true)` em `public.vertical_feature_flags` (`ON CONFLICT DO NOTHING`) e atualizado `admin_set_vertical_active_status` para mapear `'barco' → 'barcos'`;
  - Criada RPC `SECURITY DEFINER` `public.confirm_barco_pin_and_release_escrow(p_reserva_id uuid, p_pin text)` validando o PIN de 4 dígitos no embarque/entrega, incrementando `pin_attempts` em caso de erro, concluindo a reserva (`status='completed'`, `payment_status='paid'`, `repasse_liberado=true`) e liberando `pagamentos_split.provider_payout_status`.
- **Toggle Admin `ON/OFF (Em breve)` (`AdminBarcosDashboardPage.tsx`):** adicionado `<AdminVerticalActivationToggle verticalKey="barcos" verticalLabel="Barcos" />` no topo do Dashboard de Barcos no padrão de Pizzas/Adegas.
- **Tomador — Filtros Completos, Primeira Tela Táxi Boat & Fix P0 Encomendas (`BarcosDiscoveryPage.tsx`, `barcosCatalog.ts`):**
  - Menu de ordenação **`+ Baratos`**, **`+ Caros`**, **`A–Z`**, **`Z–A`**, **`Online agora`** e **`Mais rápido`** disponível em `Passeios`, `Táxi Boat` e `Encomendas`;
  - Primeira tela de detalhes ao reservar `Táxi Boat` (`barcos-taxi-detail-modal`) exibindo horário estimado de embarque, horário estimado de desembarque, endereço exato de saída, nome/tipo do barco, nome real do marinheiro/empresa e contato com atalhos Ligar/WhatsApp antes de avançar para `Confirmar e Pagar`;
  - Adicionadas novas origens oficiais **`Enseada`**, **`Toninhas`** e **`Barra Seca`** em `UBATUBA_BOARDING_POINTS`;
  - **Fix P0 botão `Enviar` em `Encomendas`:** adicionado rodapé fixo sempre visível (`barcos-encomenda-sticky-footer`, `sticky bottom-20 sm:bottom-4`, `pb-safe`) com checklist vivo de pendências e botão **`Enviar Encomenda e Pagar`** sempre acessível em `360px–430px`.
- **Pagamento Retido (Escrow) + Liberação via PIN (`payment-gateway`, `payment-webhook`, `PrestadorBarcosPage.tsx`, `BarcosDiscoveryPage.tsx`):** aprovações PIX/Cartão gravam `payment_status='paid_held'` e `repasse_liberado=false` exibindo selo **`🔒 Pagamento retido · Liberação no embarque via PIN`**; somente a digitação do PIN de 4 dígitos pelo marinheiro libera o repasse líquido e dispara a NFS-e.
- **Switcher HML (`#15 · Marinheiro (Barcos)` — `hml.marinheiro@ubt.com.br`):** adicionado exclusivamente em Homologação (`hmlPersonasRegistry.ts`, `hmlOnlyGate.ts`, `hml-persona-switcher`, `seed-hml-personas.mjs`, `seed-hml-barcos.mjs`) — **`hml-persona-switcher` mantida 100% AUSENTE em Produção**.
- **Testes & SW:** suíte dedicada `src/test/v1561BarcosTestFixesToggleAndEscrowPin.test.tsx` e SW atualizado para **`v99`** (`ubt-v99-prod-20261222`).

---

### Release `v1.57.0-mototaxi-carros-ambulantes-escrow-pin` (2026-12-22 · EXCLUSIVO HML `main` / `xqujubbqcfqxkfczbidq` · SW `v100`)
- **Migration 100% DDL Pura (`supabase/migrations/20261222020000_mototaxi_carros_ambulantes_escrow_pin.sql` — ZERO seeds):**
  - Adicionadas colunas padronizadas de escrow/PIN e vínculo fiscal (`payment_status`, `repasse_liberado`, `repasse_liberado_em`, `delivery_pin`, `pin_attempts`, `pin_verified_at`, `nfse_emissao_id`, `nfse_dispatch_status`) em `public.mototaxi_corridas`, `public.carro_corridas` e `public.pedidos` (Ambulantes), com compatibilidade retroativa total para corridas e pedidos históricos anteriores à `v1.57.0`;
  - Criado trigger anti-bypass `public.guard_escrow_pin_direct_update()` nas 3 tabelas bloqueando qualquer `UPDATE` direto do cliente autenticado que tente promover `status='paid'`, alterar `delivery_pin` ou liberar `repasse_liberado=true` sem passar pela RPC `SECURITY DEFINER` (preservando `service_role`, `public.is_admin()` e cancelamentos/estornos seguros);
  - Criadas as 3 RPCs `SECURITY DEFINER` idempotentes com bloqueio após 5 tentativas incorretas (`pin_attempts >= 5`, override apenas Admin): `public.confirm_mototaxi_pin_and_release_escrow`, `public.confirm_carro_pin_and_release_escrow` e `public.confirm_ambulante_pin_and_release_escrow`, liberando `pagamentos_split.provider_payout_status = 'paid'` de forma atômica.
- **Edge Functions (implantadas EXCLUSIVAMENTE em Homologação `xqujubbqcfqxkfczbidq`):**
  - `payment-gateway` e `payment-webhook`: aprovações PIX/Cartão em `mototaxi`, `carro` e `ambulante` gravam `payment_status='paid_held'`, `repasse_liberado=false`, `delivery_pin` (4 dígitos) e mantêm `pagamentos_split.provider_payout_status='pending'` até a validação do PIN; adicionados simuladores PIX fail-closed exclusivos de HML (`simulate_hml_mototaxi_pix_approval`, `simulate_hml_carro_pix_approval`, `simulate_hml_ambulante_pix_approval`, retornando HTTP 403 contra `bfqidoduceusbqlnrsol`) e sincronização de estornos/reversões para as 3 verticais + Barcos;
  - `nfse-order-dispatch`: estendido para suportar `mototaxi`, `carro` e `ambulante` com gatilho estrito exigindo `payment_status='paid'`, `status='paid'` e `repasse_liberado=true`.
- **Frontend Unificado (`escrowPin.ts`, `ServiceEscrowPinModal.tsx`, `EscrowPinCards.tsx`, `MototaxiTomador.tsx`, `PrestadorMototaxiActive.tsx`, `CarroTomador.tsx`, `PrestadorCarroActive.tsx`, `AmbulantePedidoPage.tsx`, `AmbulantesGerenciarPedidoPage.tsx` e `AdminFinanceiroPage.tsx`):**
  - Tomador: aviso `🔒 Pagamento retido · Liberação somente após informar o PIN ao prestador`, card de destaque com PIN de 4 dígitos (com botão Copiar e legenda específica por vertical), badge `🔒 Pagamento retido · Liberação via PIN` e `✅ Pagamento liberado` após confirmação;
  - Prestador: card `🔒 Pagamento retido · Aguardando PIN` com botão **`Finalizar / Liberar com PIN`**, modal Dark Gamer/Bet `max-h-[90dvh]` com input numérico de 4 dígitos e erro inline de tentativas restantes, disparo não-bloqueante de `nfse-order-dispatch` e selo `✅ Repasse liberado via PIN` (zero `window.prompt()`/`window.alert()`);
  - Admin Financeiro (`/admin/financeiro`): exibição dos selos `🔒 Retido (PIN)` vs `✅ Liberado` nas transações de verticais com escrow sem alterar cálculos de GMV ou taxas UBT.
- **Testes & SW:** suíte dedicada `src/test/v1570MototaxiCarrosAmbulantesEscrowPin.test.tsx` e SW atualizado para **`v100`** (`ubt-v100-prod-20261222`). **Produção (`prod` / `bfqidoduceusbqlnrsol`) mantida 100% intocada.**

---

### Release `v1.57.1-barcos-modal-flows-all-modalities` (2026-12-22 · HML `main` / `xqujubbqcfqxkfczbidq` + PROD `prod` / `bfqidoduceusbqlnrsol` · SW `v101`)
- **Zero Nova Migration SQL / 100% Frontend:** reutilização integral do schema náutico (`barco_embarcacoes`, `barco_roteiros`, `barco_rotas_tarifas`, `barco_reservas`), da RPC `get_barco_roteiro_slot_occupancy` e do motor de checkout/escrow+PIN já ativos em Homologação e Produção.
- **Vitrine Unificada & Limpa (`src/pages/BarcosDiscoveryPage.tsx`):**
  - Remoção definitiva do formulário longo inline na aba **Encomendas**, alinhando `Passeios`, `Táxi Boat` e `Encomendas` no mesmo padrão limpo de busca + menu **Ordenar** (`+ Baratos`, `+ Caros`, `A–Z`, `Z–A`, `Online agora`, `Mais rápido`) + chips multi-select (tipo de embarcação e pontos de embarque incluindo `Enseada`, `Toninhas` e `Barra Seca`) + cards de rota/passeio que abrem modais por etapas;
  - Preservação integral da aba `Minhas Reservas` com PIN de 4 dígitos, badge de pagamento retido, endereço exato e atalhos de contato/WhatsApp.
- **Arquitetura Modular de Modais por Etapas (`src/components/barcos/`):**
  - `BarcoStepModalShell.tsx`: shell Dark Gamer/Bet mobile-first (`360px–430px`) com cabeçalho fixo (`Etapa X de Y`, barra de progresso, `← Voltar` e `✕`), corpo rolável independente (`flex-1 min-h-0 overflow-y-auto`) e rodapé de CTA fixo (`shrink-0 border-t pb-[calc(0.875rem+env(safe-area-inset-bottom))]`);
  - `BarcoPasseioModal.tsx` (`barcos-passeio-modal`, 3 etapas + checkout): Etapa 1 (`Conhecendo o Passeio` — fotos, barco/capacidade, paradas, duração, endereço exato de embarque, itens inclusos, nome real do marinheiro e atalhos Ligar/WhatsApp) → Etapa 2 (`Data, Horário e Modalidade` — validação de `prazo_antecedencia_horas`, ocupação em tempo real via RPC, Individual/Combo/Grupo Fechado) → Etapa 3 (`Revisão, Política e Pagamento` — política de cancelamento transparente + mau tempo 100%, selo `🔒 Pagamento retido · Liberação no embarque via PIN` e CTA `Ir para Pagamento`);
  - `BarcoTaxiBoatModal.tsx` (`barcos-taxi-detail-modal`, 2 etapas + checkout): Etapa 1 (`Detalhes da Travessia` — rota, horários estimados de embarque/desembarque, endereço exato, barco + `Online agora`, marinheiro real e Ligar/WhatsApp) → Etapa 2 (`Quando e Passageiros` — `Embarcar Agora` vs `Agendar Data/Hora` com recálculo ao vivo, stepper de passageiros, observações, selo de escrow e CTA `Confirmar e Pagar`);
  - `BarcoEncomendaModal.tsx` (`barcos-encomenda-modal`, 3 etapas + checkout): Etapa 1 (`Rota e Barco` — trajeto, tempo estimado, endereço exato de entrega no píer, embarcação, marinheiro e tarifa fixa) → Etapa 2 (`Fotos e Dados da Carga` — 1 a 4 fotos com compressão `<canvas>`, dimensões `C × L × A` inline, peso kg, descrição e checklist vivo de pendências no rodapé fixo) → Etapa 3 (`Destinatário e Resumo` — nome/WhatsApp do destinatário + toggle `Eu mesmo vou retirar` com auto-preenchimento, resumo consolidado, selo de escrow e CTA `Enviar Encomenda e Pagar`);
  - `BarcoPostPaymentModal.tsx` (`barcos-post-payment-modal`): modal pós-pagamento unificado para as 3 modalidades exibindo PIN de 4 dígitos em fonte monospace grande + botão Copiar, aviso `🔒 Pagamento retido até confirmação do PIN`, endereço exato de embarque/entrega, botão `WhatsApp do marinheiro` e botão fixo `Acompanhar em Minhas Reservas`.
- **Testes, SW & Promoção Dual-Ambiente:** nova suíte dedicada `src/test/v1571BarcosModalFlowsAllModalities.test.tsx`, atualização das suítes `v1541`, `v1560` e `v1561`, SW atualizado para **`v101`** (`ubt-v101-prod-20261222`, `/sw.js?v=20261222_v101`), validação isolada de bundle PROD e promoção blindada `main → prod` (`v1.57.1-prod-release`, mantendo `hml-persona-switcher` ausente e tabelas `barco_*` zeradas em Produção).

---

### Release `v1.58.0-public-provider-acquisition-landings` (2026-12-22 · HML `main` / `xqujubbqcfqxkfczbidq` + PROD `prod` / `bfqidoduceusbqlnrsol` · SW `v102`)
- **Módulo Comercial 100% Isolado de App e Admin (`src/commercial/` — ZERO Supabase, ZERO AuthContext, ZERO chamadas de rede, ZERO alteração em telas de App ou Admin):**
  - `src/commercial/providerLandingCatalog.ts`: catálogo estático fortemente tipado para as **8 categorias ativas de prestadores em Ubatuba** (`/pizzas`, `/adegas`, `/barcos`, `/ambulantes`, `/mototaxi`, `/carros`, `/diaristas`, `/entregadores`) e **16 aliases** (`/pizzarias`, `/pizzaria`, `/adega`, `/bebidas`, `/barqueiros`, `/marinheiros`, `/nautica`, `/ambulante`, `/praia`, `/mototaxistas`, `/moto`, `/motoristas`, `/carro`, `/diarista`, `/entregador`, `/motoboy`), com comparativo `Outros Apps / Modelo Atual` vs `UBT Serviços`, cartão `Conta na Ponta do Lápis`, cenários `Conservador` / `Otimista` / `Alta Temporada` com decomposição exata em 3 alavancas (`economiaTaxasPct + novosClientesPct + zeroCalotePinPct === totalPct`), 4 passos e 4 FAQs por profissão;
  - `src/commercial/PublicProviderLandingPage.tsx`: landing page pública Dark Gamer/Bet mobile-first (`360px–430px` e desktop) sem login, com header comercial limpo, hero persuasivo, comparativo direto, simulador interativo em `% a mais de lucro` + simulador opcional do ganho mensal/anual do prestador, passo-a-passo, FAQ accordion, strip horizontal `.no-scrollbar` entre as 8 categorias, compartilhamento direto no WhatsApp (`wa.me/?text=...`), rodapé fixo mobile com safe-area (`pb-[calc(0.75rem+env(safe-area-inset-bottom))]`) e SEO dinâmico (`document.title` e `meta[name="description"]`);
  - `src/App.tsx`: registro mínimo via `React.lazy()` das 8 rotas públicas e 16 aliases `<Navigate replace />` fora de `LgpdGuard` e `AdminRoute`, preservando 100% das rotas existentes.
- **Testes, SW & Promoção Dual-Ambiente:** nova suíte `src/test/v1580PublicProviderLandingPages.test.tsx` validando isolamento estrutural, matemática do catálogo, acesso anônimo nas 8 rotas + aliases, interatividade completa e zero colisão de rotas; SW atualizado para **`v102`** (`ubt-v102-prod-20261222`, `/sw.js?v=20261222_v102`); **ZERO migration SQL** e **ZERO deploy de Edge Functions**.

---

### Release `v1.58.1-commercial-ad-landings-and-inline-signup` (2026-12-22 · HML `main` / `xqujubbqcfqxkfczbidq` + PROD `prod` / `bfqidoduceusbqlnrsol` · SW `v103`)
- **Upgrade Publicitário de Alta Conversão (`src/commercial/providerLandingCatalog.ts` + `src/commercial/PublicProviderLandingPage.tsx`):**
  - Hero de campanha com selo pulsante (`UBATUBA · CADASTRO GRATUITO PARA {CATEGORIA}`), headlines de dor + ganho específicas por profissão e card visual destacado (`Até +{alta_temporada}% a mais de lucro`);
  - Faixa publicitária **"Por que entrar agora na UBT em Ubatuba"** (`Posição de destaque`, `Risco zero`, `Proteção anti-calote`);
  - **6 CTAs espalhados estrategicamente** (Header, Hero, banner pós-Comparativo, botão dinâmico pós-Simulador `Quero buscar +{totalPct}% a mais de lucro`, botão pós-Passo-a-Passo `Começar o Passo 1 agora (leva 2 min)` e rodapé fixo mobile com auto-hide via `IntersectionObserver` quando `#cadastro-parceiro` entra na viewport), todos levando via scroll suave ao formulário embutido.
- **Formulário Real de Cadastro Embutido (`src/commercial/CommercialInlineSignupForm.tsx` — `#cadastro-parceiro`):**
  - Espelha 100% do contrato oficial de `CadastroForm.tsx` (Pessoa Física CPF e Estabelecimento CNPJ com alternância livre, categoria pré-selecionada, validações de CPF/CNPJ/WhatsApp/e-mail/senha, modal autônomo de Termos e Política de Privacidade LGPD e tradução amigável de erros PT-BR via `translateFriendlySignupError`);
  - **ZERO chamadas de rede no carregamento anônimo:** `@/lib/supabase` é carregado exclusivamente por `await import("@/lib/supabase")` dentro do `onSubmit` (após validação do formulário), garantindo zero `fetch`, zero `getSession` e zero HTTP 401/403 ao abrir qualquer landing `/{categoria}`.
- **Isolamento Absoluto, Testes & SW `v103`:** `DIFF_APP_ADMIN_PAGES = 0`, `DIFF_MIGRATIONS = 0`, `DIFF_FUNCTIONS = 0`, `vercel.json` auditado cobrindo todas as 8 rotas + 16 aliases; nova suíte `src/test/v1581CommercialAdLandingsAndInlineSignup.test.tsx` + atualização de `v1580PublicProviderLandingPages.test.tsx`; SW atualizado para **`v103`** (`ubt-v103-prod-20261222`, `/sw.js?v=20261222_v103`).

---

### Release `v1.58.2-commercial-illustrations-admin-barcos-access-and-static-qr` (2026-12-26 · HML `main` / `xqujubbqcfqxkfczbidq` + PROD `prod` / `bfqidoduceusbqlnrsol` · SW `v104`)
- **Upgrade Visual & Publicitário das Landings Comerciais (`src/commercial/`):**
  - Criado `src/commercial/CategoryHeroIllustration.tsx` com **8 ilustrações vetoriais SVG autorais e exclusivas** (100% inline, zero dependência externa) ambientadas em Ubatuba para `/pizzas`, `/adegas`, `/barcos`, `/ambulantes`, `/mototaxi`, `/carros`, `/diaristas` e `/entregadores`;
  - Alinhamento com a campanha impressa oficial da UBT: faixa `O APP DE UBATUBA · 63 PRAIAS · 54 BAIRROS · 100% LOCAL`, slogan `O dinheiro de Ubatuba gira na economia local!` e strip dos **3 Selos de Ecossistema UBT** (`Indicou, Ganhou!`, `Associações Parceiras`, `Prêmios Todo Ano!`);
  - Tabela comparativa visual semântica (`<table data-testid="provider-landing-comparison-table">`) destacando `UBT Serviços` (`MELHOR ESCOLHA`) vs `Outros Apps / Intermediários`, mantendo os 6 CTAs espalhados, simulador em `% a mais de lucro` e formulário real embutido `#cadastro-parceiro` com **ZERO fetch no carregamento anônimo**.
- **Correção Cirúrgica de Acesso ao Admin de Barcos (`/admin/barcos`):**
  - Removida a dupla trava catch-22 que bloqueava o Super Admin de reativar `Barcos` quando a vertical estava `OFF (Em breve)`: removida a condição `if (id === "barcos" && !isVerticalActive("barcos")) return;` em `src/layouts/AdminLayout.tsx` e removido o wrapper `<VerticalRouteGuard vertical="barcos">` das 6 rotas `/admin/barcos*` em `src/App.tsx` (mantendo `VerticalRouteGuard` intacto nas rotas de cliente/prestador `/app/barcos`, `/app/vender/barcos` e `/app/prestador/barcos`).
- **QR Code Estático Permanente para Gráfica (`scripts/generate-permanent-qr.mjs`):**
  - Gerados sem dependência de API externa (ISO/IEC 18004 nível `H` = 30%, quiet zone 4 módulos, `#FFFFFF` / `#000000`, payload estrito `https://ubtservicos.vercel.app`): `docs/materiais-impressos/ubt-qr-permanente-producao.svg` e `docs/materiais-impressos/ubt-qr-permanente-producao-1200px.png`.
- **Testes, SW & Promoção Dual-Ambiente:** nova suíte `src/test/v1582CommercialIllustrationsAndAdminBarcosAccess.test.tsx`, SW atualizado para **`v104`** (`ubt-v104-prod-20261222`, `/sw.js?v=20261222_v104`), **ZERO migration SQL** e **ZERO deploy de Edge Functions**.

---

## v1.59.0 — Vertical Diaristas: Escrow + PIN no Check-in, Modais de Contratação, Bruto ↔ Líquido, KYC Não-Restritivo, Extrato e Toggle Admin (SW v105)

- **Migration DDL Pura (`20261226010000_diaristas_escrow_pin_checkin_release.sql`):**
  - Adicionadas colunas `repasse_liberado boolean NOT NULL DEFAULT false` e `repasse_liberado_em timestamptz` em `public.diarista_agendamentos` + índice `idx_diarista_agendamentos_escrow_state`.
  - Trigger anti-bypass `trg_guard_diarista_escrow_pin` impedindo liberação direta fora de `SECURITY DEFINER`.
  - `checkin_diarista_agendamento(uuid, text)` (e alias `confirm_diarista_pin_and_release_escrow`) valida o PIN de 4 dígitos na chegada presencial (limite de 5 tentativas com `pin_locked` + override Admin), move `confirmed → in_progress`, libera o escrow (`payment_status = 'paid'`, `repasse_liberado = true`) e atualiza `pagamentos_split.provider_payout_status = 'paid'`.
  - `checkout_diarista_agendamento(uuid)` segue **sem PIN**, concluindo diretamente para `paid` quando o escrow já foi liberado no check-in (ou `completed` para agendamentos legados não pagos antecipadamente).
- **Edge Functions (`payment-gateway`, `payment-webhook`, `nfse-order-dispatch`):**
  - `diarista` incluído no motor de escrow com `payment_status = 'paid_held'`, `repasse_liberado = false` e `provider_payout_status = 'pending'` até o check-in com PIN; simulador PIX HML (`simulate_hml_diarista_pix_approval`) mantido 100% fail-closed (`HTTP 403` em Produção).
  - `nfse-order-dispatch` exige `repasse_liberado = true` para emissão fiscal automática da taxa de intermediação.
- **App-Compras (`DiaristasBuscaPage.tsx`, `DiaristaContratacaoModal.tsx`, `DiaristaPostPaymentModal.tsx`, `DiaristaAgendamentoPage.tsx`):**
  - Abas superiores `Diaristas | Meus Agendamentos`, novas ordenações `+ Caros` e `Online agora`, e contratação em 4 etapas modais (`Imóvel & Limpeza → Data & Hora → Endereço GPS → CheckoutUniversal`) culminando no modal pós-pagamento com PIN de 4 dígitos e selo `🔒 Pagamento retido até confirmação do PIN no check-in`.
  - `DiaristaAgendamentoPage` atualizado para pagamento antecipado (`paid_held`), exibição de PIN exclusivo ao cliente e split dinâmico.
- **App-Vendas (`DiaristaOnboardingPage.tsx`, `DiaristaAgendaPage.tsx`, `DiaristaGerenciarPage.tsx`):**
  - Precificação bidirecional **Bruto ↔ Líquido** (`SplitBrutoLiquidoInputs`) com split dinâmico (`82,50% / 17,50%`) em todas as faixas de imóvel e taxa de produtos.
  - **KYC obrigatório** para ficar online (`kyc_status = 'approved'`), com envio de documentos **não-restritivo** via opção `"Não possui / Enviar depois"` para avaliação da equipe UBT no Admin.
  - Aba **Extrato Financeiro** em `DiaristaAgendaPage` com filtros de período (`Hoje`, `7 dias`, `30 dias`, `Tudo`), KPIs (Bruto / Líquido Liberado / Retido PIN), Recibo, NFS-e e compartilhamento WhatsApp.
  - `DiaristaGerenciarPage` dispara `nfse-order-dispatch` ao liberar escrow via PIN no check-in e exibe status de escrow sem expor `checkin_pin`.
- **Admin (`AdminDiaristasDashboardPage.tsx`, `AdminFinanceiroPage.tsx`):**
  - Montado `<AdminVerticalActivationToggle verticalKey="diaristas" verticalLabel="Diaristas" />` (mantido `OFF / Em breve` em Produção até virada manual do fundador) e substituído copy legado `90/10` pelo split dinâmico.
  - `AdminFinanceiroPage` inclui `diarista` / `diaristas` na categoria escrow (`🔒 Retido (PIN)` vs `✅ Liberado`).

---

## v1.60.0 — KYC 100% Não-Impeditivo, Documentos Simplificados em Config, Páginas Comerciais Light Default e Links "Saiba mais" na Home / (SW v106)

- **KYC 100% Não-Impeditivo em Todas as Categorias (Frontend + Migration DDL Pura `20261227010000_non_blocking_kyc_all_categories.sql`):**
  - Criado helper SQL `public.is_provider_account_allowed(uuid)` preservando integralmente bloqueios disciplinares/operacionais manuais do Admin (`usuarios.status IN ('blocked','banned','suspended','inactive')` e `ativo = false`), enquanto remove filtros restritivos exclusivos de `kyc_status = 'approved'` nas RLS policies (`ambulante_sessions`, `prestador_ambulante`, `diarista_perfis`, `barco_embarcacoes`, `barco_roteiros`, `barco_rotas_tarifas`, `prestador_pizza`, `prestador_adega`), trigger `guard_diarista_kyc_self_escalation` e RPCs `create_diarista_agendamento` e `get_home_online_provider_counts`.
  - Removidas travas de `kyc_status = 'pending'` nas vitrines (`PizzasDiscoveryPage`, `AdegasDiscoveryPage`, `BarcosDiscoveryPage`, `AmbulantesDiscoveryPage`, `AmbulantesCategoriaAmbulantesPage`, `DiaristasBuscaPage`) e painéis operacionais/onboardings (`PrestadorMototaxiOnline`, `PrestadorCarroOnline`, `AmbulantesOnlinePage`, `DiaristaAgendaPage`, `PrestadorHome`, `PrestadorArteCulturaEventosPage`, `PrestadorKycPending`, onboardings redirecionando direto ao hub operacional).
  - Painel `/admin/kyc-pendentes` preservado intacto para conferência opcional de documentos enviados pela UBT.
- **Documentos Opcionais Simplificados em Configurações (`src/components/provider/ProviderKycDocumentsCard.tsx`):**
  - Montado em `ConfigPerfilPage`, `ConfigCategoriaKycPage` e aba Docs de `PrestadorBarcosPage`, solicitando estritamente apenas **CNH** (ou **Habilitação Náutica: Arrais Amador | CFAQ-MAC** em Barcos) + **Foto segurando a habilitação**, ambos 100% opcionais, com compressão `<canvas>` e gravação direta no bucket `kyc-documents` / `kyc_profiles` + tabela da categoria.
- **Páginas Publicitárias em Tema Light como Padrão (`src/commercial/*`):**
  - `PublicProviderLandingPage.tsx`, `CategoryHeroIllustration.tsx` e `CommercialInlineSignupForm.tsx` agora abrem sempre em **Light Mode** (`data-commercial-theme="light"`, `#FFFFFF` / `#F8FAFC`, seções `#F0FDF4` / `#FFFBEB`, tipografia `#0F172A` / `#334155`, tabela comparativa `bg-rose-50` vs `bg-emerald-50`) com toggle discreto `Tema escuro / Tema claro` (`commercial-theme-toggle`, persistido em `ubt_commercial_theme`) e zero chamadas de rede no load anônimo.
- **Link Discreto "Saiba mais" na Home Principal (`/` — `src/pages/Index.tsx`):**
  - Adicionada grade das 8 categorias oficiais (`pizzas`, `adegas`, `barcos`, `ambulantes`, `mototaxi`, `carros`, `diaristas`, `entregadores`) com `<Link to="/{slug}" data-testid="home-category-saiba-mais-{slug}" onClick={(e) => e.stopPropagation()}>Saiba mais →</Link>`.


---

### v1.61.0 — Vertical PETS Completa (5 Pilares, Trava CRMV Opção 2, Escrow + PIN 4 Dígitos, Modais 4 Etapas, Admin Completo & Landing Light `/pets`) (`v1.61.0-pets-full-vertical-crmv-gate-escrow-modals-and-admin`)
- **Banco de Dados (`20261228010000_pets_full_vertical_crmv_gate_and_escrow_pin.sql` — 100% DDL pura, zero seeds, aplicada em HML e PROD):**
  - Evolução de `public.prestador_pet` (mix `PF`/`PJ`, `subcategorias[]`, `estabelecimento_id`, `crmv_numero`, `crmv_uf`, `crmv_pj_numero`, `crmv_rt_numero`, `crmv_status`, `crmv_doc_url`, `crmv_selfie_url`, frete/Táxi Dog) e `public.kyc_profiles` (colunas CRMV);
  - **Opção 2 Fail-Closed (exclusiva para Veterinários):** trigger `trg_guard_prestador_pet_crmv` impede auto-aprovação de CRMV; `is_pet_provider_publicly_allowed()` e `trg_guard_pet_agendamento_vet_crmv` bloqueiam visibilidade e agendamentos veterinários até `crmv_status = 'approved'` pelo Admin, enquanto lojas e serviços comuns operam imediatamente;
  - Criação das 7 tabelas novas (`pet_perfis`, `pet_vacinas_historico`, `pet_catalogo_itens`, `pet_pedidos`, `pet_servicos_catalogo`, `pet_agendamentos`, `pet_comunidade_posts`), triggers anti-bypass de Escrow PIN, RPCs `confirm_pet_pedido_pin_and_release_escrow`, `confirm_pet_agendamento_pin_and_release_escrow` e `admin_review_pet_crmv`, bucket `pets-media` e atualização de `get_home_online_provider_counts(boolean)` com `pets`.
- **Edge Functions (`payment-gateway`, `payment-webhook`, `nfse-order-dispatch` — HML & PROD):**
  - Suporte a `pet_pedido` (frete 100% loja, split 17,50%/82,50% apenas sobre produtos, PIN na entrega) e `pet_servico` (PIN no check-in + trava backend `crmv_not_approved` para veterinários), simulador PIX HML fail-closed (`simulate_hml_pet_pix_approval`, HTTP 403 em PROD), estorno sincronizado e NFS-e exigindo `repasse_liberado = true`.
- **App Comprador (`/app/pets`), Prestador (`/app/vender/pets`), Admin (`/admin/pets/*`) & Landing Light (`/pets`):**
  - `PetsDiscoveryPage.tsx` (5 abas: Lojas & Rações, Serviços, Veterinários CRMV Verificado ✓, Adoção & Perdidos R$ 0, Meus Pets & Carteirinha Digital + Vacinas), `PetStepModalShell.tsx`, `PetServicoContratacaoModal.tsx` (4 etapas), `PetPostPaymentModal.tsx`;
  - `PrestadorPetsPage.tsx` (PF/CNPJ, CRMV + Docs opcionais, `SplitBrutoLiquidoInputs` 82,50%, `MenuSmartImportModal` Foto IA/Excel, PIN 4 dígitos, fotos de acompanhamento, Extrato Financeiro sem selecionar `checkin_pin`);
  - Admin completo (`/admin/pets/dashboard`, `/estabelecimentos`, `/profissionais`, `/kyc`, `/operacoes`, `/comunidade`, `/colaboradores`) acessível mesmo com `pets = OFF`, integrado a `/admin/kyc-pendentes` e `/admin/financeiro`;
  - Landing comercial Light default `/pets` (+ aliases `/pet`, `/petshop`, `/veterinarios`, `/dogwalker`, `/racao`) e `Saiba mais →` na Home `/`.
- **Isolamento HML vs PROD & SW `v107`:** `scripts/hml/seed-hml-pets.mjs` fail-closed + `pets = ON` exclusivamente em HML; em PROD, `vertical_feature_flags.pets.is_active = false` (`OFF / Em breve`), zero seeds e `HML_SWITCHER_ABSENT = True`. Service Worker atualizado para `ubt-v107-prod-20261228` (`/sw.js?v=20261228_v107`).


---

### v1.61.1 — Arte & Cultura: Botão Compacto e Legível de Compartilhar no WhatsApp (`v1.61.1-arte-cultura-whatsapp-share`)
- **Escopo estritamente Frontend (`DIFF_MIGRATIONS = 0`, `DIFF_FUNCTIONS = 0`):**
  - Criado helper centralizado `src/utils/arteCulturaShare.ts` (`buildArteCulturaShareMessage`, `buildArteCulturaWhatsappUrl`, `shareArteCulturaOnWhatsapp`) gerando convite limpo sem `undefined`/`null` (título, realização, data/horário PT-BR, local/bairro em Ubatuba, tipo de entrada e deep-link `${origin}/app/arte-cultura?evento=${id}`) aberto em `https://wa.me/?text=...` (`_blank`, `noopener,noreferrer`);
  - Adicionado botão compacto em pílula (`bg-[#25D366] text-slate-950 font-sans text-xs font-semibold min-h-[32px] px-2.5 py-1.5`, `stopPropagation`) em todos os cards de eventos de `ArteCulturaDiscoveryPage.tsx` (vitrine + modal de detalhes com suporte ao deep-link `?evento=`) e nos cards de eventos criados em `PrestadorArteCulturaEventosPage.tsx`;
  - Criada suíte `src/test/v1611ArteCulturaWhatsappShare.test.tsx` (4/4 PASS) e atualizado Service Worker para `ubt-v108-prod-20261228` (`/sw.js?v=20261228_v108`).
