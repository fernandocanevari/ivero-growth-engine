import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useUserRole } from "@/hooks/useUserRole";
import { Loader2, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  compareModels, selfComparison, health, runMessage, searchDays, OLD_MODEL, NEW_MODEL,
  type CalibrationRun, type Aggregate, type RunOutcome,
} from "@/lib/calibration-compare";

type Question = { id: string; category: string; position: number; question_text: string };
const RUN_COLUMNS = "id,run_date,question_id,question_text,path,model,status,error,answer_text,cited_domains,input_tokens,output_tokens,cost_usd,duration_ms,created_at";
const MODEL_LABEL: Record<string, string> = { [OLD_MODEL]: "Atual (gpt-4o-mini)", [NEW_MODEL]: "Luna (gpt-6-luna)" };
const PATH_LABEL: Record<string, string> = { plain: "Sem busca", search: "Com busca" };
const pct = (v: number | null) => v === null ? "—" : `${(v * 100).toFixed(0)}%`;
const num = (v: number | null, digits = 1) => v === null ? "—" : v.toFixed(digits);
const dateBr = (d: string) => d.split("-").reverse().join("/");
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

function AggregateCells({ value }: { value: Aggregate }) {
  return <>
    <TableCell>{pct(value.overlap)}</TableCell>
    <TableCell>{pct(value.sameFirstRate)}</TableCell>
    <TableCell>{value.top3 === null ? "—" : `${value.top3.toFixed(1)} de 3`}</TableCell>
  </>;
}

export default function AdminCalibracaoPage() {
  const { isAdmin, isLoading: roleLoading } = useUserRole();
  const queryClient = useQueryClient();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const questionsQuery = useQuery({
    queryKey: ["admin_model_calibration_questions"], enabled: isAdmin,
    queryFn: async () => {
      const { data, error } = await supabase.from("model_calibration_questions").select("id,category,position,question_text").eq("active", true).order("position");
      if (error) throw error;
      return (data ?? []) as Question[];
    },
  });

  const run = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke("model-calibration", { body: { action: "run" } });
      if (error) throw error;
      return data as RunOutcome;
    },
    onMutate: () => setMessage(null),
    onSuccess: (result) => setMessage(runMessage(result)),
    onError: () => setMessage("A rodada não terminou. Clique de novo para continuar do ponto em que parou."),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["admin_model_calibration"] }),
  });

  const runsQuery = useQuery({
    queryKey: ["admin_model_calibration"], enabled: isAdmin,
    // Reads only (no paid calls): refresh progress while a round is running.
    refetchInterval: run.isPending ? 5000 : false,
    queryFn: async () => {
      // Paginate: a calibration series can exceed the API's 1,000-row default.
      const all: CalibrationRun[] = [];
      for (let offset = 0; ; offset += 1000) {
        const { data, error } = await supabase.from("model_calibration_runs").select(RUN_COLUMNS).order("run_date", { ascending: false }).order("created_at", { ascending: false }).order("id").range(offset, offset + 999);
        if (error) throw error;
        all.push(...((data ?? []) as CalibrationRun[]));
        if ((data?.length ?? 0) < 1000) return all;
      }
    },
  });

  if (roleLoading || (isAdmin && (runsQuery.isLoading || questionsQuery.isLoading))) return <p className="text-muted-foreground">Carregando...</p>;
  if (!isAdmin) return <div className="flex h-64 flex-col items-center justify-center gap-3"><ShieldAlert className="h-10 w-10 text-destructive" /><p>Acesso restrito a administradores.</p></div>;
  if (runsQuery.error || questionsQuery.error) return <p role="alert">Não foi possível carregar a comparação.</p>;

  const runs = runsQuery.data ?? [];
  const questions = questionsQuery.data ?? [];
  const questionLabel = new Map(questions.map((q) => [q.id, `${q.position}. ${q.question_text}`]));
  const comparison = compareModels(runs);
  const days = searchDays(runs);
  const selfOld = selfComparison(runs, OLD_MODEL);
  const selfNew = selfComparison(runs, NEW_MODEL);
  const totalToday = questions.length * 4;
  const finishedToday = runs.filter((r) => r.run_date === today() && (r.status === "ok" || r.status === "error")).length;

  return <div className="space-y-8">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold">Comparação ChatGPT</h1>
        <p className="text-sm text-muted-foreground">Verificação interna: as mesmas 20 perguntas de compra enviadas ao modelo atual e ao Luna. Não altera nada do que os clientes veem.</p>
      </div>
      <Button onClick={() => setConfirmOpen(true)} disabled={run.isPending}>
        {run.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Rodar agora
      </Button>
    </div>

    <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Rodar a comparação de hoje?</AlertDialogTitle>
          <AlertDialogDescription>Esta rodada faz até 80 chamadas pagas à OpenAI (custo estimado de US$ 0,50 a US$ 1). Continuar?</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction onClick={() => run.mutate()}>Continuar</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>

    {(run.isPending || message) && <div role="status" className="rounded-lg border border-border bg-muted/40 p-4 text-sm">
      {run.isPending ? `Rodando… ${finishedToday} de ${totalToday} respostas de hoje concluídas. Pode levar até 2 minutos.` : message}
    </div>}

    <section className="space-y-3">
      <h2 className="text-lg font-semibold">As duas versões indicam as mesmas lojas?</h2>
      <p className="text-sm text-muted-foreground">Somente respostas com busca na web. "Lojas em comum" = lojas citadas pelas duas ÷ todas as lojas diferentes citadas. "Mesma 1ª loja" = as duas começam pela mesma loja.</p>
      <div className="overflow-x-auto rounded-xl border border-border"><Table>
        <TableHeader><TableRow>{["Dia", "Perguntas comparadas", "Lojas em comum", "Mesma 1ª loja", "Top 3 em comum"].map((l) => <TableHead key={l}>{l}</TableHead>)}</TableRow></TableHeader>
        <TableBody>
          {comparison.byDay.map((d) => <TableRow key={d.day}><TableCell>{dateBr(d.day)}</TableCell><TableCell>{d.pairs}</TableCell><AggregateCells value={d} /></TableRow>)}
          <TableRow className="font-semibold"><TableCell>Média de todos os dias</TableCell><TableCell>{comparison.overall.pairs}</TableCell><AggregateCells value={comparison.overall} /></TableRow>
        </TableBody>
      </Table></div>
      {comparison.questions.length > 0 && <details className="rounded-lg border border-border p-4">
        <summary className="cursor-pointer text-sm font-medium">Ver por pergunta (média de todos os dias)</summary>
        <div className="mt-3 overflow-x-auto"><Table>
          <TableHeader><TableRow>{["Pergunta", "Dias", "Lojas em comum", "Mesma 1ª loja", "Top 3 em comum"].map((l) => <TableHead key={l}>{l}</TableHead>)}</TableRow></TableHeader>
          <TableBody>{comparison.questions.map((q) => <TableRow key={q.question_id}><TableCell>{questionLabel.get(q.question_id) ?? "Pergunta removida"}</TableCell><TableCell>{q.pairs}</TableCell><AggregateCells value={q} /></TableRow>)}</TableBody>
        </Table></div>
      </details>}
    </section>

    <section className="space-y-3">
      <h2 className="text-lg font-semibold">Variação natural de um dia para o outro</h2>
      {days.length < 2 ? <p className="text-sm text-muted-foreground">Disponível a partir de 2 dias de dados.</p> : <>
        <div className="grid gap-4 sm:grid-cols-3">
          {[["Luna × atual (mesmo dia)", comparison.overall], ["Atual × atual (dia seguinte)", selfOld], ["Luna × Luna (dia seguinte)", selfNew]].map(([label, value]) =>
            <div key={label as string} className="rounded-xl border border-border p-4"><p className="text-sm text-muted-foreground">{label as string}</p><p className="text-2xl font-bold">{pct((value as Aggregate).overlap)}</p><p className="text-xs text-muted-foreground">lojas em comum</p></div>)}
        </div>
        <p className="text-sm text-muted-foreground">Se a diferença entre os modelos é parecida com a diferença do modelo contra ele mesmo em dias diferentes, a troca não muda o que o cliente vê.</p>
      </>}
    </section>

    <section className="space-y-3">
      <h2 className="text-lg font-semibold">Saúde das chamadas</h2>
      <div className="overflow-x-auto rounded-xl border border-border"><Table>
        <TableHeader><TableRow>{["Modelo", "Tipo", "Chamadas", "Erros", "Respostas vazias", "Tokens médios", "Custo médio (US$)", "Tempo médio"].map((l) => <TableHead key={l}>{l}</TableHead>)}</TableRow></TableHeader>
        <TableBody>{health(runs).map((h) => <TableRow key={`${h.model}:${h.path}`}>
          <TableCell>{MODEL_LABEL[h.model]}</TableCell><TableCell>{PATH_LABEL[h.path]}</TableCell><TableCell>{h.calls}</TableCell><TableCell>{h.errors}</TableCell><TableCell>{h.empty}</TableCell>
          <TableCell>{num(h.tokens, 0)}</TableCell><TableCell>{h.cost === null ? "—" : h.cost.toFixed(5)}</TableCell><TableCell>{h.duration === null ? "—" : `${(h.duration / 1000).toFixed(1)} s`}</TableCell>
        </TableRow>)}</TableBody>
      </Table></div>
    </section>

    <section className="space-y-3">
      <h2 className="text-lg font-semibold">Últimas respostas</h2>
      {!runs.length && <p className="text-muted-foreground">Nenhuma rodada registrada.</p>}
      {runs.slice(0, 40).map((r) => <details key={r.id} className="rounded-lg border border-border p-4">
        <summary className="cursor-pointer text-sm">{dateBr(r.run_date)} · {MODEL_LABEL[r.model] ?? r.model} · {PATH_LABEL[r.path] ?? r.path} · {r.status === "ok" ? "Concluída" : r.status === "running" ? "Em andamento" : "Erro"} — {r.question_text}</summary>
        {r.path === "search" && <p className="mt-3 text-sm"><span className="font-medium">Lojas citadas:</span> {r.cited_domains?.length ? r.cited_domains.join(", ") : "nenhuma"}</p>}
        <p className="mt-3 whitespace-pre-wrap text-sm">{r.answer_text || r.error || "Aguardando resposta."}</p>
      </details>)}
    </section>
  </div>;
}
