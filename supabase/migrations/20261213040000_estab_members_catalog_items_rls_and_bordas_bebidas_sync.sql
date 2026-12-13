-- =============================================================================
-- UBT SERVIÇOS — v1.43.0: RLS DE ESTABELECIMENTOS EM CATÁLOGOS CUSTOMIZADOS
-- (ADEGAS & PIZZARIAS) E SINCRONIA DE BORDAS/BEBIDAS (100% DDL PURA — ZERO SEEDS)
-- =============================================================================
-- 1. Permite que membros autorizados em public.estabelecimento_memberships
--    (via is_establishment_operator_for_owner) criem, editem e removam itens
--    próprios da loja em adega_catalogo_itens e pizza_catalogo_itens.
-- 2. Garante de forma idempotente as policies RLS em prestador_pizza_bordas e
--    prestador_pizza_bebidas para o titular, Admin e operadores do estabelecimento.
-- 3. NOTIFY pgrst, 'reload schema'.
-- =============================================================================

-- 1) adega_catalogo_itens: estender escrita própria da loja para operadores do estabelecimento
DROP POLICY IF EXISTS "adega_catalogo_insert_authorized" ON public.adega_catalogo_itens;
CREATE POLICY "adega_catalogo_insert_authorized"
  ON public.adega_catalogo_itens
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (prestador_id IS NULL AND public.is_adega_catalog_manager())
    OR prestador_id = auth.uid()
    OR (prestador_id IS NOT NULL AND public.is_establishment_operator_for_owner(prestador_id, 'adegas'))
  );

DROP POLICY IF EXISTS "adega_catalogo_update_authorized" ON public.adega_catalogo_itens;
CREATE POLICY "adega_catalogo_update_authorized"
  ON public.adega_catalogo_itens
  FOR UPDATE
  TO authenticated
  USING (
    (prestador_id IS NULL AND public.is_adega_catalog_manager())
    OR prestador_id = auth.uid()
    OR (prestador_id IS NOT NULL AND public.is_establishment_operator_for_owner(prestador_id, 'adegas'))
  )
  WITH CHECK (
    (prestador_id IS NULL AND public.is_adega_catalog_manager())
    OR prestador_id = auth.uid()
    OR (prestador_id IS NOT NULL AND public.is_establishment_operator_for_owner(prestador_id, 'adegas'))
  );

DROP POLICY IF EXISTS "adega_catalogo_delete_authorized" ON public.adega_catalogo_itens;
CREATE POLICY "adega_catalogo_delete_authorized"
  ON public.adega_catalogo_itens
  FOR DELETE
  TO authenticated
  USING (
    (prestador_id IS NULL AND public.is_adega_catalog_manager())
    OR prestador_id = auth.uid()
    OR (prestador_id IS NOT NULL AND public.is_establishment_operator_for_owner(prestador_id, 'adegas'))
  );

-- 2) pizza_catalogo_itens: estender escrita própria da loja para operadores do estabelecimento
DROP POLICY IF EXISTS "pizza_catalogo_insert_authorized" ON public.pizza_catalogo_itens;
CREATE POLICY "pizza_catalogo_insert_authorized"
  ON public.pizza_catalogo_itens
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (prestador_id IS NULL AND public.is_pizza_catalog_manager())
    OR prestador_id = auth.uid()
    OR (prestador_id IS NOT NULL AND public.is_establishment_operator_for_owner(prestador_id, 'pizzas'))
  );

DROP POLICY IF EXISTS "pizza_catalogo_update_authorized" ON public.pizza_catalogo_itens;
CREATE POLICY "pizza_catalogo_update_authorized"
  ON public.pizza_catalogo_itens
  FOR UPDATE
  TO authenticated
  USING (
    (prestador_id IS NULL AND public.is_pizza_catalog_manager())
    OR prestador_id = auth.uid()
    OR (prestador_id IS NOT NULL AND public.is_establishment_operator_for_owner(prestador_id, 'pizzas'))
  )
  WITH CHECK (
    (prestador_id IS NULL AND public.is_pizza_catalog_manager())
    OR prestador_id = auth.uid()
    OR (prestador_id IS NOT NULL AND public.is_establishment_operator_for_owner(prestador_id, 'pizzas'))
  );

DROP POLICY IF EXISTS "pizza_catalogo_delete_authorized" ON public.pizza_catalogo_itens;
CREATE POLICY "pizza_catalogo_delete_authorized"
  ON public.pizza_catalogo_itens
  FOR DELETE
  TO authenticated
  USING (
    (prestador_id IS NULL AND public.is_pizza_catalog_manager())
    OR prestador_id = auth.uid()
    OR (prestador_id IS NOT NULL AND public.is_establishment_operator_for_owner(prestador_id, 'pizzas'))
  );

-- 3) Garantir idempotentemente policies RLS em prestador_pizza_bordas e prestador_pizza_bebidas
DROP POLICY IF EXISTS "prestador_pizza_bordas_manage_owner" ON public.prestador_pizza_bordas;
CREATE POLICY "prestador_pizza_bordas_manage_owner"
  ON public.prestador_pizza_bordas
  FOR ALL
  TO authenticated
  USING (
    prestador_id = auth.uid()
    OR public.is_admin()
    OR public.is_establishment_operator_for_owner(prestador_id, 'pizzas')
  )
  WITH CHECK (
    prestador_id = auth.uid()
    OR public.is_admin()
    OR public.is_establishment_operator_for_owner(prestador_id, 'pizzas')
  );

DROP POLICY IF EXISTS "prestador_pizza_bebidas_manage_owner" ON public.prestador_pizza_bebidas;
CREATE POLICY "prestador_pizza_bebidas_manage_owner"
  ON public.prestador_pizza_bebidas
  FOR ALL
  TO authenticated
  USING (
    prestador_id = auth.uid()
    OR public.is_admin()
    OR public.is_establishment_operator_for_owner(prestador_id, 'pizzas')
  )
  WITH CHECK (
    prestador_id = auth.uid()
    OR public.is_admin()
    OR public.is_establishment_operator_for_owner(prestador_id, 'pizzas')
  );

NOTIFY pgrst, 'reload schema';
