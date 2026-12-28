import React, { useMemo, useState } from "react";
import {
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Lock,
  MapPin,
  PawPrint,
  Plus,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { isHomologacaoEnv } from "@/lib/hmlOnlyGate";
import CheckoutUniversal from "@/components/Payment/CheckoutUniversal";
import { PetStepModalShell } from "./PetStepModalShell";
import {
  PET_CANCELLATION_POLICY_TEXT,
  PET_ESPECIES,
  PET_PORTES,
  formatPetBrl,
  isPetVetApproved,
  resolvePetServicePriceByPorte,
  type PetEspecieKey,
  type PetPerfilRow,
  type PetPorteKey,
  type PetServicoCatalogoRow,
  type PrestadorPetRow,
} from "@/lib/petsCatalog";

export interface PetServicoContratacaoModalProps {
  open: boolean;
  userId: string;
  provider: PrestadorPetRow | null;
  servicos: PetServicoCatalogoRow[];
  initialServiceId?: string | null;
  myPets: PetPerfilRow[];
  onPetCreated: (pet: PetPerfilRow) => void;
  onClose: () => void;
  onPaymentConfirmed: (payload: {
    agendamentoId: string;
    pin: string;
    totalAmount: number;
    summaryText: string;
    providerName: string;
    providerWhatsapp?: string | null;
  }) => void;
}

export const PetServicoContratacaoModal: React.FC<PetServicoContratacaoModalProps> = ({
  open,
  userId,
  provider,
  servicos,
  initialServiceId,
  myPets,
  onPetCreated,
  onClose,
  onPaymentConfirmed,
}) => {
  const [step, setStep] = useState<number>(1);

  // Etapa 1: Pets selecionados (+ cadastro rápido inline)
  const [selectedPetIds, setSelectedPetIds] = useState<string[]>(() =>
    myPets[0]?.id ? [myPets[0].id] : [],
  );
  const [quickAddOpen, setQuickAddOpen] = useState<boolean>(myPets.length === 0);
  const [quickNome, setQuickNome] = useState("");
  const [quickEspecie, setQuickEspecie] = useState<PetEspecieKey>("cachorro");
  const [quickPorte, setQuickPorte] = useState<PetPorteKey>("M");
  const [quickRaca, setQuickRaca] = useState("");
  const [savingQuickPet, setSavingQuickPet] = useState(false);

  // Etapa 2: Serviço, adicionais & observações
  const [selectedServiceId, setSelectedServiceId] = useState<string>(
    initialServiceId || servicos[0]?.id || "",
  );
  const [selectedAddonIds, setSelectedAddonIds] = useState<string[]>([]);
  const [usaTaxiDog, setUsaTaxiDog] = useState<boolean>(false);
  const [observacoes, setObservacoes] = useState<string>("");

  // Etapa 3: Agenda, local & vacinas
  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const [dataAgendamento, setDataAgendamento] = useState<string>(todayIso);
  const [horaAgendamento, setHoraAgendamento] = useState<string>("10:00");
  const [dataCheckout, setDataCheckout] = useState<string>("");
  const [modalidade, setModalidade] = useState<"unidade" | "domicilio">("unidade");
  const [endereco, setEndereco] = useState<string>("");
  const [vacinasConfirmadas, setVacinasConfirmadas] = useState<boolean>(true);

  // Etapa 4: Agendamento criado + CheckoutUniversal + Simulador PIX HML
  const [createdAgendamentoId, setCreatedAgendamentoId] = useState<string | null>(null);
  const [createdPin, setCreatedPin] = useState<string>("");
  const [creatingBooking, setCreatingBooking] = useState<boolean>(false);
  const [simulatingPix, setSimulatingPix] = useState<boolean>(false);

  const selectedService = useMemo(
    () => servicos.find((s) => s.id === selectedServiceId) || servicos[0] || null,
    [servicos, selectedServiceId],
  );

  const selectedPets = useMemo(
    () => myPets.filter((p) => selectedPetIds.includes(p.id)),
    [myPets, selectedPetIds],
  );

  const isHotel = String(selectedService?.subcategoria || "") === "creche_hotel";
  const isVetService = String(selectedService?.subcategoria || "") === "veterinario";
  const vetBlocked = isVetService && !isPetVetApproved(provider);

  const diasHotel = useMemo(() => {
    if (!isHotel || !dataCheckout || dataCheckout <= dataAgendamento) return 1;
    const diff = Math.round(
      (new Date(`${dataCheckout}T12:00:00`).getTime() -
        new Date(`${dataAgendamento}T12:00:00`).getTime()) /
        86_400_000,
    );
    return Math.max(1, diff);
  }, [isHotel, dataAgendamento, dataCheckout]);

  const valorServico = useMemo(() => {
    if (!selectedService) return 0;
    const petsToPrice = selectedPets.length > 0 ? selectedPets : [{ porte: "M" as PetPorteKey }];
    const perDay = petsToPrice.reduce(
      (sum, pet) => sum + resolvePetServicePriceByPorte(selectedService, (pet.porte || "M") as PetPorteKey),
      0,
    );
    return Math.round((perDay * (isHotel ? diasHotel : 1) + Number.EPSILON) * 100) / 100;
  }, [selectedService, selectedPets, isHotel, diasHotel]);

  const addonsList = useMemo(
    () => (Array.isArray(selectedService?.adicionais) ? selectedService.adicionais : []),
    [selectedService],
  );

  const valorAdicionais = useMemo(() => {
    return addonsList
      .filter((a) => selectedAddonIds.includes(a.id))
      .reduce((sum, a) => sum + Number(a.preco || 0), 0);
  }, [addonsList, selectedAddonIds]);

  const valorTaxiDog = useMemo(() => {
    if (!usaTaxiDog || !provider?.oferece_taxi_dog) return 0;
    return Number(provider.taxa_taxi_dog || 0);
  }, [usaTaxiDog, provider]);

  const valorTotal = useMemo(
    () => Math.round((valorServico + valorAdicionais + valorTaxiDog + Number.EPSILON) * 100) / 100,
    [valorServico, valorAdicionais, valorTaxiDog],
  );

  if (!open || !provider) return null;

  const togglePet = (id: string) => {
    setSelectedPetIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleQuickCreatePet = async () => {
    if (!quickNome.trim()) {
      toast.error("Informe o nome do seu pet.");
      return;
    }
    setSavingQuickPet(true);
    try {
      const { data, error } = await supabase
        .from("pet_perfis")
        .insert({
          user_id: userId,
          nome: quickNome.trim(),
          especie: quickEspecie,
          porte: quickPorte,
          raca: quickRaca.trim() || null,
          castrado: false,
          sociavel_com_outros_pets: true,
          sociavel_com_pessoas: true,
        })
        .select("*")
        .single();
      if (error) throw error;
      const newPet = data as PetPerfilRow;
      onPetCreated(newPet);
      setSelectedPetIds((prev) => (prev.includes(newPet.id) ? prev : [...prev, newPet.id]));
      setQuickNome("");
      setQuickRaca("");
      setQuickAddOpen(false);
      toast.success(`${newPet.nome} salvo na sua Carteirinha Digital!`);
    } catch (e: any) {
      toast.error(e?.message || "Não foi possível cadastrar o pet.");
    } finally {
      setSavingQuickPet(false);
    }
  };

  const handleAdvanceToCheckout = async () => {
    if (!selectedService) {
      toast.error("Selecione um serviço.");
      return;
    }
    if (vetBlocked) {
      toast.error("Atendimento veterinário bloqueado até aprovação do CRMV pela UBT.");
      return;
    }
    if ((modalidade === "domicilio" || usaTaxiDog) && !endereco.trim()) {
      toast.error("Informe o endereço completo para atendimento domiciliar ou Táxi Dog.");
      return;
    }
    if (selectedService.exige_vacinas_em_dia && !vacinasConfirmadas) {
      toast.error("Confirme que as vacinas do pet estão em dia para prosseguir.");
      return;
    }

    if (createdAgendamentoId) {
      setStep(4);
      return;
    }

    setCreatingBooking(true);
    try {
      const { data, error } = await supabase
        .from("pet_agendamentos")
        .insert({
          tomador_id: userId,
          prestador_id: provider.user_id,
          prestador_pet_id: provider.id,
          servico_id: selectedService.id,
          subcategoria: selectedService.subcategoria,
          servico_nome: selectedService.nome,
          pet_ids: selectedPets.map((p) => p.id),
          pets_resumo: selectedPets.map((p) => ({
            id: p.id,
            nome: p.nome,
            especie: p.especie,
            porte: p.porte,
            raca: p.raca || null,
          })),
          adicionais_selecionados: addonsList.filter((a) => selectedAddonIds.includes(a.id)),
          data_agendamento: dataAgendamento,
          hora_agendamento: horaAgendamento,
          data_checkout: isHotel && dataCheckout ? dataCheckout : null,
          modalidade_atendimento: modalidade,
          usa_taxi_dog: usaTaxiDog,
          endereco_atendimento: endereco.trim() || null,
          vacinas_confirmadas: vacinasConfirmadas,
          observacoes: observacoes.trim() || null,
          valor_servico: valorServico,
          valor_adicionais: valorAdicionais,
          valor_taxi_dog: valorTaxiDog,
          valor_total: valorTotal,
          status: "aguardando_pagamento",
          payment_status: "pending",
        })
        .select("id, checkin_pin")
        .single();
      if (error) throw error;
      setCreatedAgendamentoId(data.id);
      setCreatedPin(String(data.checkin_pin || ""));
      setStep(4);
    } catch (e: any) {
      toast.error(e?.message || "Erro ao preparar agendamento Pet.");
    } finally {
      setCreatingBooking(false);
    }
  };

  const handleSimulateHmlPix = async () => {
    if (!createdAgendamentoId || !isHomologacaoEnv()) return;
    setSimulatingPix(true);
    try {
      const { data, error } = await supabase.functions.invoke("payment-gateway", {
        body: {
          action: "simulate_hml_pet_pix_approval",
          service_type: "pet_servico",
          service_id: createdAgendamentoId,
        },
      });
      if (error || !data?.success) {
        throw new Error(data?.message || error?.message || "Falha na simulação PIX HML.");
      }
      const pinFinal = String(data.delivery_pin || createdPin || "0000");
      toast.success("Pagamento PIX simulado em Homologação! Valor retido até o PIN no check-in.");
      onPaymentConfirmed({
        agendamentoId: createdAgendamentoId,
        pin: pinFinal,
        totalAmount: valorTotal,
        summaryText: `${selectedService?.nome || "Serviço Pet"} (${dataAgendamento} ${horaAgendamento})`,
        providerName: provider.nome_fantasia || "Prestador Pet",
        providerWhatsapp: provider.whatsapp || provider.telefone,
      });
    } catch (e: any) {
      toast.error(e?.message || "Erro ao simular pagamento PIX HML.");
    } finally {
      setSimulatingPix(false);
    }
  };

  const footer =
    step === 1 ? (
      <button
        type="button"
        data-testid="pet-modal-step1-next"
        disabled={selectedPets.length === 0}
        onClick={() => setStep(2)}
        className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-amber-400 to-amber-500 text-zinc-950 font-extrabold text-sm disabled:opacity-40"
      >
        Continuar para Serviço ({selectedPets.length} pet{selectedPets.length === 1 ? "" : "s"}) →
      </button>
    ) : step === 2 ? (
      <button
        type="button"
        data-testid="pet-modal-step2-next"
        disabled={!selectedService || vetBlocked}
        onClick={() => setStep(3)}
        className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-amber-400 to-amber-500 text-zinc-950 font-extrabold text-sm disabled:opacity-40"
      >
        Continuar para Agenda · {formatPetBrl(valorTotal)} →
      </button>
    ) : step === 3 ? (
      <button
        type="button"
        data-testid="pet-modal-step3-next"
        disabled={creatingBooking || vetBlocked}
        onClick={handleAdvanceToCheckout}
        className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-emerald-400 to-emerald-500 text-zinc-950 font-extrabold text-sm disabled:opacity-40"
      >
        {creatingBooking ? "Preparando resumo..." : `Ir para Pagamento · ${formatPetBrl(valorTotal)} →`}
      </button>
    ) : null;

  return (
    <PetStepModalShell
      open={open}
      title={provider.nome_fantasia || "Contratar Serviço Pet"}
      subtitle={
        provider.crmv_status === "approved" && provider.crmv_numero
          ? `CRMV-${provider.crmv_uf || "SP"} ${provider.crmv_numero} · CRMV Verificado ✓`
          : provider.bairro || "Ubatuba"
      }
      step={step}
      totalSteps={4}
      onClose={onClose}
      onBack={() => setStep((s) => Math.max(1, s - 1))}
      footer={footer}
      testId="pet-servico-contratacao-modal"
    >
      {/* ETAPA 1: Carteirinha do Pet */}
      {step === 1 && (
        <div className="space-y-3" data-testid="pet-modal-step-1">
          <div className="flex items-center justify-between">
            <h3 className="m-0 text-sm font-extrabold text-white flex items-center gap-2">
              <PawPrint className="w-4 h-4 text-emerald-400" />
              Selecione seu(s) Pet(s)
            </h3>
            <button
              type="button"
              data-testid="pet-quick-add-toggle"
              onClick={() => setQuickAddOpen((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-bold text-amber-400 hover:text-amber-300"
            >
              <Plus className="w-3.5 h-3.5" />
              {quickAddOpen ? "Fechar cadastro" : "Novo Pet"}
            </button>
          </div>

          {myPets.length > 0 && (
            <div className="grid grid-cols-1 gap-2">
              {myPets.map((pet) => {
                const active = selectedPetIds.includes(pet.id);
                return (
                  <button
                    key={pet.id}
                    type="button"
                    data-testid={`pet-select-card-${pet.id}`}
                    onClick={() => togglePet(pet.id)}
                    className={`w-full text-left p-3 rounded-2xl border transition-all flex items-center justify-between gap-3 ${
                      active
                        ? "bg-emerald-500/15 border-emerald-400 text-white"
                        : "bg-zinc-900/70 border-zinc-800 text-zinc-300 hover:border-zinc-700"
                    }`}
                  >
                    <div>
                      <p className="m-0 text-sm font-extrabold text-white">{pet.nome}</p>
                      <p className="m-0 text-xs text-zinc-400">
                        {pet.especie} · Porte {pet.porte}
                        {pet.raca ? ` · ${pet.raca}` : ""}
                      </p>
                    </div>
                    <span
                      className={`w-6 h-6 rounded-full border flex items-center justify-center ${
                        active
                          ? "bg-emerald-400 border-emerald-400 text-zinc-950"
                          : "border-zinc-600"
                      }`}
                    >
                      {active && <Check className="w-3.5 h-3.5" />}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {quickAddOpen && (
            <div className="rounded-2xl bg-zinc-900/90 border border-zinc-700 p-3.5 space-y-3">
              <p className="m-0 text-xs font-bold text-amber-300">
                Cadastro Rápido na Carteirinha Digital
              </p>
              <input
                type="text"
                data-testid="pet-quick-nome-input"
                placeholder="Nome do pet (ex.: Thor, Luna)"
                value={quickNome}
                onChange={(e) => setQuickNome(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-700 text-sm text-white"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={quickEspecie}
                  onChange={(e) => setQuickEspecie(e.target.value as PetEspecieKey)}
                  className="px-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white"
                >
                  {PET_ESPECIES.map((e) => (
                    <option key={e.key} value={e.key}>
                      {e.emoji} {e.label}
                    </option>
                  ))}
                </select>
                <select
                  value={quickPorte}
                  onChange={(e) => setQuickPorte(e.target.value as PetPorteKey)}
                  className="px-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white"
                >
                  {PET_PORTES.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.label} ({p.hint})
                    </option>
                  ))}
                </select>
              </div>
              <input
                type="text"
                placeholder="Raça (opcional — ex.: SRD, Golden)"
                value={quickRaca}
                onChange={(e) => setQuickRaca(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white"
              />
              <button
                type="button"
                data-testid="pet-quick-save-btn"
                disabled={savingQuickPet}
                onClick={handleQuickCreatePet}
                className="w-full py-2.5 rounded-xl bg-emerald-500 text-zinc-950 font-extrabold text-xs hover:bg-emerald-400"
              >
                {savingQuickPet ? "Salvando..." : "Salvar Pet e Selecionar"}
              </button>
            </div>
          )}
        </div>
      )}

      {/* ETAPA 2: Serviço + Porte + Adicionais */}
      {step === 2 && (
        <div className="space-y-3" data-testid="pet-modal-step-2">
          <h3 className="m-0 text-sm font-extrabold text-white flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-400" />
            Escolha o Serviço (valor ajustado pelo porte)
          </h3>

          {vetBlocked && (
            <div className="rounded-xl bg-red-500/15 border border-red-500/40 p-3 text-xs text-red-200 font-semibold">
              Atendimento veterinário bloqueado: o CRMV deste profissional ainda aguarda validação pela UBT.
            </div>
          )}

          <div className="space-y-2">
            {servicos.map((svc) => {
              const active = selectedService?.id === svc.id;
              const samplePorte = (selectedPets[0]?.porte || "M") as PetPorteKey;
              const unitPrice = resolvePetServicePriceByPorte(svc, samplePorte);
              return (
                <button
                  key={svc.id}
                  type="button"
                  data-testid={`pet-service-option-${svc.id}`}
                  onClick={() => {
                    setSelectedServiceId(svc.id);
                    setSelectedAddonIds([]);
                  }}
                  className={`w-full text-left p-3.5 rounded-2xl border transition-all flex items-center justify-between gap-3 ${
                    active
                      ? "bg-amber-500/15 border-amber-400 text-white"
                      : "bg-zinc-900/70 border-zinc-800 text-zinc-300"
                  }`}
                >
                  <div className="min-w-0">
                    <p className="m-0 text-sm font-extrabold text-white">{svc.nome}</p>
                    {svc.descricao && (
                      <p className="m-0 text-xs text-zinc-400 line-clamp-2">{svc.descricao}</p>
                    )}
                    <p className="m-0 mt-1 text-[11px] text-zinc-400">
                      Duração aprox. {svc.duracao_minutos} min · Porte {samplePorte}
                    </p>
                  </div>
                  <span className="text-sm font-mono font-black text-emerald-400 shrink-0">
                    {formatPetBrl(unitPrice)}
                  </span>
                </button>
              );
            })}
          </div>

          {addonsList.length > 0 && (
            <div className="space-y-2 pt-1">
              <p className="m-0 text-xs font-bold text-zinc-300">Adicionais opcionais</p>
              {addonsList.map((addon) => {
                const checked = selectedAddonIds.includes(addon.id);
                return (
                  <button
                    key={addon.id}
                    type="button"
                    onClick={() =>
                      setSelectedAddonIds((prev) =>
                        prev.includes(addon.id)
                          ? prev.filter((id) => id !== addon.id)
                          : [...prev, addon.id],
                      )
                    }
                    className={`w-full px-3 py-2.5 rounded-xl border text-xs flex items-center justify-between ${
                      checked
                        ? "bg-emerald-500/15 border-emerald-400 text-white"
                        : "bg-zinc-900/60 border-zinc-800 text-zinc-300"
                    }`}
                  >
                    <span className="font-semibold">{addon.nome}</span>
                    <span className="font-mono font-bold text-emerald-400">
                      + {formatPetBrl(addon.preco)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {provider.oferece_taxi_dog && (
            <label className="flex items-center justify-between gap-2 p-3 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-zinc-200 cursor-pointer">
              <span className="flex items-center gap-2 font-bold">
                <input
                  type="checkbox"
                  checked={usaTaxiDog}
                  onChange={(e) => setUsaTaxiDog(e.target.checked)}
                  className="accent-emerald-500"
                />
                Incluir Táxi Dog (busca e entrega do pet)
              </span>
              <span className="font-mono font-bold text-amber-400">
                + {formatPetBrl(provider.taxa_taxi_dog)}
              </span>
            </label>
          )}

          <textarea
            rows={2}
            placeholder="Observações sobre o pet (alergias, comportamento, preferência de tosa...)"
            value={observacoes}
            onChange={(e) => setObservacoes(e.target.value)}
            className="w-full px-3 py-2 rounded-xl bg-[#09090B] border border-zinc-800 text-xs text-white"
          />
        </div>
      )}

      {/* ETAPA 3: Data, Horário, Local & Vacinas */}
      {step === 3 && (
        <div className="space-y-3" data-testid="pet-modal-step-3">
          <h3 className="m-0 text-sm font-extrabold text-white flex items-center gap-2">
            <Calendar className="w-4 h-4 text-emerald-400" />
            Data, Horário & Local
          </h3>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="space-y-1 text-xs text-zinc-300">
              <span className="font-bold flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5 text-amber-400" />
                {isHotel ? "Check-in" : "Data"}
              </span>
              <input
                type="date"
                data-testid="pet-modal-date-input"
                min={todayIso}
                value={dataAgendamento}
                onChange={(e) => setDataAgendamento(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white"
              />
            </label>
            <label className="space-y-1 text-xs text-zinc-300">
              <span className="font-bold flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-amber-400" />
                Horário
              </span>
              <input
                type="time"
                data-testid="pet-modal-time-input"
                value={horaAgendamento}
                onChange={(e) => setHoraAgendamento(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white"
              />
            </label>
          </div>

          {isHotel && (
            <label className="block space-y-1 text-xs text-zinc-300">
              <span className="font-bold">Data de Check-out ({diasHotel} diária{diasHotel > 1 ? "s" : ""})</span>
              <input
                type="date"
                min={dataAgendamento}
                value={dataCheckout}
                onChange={(e) => setDataCheckout(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white"
              />
            </label>
          )}

          <div className="grid grid-cols-2 gap-2">
            {selectedService?.atende_unidade !== false && (
              <button
                type="button"
                onClick={() => setModalidade("unidade")}
                className={`py-2.5 px-3 rounded-xl border text-xs font-extrabold ${
                  modalidade === "unidade"
                    ? "bg-emerald-500/15 border-emerald-400 text-emerald-300"
                    : "bg-zinc-900 border-zinc-800 text-zinc-400"
                }`}
              >
                Na Unidade / Clínica
              </button>
            )}
            {(selectedService?.atende_domicilio || provider.atende_domicilio) && (
              <button
                type="button"
                onClick={() => setModalidade("domicilio")}
                className={`py-2.5 px-3 rounded-xl border text-xs font-extrabold ${
                  modalidade === "domicilio"
                    ? "bg-emerald-500/15 border-emerald-400 text-emerald-300"
                    : "bg-zinc-900 border-zinc-800 text-zinc-400"
                }`}
              >
                Atendimento em Domicílio
              </button>
            )}
          </div>

          {(modalidade === "domicilio" || usaTaxiDog) && (
            <label className="block space-y-1 text-xs text-zinc-300">
              <span className="font-bold flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-emerald-400" />
                Endereço Completo em Ubatuba *
              </span>
              <input
                type="text"
                data-testid="pet-modal-address-input"
                placeholder="Rua, número, complemento e bairro"
                value={endereco}
                onChange={(e) => setEndereco(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-[#09090B] border border-zinc-700 text-xs text-white"
              />
            </label>
          )}

          <label className="flex items-start gap-2.5 p-3 rounded-xl bg-zinc-900/80 border border-zinc-800 text-xs text-zinc-200 cursor-pointer">
            <input
              type="checkbox"
              checked={vacinasConfirmadas}
              onChange={(e) => setVacinasConfirmadas(e.target.checked)}
              className="mt-0.5 accent-emerald-500"
            />
            <span>
              Confirmo que as vacinas essenciais do(s) pet(s) estão em dia e as informações da
              Carteirinha Digital estão corretas.
            </span>
          </label>
        </div>
      )}

      {/* ETAPA 4: Resumo + Política + Escrow PIN + CheckoutUniversal */}
      {step === 4 && createdAgendamentoId && (
        <div className="space-y-3" data-testid="pet-modal-step-4">
          <div className="rounded-2xl bg-zinc-900/90 border border-zinc-800 p-3.5 space-y-2 text-xs">
            <div className="flex items-center justify-between text-zinc-300">
              <span>Serviço</span>
              <strong className="text-white">{selectedService?.nome}</strong>
            </div>
            <div className="flex items-center justify-between text-zinc-300">
              <span>Pet(s)</span>
              <strong className="text-white">{selectedPets.map((p) => p.nome).join(", ")}</strong>
            </div>
            <div className="flex items-center justify-between text-zinc-300">
              <span>Agenda</span>
              <strong className="text-white">
                {dataAgendamento} às {horaAgendamento}
              </strong>
            </div>
            <div className="pt-2 border-t border-zinc-800 flex items-center justify-between text-sm">
              <span className="font-bold text-zinc-200">Total</span>
              <strong className="font-mono font-black text-emerald-400">
                {formatPetBrl(valorTotal)}
              </strong>
            </div>
          </div>

          <div
            data-testid="pet-escrow-pin-badge"
            className="rounded-xl bg-emerald-500/10 border border-emerald-500/40 p-3 flex items-start gap-2 text-xs text-emerald-200"
          >
            <Lock className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <strong className="text-white">🔒 Pagamento retido até confirmação com PIN</strong>
              <p className="m-0 mt-0.5 text-[11px] text-zinc-300">{PET_CANCELLATION_POLICY_TEXT}</p>
            </div>
          </div>

          <CheckoutUniversal
            amount={valorTotal}
            providerId={provider.user_id}
            providerName={provider.nome_fantasia || "Prestador Pet"}
            serviceType="pet_servico"
            serviceId={createdAgendamentoId}
            onSuccess={(res) => {
              const pinFinal = String((res as any)?.delivery_pin || createdPin || "0000");
              onPaymentConfirmed({
                agendamentoId: createdAgendamentoId,
                pin: pinFinal,
                totalAmount: valorTotal,
                summaryText: `${selectedService?.nome || "Serviço Pet"} (${dataAgendamento} ${horaAgendamento})`,
                providerName: provider.nome_fantasia || "Prestador Pet",
                providerWhatsapp: provider.whatsapp || provider.telefone,
              });
            }}
            onError={(msg) => toast.error(msg)}
          />

          {isHomologacaoEnv() && (
            <button
              type="button"
              data-testid="pet-hml-sim-pix-btn"
              disabled={simulatingPix}
              onClick={handleSimulateHmlPix}
              className="w-full py-2.5 rounded-xl bg-amber-500/20 border border-amber-400/60 text-amber-300 text-xs font-extrabold flex items-center justify-center gap-2 hover:bg-amber-500/30"
            >
              <ShieldCheck className="w-4 h-4" />
              {simulatingPix ? "Simulando PIX HML..." : "🧪 Simular Pagamento PIX (Somente HML)"}
            </button>
          )}
        </div>
      )}
    </PetStepModalShell>
  );
};
