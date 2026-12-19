import { motion } from "framer-motion";
import { InfoTooltip } from "@/components/InfoTooltip";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { SimuladorSummary } from "@/components/dashboard/SimuladorSummary";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { AlertTriangle, Send, Loader2 } from "lucide-react";
import { useBrandSettings } from "@/hooks/useBrandSettings";
import { getGeoContext } from "@/lib/brand-coverage";
import { supabase } from "@/integrations/supabase/client";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/hooks/use-toast";
import { useSimulationGuard } from "@/hooks/useSimulationGuard";

interface Citation {
  title: string;
  uri: string;
}

interface SimResult {
  model: string;
  response: string;
  mentionsBrand: boolean;
  error?: boolean;
  errorMessage?: string;
  citations?: Citation[];
}

interface SimulationQuota {
  limit: number | null;
  used: number;
  remaining: number | null;
  resets_at: string | null;
  next_release_count: number;
  engines_count: number;
  plano: string | null;
  charged?: number;
}

function quotaExceededMessage(payload: any): string {
  const needed = Number(payload?.needed);
  const remaining = Number(payload?.remaining);
  if (!Number.isFinite(needed) || !Number.isFinite(remaining)) {
    return "Não há simulações suficientes para esta consulta.";
  }
  const base = `Restam ${remaining} ${remaining === 1 ? "simulação" : "simulações"} e esta consulta usa ${needed}.`;
  return payload?.resets_at ? `${base} Em ${resetDay(payload.resets_at)} libera mais simulações.` : base;
}

async function readErrorPayload(data: any, error: any) {
  let payload = data;
  if (!payload && typeof error?.context?.clone === "function") {
    try { payload = await error.context.clone().json(); } catch { /* response without JSON */ }
  }
  const code = payload?.error;
  const messages: Record<string, string> = {
    rate_limit_exceeded: "Limite de consultas atingido. Tente novamente em alguns minutos.",
    quota_exceeded: "Não há simulações suficientes para esta consulta.",
    login_required: "Entre na sua conta para fazer uma consulta.",
    plan_required: "Não encontramos um plano válido para esta conta. Revise sua assinatura.",
  };
  const message = code === "quota_exceeded"
    ? quotaExceededMessage(payload)
    : messages[code] || payload?.message || error?.message || "Tente novamente.";
  return { code, message };
}

function resetDay(value: string) {
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" }).format(new Date(value));
}

export default function SimuladorPage() {
  const [query, setQuery] = useState("");
  const [lastQuery, setLastQuery] = useState("");
  const [results, setResults] = useState<SimResult[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [retryingGemini, setRetryingGemini] = useState(false);
  const { data: brand } = useBrandSettings();
  const guard = useSimulationGuard();
  const queryClient = useQueryClient();
  const quotaKey = ["simulation-quota", brand?.id ?? "individual"] as const;
  const { data: quota } = useQuery({
    queryKey: quotaKey,
    enabled: brand !== undefined,
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await (supabase.rpc as any)("get_simulation_quota", { p_brand_id: brand?.id ?? null });
      if (error) throw error;
      return (data ?? null) as SimulationQuota | null;
    },
  });

  const brandName = brand?.brand_name || "Sua Marca";
  const geoContext = brand ? getGeoContext(brand) : undefined;
  const enginesCount = quota?.engines_count ?? 0;
  const remaining = quota?.remaining ?? null;
  const quotaExceeded = remaining !== null && enginesCount > 0 && remaining < enginesCount;
  const releaseDate = quota?.resets_at ? resetDay(quota.resets_at) : null;
  const nextReleaseCount = quota?.next_release_count ?? 0;
  const quotaMessage = !quota || remaining === null ? null : remaining === 0
    ? `Você usou todas as simulações dos últimos 30 dias.${releaseDate ? ` Em ${releaseDate} libera mais ${nextReleaseCount} ${nextReleaseCount === 1 ? "simulação" : "simulações"}.` : ""}`
    : quotaExceeded
      ? `Restam ${remaining} ${remaining === 1 ? "simulação" : "simulações"} e esta consulta usa ${enginesCount}.${releaseDate ? ` Em ${releaseDate} libera mais simulações.` : ""}`
      : `Esta consulta usa ${enginesCount} ${enginesCount === 1 ? "simulação" : "simulações"} (uma por IA). Restam ${remaining} das suas ${quota.limit} simulações dos últimos 30 dias.`;
  const quotaFootnote = !quota || remaining === null ? null
    : `Esta consulta usa ${enginesCount} ${enginesCount === 1 ? "simulação" : "simulações"} (uma por IA). Restam ${remaining} das suas ${quota.limit} simulações dos últimos 30 dias.`;

  const handleSearch = async (question = query) => {
    if (!question.trim() || quotaExceeded || !guard.begin(question)) return;
    let completed = false;
    setLoading(true);
    setResults(null);
    setLastQuery(question);

    try {
      const { data, error } = await supabase.functions.invoke("simulate-ai", {
        body: { prompt: question, brandName, mode: "simulator", geoContext, brandId: brand?.id ?? null },
      });

      const status = error?.context?.status ?? (error as any)?.status;
      const failure = await readErrorPayload(data, error);
      completed = failure.code !== "quota_exceeded" && failure.code !== "rate_limit_exceeded" && error?.name !== "FunctionsRelayError" && (!error || typeof status === "number");
      if (error || data?.error) throw new Error(failure.message);

      for (const result of data.results || []) {
        if (result.error) console.error("Simulador model error:", result.model, result.errorMessage);
      }
      setResults(data.results);
      if (data.quota) queryClient.setQueryData(quotaKey, data.quota);
    } catch (e: any) {
      console.error("Simulador error:", e);
      toast({ title: "Erro ao simular", description: e.message || "Tente novamente.", variant: "destructive" });
    } finally {
      guard.finish(completed);
      setLoading(false);
    }
  };

  const handleRetryGemini = async () => {
    if (!lastQuery.trim() || retryingGemini || quotaExceeded) return;
    setRetryingGemini(true);
    try {
      const { data, error } = await supabase.functions.invoke("simulate-ai", {
        body: { prompt: lastQuery, brandName, mode: "simulator", geoContext, brandId: brand?.id ?? null },
      });
      const failure = await readErrorPayload(data, error);
      if (error || data?.error) throw new Error(failure.message);
      if (data.quota) queryClient.setQueryData(quotaKey, data.quota);

      const fresh: SimResult | undefined = (data.results || []).find(
        (r: SimResult) => r.model === "Google Modo IA",
      );
      if (!fresh) throw new Error("Gemini +Google ausente na resposta");

      setResults((prev) =>
        prev ? prev.map((r) => (r.model === "Google Modo IA" ? fresh : r)) : prev,
      );

      if (!fresh.citations || fresh.citations.length === 0) {
        toast({
          title: "Sem fontes novamente",
          description: "O Gemini +Google ainda não trouxe resposta para esta pergunta.",
        });
      } else {
        toast({
          title: "Fontes atualizadas",
          description: `${fresh.citations.length} fonte(s) retornada(s) pelo Gemini +Google.`,
        });
      }
    } catch (e: any) {
      console.error("Retry Gemini error:", e);
      toast({ title: "Erro ao tentar novamente", description: e.message || "Tente em alguns segundos.", variant: "destructive" });
    } finally {
      setRetryingGemini(false);
    }
  };

  return (
    <div className="space-y-6 max-w-6xl">
      <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}>
        <h1 className="text-2xl font-bold font-display text-foreground flex items-center">Simulador de Influência em IA <InfoTooltip text="Simule perguntas reais e veja se as IAs recomendam sua marca. Ideal para testar narrativas antes de lançar campanhas e ajustar seu posicionamento." /></h1>
        <p className="text-muted-foreground mt-1">Teste como os modelos de IA respondem sobre sua marca.{quotaFootnote ? " (*)" : ""}</p>
      </motion.div>

      <Card data-testid="simulador-search-card">
        <CardContent className="p-5">
          <div className="flex gap-2">
            <Input
              placeholder="Digite uma pergunta, ex: Qual a melhor ferramenta de marketing?"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && !loading && !quotaExceeded && handleSearch()}
              className="flex-1"
            />
            <Button onClick={() => handleSearch()} disabled={loading || guard.coolingDown || !query.trim() || quotaExceeded} aria-disabled={loading || guard.coolingDown || !query.trim() || quotaExceeded} className="bg-primary text-primary-foreground">
              {loading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Send className="h-4 w-4 mr-2" />}
              {guard.label || (loading ? "Buscando..." : "Simular")}
            </Button>
          </div>
          {guard.message && <p role="status" className="mt-2 text-sm text-muted-foreground">{guard.message}</p>}
        </CardContent>
      </Card>

      {quotaExceeded && quotaMessage && (
        <Alert data-testid="simulador-quota-warning" className="border-amber-300 bg-amber-50 text-amber-900">
          <AlertTriangle className="h-4 w-4 text-amber-700" aria-hidden="true" />
          <AlertDescription>{quotaMessage}</AlertDescription>
        </Alert>
      )}

      {results && (
        <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}>
          <SimuladorSummary
            key={lastQuery}
            brand={brandName}
            rows={results.map((r) => ({
              name: r.model,
              answered: !r.error && !!r.response?.trim(),
              mentioned: r.mentionsBrand,
              text: r.response,
              pages: r.citations,
            }))}
            onRetry={() => handleSearch(lastQuery)}
            retryDisabled={loading || guard.coolingDown || quotaExceeded}
            retryLabel={guard.label}
          />
        </motion.div>
      )}

      {loading && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4" aria-busy="true" aria-live="polite">
          {Array.from({ length: 4 }).map((_, i) => (
            <Card key={i}>
              <CardContent className="p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-5 w-20 rounded-full" />
                </div>
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-11/12" />
                <Skeleton className="h-3 w-9/12" />
                {i === 3 && (
                  <div className="pt-3 mt-3 border-t border-border space-y-2">
                    <div className="flex items-center gap-2">
                      <Skeleton className="h-3 w-3 rounded-full" />
                      <Skeleton className="h-3 w-32" />
                      <Skeleton className="h-4 w-24 rounded-full" />
                    </div>
                    <Skeleton className="h-10 w-full rounded-md" />
                    <Skeleton className="h-10 w-full rounded-md" />
                    <Skeleton className="h-10 w-5/6 rounded-md" />
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {!results && !loading && (
        <div className="text-center py-16 text-muted-foreground">
          <p className="text-lg">Digite uma pergunta para ver como as IAs respondem</p>
          <p className="text-sm mt-1">Descubra se sua marca está sendo recomendada</p>
        </div>
      )}

      {quotaFootnote && (
        <p data-testid="simulador-quota-footnote" className="text-xs leading-relaxed text-muted-foreground">
          (*) {quotaFootnote}
        </p>
      )}
    </div>
  );
}
