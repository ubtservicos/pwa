import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Suspense, lazy, useEffect } from "react";
import { BrowserRouter, Navigate, Route, Routes, useNavigate, useParams } from "react-router-dom";
import {
  PROVIDER_LANDING_ALIAS_MAP,
  PROVIDER_LANDING_LIST,
  type ProviderLandingSlug,
} from "./commercial/providerLandingCatalog.ts";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RideProvider } from "@/contexts/RideContext";
import { AmbulantePedidoProvider } from "@/contexts/AmbulantePedidoContext";
import { VerticalFlagsProvider } from "@/hooks/useVerticalFlags";
import VerticalRouteGuard from "@/components/VerticalRouteGuard";
import GlobalBottomNav from "@/components/app/GlobalBottomNav";
import { GlobalFeedbackTrigger } from "@/components/feedback/GlobalFeedbackTrigger";
import { HmlPersonaSwitcherHost } from "@/components/hml/HmlPersonaSwitcherHost";
import { ProviderOrderAlertOverlay } from "@/components/ProviderOrderAlertOverlay";
import { useNetworkStatus } from "@/hooks/useNetworkStatus";

const OfflineBanner = () => {
  const isOnline = useNetworkStatus();
  if (isOnline) return null;
  return (
    <div style={{
      position: "fixed", top: 0, left: 0, right: 0, zIndex: 99999,
      background: "#E84040", color: "white", textAlign: "center",
      padding: "8px 16px", fontSize: 13, fontWeight: 600,
    }}>
      ⚠️ Você está sem conexão com a internet
    </div>
  );
};
import AmbulantesDiscoveryPage from "./pages/AmbulantesDiscoveryPage.tsx";
import VanitySlugRedirectPage from "./pages/VanitySlugRedirectPage.tsx";
import AmbulantesCategoriaAmbulantesPage from "./pages/AmbulantesCategoriaAmbulantesPage.tsx";
import AmbulanteCatalogPage from "./pages/AmbulanteCatalogPage.tsx";
import AmbulanteCarrinhoPage from "./pages/AmbulanteCarrinhoPage.tsx";
import AmbulantePedidoPage from "./pages/AmbulantePedidoPage.tsx";
import AmbulantesOnboardingPage from "./pages/AmbulantesOnboardingPage.tsx";
import AmbulantesCatalogoPage from "./pages/AmbulantesCatalogoPage.tsx";
import AmbulantesOnlinePage from "./pages/AmbulantesOnlinePage.tsx";
import AmbulantesGerenciarPedidoPage from "./pages/AmbulantesGerenciarPedidoPage.tsx";
import Index from "./pages/Index.tsx";
import SaibaMaisPage from "./pages/SaibaMaisPage.tsx";
import ConceptExperience from "./pages/ConceptExperience.tsx";
import Login from "./pages/Login.tsx";
import Cadastro from "./pages/Cadastro.tsx";
import OnboardingPage from "./pages/OnboardingPage.tsx";
import RecuperarSenha from "./pages/RecuperarSenha.tsx";
import RedefinirSenhaPage from "./pages/RedefinirSenhaPage.tsx";
import SouFundadorPage from "./pages/SouFundadorPage.tsx";
import AtualizacaoCadastral from "./pages/AtualizacaoCadastral.tsx";
import AppHome from "./pages/AppHome.tsx";
import MototaxiTomador from "./pages/MototaxiTomador.tsx";
import CarroTomador from "./pages/CarroTomador.tsx";
import MototaxiErrorBoundary from "./components/mototaxi/MototaxiErrorBoundary.tsx";
import PrestadorHome from "./pages/PrestadorHome.tsx";
import PrestadorMototaxiOnboarding from "./pages/PrestadorMototaxiOnboarding.tsx";
import PrestadorKycPending from "./pages/PrestadorKycPending.tsx";
import PrestadorMototaxiOnline from "./pages/PrestadorMototaxiOnline.tsx";
import PrestadorMototaxiActive from "./pages/PrestadorMototaxiActive.tsx";
import PrestadorCarroOnboarding from "./pages/PrestadorCarroOnboarding.tsx";
import PrestadorCarroOnline from "./pages/PrestadorCarroOnline.tsx";
import PrestadorCarroActive from "./pages/PrestadorCarroActive.tsx";
import ConfigIndexPage from "./pages/ConfigIndexPage.tsx";
import ConfigPerfilPage from "./pages/ConfigPerfilPage.tsx";
import ConfigFinanceiroPage from "./pages/ConfigFinanceiroPage.tsx";
import ConfigServicosPage from "./pages/ConfigServicosPage.tsx";
import ConfigCategoriaKycPage from "./pages/ConfigCategoriaKycPage.tsx";
import ConfigAcessibilidadePage from "./pages/ConfigAcessibilidadePage.tsx";
import ConfigNotificacoesPage from "./pages/ConfigNotificacoesPage.tsx";
import ConfigAjudaPage from "./pages/ConfigAjudaPage.tsx";
import ConfigCocoPage from "./pages/ConfigCocoPage.tsx";
import ConfigPrivacidadePage from "./pages/ConfigPrivacidadePage.tsx";
import GerenciarPage from "./pages/GerenciarPage.tsx";
import DiaristasBuscaPage from "./pages/DiaristasBuscaPage.tsx";
import DiaristaPerfilPage from "./pages/DiaristaPerfilPage.tsx";
import DiaristaAgendarPage from "./pages/DiaristaAgendarPage.tsx";
import DiaristaAgendamentoPage from "./pages/DiaristaAgendamentoPage.tsx";
import DiaristaOnboardingPage from "./pages/DiaristaOnboardingPage.tsx";
import DiaristaAgendaPage from "./pages/DiaristaAgendaPage.tsx";
import DiaristaGerenciarPage from "./pages/DiaristaGerenciarPage.tsx";
import TransacaoDetailPage from "./pages/TransacaoDetailPage.tsx";
import { AdminRoute } from "./components/admin/AdminRoute.tsx";
import { AdminLayout } from "./layouts/AdminLayout.tsx";
import AdminDashboardPage from "./pages/admin/AdminDashboardPage.tsx";
import AdminClientesPage from "./pages/admin/AdminClientesPage.tsx";
import AdminClienteDetailPage from "./pages/admin/AdminClienteDetailPage.tsx";
import AdminFeedbacksPage from "./pages/admin/AdminFeedbacksPage.tsx";
import AdminKycDetailPage from "./pages/admin/AdminKycDetailPage.tsx";
import AdminKycListPage from "./pages/admin/AdminKycListPage.tsx";
import AdminFinanceiroPage from "./pages/admin/AdminFinanceiroPage.tsx";
import AdminFechamentoRepassesPage from "./pages/admin/AdminFechamentoRepassesPage.tsx";
import AdminNfseNacionalPage from "./pages/admin/AdminNfseNacionalPage.tsx";
import AdminComplianceLogsFinanceirosPage from "./pages/admin/AdminComplianceLogsFinanceirosPage.tsx";
import AdminSplitPage from "./pages/admin/AdminSplitPage.tsx";
import AdminContasUbtPage from "./pages/admin/AdminContasUbtPage.tsx";
import AdminEntidadesPage from "./pages/admin/AdminEntidadesPage.tsx";
import AdminEntidadeDetailPage from "./pages/admin/AdminEntidadeDetailPage.tsx";
import AdminEstabelecimentosPage from "./pages/admin/AdminEstabelecimentosPage.tsx";
import AdminEstabelecimentoDetailPage from "./pages/admin/AdminEstabelecimentoDetailPage.tsx";
import AdminPrecoPage from "./pages/admin/AdminPrecoPage.tsx";
import AdminCocoPage from "./pages/admin/AdminCocoPage.tsx";
import AdminDiaristasDashboardPage from "./pages/admin/AdminDiaristasDashboardPage.tsx";
import AdminDiaristasMateriaisPage from "./pages/admin/AdminDiaristasMateriaisPage.tsx";
import AdminDiaristasAssociacaoPage from "./pages/admin/AdminDiaristasAssociacaoPage.tsx";
import AdminMototaxistasDashboardPage from "./pages/admin/AdminMototaxistasDashboardPage.tsx";
import AdminMototaxiAssociacaoPage from "./pages/admin/AdminMototaxiAssociacaoPage.tsx";
import AdminCarrosDashboardPage from "./pages/admin/AdminCarrosDashboardPage.tsx";
import AdminCarrosPrecoPage from "./pages/admin/AdminCarrosPrecoPage.tsx";
import AdminCarrosAssociacaoPage from "./pages/admin/AdminCarrosAssociacaoPage.tsx";
import AdminAmbulantesDashboardPage from "./pages/admin/AdminAmbulantesDashboardPage.tsx";
import AdminAmbulantesProdutosPage from "./pages/admin/AdminAmbulantesProdutosPage.tsx";
import AdminAmbulantesAssociacaoPage from "./pages/admin/AdminAmbulantesAssociacaoPage.tsx";
import AdminVerticalScaffoldDashboardPage from "./pages/admin/AdminVerticalScaffoldDashboardPage.tsx";
import AdminAdegasProdutosPage from "./pages/admin/AdminAdegasProdutosPage.tsx";
import AdminAdegasDashboardPage from "./pages/admin/AdminAdegasDashboardPage.tsx";
import AdminAdegasEquipePage from "./pages/admin/AdminAdegasEquipePage.tsx";
import AdminBarcosDashboardPage from "./pages/admin/AdminBarcosDashboardPage.tsx";
import AdminBarcosEmbarcacoesPage from "./pages/admin/AdminBarcosEmbarcacoesPage.tsx";
import AdminBarcosRoteirosPage from "./pages/admin/AdminBarcosRoteirosPage.tsx";
import AdminBarcosReservasPage from "./pages/admin/AdminBarcosReservasPage.tsx";
import AdminBarcosMapaPage from "./pages/admin/AdminBarcosMapaPage.tsx";
import AdminPizzasProdutosPage from "./pages/admin/AdminPizzasProdutosPage.tsx";
import AdminPizzasDashboardPage from "./pages/admin/AdminPizzasDashboardPage.tsx";
import AdminPizzasEquipePage from "./pages/admin/AdminPizzasEquipePage.tsx";
import PrestadorAdegaOnlinePage from "./pages/PrestadorAdegaOnlinePage.tsx";
import PrestadorAdegaCardapioPage from "./pages/PrestadorAdegaCardapioPage.tsx";
import PrestadorPizzaOnlinePage from "./pages/PrestadorPizzaOnlinePage.tsx";
import PrestadorPizzaCardapioPage from "./pages/PrestadorPizzaCardapioPage.tsx";
import AdegasDiscoveryPage from "./pages/AdegasDiscoveryPage.tsx";
import AdegaCatalogPage from "./pages/AdegaCatalogPage.tsx";
import AdegaCarrinhoPage from "./pages/AdegaCarrinhoPage.tsx";
import AdegaPedidoPage from "./pages/AdegaPedidoPage.tsx";
import PizzasDiscoveryPage from "./pages/PizzasDiscoveryPage.tsx";
import PizzaCatalogPage from "./pages/PizzaCatalogPage.tsx";
import PizzaCarrinhoPage from "./pages/PizzaCarrinhoPage.tsx";
import PizzaPedidoPage from "./pages/PizzaPedidoPage.tsx";
import ArteCulturaDiscoveryPage from "./pages/ArteCulturaDiscoveryPage.tsx";
import PrestadorArteCulturaEventosPage from "./pages/prestador/PrestadorArteCulturaEventosPage.tsx";
import BarcosDiscoveryPage from "./pages/BarcosDiscoveryPage.tsx";
import PrestadorBarcosPage from "./pages/prestador/PrestadorBarcosPage.tsx";
import PetsDiscoveryPage from "./pages/PetsDiscoveryPage.tsx";
import PrestadorPetsPage from "./pages/prestador/PrestadorPetsPage.tsx";
import AdminPetsDashboardPage from "./pages/admin/AdminPetsDashboardPage.tsx";
import AdminPetsKycPage from "./pages/admin/AdminPetsKycPage.tsx";
import {
  AdminPetsComunidadePage,
  AdminPetsEstabelecimentosPage,
  AdminPetsOperacoesPage,
  AdminPetsProfissionaisPage,
} from "./pages/admin/AdminPetsManagementPages.tsx";
import EstabelecimentoHomePage from "./pages/estabelecimento/EstabelecimentoHomePage.tsx";
import EstabelecimentoGerenciarPage from "./pages/estabelecimento/EstabelecimentoGerenciarPage.tsx";
import EstabelecimentoCardapioPage from "./pages/estabelecimento/EstabelecimentoCardapioPage.tsx";
import EstabelecimentoConfigPage from "./pages/estabelecimento/EstabelecimentoConfigPage.tsx";
import EstabelecimentoAdminMobilePage from "./pages/estabelecimento/EstabelecimentoAdminMobilePage.tsx";
import AdminPaymentsPage from "./pages/admin/AdminPaymentsPage.tsx";
import AdminPaymentDetailPage from "./pages/admin/AdminPaymentDetailPage.tsx";
import AdminDisputesPage from "./pages/admin/AdminDisputesPage.tsx";
import AdminRefundsPage from "./pages/admin/AdminRefundsPage.tsx";
import AdminCancellationsPage from "./pages/admin/AdminCancellationsPage.tsx";
import AdminOperacoesPage from "./pages/admin/AdminOperacoesPage.tsx";
import AdminLgpdPage from "./pages/admin/AdminLgpdPage.tsx";
import AdminAuditPage from "./pages/admin/AdminAuditPage.tsx";
import AdminAntifraudePage from "./pages/admin/AdminAntifraudePage.tsx";
import AdminAnalyticsPage from "./pages/admin/AdminAnalyticsPage.tsx";
import AdminHealthCenterPage from "./pages/admin/AdminHealthCenterPage.tsx";
import AdminPermissoesPage from "./pages/admin/AdminPermissoesPage.tsx";
import AdminConfiguracoesPage from "./pages/admin/AdminConfiguracoesPage.tsx";
import AdminQualityCenterPage from "./pages/admin/AdminQualityCenterPage.tsx";
import AdminSecurityCenterPage from "./pages/admin/AdminSecurityCenterPage.tsx";
import AdminWikiPage from "./pages/admin/AdminWikiPage.tsx";
import AdminDocumentosPage from "./pages/admin/AdminDocumentosPage.tsx";
import AdminMensageriaPage from "./pages/admin/AdminMensageriaPage.tsx";
import AdminCocoSettings from "./pages/admin/AdminCocoSettings.tsx";
import AdminCocoFrota from "./pages/admin/AdminCocoFrota.tsx";
import AdminCocoMapa from "./pages/admin/AdminCocoMapa.tsx";
import AdminCocoAgenda from "./pages/admin/AdminCocoAgenda.tsx";
import AdminCocoManuais from "./pages/admin/AdminCocoManuais.tsx";
import AdminCocoMateriaisColetasPage from "./pages/admin/AdminCocoMateriaisColetasPage.tsx";
import AdminCocoCaptacao from "./pages/admin/AdminCocoCaptacao.tsx";
import AdminCocoColaboradores from "./pages/admin/AdminCocoColaboradores.tsx";
import CocoPage from "./pages/CocoPage.tsx";
import CocoOnboardingPage from "./pages/CocoOnboardingPage.tsx";
import CocoOnlinePage from "./pages/CocoOnlinePage.tsx";
import LgpdGuard from "./components/app/LgpdGuard.tsx";
import LgpdConsentPage from "./pages/LgpdConsentPage.tsx";
import { ProviderActivationGate } from "./components/ProviderActivationGate.tsx";
import { AssociationCollaboratorsPanel } from "./components/admin/AssociationCollaboratorsPanel.tsx";
import NotFound from "./pages/NotFound.tsx";
import * as Sentry from "@sentry/react";
import { LegacyAssociacaoRedirect } from "./components/associacao/AssociacaoRoute.tsx";
import PendingApprovalPage from "./pages/PendingApprovalPage.tsx";


const adminGuard = (
  el: React.ReactNode,
  allowedRoles?: string[],
  permission?: string,
  associationCategory?:
    | "mototaxi"
    | "carro"
    | "ambulante"
    | "diarista"
    | "adegas"
    | "arte_cultura"
    | "pizzas"
    | "pets"
    | "casa_reparos"
    | "esportes_bem_estar",
) => (
  <AdminRoute
    allowedRoles={allowedRoles}
    permission={permission}
    associationCategory={associationCategory}
  >
    <AdminLayout>{el}</AdminLayout>
  </AdminRoute>
);

const queryClient = new QueryClient();

const PublicProviderLandingPage = lazy(
  () => import("./commercial/PublicProviderLandingPage.tsx"),
);

const renderCommercialLanding = (slug: ProviderLandingSlug) => (
  <Suspense
    fallback={
      <div className="min-h-screen bg-[#09090B] flex items-center justify-center text-white">
        <div className="w-8 h-8 rounded-full border-2 border-[#00E676] border-t-transparent animate-spin" />
      </div>
    }
  >
    <PublicProviderLandingPage slug={slug} />
  </Suspense>
);

const ReferralRedirect = () => {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();

  useEffect(() => {
    if (slug) {
      try {
        sessionStorage.setItem("ubt_ref", slug);
        localStorage.setItem("ubt_ref", slug);
      } catch (e) {}
      navigate(`/?ref=${encodeURIComponent(slug)}#cadastro-fundadores-cap`, { replace: true });
    } else {
      navigate("/", { replace: true });
    }
  }, [slug, navigate]);

  return (
    <div className="min-h-screen bg-black flex items-center justify-center text-white">
      <div className="w-8 h-8 rounded-full border-2 border-[#00FF66] border-t-transparent animate-spin" />
    </div>
  );
};

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <OfflineBanner />
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <VerticalFlagsProvider>
          <RideProvider>
            <AmbulantePedidoProvider>
            <Routes>
              <Route path="/" element={<Index />} />
              <Route path="/saiba-mais" element={<SaibaMaisPage />} />
              <Route path="/experience" element={<ConceptExperience />} />
              <Route path="/login" element={<Login />} />
              <Route path="/cadastro" element={<Cadastro />} />
              <Route path="/onboarding" element={<OnboardingPage />} />
              <Route path="/recuperar-senha" element={<RecuperarSenha />} />
              <Route path="/redefinir-senha" element={<RedefinirSenhaPage />} />
              <Route path="/sou-fundador" element={<Navigate to="/app/home" replace />} />
              <Route path="/wishlist" element={<Navigate to="/app/home" replace />} />
              <Route path="/waitlist" element={<Navigate to="/app/home" replace />} />
              <Route path="/atualizacao-cadastral" element={<AtualizacaoCadastral />} />
              <Route path="/app/indicacao" element={<Navigate to="/app/home" replace />} />
              <Route path="/indicacao" element={<Navigate to="/app/home" replace />} />
              <Route path="/r/:slug" element={<ReferralRedirect />} />
              <Route path="/app/consentimento" element={<LgpdConsentPage />} />

              {/* Módulo Comercial Isolado — Landings públicas por categoria (sem login, fora de App/Admin) */}
              {PROVIDER_LANDING_LIST.map((item) => (
                <Route
                  key={`commercial-${item.slug}`}
                  path={`/${item.slug}`}
                  element={renderCommercialLanding(item.slug)}
                />
              ))}
              {Object.entries(PROVIDER_LANDING_ALIAS_MAP).map(([alias, targetSlug]) => (
                <Route
                  key={`commercial-alias-${alias}`}
                  path={`/${alias}`}
                  element={<Navigate to={`/${targetSlug}`} replace />}
                />
              ))}

              <Route element={<LgpdGuard />}>
                <Route path="/app/pendente" element={<PendingApprovalPage />} />
                <Route path="/app/home" element={<AppHome />} />
                <Route path="/app/mototaxi" element={<VerticalRouteGuard vertical="mototaxi" redirectTo="/app/home"><MototaxiErrorBoundary fallbackPath="/app/home" fallbackLabel="Voltar para o Início"><MototaxiTomador /></MototaxiErrorBoundary></VerticalRouteGuard>} />
                <Route path="/app/prestador/home" element={<PrestadorHome />} />
                <Route path="/app/prestador/mototaxi/onboarding" element={<ProviderActivationGate verticalName="Mototáxi" returnTo="/app/prestador/mototaxi/onboarding"><MototaxiErrorBoundary fallbackPath="/app/prestador/home" fallbackLabel="Voltar para Home"><PrestadorMototaxiOnboarding /></MototaxiErrorBoundary></ProviderActivationGate>} />
                <Route path="/app/prestador/mototaxi/config" element={<ProviderActivationGate verticalName="Mototáxi" returnTo="/app/prestador/mototaxi/config"><MototaxiErrorBoundary fallbackPath="/app/prestador/home" fallbackLabel="Voltar para Home"><PrestadorMototaxiOnboarding /></MototaxiErrorBoundary></ProviderActivationGate>} />
                <Route path="/app/prestador/mototaxi/kyc-pending" element={<PrestadorKycPending />} />
                <Route path="/app/prestador/mototaxi/online" element={<ProviderActivationGate verticalName="Mototáxi" returnTo="/app/prestador/mototaxi/online"><MototaxiErrorBoundary fallbackPath="/app/prestador/home" fallbackLabel="Voltar para Home"><PrestadorMototaxiOnline /></MototaxiErrorBoundary></ProviderActivationGate>} />
                <Route path="/app/prestador/mototaxi/active" element={<MototaxiErrorBoundary fallbackPath="/app/prestador/mototaxi/online" fallbackLabel="Voltar para Online"><PrestadorMototaxiActive /></MototaxiErrorBoundary>} />
                <Route path="/app/prestador/mototaxi/active/:id" element={<MototaxiErrorBoundary fallbackPath="/app/prestador/mototaxi/online" fallbackLabel="Voltar para Online"><PrestadorMototaxiActive /></MototaxiErrorBoundary>} />
                <Route path="/app/prestador/mototaxi/avaliacao/:id" element={<MototaxiErrorBoundary fallbackPath="/app/prestador/mototaxi/online" fallbackLabel="Voltar para Online"><PrestadorMototaxiActive /></MototaxiErrorBoundary>} />
                <Route path="/app/carros" element={<VerticalRouteGuard vertical="carros" redirectTo="/app/home"><MototaxiErrorBoundary fallbackPath="/app/home" fallbackLabel="Voltar para o Início"><CarroTomador /></MototaxiErrorBoundary></VerticalRouteGuard>} />
                <Route path="/app/prestador/carros/onboarding" element={<VerticalRouteGuard vertical="carros" redirectTo="/app/home"><ProviderActivationGate verticalName="Carros" returnTo="/app/prestador/carros/onboarding"><MototaxiErrorBoundary fallbackPath="/app/prestador/home" fallbackLabel="Voltar para Home"><PrestadorCarroOnboarding /></MototaxiErrorBoundary></ProviderActivationGate></VerticalRouteGuard>} />
                <Route path="/app/prestador/carros/config" element={<VerticalRouteGuard vertical="carros" redirectTo="/app/home"><ProviderActivationGate verticalName="Carros" returnTo="/app/prestador/carros/config"><MototaxiErrorBoundary fallbackPath="/app/prestador/home" fallbackLabel="Voltar para Home"><PrestadorCarroOnboarding /></MototaxiErrorBoundary></ProviderActivationGate></VerticalRouteGuard>} />
                <Route path="/app/prestador/carros/kyc-pending" element={<VerticalRouteGuard vertical="carros" redirectTo="/app/home"><PrestadorKycPending /></VerticalRouteGuard>} />
                <Route path="/app/prestador/carros/online" element={<VerticalRouteGuard vertical="carros" redirectTo="/app/home"><ProviderActivationGate verticalName="Carros" returnTo="/app/prestador/carros/online"><MototaxiErrorBoundary fallbackPath="/app/prestador/home" fallbackLabel="Voltar para Home"><PrestadorCarroOnline /></MototaxiErrorBoundary></ProviderActivationGate></VerticalRouteGuard>} />
                <Route path="/app/prestador/carros/corrida/:id" element={<VerticalRouteGuard vertical="carros" redirectTo="/app/home"><MototaxiErrorBoundary fallbackPath="/app/prestador/carros/online" fallbackLabel="Voltar para Online"><PrestadorCarroActive /></MototaxiErrorBoundary></VerticalRouteGuard>} />
                <Route path="/app/prestador/carros/active" element={<VerticalRouteGuard vertical="carros" redirectTo="/app/home"><MototaxiErrorBoundary fallbackPath="/app/prestador/carros/online" fallbackLabel="Voltar para Online"><PrestadorCarroActive /></MototaxiErrorBoundary></VerticalRouteGuard>} />
                <Route path="/app/prestador/carros/active/:id" element={<VerticalRouteGuard vertical="carros" redirectTo="/app/home"><MototaxiErrorBoundary fallbackPath="/app/prestador/carros/online" fallbackLabel="Voltar para Online"><PrestadorCarroActive /></MototaxiErrorBoundary></VerticalRouteGuard>} />
                <Route path="/app/prestador/carros/avaliacao/:id" element={<VerticalRouteGuard vertical="carros" redirectTo="/app/home"><MototaxiErrorBoundary fallbackPath="/app/prestador/carros/online" fallbackLabel="Voltar para Online"><PrestadorCarroActive /></MototaxiErrorBoundary></VerticalRouteGuard>} />
                <Route path="/app/ambulantes" element={<VerticalRouteGuard vertical="ambulantes" redirectTo="/app/home"><AmbulantesDiscoveryPage /></VerticalRouteGuard>} />
                <Route path="/app/ambulantes/categoria/:slug" element={<VerticalRouteGuard vertical="ambulantes" redirectTo="/app/home"><AmbulantesCategoriaAmbulantesPage /></VerticalRouteGuard>} />
                <Route path="/app/ambulantes/carrinho" element={<VerticalRouteGuard vertical="ambulantes" redirectTo="/app/home"><AmbulanteCarrinhoPage /></VerticalRouteGuard>} />
                <Route path="/app/ambulantes/pedido/:id" element={<VerticalRouteGuard vertical="ambulantes" redirectTo="/app/home"><AmbulantePedidoPage /></VerticalRouteGuard>} />
                <Route path="/app/ambulantes/:sessionId" element={<VerticalRouteGuard vertical="ambulantes" redirectTo="/app/home"><AmbulanteCatalogPage /></VerticalRouteGuard>} />
                <Route path="/app/prestador/ambulantes/onboarding" element={<VerticalRouteGuard vertical="ambulantes" redirectTo="/app/home"><ProviderActivationGate verticalName="Ambulantes" returnTo="/app/prestador/ambulantes/onboarding"><AmbulantesOnboardingPage /></ProviderActivationGate></VerticalRouteGuard>} />
                <Route path="/app/prestador/ambulantes/config" element={<VerticalRouteGuard vertical="ambulantes" redirectTo="/app/home"><ProviderActivationGate verticalName="Ambulantes" returnTo="/app/prestador/ambulantes/config"><AmbulantesOnboardingPage /></ProviderActivationGate></VerticalRouteGuard>} />
                <Route path="/app/prestador/ambulantes/kyc-pending" element={<VerticalRouteGuard vertical="ambulantes" redirectTo="/app/home"><PrestadorKycPending /></VerticalRouteGuard>} />
                <Route path="/app/prestador/ambulantes/cardapio" element={<VerticalRouteGuard vertical="ambulantes" redirectTo="/app/home"><AmbulantesCatalogoPage /></VerticalRouteGuard>} />
                <Route path="/app/prestador/ambulantes/cardapio/:categoriaSlug" element={<VerticalRouteGuard vertical="ambulantes" redirectTo="/app/home"><AmbulantesCatalogoPage /></VerticalRouteGuard>} />
                <Route path="/app/prestador/ambulantes/cardapio/editar" element={<VerticalRouteGuard vertical="ambulantes" redirectTo="/app/home"><AmbulantesCatalogoPage /></VerticalRouteGuard>} />
                <Route path="/app/prestador/ambulantes/cardapio/editar/:categoriaSlug" element={<VerticalRouteGuard vertical="ambulantes" redirectTo="/app/home"><AmbulantesCatalogoPage /></VerticalRouteGuard>} />
                <Route path="/app/prestador/ambulantes/produtos" element={<VerticalRouteGuard vertical="ambulantes" redirectTo="/app/home"><AmbulantesCatalogoPage /></VerticalRouteGuard>} />
                <Route path="/app/prestador/ambulantes/produtos/:categoriaSlug" element={<VerticalRouteGuard vertical="ambulantes" redirectTo="/app/home"><AmbulantesCatalogoPage /></VerticalRouteGuard>} />
                <Route path="/app/prestador/ambulantes/catalogo" element={<VerticalRouteGuard vertical="ambulantes" redirectTo="/app/home"><AmbulantesCatalogoPage /></VerticalRouteGuard>} />
                <Route path="/app/prestador/ambulantes/catalogo/:categoriaSlug" element={<VerticalRouteGuard vertical="ambulantes" redirectTo="/app/home"><AmbulantesCatalogoPage /></VerticalRouteGuard>} />
                <Route path="/app/prestador/ambulantes/online" element={<VerticalRouteGuard vertical="ambulantes" redirectTo="/app/home"><ProviderActivationGate verticalName="Ambulantes" returnTo="/app/prestador/ambulantes/online"><AmbulantesOnlinePage /></ProviderActivationGate></VerticalRouteGuard>} />
                <Route path="/app/prestador/ambulantes/pedido/:id" element={<VerticalRouteGuard vertical="ambulantes" redirectTo="/app/home"><AmbulantesGerenciarPedidoPage /></VerticalRouteGuard>} />
                <Route path="/app/diaristas" element={<VerticalRouteGuard vertical="diaristas" redirectTo="/app/home"><DiaristasBuscaPage /></VerticalRouteGuard>} />
                <Route path="/app/diaristas/agendar/:prestadorId" element={<VerticalRouteGuard vertical="diaristas" redirectTo="/app/home"><DiaristaAgendarPage /></VerticalRouteGuard>} />
                <Route path="/app/diaristas/agendamento/:id" element={<VerticalRouteGuard vertical="diaristas" redirectTo="/app/home"><DiaristaAgendamentoPage /></VerticalRouteGuard>} />
                <Route path="/app/diaristas/:prestadorId" element={<VerticalRouteGuard vertical="diaristas" redirectTo="/app/home"><DiaristaPerfilPage /></VerticalRouteGuard>} />
                <Route path="/app/prestador/diaristas/onboarding" element={<VerticalRouteGuard vertical="diaristas" redirectTo="/app/home"><ProviderActivationGate verticalName="Diaristas" returnTo="/app/prestador/diaristas/onboarding"><DiaristaOnboardingPage /></ProviderActivationGate></VerticalRouteGuard>} />
                <Route path="/app/prestador/diaristas/kyc-pending" element={<VerticalRouteGuard vertical="diaristas" redirectTo="/app/home"><PrestadorKycPending /></VerticalRouteGuard>} />
                <Route path="/app/prestador/diaristas/agenda" element={<VerticalRouteGuard vertical="diaristas" redirectTo="/app/home"><ProviderActivationGate verticalName="Diaristas" returnTo="/app/prestador/diaristas/agenda"><DiaristaAgendaPage /></ProviderActivationGate></VerticalRouteGuard>} />
                <Route path="/app/adegas" element={<VerticalRouteGuard vertical="adegas" redirectTo="/app/home"><AdegasDiscoveryPage /></VerticalRouteGuard>} />
                <Route path="/app/adegas/carrinho" element={<VerticalRouteGuard vertical="adegas" redirectTo="/app/home"><AdegaCarrinhoPage /></VerticalRouteGuard>} />
                <Route path="/app/adegas/pedido/:id" element={<VerticalRouteGuard vertical="adegas" redirectTo="/app/home"><AdegaPedidoPage /></VerticalRouteGuard>} />
                <Route path="/app/adegas/:prestadorId" element={<VerticalRouteGuard vertical="adegas" redirectTo="/app/home"><AdegaCatalogPage /></VerticalRouteGuard>} />
                <Route path="/app/prestador/adegas/online" element={<ProviderActivationGate verticalName="Adegas" returnTo="/app/prestador/adegas/online" kycCategory="adegas"><PrestadorAdegaOnlinePage /></ProviderActivationGate>} />
                <Route path="/app/prestador/adegas/cardapio" element={<ProviderActivationGate verticalName="Adegas" returnTo="/app/prestador/adegas/cardapio" kycCategory="adegas"><PrestadorAdegaCardapioPage /></ProviderActivationGate>} />
                <Route path="/app/pizzas" element={<VerticalRouteGuard vertical="pizzas" redirectTo="/app/home"><PizzasDiscoveryPage /></VerticalRouteGuard>} />
                <Route path="/app/pizzas/carrinho" element={<VerticalRouteGuard vertical="pizzas" redirectTo="/app/home"><PizzaCarrinhoPage /></VerticalRouteGuard>} />
                <Route path="/app/pizzas/pedido/:id" element={<VerticalRouteGuard vertical="pizzas" redirectTo="/app/home"><PizzaPedidoPage /></VerticalRouteGuard>} />
                <Route path="/app/pizzas/:prestadorId" element={<VerticalRouteGuard vertical="pizzas" redirectTo="/app/home"><PizzaCatalogPage /></VerticalRouteGuard>} />
                <Route path="/app/prestador/pizzas/online" element={<ProviderActivationGate verticalName="Pizzas" returnTo="/app/prestador/pizzas/online" kycCategory="pizzas"><PrestadorPizzaOnlinePage /></ProviderActivationGate>} />
                <Route path="/app/prestador/pizzas/cardapio" element={<ProviderActivationGate verticalName="Pizzas" returnTo="/app/prestador/pizzas/cardapio" kycCategory="pizzas"><PrestadorPizzaCardapioPage /></ProviderActivationGate>} />
                <Route path="/app/arte-cultura" element={<VerticalRouteGuard vertical="arte_cultura" redirectTo="/app/home"><ArteCulturaDiscoveryPage /></VerticalRouteGuard>} />
                <Route path="/app/prestador/arte-cultura/eventos" element={<VerticalRouteGuard vertical="arte_cultura" redirectTo="/app/home"><PrestadorArteCulturaEventosPage /></VerticalRouteGuard>} />
                <Route path="/app/barcos" element={<VerticalRouteGuard vertical="barcos" redirectTo="/app/home"><BarcosDiscoveryPage /></VerticalRouteGuard>} />
                <Route path="/app/vender/barcos" element={<VerticalRouteGuard vertical="barcos" redirectTo="/app/prestador/home"><PrestadorBarcosPage /></VerticalRouteGuard>} />
                <Route path="/app/prestador/barcos" element={<VerticalRouteGuard vertical="barcos" redirectTo="/app/prestador/home"><PrestadorBarcosPage /></VerticalRouteGuard>} />
                <Route path="/app/pets" element={<VerticalRouteGuard vertical="pets" redirectTo="/app/home"><PetsDiscoveryPage /></VerticalRouteGuard>} />
                <Route path="/app/vender/pets" element={<VerticalRouteGuard vertical="pets" redirectTo="/app/prestador/home"><PrestadorPetsPage /></VerticalRouteGuard>} />
                <Route path="/app/prestador/pets" element={<VerticalRouteGuard vertical="pets" redirectTo="/app/prestador/home"><PrestadorPetsPage /></VerticalRouteGuard>} />
                <Route path="/app/prestador/diaristas/servico/:id" element={<VerticalRouteGuard vertical="diaristas" redirectTo="/app/home"><ProviderActivationGate verticalName="Diaristas" returnTo="/app/prestador/diaristas/agenda"><DiaristaGerenciarPage /></ProviderActivationGate></VerticalRouteGuard>} />
                <Route path="/app/config" element={<ConfigIndexPage />} />
                <Route path="/app/config/perfil" element={<ConfigPerfilPage />} />
                <Route path="/app/perfil" element={<Navigate to="/app/config/perfil" replace />} />
                <Route path="/perfil" element={<Navigate to="/app/config/perfil" replace />} />
                <Route path="/app/config/financeiro" element={<ConfigFinanceiroPage />} />
                <Route path="/app/config/privacidade" element={<ConfigPrivacidadePage />} />
                <Route path="/app/config/servicos" element={<ConfigServicosPage />} />
                <Route path="/app/config/servicos/:categoria" element={<ConfigCategoriaKycPage />} />
                <Route path="/app/config/acessibilidade" element={<ConfigAcessibilidadePage />} />
                <Route path="/app/config/notificacoes" element={<ConfigNotificacoesPage />} />
                <Route path="/app/config/ajuda" element={<ConfigAjudaPage />} />
                <Route path="/app/config/coco" element={<VerticalRouteGuard vertical="coco_cia" redirectTo="/app/home"><ConfigCocoPage /></VerticalRouteGuard>} />
                <Route path="/app/coco" element={<VerticalRouteGuard vertical="coco_cia" redirectTo="/app/home"><CocoPage /></VerticalRouteGuard>} />
                <Route path="/app/prestador/coco/onboarding" element={<VerticalRouteGuard vertical="coco_cia" redirectTo="/app/home"><CocoOnboardingPage /></VerticalRouteGuard>} />
                <Route path="/app/prestador/coco/online" element={<VerticalRouteGuard vertical="coco_cia" redirectTo="/app/home"><CocoOnlinePage /></VerticalRouteGuard>} />
                <Route path="/app/gerenciar" element={<GerenciarPage />} />
                <Route path="/app/estabelecimento/:id" element={<EstabelecimentoHomePage />} />
                <Route path="/app/estabelecimento/:id/home" element={<EstabelecimentoHomePage />} />
                <Route path="/app/estabelecimento/:id/gerenciar" element={<EstabelecimentoGerenciarPage />} />
                <Route path="/app/estabelecimento/:id/cardapio" element={<EstabelecimentoCardapioPage />} />
                <Route path="/app/estabelecimento/:id/config" element={<EstabelecimentoConfigPage />} />
                <Route path="/app/estabelecimento/:id/config/notificacoes" element={<ConfigNotificacoesPage />} />
                <Route path="/app/estabelecimento/:id/admin" element={<EstabelecimentoAdminMobilePage />} />
                <Route path="/app/gerenciar/transacao/:id" element={<TransacaoDetailPage />} />
                <Route path="/app/associacao/*" element={<LegacyAssociacaoRedirect />} />
              </Route>
              <Route path="/admin/login" element={<Navigate to="/login" replace />} />
              <Route path="/admin" element={adminGuard(<AdminDashboardPage />)} />
              <Route path="/admin/clientes" element={adminGuard(<AdminClientesPage />, ["operator", "moderador", "admin", "super_admin"])} />
              <Route path="/admin/clientes/:id" element={adminGuard(<AdminClienteDetailPage />, ["operator", "moderador", "admin", "super_admin"])} />
              <Route path="/admin/kyc/:id" element={adminGuard(<AdminKycDetailPage />, ["operator", "admin", "super_admin"])} />
              <Route path="/admin/kyc-pendentes" element={adminGuard(<AdminKycListPage />, ["operator", "admin", "super_admin"])} />
              <Route path="/admin/financeiro" element={adminGuard(<AdminFinanceiroPage />, ["financeiro", "admin", "super_admin"])} />
              <Route path="/admin/financeiro/fechamento" element={adminGuard(<AdminFechamentoRepassesPage />, ["financeiro", "admin", "super_admin"])} />
              <Route path="/admin/financeiro/nfse" element={adminGuard(<AdminNfseNacionalPage />, ["super_admin"])} />
              <Route path="/admin/compliance/logs-financeiros" element={adminGuard(<AdminComplianceLogsFinanceirosPage />, ["financeiro", "compliance", "auditor", "admin", "super_admin"])} />
              <Route path="/admin/payments" element={adminGuard(<AdminPaymentsPage />, ["financeiro", "admin", "super_admin"])} />
              <Route path="/admin/payments/:id" element={adminGuard(<AdminPaymentDetailPage />, ["financeiro", "admin", "super_admin"])} />
              <Route path="/admin/payouts" element={<Navigate to="/admin/financeiro/fechamento" replace />} />
              <Route path="/admin/disputes" element={adminGuard(<AdminDisputesPage />, ["moderador", "admin", "super_admin"])} />
              <Route path="/admin/refunds" element={adminGuard(<AdminRefundsPage />, ["financeiro", "admin", "super_admin"])} />
              <Route path="/admin/cancellations" element={adminGuard(<AdminCancellationsPage />, ["operator", "financeiro", "admin", "super_admin"])} />
              <Route path="/admin/operacoes" element={adminGuard(<AdminOperacoesPage />, ["operator", "admin", "super_admin"])} />
              <Route path="/admin/lgpd" element={adminGuard(<AdminLgpdPage />, ["super_admin"])} />
              <Route path="/admin/auditoria" element={adminGuard(<AdminAuditPage />, ["super_admin"])} />
              <Route path="/admin/antifraude" element={adminGuard(<AdminAntifraudePage />, ["admin", "super_admin"])} />
              <Route path="/admin/analytics" element={adminGuard(<AdminAnalyticsPage />, ["admin", "super_admin"])} />
              <Route path="/admin/health" element={adminGuard(<AdminHealthCenterPage />, ["operations_manager", "operator", "admin", "super_admin"])} />
              <Route path="/admin/permissoes" element={adminGuard(<AdminPermissoesPage />, ["admin", "super_admin"])} />
              <Route path="/admin/configuracoes" element={adminGuard(<AdminConfiguracoesPage />, ["admin", "super_admin"], "config.edit")} />
              <Route path="/admin/quality" element={adminGuard(<AdminQualityCenterPage />, ["admin", "super_admin"], "quality.view")} />
              <Route path="/admin/security" element={adminGuard(<AdminSecurityCenterPage />, ["admin", "super_admin"], "security.view")} />
              <Route path="/admin/waitlist" element={<Navigate to="/admin/clientes" replace />} />
              <Route path="/admin/wishlist" element={<Navigate to="/admin/clientes" replace />} />
              <Route path="/admin/split" element={adminGuard(<AdminSplitPage />, ["financeiro", "admin", "super_admin"])} />
              <Route path="/admin/financeiro/contas-ubt" element={adminGuard(<AdminContasUbtPage />, ["financeiro", "admin", "super_admin"])} />
              <Route path="/admin/sorteio/1-5" element={<Navigate to="/admin/financeiro/fechamento" replace />} />
              <Route path="/admin/sorteio/1-11" element={<Navigate to="/admin/financeiro/fechamento" replace />} />
              <Route path="/admin/entidades" element={adminGuard(<AdminEntidadesPage />, ["operator", "admin", "super_admin"])} />
            <Route path="/admin/entidades/:id" element={adminGuard(<AdminEntidadeDetailPage />, ["operator", "admin", "super_admin"])} />
              <Route path="/admin/associacoes" element={<Navigate to="/admin/entidades" replace />} />
              <Route path="/admin/estabelecimentos" element={adminGuard(<AdminEstabelecimentosPage />, ["operator", "admin", "super_admin"])} />
              <Route path="/admin/estabelecimentos/:id" element={adminGuard(<AdminEstabelecimentoDetailPage />, ["operator", "admin", "super_admin"])} />
              <Route path="/admin/feedbacks" element={adminGuard(<AdminFeedbacksPage />, ["operator", "admin", "super_admin"])} />
              <Route path="/admin/preco" element={<Navigate to="/admin/mototaxistas/preco-dinamico" replace />} />
              <Route path="/admin/arbitragem" element={<Navigate to="/admin/disputes" replace />} />
              <Route path="/admin/conteudo" element={<Navigate to="/admin/mensageria" replace />} />
              <Route path="/admin/coco" element={adminGuard(<AdminCocoPage />, ["cocoecia", "cocoecia-dirigentes", "admin", "super_admin", "superadmin"])} />
              <Route path="/admin/coco/mapa-operacional" element={adminGuard(<AdminCocoMapa />, ["cocoecia-colaborador", "cocoecia", "cocoecia-dirigentes", "operator", "admin", "super_admin", "superadmin"])} />
              <Route path="/admin/coco/agenda" element={adminGuard(<AdminCocoAgenda />, ["cocoecia-colaborador", "cocoecia", "cocoecia-dirigentes", "operator", "admin", "super_admin", "superadmin"])} />
              <Route path="/admin/coco/manuais" element={adminGuard(<AdminCocoManuais />, ["cocoecia-colaborador", "cocoecia", "cocoecia-dirigentes", "operator", "admin", "super_admin", "superadmin"])} />
              <Route path="/admin/coco/materiais-coletas" element={adminGuard(<AdminCocoMateriaisColetasPage />, ["cocoecia-colaborador", "cocoecia", "cocoecia-dirigentes", "operator", "admin", "super_admin", "superadmin"])} />
              <Route path="/admin/coco/captacao" element={adminGuard(<AdminCocoCaptacao />, ["cocoecia", "cocoecia-dirigentes", "admin", "super_admin", "superadmin"])} />
              <Route path="/admin/coco/frota" element={adminGuard(<AdminCocoFrota />, ["cocoecia-colaborador", "cocoecia", "cocoecia-dirigentes", "operator", "admin", "super_admin", "superadmin"])} />
              <Route path="/admin/coco/prestadores" element={<Navigate to="/admin/coco/colaboradores" replace />} />
              <Route path="/admin/coco/colaboradores" element={adminGuard(<AdminCocoColaboradores />, ["cocoecia-colaborador", "cocoecia", "cocoecia-dirigentes", "operator", "admin", "super_admin", "superadmin"])} />
              <Route path="/admin/coco/config" element={adminGuard(<AdminCocoSettings />, ["cocoecia", "cocoecia-dirigentes", "admin", "super_admin", "superadmin"])} />
              <Route path="/admin/diaristas" element={<Navigate to="/admin/diaristas/dashboard" replace />} />
              <Route path="/admin/diaristas/dashboard" element={adminGuard(<AdminDiaristasDashboardPage />, ["operator", "admin", "super_admin", "superadmin", "associacao", "associacao_lider"], undefined, "diarista")} />
              <Route path="/admin/diaristas/materiais" element={adminGuard(<AdminDiaristasMateriaisPage />, ["operator", "admin", "super_admin", "superadmin"])} />
              <Route path="/admin/diaristas/associacao" element={adminGuard(<AdminDiaristasAssociacaoPage />, ["operator", "admin", "super_admin", "superadmin", "associacao", "associacao_lider"], undefined, "diarista")} />
              <Route path="/admin/diaristas/colaboradores" element={adminGuard(<AssociationCollaboratorsPanel categoria="diaristas" title="Equipe — Associação de Diaristas" />, ["operator", "admin", "super_admin", "superadmin", "associacao", "associacao_lider"], undefined, "diarista")} />
              <Route path="/admin/mototaxistas" element={<Navigate to="/admin/mototaxistas/dashboard" replace />} />
              <Route path="/admin/mototaxistas/dashboard" element={adminGuard(<AdminMototaxistasDashboardPage />, ["operator", "admin", "super_admin", "superadmin", "associacao", "associacao_lider"], undefined, "mototaxi")} />
              <Route path="/admin/mototaxistas/preco-dinamico" element={adminGuard(<AdminPrecoPage />, ["admin", "super_admin", "superadmin"])} />
              <Route path="/admin/mototaxistas/associacao" element={adminGuard(<AdminMototaxiAssociacaoPage />, ["operator", "admin", "super_admin", "superadmin", "associacao", "associacao_lider"], undefined, "mototaxi")} />
              <Route path="/admin/mototaxistas/colaboradores" element={adminGuard(<AssociationCollaboratorsPanel categoria="mototaxi" title="Equipe — Associação de Mototaxistas" />, ["operator", "admin", "super_admin", "superadmin", "associacao", "associacao_lider"], undefined, "mototaxi")} />
              <Route path="/admin/carros" element={adminGuard(<AdminCarrosDashboardPage />, ["operator", "admin", "super_admin", "superadmin", "associacao", "associacao_lider"], undefined, "carro")} />
              <Route path="/admin/carros/dashboard" element={<Navigate to="/admin/carros" replace />} />
              <Route path="/admin/carros/preco-dinamico" element={adminGuard(<AdminCarrosPrecoPage />, ["admin", "super_admin", "superadmin"])} />
              <Route path="/admin/carros/associacao" element={adminGuard(<AdminCarrosAssociacaoPage />, ["operator", "admin", "super_admin", "superadmin", "associacao", "associacao_lider"], undefined, "carro")} />
              <Route path="/admin/carros/colaboradores" element={adminGuard(<AssociationCollaboratorsPanel categoria="carros" title="Equipe — Associação de Carros" />, ["operator", "admin", "super_admin", "superadmin", "associacao", "associacao_lider"], undefined, "carro")} />
              <Route path="/admin/ambulantes" element={<Navigate to="/admin/ambulantes/dashboard" replace />} />
              <Route path="/admin/ambulantes/dashboard" element={adminGuard(<AdminAmbulantesDashboardPage />, ["operator", "admin", "super_admin", "superadmin", "associacao", "associacao_lider"], undefined, "ambulante")} />
              <Route path="/admin/ambulantes/produtos" element={adminGuard(<AdminAmbulantesProdutosPage />, ["operator", "admin", "super_admin", "superadmin", "associacao", "associacao_lider"], undefined, "ambulante")} />
              <Route path="/admin/ambulantes/produtos/:categoriaSlug" element={adminGuard(<AdminAmbulantesProdutosPage />, ["operator", "admin", "super_admin", "superadmin", "associacao", "associacao_lider"], undefined, "ambulante")} />
              <Route path="/admin/ambulantes/cardapios" element={adminGuard(<AdminAmbulantesProdutosPage />, ["operator", "admin", "super_admin", "superadmin", "associacao", "associacao_lider"], undefined, "ambulante")} />
              <Route path="/admin/ambulantes/associacao" element={adminGuard(<AdminAmbulantesAssociacaoPage />, ["operator", "admin", "super_admin", "superadmin", "associacao", "associacao_lider"], undefined, "ambulante")} />
              <Route path="/admin/ambulantes/colaboradores" element={adminGuard(<AssociationCollaboratorsPanel categoria="ambulantes" title="Equipe — Associação de Ambulantes" />, ["operator", "admin", "super_admin", "superadmin", "associacao", "associacao_lider"], undefined, "ambulante")} />
              <Route path="/admin/adegas" element={<Navigate to="/admin/adegas/dashboard" replace />} />
              <Route path="/admin/adegas/dashboard" element={adminGuard(<AdminAdegasDashboardPage />, ["operator", "admin", "super_admin", "superadmin", "associacao", "associacao_lider"], undefined, "adegas")} />
              <Route path="/admin/adegas/produtos" element={adminGuard(<AdminAdegasProdutosPage />, ["operator", "admin", "super_admin", "superadmin", "associacao", "associacao_lider"], undefined, "adegas")} />
              <Route path="/admin/adegas/colaboradores" element={adminGuard(<AdminAdegasEquipePage />, ["operator", "admin", "super_admin", "superadmin", "associacao", "associacao_lider"], undefined, "adegas")} />
              <Route path="/admin/pizzas" element={<Navigate to="/admin/pizzas/dashboard" replace />} />
              <Route path="/admin/pizzas/dashboard" element={adminGuard(<AdminPizzasDashboardPage />, ["operator", "admin", "super_admin", "superadmin", "associacao", "associacao_lider"], undefined, "pizzas")} />
              <Route path="/admin/pizzas/produtos" element={adminGuard(<AdminPizzasProdutosPage />, ["operator", "admin", "super_admin", "superadmin", "associacao", "associacao_lider"], undefined, "pizzas")} />
              <Route path="/admin/pizzas/colaboradores" element={adminGuard(<AdminPizzasEquipePage />, ["operator", "admin", "super_admin", "superadmin", "associacao", "associacao_lider"], undefined, "pizzas")} />
              <Route path="/admin/arte-cultura" element={<Navigate to="/admin/arte-cultura/dashboard" replace />} />
              <Route path="/admin/arte-cultura/dashboard" element={adminGuard(<AdminVerticalScaffoldDashboardPage categoria="arte_cultura" title="Arte & Cultura" subtitle="Agenda cultural aberta de Ubatuba · Zero intermediação financeira UBT (apoio 100% direto fora da plataforma)." providerTable="arte_cultura_organizacoes" collaboratorsPath="/admin/arte-cultura/colaboradores" isLiveInApp isSocialNonProfit />, ["operator", "admin", "super_admin", "superadmin", "associacao", "associacao_lider"], undefined, "arte_cultura")} />
              <Route path="/admin/arte-cultura/colaboradores" element={adminGuard(<AssociationCollaboratorsPanel categoria="arte_cultura" title="Equipe — Arte & Cultura" />, ["operator", "admin", "super_admin", "superadmin", "associacao", "associacao_lider"], undefined, "arte_cultura")} />
              <Route path="/admin/barcos" element={adminGuard(<AdminBarcosDashboardPage />, ["operator", "admin", "super_admin", "superadmin"])} />
              <Route path="/admin/barcos/dashboard" element={<Navigate to="/admin/barcos" replace />} />
              <Route path="/admin/barcos/embarcacoes" element={adminGuard(<AdminBarcosEmbarcacoesPage />, ["operator", "admin", "super_admin", "superadmin"])} />
              <Route path="/admin/barcos/roteiros" element={adminGuard(<AdminBarcosRoteirosPage />, ["operator", "admin", "super_admin", "superadmin"])} />
              <Route path="/admin/barcos/reservas" element={adminGuard(<AdminBarcosReservasPage />, ["operator", "admin", "super_admin", "superadmin"])} />
              <Route path="/admin/barcos/mapa-operacional" element={adminGuard(<AdminBarcosMapaPage />, ["operator", "admin", "super_admin", "superadmin"])} />
              <Route path="/admin/pets" element={<Navigate to="/admin/pets/dashboard" replace />} />
              <Route path="/admin/pets/dashboard" element={adminGuard(<AdminPetsDashboardPage />, ["operator", "admin", "super_admin", "superadmin", "associacao", "associacao_lider"], undefined, "pets")} />
              <Route path="/admin/pets/estabelecimentos" element={adminGuard(<AdminPetsEstabelecimentosPage />, ["operator", "admin", "super_admin", "superadmin", "associacao", "associacao_lider"], undefined, "pets")} />
              <Route path="/admin/pets/profissionais" element={adminGuard(<AdminPetsProfissionaisPage />, ["operator", "admin", "super_admin", "superadmin", "associacao", "associacao_lider"], undefined, "pets")} />
              <Route path="/admin/pets/kyc" element={adminGuard(<AdminPetsKycPage />, ["operator", "admin", "super_admin", "superadmin"], undefined, "pets")} />
              <Route path="/admin/pets/operacoes" element={adminGuard(<AdminPetsOperacoesPage />, ["operator", "admin", "super_admin", "superadmin", "associacao", "associacao_lider"], undefined, "pets")} />
              <Route path="/admin/pets/comunidade" element={adminGuard(<AdminPetsComunidadePage />, ["operator", "admin", "super_admin", "superadmin", "moderador"], undefined, "pets")} />
              <Route path="/admin/pets/colaboradores" element={adminGuard(<AssociationCollaboratorsPanel categoria="pets" title="Equipe — Pets" />, ["operator", "admin", "super_admin", "superadmin", "associacao", "associacao_lider"], undefined, "pets")} />
              <Route path="/admin/casa-reparos" element={<Navigate to="/admin/casa-reparos/dashboard" replace />} />
              <Route path="/admin/casa-reparos/dashboard" element={adminGuard(<AdminVerticalScaffoldDashboardPage categoria="casa_reparos" title="Casa & Reparos" subtitle="Estrutura operacional e gestão de prestadores da vertical Casa & Reparos em Ubatuba." providerTable="prestador_casa_reparos" collaboratorsPath="/admin/casa-reparos/colaboradores" />, ["operator", "admin", "super_admin", "superadmin", "associacao", "associacao_lider"], undefined, "casa_reparos")} />
              <Route path="/admin/casa-reparos/colaboradores" element={adminGuard(<AssociationCollaboratorsPanel categoria="casa_reparos" title="Equipe — Casa & Reparos" />, ["operator", "admin", "super_admin", "superadmin", "associacao", "associacao_lider"], undefined, "casa_reparos")} />
              <Route path="/admin/esportes-bem-estar" element={<Navigate to="/admin/esportes-bem-estar/dashboard" replace />} />
              <Route path="/admin/esportes-bem-estar/dashboard" element={adminGuard(<AdminVerticalScaffoldDashboardPage categoria="esportes_bem_estar" title="Esportes & Bem-estar" subtitle="Estrutura operacional e gestão de prestadores da vertical Esportes & Bem-estar em Ubatuba." providerTable="prestador_esportes_bem_estar" collaboratorsPath="/admin/esportes-bem-estar/colaboradores" />, ["operator", "admin", "super_admin", "superadmin", "associacao", "associacao_lider"], undefined, "esportes_bem_estar")} />
              <Route path="/admin/esportes-bem-estar/colaboradores" element={adminGuard(<AssociationCollaboratorsPanel categoria="esportes_bem_estar" title="Equipe — Esportes & Bem-estar" />, ["operator", "admin", "super_admin", "superadmin", "associacao", "associacao_lider"], undefined, "esportes_bem_estar")} />
              <Route path="/admin/associacao/dashboard" element={<LegacyAssociacaoRedirect />} />
              <Route path="/admin/mensageria" element={adminGuard(<AdminMensageriaPage />, ["marketing", "admin", "super_admin", "superadmin"])} />
              <Route path="/app/admin/aprovacoes" element={<Navigate to="/admin/kyc-pendentes" replace />} />
              <Route path="/app/admin/wiki" element={adminGuard(<AdminWikiPage />, ["operator", "operations_manager", "financeiro", "moderador", "admin", "super_admin", "kyc", "auditoria", "analytics"])} />
              <Route path="/app/admin/documentos" element={adminGuard(<AdminDocumentosPage />, ["admin", "super_admin"])} />
              {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
              <Route path="/:slug" element={<VanitySlugRedirectPage />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
            <GlobalBottomNav />
            <GlobalFeedbackTrigger />
            <HmlPersonaSwitcherHost />
            <ProviderOrderAlertOverlay />
          </AmbulantePedidoProvider>
        </RideProvider>
        </VerticalFlagsProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
