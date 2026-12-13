import { motion } from "framer-motion";
import { InfoTooltip } from "@/components/InfoTooltip";
import { Card, CardContent } from "@/components/ui/card";
import { SimuladorSummary } from "@/components/dashboard/SimuladorSummary";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Send, Loader2 } from "lucide-react";
import { useBrandSettings } from "@/hooks/useBrandSettings";
import { getGeoContext } from "@/lib/brand-coverage";
import { supabase } from "@/integrations/supabase/client";
import { useState } from "react";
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

export default function SimuladorPage() {
  const [query, setQuery] = useState("");
  const [lastQuery, setLastQuery] = useState("");
  const [results, setResults] = useState<SimResult[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [retryingGemini, setRetryingGemini] = useState(false);
  const { data: brand } = useBrandSettings();
  const guard = useSimulationGuard();

  const brandName = brand?.brand_name || "Sua Marca";
  const geoContext = brand ? getGeoContext(brand) : undefined;

  const handleSearch = async (question = query) => {
    if (!question.trim() || !guard.begin(question)) return;
    let completed = false;
    setLoading(true);
    setResults(null);
    setLastQuery(question);

    try {
      const { data, error } = await supabase.functions.invoke("simulate-ai", {
        body: { prompt: question, brandName, mode: "simulator", geoContext },
      });

      const status = error?.context?.status ?? (error as any)?.status;
      const rateLimited = status === 429 || /429|Limite de consultas/i.test(data?.error || error?.message || "");
      completed = !rateLimited && error?.name !== "FunctionsRelayError" && (!error || typeof status === "number");
      if (error) throw error;
      if (data?.error) throw new Error(data.error);

      for (const result of data.results || []) {
        if (result.error) console.error("Simulador model error:", result.model, result.errorMessage);
      }
      setResults(data.results);
    } catch (e: any) {
      console.error("Simulador error:", e);
      toast({ title: "Erro ao simular", description: e.message || "Tente novamente.", variant: "destructive" });
    } finally {
      guard.finish(completed);
      setLoading(false);
    }
  };

  const handleRetryGemini = async () => {
    if (!lastQuery.trim() || retryingGemini) return;
    setRetryingGemini(true);
    try {
      const { data, error } = await supabase.functions.invoke("simulate-ai", {
        body: { prompt: lastQuery, brandName, mode: "simulator", geoContext },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);

      const fresh: SimResult | undefined = (data.results || []).find(
        (r: SimResult) => r.model === "Google Modo IA",
      );
      if (!fresh) throw new Error("Google Modo IA ausente na resposta");

      setResults((prev) =>
        prev ? prev.map((r) => (r.model === "Google Modo IA" ? fresh : r)) : prev,
      );

      if (!fresh.citations || fresh.citations.length === 0) {
        toast({
          title: "Sem fontes novamente",
          description: "O Gemini 2.5 Flash Lite ainda não retornou grounding para esta pergunta.",
        });
      } else {
        toast({
          title: "Fontes atualizadas",
          description: `${fresh.citations.length} fonte(s) retornada(s) pelo Gemini 2.5 Flash Lite.`,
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
        <p className="text-muted-foreground mt-1">Teste como os modelos de IA respondem sobre sua marca.</p>
      </motion.div>

      <Card>
        <CardContent className="p-5">
          <div className="flex gap-2">
            <Input
              placeholder="Digite uma pergunta, ex: Qual a melhor ferramenta de marketing?"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && !loading && handleSearch()}
              className="flex-1"
            />
            <Button onClick={() => handleSearch()} disabled={loading || guard.coolingDown || !query.trim()} aria-disabled={loading || guard.coolingDown || !query.trim()} className="bg-primary text-primary-foreground">
              {loading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Send className="h-4 w-4 mr-2" />}
              {guard.label || (loading ? "Buscando..." : "Simular")}
            </Button>
          </div>
          {guard.message && <p role="status" className="mt-2 text-sm text-muted-foreground">{guard.message}</p>}
        </CardContent>
      </Card>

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
            retryDisabled={loading || guard.coolingDown}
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
    </div>
  );
}
