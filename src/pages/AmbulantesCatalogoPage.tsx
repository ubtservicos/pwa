import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Camera,
  Search,
  Plus,
  Minus,
  ChevronRight,
  CheckCircle2,
  AlertCircle,
  ShoppingBag,
  RotateCcw,
  Check,
  Pencil,
  Layers,
  X,
  FolderPlus,
  ListChecks,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { Switch } from "@/components/ui/switch";
import {
  CATEGORIAS_MACRO,
  isAmbulanteCategoryHidden,
  isAmbulanteProductHidden,
  normalizeAmbulanteSlug,
  slugify,
} from "@/lib/ambulantesCatalog";
import {
  buildAmbulanteMenuTree,
  getItemOptionGroups,
  type MenuPriceMode,
  type MenuSelectionType,
  type RawMenuTreeNode,
  type RawProviderMenuConfig,
  type ResolvedMenuNode,
} from "@/lib/ambulanteMenuTree";
import { MenuSmartImportModal } from "@/components/MenuSmartImportModal";
import type {
  DefaultCatalogCandidate,
  MatchedImportedMenuItem,
} from "@/lib/menuImportMatcher";
export { CATEGORIAS_MACRO, slugify };

const VISIBLE_APP_CATEGORIAS = CATEGORIAS_MACRO.filter(
  (c) => !isAmbulanteCategoryHidden(c.nome),
);

export interface Fornecedor {
  id: string;
  nome_marca: string;
  logo_url?: string | null;
  ativo: boolean;
}

export interface ProdutoPadrao {
  id: string;
  id_fornecedor?: string | null;
  nome_produto: string;
  descricao?: string | null;
  preco_sugerido: number;
  imagem_url?: string | null;
  categoria: string;
  subcategoria?: string | null;
  ativo: boolean;
  fornecedores_padrao?: {
    id: string;
    nome_marca: string;
    logo_url?: string | null;
  } | null;
}

export interface ItemEstoque {
  id?: string;
  id_produto_padrao: string;
  preco_venda: number;
  quantidade: number;
  disponivel: boolean;
}

type AddTargetKind = "categoria" | "item" | "grupo" | "opcao";

type ModalMode =
  | { kind: "edit"; node: ResolvedMenuNode }
  | {
      kind: "add";
      targetKind: AddTargetKind;
      nivel: 1 | 2 | 3 | 4;
      parentId: string | null;
      categoriaSlug: string;
      parentLabel: string;
      defaultPriceMode?: MenuPriceMode;
    };

function resolveImageUrl(url?: string | null): string {
  if (!url) return "";
  if (url.startsWith("http://") || url.startsWith("https://") || url.startsWith("data:")) {
    return url;
  }
  const { data } = supabase.storage.from("catalogo-ambulantes").getPublicUrl(url);
  return data?.publicUrl || url;
}

function buildFallbackTreeNodes(): RawMenuTreeNode[] {
  return VISIBLE_APP_CATEGORIAS.map((c, idx) => {
    const slug = normalizeAmbulanteSlug(c.nome);
    return {
      id: `fallback-${slug}`,
      prestador_id: null,
      parent_id: null,
      categoria_slug: slug,
      nivel: 1,
      slug,
      nome: c.nome,
      subtitulo: c.desc,
      tipo_selecao: "categoria",
      preco_sugerido: 0,
      ordem: (idx + 1) * 10,
      obrigatorio: false,
      modo_preco: "base",
      ativo_padrao: true,
    };
  });
}

function formatOptionPriceTag(preco: number, modoPreco: MenuPriceMode): string {
  const formatted = preco.toFixed(2).replace(".", ",");
  if (modoPreco === "base") {
    return `R$ ${formatted}`;
  }
  if (preco <= 0) return "Incluso";
  return `+ R$ ${formatted}`;
}

function countItemOptions(item: ResolvedMenuNode): number {
  const { groups, directOptions } = getItemOptionGroups(item);
  return groups.reduce((acc, g) => acc + g.children.length, 0) + directOptions.length;
}

export default function AmbulantesCatalogoPage() {
  const navigate = useNavigate();
  const { categoriaSlug, marcaSlug } = useParams<{ categoriaSlug?: string; marcaSlug?: string }>();
  const activeSlug = categoriaSlug || marcaSlug;
  const user = useCurrentUser();

  // Árvore hierárquica unificada (Categoria -> Item -> Grupo de Opções -> Opção)
  const [rawTreeNodes, setRawTreeNodes] = useState<RawMenuTreeNode[]>([]);
  const [rawMenuConfigs, setRawMenuConfigs] = useState<RawProviderMenuConfig[]>([]);
  const [busyNodeId, setBusyNodeId] = useState<string | null>(null);

  // Modal Editar / Adicionar nó em qualquer nível (1..4)
  const [modalState, setModalState] = useState<ModalMode | null>(null);
  const [modalNome, setModalNome] = useState("");
  const [modalSubtitulo, setModalSubtitulo] = useState("");
  const [modalPreco, setModalPreco] = useState("0,00");
  const [modalTipoSelecao, setModalTipoSelecao] = useState<MenuSelectionType>("item");
  const [modalObrigatorio, setModalObrigatorio] = useState(false);
  const [modalModoPreco, setModalModoPreco] = useState<MenuPriceMode>("adicional");
  const [savingModal, setSavingModal] = useState(false);

  // Modal de confirmação "Voltar para configuração padrão" (escopo total ou da categoria aberta)
  const [resetConfirmScope, setResetConfirmScope] = useState<
    | { kind: "all" }
    | { kind: "category"; categoriaSlug: string; categoriaNome: string }
    | null
  >(null);
  const [resettingMenu, setResettingMenu] = useState(false);
  const [showSmartImportModal, setShowSmartImportModal] = useState(false);

  // Catálogo padrão e estoque diário (compatibilidade com estoque_ambulante)
  const [products, setProducts] = useState<ProdutoPadrao[]>([]);
  const [estoque, setEstoque] = useState<Record<string, ItemEstoque>>({});
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<{ text: string; type: "success" | "error" } | null>(null);

  // Filtros
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedGroupFilter, setSelectedGroupFilter] = useState<string>("Todas");
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (savingTimerRef.current) clearTimeout(savingTimerRef.current);
    };
  }, []);

  const showToast = useCallback((text: string, type: "success" | "error" = "success") => {
    setFeedbackMsg({ text, type });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setFeedbackMsg(null), 3000);
  }, []);

  const loadAllData = useCallback(async () => {
    try {
      setLoading(true);

      const safeFetchTree = async (): Promise<RawMenuTreeNode[]> => {
        try {
          const { data, error } = await supabase
            .from("ambulante_menu_tree")
            .select(
              "id, prestador_id, parent_id, categoria_slug, nivel, slug, nome, subtitulo, tipo_selecao, preco_sugerido, ordem, obrigatorio, modo_preco, ativo_padrao",
            )
            .order("ordem");
          if (error || !Array.isArray(data)) return [];
          return data as RawMenuTreeNode[];
        } catch {
          return [];
        }
      };

      const safeFetchConfigs = async (): Promise<RawProviderMenuConfig[]> => {
        if (!user.uid) return [];
        try {
          const { data, error } = await supabase
            .from("prestador_ambulante_menu_config")
            .select("id, prestador_id, node_id, nome_custom, subtitulo_custom, preco_venda, ativo")
            .eq("prestador_id", user.uid);
          if (error || !Array.isArray(data)) return [];
          return data as RawProviderMenuConfig[];
        } catch {
          return [];
        }
      };

      const safeFetchProdutos = async (): Promise<ProdutoPadrao[]> => {
        try {
          const { data, error } = await supabase
            .from("produtos_padrao")
            .select(`
              id,
              id_fornecedor,
              nome_produto,
              descricao,
              preco_sugerido,
              imagem_url,
              categoria,
              subcategoria,
              ativo,
              fornecedores_padrao (
                id,
                nome_marca,
                logo_url
              )
            `)
            .eq("ativo", true)
            .order("nome_produto");
          if (error || !Array.isArray(data)) return [];
          return (data as unknown as ProdutoPadrao[]).filter((p) => !isAmbulanteProductHidden(p));
        } catch {
          return [];
        }
      };

      const safeFetchEstoque = async () => {
        if (!user.uid) return [];
        try {
          const { data, error } = await supabase
            .from("estoque_ambulante")
            .select("id, id_produto_padrao, preco_venda, quantidade, disponivel")
            .eq("id_ambulante", user.uid);
          if (error || !Array.isArray(data)) return [];
          return data;
        } catch {
          return [];
        }
      };

      const [treeRows, configRows, visibleProds, estoqueData] = await Promise.all([
        safeFetchTree(),
        safeFetchConfigs(),
        safeFetchProdutos(),
        safeFetchEstoque(),
      ]);

      setRawTreeNodes(treeRows.length > 0 ? treeRows : buildFallbackTreeNodes());
      setRawMenuConfigs(configRows);
      setProducts(visibleProds);

      const map: Record<string, ItemEstoque> = {};
      const drafts: Record<string, string> = {};
      estoqueData.forEach((item: any) => {
        const pv = Number(item.preco_venda || 0);
        map[item.id_produto_padrao] = {
          id: item.id,
          id_produto_padrao: item.id_produto_padrao,
          preco_venda: pv,
          quantidade: Number(item.quantidade || 0),
          disponivel: item.disponivel !== false,
        };
        if (pv > 0) {
          drafts[item.id_produto_padrao] = pv.toFixed(2).replace(".", ",");
        }
      });
      setEstoque(map);
      setPriceDrafts(drafts);
    } catch (err: any) {
      console.error("Erro ao carregar dados do catálogo:", err);
      showToast("Não foi possível carregar os itens. Tente recarregar a página.", "error");
    } finally {
      setLoading(false);
    }
  }, [user.uid, showToast]);

  useEffect(() => {
    void loadAllData();
  }, [loadAllData]);

  // Árvore completa resolvida para o prestador atual (níveis 1 -> 2 -> 3 -> 4)
  const menuTree = useMemo(
    () =>
      buildAmbulanteMenuTree(rawTreeNodes, rawMenuConfigs, {
        providerId: user.uid || null,
        onlyEffectiveActive: false,
      }),
    [rawTreeNodes, rawMenuConfigs, user.uid],
  );

  // Candidatos do catálogo padrão de Ambulantes (itens nível 2 globais) para o motor de match
  const defaultAmbulanteImportCatalog = useMemo<DefaultCatalogCandidate[]>(() => {
    const catNameBySlug = new Map<string, string>();
    for (const c of menuTree) {
      catNameBySlug.set(c.categoriaSlug, c.nome);
    }
    return rawTreeNodes
      .filter((n) => n.nivel === 2 && !n.prestador_id)
      .map((n) => ({
        id: n.id,
        nome: n.nome,
        tipo_item: "produto",
        categoria: catNameBySlug.get(n.categoria_slug) || n.categoria_slug,
        descricao: n.subtitulo ?? null,
        preco_sugerido: Number(n.preco_sugerido || 0),
      }));
  }, [rawTreeNodes, menuTree]);

  const handleApplyAmbulanteSmartImport = async (
    selectedItems: MatchedImportedMenuItem[],
  ): Promise<{ matchedSaved: number; newSaved: number }> => {
    if (!user.uid) throw new Error("Faça login para importar itens no seu cardápio.");

    let matchedSaved = 0;
    let newSaved = 0;
    const nowIso = new Date().toISOString();

    const defaultCategory = menuTree.find((c) => !c.id.startsWith("fallback-")) || menuTree[0] || null;

    const resolveCategoryForImport = (rawCategory: string) => {
      const targetSlug = normalizeAmbulanteSlug(rawCategory);
      if (targetSlug) {
        const match = menuTree.find(
          (c) =>
            c.categoriaSlug === targetSlug ||
            c.slug === targetSlug ||
            normalizeAmbulanteSlug(c.nome).includes(targetSlug) ||
            targetSlug.includes(normalizeAmbulanteSlug(c.nome)),
        );
        if (match) return match;
      }
      return defaultCategory;
    };

    for (const item of selectedItems) {
      const cleanName = item.nome.trim();
      if (!cleanName) continue;
      const price = Number(item.preco_unico ?? 0);

      if (item.status === "MATCH_PADRAO" && item.matchedCatalogId && !item.matchedCatalogId.startsWith("fallback-")) {
        const { error } = await supabase.from("prestador_ambulante_menu_config").upsert(
          {
            prestador_id: user.uid,
            node_id: item.matchedCatalogId,
            subtitulo_custom: item.descricao.trim() || item.volume.trim() || null,
            preco_venda: Number(price.toFixed(2)),
            ativo: true,
            updated_at: nowIso,
          },
          { onConflict: "prestador_id,node_id" },
        );
        if (error) throw error;
        matchedSaved++;
      } else {
        const catNode = resolveCategoryForImport(item.categoria);
        const catSlug =
          catNode?.categoriaSlug || normalizeAmbulanteSlug(item.categoria) || "outros";
        const baseSlug = normalizeAmbulanteSlug(cleanName) || `item-${Date.now()}`;
        const uniqueSlug = `${baseSlug}-${Date.now().toString(36).slice(-4)}-${newSaved}`;

        const { data: inserted, error: insErr } = await supabase
          .from("ambulante_menu_tree")
          .insert({
            prestador_id: user.uid,
            parent_id: catNode && !catNode.id.startsWith("fallback-") ? catNode.id : null,
            categoria_slug: catSlug,
            nivel: 2,
            slug: uniqueSlug,
            nome: cleanName,
            subtitulo: item.descricao.trim() || item.volume.trim() || null,
            tipo_selecao: "item",
            preco_sugerido: Number(price.toFixed(2)),
            ordem: 999,
            obrigatorio: false,
            modo_preco: "base",
            ativo_padrao: true,
          })
          .select("id")
          .single();
        if (insErr || !inserted?.id) {
          throw insErr || new Error(`Falha ao cadastrar "${cleanName}" no cardápio.`);
        }

        const { error: cfgErr } = await supabase.from("prestador_ambulante_menu_config").upsert(
          {
            prestador_id: user.uid,
            node_id: inserted.id,
            nome_custom: cleanName,
            subtitulo_custom: item.descricao.trim() || item.volume.trim() || null,
            preco_venda: Number(price.toFixed(2)),
            ativo: true,
            updated_at: nowIso,
          },
          { onConflict: "prestador_id,node_id" },
        );
        if (cfgErr) throw cfgErr;
        newSaved++;
      }
    }

    showToast(`Importação concluída: ${matchedSaved} do Padrão + ${newSaved} novos salvos!`);
    await loadAllData();
    return { matchedSaved, newSaved };
  };

  // Categoria ativa com base no parâmetro de rota
  const activeCategoryNode = useMemo(() => {
    if (!activeSlug) return null;
    const normActive = normalizeAmbulanteSlug(activeSlug);
    return (
      menuTree.find(
        (c) =>
          c.slug === normActive ||
          c.categoriaSlug === normActive ||
          normalizeAmbulanteSlug(c.nome) === normActive ||
          c.slug.startsWith(normActive) ||
          normActive.startsWith(c.slug),
      ) || null
    );
  }, [activeSlug, menuTree]);

  useEffect(() => {
    setSelectedGroupFilter("Todas");
    setSearchQuery("");
  }, [activeSlug]);

  const parsePriceDraft = (raw?: string): number | null => {
    if (raw === undefined || raw === null) return null;
    const cleaned = String(raw).replace(/[^\d.,]/g, "").replace(",", ".").trim();
    if (!cleaned) return null;
    const val = Number(cleaned);
    if (!Number.isFinite(val) || val < 0) return null;
    return Number(val.toFixed(2));
  };

  // Toggle Ativo/Inativo em qualquer nível (salva exclusivamente no perfil individual do prestador)
  const handleToggleNodeActive = async (node: ResolvedMenuNode, nextActive: boolean) => {
    if (!user.uid) {
      showToast("Faça login para alterar o status do cardápio.", "error");
      return;
    }

    const existingCfg = rawMenuConfigs.find((c) => c.node_id === node.id);
    const optimisticRow: RawProviderMenuConfig = {
      id: existingCfg?.id,
      prestador_id: user.uid,
      node_id: node.id,
      nome_custom: existingCfg?.nome_custom ?? null,
      subtitulo_custom: existingCfg?.subtitulo_custom ?? null,
      preco_venda: existingCfg?.preco_venda ?? null,
      ativo: nextActive,
    };

    setRawMenuConfigs((prev) => {
      const idx = prev.findIndex((c) => c.node_id === node.id);
      if (idx >= 0) {
        const clone = [...prev];
        clone[idx] = optimisticRow;
        return clone;
      }
      return [...prev, optimisticRow];
    });

    if (node.id.startsWith("fallback-")) {
      showToast(nextActive ? `"${node.nome}" ativado.` : `"${node.nome}" pausado.`);
      return;
    }

    setBusyNodeId(node.id);
    try {
      const { error } = await supabase.from("prestador_ambulante_menu_config").upsert(
        {
          prestador_id: user.uid,
          node_id: node.id,
          nome_custom: optimisticRow.nome_custom,
          subtitulo_custom: optimisticRow.subtitulo_custom,
          preco_venda: optimisticRow.preco_venda,
          ativo: nextActive,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "prestador_id,node_id" },
      );
      if (error) throw error;
      showToast(nextActive ? `"${node.nome}" ativado no cardápio.` : `"${node.nome}" desativado.`);
    } catch (err: any) {
      console.error("Erro ao alternar status do nó do cardápio:", err);
      showToast("Erro ao salvar alteração no banco.", "error");
    } finally {
      setBusyNodeId(null);
    }
  };

  const openEditModal = (node: ResolvedMenuNode) => {
    setModalState({ kind: "edit", node });
    setModalNome(node.nome);
    setModalSubtitulo(node.subtitulo || "");
    setModalPreco(node.precoVenda.toFixed(2).replace(".", ","));
    setModalTipoSelecao(node.tipoSelecao);
    setModalObrigatorio(Boolean(node.obrigatorio));
    setModalModoPreco(node.modoPreco || (node.nivel === 2 ? "base" : "adicional"));
  };

  const openAddModal = (
    targetKind: AddTargetKind,
    nivel: 1 | 2 | 3 | 4,
    parentId: string | null,
    categoriaSlug: string,
    parentLabel: string,
    defaultPriceMode?: MenuPriceMode,
  ) => {
    setModalState({
      kind: "add",
      targetKind,
      nivel,
      parentId,
      categoriaSlug,
      parentLabel,
      defaultPriceMode,
    });
    setModalNome("");
    setModalSubtitulo("");
    setModalPreco("0,00");
    setModalTipoSelecao(
      targetKind === "categoria"
        ? "categoria"
        : targetKind === "item"
          ? "item"
          : targetKind === "grupo"
            ? "grupo_unico"
            : "opcao",
    );
    setModalObrigatorio(targetKind === "grupo");
    setModalModoPreco(
      defaultPriceMode ??
        (targetKind === "item" || targetKind === "categoria" ? "base" : "adicional"),
    );
  };

  const handleSaveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalState || !user.uid) return;

    const cleanNome = modalNome.trim();
    if (!cleanNome) {
      showToast("Informe um nome válido.", "error");
      return;
    }
    const parsedPrice = parsePriceDraft(modalPreco);
    if (parsedPrice === null) {
      showToast("Informe um valor válido (0,00 ou maior).", "error");
      return;
    }
    const cleanSub = modalSubtitulo.trim() || null;

    setSavingModal(true);
    try {
      if (modalState.kind === "edit") {
        const target = modalState.node;
        const isGroupEdit =
          target.tipoSelecao === "grupo_unico" || target.tipoSelecao === "grupo_multiplo";
        const nextConfig: RawProviderMenuConfig = {
          prestador_id: user.uid,
          node_id: target.id,
          nome_custom: cleanNome,
          subtitulo_custom: cleanSub,
          preco_venda: isGroupEdit ? 0 : parsedPrice,
          ativo: target.ownActive,
        };

        // Otimista
        setRawMenuConfigs((prev) => {
          const idx = prev.findIndex((c) => c.node_id === target.id);
          if (idx >= 0) {
            const clone = [...prev];
            clone[idx] = { ...clone[idx], ...nextConfig };
            return clone;
          }
          return [...prev, nextConfig];
        });

        if (target.isCustom) {
          setRawTreeNodes((prev) =>
            prev.map((n) =>
              n.id === target.id
                ? {
                    ...n,
                    nome: cleanNome,
                    subtitulo: cleanSub,
                    preco_sugerido: isGroupEdit ? 0 : parsedPrice,
                    tipo_selecao: isGroupEdit ? modalTipoSelecao : n.tipo_selecao,
                    obrigatorio: isGroupEdit ? modalObrigatorio : n.obrigatorio,
                    modo_preco: modalModoPreco,
                  }
                : n,
            ),
          );
        }

        if (!target.id.startsWith("fallback-")) {
          const { error: cfgErr } = await supabase
            .from("prestador_ambulante_menu_config")
            .upsert(
              {
                prestador_id: user.uid,
                node_id: target.id,
                nome_custom: cleanNome,
                subtitulo_custom: cleanSub,
                preco_venda: isGroupEdit ? 0 : parsedPrice,
                ativo: target.ownActive,
                updated_at: new Date().toISOString(),
              },
              { onConflict: "prestador_id,node_id" },
            );
          if (cfgErr) throw cfgErr;

          if (target.isCustom) {
            await supabase
              .from("ambulante_menu_tree")
              .update({
                nome: cleanNome,
                subtitulo: cleanSub,
                preco_sugerido: isGroupEdit ? 0 : parsedPrice,
                tipo_selecao: isGroupEdit ? modalTipoSelecao : target.tipoSelecao,
                obrigatorio: isGroupEdit ? modalObrigatorio : target.obrigatorio,
                modo_preco: modalModoPreco,
                updated_at: new Date().toISOString(),
              })
              .eq("id", target.id)
              .eq("prestador_id", user.uid);
          }
        }

        showToast(`"${cleanNome}" atualizado no seu cardápio!`);
        setModalState(null);
      } else {
        // kind === "add" (sempre salvo exclusivamente no perfil do prestador: prestador_id = user.uid)
        const baseSlug = normalizeAmbulanteSlug(cleanNome) || `item-${Date.now()}`;
        const uniqueSlug = `${baseSlug}-${Date.now().toString(36).slice(-4)}`;
        const catSlug =
          modalState.nivel === 1
            ? normalizeAmbulanteSlug(cleanNome) || uniqueSlug
            : modalState.categoriaSlug;

        const tipoSel: MenuSelectionType =
          modalState.targetKind === "categoria"
            ? "categoria"
            : modalState.targetKind === "item"
              ? "item"
              : modalState.targetKind === "grupo"
                ? modalTipoSelecao === "grupo_multiplo"
                  ? "grupo_multiplo"
                  : "grupo_unico"
                : "opcao";

        const isGroupAdd = modalState.targetKind === "grupo";
        const resolvedPriceMode: MenuPriceMode =
          modalState.targetKind === "categoria" || modalState.targetKind === "item"
            ? "base"
            : modalModoPreco;

        const insertPayload = {
          prestador_id: user.uid,
          parent_id:
            modalState.parentId && !modalState.parentId.startsWith("fallback-")
              ? modalState.parentId
              : null,
          categoria_slug: catSlug,
          nivel: modalState.nivel,
          slug: uniqueSlug,
          nome: cleanNome,
          subtitulo: cleanSub,
          tipo_selecao: tipoSel,
          preco_sugerido: isGroupAdd ? 0 : parsedPrice,
          ordem: 99,
          obrigatorio: isGroupAdd ? modalObrigatorio : false,
          modo_preco: resolvedPriceMode,
          ativo_padrao: true,
        };

        const { data: created, error } = await supabase
          .from("ambulante_menu_tree")
          .insert(insertPayload)
          .select(
            "id, prestador_id, parent_id, categoria_slug, nivel, slug, nome, subtitulo, tipo_selecao, preco_sugerido, ordem, obrigatorio, modo_preco, ativo_padrao",
          )
          .single();

        if (error) throw error;

        const createdNode: RawMenuTreeNode =
          created && !Array.isArray(created) && (created as any).id && (created as any).nome
            ? (created as RawMenuTreeNode)
            : {
                id: `local-${Date.now()}`,
                ...insertPayload,
              };

        setRawTreeNodes((prev) => [...prev, createdNode]);
        showToast(`"${cleanNome}" adicionado ao seu cardápio!`);
        setModalState(null);
      }
    } catch (err: any) {
      console.error("Erro ao salvar item da árvore de cardápio:", err);
      showToast(err?.message || "Não foi possível salvar. Tente novamente.", "error");
    } finally {
      setSavingModal(false);
    }
  };

  // Atualiza quantidade, disponibilidade ou preço próprio de produtos_padrao (estoque_ambulante)
  const updateItemEstoque = async (
    produto: ProdutoPadrao,
    novaQtd: number,
    disponivel: boolean,
    customPriceOverride?: number,
  ) => {
    if (!user.uid) {
      showToast("Faça login para salvar o estoque.", "error");
      return;
    }

    const clampedQtd = Math.max(0, novaQtd);
    const existingPrice = estoque[produto.id]?.preco_venda;
    const draftPrice = parsePriceDraft(priceDrafts[produto.id]);
    const resolvedPrice =
      customPriceOverride !== undefined
        ? customPriceOverride
        : draftPrice !== null && draftPrice > 0
          ? draftPrice
          : existingPrice && existingPrice > 0
            ? existingPrice
            : Number(produto.preco_sugerido || 0);

    if (!Number.isFinite(resolvedPrice) || resolvedPrice <= 0) {
      showToast("Informe um preço de venda maior que R$ 0,00.", "error");
      return;
    }

    const precoVenda = Number(resolvedPrice.toFixed(2));

    setEstoque((prev) => ({
      ...prev,
      [produto.id]: {
        id_produto_padrao: produto.id,
        quantidade: clampedQtd,
        preco_venda: precoVenda,
        disponivel,
      },
    }));
    setPriceDrafts((prev) => ({
      ...prev,
      [produto.id]: precoVenda.toFixed(2).replace(".", ","),
    }));

    setSavingId(produto.id);

    try {
      const { error } = await supabase.from("estoque_ambulante").upsert(
        {
          id_ambulante: user.uid,
          id_produto_padrao: produto.id,
          quantidade: clampedQtd,
          preco_venda: precoVenda,
          disponivel,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "id_ambulante,id_produto_padrao" },
      );
      if (error) throw error;
    } catch (err: any) {
      console.error("Erro ao salvar estoque no Supabase:", err);
      showToast("Erro ao sincronizar com o banco.", "error");
    } finally {
      if (savingTimerRef.current) clearTimeout(savingTimerRef.current);
      savingTimerRef.current = setTimeout(() => setSavingId(null), 400);
    }
  };

  const handleSaveCustomPrice = async (prod: ProdutoPadrao) => {
    const parsed = parsePriceDraft(priceDrafts[prod.id]);
    if (parsed === null || parsed <= 0) {
      showToast("Preço inválido. Informe um valor maior que R$ 0,00.", "error");
      return;
    }
    const item = estoque[prod.id];
    const qtdAtual = item ? item.quantidade : 0;
    const isDisponivel = item ? item.disponivel : true;
    await updateItemEstoque(prod, qtdAtual, isDisponivel, parsed);
    showToast(`Preço atualizado para R$ ${parsed.toFixed(2).replace(".", ",")}`);
  };

  // Reverte exclusivamente as personalizações do prestador logado (prestador_id = user.uid)
  const handleConfirmResetMenu = async () => {
    if (!resetConfirmScope || !user.uid) return;
    setResettingMenu(true);
    try {
      if (resetConfirmScope.kind === "all") {
        const { error: cfgErr } = await supabase
          .from("prestador_ambulante_menu_config")
          .delete()
          .eq("prestador_id", user.uid);
        if (cfgErr) throw cfgErr;

        const { error: treeErr } = await supabase
          .from("ambulante_menu_tree")
          .delete()
          .eq("prestador_id", user.uid);
        if (treeErr) throw treeErr;

        showToast("Seu cardápio foi restaurado para a configuração padrão oficial!");
      } else {
        const targetSlug = resetConfirmScope.categoriaSlug;
        const categoryNodeIds = rawTreeNodes
          .filter((n) => normalizeAmbulanteSlug(n.categoria_slug) === targetSlug)
          .map((n) => n.id);

        if (categoryNodeIds.length > 0) {
          const { error: cfgErr } = await supabase
            .from("prestador_ambulante_menu_config")
            .delete()
            .eq("prestador_id", user.uid)
            .in("node_id", categoryNodeIds);
          if (cfgErr) throw cfgErr;
        }

        const { error: treeErr } = await supabase
          .from("ambulante_menu_tree")
          .delete()
          .eq("prestador_id", user.uid)
          .eq("categoria_slug", targetSlug);
        if (treeErr) throw treeErr;

        showToast(`Categoria "${resetConfirmScope.categoriaNome}" restaurada para o padrão oficial!`);
      }

      setResetConfirmScope(null);
      await loadAllData();
    } catch (err: any) {
      console.error("Erro ao restaurar cardápio padrão:", err);
      showToast(err?.message || "Não foi possível restaurar o cardápio padrão.", "error");
    } finally {
      setResettingMenu(false);
    }
  };

  const totalItensCarrinho = useMemo(
    () =>
      Object.values(estoque).reduce(
        (acc, curr) => acc + (curr.quantidade > 0 ? curr.quantidade : 0),
        0,
      ),
    [estoque],
  );

  const activeCategoriesCount = useMemo(
    () => menuTree.filter((c) => c.ownActive).length,
    [menuTree],
  );

  const contagemPorCategoriaSlug = useMemo(() => {
    const map: Record<string, number> = {};
    Object.entries(estoque).forEach(([prodId, item]) => {
      if (item.quantidade > 0) {
        const prod = products.find((p) => p.id === prodId);
        if (prod?.categoria) {
          const slug = normalizeAmbulanteSlug(prod.categoria);
          map[slug] = (map[slug] || 0) + item.quantidade;
        }
      }
    });
    return map;
  }, [estoque, products]);

  // Produtos padrão da categoria ativa (compatibilidade estoque_ambulante)
  const produtosDaCategoria = useMemo(() => {
    if (!activeCategoryNode) return [];
    const targetSlug = activeCategoryNode.categoriaSlug;
    return products.filter((p) => normalizeAmbulanteSlug(p.categoria) === targetSlug);
  }, [products, activeCategoryNode]);

  const gruposDisponiveis = useMemo(() => {
    const groups = new Set<string>();
    produtosDaCategoria.forEach((p) => {
      if (p.subcategoria && p.subcategoria.trim()) {
        groups.add(p.subcategoria.trim());
      }
    });
    return ["Todas", ...Array.from(groups).sort()];
  }, [produtosDaCategoria]);

  const produtosExibidos = useMemo(() => {
    return produtosDaCategoria.filter((p) => {
      const matchSearch =
        searchQuery.trim() === "" ||
        p.nome_produto.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (p.descricao && p.descricao.toLowerCase().includes(searchQuery.toLowerCase())) ||
        (p.fornecedores_padrao?.nome_marca &&
          p.fornecedores_padrao.nome_marca.toLowerCase().includes(searchQuery.toLowerCase())) ||
        (p.subcategoria && p.subcategoria.toLowerCase().includes(searchQuery.toLowerCase()));

      const matchGroup =
        selectedGroupFilter === "Todas" ||
        (p.subcategoria && p.subcategoria.trim() === selectedGroupFilter);

      return matchSearch && matchGroup;
    });
  }, [produtosDaCategoria, searchQuery, selectedGroupFilter]);

  // Busca profunda em Itens (Nível 2), Grupos de Opções (Nível 3) e Opções (Nível 4)
  const filteredTreeItems = useMemo(() => {
    if (!activeCategoryNode) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return activeCategoryNode.children;
    return activeCategoryNode.children.filter(
      (item) =>
        item.nome.toLowerCase().includes(q) ||
        (item.subtitulo || "").toLowerCase().includes(q) ||
        item.children.some(
          (lvl3) =>
            lvl3.nome.toLowerCase().includes(q) ||
            (lvl3.subtitulo || "").toLowerCase().includes(q) ||
            lvl3.children.some(
              (lvl4) =>
                lvl4.nome.toLowerCase().includes(q) ||
                (lvl4.subtitulo || "").toLowerCase().includes(q),
            ),
        ),
    );
  }, [activeCategoryNode, searchQuery]);

  const modalIsGroup =
    (modalState?.kind === "add" && modalState.targetKind === "grupo") ||
    (modalState?.kind === "edit" &&
      (modalState.node.tipoSelecao === "grupo_unico" ||
        modalState.node.tipoSelecao === "grupo_multiplo"));

  const modalShowsPrice =
    !modalIsGroup &&
    ((modalState?.kind === "edit" && modalState.node.nivel > 1) ||
      (modalState?.kind === "add" && modalState.nivel > 1));

  const modalShowsPriceMode =
    modalIsGroup ||
    (modalState?.kind === "add" && modalState.targetKind === "opcao") ||
    (modalState?.kind === "edit" &&
      (modalState.node.nivel === 4 || modalState.node.tipoSelecao === "opcao"));

  return (
    <div
      data-testid="ambulantes-catalogo-root"
      className="min-h-dvh overflow-y-auto pb-40 pb-[calc(10rem+env(safe-area-inset-bottom))] text-white font-sans bg-[#09090B]"
    >
      {/* Toast Feedback */}
      {feedbackMsg && (
        <div className="fixed top-5 left-1/2 -translate-x-1/2 z-[10150] animate-in fade-in slide-in-from-top-4 duration-200">
          <div
            className={`flex items-center gap-2 px-4 py-2.5 rounded-full text-xs font-semibold shadow-2xl backdrop-blur-md border ${
              feedbackMsg.type === "success"
                ? "bg-[#121215] text-[#00E676] border-[#00E676]/40"
                : "bg-[#121215] text-rose-400 border-rose-500/40"
            }`}
          >
            {feedbackMsg.type === "success" ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
            <span>{feedbackMsg.text}</span>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* NÍVEL 1: CATEGORIAS (TOGGLE + EDITAR + ADICIONAR)                     */}
      {/* ===================================================================== */}
      {!activeCategoryNode ? (
        <div className="max-w-2xl mx-auto px-4 pt-6">
          <div className="flex items-center justify-between mb-5">
            <button
              type="button"
              onClick={() => navigate("/app/prestador/ambulantes/online")}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold text-zinc-300 hover:text-white bg-[#121215] border border-zinc-800 transition cursor-pointer"
            >
              <ArrowLeft size={14} />
              Voltar ao Radar
            </button>
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[#00E676] shadow-[0_0_8px_#00E676] animate-pulse" />
              <span className="text-xs font-bold text-[#00E676] uppercase tracking-wider">
                Cardápio Inteligente
              </span>
            </div>
          </div>

          <div className="mb-5">
            <h1 className="text-2xl font-bold tracking-normal text-white mb-1 flex items-center gap-2">
              <ShoppingBag className="text-[#00E676]" size={24} />
              Meu Cardápio de Praia
            </h1>
            <p className="text-sm text-zinc-400">
              Ative, edite ou adicione categorias, itens, grupos de opções e opções conforme o que você oferece hoje.
            </p>
          </div>

          {/* Card Resumo + Botão Nova Categoria */}
          <div className="p-5 rounded-2xl mb-6 bg-[#121215] border border-[#00E676]/30 shadow-[0_4px_24px_rgba(0,230,118,0.08)]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs uppercase font-bold text-zinc-400 tracking-wider mb-1">
                  Cardápio Ativo Hoje
                </p>
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-bold text-white">
                    {activeCategoriesCount} de {menuTree.length}
                  </span>
                  <span className="text-xs text-zinc-400">categorias ativas</span>
                </div>
                <p className="text-xs text-[#00E676] mt-1 font-semibold">
                  {totalItensCarrinho}{" "}
                  {totalItensCarrinho === 1 ? "unidade em estoque diário" : "unidades em estoque diário"}
                </p>
              </div>

              <button
                type="button"
                data-testid="menu-add-category-btn"
                onClick={() => openAddModal("categoria", 1, null, "", "Cardápio Principal", "base")}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl font-bold text-xs bg-[#00E676] text-[#09090B] hover:bg-[#00d36b] transition cursor-pointer border-0"
              >
                <FolderPlus size={15} />
                Nova Categoria
              </button>
            </div>

            <div className="mt-3.5">
              <button
                type="button"
                data-testid="ambulante-smart-import-btn"
                onClick={() => setShowSmartImportModal(true)}
                className="w-full py-2.5 px-3.5 rounded-xl bg-gradient-to-r from-[#00E676]/15 via-[#09090B] to-amber-400/15 hover:border-[#00E676]/60 border border-[#00E676]/35 text-white font-sans text-xs font-bold flex items-center justify-between gap-2 cursor-pointer transition"
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  <Camera size={15} className="text-[#00E676] shrink-0" />
                  <span className="truncate">Importar Cardápio (Foto ou Excel)</span>
                </span>
                <span className="px-2 py-0.5 rounded-full bg-[#00E676]/20 text-[#00E676] text-[10px] font-extrabold shrink-0">
                  IA + XLSX
                </span>
              </button>
            </div>

            <div className="mt-4 pt-3 border-t border-zinc-800/80 flex items-center justify-between gap-2">
              <span className="text-[11px] text-zinc-500">
                Deseja recomeçar do catálogo oficial?
              </span>
              <button
                type="button"
                data-testid="menu-reset-default-all-btn"
                onClick={() => setResetConfirmScope({ kind: "all" })}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#09090B] hover:bg-zinc-900 border border-zinc-800 hover:border-amber-500/40 text-zinc-300 hover:text-amber-300 text-[11px] font-semibold transition-colors cursor-pointer"
              >
                <RotateCcw size={12} />
                Voltar para configuração padrão
              </button>
            </div>
          </div>

          {/* Lista de Categorias (Nível 1) */}
          <div className="space-y-3">
            <div className="flex items-center justify-between px-1 mb-1">
              <span className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                Categorias ({menuTree.length})
              </span>
              <span className="text-xs text-zinc-500 font-mono">Toque para gerenciar itens</span>
            </div>

            {loading ? (
              <div className="p-8 text-center text-xs text-zinc-400">Carregando cardápio...</div>
            ) : (
              menuTree.map((cat) => {
                const qtdHoje = contagemPorCategoriaSlug[cat.categoriaSlug] || 0;
                const activeChildrenCount = cat.children.filter((c) => c.ownActive).length;

                return (
                  <div
                    key={cat.id}
                    data-testid={`provider-cat-card-${cat.slug}`}
                    className={`p-4 rounded-2xl border transition-all ${
                      cat.ownActive
                        ? "bg-[#121215] border-zinc-800 hover:border-[#00E676]/50"
                        : "bg-[#121215]/50 border-zinc-800/70 opacity-60"
                    }`}
                  >
                    <div className="flex items-center gap-3.5">
                      <button
                        type="button"
                        onClick={() => navigate(`/app/prestador/ambulantes/cardapio/${cat.slug}`)}
                        className="flex items-center gap-3.5 flex-1 min-w-0 text-left bg-transparent border-0 p-0 cursor-pointer"
                      >
                        <div
                          className={`w-13 h-13 min-w-[52px] min-h-[52px] rounded-2xl flex items-center justify-center text-2xl shrink-0 border ${
                            cat.ownActive
                              ? "bg-[#18181B] border-[#00E676]/35"
                              : "bg-[#09090B] border-zinc-800"
                          }`}
                        >
                          {cat.emoji}
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <h2 className="font-sans text-[15px] font-bold text-white truncate m-0">
                              {cat.nome}
                            </h2>
                            {cat.isCustom && (
                              <span className="px-1.5 py-0.5 rounded bg-[#00E676]/15 text-[#00E676] text-[10px] font-semibold">
                                Própria
                              </span>
                            )}
                          </div>
                          {cat.subtitulo && (
                            <p className="font-sans text-xs text-zinc-400 line-clamp-1 mt-0.5 m-0">
                              {cat.subtitulo}
                            </p>
                          )}
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#18181B] text-zinc-300 border border-zinc-800">
                              {activeChildrenCount}/{cat.children.length}{" "}
                              {cat.children.length === 1 ? "item ativo" : "itens ativos"}
                            </span>
                            {qtdHoje > 0 && (
                              <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-[#00E676]/15 text-[#00E676] border border-[#00E676]/30">
                                {qtdHoje} un. estoque
                              </span>
                            )}
                          </div>
                        </div>
                      </button>

                      {/* Controles Nível 1: Editar, Toggle, Abrir */}
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          data-testid={`menu-edit-${cat.id}`}
                          aria-label={`Editar categoria ${cat.nome}`}
                          onClick={() => openEditModal(cat)}
                          className="w-8 h-8 rounded-lg bg-[#18181B] hover:bg-zinc-800 border border-zinc-700 text-zinc-300 hover:text-white flex items-center justify-center cursor-pointer"
                        >
                          <Pencil size={14} />
                        </button>

                        <Switch
                          data-testid={`menu-toggle-${cat.id}`}
                          aria-label={`Ativar ou desativar ${cat.nome}`}
                          disabled={busyNodeId === cat.id}
                          checked={cat.ownActive}
                          onCheckedChange={(checked) => void handleToggleNodeActive(cat, checked)}
                        />

                        <button
                          type="button"
                          aria-label={`Abrir ${cat.nome}`}
                          onClick={() => navigate(`/app/prestador/ambulantes/cardapio/${cat.slug}`)}
                          className="w-8 h-8 rounded-full bg-[#18181B] border border-zinc-800 hover:bg-[#00E676] hover:border-[#00E676] text-zinc-400 hover:text-[#09090B] flex items-center justify-center cursor-pointer transition-colors"
                        >
                          <ChevronRight size={16} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : (
        /* ===================================================================== */
        /* NÍVEIS 2, 3 & 4: ITENS -> GRUPOS DE OPÇÕES -> OPÇÕES                  */
        /* ===================================================================== */
        <div className="max-w-2xl mx-auto px-4 pt-6">
          {/* Topo limpo: ← Categorias + botão discreto de restaurar esta categoria */}
          <div className="flex items-center justify-between gap-2 mb-4">
            <button
              type="button"
              onClick={() => navigate("/app/prestador/ambulantes/cardapio")}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold text-zinc-300 hover:text-white bg-[#121215] border border-zinc-800 transition cursor-pointer"
            >
              <ArrowLeft size={14} />
              Categorias
            </button>

            <button
              type="button"
              data-testid="menu-reset-default-category-btn"
              onClick={() =>
                setResetConfirmScope({
                  kind: "category",
                  categoriaSlug: activeCategoryNode.categoriaSlug,
                  categoriaNome: activeCategoryNode.nome,
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-semibold text-zinc-400 hover:text-amber-300 bg-[#121215] border border-zinc-800 hover:border-amber-500/40 transition-colors cursor-pointer"
            >
              <RotateCcw size={12} />
              Voltar para configuração padrão
            </button>
          </div>

          {/* Cabeçalho da Categoria Ativa com Toggle e Editar */}
          <div className="p-4 rounded-2xl bg-[#121215] border border-zinc-800 mb-4">
            <div className="flex items-center gap-3">
              <span className="w-12 h-12 rounded-2xl bg-[#18181B] border border-zinc-800 flex items-center justify-center text-2xl shrink-0">
                {activeCategoryNode.emoji}
              </span>
              <div className="flex-1 min-w-0">
                <h1 className="font-sans text-lg font-bold text-white truncate m-0">
                  {activeCategoryNode.nome}
                </h1>
                {activeCategoryNode.subtitulo && (
                  <p className="font-sans text-xs text-zinc-400 line-clamp-1 m-0 mt-0.5">
                    {activeCategoryNode.subtitulo}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  data-testid={`menu-edit-${activeCategoryNode.id}`}
                  aria-label={`Editar ${activeCategoryNode.nome}`}
                  onClick={() => openEditModal(activeCategoryNode)}
                  className="w-8 h-8 rounded-lg bg-[#18181B] border border-zinc-700 text-zinc-300 hover:text-white flex items-center justify-center cursor-pointer"
                >
                  <Pencil size={14} />
                </button>
                <Switch
                  data-testid={`menu-toggle-${activeCategoryNode.id}`}
                  aria-label={`Ativar ou desativar categoria ${activeCategoryNode.nome}`}
                  checked={activeCategoryNode.ownActive}
                  onCheckedChange={(checked) =>
                    void handleToggleNodeActive(activeCategoryNode, checked)
                  }
                />
              </div>
            </div>

            {!activeCategoryNode.ownActive && (
              <div className="mt-3 rounded-xl px-3 py-2 bg-amber-500/10 border border-amber-500/35 text-xs text-amber-300">
                Categoria desativada: os clientes não verão nenhum item desta categoria até você reativá-la.
              </div>
            )}
          </div>

          {/* Barra de Busca */}
          <div className="relative mb-3">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500" size={16} />
            <input
              type="text"
              data-testid="menu-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar item ou opção..."
              className="w-full pl-10 pr-16 py-2.5 rounded-xl bg-[#121215] border border-zinc-800 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-[#00E676] transition"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-zinc-400 hover:text-white bg-transparent border-0 cursor-pointer"
              >
                Limpar
              </button>
            )}
          </div>

          {/* Botão "+ Adicionar Item" posicionado imediatamente abaixo do campo de busca */}
          <button
            type="button"
            data-testid="menu-add-item-btn"
            onClick={() =>
              openAddModal(
                "item",
                2,
                activeCategoryNode.id,
                activeCategoryNode.categoriaSlug,
                activeCategoryNode.nome,
                "base",
              )
            }
            className="w-full mb-5 inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] font-bold text-sm border-0 cursor-pointer shadow-[0_6px_20px_rgba(0,230,118,0.2)] transition-colors"
          >
            + Adicionar Item
          </button>

          {/* Árvore Hierárquica: Itens (Nível 2) -> Grupos de Opções (Nível 3) -> Opções (Nível 4) */}
          <section data-testid="provider-menu-tree-section" className="space-y-4 mb-7">
            <div className="flex items-center justify-between px-1">
              <h2 className="font-sans text-xs font-bold uppercase tracking-wider text-[#00E676] flex items-center gap-1.5 m-0">
                <Layers size={14} />
                ITENS &amp; OPÇÕES ({filteredTreeItems.length})
              </h2>
            </div>

            {filteredTreeItems.length === 0 ? (
              <div className="p-6 rounded-2xl bg-[#121215] border border-dashed border-zinc-800 text-center">
                <p className="text-sm font-bold text-white m-0">Nenhum item cadastrado nesta categoria</p>
                <p className="text-xs text-zinc-400 mt-1 mb-0">
                  Toque em &ldquo;+ Adicionar Item&rdquo; acima para incluir um item exclusivo no seu cardápio.
                </p>
              </div>
            ) : (
              filteredTreeItems.map((item) => {
                const itemEffective = item.effectiveActive;
                const { groups, directOptions } = getItemOptionGroups(item);
                const totalOpts = countItemOptions(item);
                const hasBaseOptionGroup = groups.some((g) => g.modoPreco === "base");

                return (
                  <div
                    key={item.id}
                    data-testid={`provider-item-card-${item.slug}`}
                    className={`rounded-2xl p-4 border transition-all ${
                      itemEffective
                        ? "bg-[#121215] border-zinc-800"
                        : "bg-[#121215]/50 border-zinc-800/70 opacity-60"
                    }`}
                  >
                    {/* Cabeçalho do Item (Nível 2) */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h3 className="font-sans text-[15px] font-bold text-white m-0">
                            {item.nome}
                          </h3>
                          {item.isCustom && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#00E676]/15 text-[#00E676]">
                              Próprio
                            </span>
                          )}
                          {totalOpts > 0 && (
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[#18181B] border border-zinc-700 text-zinc-300">
                              {totalOpts} {totalOpts === 1 ? "opção" : "opções"}
                            </span>
                          )}
                        </div>
                        {item.subtitulo && (
                          <p className="font-sans text-xs text-zinc-400 mt-0.5 m-0">{item.subtitulo}</p>
                        )}
                        <div className="mt-1 flex items-center gap-2">
                          {item.precoVenda > 0 ? (
                            <p className="font-sans text-xs font-bold text-[#00E676] m-0">
                              R$ {item.precoVenda.toFixed(2).replace(".", ",")}
                            </p>
                          ) : hasBaseOptionGroup ? (
                            <p className="font-sans text-[11px] font-medium text-zinc-400 m-0">
                              Preço definido pela opção escolhida
                            </p>
                          ) : null}
                        </div>
                      </div>

                      {/* Controles do Item (Nível 2): Editar + Toggle Ativo/Inativo */}
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          data-testid={`menu-edit-${item.id}`}
                          aria-label={`Editar item ${item.nome}`}
                          onClick={() => openEditModal(item)}
                          className="w-8 h-8 rounded-lg bg-[#18181B] hover:bg-zinc-800 border border-zinc-700 text-zinc-300 hover:text-white flex items-center justify-center cursor-pointer"
                        >
                          <Pencil size={13} />
                        </button>
                        <Switch
                          data-testid={`menu-toggle-${item.id}`}
                          aria-label={`Ativar ou desativar item ${item.nome}`}
                          disabled={!activeCategoryNode.ownActive || busyNodeId === item.id}
                          checked={item.ownActive}
                          onCheckedChange={(checked) => void handleToggleNodeActive(item, checked)}
                        />
                      </div>
                    </div>

                    {/* Grupos de Opções (Nível 3) + Opções (Nível 4) */}
                    {groups.length > 0 && (
                      <div className="mt-3.5 space-y-3">
                        {groups.map((grp) => {
                          const grpEffective = grp.effectiveActive;
                          return (
                            <div
                              key={grp.id}
                              data-testid={`provider-group-card-${grp.slug}`}
                              className={`rounded-xl p-3 border ${
                                grpEffective
                                  ? "bg-[#18181B]/75 border-zinc-800"
                                  : "bg-[#09090B]/60 border-zinc-800/60 opacity-55"
                              }`}
                            >
                              {/* Cabeçalho do Grupo de Opções */}
                              <div className="flex items-start justify-between gap-2 mb-2.5">
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <ListChecks size={13} className="text-[#00E676] shrink-0" />
                                    <span className="font-sans text-[13px] font-bold text-white">
                                      {grp.nome}
                                    </span>
                                    <span
                                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                        grp.obrigatorio
                                          ? "bg-amber-500/15 text-amber-300 border border-amber-500/30"
                                          : "bg-zinc-800 text-zinc-400 border border-zinc-700"
                                      }`}
                                    >
                                      {grp.obrigatorio ? "Obrigatório" : "Opcional"}
                                    </span>
                                    <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#09090B] text-zinc-300 border border-zinc-800">
                                      {grp.tipoSelecao === "grupo_multiplo"
                                        ? "Múltiplas"
                                        : "1 escolha"}
                                    </span>
                                    {grp.isCustom && (
                                      <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold bg-[#00E676]/15 text-[#00E676]">
                                        Próprio
                                      </span>
                                    )}
                                  </div>
                                  {grp.subtitulo && (
                                    <p className="font-sans text-[11px] text-zinc-400 mt-0.5 m-0">
                                      {grp.subtitulo}
                                    </p>
                                  )}
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    data-testid={`menu-edit-${grp.id}`}
                                    aria-label={`Editar grupo ${grp.nome}`}
                                    onClick={() => openEditModal(grp)}
                                    className="w-7 h-7 rounded-lg bg-[#121215] hover:bg-zinc-800 border border-zinc-700 text-zinc-300 hover:text-white flex items-center justify-center cursor-pointer"
                                  >
                                    <Pencil size={11} />
                                  </button>
                                  <Switch
                                    data-testid={`menu-toggle-${grp.id}`}
                                    aria-label={`Ativar ou desativar grupo ${grp.nome}`}
                                    disabled={!itemEffective || busyNodeId === grp.id}
                                    checked={grp.ownActive}
                                    onCheckedChange={(checked) =>
                                      void handleToggleNodeActive(grp, checked)
                                    }
                                  />
                                </div>
                              </div>

                              {/* Opções (Nível 4) dentro do Grupo */}
                              {grp.children.length > 0 && (
                                <div className="space-y-1.5 pl-2 border-l-2 border-zinc-800">
                                  {grp.children.map((opt) => (
                                    <div
                                      key={opt.id}
                                      data-testid={`provider-opt-card-${opt.slug}`}
                                      className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 border ${
                                        opt.effectiveActive
                                          ? "bg-[#121215] border-zinc-800"
                                          : "bg-[#09090B]/60 border-zinc-800/60 opacity-55"
                                      }`}
                                    >
                                      <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-1.5">
                                          <span className="font-sans text-[13px] font-semibold text-white truncate">
                                            {opt.nome}
                                          </span>
                                          {opt.isCustom && (
                                            <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold bg-[#00E676]/15 text-[#00E676]">
                                              Própria
                                            </span>
                                          )}
                                        </div>
                                        <div className="flex items-center gap-2 text-[11px] text-zinc-400">
                                          {opt.subtitulo && <span>{opt.subtitulo}</span>}
                                          <span
                                            className={
                                              opt.precoVenda > 0
                                                ? "text-[#00E676] font-bold"
                                                : "text-zinc-500 font-medium"
                                            }
                                          >
                                            {formatOptionPriceTag(opt.precoVenda, opt.modoPreco)}
                                          </span>
                                        </div>
                                      </div>

                                      <div className="flex items-center gap-1.5 shrink-0">
                                        <button
                                          type="button"
                                          data-testid={`menu-edit-${opt.id}`}
                                          aria-label={`Editar opção ${opt.nome}`}
                                          onClick={() => openEditModal(opt)}
                                          className="w-7 h-7 rounded-lg bg-[#18181B] hover:bg-zinc-800 border border-zinc-700 text-zinc-300 hover:text-white flex items-center justify-center cursor-pointer"
                                        >
                                          <Pencil size={11} />
                                        </button>
                                        <Switch
                                          data-testid={`menu-toggle-${opt.id}`}
                                          aria-label={`Ativar ou desativar opção ${opt.nome}`}
                                          disabled={!grpEffective || busyNodeId === opt.id}
                                          checked={opt.ownActive}
                                          onCheckedChange={(checked) =>
                                            void handleToggleNodeActive(opt, checked)
                                          }
                                        />
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}

                              {/* Botão + Adicionar Opção dentro deste Grupo */}
                              <div className="mt-2.5 flex justify-end">
                                <button
                                  type="button"
                                  data-testid={`menu-add-option-${grp.id}`}
                                  onClick={() =>
                                    openAddModal(
                                      "opcao",
                                      4,
                                      grp.id,
                                      activeCategoryNode.categoriaSlug,
                                      `${item.nome} · ${grp.nome}`,
                                      grp.modoPreco,
                                    )
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#121215] hover:bg-zinc-800 border border-zinc-700 hover:border-[#00E676]/50 text-[#00E676] text-[11px] font-bold cursor-pointer transition-colors"
                                >
                                  <Plus size={12} strokeWidth={2.5} />
                                  Adicionar Opção
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Opções diretas vinculadas ao Item (compatibilidade com nós individuais Nível 3) */}
                    {directOptions.length > 0 && (
                      <div className="mt-3 pl-3 border-l-2 border-zinc-800 space-y-2">
                        {directOptions.map((opt) => (
                          <div
                            key={opt.id}
                            data-testid={`provider-opt-card-${opt.slug}`}
                            className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 border ${
                              opt.effectiveActive
                                ? "bg-[#18181B] border-zinc-800"
                                : "bg-[#09090B]/60 border-zinc-800/60 opacity-55"
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="font-sans text-[13px] font-semibold text-white truncate">
                                  {opt.nome}
                                </span>
                                {opt.isCustom && (
                                  <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold bg-[#00E676]/15 text-[#00E676]">
                                    Própria
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-2 text-[11px] text-zinc-400">
                                {opt.subtitulo && <span>{opt.subtitulo}</span>}
                                {opt.precoVenda > 0 && (
                                  <span className="text-[#00E676] font-bold">
                                    {formatOptionPriceTag(opt.precoVenda, opt.modoPreco)}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                data-testid={`menu-edit-${opt.id}`}
                                aria-label={`Editar opção ${opt.nome}`}
                                onClick={() => openEditModal(opt)}
                                className="w-7 h-7 rounded-lg bg-[#121215] hover:bg-zinc-800 border border-zinc-700 text-zinc-300 hover:text-white flex items-center justify-center cursor-pointer"
                              >
                                <Pencil size={12} />
                              </button>
                              <Switch
                                data-testid={`menu-toggle-${opt.id}`}
                                aria-label={`Ativar ou desativar opção ${opt.nome}`}
                                disabled={!itemEffective || busyNodeId === opt.id}
                                checked={opt.ownActive}
                                onCheckedChange={(checked) =>
                                  void handleToggleNodeActive(opt, checked)
                                }
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Rodapé do Card do Item: + Novo Grupo de Opções / + Adicionar Opção + micro-ajuda */}
                    <div className="mt-3 pt-2.5 border-t border-zinc-800/80 space-y-2">
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <button
                          type="button"
                          data-testid={`menu-add-group-${item.id}`}
                          title="Agrupa escolhas com regra (ex.: 'Tamanho' obrigatório ou 'Adicionais' opcionais)."
                          onClick={() =>
                            openAddModal(
                              "grupo",
                              3,
                              item.id,
                              activeCategoryNode.categoriaSlug,
                              item.nome,
                              "adicional",
                            )
                          }
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#18181B] hover:bg-zinc-800 border border-zinc-700 hover:border-[#00E676]/50 text-zinc-200 hover:text-white text-[11px] font-bold cursor-pointer transition-colors"
                        >
                          <ListChecks size={12} className="text-[#00E676]" />
                          + Novo Grupo de Opções
                        </button>

                        {groups.length === 0 && (
                          <button
                            type="button"
                            data-testid={`menu-add-option-${item.id}`}
                            title="Adiciona uma escolha direta ao item (ex.: 'Com queijo + R$ 3,00')."
                            onClick={() =>
                              openAddModal(
                                "opcao",
                                3,
                                item.id,
                                activeCategoryNode.categoriaSlug,
                                item.nome,
                                "adicional",
                              )
                            }
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#18181B] hover:bg-zinc-800 border border-zinc-700 hover:border-[#00E676]/50 text-[#00E676] text-[11px] font-bold cursor-pointer transition-colors"
                          >
                            <Plus size={12} strokeWidth={2.5} />
                            Adicionar Opção
                          </button>
                        )}
                      </div>

                      <p
                        data-testid={`menu-item-options-microhelp-${item.id}`}
                        className="text-[11px] text-zinc-500 leading-snug m-0"
                      >
                        <strong className="text-zinc-300">Grupo de Opções:</strong> Agrupa escolhas com regra (ex.: &lsquo;Tamanho&rsquo; obrigatório ou &lsquo;Adicionais&rsquo; opcionais).{" "}
                        <strong className="text-zinc-300">Opção:</strong> Adiciona uma escolha direta ao item (ex.: &lsquo;Com queijo + R$ 3,00&rsquo;).
                      </p>
                    </div>
                  </div>
                );
              })
            )}
          </section>

          {/* Seção Estoque Diário de Produtos Padrão (quando houver registros em produtos_padrao) */}
          {produtosDaCategoria.length > 0 && (
            <section className="space-y-3 pt-4 border-t border-zinc-800">
              <div className="flex items-center justify-between px-1">
                <h2 className="font-sans text-xs font-bold uppercase tracking-wider text-zinc-400 m-0">
                  Estoque Diário &amp; Preço Próprio ({produtosExibidos.length})
                </h2>
              </div>

              {gruposDisponiveis.length > 2 && (
                <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none">
                  {gruposDisponiveis.map((grp) => {
                    const isSelected = selectedGroupFilter === grp;
                    return (
                      <button
                        key={grp}
                        type="button"
                        onClick={() => setSelectedGroupFilter(grp)}
                        className={`px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                          isSelected
                            ? "bg-[#00E676] text-[#09090B]"
                            : "bg-[#121215] text-zinc-300 border border-zinc-800 hover:border-zinc-700"
                        }`}
                      >
                        {grp}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="space-y-3">
                {produtosExibidos.map((prod) => {
                  const itemEstoque = estoque[prod.id] || {
                    id_produto_padrao: prod.id,
                    quantidade: 0,
                    preco_venda: prod.preco_sugerido,
                    disponivel: true,
                  };
                  const qtdAtual = itemEstoque.quantidade;
                  const isDisponivel = itemEstoque.disponivel !== false;
                  const hasEstoque = qtdAtual > 0;
                  const imgResolved = resolveImageUrl(prod.imagem_url);
                  const isBroken = brokenImages[prod.id];
                  const isSaving = savingId === prod.id;

                  return (
                    <div
                      key={prod.id}
                      className={`p-4 rounded-2xl border transition-all ${
                        hasEstoque
                          ? "bg-[#121215] border-[#00E676]/50"
                          : "bg-[#121215]/70 border-zinc-800"
                      }`}
                    >
                      <div className="flex gap-3.5 items-start">
                        <div className="w-14 h-14 rounded-xl bg-[#18181B] border border-zinc-800 flex items-center justify-center overflow-hidden shrink-0 relative">
                          {imgResolved && !isBroken ? (
                            <img
                              src={imgResolved}
                              alt={prod.nome_produto}
                              className="w-full h-full object-cover"
                              onError={() =>
                                setBrokenImages((prev) => ({ ...prev, [prod.id]: true }))
                              }
                            />
                          ) : (
                            <span className="text-2xl">{activeCategoryNode.emoji}</span>
                          )}
                          {isSaving && (
                            <div className="absolute inset-0 bg-black/80 flex items-center justify-center">
                              <span className="w-4 h-4 border-2 border-[#00E676] border-t-transparent rounded-full animate-spin" />
                            </div>
                          )}
                        </div>

                        <div className="flex-1 min-w-0">
                          <h3 className="text-sm font-bold text-white truncate mb-0.5">
                            {prod.nome_produto}
                          </h3>
                          {prod.descricao && (
                            <p className="text-xs text-zinc-400 line-clamp-1 mb-1.5">
                              {prod.descricao}
                            </p>
                          )}

                          <div className="flex flex-wrap items-center gap-2 mt-1">
                            <div className="inline-flex items-center gap-1 rounded-lg bg-[#09090B] border border-zinc-700 focus-within:border-[#00E676] px-2 h-8">
                              <span className="text-[11px] font-bold text-[#00E676]">R$</span>
                              <input
                                type="text"
                                inputMode="decimal"
                                aria-label={`Seu preço de venda para ${prod.nome_produto}`}
                                data-testid={`ambulante-price-input-${prod.id}`}
                                value={
                                  priceDrafts[prod.id] ??
                                  (itemEstoque.preco_venda > 0
                                    ? itemEstoque.preco_venda.toFixed(2).replace(".", ",")
                                    : (prod.preco_sugerido || 0).toFixed(2).replace(".", ","))
                                }
                                onChange={(e) =>
                                  setPriceDrafts((prev) => ({ ...prev, [prod.id]: e.target.value }))
                                }
                                onBlur={() => {
                                  const parsed = parsePriceDraft(priceDrafts[prod.id]);
                                  const currentSaved = itemEstoque.preco_venda || 0;
                                  if (parsed !== null && parsed > 0 && parsed !== currentSaved) {
                                    void handleSaveCustomPrice(prod);
                                  }
                                }}
                                className="w-16 bg-transparent border-0 outline-none text-xs font-bold text-[#00E676]"
                              />
                            </div>
                            <button
                              type="button"
                              data-testid={`ambulante-price-save-${prod.id}`}
                              onClick={() => void handleSaveCustomPrice(prod)}
                              className="h-8 px-2.5 rounded-lg bg-[#00E676]/15 hover:bg-[#00E676]/25 border border-[#00E676]/40 text-[#00E676] text-[11px] font-bold cursor-pointer"
                            >
                              Salvar preço
                            </button>
                            <span className="text-[11px] text-zinc-500">
                              Sugerido: R$ {(prod.preco_sugerido || 0).toFixed(2).replace(".", ",")}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="mt-3 pt-3 border-t border-zinc-800/80 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-2">
                          <Switch
                            checked={isDisponivel}
                            onCheckedChange={(checked) => {
                              void updateItemEstoque(prod, qtdAtual, checked);
                            }}
                          />
                          <span className="text-xs font-medium text-zinc-300">
                            {isDisponivel ? "Visível no app" : "Pausado"}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              void updateItemEstoque(prod, Math.max(0, qtdAtual - 1), isDisponivel)
                            }
                            disabled={qtdAtual <= 0}
                            className="w-8 h-8 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-30 flex items-center justify-center text-white border-0 cursor-pointer"
                          >
                            <Minus size={14} />
                          </button>
                          <div
                            className={`min-w-10 h-8 px-2 rounded-lg flex items-center justify-center font-mono font-bold text-sm border ${
                              hasEstoque
                                ? "bg-[#00E676]/15 text-[#00E676] border-[#00E676]/40"
                                : "bg-[#09090B] text-zinc-500 border-zinc-800"
                            }`}
                          >
                            {qtdAtual}
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              void updateItemEstoque(prod, qtdAtual + 1, isDisponivel)
                            }
                            className="w-8 h-8 rounded-lg bg-[#00E676] text-[#09090B] flex items-center justify-center font-bold border-0 cursor-pointer"
                          >
                            <Plus size={14} strokeWidth={2.5} />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void updateItemEstoque(prod, qtdAtual + 5, isDisponivel)
                            }
                            className="px-2 h-8 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[11px] font-bold text-zinc-200 border border-zinc-700 cursor-pointer"
                          >
                            +5
                          </button>
                          {hasEstoque && (
                            <button
                              type="button"
                              onClick={() => void updateItemEstoque(prod, 0, isDisponivel)}
                              className="w-8 h-8 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/25 flex items-center justify-center cursor-pointer"
                              title="Zerar estoque deste item"
                            >
                              <RotateCcw size={13} />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL DARK GAMER/BET (z-[10050]): EDITAR OU ADICIONAR (4 NÍVEIS)      */}
      {/* ===================================================================== */}
      {modalState && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="menu-node-modal"
          className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-4"
          style={{ zIndex: 10050 }}
          onClick={() => !savingModal && setModalState(null)}
        >
          <form
            onSubmit={handleSaveModal}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-[#121215] border border-zinc-800 p-5 space-y-4 shadow-2xl max-h-[88dvh] overflow-y-auto"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <span className="text-[10px] font-mono uppercase tracking-wider text-[#00E676] font-bold">
                  {modalState.kind === "edit"
                    ? "Personalizar no Meu Cardápio"
                    : `Adicionar em ${modalState.parentLabel}`}
                </span>
                <h2 className="font-sans text-base font-bold text-white m-0 mt-0.5">
                  {modalState.kind === "edit"
                    ? `Editar "${modalState.node.nome}"`
                    : modalState.targetKind === "categoria"
                      ? "Nova Categoria"
                      : modalState.targetKind === "item"
                        ? "Novo Item"
                        : modalState.targetKind === "grupo"
                          ? "Novo Grupo de Opções"
                          : "Nova Opção"}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Fechar modal"
                onClick={() => setModalState(null)}
                className="w-8 h-8 rounded-full bg-[#09090B] border border-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-3">
              {modalState.kind === "add" &&
                (modalState.targetKind === "grupo" || modalState.targetKind === "opcao") && (
                  <div
                    data-testid="menu-modal-microhelp"
                    className="rounded-xl px-3.5 py-2.5 bg-[#09090B] border border-[#00E676]/25 text-xs text-zinc-300 leading-relaxed"
                  >
                    {modalState.targetKind === "grupo" ? (
                      <>
                        <strong className="text-[#00E676]">Grupo de Opções:</strong> Agrupa escolhas com regra (ex.: &lsquo;Tamanho&rsquo; obrigatório ou &lsquo;Adicionais&rsquo; opcionais).
                      </>
                    ) : (
                      <>
                        <strong className="text-[#00E676]">Opção:</strong> Adiciona uma escolha direta ao item (ex.: &lsquo;Com queijo + R$ 3,00&rsquo;).
                      </>
                    )}
                  </div>
                )}

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  Nome *
                </label>
                <input
                  type="text"
                  data-testid="menu-modal-nome-input"
                  value={modalNome}
                  onChange={(e) => setModalNome(e.target.value)}
                  placeholder={
                    modalState.kind === "add" && modalState.targetKind === "grupo"
                      ? "Ex.: Escolha o Destilado, Adicionais..."
                      : "Ex.: Copão, Água de Coco, Morango..."
                  }
                  className="w-full rounded-xl px-3.5 py-2.5 bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white placeholder-zinc-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  Subtítulo / Descrição (opcional)
                </label>
                <input
                  type="text"
                  data-testid="menu-modal-subtitulo-input"
                  value={modalSubtitulo}
                  onChange={(e) => setModalSubtitulo(e.target.value)}
                  placeholder="Ex.: Gelado na hora, 500ml..."
                  className="w-full rounded-xl px-3.5 py-2.5 bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white placeholder-zinc-500 outline-none"
                />
              </div>

              {modalShowsPrice && (
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">
                    {modalModoPreco === "base" ? "Preço de venda (R$)" : "Valor adicional (+ R$)"}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    data-testid="menu-modal-preco-input"
                    value={modalPreco}
                    onChange={(e) => setModalPreco(e.target.value)}
                    placeholder="0,00"
                    className="w-full rounded-xl px-3.5 py-2.5 bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm font-bold text-[#00E676] placeholder-zinc-500 outline-none"
                  />
                </div>
              )}

              {modalIsGroup && (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-zinc-300 mb-1">
                      Tipo de escolha do cliente
                    </label>
                    <select
                      data-testid="menu-modal-tipo-select"
                      value={
                        modalTipoSelecao === "grupo_multiplo" ? "grupo_multiplo" : "grupo_unico"
                      }
                      onChange={(e) => setModalTipoSelecao(e.target.value as MenuSelectionType)}
                      className="w-full rounded-xl px-3.5 py-2.5 bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                    >
                      <option value="grupo_unico">Escolha única (cliente escolhe 1 opção)</option>
                      <option value="grupo_multiplo">
                        Múltipla escolha (cliente pode marcar várias)
                      </option>
                    </select>
                  </div>

                  <label className="flex items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 bg-[#09090B] border border-zinc-800 cursor-pointer">
                    <span className="text-xs font-semibold text-zinc-200">
                      Escolha obrigatória para adicionar ao carrinho
                    </span>
                    <input
                      type="checkbox"
                      data-testid="menu-modal-obrigatorio-checkbox"
                      checked={modalObrigatorio}
                      onChange={(e) => setModalObrigatorio(e.target.checked)}
                      className="accent-[#00E676] w-4 h-4"
                    />
                  </label>
                </>
              )}

              {modalShowsPriceMode && (
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">
                    Regra de preço
                  </label>
                  <select
                    data-testid="menu-modal-modo-preco-select"
                    value={modalModoPreco}
                    onChange={(e) => setModalModoPreco(e.target.value as MenuPriceMode)}
                    className="w-full rounded-xl px-3.5 py-2.5 bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
                  >
                    <option value="base">Define o preço base (ex.: Tamanho, Marca, Destilado)</option>
                    <option value="adicional">Soma como adicional (+ R$ ou Incluso)</option>
                  </select>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={savingModal}
                onClick={() => setModalState(null)}
                className="px-4 py-2.5 rounded-xl bg-[#18181B] border border-zinc-700 text-zinc-300 text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                data-testid="menu-modal-save-btn"
                disabled={savingModal}
                className="px-5 py-2.5 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] text-xs font-extrabold border-0 cursor-pointer disabled:opacity-50"
              >
                {savingModal ? "Salvando..." : "Salvar"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL DE CONFIRMAÇÃO: VOLTAR PARA CONFIGURAÇÃO PADRÃO (z-[10050])     */}
      {/* ===================================================================== */}
      {resetConfirmScope && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="menu-reset-confirm-modal"
          className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-4"
          style={{ zIndex: 10050 }}
          onClick={() => !resettingMenu && setResetConfirmScope(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-[#121215] border border-amber-500/40 p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-300 flex items-center justify-center shrink-0">
                  <RotateCcw size={17} />
                </div>
                <div>
                  <span className="text-[10px] font-mono uppercase tracking-wider text-amber-300 font-bold">
                    {resetConfirmScope.kind === "all"
                      ? "Restaurar Todo o Cardápio"
                      : `Restaurar Categoria · ${resetConfirmScope.categoriaNome}`}
                  </span>
                  <h2 className="font-sans text-base font-bold text-white m-0">
                    Voltar para configuração padrão?
                  </h2>
                </div>
              </div>
              <button
                type="button"
                aria-label="Fechar confirmação"
                disabled={resettingMenu}
                onClick={() => setResetConfirmScope(null)}
                className="w-8 h-8 rounded-full bg-[#09090B] border border-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer shrink-0"
              >
                <X size={15} />
              </button>
            </div>

            <div className="space-y-2 text-xs text-zinc-300 leading-relaxed">
              <p className="m-0">
                {resetConfirmScope.kind === "all"
                  ? "Todas as suas edições individuais de preço/nome, toggles personalizados e itens, grupos ou opções criados apenas no seu perfil serão revertidos para o catálogo padrão oficial do Admin."
                  : `Todas as suas edições individuais, toggles e itens/grupos/opções criados apenas por você em "${resetConfirmScope.categoriaNome}" serão revertidos para o catálogo padrão oficial do Admin.`}
              </p>
              <p className="m-0 rounded-xl px-3 py-2 bg-[#09090B] border border-zinc-800 text-zinc-400">
                Esta ação afeta <strong className="text-white">apenas o seu perfil</strong> e não altera o catálogo global nem outros prestadores.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={resettingMenu}
                onClick={() => setResetConfirmScope(null)}
                className="px-4 py-2.5 rounded-xl bg-[#18181B] border border-zinc-700 text-zinc-300 text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                data-testid="menu-reset-confirm-btn"
                disabled={resettingMenu}
                onClick={() => void handleConfirmResetMenu()}
                className="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#09090B] text-xs font-extrabold uppercase tracking-wider border-0 cursor-pointer disabled:opacity-50"
              >
                {resettingMenu ? "Restaurando..." : "Confirmar restauração"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Importação Inteligente (Foto IA ou Planilha Excel/CSV) */}
      <MenuSmartImportModal
        open={showSmartImportModal}
        vertical="ambulantes"
        defaultCatalog={defaultAmbulanteImportCatalog}
        onClose={() => setShowSmartImportModal(false)}
        onApplyImport={handleApplyAmbulanteSmartImport}
      />

      {/* BARRA FIXA DE AÇÃO NO RODAPÉ (acima de BottomNav 1500) */}
      <div
        data-testid="ambulantes-catalogo-footer-cta"
        className="fixed left-0 right-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-[1600] bg-[#09090B]/95 backdrop-blur-md border-t border-zinc-800 p-3.5"
        style={{ zIndex: 1600 }}
      >
        <div className="max-w-2xl mx-auto flex items-center justify-between gap-3">
          <div>
            <p className="text-xs text-zinc-400 font-medium">Cardápio ativo</p>
            <p className="text-sm font-bold text-white">
              {activeCategoriesCount} {activeCategoriesCount === 1 ? "categoria" : "categorias"}
            </p>
          </div>

          <button
            type="button"
            data-testid="ambulantes-catalogo-concluir-btn"
            onClick={() => navigate("/app/prestador/ambulantes/online")}
            className="flex items-center gap-2 px-6 py-2.5 rounded-xl font-bold text-xs bg-[#00E676] text-[#09090B] hover:bg-[#00d36b] transition cursor-pointer border-0 uppercase tracking-wider"
          >
            <Check size={16} strokeWidth={3} />
            CONCLUIR
          </button>
        </div>
      </div>
    </div>
  );
}
