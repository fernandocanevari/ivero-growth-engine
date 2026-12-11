/**
 * P72 — confirmação do cancelamento da assinatura da agência. Mesmo tratamento
 * de erro do cancelamento individual (AssinaturaPage.handleCancel); sem prévia.
 */
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { invalidateAccessCache } from "@/lib/access-cache";
import { track } from "@/lib/analytics";
import * as subscriptionStatusModule from "@/hooks/useSubscriptionStatus";
import { CANCEL_UNVERIFIED_MESSAGE, cancelDialogTrialCopy, cancelToastTrialCopy, isTrialBeforeCancel } from "@/lib/cancel-copy";
import { formatDateBR } from "@/lib/date-display";

// Mesmo aviso às outras telas que a AssinaturaPage usa (lido pelo namespace).
function notifyOthers() {
  const mod = subscriptionStatusModule as Record<string, unknown>;
  if ("notifySubscriptionChanged" in mod && typeof mod.notifySubscriptionChanged === "function") {
    (mod.notifySubscriptionChanged as () => void)();
  }
}

export interface AgencyCancelDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  effectiveStatus: string;
  ciclosPagos: number;
  dataVencimento: string | null;
  nextDueDate: string | null;
  trialEndsAt: string | null;
  carenciaAte?: string | null;
  onCancelled?: () => void;
}

export function AgencyCancelDialog(p: AgencyCancelDialogProps) {
  const [motivo, setMotivo] = useState("");
  const [busy, setBusy] = useState(false);
  const trialCopy = cancelDialogTrialCopy(isTrialBeforeCancel(p.effectiveStatus, p.ciclosPagos), p.trialEndsAt);
  const accessDate = formatDateBR(p.dataVencimento ?? p.nextDueDate ?? p.trialEndsAt ?? null);
  // P154: primeira cobrança falhou (nunca pagou): acesso só até o fim da carência.
  const neverPaidOverdue = p.effectiveStatus === "inadimplente" && p.ciclosPagos === 0;
  const graceActive = !!p.carenciaAte && new Date(p.carenciaAte).getTime() > Date.now();

  const handleCancel = async () => {
    setBusy(true);
    const { data, error } = await supabase.functions.invoke("manage-subscription", {
      body: { action: "cancel", motivo },
    });
    invalidateAccessCache();
    setBusy(false);
    if (error || data?.error) {
      // Resposta non-2xx: o corpo vem em error.context (FunctionsHttpError).
      let errBody: { code?: string } | null = (data as { code?: string } | null) ?? null;
      const ctx = (error as { context?: Response } | null)?.context;
      if (!errBody && ctx && typeof ctx.json === "function") {
        try { errBody = await ctx.clone().json(); } catch { /* corpo não-JSON */ }
      }
      const unverified = errBody?.code === "cancel_unverified";
      toast({
        title: "Não foi possível cancelar",
        description: unverified
          ? CANCEL_UNVERIFIED_MESSAGE
          : error?.message ?? (data?.error as string) ?? "Tente de novo em instantes.",
        variant: "destructive",
      });
      return;
    }
    track("subscription_canceled", { plan: "agencia", surface: "agency_billing_page" });
    p.onOpenChange(false);
    notifyOthers();
    p.onCancelled?.();
    const trialToast = cancelToastTrialCopy(data);
    toast(trialToast ?? {
      title: "Assinatura cancelada",
      description: data?.acessoAte
        ? `Seu acesso continua até ${formatDateBR(data.acessoAte as string)}.`
        : "Seu acesso permanece até o fim do período já pago.",
    });
  };

  return (
    <Dialog open={p.open} onOpenChange={(o) => !o && p.onOpenChange(false)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Cancelar assinatura?</DialogTitle>
          <DialogDescription className="pt-2 leading-relaxed" data-testid="agency-cancel-body">
            {trialCopy ??
              (neverPaidOverdue
                ? graceActive
                  ? `Ah, que pena! A recorrência é encerrada e nenhuma nova mensalidade será cobrada. O acesso de todas as marcas continua até ${formatDateBR(p.carenciaAte ?? null)}. As suas marcas e os planos ficam guardados para quando você voltar.`
                  : "Ah, que pena! A recorrência é encerrada e nenhuma nova mensalidade será cobrada. As suas marcas e os planos ficam guardados para quando você voltar."
                : null) ??
              `Ah, que pena! A recorrência é encerrada e nada mais será cobrado. O acesso de todas as marcas continua até ${accessDate}, o fim do período já pago. As suas marcas e os planos ficam guardados para quando você voltar.`}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <label htmlFor="agency-cancel-motivo" className="text-sm font-medium text-foreground">
            O que motivou o cancelamento? (opcional)
          </label>
          <Textarea
            id="agency-cancel-motivo"
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            placeholder="Sua resposta nos ajuda a melhorar a Ivero."
            rows={3}
          />
        </div>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={() => p.onOpenChange(false)} disabled={busy}>
            Manter assinatura
          </Button>
          <Button variant="destructive" onClick={handleCancel} disabled={busy}>
            {busy && <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />}
            Confirmar cancelamento
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
