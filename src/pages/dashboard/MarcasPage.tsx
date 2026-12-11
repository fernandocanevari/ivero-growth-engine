import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Building2, Plus, Globe, CheckCircle2, Clock, TrendingUp, TrendingDown, ShoppingBag, Loader2, AlertTriangle, CalendarClock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { useAccountType } from "@/hooks/useAccountType";
import { useSubscriptionStatus } from "@/hooks/useSubscriptionStatus";
import { useAgencyBrands, useSwitchBrand, useActiveBrandId } from "@/hooks/useAgencyBrands";
import { BrandLogo } from "@/components/dashboard/BrandLogo";
import { scoreTone, NEUTRAL_TILE, AGENCY_TONES, OPEN_BRAND_BUTTON, SCHEDULE_PILL, formatDdMm } from "@/components/dashboard/agency-billing-theme";
import { AgencyScheduleBand } from "@/components/dashboard/AgencyScheduleBand";
import { isAwaitingFirstPayment } from "@/lib/first-payment-pending";

const PLAN_LABEL: Record<string, string> = { presenca: "Presença", influencia: "Influência", autoridade: "Autoridade" };

export default function MarcasPage() {
  const navigate = useNavigate();
  const { agencyName } = useAccountType();
  const { plano, isPaid, isTrial, isLoading: subLoading, effectiveStatus, ciclosPagos, countedPaymentIds } = useSubscriptionStatus();
  const { data: brands = [], isLoading } = useAgencyBrands();
  const switchBrand = useSwitchBrand();
  const activeId = useActiveBrandId();
  const [creating, setCreating] = useState(false);

  const startNewBrand = async () => {
    setCreating(true);
    try {
      const { data, error } = await supabase.rpc("create_agency_brand" as never);
      if (error || !data) throw error ?? new Error("Não foi possível criar a marca");
      switchBrand(data as unknown as string);
      navigate("/onboarding/perguntas");
    } catch (e) {
      toast({ title: "Erro ao cadastrar marca", description: (e as Error).message, variant: "destructive" });
      setCreating(false);
    }
  };

  const openBrand = (id: string, done: boolean) => {
    switchBrand(id);
    navigate(done ? "/dashboard" : "/onboarding/perguntas");
  };

  if (isLoading || subLoading) {
    return <div className="h-40 rounded-xl bg-muted/40 animate-pulse" />;
  }

  if (brands.length === 0) {
    return (
      <div className="max-w-2xl mx-auto text-center py-16 space-y-6">
        <div className="mx-auto h-14 w-14 rounded-2xl bg-primary/10 flex items-center justify-center">
          <Building2 className="h-7 w-7 text-primary" />
        </div>
        <div className="space-y-2">
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-foreground">
            Bem-vindo{agencyName ? `, ${agencyName}` : ""}!
          </h1>
          <p className="text-muted-foreground">
            Aqui você acompanha todas as marcas dos seus clientes. Cadastre a primeira para
            gerar o diagnóstico de como as IAs falam dela.
          </p>
        </div>
        <Button variant="hero" size="lg" onClick={startNewBrand} disabled={creating} className="gap-2">
          {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Cadastrar primeira marca
        </Button>
      </div>
    );
  }

  const planLabel = plano ? PLAN_LABEL[plano] ?? plano : "—";
  // P82: agência paga — marca sem plano está fora da assinatura (não exibe plano emprestado).
  const unplanned = (b: { plano: string | null }) => !!isPaid && !isTrial && !b.plano;
  const anyUnplanned = brands.some(unplanned);
  const plannedCount = brands.filter((b) => !!b.plano).length;
  // P157: primeira mensalidade da agência ainda não paga.
  const awaiting = isAwaitingFirstPayment({ effectiveStatus, ciclosPagos, countedPaymentIds });

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-display text-2xl font-bold text-foreground">Visão Geral das Marcas</h1>
          <p className="text-sm text-muted-foreground">
            {brands.length} {brands.length === 1 ? "marca" : "marcas"}
            {anyUnplanned ? (awaiting ? " · aguardando o primeiro pagamento" : ` · ${plannedCount} na assinatura`) : ""}
            {agencyName ? ` · ${agencyName}` : ""}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="hero" onClick={startNewBrand} disabled={creating} className="gap-2">
            {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Nova Marca
          </Button>
        </div>
      </div>
      {(brands.length >= 2 && brands.some((b) => !b.plano) && !(isPaid && !isTrial)) && (
        <div className="rounded-xl border border-[#CECBF6] bg-[#EEEDFE] p-4 flex items-center justify-between gap-3 flex-wrap">
          <p className="text-sm text-[#3C3489]">
            Para gerenciar várias marcas com desconto por volume, escolha o plano de cada uma e ative a assinatura da agência.
          </p>
          <Button size="sm" className={AGENCY_TONES.purple.solid} onClick={() => navigate("/dashboard/marcas/assinatura")}>Escolher planos</Button>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {brands.map((b) => {
          const done = !!b.onboarding_completed_at;
          const active = b.id === activeId;
          const semPlano = unplanned(b);
          const outline = done
            ? active ? "border-[#7F77DD] ring-[3px] ring-[#EEEDFE]" : "border-[#CECBF6]"
            : active ? "border-[#D4537E] ring-[3px] ring-[#FBEAF0]" : "border-[#F4C0D1]";
          const planoTile = semPlano ? { bg: "bg-[#FAEEDA]", label: "text-[#854F0B]", value: "text-[#633806]" } : done ? { bg: "bg-[#EEEDFE]", label: "text-[#534AB7]", value: "text-[#3C3489]" } : NEUTRAL_TILE;
          const scoreT = done ? scoreTone(b.score) : NEUTRAL_TILE;
          const schedDate = b.saidaAgendadaEm ? formatDdMm(b.saidaAgendadaEm) : b.planoAgendado ? formatDdMm(b.planoAgendadoEm) : "";
          const vitrineTile = done ? { bg: "bg-[#FBEAF0]", label: "text-[#993556]", value: "text-[#72243E]" } : NEUTRAL_TILE;
          return (
            <div
              key={b.id}
              data-testid="agency-brand-card"
              className={`rounded-xl border-[1.5px] bg-card p-5 space-y-4 ${outline}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <BrandLogo
                    name={b.brand_name}
                    logoUrl={b.logo_url}
                    testId="agency-brand-avatar"
                    className={`h-[34px] w-[34px] shrink-0 rounded-full flex items-center justify-center text-xs font-semibold ${done ? "bg-[#EEEDFE] text-[#3C3489]" : "bg-[#FBEAF0] text-[#72243E]"}`}
                  />
                  <h2 className="font-semibold text-foreground">{b.brand_name || "Marca sem nome"}</h2>
                </div>
                {done && semPlano ? (
                  <span data-testid="agency-unplanned-pill" className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium bg-[#FAEEDA] text-[#633806]">
                    <Clock className="h-3.5 w-3.5" /> {awaiting ? "Aguardando pagamento" : "Sem assinatura"}
                  </span>
                ) : done && schedDate && b.saidaAgendadaEm ? (
                  <span data-testid="agency-brand-schedule-pill" className={`${SCHEDULE_PILL.leaving} shrink-0 whitespace-nowrap border border-[#EF9F27]`}>
                    <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />{`Termina em ${formatDdMm(b.saidaAgendadaEm)}`}
                  </span>
                ) : done && schedDate && b.planoAgendado ? (
                  <span data-testid="agency-brand-schedule-pill" className={`${SCHEDULE_PILL.lower} shrink-0 whitespace-nowrap border border-[#85B7EB]`}>
                    <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />{`Plano muda em ${formatDdMm(b.planoAgendadoEm)}`}
                  </span>
                ) : done ? (
                  <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium bg-[#EAF3DE] text-[#27500A]">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Ativa
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium bg-[#F1EFE8] text-[#444441]">
                    <Clock className="h-3.5 w-3.5" /> Em cadastro
                  </span>
                )}
              </div>
              {b.website && (
                <p className="flex items-center gap-1.5 text-sm text-[#185FA5] truncate">
                  <Globe className="h-3.5 w-3.5 shrink-0 text-[#185FA5]" /> {b.website}
                </p>
              )}
              <dl className="grid grid-cols-3 gap-2 text-center">
                <div data-testid="agency-tile-plano" className={`rounded-lg p-2 ${planoTile.bg}`}>
                  <dt className={`text-[11px] ${planoTile.label}`}>Plano</dt>
                  <dd className={`text-sm font-semibold ${planoTile.value}`}>{semPlano ? (awaiting ? (b.plano_pretendido ? PLAN_LABEL[b.plano_pretendido] : "A definir") : "Sem plano") : b.plano ? PLAN_LABEL[b.plano] : b.plano_pretendido && PLAN_LABEL[b.plano_pretendido] ? PLAN_LABEL[b.plano_pretendido] : planLabel}</dd>
                </div>
                <div data-testid="agency-tile-score" className={`rounded-lg p-2 ${scoreT.bg}`}>
                  <dt className={`text-[11px] ${scoreT.label}`}>Score</dt>
                  <dd className={`text-sm font-semibold ${scoreT.value} flex items-center justify-center gap-1`}>
                    {b.score ?? "—"}
                    {b.delta !== null && b.delta !== 0 && (
                      <span className={`inline-flex items-center text-[11px] ${b.delta > 0 ? "text-primary" : "text-destructive"}`}>
                        {b.delta > 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                        {b.delta > 0 ? "+" : ""}{b.delta}
                      </span>
                    )}
                  </dd>
                </div>
                <div data-testid="agency-tile-vitrine" className={`rounded-lg p-2 ${vitrineTile.bg}`}>
                  <dt className={`text-[11px] ${vitrineTile.label} inline-flex items-center gap-1`}>
                    <ShoppingBag className="h-3 w-3" /> Vitrine
                  </dt>
                  <dd className={`text-sm font-semibold ${vitrineTile.value}`}>
                    {b.vitrineTerms} {b.vitrineTerms === 1 ? "termo" : "termos"}
                  </dd>
                </div>
              </dl>
              {semPlano && (
                <div data-testid="agency-unplanned-notice" className="space-y-2">
                  <p className="text-xs text-muted-foreground">{awaiting ? "Assim que o primeiro pagamento for confirmado, esta marca é liberada." : "Escolha um plano para liberar esta marca."}</p>
                  <Button size="sm" className={`w-full ${AGENCY_TONES.purple.solid}`} onClick={() => navigate("/dashboard/marcas/assinatura")}>
                    {awaiting ? "Ver cobrança" : "Escolher plano"}
                  </Button>
                </div>
              )}
              <Button variant="outline" size="sm" className={`w-full ${OPEN_BRAND_BUTTON}`} onClick={() => openBrand(b.id, done)}>
                {done ? "Abrir painel da marca" : "Continuar cadastro"}
              </Button>
            </div>
          );
        })}
      </div>
      <AgencyScheduleBand brands={brands} />
    </div>
  );
}
