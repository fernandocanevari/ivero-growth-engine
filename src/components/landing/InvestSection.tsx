import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Cpu, Bell, Search, BarChart2, ShieldCheck, Gauge, Radar, BellRing, Mail, Headphones, Compass, Loader2, Bot, Building2, Check } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import {
  PLANOS_ARRAY,
  formatBRL,
  annualSavingBRL,
  type PlanoSugerido,
} from "@/lib/pricing-rules";
import { PRICING_COPY, AGENCY_COPY } from "@/content/landing";
import { getAgencyWhatsappUrl } from "@/lib/support";
import { isPenaltyBlocked } from "@/lib/penalty";
import { PenaltyBlockedNotice } from "@/components/PenaltyBlockedNotice";
import type { BillingGroup, BillingInput } from "@/lib/billing-profile";
import { CpfCnpjDialog, isDocumentReason, loadOwnDocument, billingGroupForReason, ALL_BILLING_GROUPS } from "@/components/checkout/CpfCnpjDialog";

const SELECTED_PLAN_STORAGE_KEY = "ivero_selected_plan";
// O ciclo escolhido aqui precisa sobreviver ao signup: o trigger de trial lê
// isso via metadata do signUp(). Sem essa chave, cai no fallback "mensal".
const SELECTED_CICLO_STORAGE_KEY = "ivero_selected_ciclo";


type PlanoSlug = PlanoSugerido;

const PLAN_SLUG_MAP: Record<string, PlanoSlug> = {
  "Presença": "presenca",
  "Influência": "influencia",
  "Autoridade": "autoridade",
};

// Decoração local (não é dado de negócio): ícone por métrica e CTA por plano.
const METRIC_ICON: Record<string, typeof Cpu> = {
  "IAs monitoradas": Bot,
  "Avisos/mês": Bell,
  "Prompts monitorados": Search,
  "Consultas/mês": BarChart2,
};

const CTA_BY_PLAN: Record<PlanoSlug, string> = PRICING_COPY.ctaByPlan;

const GUARANTEE_ICONS = [Gauge, Radar, BellRing, Mail, Headphones, Compass];

const InvestSection = () => {
  const [isAnnual, setIsAnnual] = useState(true);
  const navigate = useNavigate();
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  // P26: multa pendente devolvida pelo create-checkout (aviso fixo no modal).
  const [penaltyValor, setPenaltyValor] = useState<number | null>(null);
  const [selectedPlano, setSelectedPlano] = useState<PlanoSlug | null>(null);
  const [nome, setNome] = useState("");
  const [email, setEmail] = useState("");
  // P22: CPF/CNPJ pedido antes de abrir o pagamento (só se o perfil não tiver).
  const [docOpen, setDocOpen] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);
  const [docGroups, setDocGroups] = useState<BillingGroup[]>(ALL_BILLING_GROUPS);
  
  const [submitting, setSubmitting] = useState(false);
  const [authPromptOpen, setAuthPromptOpen] = useState(false);
  const [pendingPlanName, setPendingPlanName] = useState<string | null>(null);

  const openCheckoutForSession = (plano: PlanoSlug, session: { user: { email?: string | null; user_metadata?: Record<string, unknown> } }) => {
    setSelectedPlano(plano);
    setEmail(session.user.email ?? "");
    setNome((session.user.user_metadata?.display_name as string) ?? "");
    setCheckoutOpen(true);
  };

  const handlePlanClick = async (planName: string) => {
    const plano = PLAN_SLUG_MAP[planName];
    if (!plano) return;

    // Always persist chosen plan so signup metadata can pick it up.
    persistPendingPlan(planName);

    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      // Logged out → go straight to signup. No modal, no checkout, no Asaas.
      navigate("/auth?mode=signup");
      return;
    }

    // Logged in — branch on subscription state.
    const { data: sub } = await supabase
      .from("assinaturas")
      .select("status, carencia_ate")
      .eq("user_id", session.user.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const status = sub?.status ?? null;
    const carenciaAte = sub?.carencia_ate ?? null;
    const isValidTrialOrActive =
      status === "trial" ||
      status === "ativo" ||
      (status === "inadimplente" && carenciaAte && new Date(carenciaAte).getTime() > Date.now());

    if (!sub) {
      // Should not normally happen (trigger creates a row). Fall back to onboarding.
      navigate("/onboarding/perguntas");
      return;
    }

    if (isValidTrialOrActive) {
      // Active trial or paid → dashboard.
      try {
        localStorage.removeItem(SELECTED_PLAN_STORAGE_KEY);
        localStorage.removeItem(SELECTED_CICLO_STORAGE_KEY);
      } catch {}
      navigate("/dashboard");
      return;
    }

    // Trial expired / cancelled / pendente → open checkout to collect payment.
    openCheckoutForSession(plano, session);
  };

  const persistPendingPlan = (planName: string) => {
    try {
      localStorage.setItem(SELECTED_PLAN_STORAGE_KEY, planName);
      localStorage.setItem(SELECTED_CICLO_STORAGE_KEY, isAnnual ? "anual" : "mensal");
    } catch {
      // ignore storage errors
    }
  };

  const handleAuthChoice = (mode: "login" | "signup") => {
    if (pendingPlanName) persistPendingPlan(pendingPlanName);
    setAuthPromptOpen(false);
    navigate(mode === "signup" ? "/auth?mode=signup" : "/auth");
  };

  // Removed: previous auto-resume useEffect that reopened the checkout modal after
  // login/signup. The chosen plan now travels as signup metadata and the DB trigger
  // creates the trial atomically. Checkout is reserved for post-trial conversion.




  const handleConfirmCheckout = async (collected?: BillingInput) => {
    if (!selectedPlano) return;
    if (!nome.trim()) {
      toast.error("Preencha todos os campos para continuar.");
      return;
    }

    setSubmitting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        toast.error("Sessão expirada. Faça login novamente.");
        navigate("/auth");
        return;
      }

      const missing = collected ? [] : await loadOwnDocument();
      if (missing.length) {
        setDocGroups(missing);
        setDocError(null);
        setDocOpen(true);
        return;
      }
      const { data, error } = await supabase.functions.invoke("create-checkout", {
        body: { plano: selectedPlano, nome, ciclo: isAnnual ? "anual" : "mensal", ...(collected ?? {}) },
      });

      if (error) {
        toast.error(error.message || "Erro ao criar assinatura.");
        return;
      }
      if (isDocumentReason(data)) {
        const group = billingGroupForReason(data);
        if (group) setDocGroups((prev) => [...new Set([...(collected ? prev : missing), group])]);
        setDocError(data?.message ?? null);
        setDocOpen(true);
        return;
      }
      setDocOpen(false);
      if (data?.reason === "cliente_indisponivel") {
        toast.error(data.message || "Não foi possível preparar o pagamento agora.");
        return;
      }
      // P26: multa de cancelamento pendente — mensagem própria com "Pagar multa".
      // Fica aberto, com aviso fixo e "Pagar multa" ao lado do botão de contratar.
      if (isPenaltyBlocked(data)) {
        setPenaltyValor(Number(data.valor ?? 0));
        return;
      }
      if (!data?.success || !data?.checkoutUrl) {
        toast.error(data?.error || "Não foi possível gerar o link de pagamento.");
        return;
      }

      window.open(data.checkoutUrl, "_blank");
      setCheckoutOpen(false);
    } catch (err) {
      toast.error((err as Error).message || "Erro inesperado.");
    } finally {
      setSubmitting(false);
    }
  };


  return (
    <section id="planos" className="pt-14 sm:pt-20 pb-8 sm:pb-12 bg-surface-1 relative overflow-hidden scroll-mt-24">
      <div className="absolute top-0 right-0 w-96 h-96 bg-ivero-purple/6 rounded-full blur-3xl" />
      <div className="absolute bottom-0 left-0 w-96 h-96 bg-accent/4 rounded-full blur-3xl" />

      <div className="container mx-auto px-4 sm:px-6 relative z-10">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="text-center mb-8 sm:mb-10"
        >
          <h2 className="font-display text-3xl sm:text-4xl md:text-5xl font-bold mb-6 sm:mb-8">
            <span className="text-foreground">{PRICING_COPY.headline.before}</span>
            <span className="text-gradient">{PRICING_COPY.headline.highlight}</span>
          </h2>

          {/* Toggle mensal/anual */}
          <div className="inline-flex items-center gap-3 bg-white border border-ivero-purple/20 rounded-full p-1.5 shadow-sm">
            <button
              onClick={() => setIsAnnual(false)}
              className={`text-sm font-medium px-4 sm:px-5 py-2 rounded-full transition-all duration-200 ${
                !isAnnual
                  ? "bg-ivero-gradient text-primary-foreground shadow-md"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Mensal
            </button>
            <button
              onClick={() => setIsAnnual(true)}
              className={`text-sm font-medium px-4 sm:px-5 py-2 rounded-full transition-all duration-200 flex items-center gap-2 ${
                isAnnual
                  ? "bg-ivero-gradient text-primary-foreground shadow-md"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Anual
              <span className={`text-[11px] font-extrabold px-2 py-0.5 rounded-full shadow-sm ${
                isAnnual
                  ? "bg-white text-accent"
                  : "bg-accent text-white"
              }`}>
                -20%
              </span>
            </button>
          </div>
        </motion.div>

        {/* Cards — 1 col mobile, 2 col tablet, 3 col desktop */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4 max-w-4xl mx-auto items-stretch">
          {PLANOS_ARRAY.map((plan, index) => {
            const price = isAnnual ? formatBRL(plan.annualPrice) : formatBRL(plan.monthlyPrice);
            const saving = annualSavingBRL(plan.key);

            return (
              <motion.div
                key={plan.name}
                initial={{ opacity: 0, y: 24, scale: 0.97 }}
                whileInView={{ opacity: 1, y: 0, scale: 1 }}
                viewport={{ once: true, margin: "-80px" }}
                transition={{ type: "spring", stiffness: 80, damping: 20, delay: index * 0.12 }}
                whileHover={{
                  scale: 1.03,
                  transition: { duration: 0.2 },
                }}
                className={`group relative flex flex-col rounded-2xl border transition-all duration-300 overflow-hidden cursor-pointer ${
                  plan.highlighted
                    ? "border-accent/60 bg-white shadow-xl shadow-accent/10 sm:scale-[1.02] hover:border-accent hover:shadow-accent/20"
                    : "border-ivero-purple/20 bg-white hover:border-ivero-purple/50 hover:shadow-lg hover:shadow-ivero-purple/10"
                }`}
              >
                {/* Brilho de borda no hover */}
                <div className={`absolute inset-0 rounded-2xl opacity-0 group-hover:opacity-100 transition-opacity duration-300 pointer-events-none ${
                  plan.highlighted
                    ? "shadow-[inset_0_0_20px_hsl(var(--accent)/0.10)]"
                    : "shadow-[inset_0_0_20px_hsl(var(--ivero-purple-light)/0.08)]"
                }`} />

                {/* Badge */}
                <div className={`text-center text-xs font-bold uppercase tracking-wider py-2 px-4 ${
                  plan.badge
                    ? plan.highlighted
                      ? "bg-ivero-gradient text-primary-foreground"
                      : "bg-ivero-purple/10 text-ivero-purple"
                    : "opacity-0 pointer-events-none"
                }`}>
                  {plan.badge ?? "‌"}
                </div>

                <div className="flex flex-col flex-1">
                  {/* Plan header */}
                  <div className={`relative px-4 sm:px-5 pt-3 sm:pt-4 pb-3 mb-1 overflow-hidden ${
                    plan.highlighted
                      ? "bg-gradient-to-br from-accent/12 via-accent/4 to-white"
                      : "bg-gradient-to-br from-ivero-purple/10 via-ivero-purple/3 to-white"
                  }`}>
                    <div className={`absolute -top-4 -left-4 w-20 h-20 rounded-full blur-2xl opacity-40 ${
                      plan.highlighted ? "bg-accent" : "bg-ivero-purple-light"
                    }`} />

                    <div className="relative flex items-center gap-2 mb-1.5 sm:mb-2">
                      {plan.highlighted && (
                        <span className="w-2 h-2 rounded-full bg-accent animate-pulse shrink-0 shadow-[0_0_8px_hsl(var(--accent))]" />
                      )}
                      <h3 className={`font-display text-lg sm:text-xl font-black tracking-widest uppercase leading-none ${
                        plan.highlighted ? "text-accent" : "text-ivero-purple"
                      }`}>
                        {plan.name}
                      </h3>
                    </div>

                    <p className="relative text-xs sm:text-[13px] leading-snug font-semibold text-foreground/80 min-h-[28px] sm:min-h-[30px]">
                      {plan.tagline}
                    </p>

                    <div className={`absolute bottom-0 left-0 right-0 h-px ${
                      plan.highlighted
                        ? "bg-gradient-to-r from-accent via-accent/40 to-transparent"
                        : "bg-gradient-to-r from-ivero-purple-light/60 via-ivero-purple/20 to-transparent"
                    }`} />
                  </div>

                  <div className="px-4 sm:px-5 pt-3 sm:pt-4 pb-4 sm:pb-5 flex flex-col flex-1">
                    {/* Preço */}
                    <div className="mb-3 min-h-[48px] sm:min-h-[52px] flex flex-col justify-start gap-1">
                      <motion.div
                        key={price}
                        initial={{ opacity: 0, y: -6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.2 }}
                        className="flex items-baseline gap-1"
                      >
                        <span className="font-display text-2xl sm:text-[1.75rem] font-bold text-foreground leading-none tracking-tight">
                          {price}
                        </span>
                        <span className="text-muted-foreground text-xs font-medium">/mês</span>
                      </motion.div>
                      {isAnnual && (
                        <span className="inline-flex items-center gap-1 self-start px-2 py-0.5 rounded-md bg-accent/10 border border-accent/20 text-accent text-[11px] sm:text-xs font-semibold">
                          Economia de {saving}/ano
                        </span>
                      )}
                    </div>

                    {/* Métricas-chave — grid 2x2 */}
                    <div className="grid grid-cols-2 gap-2 mb-3 p-2 sm:p-2.5 rounded-xl border border-accent/15 bg-accent/3">
                      {plan.metrics.map((metric) => {
                        const Icon = METRIC_ICON[metric.label] ?? Cpu;
                        return (
                          <div key={metric.label} className="flex flex-col items-center text-center gap-0.5 py-1 sm:py-1.5">
                            <Icon className={`w-4 h-4 mb-0.5 ${plan.highlighted ? "text-accent" : "text-ivero-purple-light"}`} />
                            <span className="text-sm sm:text-base font-bold leading-none text-foreground">
                              {metric.value}
                            </span>
                            <span className="text-[10px] sm:text-[11px] text-muted-foreground leading-tight">
                               {metric.label}
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    {/* Diferenciais — minimal e tipográfico */}
                    <div className="flex-1 flex flex-col mb-3">
                      <div className={`h-px w-full mb-2 ${
                        plan.highlighted
                          ? "bg-gradient-to-r from-accent/40 via-accent/15 to-transparent"
                          : "bg-gradient-to-r from-ivero-purple/30 via-ivero-purple/10 to-transparent"
                      }`} />

                      {plan.inheritsFrom && (
                        <p className="text-[10px] sm:text-[11px] font-medium text-muted-foreground mb-2 leading-none">
                          Tudo do <span className="font-bold text-accent">{plan.inheritsFrom}</span> e mais:
                        </p>
                      )}

                      <ul className="space-y-1">
                        {plan.highlights.map((highlight) => (
                          <li key={highlight} className="flex items-start gap-2 text-[13px] leading-snug text-foreground font-semibold">
                            <Check className="text-accent shrink-0 h-3.5 w-3.5 mt-0.5" />
                            <span>{highlight}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <Button
                      variant="hero"
                      size="sm"
                      className="w-full mt-auto text-xs py-3"
                      onClick={() => handlePlanClick(plan.name)}
                    >
                      {CTA_BY_PLAN[plan.key]}
                    </Button>

                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>


        {/* Selo de garantia Ivero */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-60px" }}
          transition={{ duration: 0.5, delay: 0.15 }}
          className="mt-10 sm:mt-12 max-w-7xl mx-auto"
        >
          <div className="relative rounded-2xl border border-ivero-purple/20 bg-gradient-to-br from-ivero-purple/5 via-white to-accent/5 shadow-lg shadow-ivero-purple/5 overflow-hidden">
            {/* Faixa superior gradiente */}
            <div className="absolute top-0 left-0 right-0 h-[2px] bg-ivero-gradient" />

            {/* Glows decorativos */}
            <div className="absolute -top-16 -left-16 w-48 h-48 bg-ivero-purple/10 rounded-full blur-3xl pointer-events-none" />
            <div className="absolute -bottom-16 -right-16 w-48 h-48 bg-accent/10 rounded-full blur-3xl pointer-events-none" />

            <div className="relative px-5 sm:px-8 py-5 sm:py-6">

              <div className="flex flex-col lg:flex-row lg:items-center gap-5 lg:gap-8">
                {/* Header compacto */}
                <div className="flex items-center gap-3 lg:shrink-0 lg:border-r lg:border-ivero-purple/15 lg:pr-8">
                  <div className="w-10 h-10 rounded-full bg-ivero-gradient flex items-center justify-center shadow-md shadow-ivero-purple/30 shrink-0">
                    <ShieldCheck className="w-5 h-5 text-primary-foreground" strokeWidth={2.5} />
                  </div>
                  <h3 className="font-display text-sm sm:text-base font-bold text-foreground tracking-tight leading-tight">
                    {PRICING_COPY.guarantee.titleBefore.trimEnd()}<br className="hidden lg:block" />{" "}
                    <span className="text-gradient">{PRICING_COPY.guarantee.titleHighlight}</span>
                  </h3>
                </div>

                {/* Grid horizontal de benefícios */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3 flex-1">
                  {PRICING_COPY.guarantee.benefits.map((label, i) => {
                    const Icon = GUARANTEE_ICONS[i] ?? Gauge;
                    return (
                      <div
                        key={label}
                        className="flex items-center gap-2 px-3 py-2.5 rounded-lg bg-white/60 border border-ivero-purple/10"
                      >
                        <Icon className="w-3.5 h-3.5 text-accent shrink-0" strokeWidth={2.25} />
                        <span className="text-[11px] sm:text-xs font-medium text-foreground/85 leading-tight">
                          {label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Faixa inferior */}
              <div className="mt-5 pt-4 border-t border-ivero-purple/10">
                <p className="text-center text-[10px] sm:text-[11px] uppercase tracking-[0.15em] font-semibold text-muted-foreground">
                  {PRICING_COPY.guarantee.footnoteParts.map((part, i) => (
                    <span key={part}>
                      {i > 0 && <span className="text-accent"> • </span>}
                      {part}
                    </span>
                  ))}
                </p>
              </div>
            </div>
          </div>
        </motion.div>

        {/* Bloco agências e consultorias */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-60px" }}
          transition={{ duration: 0.5, delay: 0.1 }}
          className="mt-6 sm:mt-8 max-w-7xl mx-auto"
        >
          {/* Borda em gradiente: wrapper colorido de 3px com interior claro + glow suave */}
          <div className="relative rounded-2xl bg-ivero-gradient p-[3px] shadow-xl shadow-ivero-purple/25">
            <div className="pointer-events-none absolute -inset-1 rounded-2xl bg-ivero-gradient opacity-20 blur-lg -z-10" />
            <div className="relative overflow-hidden rounded-[13px] bg-white p-5 sm:p-7">
              <div className="flex flex-col lg:flex-row lg:items-center gap-5 lg:gap-8">
                <div className="flex-1">
                  <span className="inline-flex items-center gap-1.5 text-xs sm:text-[13px] uppercase tracking-[0.14em] font-bold px-2.5 py-1 rounded-full bg-ivero-purple/10 text-ivero-purple">
                    <Building2 className="w-3.5 h-3.5" strokeWidth={2.5} />
                    {AGENCY_COPY.badge}
                  </span>
                  <h3 className="font-display text-xl sm:text-2xl font-bold text-foreground mt-3">
                    {AGENCY_COPY.title}
                  </h3>
                  <p className="text-base text-muted-foreground mt-3 max-w-none lg:whitespace-nowrap">
                    {AGENCY_COPY.description}
                  </p>
                  <ul className="mt-4 grid sm:grid-cols-3 gap-2.5">
                    {AGENCY_COPY.bullets.map((b) => (
                      <li key={b} className="flex items-start gap-2 text-sm sm:text-base text-foreground/80">
                        <Check className="w-4 h-4 text-ivero-pink shrink-0 mt-0.5" strokeWidth={2.5} />
                        {b}
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="flex flex-col gap-3 lg:w-72 lg:shrink-0">
                  <Button variant="hero" asChild className="w-full h-auto min-h-12 py-3 px-4 whitespace-normal text-center leading-snug text-sm sm:text-base">
                    <a href="/auth?mode=signup&tipo=agencia">{AGENCY_COPY.signupLabel}</a>
                  </Button>
                  <div className="rounded-full bg-ivero-gradient p-[2px] shadow-lg">
                    <a
                      href={getAgencyWhatsappUrl(AGENCY_COPY.whatsappMessage)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block w-full h-auto min-h-12 py-3 px-4 whitespace-normal text-center leading-snug text-sm sm:text-base rounded-full bg-white text-ivero-purple font-semibold"
                    >
                      {AGENCY_COPY.whatsappLabel}
                    </a>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </motion.div>

      </div>

      <Dialog
        open={checkoutOpen}
        onOpenChange={(open) => {
          if (submitting) return;
          setCheckoutOpen(open);
          if (!open) setPenaltyValor(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Confirmar assinatura</DialogTitle>
            <DialogDescription>
              Preencha seus dados para gerar o link de pagamento do plano selecionado.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="checkout-nome">Nome completo</Label>
              <Input
                id="checkout-nome"
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                placeholder="Seu nome completo"
                disabled={submitting}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="checkout-email">E-mail</Label>
              <Input
                id="checkout-email"
                type="email"
                value={email}
                readOnly
                aria-describedby="checkout-email-hint"
                placeholder="seu@email.com"
                disabled={submitting}
              />
              <p id="checkout-email-hint" className="text-xs text-muted-foreground">É o e-mail da sua conta.</p>
            </div>
          </div>
          {penaltyValor !== null && <PenaltyBlockedNotice valor={penaltyValor} />}
          <DialogFooter>
            <Button onClick={() => handleConfirmCheckout()} disabled={submitting} className="w-full">
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Gerando link...
                </>
              ) : (
                "Assinar agora"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <CpfCnpjDialog
        open={docOpen}
        loading={submitting}
        initialError={docError}
        groups={docGroups}
        onConfirm={(digits) => handleConfirmCheckout(digits)}
        onCancel={() => setDocOpen(false)}
      />

      <Dialog open={authPromptOpen} onOpenChange={setAuthPromptOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Para assinar, escolha uma opção</DialogTitle>
            <DialogDescription>
              Você precisa estar autenticado para continuar com a assinatura.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3 pt-2">
            <Button
              variant="outline"
              onClick={() => handleAuthChoice("login")}
              className="w-full"
            >
              Já tenho conta
            </Button>
            <Button
              variant="hero"
              onClick={() => handleAuthChoice("signup")}
              className="w-full"
            >
              Criar conta
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
};



export default InvestSection;
