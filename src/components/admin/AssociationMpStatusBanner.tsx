/**
 * Compatibilidade retroativa: a partir da Fase 2 (v1.15.1), Associações recebem os 0,5%
 * no fechamento do dia 15 via Chave Pix oficial (`associations.chave_pix`), sem exigir OAuth Mercado Pago.
 */
export {
  AssociationPixStatusBanner as AssociationMpStatusBanner,
  AssociationPixStatusBanner,
  type AssociationPixStatusBannerProps as AssociationMpStatusBannerProps,
  type AssociationPixStatusBannerProps,
  type AssociationPixStatus,
} from "@/components/admin/AssociationPixStatusBanner";

export { default } from "@/components/admin/AssociationPixStatusBanner";
