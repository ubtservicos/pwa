export interface Database {
  public: {
    Tables: {
      usuarios: {
        Row: {
          id: string;
          nome: string | null;
          role: string | null;
          cpf: string | null;
          telefone: string | null;
          chave_pix: string | null;
          padrinho_id: string | null;
          status: string | null;
          created_at: string | null;
          bairro_moradia: string | null;
          bairro_trabalho: string | null;
          praias_frequenta: string[] | null;
          praias_atende: string[] | null;
          cnpj: string | null;
          referral_code: string | null;
          referral_link_enabled?: boolean | null;
        };
        Insert: {
          id: string;
          nome?: string | null;
          role?: string | null;
          cpf?: string | null;
          telefone?: string | null;
          chave_pix?: string | null;
          padrinho_id?: string | null;
          status?: string | null;
          created_at?: string | null;
          bairro_moradia?: string | null;
          bairro_trabalho?: string | null;
          praias_frequenta?: string[] | null;
          praias_atende?: string[] | null;
          cnpj?: string | null;
          referral_code?: string | null;
          referral_link_enabled?: boolean | null;
        };
        Update: {
          id?: string;
          nome?: string | null;
          role?: string | null;
          cpf?: string | null;
          telefone?: string | null;
          chave_pix?: string | null;
          padrinho_id?: string | null;
          status?: string | null;
          created_at?: string | null;
          bairro_moradia?: string | null;
          bairro_trabalho?: string | null;
          praias_frequenta?: string[] | null;
          praias_atende?: string[] | null;
          cnpj?: string | null;
          referral_code?: string | null;
          referral_link_enabled?: boolean | null;
        };
      };
      user_consents: {
        Row: {
          id: string;
          user_id: string;
          document_type: string;
          document_version: string;
          accepted: boolean;
          ip_address: string | null;
          user_agent: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          document_type: string;
          document_version: string;
          accepted?: boolean;
          ip_address?: string | null;
          user_agent?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          document_type?: string;
          document_version?: string;
          accepted?: boolean;
          ip_address?: string | null;
          user_agent?: string | null;
          created_at?: string;
        };
      };
      associacao_documentos: {
        Row: {
          id: string;
          associacao_id: string;
          tipo_documento: string;
          status: 'pendente' | 'aprovado' | 'vencido' | 'rejeitado';
          data_validade: string | null;
          url_arquivo: string | null;
          justificativa_rejeicao: string | null;
        };
        Insert: {
          id?: string;
          associacao_id: string;
          tipo_documento: string;
          status?: 'pendente' | 'aprovado' | 'vencido' | 'rejeitado';
          data_validade?: string | null;
          url_arquivo?: string | null;
          justificativa_rejeicao?: string | null;
        };
        Update: {
          id?: string;
          associacao_id?: string;
          tipo_documento?: string;
          status?: 'pendente' | 'aprovado' | 'vencido' | 'rejeitado';
          data_validade?: string | null;
          url_arquivo?: string | null;
          justificativa_rejeicao?: string | null;
        };
      };
      mototaxi_mensagens: {
        Row: {
          id: string;
          corrida_id: string;
          sender_id: string;
          sender_role: "tomador" | "prestador";
          message_text: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          corrida_id: string;
          sender_id?: string;
          sender_role: "tomador" | "prestador";
          message_text: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          corrida_id?: string;
          sender_id?: string;
          sender_role?: "tomador" | "prestador";
          message_text?: string;
          created_at?: string;
        };
      };
    };
  };
}

export type RealUserRole = "tomador" | "prestador" | "admin" | "cocoecia" | "cocoecia-colaborador" | "cocoecia-dirigentes" | "associacao";

export interface RealUser {
  uid: string;
  name: string;
  email?: string;
  role: RealUserRole;
  plate?: string;
  modalidade?: "carona_entrega" | "so_entrega" | "so_carona";
  cpf?: string;
  sexo?: "masculino" | "feminino" | string;
  genero?: "feminino" | "masculino" | "outro" | "nao_informado" | null;
  kycStatus?: string;
  motoAtenderSomenteMulheres?: boolean;
  carroKycStatus?: "approved" | "pending" | "none" | "rejected" | string;
  carroAtenderSomenteMulheres?: boolean;
  carroPlate?: string | null;
  carroModalidade?: "carona_entrega" | "so_entrega" | "so_carona" | null;
  carroActive?: boolean;
  ambulanteKycStatus?: "approved" | "pending" | "none" | "rejected" | string;
  ambulanteDeliveryFee?: number;
  ambulanteActive?: boolean;
  diaristaKycStatus?: "approved" | "pending" | "none" | "rejected" | string;
  diaristaActive?: boolean;
  status?: string;
  mototaxiActive?: boolean;
  referralCode?: string | null;
  referralLinkEnabled?: boolean;
  isLoading?: boolean;
}

export interface CartItem {
  prodId: string;
  nome: string;
  emoji: string;
  qty: number;
  precoUnit: number;
  subtotal: number;
  maxStock?: number;
}

export type AmbulantePedidoStatus =
  | "idle" | "cart" | "pending" | "confirmed"
  | "preparing" | "ready" | "completed" | "rating";

export interface AmbulantePedidoState {
  sessionId: string | null;
  pedidoId: string | null;
  status: AmbulantePedidoStatus;
  modalidade: "delivery" | "local_fixo" | null;
  itens: CartItem[];
  total: number;
  prestadorInfo: { nome: string; emoji: string; rating: number } | null;
  paymentMethod: "pix" | "card" | null;
  tomadorAddress: string | null;
}

export type RideStatus =
  | "idle"
  | "searching"
  | "accepted"
  | "arriving"
  | "in_progress"
  | "completed"
  | "rating";

export type RideType = "carona" | "entrega";

export interface LatLngAddr {
  lat: number;
  lng: number;
  address: string;
}

export interface PrestadorInfo {
  id: string;
  name: string;
  photo: string;
  plate: string;
  rating: number;
}

export interface RideMessage {
  text: string;
  from: "tomador" | "prestador";
  ts: number;
}

export interface RideState {
  status: RideStatus;
  rideId: string | null;
  type: RideType | null;
  origin: LatLngAddr | null;
  destination: LatLngAddr | null;
  estimatedPrice: number;
  finalPrice: number;
  distanceKm: number;
  durationMin: number;
  prestadorInfo: PrestadorInfo | null;
  prestadorLocation: { lat: number; lng: number } | null;
  acceptedAt: number | null;
  paymentMethod: "pix" | "card" | null;
  somenteMulheres?: boolean;
  messages: RideMessage[];
}
