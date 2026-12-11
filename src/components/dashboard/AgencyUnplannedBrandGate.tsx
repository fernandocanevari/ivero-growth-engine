import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Lock } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useAgencyBrands, useActiveBrandId } from "@/hooks/useAgencyBrands";
import { AGENCY_TONES } from "./agency-billing-theme";

/** P84 — marca ativa sem plano numa agência paga: pede a escolha do plano (bloqueio só no frontend). */
export function AgencyUnplannedBrandGate({ children, awaitingFirstPayment = false }: { children: ReactNode; awaitingFirstPayment?: boolean }) {
  const navigate = useNavigate();
  const activeId = useActiveBrandId();
  const { data: brands, isLoading, isError } = useAgencyBrands();

  if (isError) return <>{children}</>;
  if (isLoading) return <div className="h-40 rounded-xl bg-muted/40 animate-pulse" />;
  const brand = activeId ? (brands ?? []).find((b) => b.id === activeId) : undefined;
  if (!brand || brand.plano) return <>{children}</>;

  const name = brand.brand_name?.trim();
  return (
    <Card className={`p-8 max-w-xl mx-auto text-center space-y-4 bg-white ${AGENCY_TONES.purple.accent}`} data-testid="agency-unplanned-lock">
      <div className={`mx-auto h-12 w-12 rounded-full flex items-center justify-center ${AGENCY_TONES.purple.chip}`}>
        <Lock className="h-5 w-5" />
      </div>
      <h1 className="text-xl font-semibold text-foreground">
        {awaitingFirstPayment ? "Falta confirmar o primeiro pagamento" : name ? `Falta escolher o plano do ${name}` : "Falta escolher o plano desta marca"}
      </h1>
      <p className="text-sm text-muted-foreground">
        {awaitingFirstPayment
          ? "Assim que o pagamento for confirmado, a gente libera o painel, o diagnóstico e tudo o que a Ivero faz pela sua marca."
          : "Esta marca ainda não faz parte da assinatura da agência. Escolha um plano para ela e libere o painel, o diagnóstico e tudo o que a Ivero faz pela sua marca."}
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button className={AGENCY_TONES.purple.solid} data-testid="agency-unplanned-choose" onClick={() => navigate("/dashboard/marcas/assinatura")}>
          {awaitingFirstPayment ? "Ver cobrança" : "Escolher plano"}
        </Button>
        <Button variant="outline" data-testid="agency-unplanned-all" onClick={() => navigate("/dashboard/marcas")}>
          Ver todas as marcas
        </Button>
      </div>
    </Card>
  );
}

export default AgencyUnplannedBrandGate;
