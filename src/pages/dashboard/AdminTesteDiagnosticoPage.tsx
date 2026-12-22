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

const BRAND_NAME = "Uniodonto Centro Oeste Paulista";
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

type TestResponse = {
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

export default function AdminTesteDiagnosticoPage() {
  const { isAdmin, isLoading: roleLoading } = useUserRole();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [outcome, setOutcome] = useState<TestResponse | null>(null);
  const test = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke("diagnostic-model-test", {
        body: { brandName: BRAND_NAME, runs: 3 },
      });
      if (error) throw error;
      return data as TestResponse;
    },
    onSuccess: (result) => setOutcome(result),
  });

  if (roleLoading) return <p className="text-muted-foreground">Carregando...</p>;
  if (!isAdmin) {
    return <div className="flex h-64 flex-col items-center justify-center gap-3"><ShieldAlert className="h-10 w-10 text-destructive" /><p>Acesso restrito a administradores.</p></div>;
  }

  const results = outcome?.results ?? [];
  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Teste do Diagnóstico</h1>
          <p className="max-w-3xl text-sm text-muted-foreground">
            Comparação interna entre o modelo atual e o Luna, usando exatamente o pedido do Diagnóstico. Nada muda para os clientes.
          </p>
        </div>
        <Button onClick={() => setConfirmOpen(true)} disabled={test.isPending}>
          {test.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Rodar teste (até US$ 0,10)
        </Button>
      </div>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Rodar a comparação agora?</AlertDialogTitle>
            <AlertDialogDescription>
              Este teste faz até 6 chamadas reais à OpenAI, com custo de até US$ 0,10. Nada é salvo para nenhum cliente.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => test.mutate()}>Confirmar e rodar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {test.isPending && <p role="status" className="rounded-lg border border-border bg-muted/40 p-4 text-sm">Comparando as respostas. Isso pode levar alguns minutos.</p>}
      {test.isError && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm">Não foi possível concluir o teste. Tente novamente em alguns minutos.</p>}
      {outcome && outcome.skipped_cap.length > 0 && (
        <p role="status" className="rounded-lg border border-border bg-muted/40 p-4 text-sm">
          O limite diário de US$ 0,10 foi alcançado. As chamadas restantes não foram feitas.
        </p>
      )}

      {!outcome && !test.isPending && <p className="rounded-xl border border-dashed border-border p-8 text-center text-muted-foreground">Nenhum teste rodado nesta tela ainda.</p>}

      {outcome && (
        <>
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
        </>
      )}
    </div>
  );
}
