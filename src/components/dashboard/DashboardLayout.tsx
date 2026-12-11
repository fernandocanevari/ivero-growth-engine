import { useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { DashboardSidebar } from "./DashboardSidebar";
import { DashboardBreadcrumb } from "./DashboardBreadcrumb";
import SupportWidget from "./SupportWidget";
import { TrialBanner } from "./TrialBanner";

import { TrialLockedPage } from "./TrialLockedPage";
import { useSubscriptionStatus } from "@/hooks/useSubscriptionStatus";
import { isFeatureAvailable, getLockedRouteInfo, getRequiredTier } from "@/lib/access-control";
import { supabase } from "@/integrations/supabase/client";
import { useAdoptPendingAudit } from "@/hooks/useAdoptPendingAudit";
import { useTrackOnboardingVisit } from "@/hooks/useDashboardOnboarding";
import { LibrarySheet } from "./LibrarySheet";
import BrandProfileModal from "./BrandProfileModal";
import BrandProfileReminderBanner from "./BrandProfileReminderBanner";
import { PendingPaymentBanner } from "./PendingPaymentBanner";
import { useBrandProfile } from "@/hooks/useBrandProfile";
import { useHasDiagnostic } from "@/hooks/useHasDiagnostic";
import { useSubscriptionGate } from "@/components/ProtectedRoute";
import { useAccountType } from "@/hooks/useAccountType";
import { isAgencyAccountRoute } from "@/lib/subscription-status";
import { AgencyUnplannedBrandGate } from "./AgencyUnplannedBrandGate";
import { isAwaitingFirstPayment } from "@/lib/first-payment-pending";




export default function DashboardLayout() {
  
  const { isPaid, isAdmin, isTrial, plano, trialEndsAt, isTrialExpired, hasAsaasSubscription, isLoading: subscriptionLoading, effectiveStatus, ciclosPagos, countedPaymentIds } = useSubscriptionStatus();
  const location = useLocation();
  const { isAgency } = useAccountType();
  const { isPendingCheckout } = useSubscriptionGate();
  const [userId, setUserId] = useState<string | null>(null);
  const [brandModalDismissed, setBrandModalDismissed] = useState(false);
  const [brandModalForceOpen, setBrandModalForceOpen] = useState(false);
  const { hasDiagnostic } = useHasDiagnostic();
  const { hasCompletedBrandProfile, skippedRecently, shouldRemind, agencyWithoutBrand, isLoading: brandLoading } =
    useBrandProfile();


  // Adopta snapshot anônimo do sessionStorage (caso o usuário tenha vindo do /preview).
  useAdoptPendingAudit();
  // Marca etapas do onboarding automaticamente conforme o usuário visita rotas.
  useTrackOnboardingVisit();

  // Resolve current user (used pelo TrialBanner).
  useEffect(() => {
    let active = true;
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!active) return;
      // Clear legacy snooze keys do onboarding pop-up antigo
      localStorage.removeItem("ivero_onboarding_snoozed_until");
      if (user) {
        setUserId(user.id);
        localStorage.removeItem("ivero_onboarding_snoozed_until:" + user.id);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Gating por tier de plano. Trial herda os recursos do plano escolhido
  // (ex.: trial de Presença libera Monitoramento, Tags de Percepção e LLMs.txt).
  // Agência sem assinatura viva ainda precisa ver as marcas e o faturamento.
  const allowAccess = (isAgency && isAgencyAccountRoute(location.pathname)) || isFeatureAvailable(
    location.pathname,
    plano,
    isPaid,
    isAdmin,
    isTrial,
  );
  // Enquanto a assinatura/role está sendo (re)validada — inclusive no refetch
  // disparado ao voltar o foco da aba — não renderizamos a tela de bloqueio.
  // Mantém a tela atual/nada até resolver, evitando o flash "Recurso premium".
  const showLockedScreen = !allowAccess && !subscriptionLoading;
  // P84: agência paga com marca ativa sem plano vê o pedido de escolha de plano.
  const gateUnplanned = isAgency && isPaid && !isTrial && !isAdmin && !subscriptionLoading && !isAgencyAccountRoute(location.pathname);
  // P157: agência com a primeira mensalidade ainda não paga (só textos e destino dos botões).
  const awaitingFirstPayment = isAgency && isAwaitingFirstPayment({ effectiveStatus, ciclosPagos, countedPaymentIds });
  const lockedInfo = showLockedScreen ? getLockedRouteInfo(location.pathname) : null;
  const lockedRequiredTier = showLockedScreen
    ? getRequiredTier(location.pathname) ?? undefined
    : undefined;

  // Perfil da Marca: abre automaticamente após o 1º diagnóstico, se ainda não preenchido
  // e o usuário não pediu para adiar (skippedRecently = últimos 3 dias).
  const showBrandModal =
    brandModalForceOpen ||
    (!brandLoading &&
      hasDiagnostic === true &&
      !hasCompletedBrandProfile &&
      !agencyWithoutBrand &&
      !skippedRecently &&
      !brandModalDismissed);

  // Mensalidade vencida: o único aviso é o OverdueNotice, dentro do conteúdo
  // (Visão Geral e tela de cobrança). Sem faixa extra aqui.
  return (
    <SidebarProvider>
      <div className="min-h-screen flex w-full bg-background">
        <DashboardSidebar />
        <div className="flex-1 flex flex-col min-w-0">
          <div className="sticky top-0 z-10 bg-background">
            {isPendingCheckout && <PendingPaymentBanner />}
            <TrialBanner
              userId={userId}
              plano={plano}
              trialEndsAt={trialEndsAt}
              isTrial={isTrial}
              isTrialExpired={isTrialExpired}
              hasCard={isTrial && hasAsaasSubscription}
            />

            {/* Banner inline removido — substituído pelo BrandProfileReminderBanner acima do conteúdo. */}
            <header className="h-14 flex items-center gap-4 border-b border-border px-4">
              <SidebarTrigger />
              <DashboardBreadcrumb className="flex-1" />
              <div className="flex items-center gap-2">
                <LibrarySheet />
              </div>
            </header>
          </div>
          <main className="flex-1 p-6 overflow-auto">
            {lockedInfo ? (
              <TrialLockedPage
                title={lockedInfo.title}
                description={lockedInfo.description}
                requiredTier={lockedRequiredTier}
                awaitingFirstPayment={awaitingFirstPayment}
              />
            ) : (
              <>
                {!brandLoading && shouldRemind && !showBrandModal && location.pathname !== "/dashboard/marcas" && (
                  <BrandProfileReminderBanner
                    onOpenModal={() => {
                      setBrandModalDismissed(false);
                      setBrandModalForceOpen(true);
                    }}
                  />
                )}
                {gateUnplanned ? <AgencyUnplannedBrandGate awaitingFirstPayment={awaitingFirstPayment}><Outlet /></AgencyUnplannedBrandGate> : <Outlet />}
              </>
            )}
          </main>
        </div>
      </div>
      {showBrandModal && (
        <BrandProfileModal
          onClose={() => {
            setBrandModalDismissed(true);
            setBrandModalForceOpen(false);
          }}
        />
      )}
      <SupportWidget />
    </SidebarProvider>
  );
}
