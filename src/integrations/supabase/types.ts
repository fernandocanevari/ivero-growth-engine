export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.1"
  }
  public: {
    Tables: {
      action_plan_generations: {
        Row: {
          acoes_criadas: number
          audit_report_id: string
          brand_id: string | null
          caminho: string | null
          created_at: string
          detalhe: string | null
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          acoes_criadas?: number
          audit_report_id: string
          brand_id?: string | null
          caminho?: string | null
          created_at?: string
          detalhe?: string | null
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          acoes_criadas?: number
          audit_report_id?: string
          brand_id?: string | null
          caminho?: string | null
          created_at?: string
          detalhe?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "action_plan_generations_audit_report_id_fkey"
            columns: ["audit_report_id"]
            isOneToOne: true
            referencedRelation: "audit_reports"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "action_plan_generations_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brand_settings"
            referencedColumns: ["id"]
          },
        ]
      }
      action_plans: {
        Row: {
          audit_report_id: string | null
          brand_id: string | null
          catalog_id: string | null
          categoria: Database["public"]["Enums"]["action_category"]
          completed_at: string | null
          created_at: string
          descricao: string | null
          dificuldade: Database["public"]["Enums"]["action_difficulty"] | null
          geracao: string | null
          id: string
          impacto_estimado: string | null
          objetivo: string | null
          ordem: number | null
          origem: Database["public"]["Enums"]["action_origin"]
          prioridade: Database["public"]["Enums"]["action_priority"]
          status: Database["public"]["Enums"]["action_status"]
          subcategoria:
            | Database["public"]["Enums"]["authority_subcategory"]
            | null
          tempo_estimado: string | null
          titulo: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          audit_report_id?: string | null
          brand_id?: string | null
          catalog_id?: string | null
          categoria: Database["public"]["Enums"]["action_category"]
          completed_at?: string | null
          created_at?: string
          descricao?: string | null
          dificuldade?: Database["public"]["Enums"]["action_difficulty"] | null
          geracao?: string | null
          id?: string
          impacto_estimado?: string | null
          objetivo?: string | null
          ordem?: number | null
          origem?: Database["public"]["Enums"]["action_origin"]
          prioridade?: Database["public"]["Enums"]["action_priority"]
          status?: Database["public"]["Enums"]["action_status"]
          subcategoria?:
            | Database["public"]["Enums"]["authority_subcategory"]
            | null
          tempo_estimado?: string | null
          titulo: string
          updated_at?: string
          user_id: string
        }
        Update: {
          audit_report_id?: string | null
          brand_id?: string | null
          catalog_id?: string | null
          categoria?: Database["public"]["Enums"]["action_category"]
          completed_at?: string | null
          created_at?: string
          descricao?: string | null
          dificuldade?: Database["public"]["Enums"]["action_difficulty"] | null
          geracao?: string | null
          id?: string
          impacto_estimado?: string | null
          objetivo?: string | null
          ordem?: number | null
          origem?: Database["public"]["Enums"]["action_origin"]
          prioridade?: Database["public"]["Enums"]["action_priority"]
          status?: Database["public"]["Enums"]["action_status"]
          subcategoria?:
            | Database["public"]["Enums"]["authority_subcategory"]
            | null
          tempo_estimado?: string | null
          titulo?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "action_plans_audit_report_id_fkey"
            columns: ["audit_report_id"]
            isOneToOne: false
            referencedRelation: "audit_reports"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "action_plans_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brand_settings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "action_plans_catalog_id_fkey"
            columns: ["catalog_id"]
            isOneToOne: false
            referencedRelation: "autoridade_externa_catalog"
            referencedColumns: ["id"]
          },
        ]
      }
      agency_brands: {
        Row: {
          added_at: string
          agency_user_id: string
          brand_id: string
          created_at: string
          id: string
          plano: string | null
          plano_agendado: string | null
          plano_agendado_em: string | null
          plano_pretendido: string | null
          removed_at: string | null
          saida_agendada_em: string | null
          status: string
          updated_at: string
          upgrade_pendente_diferenca: number | null
          upgrade_pendente_em: string | null
          upgrade_pendente_invoice_url: string | null
          upgrade_pendente_payment_id: string | null
          upgrade_pendente_plano: string | null
          upgrade_ultimo_payment_id: string | null
        }
        ComputedFields: never
        Insert: {
          added_at?: string
          agency_user_id: string
          brand_id: string
          created_at?: string
          id?: string
          plano?: string | null
          plano_agendado?: string | null
          plano_agendado_em?: string | null
          plano_pretendido?: string | null
          removed_at?: string | null
          saida_agendada_em?: string | null
          status?: string
          updated_at?: string
          upgrade_pendente_diferenca?: number | null
          upgrade_pendente_em?: string | null
          upgrade_pendente_invoice_url?: string | null
          upgrade_pendente_payment_id?: string | null
          upgrade_pendente_plano?: string | null
          upgrade_ultimo_payment_id?: string | null
        }
        Update: {
          added_at?: string
          agency_user_id?: string
          brand_id?: string
          created_at?: string
          id?: string
          plano?: string | null
          plano_agendado?: string | null
          plano_agendado_em?: string | null
          plano_pretendido?: string | null
          removed_at?: string | null
          saida_agendada_em?: string | null
          status?: string
          updated_at?: string
          upgrade_pendente_diferenca?: number | null
          upgrade_pendente_em?: string | null
          upgrade_pendente_invoice_url?: string | null
          upgrade_pendente_payment_id?: string | null
          upgrade_pendente_plano?: string | null
          upgrade_ultimo_payment_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "agency_brands_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brand_settings"
            referencedColumns: ["id"]
          },
        ]
      }
      analysis_history: {
        Row: {
          authority_score: number
          brand_id: string | null
          clarity_score: number
          conversion_score: number
          created_at: string
          experience_score: number
          id: string
          keyword_cloud: NonNullable<Json>
          method: string | null
          models_ok: NonNullable<Json>
          overall_score: number
          perception_snapshot: NonNullable<Json>
          positioning_score: number
          source: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          authority_score?: number
          brand_id?: string | null
          clarity_score?: number
          conversion_score?: number
          created_at?: string
          experience_score?: number
          id?: string
          keyword_cloud?: NonNullable<Json>
          method?: string | null
          models_ok?: NonNullable<Json>
          overall_score?: number
          perception_snapshot?: NonNullable<Json>
          positioning_score?: number
          source?: string
          user_id: string
        }
        Update: {
          authority_score?: number
          brand_id?: string | null
          clarity_score?: number
          conversion_score?: number
          created_at?: string
          experience_score?: number
          id?: string
          keyword_cloud?: NonNullable<Json>
          method?: string | null
          models_ok?: NonNullable<Json>
          overall_score?: number
          perception_snapshot?: NonNullable<Json>
          positioning_score?: number
          source?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "analysis_history_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brand_settings"
            referencedColumns: ["id"]
          },
        ]
      }
      anonymous_diagnostic_config: {
        Row: {
          daily_limit: number
          id: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          daily_limit?: number
          id?: boolean
          updated_at?: string
        }
        Update: {
          daily_limit?: number
          id?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      anonymous_diagnostic_reservations: {
        Row: {
          completed: boolean
          created_at: string
          diagnostic_day: string
          expires_at: string
          id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          completed?: boolean
          created_at?: string
          diagnostic_day: string
          expires_at?: string
          id?: string
          updated_at?: string
        }
        Update: {
          completed?: boolean
          created_at?: string
          diagnostic_day?: string
          expires_at?: string
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      assinaturas: {
        Row: {
          asaas_checkout_created_at: string | null
          asaas_checkout_id: string | null
          asaas_customer_id: string | null
          asaas_subscription_id: string | null
          asaas_subscription_id_anterior: string | null
          carencia_ate: string | null
          checkout_context: Json | null
          ciclo_contratado: string
          ciclo_pretendido: string | null
          ciclos_no_upgrade: number | null
          ciclos_pagos: number
          compromisso_inicio: string | null
          compromisso_meses: number
          counted_payment_ids: string[]
          created_at: string
          data_inicio: string
          data_vencimento: string | null
          desconto_acumulado: number | null
          desconto_volume_pct: number | null
          id: string
          multa_pendente_ciclos: number | null
          multa_pendente_em: string | null
          multa_pendente_invoice_url: string | null
          multa_pendente_payment_id: string | null
          multa_pendente_valor: number | null
          multa_ultimo_payment_id: string | null
          plano: string
          plano_pretendido: string | null
          status: string
          trial_ends_at: string | null
          updated_at: string
          upgrade_pendente_ciclo: string | null
          upgrade_pendente_diferenca: number | null
          upgrade_pendente_em: string | null
          upgrade_pendente_invoice_url: string | null
          upgrade_pendente_payment_id: string | null
          upgrade_pendente_plano: string | null
          upgrade_pendente_valor_novo: number | null
          upgrade_ultimo_payment_id: string | null
          user_id: string
          valor_consolidado: number | null
        }
        ComputedFields: never
        Insert: {
          asaas_checkout_created_at?: string | null
          asaas_checkout_id?: string | null
          asaas_customer_id?: string | null
          asaas_subscription_id?: string | null
          asaas_subscription_id_anterior?: string | null
          carencia_ate?: string | null
          checkout_context?: Json | null
          ciclo_contratado: string
          ciclo_pretendido?: string | null
          ciclos_no_upgrade?: number | null
          ciclos_pagos?: number
          compromisso_inicio?: string | null
          compromisso_meses?: number
          counted_payment_ids?: string[]
          created_at?: string
          data_inicio?: string
          data_vencimento?: string | null
          desconto_acumulado?: number | null
          desconto_volume_pct?: number | null
          id?: string
          multa_pendente_ciclos?: number | null
          multa_pendente_em?: string | null
          multa_pendente_invoice_url?: string | null
          multa_pendente_payment_id?: string | null
          multa_pendente_valor?: number | null
          multa_ultimo_payment_id?: string | null
          plano: string
          plano_pretendido?: string | null
          status?: string
          trial_ends_at?: string | null
          updated_at?: string
          upgrade_pendente_ciclo?: string | null
          upgrade_pendente_diferenca?: number | null
          upgrade_pendente_em?: string | null
          upgrade_pendente_invoice_url?: string | null
          upgrade_pendente_payment_id?: string | null
          upgrade_pendente_plano?: string | null
          upgrade_pendente_valor_novo?: number | null
          upgrade_ultimo_payment_id?: string | null
          user_id: string
          valor_consolidado?: number | null
        }
        Update: {
          asaas_checkout_created_at?: string | null
          asaas_checkout_id?: string | null
          asaas_customer_id?: string | null
          asaas_subscription_id?: string | null
          asaas_subscription_id_anterior?: string | null
          carencia_ate?: string | null
          checkout_context?: Json | null
          ciclo_contratado?: string
          ciclo_pretendido?: string | null
          ciclos_no_upgrade?: number | null
          ciclos_pagos?: number
          compromisso_inicio?: string | null
          compromisso_meses?: number
          counted_payment_ids?: string[]
          created_at?: string
          data_inicio?: string
          data_vencimento?: string | null
          desconto_acumulado?: number | null
          desconto_volume_pct?: number | null
          id?: string
          multa_pendente_ciclos?: number | null
          multa_pendente_em?: string | null
          multa_pendente_invoice_url?: string | null
          multa_pendente_payment_id?: string | null
          multa_pendente_valor?: number | null
          multa_ultimo_payment_id?: string | null
          plano?: string
          plano_pretendido?: string | null
          status?: string
          trial_ends_at?: string | null
          updated_at?: string
          upgrade_pendente_ciclo?: string | null
          upgrade_pendente_diferenca?: number | null
          upgrade_pendente_em?: string | null
          upgrade_pendente_invoice_url?: string | null
          upgrade_pendente_payment_id?: string | null
          upgrade_pendente_plano?: string | null
          upgrade_pendente_valor_novo?: number | null
          upgrade_ultimo_payment_id?: string | null
          user_id?: string
          valor_consolidado?: number | null
        }
        Relationships: []
      }
      audit_reports: {
        Row: {
          ai_engines: NonNullable<Json>
          brand_id: string | null
          created_at: string
          id: string
          keyword_cloud: NonNullable<Json>
          method: string | null
          overall_score: number
          pillar_details: NonNullable<Json>
          radar_data: NonNullable<Json>
          site_read: Json | null
          site_url: string
          source: string
          status_label: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          ai_engines?: NonNullable<Json>
          brand_id?: string | null
          created_at?: string
          id?: string
          keyword_cloud?: NonNullable<Json>
          method?: string | null
          overall_score?: number
          pillar_details?: NonNullable<Json>
          radar_data?: NonNullable<Json>
          site_read?: Json | null
          site_url?: string
          source?: string
          status_label?: string
          user_id: string
        }
        Update: {
          ai_engines?: NonNullable<Json>
          brand_id?: string | null
          created_at?: string
          id?: string
          keyword_cloud?: NonNullable<Json>
          method?: string | null
          overall_score?: number
          pillar_details?: NonNullable<Json>
          radar_data?: NonNullable<Json>
          site_read?: Json | null
          site_url?: string
          source?: string
          status_label?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "audit_reports_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brand_settings"
            referencedColumns: ["id"]
          },
        ]
      }
      autoridade_externa_catalog: {
        Row: {
          ativo: boolean
          created_at: string
          descricao: string
          dificuldade: Database["public"]["Enums"]["action_difficulty"]
          icon: string | null
          id: string
          impacto_estimado: string | null
          objetivo: string | null
          ordem: number
          prioridade: Database["public"]["Enums"]["action_priority"]
          subcategoria: Database["public"]["Enums"]["authority_subcategory"]
          tempo_estimado: string | null
          titulo: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          created_at?: string
          descricao: string
          dificuldade?: Database["public"]["Enums"]["action_difficulty"]
          icon?: string | null
          id?: string
          impacto_estimado?: string | null
          objetivo?: string | null
          ordem?: number
          prioridade?: Database["public"]["Enums"]["action_priority"]
          subcategoria: Database["public"]["Enums"]["authority_subcategory"]
          tempo_estimado?: string | null
          titulo: string
          updated_at?: string
        }
        Update: {
          ativo?: boolean
          created_at?: string
          descricao?: string
          dificuldade?: Database["public"]["Enums"]["action_difficulty"]
          icon?: string | null
          id?: string
          impacto_estimado?: string | null
          objetivo?: string | null
          ordem?: number
          prioridade?: Database["public"]["Enums"]["action_priority"]
          subcategoria?: Database["public"]["Enums"]["authority_subcategory"]
          tempo_estimado?: string | null
          titulo?: string
          updated_at?: string
        }
        Relationships: []
      }
      brand_settings: {
        Row: {
          brand_name: string
          contact_email: string
          contact_name: string
          contact_phone: string
          coverage_city: string | null
          coverage_region: string | null
          coverage_state: string | null
          coverage_type: string
          created_at: string
          description: string | null
          id: string
          logo_url: string
          objetivos: string[]
          onboarding_completed_at: string | null
          sector: string
          updated_at: string
          user_id: string | null
          website: string
        }
        ComputedFields: never
        Insert: {
          brand_name?: string
          contact_email?: string
          contact_name?: string
          contact_phone?: string
          coverage_city?: string | null
          coverage_region?: string | null
          coverage_state?: string | null
          coverage_type?: string
          created_at?: string
          description?: string | null
          id?: string
          logo_url?: string
          objetivos?: string[]
          onboarding_completed_at?: string | null
          sector?: string
          updated_at?: string
          user_id?: string | null
          website?: string
        }
        Update: {
          brand_name?: string
          contact_email?: string
          contact_name?: string
          contact_phone?: string
          coverage_city?: string | null
          coverage_region?: string | null
          coverage_state?: string | null
          coverage_type?: string
          created_at?: string
          description?: string | null
          id?: string
          logo_url?: string
          objetivos?: string[]
          onboarding_completed_at?: string | null
          sector?: string
          updated_at?: string
          user_id?: string | null
          website?: string
        }
        Relationships: []
      }
      campaigns: {
        Row: {
          created_at: string
          end_date: string | null
          id: string
          keywords: string
          mentions: number
          name: string
          objective: string
          score: number
          start_date: string | null
          status: string
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          end_date?: string | null
          id?: string
          keywords?: string
          mentions?: number
          name: string
          objective?: string
          score?: number
          start_date?: string | null
          status?: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          end_date?: string | null
          id?: string
          keywords?: string
          mentions?: number
          name?: string
          objective?: string
          score?: number
          start_date?: string | null
          status?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: []
      }
      checkout_creation_locks: {
        Row: {
          expires_at: string
          token: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          expires_at: string
          token: string
          user_id: string
        }
        Update: {
          expires_at?: string
          token?: string
          user_id?: string
        }
        Relationships: []
      }
      client_onboarding: {
        Row: {
          completed: boolean
          created_at: string
          detail_1: string
          detail_2: string
          detail_3: string
          id: string
          question_1: string
          question_2: string
          question_3: string
          skipped_at: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          completed?: boolean
          created_at?: string
          detail_1?: string
          detail_2?: string
          detail_3?: string
          id?: string
          question_1?: string
          question_2?: string
          question_3?: string
          skipped_at?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          completed?: boolean
          created_at?: string
          detail_1?: string
          detail_2?: string
          detail_3?: string
          id?: string
          question_1?: string
          question_2?: string
          question_3?: string
          skipped_at?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      collection_answer_analysis: {
        Row: {
          analysis_version: number
          analyzed_at: string
          answer_id: string
          brand_id: string
          brand_in_text: boolean | null
          cited_in_text: boolean
          domain_in_sources: boolean | null
          domain_in_text: boolean | null
          id: string
          matched_terms: NonNullable<Json>
          reading_id: string
          used_as_source: boolean
          user_id: string
        }
        ComputedFields: never
        Insert: {
          analysis_version: number
          analyzed_at?: string
          answer_id: string
          brand_id: string
          brand_in_text?: boolean | null
          cited_in_text: boolean
          domain_in_sources?: boolean | null
          domain_in_text?: boolean | null
          id?: string
          matched_terms?: NonNullable<Json>
          reading_id: string
          used_as_source: boolean
          user_id: string
        }
        Update: {
          analysis_version?: number
          analyzed_at?: string
          answer_id?: string
          brand_id?: string
          brand_in_text?: boolean | null
          cited_in_text?: boolean
          domain_in_sources?: boolean | null
          domain_in_text?: boolean | null
          id?: string
          matched_terms?: NonNullable<Json>
          reading_id?: string
          used_as_source?: boolean
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "collection_answer_analysis_answer_id_fkey"
            columns: ["answer_id"]
            isOneToOne: false
            referencedRelation: "collection_answer_results"
            referencedColumns: ["answer_id"]
          },
          {
            foreignKeyName: "collection_answer_analysis_answer_id_fkey"
            columns: ["answer_id"]
            isOneToOne: false
            referencedRelation: "collection_answers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "collection_answer_analysis_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brand_settings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "collection_answer_analysis_reading_id_fkey"
            columns: ["reading_id"]
            isOneToOne: false
            referencedRelation: "collection_readings"
            referencedColumns: ["id"]
          },
        ]
      }
      collection_answer_interpretation: {
        Row: {
          answer_id: string
          attempts: number
          brand_id: string
          brand_position: number | null
          brand_quote: string | null
          brand_reference: string | null
          cited_confirmed: boolean | null
          companies: NonNullable<Json>
          cost_usd: number
          discarded_unverified: number
          error_code: string | null
          id: string
          interpretation_version: number
          interpreted_at: string
          model: string | null
          reading_id: string
          status: string
          tone: string | null
          tone_quote: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          answer_id: string
          attempts?: number
          brand_id: string
          brand_position?: number | null
          brand_quote?: string | null
          brand_reference?: string | null
          cited_confirmed?: boolean | null
          companies?: NonNullable<Json>
          cost_usd?: number
          discarded_unverified?: number
          error_code?: string | null
          id?: string
          interpretation_version: number
          interpreted_at?: string
          model?: string | null
          reading_id: string
          status: string
          tone?: string | null
          tone_quote?: string | null
          user_id: string
        }
        Update: {
          answer_id?: string
          attempts?: number
          brand_id?: string
          brand_position?: number | null
          brand_quote?: string | null
          brand_reference?: string | null
          cited_confirmed?: boolean | null
          companies?: NonNullable<Json>
          cost_usd?: number
          discarded_unverified?: number
          error_code?: string | null
          id?: string
          interpretation_version?: number
          interpreted_at?: string
          model?: string | null
          reading_id?: string
          status?: string
          tone?: string | null
          tone_quote?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "collection_answer_interpretation_answer_id_fkey"
            columns: ["answer_id"]
            isOneToOne: false
            referencedRelation: "collection_answer_results"
            referencedColumns: ["answer_id"]
          },
          {
            foreignKeyName: "collection_answer_interpretation_answer_id_fkey"
            columns: ["answer_id"]
            isOneToOne: false
            referencedRelation: "collection_answers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "collection_answer_interpretation_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brand_settings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "collection_answer_interpretation_reading_id_fkey"
            columns: ["reading_id"]
            isOneToOne: false
            referencedRelation: "collection_readings"
            referencedColumns: ["id"]
          },
        ]
      }
      collection_answers: {
        Row: {
          brand_id: string
          custo_usd: number | null
          duracao_ms: number | null
          engine: string
          erro_msg: string | null
          executado_em: string
          id: string
          model_version: string | null
          question_id: string
          reading_id: string
          repetition: number
          resposta_texto: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          brand_id: string
          custo_usd?: number | null
          duracao_ms?: number | null
          engine: string
          erro_msg?: string | null
          executado_em?: string
          id?: string
          model_version?: string | null
          question_id: string
          reading_id: string
          repetition: number
          resposta_texto?: string
          status: string
          user_id: string
        }
        Update: {
          brand_id?: string
          custo_usd?: number | null
          duracao_ms?: number | null
          engine?: string
          erro_msg?: string | null
          executado_em?: string
          id?: string
          model_version?: string | null
          question_id?: string
          reading_id?: string
          repetition?: number
          resposta_texto?: string
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "collection_answers_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brand_settings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "collection_answers_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "collection_questions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "collection_answers_reading_id_fkey"
            columns: ["reading_id"]
            isOneToOne: false
            referencedRelation: "collection_readings"
            referencedColumns: ["id"]
          },
        ]
      }
      collection_citations: {
        Row: {
          answer_id: string
          brand_id: string
          created_at: string
          dominio: string
          engine: string
          id: string
          posicao: number | null
          reading_id: string
          titulo: string | null
          url: string | null
          url_mascarada: boolean
          user_id: string
        }
        ComputedFields: never
        Insert: {
          answer_id: string
          brand_id: string
          created_at?: string
          dominio: string
          engine: string
          id?: string
          posicao?: number | null
          reading_id: string
          titulo?: string | null
          url?: string | null
          url_mascarada?: boolean
          user_id: string
        }
        Update: {
          answer_id?: string
          brand_id?: string
          created_at?: string
          dominio?: string
          engine?: string
          id?: string
          posicao?: number | null
          reading_id?: string
          titulo?: string | null
          url?: string | null
          url_mascarada?: boolean
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "collection_citations_answer_id_fkey"
            columns: ["answer_id"]
            isOneToOne: false
            referencedRelation: "collection_answer_results"
            referencedColumns: ["answer_id"]
          },
          {
            foreignKeyName: "collection_citations_answer_id_fkey"
            columns: ["answer_id"]
            isOneToOne: false
            referencedRelation: "collection_answers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "collection_citations_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brand_settings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "collection_citations_reading_id_fkey"
            columns: ["reading_id"]
            isOneToOne: false
            referencedRelation: "collection_readings"
            referencedColumns: ["id"]
          },
        ]
      }
      collection_interpretation_leases: {
        Row: {
          answer_id: string
          created_at: string
          expires_at: string
          reserved_cost_usd: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          answer_id: string
          created_at?: string
          expires_at: string
          reserved_cost_usd: number
          user_id: string
        }
        Update: {
          answer_id?: string
          created_at?: string
          expires_at?: string
          reserved_cost_usd?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "collection_interpretation_leases_answer_id_fkey"
            columns: ["answer_id"]
            isOneToOne: true
            referencedRelation: "collection_answer_results"
            referencedColumns: ["answer_id"]
          },
          {
            foreignKeyName: "collection_interpretation_leases_answer_id_fkey"
            columns: ["answer_id"]
            isOneToOne: true
            referencedRelation: "collection_answers"
            referencedColumns: ["id"]
          },
        ]
      }
      collection_limits: {
        Row: {
          allowed_engines: string[]
          daily_cost_cap_usd: number | null
          min_days_between_readings: number
          monthly_cost_cap_usd: number | null
          plano: string
          question_lock_days: number
          questions_per_brand: number
          repetitions: number
        }
        ComputedFields: never
        Insert: {
          allowed_engines: string[]
          daily_cost_cap_usd?: number | null
          min_days_between_readings: number
          monthly_cost_cap_usd?: number | null
          plano: string
          question_lock_days: number
          questions_per_brand: number
          repetitions: number
        }
        Update: {
          allowed_engines?: string[]
          daily_cost_cap_usd?: number | null
          min_days_between_readings?: number
          monthly_cost_cap_usd?: number | null
          plano?: string
          question_lock_days?: number
          questions_per_brand?: number
          repetitions?: number
        }
        Relationships: []
      }
      collection_question_suggestions: {
        Row: {
          brand_id: string
          cost_usd: number
          created_at: string
          finished_at: string | null
          id: string
          model: string | null
          questions: string[] | null
          site_origin: string | null
          site_read_at: string | null
          source: string | null
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          brand_id: string
          cost_usd?: number
          created_at?: string
          finished_at?: string | null
          id?: string
          model?: string | null
          questions?: string[] | null
          site_origin?: string | null
          site_read_at?: string | null
          source?: string | null
          status?: string
          user_id: string
        }
        Update: {
          brand_id?: string
          cost_usd?: number
          created_at?: string
          finished_at?: string | null
          id?: string
          model?: string | null
          questions?: string[] | null
          site_origin?: string | null
          site_read_at?: string | null
          source?: string | null
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "collection_question_suggestions_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brand_settings"
            referencedColumns: ["id"]
          },
        ]
      }
      collection_questions: {
        Row: {
          ativo: boolean
          brand_id: string
          confirmed_at: string | null
          created_at: string
          id: string
          locked_until: string | null
          origem: string
          texto: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          brand_id: string
          confirmed_at?: string | null
          created_at?: string
          id?: string
          locked_until?: string | null
          origem: string
          texto: string
          updated_at?: string
          user_id: string
        }
        Update: {
          ativo?: boolean
          brand_id?: string
          confirmed_at?: string | null
          created_at?: string
          id?: string
          locked_until?: string | null
          origem?: string
          texto?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "collection_questions_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brand_settings"
            referencedColumns: ["id"]
          },
        ]
      }
      collection_readings: {
        Row: {
          brand_id: string
          claimed_until: string | null
          cost_usd: number
          created_at: string
          engines: string[]
          error_summary: string | null
          estimated_cost_usd: number
          finished_at: string | null
          id: string
          questions_count: number
          repetitions: number
          reserved_at: string
          started_at: string | null
          status: string
          trigger: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          brand_id: string
          claimed_until?: string | null
          cost_usd?: number
          created_at?: string
          engines: string[]
          error_summary?: string | null
          estimated_cost_usd: number
          finished_at?: string | null
          id?: string
          questions_count: number
          repetitions: number
          reserved_at?: string
          started_at?: string | null
          status?: string
          trigger: string
          user_id: string
        }
        Update: {
          brand_id?: string
          claimed_until?: string | null
          cost_usd?: number
          created_at?: string
          engines?: string[]
          error_summary?: string | null
          estimated_cost_usd?: number
          finished_at?: string | null
          id?: string
          questions_count?: number
          repetitions?: number
          reserved_at?: string
          started_at?: string | null
          status?: string
          trigger?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "collection_readings_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brand_settings"
            referencedColumns: ["id"]
          },
        ]
      }
      collection_suggestion_rules: {
        Row: {
          lease_minutes: number
          max_per_24h: number
          singleton: boolean
        }
        ComputedFields: never
        Insert: {
          lease_minutes: number
          max_per_24h: number
          singleton?: boolean
        }
        Update: {
          lease_minutes?: number
          max_per_24h?: number
          singleton?: boolean
        }
        Relationships: []
      }
      competitors: {
        Row: {
          aprovado_pelo_usuario: boolean
          brand_id: string
          created_at: string
          id: string
          nome: string
          sugerido_por_ia: boolean
          url: string | null
        }
        ComputedFields: never
        Insert: {
          aprovado_pelo_usuario?: boolean
          brand_id: string
          created_at?: string
          id?: string
          nome: string
          sugerido_por_ia?: boolean
          url?: string | null
        }
        Update: {
          aprovado_pelo_usuario?: boolean
          brand_id?: string
          created_at?: string
          id?: string
          nome?: string
          sugerido_por_ia?: boolean
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "competitors_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brand_settings"
            referencedColumns: ["id"]
          },
        ]
      }
      dashboard_onboarding_progress: {
        Row: {
          created_at: string
          id: string
          updated_at: string
          user_id: string
          visited_acoes: boolean
          visited_diagnostico: boolean
          visited_score: boolean
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          updated_at?: string
          user_id: string
          visited_acoes?: boolean
          visited_diagnostico?: boolean
          visited_score?: boolean
        }
        Update: {
          created_at?: string
          id?: string
          updated_at?: string
          user_id?: string
          visited_acoes?: boolean
          visited_diagnostico?: boolean
          visited_score?: boolean
        }
        Relationships: []
      }
      diagnostic_model_test_runs: {
        Row: {
          autoridade_score: number | null
          brand_name: string
          clareza_score: number | null
          conversao_score: number | null
          cost_usd: number
          created_at: string
          duration_ms: number
          error_message: string | null
          finish_reason: string | null
          id: string
          input_tokens: number | null
          json_parsed: boolean
          model: string
          output_tokens: number | null
          overall_score: number | null
          pillars_complete: boolean
          posicionamento_score: number | null
          raw_content: string
          reasoning_tokens: number | null
          relevancia_score: number | null
          run_date: string
          run_index: number
          site_cached: boolean | null
          site_content_hash: string | null
          site_credits_estimated: number | null
          site_home_words: number | null
          site_key: string | null
          site_origin: string | null
          site_pages_read: number | null
          site_read_rule: string | null
          site_read_status: string | null
          site_total_words: number | null
          status: string
        }
        ComputedFields: never
        Insert: {
          autoridade_score?: number | null
          brand_name: string
          clareza_score?: number | null
          conversao_score?: number | null
          cost_usd?: number
          created_at?: string
          duration_ms?: number
          error_message?: string | null
          finish_reason?: string | null
          id?: string
          input_tokens?: number | null
          json_parsed?: boolean
          model: string
          output_tokens?: number | null
          overall_score?: number | null
          pillars_complete?: boolean
          posicionamento_score?: number | null
          raw_content?: string
          reasoning_tokens?: number | null
          relevancia_score?: number | null
          run_date: string
          run_index: number
          site_cached?: boolean | null
          site_content_hash?: string | null
          site_credits_estimated?: number | null
          site_home_words?: number | null
          site_key?: string | null
          site_origin?: string | null
          site_pages_read?: number | null
          site_read_rule?: string | null
          site_read_status?: string | null
          site_total_words?: number | null
          status: string
        }
        Update: {
          autoridade_score?: number | null
          brand_name?: string
          clareza_score?: number | null
          conversao_score?: number | null
          cost_usd?: number
          created_at?: string
          duration_ms?: number
          error_message?: string | null
          finish_reason?: string | null
          id?: string
          input_tokens?: number | null
          json_parsed?: boolean
          model?: string
          output_tokens?: number | null
          overall_score?: number | null
          pillars_complete?: boolean
          posicionamento_score?: number | null
          raw_content?: string
          reasoning_tokens?: number | null
          relevancia_score?: number | null
          run_date?: string
          run_index?: number
          site_cached?: boolean | null
          site_content_hash?: string | null
          site_credits_estimated?: number | null
          site_home_words?: number | null
          site_key?: string | null
          site_origin?: string | null
          site_pages_read?: number | null
          site_read_rule?: string | null
          site_read_status?: string | null
          site_total_words?: number | null
          status?: string
        }
        Relationships: []
      }
      generated_content: {
        Row: {
          article_md: string
          context_used: NonNullable<Json>
          created_at: string
          faq_json: NonNullable<Json>
          formats: string[]
          id: string
          model_used: string
          summary_md: string
          tone: string
          topic: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          article_md?: string
          context_used?: NonNullable<Json>
          created_at?: string
          faq_json?: NonNullable<Json>
          formats?: string[]
          id?: string
          model_used?: string
          summary_md?: string
          tone?: string
          topic?: string
          user_id: string
        }
        Update: {
          article_md?: string
          context_used?: NonNullable<Json>
          created_at?: string
          faq_json?: NonNullable<Json>
          formats?: string[]
          id?: string
          model_used?: string
          summary_md?: string
          tone?: string
          topic?: string
          user_id?: string
        }
        Relationships: []
      }
      leads: {
        Row: {
          admin_notes: string
          created_at: string
          email: string
          id: string
          name: string
          phone: string
          site: string
          source: string
          status: Database["public"]["Enums"]["lead_status"]
          status_updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          admin_notes?: string
          created_at?: string
          email: string
          id?: string
          name?: string
          phone?: string
          site?: string
          source?: string
          status?: Database["public"]["Enums"]["lead_status"]
          status_updated_at?: string | null
        }
        Update: {
          admin_notes?: string
          created_at?: string
          email?: string
          id?: string
          name?: string
          phone?: string
          site?: string
          source?: string
          status?: Database["public"]["Enums"]["lead_status"]
          status_updated_at?: string | null
        }
        Relationships: []
      }
      llms_monitoring: {
        Row: {
          alert_email: string
          alerts_sent: number
          created_at: string
          email_alerts: boolean
          frequency: string
          id: string
          last_check_at: string | null
          last_llms_hash: string | null
          last_site_hash: string | null
          llms_present: boolean | null
          monitored_url: string
          next_check_at: string
          paused: boolean
          pending_alert: boolean
          pending_alert_summary: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          alert_email?: string
          alerts_sent?: number
          created_at?: string
          email_alerts?: boolean
          frequency?: string
          id?: string
          last_check_at?: string | null
          last_llms_hash?: string | null
          last_site_hash?: string | null
          llms_present?: boolean | null
          monitored_url: string
          next_check_at?: string
          paused?: boolean
          pending_alert?: boolean
          pending_alert_summary?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          alert_email?: string
          alerts_sent?: number
          created_at?: string
          email_alerts?: boolean
          frequency?: string
          id?: string
          last_check_at?: string | null
          last_llms_hash?: string | null
          last_site_hash?: string | null
          llms_present?: boolean | null
          monitored_url?: string
          next_check_at?: string
          paused?: boolean
          pending_alert?: boolean
          pending_alert_summary?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      llms_monitoring_checks: {
        Row: {
          changes: NonNullable<Json>
          checked_at: string
          created_at: string
          id: string
          monitoring_id: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          changes?: NonNullable<Json>
          checked_at?: string
          created_at?: string
          id?: string
          monitoring_id: string
          status: string
          user_id: string
        }
        Update: {
          changes?: NonNullable<Json>
          checked_at?: string
          created_at?: string
          id?: string
          monitoring_id?: string
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "llms_monitoring_checks_monitoring_id_fkey"
            columns: ["monitoring_id"]
            isOneToOne: false
            referencedRelation: "llms_monitoring"
            referencedColumns: ["id"]
          },
        ]
      }
      model_calibration_config: {
        Row: {
          created_at: string
          enabled: boolean
          id: boolean
          max_questions: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          enabled?: boolean
          id?: boolean
          max_questions?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          enabled?: boolean
          id?: boolean
          max_questions?: number
          updated_at?: string
        }
        Relationships: []
      }
      model_calibration_questions: {
        Row: {
          active: boolean
          category: string
          created_at: string
          id: string
          position: number
          question_text: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          category: string
          created_at?: string
          id?: string
          position: number
          question_text: string
        }
        Update: {
          active?: boolean
          category?: string
          created_at?: string
          id?: string
          position?: number
          question_text?: string
        }
        Relationships: []
      }
      model_calibration_runs: {
        Row: {
          answer_text: string
          attempt_count: number
          citations_count: number
          cited_domains: string[]
          cited_urls_count: number
          cost_usd: number
          created_at: string
          duration_ms: number
          error: string | null
          id: string
          input_tokens: number
          model: string
          output_tokens: number
          path: string
          question_id: string
          question_text: string
          reasoning_tokens: number | null
          run_date: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          answer_text?: string
          attempt_count?: number
          citations_count?: number
          cited_domains?: string[]
          cited_urls_count?: number
          cost_usd?: number
          created_at?: string
          duration_ms?: number
          error?: string | null
          id?: string
          input_tokens?: number
          model: string
          output_tokens?: number
          path: string
          question_id: string
          question_text: string
          reasoning_tokens?: number | null
          run_date: string
          status: string
          updated_at?: string
        }
        Update: {
          answer_text?: string
          attempt_count?: number
          citations_count?: number
          cited_domains?: string[]
          cited_urls_count?: number
          cost_usd?: number
          created_at?: string
          duration_ms?: number
          error?: string | null
          id?: string
          input_tokens?: number
          model?: string
          output_tokens?: number
          path?: string
          question_id?: string
          question_text?: string
          reasoning_tokens?: number | null
          run_date?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "model_calibration_runs_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "model_calibration_questions"
            referencedColumns: ["id"]
          },
        ]
      }
      onboarding_responses: {
        Row: {
          brand_id: string
          created_at: string
          dashboard_hint_dismissed_at: string | null
          id: string
          p1_maturidade_ia: string
          p2_criterio_mercado: string
          p3_maior_risco: string
          perfil_revisado_em: string | null
        }
        ComputedFields: never
        Insert: {
          brand_id: string
          created_at?: string
          dashboard_hint_dismissed_at?: string | null
          id?: string
          p1_maturidade_ia?: string
          p2_criterio_mercado?: string
          p3_maior_risco?: string
          perfil_revisado_em?: string | null
        }
        Update: {
          brand_id?: string
          created_at?: string
          dashboard_hint_dismissed_at?: string | null
          id?: string
          p1_maturidade_ia?: string
          p2_criterio_mercado?: string
          p3_maior_risco?: string
          perfil_revisado_em?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "onboarding_responses_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: true
            referencedRelation: "brand_settings"
            referencedColumns: ["id"]
          },
        ]
      }
      plan_limits: {
        Row: {
          allowed_engines: string[]
          created_at: string
          plano: string
          simulations_per_month: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          allowed_engines: string[]
          created_at?: string
          plano: string
          simulations_per_month: number
          updated_at?: string
        }
        Update: {
          allowed_engines?: string[]
          created_at?: string
          plano?: string
          simulations_per_month?: number
          updated_at?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          account_type: string
          bairro: string | null
          celular: string | null
          cep: string | null
          cidade: string | null
          cpf_cnpj: string | null
          created_at: string
          display_name: string | null
          email: string | null
          id: string
          is_first_login: boolean
          logradouro: string | null
          nome_completo: string | null
          nome_empresa: string | null
          numero_endereco: string | null
          site_url: string | null
          uf: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          account_type?: string
          bairro?: string | null
          celular?: string | null
          cep?: string | null
          cidade?: string | null
          cpf_cnpj?: string | null
          created_at?: string
          display_name?: string | null
          email?: string | null
          id?: string
          is_first_login?: boolean
          logradouro?: string | null
          nome_completo?: string | null
          nome_empresa?: string | null
          numero_endereco?: string | null
          site_url?: string | null
          uf?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          account_type?: string
          bairro?: string | null
          celular?: string | null
          cep?: string | null
          cidade?: string | null
          cpf_cnpj?: string | null
          created_at?: string
          display_name?: string | null
          email?: string | null
          id?: string
          is_first_login?: boolean
          logradouro?: string | null
          nome_completo?: string | null
          nome_empresa?: string | null
          numero_endereco?: string | null
          site_url?: string | null
          uf?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      propostas: {
        Row: {
          contato_email: string | null
          contato_nome: string | null
          contato_telefone: string | null
          created_at: string
          created_by: string | null
          diagnostico_snapshot: NonNullable<Json>
          empresa_nome: string
          empresa_site: string
          expires_at: string
          id: string
          motivo_recusa_categoria:
            | Database["public"]["Enums"]["proposta_motivo_recusa"]
            | null
          motivo_recusa_texto: string | null
          notas_admin: string
          origem: Database["public"]["Enums"]["proposta_origem"]
          plano_sugerido: Database["public"]["Enums"]["proposta_plano"]
          responded_at: string | null
          score_geral: number
          slug: string
          status: Database["public"]["Enums"]["proposta_status"]
          updated_at: string
          valor_negociado: number | null
          valor_proposto: number
          viewed_at: string | null
        }
        ComputedFields: never
        Insert: {
          contato_email?: string | null
          contato_nome?: string | null
          contato_telefone?: string | null
          created_at?: string
          created_by?: string | null
          diagnostico_snapshot?: NonNullable<Json>
          empresa_nome?: string
          empresa_site?: string
          expires_at?: string
          id?: string
          motivo_recusa_categoria?:
            | Database["public"]["Enums"]["proposta_motivo_recusa"]
            | null
          motivo_recusa_texto?: string | null
          notas_admin?: string
          origem?: Database["public"]["Enums"]["proposta_origem"]
          plano_sugerido?: Database["public"]["Enums"]["proposta_plano"]
          responded_at?: string | null
          score_geral?: number
          slug: string
          status?: Database["public"]["Enums"]["proposta_status"]
          updated_at?: string
          valor_negociado?: number | null
          valor_proposto?: number
          viewed_at?: string | null
        }
        Update: {
          contato_email?: string | null
          contato_nome?: string | null
          contato_telefone?: string | null
          created_at?: string
          created_by?: string | null
          diagnostico_snapshot?: NonNullable<Json>
          empresa_nome?: string
          empresa_site?: string
          expires_at?: string
          id?: string
          motivo_recusa_categoria?:
            | Database["public"]["Enums"]["proposta_motivo_recusa"]
            | null
          motivo_recusa_texto?: string | null
          notas_admin?: string
          origem?: Database["public"]["Enums"]["proposta_origem"]
          plano_sugerido?: Database["public"]["Enums"]["proposta_plano"]
          responded_at?: string | null
          score_geral?: number
          slug?: string
          status?: Database["public"]["Enums"]["proposta_status"]
          updated_at?: string
          valor_negociado?: number | null
          valor_proposto?: number
          viewed_at?: string | null
        }
        Relationships: []
      }
      rate_limits: {
        Row: {
          function_name: string
          id: string
          ip: string
          request_count: number
          updated_at: string
          window_start: string
        }
        ComputedFields: never
        Insert: {
          function_name: string
          id?: string
          ip: string
          request_count?: number
          updated_at?: string
          window_start?: string
        }
        Update: {
          function_name?: string
          id?: string
          ip?: string
          request_count?: number
          updated_at?: string
          window_start?: string
        }
        Relationships: []
      }
      simulation_results: {
        Row: {
          autoridade: number | null
          clareza: number | null
          conversao: number | null
          created_at: string
          experiencia: number | null
          id: string
          posicionamento: number | null
          resumo: string | null
          url: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          autoridade?: number | null
          clareza?: number | null
          conversao?: number | null
          created_at?: string
          experiencia?: number | null
          id?: string
          posicionamento?: number | null
          resumo?: string | null
          url?: string | null
          user_id?: string | null
        }
        Update: {
          autoridade?: number | null
          clareza?: number | null
          conversao?: number | null
          created_at?: string
          experiencia?: number | null
          id?: string
          posicionamento?: number | null
          resumo?: string | null
          url?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      simulation_usage: {
        Row: {
          brand_id: string | null
          counted: boolean
          created_at: string
          engine: string
          error_message: string | null
          estimated_cost_usd: number | null
          id: string
          input_tokens: number | null
          mode: string
          output_tokens: number | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          brand_id?: string | null
          counted?: boolean
          created_at?: string
          engine: string
          error_message?: string | null
          estimated_cost_usd?: number | null
          id?: string
          input_tokens?: number | null
          mode: string
          output_tokens?: number | null
          updated_at?: string
          user_id: string
        }
        Update: {
          brand_id?: string | null
          counted?: boolean
          created_at?: string
          engine?: string
          error_message?: string | null
          estimated_cost_usd?: number | null
          id?: string
          input_tokens?: number | null
          mode?: string
          output_tokens?: number | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "simulation_usage_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brand_settings"
            referencedColumns: ["id"]
          },
        ]
      }
      site_reads: {
        Row: {
          content_hash: string
          credits_estimated: number
          home_words: number
          id: string
          normalized_origin: string
          pages: NonNullable<Json>
          read_at: string
          rule: string
          rule_version: string
          status: string
          total_words: number
        }
        ComputedFields: never
        Insert: {
          content_hash: string
          credits_estimated?: number
          home_words?: number
          id?: string
          normalized_origin: string
          pages?: NonNullable<Json>
          read_at?: string
          rule: string
          rule_version: string
          status: string
          total_words?: number
        }
        Update: {
          content_hash?: string
          credits_estimated?: number
          home_words?: number
          id?: string
          normalized_origin?: string
          pages?: NonNullable<Json>
          read_at?: string
          rule?: string
          rule_version?: string
          status?: string
          total_words?: number
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      vitrine_citations: {
        Row: {
          created_at: string
          dominio: string
          engine: Database["public"]["Enums"]["vitrine_engine"]
          id: string
          is_marca_do_cliente: boolean
          loja_nome: string | null
          posicao: number | null
          preco_texto: string | null
          produto_nome: string | null
          query_id: string
          run_id: string
          tipo_fonte: Database["public"]["Enums"]["vitrine_source_type"]
          url: string | null
          url_mascarada: boolean
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          dominio: string
          engine: Database["public"]["Enums"]["vitrine_engine"]
          id?: string
          is_marca_do_cliente?: boolean
          loja_nome?: string | null
          posicao?: number | null
          preco_texto?: string | null
          produto_nome?: string | null
          query_id: string
          run_id: string
          tipo_fonte?: Database["public"]["Enums"]["vitrine_source_type"]
          url?: string | null
          url_mascarada?: boolean
          user_id: string
        }
        Update: {
          created_at?: string
          dominio?: string
          engine?: Database["public"]["Enums"]["vitrine_engine"]
          id?: string
          is_marca_do_cliente?: boolean
          loja_nome?: string | null
          posicao?: number | null
          preco_texto?: string | null
          produto_nome?: string | null
          query_id?: string
          run_id?: string
          tipo_fonte?: Database["public"]["Enums"]["vitrine_source_type"]
          url?: string | null
          url_mascarada?: boolean
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vitrine_citations_query_id_fkey"
            columns: ["query_id"]
            isOneToOne: false
            referencedRelation: "vitrine_queries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vitrine_citations_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "vitrine_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      vitrine_queries: {
        Row: {
          ativo: boolean
          brand_id: string | null
          created_at: string
          frequencia: Database["public"]["Enums"]["vitrine_frequency"]
          id: string
          idioma: string
          last_run_at: string | null
          next_run_at: string
          pais: string
          pergunta: string
          regiao: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          brand_id?: string | null
          created_at?: string
          frequencia?: Database["public"]["Enums"]["vitrine_frequency"]
          id?: string
          idioma?: string
          last_run_at?: string | null
          next_run_at?: string
          pais?: string
          pergunta: string
          regiao?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          ativo?: boolean
          brand_id?: string | null
          created_at?: string
          frequencia?: Database["public"]["Enums"]["vitrine_frequency"]
          id?: string
          idioma?: string
          last_run_at?: string | null
          next_run_at?: string
          pais?: string
          pergunta?: string
          regiao?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vitrine_queries_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brand_settings"
            referencedColumns: ["id"]
          },
        ]
      }
      vitrine_runs: {
        Row: {
          created_at: string
          custo_usd: number
          dominios: NonNullable<Json>
          duracao_ms: number
          engine: Database["public"]["Enums"]["vitrine_engine"]
          erro_msg: string | null
          executado_em: string
          id: string
          marca_citada: boolean
          model_version: string | null
          query_id: string
          resposta_texto: string
          status: Database["public"]["Enums"]["vitrine_run_status"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          custo_usd?: number
          dominios?: NonNullable<Json>
          duracao_ms?: number
          engine: Database["public"]["Enums"]["vitrine_engine"]
          erro_msg?: string | null
          executado_em?: string
          id?: string
          marca_citada?: boolean
          model_version?: string | null
          query_id: string
          resposta_texto?: string
          status?: Database["public"]["Enums"]["vitrine_run_status"]
          user_id: string
        }
        Update: {
          created_at?: string
          custo_usd?: number
          dominios?: NonNullable<Json>
          duracao_ms?: number
          engine?: Database["public"]["Enums"]["vitrine_engine"]
          erro_msg?: string | null
          executado_em?: string
          id?: string
          marca_citada?: boolean
          model_version?: string | null
          query_id?: string
          resposta_texto?: string
          status?: Database["public"]["Enums"]["vitrine_run_status"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vitrine_runs_query_id_fkey"
            columns: ["query_id"]
            isOneToOne: false
            referencedRelation: "vitrine_queries"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      collection_answer_results: {
        Row: {
          answer_id: string | null
          brand_id: string | null
          brand_in_text: boolean | null
          brand_position: number | null
          cited: boolean | null
          cited_in_text: boolean | null
          cited_pending: boolean | null
          companies: Json | null
          domain_in_sources: boolean | null
          domain_in_text: boolean | null
          engine: string | null
          interpretation_status: string | null
          question_id: string | null
          reading_id: string | null
          repetition: number | null
          tone: string | null
          used_as_source: boolean | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "collection_answers_brand_id_fkey"
            columns: ["brand_id"]
            isOneToOne: false
            referencedRelation: "brand_settings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "collection_answers_question_id_fkey"
            columns: ["question_id"]
            isOneToOne: false
            referencedRelation: "collection_questions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "collection_answers_reading_id_fkey"
            columns: ["reading_id"]
            isOneToOne: false
            referencedRelation: "collection_readings"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      analyze_collection_answers: { Args: { p_limit?: number }; Returns: Json }
      check_and_increment_rate_limit: {
        Args: {
          p_function: string
          p_ip: string
          p_max: number
          p_window: string
        }
        Returns: boolean
      }
      claim_checkout_creation: {
        Args: { _token: string; _user_id: string }
        Returns: boolean
      }
      claim_collection_chunk: {
        Args: { p_lease_seconds: number; p_reading_id: string }
        Returns: string
      }
      claim_collection_interpretations: {
        Args: { p_limit?: number }
        Returns: Json
      }
      claim_model_calibration_run: {
        Args: {
          p_model: string
          p_path: string
          p_question_id: string
          p_question_text: string
          p_run_date: string
        }
        Returns: Json
      }
      claim_subscription_payment: {
        Args: {
          _asaas_customer_id?: string
          _asaas_subscription_id?: string
          _assinatura_id: string
          _data_vencimento: string
          _payment_id: string
        }
        Returns: Json
      }
      collection_analysis_version: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      collection_brand_host: { Args: { p_website: string }; Returns: string }
      collection_interpretation_version: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      collection_interpretation_work_pending: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      collection_normalize_text: { Args: { p_text: string }; Returns: string }
      collection_owner_plan: {
        Args: { p_brand_id: string; p_user_id: string }
        Returns: string
      }
      confirm_collection_questions: {
        Args: {
          p_brand_id: string
          p_origins: string[]
          p_texts: string[]
          p_user_id: string
        }
        Returns: Json
      }
      create_agency_brand: { Args: Record<PropertyKey, never>; Returns: string }
      finish_anonymous_diagnostic: {
        Args: { p_id: string; p_success: boolean }
        Returns: undefined
      }
      finish_collection_reading: {
        Args: {
          p_cost_usd: number
          p_error: string
          p_reading_id: string
          p_status: string
        }
        Returns: undefined
      }
      finish_collection_suggestion: {
        Args: {
          p_cost_usd: number
          p_id: string
          p_model: string
          p_questions: string[]
          p_site_origin: string
          p_site_read_at: string
          p_source: string
          p_status: string
        }
        Returns: undefined
      }
      get_simulation_quota: { Args: { p_brand_id?: string }; Returns: Json }
      has_brand_access: { Args: { _brand_id: string }; Returns: boolean }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      list_removed_agency_brands: {
        Args: Record<PropertyKey, never>
        Returns: {
          brand_id: string
          brand_name: string
          plano: string
          removed_at: string
          score: number
          sector: string
          upgrade_pendente_diferenca: number
          upgrade_pendente_invoice_url: string
          upgrade_pendente_payment_id: string
          upgrade_pendente_plano: string
          vitrine_terms: number
          website: string
        }[]
      }
      normalize_expired_trials: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      record_checkout_payment: {
        Args: { _assinatura_id: string; _payment_id: string }
        Returns: number
      }
      record_collection_interpretation: {
        Args: {
          p_answer_id: string
          p_lease_created_at: string
          p_result: Json
          p_version: number
        }
        Returns: Json
      }
      release_checkout_creation: {
        Args: { _token: string; _user_id: string }
        Returns: undefined
      }
      reserve_anonymous_diagnostic: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      reserve_collection_reading: {
        Args: {
          p_brand_id: string
          p_estimated_cost_usd: number
          p_trigger: string
        }
        Returns: Json
      }
      reserve_collection_suggestion: {
        Args: { p_brand_id: string; p_user_id: string }
        Returns: Json
      }
      reserve_simulation_quota: {
        Args: { p_brand_id: string; p_engines: string[]; p_user_id: string }
        Returns: Json
      }
      resolve_simulation_plan: {
        Args: { p_brand_id?: string; p_user_id: string }
        Returns: string
      }
      verify_collection_cron_secret: {
        Args: { p_secret: string }
        Returns: boolean
      }
    }
    Enums: {
      action_category:
        | "clareza"
        | "autoridade"
        | "conversao"
        | "posicionamento"
        | "relevancia"
        | "autoridade_externa"
      action_difficulty: "baixa" | "media" | "alta"
      action_origin: "automatico" | "manual"
      action_priority: "alta" | "media" | "baixa"
      action_status: "pendente" | "em_andamento" | "concluido"
      app_role: "admin" | "moderator" | "user"
      authority_subcategory:
        | "publicacoes_midia"
        | "conteudo_autoridade"
        | "citacoes_backlinks"
        | "comunidades_foruns"
        | "reputacao_digital"
        | "autoridade_institucional"
        | "conteudo_multimidia"
        | "seo_geo"
      lead_status: "novo" | "contatado" | "qualificado" | "descartado"
      proposta_motivo_recusa:
        | "preco"
        | "momento"
        | "concorrente"
        | "sem_fit"
        | "sem_resposta"
        | "outro"
      proposta_origem: "preview" | "convite"
      proposta_plano: "presenca" | "influencia" | "autoridade" | "dominio"
      proposta_status:
        | "enviada"
        | "visualizada"
        | "em_negociacao"
        | "aceita"
        | "recusada"
        | "expirada"
      vitrine_engine: "chatgpt" | "google_ai" | "claude"
      vitrine_frequency: "semanal" | "mensal"
      vitrine_run_status: "ok" | "erro"
      vitrine_source_type: "loja" | "marketplace" | "review" | "outro"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      action_category: [
        "clareza",
        "autoridade",
        "conversao",
        "posicionamento",
        "relevancia",
        "autoridade_externa",
      ],
      action_difficulty: ["baixa", "media", "alta"],
      action_origin: ["automatico", "manual"],
      action_priority: ["alta", "media", "baixa"],
      action_status: ["pendente", "em_andamento", "concluido"],
      app_role: ["admin", "moderator", "user"],
      authority_subcategory: [
        "publicacoes_midia",
        "conteudo_autoridade",
        "citacoes_backlinks",
        "comunidades_foruns",
        "reputacao_digital",
        "autoridade_institucional",
        "conteudo_multimidia",
        "seo_geo",
      ],
      lead_status: ["novo", "contatado", "qualificado", "descartado"],
      proposta_motivo_recusa: [
        "preco",
        "momento",
        "concorrente",
        "sem_fit",
        "sem_resposta",
        "outro",
      ],
      proposta_origem: ["preview", "convite"],
      proposta_plano: ["presenca", "influencia", "autoridade", "dominio"],
      proposta_status: [
        "enviada",
        "visualizada",
        "em_negociacao",
        "aceita",
        "recusada",
        "expirada",
      ],
      vitrine_engine: ["chatgpt", "google_ai", "claude"],
      vitrine_frequency: ["semanal", "mensal"],
      vitrine_run_status: ["ok", "erro"],
      vitrine_source_type: ["loja", "marketplace", "review", "outro"],
    },
  },
} as const
