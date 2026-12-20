import { useEffect, useMemo, useState } from "react";
import {
  Check,
  Flame,
  Minus,
  Package,
  Plus,
  Search,
  Snowflake,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  computeAdegaComboSummary,
  formatBrl,
  type AdegaComboItemEntry,
  type ResolvedAdegaProviderItem,
} from "@/lib/adegasCatalog";

export interface AdegaComboDraft {
  id?: string;
  nome: string;
  descricao: string;
  preco: string;
  em_promocao: boolean;
  preco_promocional: string;
  oferece_temperatura: boolean;
  proibido_menores: boolean;
  combo_itens: AdegaComboItemEntry[];
}

export interface AdegaComboBuilderModalProps {
  isOpen: boolean;
  editingCombo?: ResolvedAdegaProviderItem | null;
  availableItems: ResolvedAdegaProviderItem[];
  saving: boolean;
  errorMsg?: string | null;
  onClose: () => void;
  onSubmit: (draft: AdegaComboDraft) => Promise<void> | void;
}

export function AdegaComboBuilderModal({
  isOpen,
  editingCombo,
  availableItems,
  saving,
  errorMsg,
  onClose,
  onSubmit,
}: AdegaComboBuilderModalProps) {
  const [nome, setNome] = useState("");
  const [descricao, setDescricao] = useState("");
  const [preco, setPreco] = useState("");
  const [emPromocao, setEmPromocao] = useState(false);
  const [precoPromocional, setPrecoPromocional] = useState("");
  const [ofereceTemperatura, setOfereceTemperatura] = useState(true);
  const [selectedEntries, setSelectedEntries] = useState<AdegaComboItemEntry[]>([]);
  const [pickerSearch, setPickerSearch] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (editingCombo) {
      setNome(editingCombo.effectiveNome || "");
      setDescricao(editingCombo.effectiveDescricao || "");
      setPreco(editingCombo.effectivePreco.toFixed(2).replace(".", ","));
      setEmPromocao(editingCombo.effectiveEmPromocao);
      setPrecoPromocional(
        editingCombo.effectivePrecoPromocional !== null
          ? editingCombo.effectivePrecoPromocional.toFixed(2).replace(".", ",")
          : "",
      );
      setOfereceTemperatura(editingCombo.effectiveOfereceTemperatura);
      setSelectedEntries(editingCombo.effectiveComboItens || []);
    } else {
      setNome("");
      setDescricao("");
      setPreco("");
      setEmPromocao(false);
      setPrecoPromocional("");
      setOfereceTemperatura(true);
      setSelectedEntries([]);
    }
    setPickerSearch("");
    setLocalError(null);
  }, [isOpen, editingCombo]);

  const selectableItems = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return availableItems
      .filter((row) => !row.effectiveIsCombo && row.item.id !== editingCombo?.item.id)
      .filter((row) => {
        if (!q) return true;
        const hay = `${row.effectiveNome} ${row.effectiveMarca} ${row.item.tipo_produto}`.toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => a.effectiveNome.localeCompare(b.effectiveNome, "pt-BR"));
  }, [availableItems, editingCombo?.item.id, pickerSearch]);

  const qtyById = useMemo(() => {
    const map: Record<string, number> = {};
    for (const entry of selectedEntries) {
      map[entry.item_id] = entry.quantidade;
    }
    return map;
  }, [selectedEntries]);

  const parsedPrice = Number(preco.replace(",", ".").trim());
  const parsedPromo = Number(precoPromocional.replace(",", ".").trim());
  const effectiveTargetPrice =
    emPromocao && Number.isFinite(parsedPromo) && parsedPromo > 0 && parsedPromo < parsedPrice
      ? parsedPromo
      : Number.isFinite(parsedPrice) && parsedPrice > 0
        ? parsedPrice
        : 0;

  const comboSummary = useMemo(
    () => computeAdegaComboSummary(selectedEntries, effectiveTargetPrice),
    [selectedEntries, effectiveTargetPrice],
  );

  const hasAdultItem = useMemo(() => {
    const idSet = new Set(selectedEntries.map((e) => e.item_id));
    return availableItems.some((row) => idSet.has(row.item.id) && row.item.proibido_menores);
  }, [availableItems, selectedEntries]);

  if (!isOpen) return null;

  const handleAdjustItem = (row: ResolvedAdegaProviderItem, delta: number) => {
    setLocalError(null);
    setSelectedEntries((prev) => {
      const idx = prev.findIndex((e) => e.item_id === row.item.id);
      if (idx === -1) {
        if (delta <= 0) return prev;
        return [
          ...prev,
          {
            item_id: row.item.id,
            nome: row.effectiveNome,
            quantidade: delta,
            preco_unitario: row.effectivePreco,
          },
        ];
      }
      const nextQty = prev[idx].quantidade + delta;
      if (nextQty <= 0) {
        return prev.filter((e) => e.item_id !== row.item.id);
      }
      const clone = [...prev];
      clone[idx] = { ...clone[idx], quantidade: nextQty };
      return clone;
    });
  };

  const handleRemoveEntry = (itemId: string) => {
    setSelectedEntries((prev) => prev.filter((e) => e.item_id !== itemId));
  };

  const handleSave = () => {
    setLocalError(null);
    if (!nome.trim()) {
      setLocalError("Informe o nome do combo.");
      return;
    }
    if (selectedEntries.length < 2) {
      setLocalError("Selecione pelo menos 2 produtos do seu cardápio para montar o combo.");
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setLocalError("Informe um preço válido maior que R$ 0,00 para o combo.");
      return;
    }
    if (emPromocao && precoPromocional.trim()) {
      if (!Number.isFinite(parsedPromo) || parsedPromo <= 0 || parsedPromo >= parsedPrice) {
        setLocalError("O preço promocional deve ser maior que zero e menor que o preço do combo.");
        return;
      }
    }

    const autoDescription =
      descricao.trim() || comboSummary.summaryText || "Combo especial da Adega";

    void onSubmit({
      id: editingCombo?.item.id,
      nome: nome.trim(),
      descricao: autoDescription,
      preco: parsedPrice.toFixed(2).replace(".", ","),
      em_promocao: emPromocao,
      preco_promocional:
        emPromocao && Number.isFinite(parsedPromo) && parsedPromo > 0
          ? parsedPromo.toFixed(2).replace(".", ",")
          : "",
      oferece_temperatura: ofereceTemperatura,
      proibido_menores: hasAdultItem,
      combo_itens: selectedEntries,
    });
  };

  return (
    <div
      data-testid="adega-combo-builder-modal"
      className="fixed inset-0 z-[2200] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="w-full max-w-lg max-h-[90dvh] flex flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl bg-[#121215] border border-zinc-800 shadow-2xl">
        {/* Header fixo */}
        <div className="shrink-0 px-5 pt-4 pb-3 border-b border-zinc-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-sky-500/15 border border-sky-400/35 flex items-center justify-center text-sky-300 shrink-0">
              <Package size={18} />
            </div>
            <div className="min-w-0">
              <h2 className="font-sans text-base font-extrabold text-white m-0 truncate">
                {editingCombo ? "Editar Combo" : "Criar Novo Combo"}
              </h2>
              <p className="text-[11px] text-zinc-400 m-0 truncate">
                Combine 2 ou mais produtos com preço promocional
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Fechar"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-[#09090B] border border-zinc-800 text-zinc-300 hover:text-white flex items-center justify-center cursor-pointer shrink-0"
          >
            <X size={16} />
          </button>
        </div>

        {/* Corpo rolável */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4">
          {(localError || errorMsg) && (
            <div
              data-testid="adega-combo-error"
              className="rounded-xl px-3.5 py-2.5 bg-rose-500/10 border border-rose-500/35 text-xs text-rose-200"
            >
              {localError || errorMsg}
            </div>
          )}

          {/* Nome e Descrição */}
          <div className="space-y-3">
            <label className="block space-y-1">
              <span className="text-xs font-extrabold text-white">Nome do Combo *</span>
              <input
                data-testid="adega-combo-name-input"
                type="text"
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                placeholder="Ex.: Combo Esquenta (1 Whisky + 4 Red Bull + Gelo)"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-sm text-white outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-bold text-zinc-300">Descrição (opcional)</span>
              <input
                data-testid="adega-combo-desc-input"
                type="text"
                value={descricao}
                onChange={(e) => setDescricao(e.target.value)}
                placeholder="Deixe em branco para gerar automaticamente pelos itens"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-[#00E676] text-xs text-white outline-none"
              />
            </label>
          </div>

          {/* Itens Selecionados no Combo */}
          <div className="rounded-2xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-sky-300">
                Itens no Combo ({selectedEntries.length}{" "}
                {selectedEntries.length === 1 ? "produto" : "produtos"})
              </span>
              <span className="text-[11px] font-mono text-zinc-400">
                Soma avulsos:{" "}
                <strong
                  data-testid="adega-combo-items-sum"
                  className="text-white"
                >
                  {formatBrl(comboSummary.itemsSum)}
                </strong>
              </span>
            </div>

            {selectedEntries.length === 0 ? (
              <p className="text-[11px] text-zinc-500 m-0">
                Selecione ao menos 2 produtos abaixo para montar este combo.
              </p>
            ) : (
              <div className="space-y-1.5">
                {selectedEntries.map((entry) => (
                  <div
                    key={entry.item_id}
                    data-testid={`adega-combo-selected-${entry.item_id}`}
                    className="flex items-center justify-between gap-2 rounded-xl bg-[#121215] border border-zinc-800 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-white m-0 truncate">
                        {entry.quantidade}x {entry.nome}
                      </p>
                      <p className="text-[10px] font-mono text-zinc-400 m-0">
                        {formatBrl(entry.preco_unitario)} un. · subtotal{" "}
                        {formatBrl(entry.preco_unitario * entry.quantidade)}
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label={`Remover ${entry.nome}`}
                      onClick={() => handleRemoveEntry(entry.item_id)}
                      className="w-7 h-7 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-300 flex items-center justify-center cursor-pointer shrink-0"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Seletor de Produtos do Próprio Cardápio */}
          <div className="space-y-2">
            <span className="text-xs font-extrabold text-white block">
              Adicionar produtos do seu cardápio *
            </span>
            <div className="relative">
              <Search
                size={14}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500"
              />
              <input
                data-testid="adega-combo-picker-search"
                type="text"
                value={pickerSearch}
                onChange={(e) => setPickerSearch(e.target.value)}
                placeholder="Filtrar produto para incluir no combo..."
                className="w-full h-9 pl-9 pr-3 rounded-xl bg-[#09090B] border border-zinc-800 focus:border-sky-400 text-xs text-white outline-none"
              />
            </div>

            <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
              {selectableItems.slice(0, 40).map((row) => {
                const qty = qtyById[row.item.id] || 0;
                return (
                  <div
                    key={row.item.id}
                    data-testid={`adega-combo-picker-item-${row.item.id}`}
                    className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 text-xs ${
                      qty > 0
                        ? "bg-sky-500/10 border-sky-400/45"
                        : "bg-[#09090B] border-zinc-800"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-white m-0 truncate">{row.effectiveNome}</p>
                      <p className="text-[10px] text-zinc-400 m-0 truncate">
                        {row.effectiveMarca} ·{" "}
                        <span className="font-mono text-[#00E676]">
                          {formatBrl(row.effectivePreco)}
                        </span>
                      </p>
                    </div>
                    {qty > 0 ? (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          data-testid={`adega-combo-dec-${row.item.id}`}
                          onClick={() => handleAdjustItem(row, -1)}
                          className="w-7 h-7 rounded-lg bg-zinc-800 text-white border-0 flex items-center justify-center cursor-pointer"
                        >
                          <Minus size={12} />
                        </button>
                        <span
                          data-testid={`adega-combo-qty-${row.item.id}`}
                          className="w-5 text-center font-mono font-bold text-white"
                        >
                          {qty}
                        </span>
                        <button
                          type="button"
                          data-testid={`adega-combo-inc-${row.item.id}`}
                          onClick={() => handleAdjustItem(row, 1)}
                          className="w-7 h-7 rounded-lg bg-[#00E676] text-[#09090B] border-0 flex items-center justify-center cursor-pointer"
                        >
                          <Plus size={12} />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        data-testid={`adega-combo-add-${row.item.id}`}
                        onClick={() => handleAdjustItem(row, 1)}
                        className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-[#00E676] hover:text-[#09090B] text-white border-0 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0 transition"
                      >
                        <Plus size={12} />
                        <span>Incluir</span>
                      </button>
                    )}
                  </div>
                );
              })}
              {selectableItems.length === 0 && (
                <p className="text-xs text-zinc-500 text-center py-3 m-0">
                  Nenhum produto encontrado para o filtro atual.
                </p>
              )}
            </div>
          </div>

          {/* Preço do Combo + Toggle Promoção + Cálculo Automático de Economia */}
          <div
            data-testid="adega-combo-financial-summary"
            className="rounded-2xl bg-[#09090B] border border-zinc-800 p-3.5 space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-extrabold text-white">Preço do Combo (R$) *</span>
                <input
                  data-testid="adega-combo-price-input"
                  type="text"
                  inputMode="decimal"
                  value={preco}
                  onChange={(e) => setPreco(e.target.value)}
                  placeholder={
                    comboSummary.itemsSum > 0
                      ? (comboSummary.itemsSum * 0.85).toFixed(2).replace(".", ",")
                      : "0,00"
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-zinc-700 focus:border-[#00E676] text-sm font-mono font-bold text-[#00E676] outline-none"
                />
              </label>

              {emPromocao && (
                <label className="block space-y-1">
                  <span className="text-xs font-extrabold text-amber-300">
                    Preço Promocional (R$)
                  </span>
                  <input
                    data-testid="adega-combo-promo-price-input"
                    type="text"
                    inputMode="decimal"
                    value={precoPromocional}
                    onChange={(e) => setPrecoPromocional(e.target.value)}
                    placeholder="Opcional (de / por)"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#121215] border border-amber-400/50 text-sm font-mono font-bold text-amber-300 outline-none"
                  />
                </label>
              )}
            </div>

            {comboSummary.itemsSum > 0 && effectiveTargetPrice > 0 && (
              <div
                data-testid="adega-combo-savings-banner"
                className={`rounded-xl px-3 py-2 border text-xs flex items-center justify-between gap-2 ${
                  comboSummary.savingsAmount > 0
                    ? "bg-[#00E676]/10 border-[#00E676]/35 text-[#00E676]"
                    : "bg-amber-500/10 border-amber-500/35 text-amber-300"
                }`}
              >
                <span className="inline-flex items-center gap-1.5 font-bold">
                  <Sparkles size={13} />
                  {comboSummary.savingsAmount > 0 ? (
                    <span>
                      Economize {formatBrl(comboSummary.savingsAmount)} ·{" "}
                      {comboSummary.savingsPercent}% OFF
                    </span>
                  ) : (
                    <span>Preço do combo igual ou acima da soma dos itens avulsos</span>
                  )}
                </span>
                <span className="font-mono text-[11px] opacity-85">
                  Avulsos: {formatBrl(comboSummary.itemsSum)}
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-amber-200 cursor-pointer">
                <input
                  data-testid="adega-combo-promo-toggle"
                  type="checkbox"
                  checked={emPromocao}
                  onChange={(e) => setEmPromocao(e.target.checked)}
                  className="accent-amber-400 w-4 h-4"
                />
                <span className="inline-flex items-center gap-1 font-bold">
                  <Flame size={13} className="text-amber-300" /> Destacar em Promoções
                </span>
              </label>

              <label className="inline-flex items-center gap-2 text-xs text-sky-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={ofereceTemperatura}
                  onChange={(e) => setOfereceTemperatura(e.target.checked)}
                  className="accent-sky-400 w-4 h-4"
                />
                <span className="inline-flex items-center gap-1 font-bold">
                  <Snowflake size={13} className="text-sky-300" /> Gelada / Natural
                </span>
              </label>
            </div>
          </div>
        </div>

        {/* Rodapé fixo */}
        <div className="shrink-0 px-5 py-3.5 border-t border-zinc-800 bg-[#09090B]/90 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl bg-[#121215] border border-zinc-700 text-xs font-bold text-zinc-300 cursor-pointer font-sans"
          >
            Cancelar
          </button>
          <button
            type="button"
            data-testid="adega-combo-save-btn"
            disabled={saving}
            onClick={handleSave}
            className="px-5 py-2.5 rounded-xl bg-[#00E676] hover:bg-[#00d36b] text-[#09090B] border-0 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 font-sans"
          >
            <Check size={14} />
            <span>{saving ? "Salvando..." : editingCombo ? "Salvar Combo" : "Criar Combo"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
