import { serve } from "https://deno.land/std@0.208.0/http/server.ts";
import {
  NfseHttpError,
  corsHeaders,
  getAdminSupabaseClient,
  jsonResponse,
  onlyDigits,
} from "../_shared/nfseNacional.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function round2(value: number): number {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function normalizeOrderCategory(raw: unknown): {
  serviceType: "pizza" | "adega" | "diarista" | "barcos" | "mototaxi" | "carro" | "ambulante" | "pet_pedido" | "pet_servico";
  categoriaPlural: "pizzas" | "adegas" | "diaristas" | "barcos" | "mototaxi" | "carros" | "ambulantes" | "pets";
  ordersTable:
    | "pizza_pedidos"
    | "adega_pedidos"
    | "diarista_agendamentos"
    | "barco_reservas"
    | "mototaxi_corridas"
    | "carro_corridas"
    | "pedidos"
    | "pet_pedidos"
    | "pet_agendamentos";
} {
  const clean = String(raw || "").trim().toLowerCase();
  if (clean === "pizza" || clean === "pizzas" || clean === "pizzaria" || clean === "pizzarias") {
    return { serviceType: "pizza", categoriaPlural: "pizzas", ordersTable: "pizza_pedidos" };
  }
  if (clean === "adega" || clean === "adegas") {
    return { serviceType: "adega", categoriaPlural: "adegas", ordersTable: "adega_pedidos" };
  }
  if (clean === "diarista" || clean === "diaristas") {
    return { serviceType: "diarista", categoriaPlural: "diaristas", ordersTable: "diarista_agendamentos" };
  }
  if (clean === "barco" || clean === "barcos" || clean === "barco_reserva") {
    return { serviceType: "barcos", categoriaPlural: "barcos", ordersTable: "barco_reservas" };
  }
  if (clean === "mototaxi" || clean === "mototaxistas" || clean === "mototaxi_corrida") {
    return { serviceType: "mototaxi", categoriaPlural: "mototaxi", ordersTable: "mototaxi_corridas" };
  }
  if (clean === "carro" || clean === "carros" || clean === "carro_corrida") {
    return { serviceType: "carro", categoriaPlural: "carros", ordersTable: "carro_corridas" };
  }
  if (clean === "ambulante" || clean === "ambulantes" || clean === "ambulante_pedido") {
    return { serviceType: "ambulante", categoriaPlural: "ambulantes", ordersTable: "pedidos" };
  }
  if (clean === "pet_pedido" || clean === "pet_pedidos" || clean === "pet_racao") {
    return { serviceType: "pet_pedido", categoriaPlural: "pets", ordersTable: "pet_pedidos" };
  }
  if (clean === "pet_servico" || clean === "pet_servicos" || clean === "pet" || clean === "pets") {
    return { serviceType: "pet_servico", categoriaPlural: "pets", ordersTable: "pet_agendamentos" };
  }
  throw new NfseHttpError(
    400,
    "invalid_categoria",
    "Categoria suportada: 'pizzas', 'adegas', 'diaristas', 'barcos', 'mototaxi', 'carros', 'ambulantes', 'pet_pedido' ou 'pet_servico'.",
  );
}

async function resolveCallerAuthorization(
  req: Request,
  supabaseAdmin: any,
  order: { prestador_id: string | null; entregador_user_id: string | null; tomador_id: string | null },
  serviceType: "pizza" | "adega" | "diarista" | "barcos" | "mototaxi" | "carro" | "ambulante" | "pet_pedido" | "pet_servico",
): Promise<{ mode: "service_role" | "super_admin" | "operator"; userId: string | null }> {
  const authHeader = (req.headers.get("authorization") || "").trim();
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token) {
    throw new NfseHttpError(401, "missing_authorization", "Autenticação obrigatória.");
  }

  const serviceRoleKey = (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "").trim();
  if (serviceRoleKey && token === serviceRoleKey) {
    return { mode: "service_role", userId: null };
  }

  const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(token);
  if (userErr || !userData?.user) {
    throw new NfseHttpError(401, "invalid_authorization", "Sessão inválida ou expirada.");
  }

  const callerId = userData.user.id;
  const email = String(userData.user.email || "").trim().toLowerCase();
  if (email === "fepasantander@gmail.com") {
    return { mode: "super_admin", userId: callerId };
  }

  // Super admin via usuarios/profiles
  const [{ data: uRow }, { data: pRow }] = await Promise.all([
    supabaseAdmin.from("usuarios").select("role").eq("id", callerId).maybeSingle(),
    supabaseAdmin.from("profiles").select("role").eq("id", callerId).maybeSingle(),
  ]);
  const roleStr = String(uRow?.role || pRow?.role || "").trim().toLowerCase();
  if (["super_admin", "superadmin", "admin"].includes(roleStr)) {
    return { mode: "super_admin", userId: callerId };
  }

  // Entregador designado ou dono da loja / diarista atribuída
  if (order.entregador_user_id === callerId || order.prestador_id === callerId) {
    return { mode: "operator", userId: callerId };
  }

  // Em diaristas o tomador também pode acionar o despacho pós-pagamento concluído
  if (serviceType === "diarista" && order.tomador_id === callerId) {
    return { mode: "operator", userId: callerId };
  }

  // Membro ativo do estabelecimento (gestao, gerencia, colaborador, prestador)
  if (order.prestador_id && serviceType !== "diarista") {
    const { data: estabs } = await supabaseAdmin
      .from("estabelecimentos")
      .select("id")
      .eq("owner_user_id", order.prestador_id);
    const estabIds = (estabs || []).map((e: any) => e.id).filter(Boolean);
    if (estabIds.length > 0) {
      const { data: membership } = await supabaseAdmin
        .from("estabelecimento_memberships")
        .select("id")
        .in("estabelecimento_id", estabIds)
        .eq("user_id", callerId)
        .eq("status", "active")
        .limit(1)
        .maybeSingle();
      if (membership?.id) {
        return { mode: "operator", userId: callerId };
      }
    }
  }

  throw new NfseHttpError(
    403,
    "forbidden",
    "Apenas a equipe autorizada do pedido/serviço ou Super Admin podem despachar a NFS-e.",
  );
}

serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(req) });
  }
  if (req.method !== "POST") {
    return jsonResponse(req, 405, {
      success: false,
      error: "method_not_allowed",
      message: "Use POST para despachar a NFS-e do pedido.",
    });
  }

  try {
    const supabaseAdmin = getAdminSupabaseClient();
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      throw new NfseHttpError(400, "invalid_body", "Corpo JSON inválido.");
    }

    const { serviceType, categoriaPlural, ordersTable } = normalizeOrderCategory(
      body.categoria ?? body.service_type,
    );
    const pedidoId = String(body.pedido_id ?? body.order_id ?? body.origem_id ?? "").trim();
    if (!UUID_RE.test(pedidoId)) {
      throw new NfseHttpError(400, "invalid_pedido_id", "pedido_id deve ser um UUID válido.");
    }

    const isDiarista = serviceType === "diarista";
    const isBarcos = serviceType === "barcos";
    const isRide = serviceType === "mototaxi" || serviceType === "carro";
    const isAmbulante = serviceType === "ambulante";
    const isPetPedido = serviceType === "pet_pedido";
    const isPetServico = serviceType === "pet_servico";
    const hasTaxaCols = !isRide && !isAmbulante;
    const selectCols = isDiarista
      ? "id, tomador_id, diarista_id, valor_base, valor_materiais, taxa_produtos, valor_total, status, payment_status, repasse_liberado, taxa_ubt_pct_aplicada, taxa_ubt_valor, nfse_emissao_id, nfse_dispatch_status"
      : isBarcos
        ? "id, tomador_id, prestador_id, tipo_servico, valor_bruto, status, payment_status, repasse_liberado, taxa_ubt_pct_aplicada, taxa_ubt_valor, nfse_emissao_id, nfse_dispatch_status"
        : isRide
          ? "id, tomador_id, prestador_id, type, estimated_price, final_price, status, payment_status, repasse_liberado, nfse_emissao_id, nfse_dispatch_status"
          : isAmbulante
            ? "id, tomador_id, prestador_id, modalidade, subtotal, delivery_fee, total, status, payment_status, repasse_liberado, nfse_emissao_id, nfse_dispatch_status"
            : isPetPedido
              ? "id, tomador_id, prestador_id, modalidade_entrega, subtotal_produtos, taxa_entrega, valor_total, status, payment_status, repasse_liberado, taxa_ubt_pct_aplicada, taxa_ubt_valor, nfse_emissao_id, nfse_dispatch_status"
              : isPetServico
                ? "id, tomador_id, prestador_id, subcategoria, valor_total, status, payment_status, repasse_liberado, taxa_ubt_pct_aplicada, taxa_ubt_valor, nfse_emissao_id, nfse_dispatch_status"
                : "id, tomador_id, prestador_id, entregador_user_id, modalidade, subtotal, taxa_entrega, total, status, payment_status, taxa_ubt_pct_aplicada, taxa_ubt_valor, nfse_emissao_id, nfse_dispatch_status";

    const { data: rawOrder, error: orderErr } = await supabaseAdmin
      .from(ordersTable)
      .select(selectCols)
      .eq("id", pedidoId)
      .maybeSingle();

    if (orderErr) {
      throw new NfseHttpError(503, "order_lookup_failed", orderErr.message);
    }
    if (!rawOrder) {
      throw new NfseHttpError(404, "order_not_found", "Pedido não encontrado.");
    }

    const order = isDiarista
      ? {
          id: rawOrder.id,
          tomador_id: rawOrder.tomador_id,
          prestador_id: rawOrder.diarista_id ?? null,
          entregador_user_id: null,
          modalidade: "presencial",
          subtotal: Number(rawOrder.valor_total ?? 0),
          taxa_entrega: 0,
          total: Number(rawOrder.valor_total ?? 0),
          status: rawOrder.status,
          payment_status: rawOrder.payment_status,
          repasse_liberado: Boolean(rawOrder.repasse_liberado),
          taxa_ubt_pct_aplicada: rawOrder.taxa_ubt_pct_aplicada,
          taxa_ubt_valor: rawOrder.taxa_ubt_valor,
          nfse_emissao_id: rawOrder.nfse_emissao_id,
          nfse_dispatch_status: rawOrder.nfse_dispatch_status,
        }
      : isBarcos
        ? {
            id: rawOrder.id,
            tomador_id: rawOrder.tomador_id,
            prestador_id: rawOrder.prestador_id ?? null,
            entregador_user_id: null,
            modalidade: rawOrder.tipo_servico || "passeio",
            subtotal: Number(rawOrder.valor_bruto ?? 0),
            taxa_entrega: 0,
            total: Number(rawOrder.valor_bruto ?? 0),
            status: rawOrder.status,
            payment_status: rawOrder.payment_status,
            repasse_liberado: Boolean(rawOrder.repasse_liberado),
            taxa_ubt_pct_aplicada: rawOrder.taxa_ubt_pct_aplicada,
            taxa_ubt_valor: rawOrder.taxa_ubt_valor,
            nfse_emissao_id: rawOrder.nfse_emissao_id,
            nfse_dispatch_status: rawOrder.nfse_dispatch_status,
          }
        : isRide
          ? {
              id: rawOrder.id,
              tomador_id: rawOrder.tomador_id,
              prestador_id: rawOrder.prestador_id ?? null,
              entregador_user_id: null,
              modalidade: rawOrder.type || "carona",
              subtotal: Number(rawOrder.final_price ?? rawOrder.estimated_price ?? 0),
              taxa_entrega: 0,
              total: Number(rawOrder.final_price ?? rawOrder.estimated_price ?? 0),
              status: rawOrder.status,
              payment_status: rawOrder.payment_status,
              repasse_liberado: Boolean(rawOrder.repasse_liberado),
              taxa_ubt_pct_aplicada: null,
              taxa_ubt_valor: null,
              nfse_emissao_id: rawOrder.nfse_emissao_id,
              nfse_dispatch_status: rawOrder.nfse_dispatch_status,
            }
          : isAmbulante
            ? {
                id: rawOrder.id,
                tomador_id: rawOrder.tomador_id,
                prestador_id: rawOrder.prestador_id ?? null,
                entregador_user_id: null,
                modalidade: rawOrder.modalidade || "entrega",
                subtotal: Number(rawOrder.subtotal ?? rawOrder.total ?? 0),
                taxa_entrega: Number(rawOrder.delivery_fee ?? 0),
                total: Number(rawOrder.total ?? 0),
                status: rawOrder.status,
                payment_status: rawOrder.payment_status,
                repasse_liberado: Boolean(rawOrder.repasse_liberado),
                taxa_ubt_pct_aplicada: null,
                taxa_ubt_valor: null,
                nfse_emissao_id: rawOrder.nfse_emissao_id,
                nfse_dispatch_status: rawOrder.nfse_dispatch_status,
              }
            : isPetPedido
              ? {
                  id: rawOrder.id,
                  tomador_id: rawOrder.tomador_id,
                  prestador_id: rawOrder.prestador_id ?? null,
                  entregador_user_id: null,
                  modalidade: rawOrder.modalidade_entrega || "entrega",
                  subtotal: Number(rawOrder.subtotal_produtos ?? rawOrder.valor_total ?? 0),
                  taxa_entrega: Number(rawOrder.taxa_entrega ?? 0),
                  total: Number(rawOrder.valor_total ?? 0),
                  status: rawOrder.status,
                  payment_status: rawOrder.payment_status,
                  repasse_liberado: Boolean(rawOrder.repasse_liberado),
                  taxa_ubt_pct_aplicada: rawOrder.taxa_ubt_pct_aplicada,
                  taxa_ubt_valor: rawOrder.taxa_ubt_valor,
                  nfse_emissao_id: rawOrder.nfse_emissao_id,
                  nfse_dispatch_status: rawOrder.nfse_dispatch_status,
                }
              : isPetServico
                ? {
                    id: rawOrder.id,
                    tomador_id: rawOrder.tomador_id,
                    prestador_id: rawOrder.prestador_id ?? null,
                    entregador_user_id: null,
                    modalidade: rawOrder.subcategoria || "pet_servico",
                    subtotal: Number(rawOrder.valor_total ?? 0),
                    taxa_entrega: 0,
                    total: Number(rawOrder.valor_total ?? 0),
                    status: rawOrder.status,
                    payment_status: rawOrder.payment_status,
                    repasse_liberado: Boolean(rawOrder.repasse_liberado),
                    taxa_ubt_pct_aplicada: rawOrder.taxa_ubt_pct_aplicada,
                    taxa_ubt_valor: rawOrder.taxa_ubt_valor,
                    nfse_emissao_id: rawOrder.nfse_emissao_id,
                    nfse_dispatch_status: rawOrder.nfse_dispatch_status,
                  }
                : rawOrder;

    await resolveCallerAuthorization(req, supabaseAdmin, order, serviceType);

    const isPaid = String(order.payment_status || "").toLowerCase() === "paid";
    const isCompleted = String(order.status || "").toLowerCase() === "completed";
    const isPetDelivered = ["entregue", "concluido"].includes(String(order.status || "").toLowerCase());
    const isStatusPaid = String(order.status || "").toLowerCase() === "paid";
    const isInProgress = String(order.status || "").toLowerCase() === "in_progress";
    const isReleased = Boolean((order as any).repasse_liberado);
    const isEligible = isDiarista || isPetServico
      ? isPaid && isReleased && (isInProgress || isCompleted || isPetDelivered || isStatusPaid)
      : isPetPedido
        ? isPaid && isReleased && (isCompleted || isPetDelivered || isStatusPaid)
        : isRide || isAmbulante
          ? isPaid && isStatusPaid && isReleased
          : isBarcos
            ? isPaid && isCompleted && isReleased
            : isPaid && isCompleted;
    if (!isEligible) {
      return jsonResponse(req, 200, {
        success: true,
        dispatched: false,
        reason: "not_eligible",
        payment_status: order.payment_status,
        order_status: order.status,
      });
    }

    const idempotencyKey = `${serviceType}_pedido:${order.id}`;

    // 2) Idempotência: nunca reemitir nota já autorizada
    const { data: existingEmissao } = await supabaseAdmin
      .from("nfse_emissoes")
      .select("id, status, chave_acesso, numero_nfse")
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle();

    if (existingEmissao && existingEmissao.status === "authorized") {
      if (order.nfse_emissao_id !== existingEmissao.id || order.nfse_dispatch_status !== "authorized") {
        await supabaseAdmin
          .from(ordersTable)
          .update({
            nfse_emissao_id: existingEmissao.id,
            nfse_dispatch_status: "authorized",
            updated_at: new Date().toISOString(),
          })
          .eq("id", order.id);
      }
      return jsonResponse(req, 200, {
        success: true,
        dispatched: false,
        already_authorized: true,
        emissao_id: existingEmissao.id,
        chave_acesso: existingEmissao.chave_acesso,
        numero_nfse: existingEmissao.numero_nfse,
      });
    }

    // 3) Carregar configuração fiscal + pagamento aprovado canônico
    const [{ data: cfg }, { data: splitRow }] = await Promise.all([
      supabaseAdmin
        .from("nfse_config_fiscal")
        .select("taxa_intermediacao_padrao_pct, categorias_isentas")
        .eq("id", 1)
        .maybeSingle(),
      supabaseAdmin
        .from("pagamentos_split")
        .select("id, subtotal_produtos, taxa_entrega, taxa_ubt_pct_aplicada, base_amount, total_amount, application_fee_amount, ubt_amount, entity_amount, prize_worker_amount, prize_consumer_amount, godparent_amount")
        .eq("service_type", serviceType)
        .eq("service_id", order.id)
        .eq("status", "approved")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    const categoriasIsentas = new Set(
      (Array.isArray(cfg?.categorias_isentas) ? cfg.categorias_isentas : ["arte_cultura"]).map(
        (c: string) => String(c).trim().toLowerCase(),
      ),
    );
    categoriasIsentas.add("arte_cultura");

    if (categoriasIsentas.has(categoriaPlural)) {
      await supabaseAdmin
        .from(ordersTable)
        .update({ nfse_dispatch_status: "exempt", updated_at: new Date().toISOString() })
        .eq("id", order.id);
      return jsonResponse(req, 200, {
        success: true,
        dispatched: false,
        reason: "exempt",
      });
    }

    const taxaUbtPct = Number(
      splitRow?.taxa_ubt_pct_aplicada ??
        order.taxa_ubt_pct_aplicada ??
        cfg?.taxa_intermediacao_padrao_pct ??
        10.0,
    );
    const subtotalProdutos = round2(
      Number(splitRow?.subtotal_produtos ?? order.subtotal ?? 0),
    );
    const valorFreteInformativo = round2(
      String(order.modalidade || "").toLowerCase() === "entrega"
        ? Number(splitRow?.taxa_entrega ?? order.taxa_entrega ?? 0)
        : 0,
    );
    const valorTransacaoBruta = round2(
      subtotalProdutos > 0 ? subtotalProdutos + valorFreteInformativo : Number(order.total ?? 0),
    );

    // Base fiscal EXCLUSIVA = comissão efetiva UBT sobre subtotal_produtos (frete NUNCA soma na base!)
    const splitFeeFromDb = Number(splitRow?.application_fee_amount ?? 0);
    const splitSumFallback = splitRow
      ? round2(
          Number(splitRow.ubt_amount ?? 0) +
            Number(splitRow.entity_amount ?? 0) +
            Number(splitRow.prize_worker_amount ?? 0) +
            Number(splitRow.prize_consumer_amount ?? 0) +
            Number(splitRow.godparent_amount ?? 0),
        )
      : 0;
    const valorServicoNfse = round2(
      splitFeeFromDb > 0
        ? splitFeeFromDb
        : splitSumFallback > 0
          ? splitSumFallback
          : Number(order.taxa_ubt_valor ?? 0) > 0
            ? Number(order.taxa_ubt_valor)
            : (subtotalProdutos * taxaUbtPct) / 100,
    );

    if (!Number.isFinite(valorServicoNfse) || valorServicoNfse <= 0 || taxaUbtPct <= 0) {
      await supabaseAdmin
        .from(ordersTable)
        .update({ nfse_dispatch_status: "exempt", updated_at: new Date().toISOString() })
        .eq("id", order.id);
      return jsonResponse(req, 200, {
        success: true,
        dispatched: false,
        reason: "exempt",
      });
    }

    // 4) Resolver Tomador da NFS-e = EXCLUSIVAMENTE o Cliente/Tomador do pedido (CPF válido de 11 dígitos)
    const [{ data: tomadorUsuario }, { data: tomadorProfile }, { data: tomadorAuth }] =
      await Promise.all([
        supabaseAdmin
          .from("usuarios")
          .select("nome, cpf, email")
          .eq("id", order.tomador_id)
          .maybeSingle(),
        supabaseAdmin
          .from("profiles")
          .select("name, cpf, email")
          .eq("id", order.tomador_id)
          .maybeSingle(),
        supabaseAdmin.auth.admin.getUserById(order.tomador_id),
      ]);

    const cpfCliente = onlyDigits(
      tomadorUsuario?.cpf ||
        tomadorProfile?.cpf ||
        tomadorAuth?.user?.user_metadata?.cpf ||
        "",
    );
    const nomeCliente = String(
      tomadorUsuario?.nome ||
        tomadorProfile?.name ||
        tomadorAuth?.user?.user_metadata?.full_name ||
        "Cliente UBT",
    ).trim();
    const emailCliente = String(
      tomadorUsuario?.email ||
        tomadorProfile?.email ||
        tomadorAuth?.user?.email ||
        "",
    ).trim() || undefined;

    if (cpfCliente.length !== 11) {
      await supabaseAdmin
        .from(ordersTable)
        .update({
          ...(hasTaxaCols ? { taxa_ubt_pct_aplicada: taxaUbtPct, taxa_ubt_valor: valorServicoNfse } : {}),
          nfse_dispatch_status: "pending_tomador_cpf",
          updated_at: new Date().toISOString(),
        })
        .eq("id", order.id);

      return jsonResponse(req, 200, {
        success: true,
        dispatched: false,
        reason: "pending_tomador_cpf",
        message: "Cliente sem CPF válido (11 dígitos) — pedido concluído normalmente; NFS-e marcada como pending_tomador_cpf.",
      });
    }

    // 5) Marca como 'queued' e invoca nfse-emitir via service_role (nunca trava o pedido)
    await supabaseAdmin
      .from(ordersTable)
      .update({
        ...(hasTaxaCols ? { taxa_ubt_pct_aplicada: taxaUbtPct, taxa_ubt_valor: valorServicoNfse } : {}),
        nfse_dispatch_status: "queued",
        updated_at: new Date().toISOString(),
      })
      .eq("id", order.id);

    const supabaseUrl = (Deno.env.get("SUPABASE_URL") || "").trim();
    const serviceRoleKey = (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "").trim();

    const emitResp = await fetch(`${supabaseUrl}/functions/v1/nfse-emitir`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${serviceRoleKey}`,
        apikey: serviceRoleKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        idempotency_key: idempotencyKey,
        origem_tipo: isBarcos ? "barco_reserva" : `${serviceType}_pedido`,
        origem_id: order.id,
        categoria: categoriaPlural,
        tomador_tipo: "cpf",
        tomador_documento: cpfCliente,
        tomador_nome: nomeCliente.length >= 2 ? nomeCliente : "Cliente UBT",
        tomador_email: emailCliente,
        valor_transacao_bruta: valorTransacaoBruta,
        valor_frete_retido: valorFreteInformativo,
        taxa_intermediacao_pct: taxaUbtPct,
        valor_servico_nfse: valorServicoNfse,
        descricao_complementar: `Pedido #${order.id.slice(0, 8).toUpperCase()} (${categoriaPlural}).`,
      }),
    });

    const emitData = await emitResp.json().catch(() => ({}));
    const emissaoId = emitData?.emissao?.id ?? null;

    if (emitResp.ok && emitData?.skipped) {
      await supabaseAdmin
        .from(ordersTable)
        .update({ nfse_dispatch_status: "exempt", updated_at: new Date().toISOString() })
        .eq("id", order.id);
      return jsonResponse(req, 200, {
        success: true,
        dispatched: false,
        reason: "exempt",
      });
    }

    if (emitResp.ok && emitData?.success && emissaoId) {
      await supabaseAdmin
        .from(ordersTable)
        .update({
          nfse_emissao_id: emissaoId,
          nfse_dispatch_status: "authorized",
          updated_at: new Date().toISOString(),
        })
        .eq("id", order.id);

      return jsonResponse(req, 200, {
        success: true,
        dispatched: true,
        status: "authorized",
        emissao_id: emissaoId,
        chave_acesso: emitData?.emissao?.chave_acesso ?? null,
        numero_nfse: emitData?.emissao?.numero_nfse ?? null,
      });
    }

    await supabaseAdmin
      .from(ordersTable)
      .update({
        ...(emissaoId ? { nfse_emissao_id: emissaoId } : {}),
        nfse_dispatch_status: "error",
        updated_at: new Date().toISOString(),
      })
      .eq("id", order.id);

    return jsonResponse(req, 200, {
      success: true,
      dispatched: false,
      status: "error",
      emissao_id: emissaoId,
      error: emitData?.error || `HTTP_${emitResp.status}`,
      message: emitData?.message || "Falha ao transmitir NFS-e; pedido permanece concluído e reemissão disponível no Admin.",
    });
  } catch (err) {
    if (err instanceof NfseHttpError) {
      return jsonResponse(req, err.status, {
        success: false,
        error: err.code,
        message: err.message,
      });
    }
    return jsonResponse(req, 500, {
      success: false,
      error: "nfse_order_dispatch_error",
      message: err instanceof Error ? err.message : "Erro interno em nfse-order-dispatch.",
    });
  }
});
