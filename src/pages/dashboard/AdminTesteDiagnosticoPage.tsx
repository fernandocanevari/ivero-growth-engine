import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Loader2, ShieldAlert } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useUserRole } from "@/hooks/useUserRole";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";

const SITES = [{ key: "uniodonto", label: "Uniodonto" }, { key: "sadia", label: "Sadia" }] as const;
const MODELS = ["gpt-4o-mini", "gpt-6-luna"] as const;
const PILLARS = [
  ["clareza", "Clareza"], ["autoridade", "Autoridade"], ["posicionamento", "Posicionamento"],
  ["conversao", "Conversão"], ["relevancia", "Relevância"],
] as const;

type TestResult = {
  model: typeof MODELS[number];
  run_index: number;
  finish_reason: string | null;
  json_parsed: boolean;
  pillars_complete: boolean;
  clareza_score: number | null;
  autoridade_score: number | null;
  posicionamento_score: number | null;
  conversao_score: number | null;
  relevancia_score: number | null;
  overall_score: number | null;
  input_tokens: number | null;
  output_tokens: number | null;
  reasoning_tokens: number | null;
  cost_usd: number;
  duration_ms: number;
  status: "ok" | "error" | "skipped_cap";
  error_message: string | null;
  raw_content: string;
};

type SiteRead = {
  site_key: string; origin: string;
  status: "ok" | "insufficient" | "inaccessible" | "busy" | "invalid_url";
  rule: string; rule_version: string; cached: boolean; read_at: string;
  home_words: number; total_words: number; credits_estimated: number; content_hash: string;
  pages: Array<{ url: string; kind: string; words: number; markdown: string; error?: string }>;
};

type TestResponse = {
  site: SiteRead;
  results: TestResult[];
  skipped_cap: Array<{ model: string; run_index: number }>;
  total_cost_usd: number;
  daily_cost_usd: number;
};

const money = (value: number) => `US$ ${value.toFixed(5).replace(".", ",")}`;
const numberOrDash = (value: number | null) => value === null ? "—" : value;

function spread(results: TestResult[], field: keyof TestResult) {
  const values = results
    .map((result) => result[field])
    .filter((value): value is number => typeof value === "number");
  return values.length ? Math.max(...values) - Math.min(...values) : null;
}

function RawAnswer({ result }: { result: TestResult }) {
  const [open, setOpen] = useState(false);
  if (!result.raw_content) return <span>—</span>;
  return (
    <div className="min-w-56">
      <Button type="button" variant="outline" size="sm" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        {open ? "Ocultar texto" : "Ver texto"}
      </Button>
      {open && <pre className="mt-3 max-h-80 max-w-xl overflow-auto whitespace-pre-wrap rounded-lg bg-muted p-3 text-xs">{result.raw_content}</pre>}
    </div>
  );
}

const READ_STATUS = {
  ok: "Lido", insufficient: "Texto insuficiente", inaccessible: "Não conseguiu abrir",
  busy: "Ocupado", invalid_url: "Endereço inválido",
};

function SiteCard({ site }: { site: SiteRead }) {
  return <section className="space-y-3 rounded-xl border border-border p-5">
    <h3 className="text-lg font-semibold">Leitura do site</h3>
    <p>{READ_STATUS[site.status]} · {site.rule === "home_only" ? "home só" : "home + páginas internas"}</p>
    <p className="text-sm text-muted-foreground">{site.origin} · {site.rule_version}</p>
    <p>Home: {site.home_words} palavras · Total: {site.total_words} palavras · Créditos estimados: {site.credits_estimated}</p>
    <p>{site.cached ? "da memória (24 h)" : "leitura nova"} · {new Date(site.read_at).toLocaleString("pt-BR")} · Hash: {site.content_hash.slice(0, 12)}</p>
    {site.status !== "ok" && <p role="status">Nenhum score foi feito: {READ_STATUS[site.status].toLowerCase()}. {site.status === "busy" ? "O serviço de leitura está ocupado; tente novamente mais tarde." : "Precisamos de texto disponível para comparar as respostas."}</p>}
    <ul className="space-y-3">{site.pages.map((page, index) => <li key={`${page.url}-${index}`} className="rounded-lg bg-muted/40 p-3">
      <p className="break-all">{page.url} · {page.kind === "home" ? "home" : "interna"} · {page.words} palavras</p>
      {page.error && <p className="text-sm">Página sem texto: {page.error}</p>}
      {page.markdown && !page.error && <details className="mt-2"><summary className="cursor-pointer text-sm font-medium">Ver texto lido</summary><pre className="mt-3 max-h-80 overflow-auto whitespace-pre-wrap text-xs">{page.markdown}</pre></details>}
    </li>)}</ul>
  </section>;
}

function SiteResults({ outcome }: { outcome: TestResponse }) {
  const results = outcome.results;
  return <div className="space-y-6">
          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Respostas por modelo e rodada</h2>
            <div className="overflow-x-auto rounded-xl border border-border">
              <Table>
                <TableHeader><TableRow>{[
                  "Modelo", "Rodada", "Situação", "JSON ok", "Pilares completos", "Score geral",
                  ...PILLARS.map(([, label]) => label), "Tokens de entrada", "Tokens de saída", "Raciocínio",
                  "Custo", "Duração", "Finish reason", "Texto da resposta",
                ].map((label) => <TableHead key={label}>{label}</TableHead>)}</TableRow></TableHeader>
                <TableBody>
                  {results.map((result) => (
                    <TableRow key={`${result.model}-${result.run_index}`}>
                      <TableCell className="font-medium">{result.model}</TableCell>
                      <TableCell>{result.run_index}</TableCell>
                      <TableCell>{result.status === "ok" ? "Concluída" : result.status === "skipped_cap" ? "Não feita (limite)" : "Erro"}</TableCell>
                      <TableCell>{result.json_parsed ? "Sim" : "Não"}</TableCell>
                      <TableCell>{result.pillars_complete ? "Sim" : "Não"}</TableCell>
                      <TableCell>{numberOrDash(result.overall_score)}</TableCell>
                      {PILLARS.map(([key]) => <TableCell key={key}>{numberOrDash(result[`${key}_score`])}</TableCell>)}
                      <TableCell>{numberOrDash(result.input_tokens)}</TableCell>
                      <TableCell>{numberOrDash(result.output_tokens)}</TableCell>
                      <TableCell>{numberOrDash(result.reasoning_tokens)}</TableCell>
                      <TableCell>{money(result.cost_usd)}</TableCell>
                      <TableCell>{(result.duration_ms / 1000).toFixed(1).replace(".", ",")} s</TableCell>
                      <TableCell>{result.finish_reason ?? "—"}</TableCell>
                      <TableCell><RawAnswer result={result} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <p className="text-sm font-medium">Custo total deste teste: {money(outcome.total_cost_usd)}</p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Variação (máximo − mínimo)</h2>
            <p className="text-sm text-muted-foreground">Quanto menor a variação entre rodadas, mais estável é o score.</p>
            <div className="overflow-x-auto rounded-xl border border-border">
              <Table>
                <TableHeader><TableRow>{["Modelo", "Score geral", ...PILLARS.map(([, label]) => label)].map((label) => <TableHead key={label}>{label}</TableHead>)}</TableRow></TableHeader>
                <TableBody>
                  {MODELS.map((model) => {
                    const modelResults = results.filter((result) => result.model === model);
                    return (
                      <TableRow key={model}>
                        <TableCell className="font-medium">{model}</TableCell>
                        <TableCell data-testid={`spread-${model}-overall`}>{numberOrDash(spread(modelResults, "overall_score"))}</TableCell>
                        {PILLARS.map(([key]) => <TableCell key={key} data-testid={`spread-${model}-${key}`}>{numberOrDash(spread(modelResults, `${key}_score`))}</TableCell>)}
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </section>
  </div>;
}

export default function AdminTesteDiagnosticoPage() {
  const { isAdmin, isLoading: roleLoading } = useUserRole();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [outcomes, setOutcomes] = useState<Record<string, TestResponse>>({});
  const [progress, setProgress] = useState<Record<string, string>>({});
  const [failures, setFailures] = useState<Record<string, string>>({});
  const test = useMutation({
    mutationFn: async () => {
      setOutcomes({}); setFailures({}); setProgress({});
      for (const site of SITES) {
        setProgress((value) => ({ ...value, [site.key]: `Lendo o site da ${site.label}... Comparando as respostas...` }));
        try {
          const { data, error } = await supabase.functions.invoke("diagnostic-model-test", {
            body: { siteKey: site.key, runs: 3 },
          });
          if (error || !data?.site) throw error ?? new Error("invalid_test_response");
          setOutcomes((value) => ({ ...value, [site.key]: data as TestResponse }));
          setProgress((value) => ({ ...value, [site.key]: "Teste concluído." }));
        } catch {
          setFailures((value) => ({ ...value, [site.key]: "Não foi possível concluir o teste deste site. Tente novamente em alguns minutos." }));
          setProgress((value) => ({ ...value, [site.key]: "Teste não concluído." }));
        }
      }
    },
  });

  if (roleLoading) return <p className="text-muted-foreground">Carregando...</p>;
  if (!isAdmin) {
    return <div className="flex h-64 flex-col items-center justify-center gap-3"><ShieldAlert className="h-10 w-10 text-destructive" /><p>Acesso restrito a administradores.</p></div>;
  }
  const responses = Object.values(outcomes);
  const totalCost = responses.reduce((sum, result) => sum + result.total_cost_usd, 0);
  const dailyCost = Math.max(0, ...responses.map((response) => response.daily_cost_usd));
  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Teste do Diagnóstico com o site</h1>
          <p className="max-w-3xl text-sm text-muted-foreground">Compara o modelo atual e o Luna lendo o texto dos sites da Uniodonto e da Sadia. Nada muda para os clientes.</p>
        </div>
        <Button onClick={() => setConfirmOpen(true)} disabled={test.isPending}>
          {test.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Rodar teste (até US$ 0,10 + até 6 créditos do Firecrawl)
        </Button>
      </div>
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Rodar a comparação agora?</AlertDialogTitle>
            <AlertDialogDescription>Este teste faz até 12 chamadas reais à OpenAI, com limite de US$ 0,10 para o dia, incluindo testes feitos antes hoje, e até 6 leituras reais de páginas no Firecrawl (cerca de 6 créditos). Nada é salvo para nenhum cliente.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => test.mutate()}>Confirmar e rodar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {!responses.length && !test.isPending && !Object.keys(failures).length && <p className="rounded-xl border border-dashed border-border p-8 text-center text-muted-foreground">Nenhum teste rodado nesta tela ainda.</p>}
      {SITES.map((site) => (outcomes[site.key] || progress[site.key] || failures[site.key]) && <section key={site.key} data-testid={`site-${site.key}`} className="space-y-6">
        <h2 className="text-xl font-semibold">{site.label}</h2>
        {progress[site.key] && <p role="status">{progress[site.key]}</p>}
        {failures[site.key] && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm">{failures[site.key]}</p>}
        {outcomes[site.key] && <>
          <SiteCard site={outcomes[site.key].site} />
          {outcomes[site.key].results.length > 0 && <SiteResults outcome={outcomes[site.key]} />}
        </>}
      </section>)}
      {responses.some((response) => response.skipped_cap.length > 0) && <p role="status">O limite diário de US$ 0,10 foi alcançado. As chamadas restantes não foram feitas.</p>}
      {responses.length > 0 && <p className="text-sm font-medium">Custo total dos dois sites: {money(totalCost)} · Custo diário informado: {money(dailyCost)} · Limite diário: US$ 0,10.</p>}
    </div>
  );
}
