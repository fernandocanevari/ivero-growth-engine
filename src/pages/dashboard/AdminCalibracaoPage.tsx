import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useUserRole } from "@/hooks/useUserRole";
import { ShieldAlert } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type Run = { id: string; run_date: string; model: string; path: string; brand_mentioned: boolean; mention_position: number | null; answer_text: string; cost_usd: number; duration_ms: number; status: string; error: string | null };
export function summarizeCalibration(rows: Run[]) {
  const groups = new Map<string, Run[]>();
  for (const row of rows) {
    const key = `${row.run_date}:${row.model}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups.entries()].map(([key, runs]) => {
    const ok = runs.filter((r) => r.status === "ok");
    const positions = ok.flatMap((r) => r.mention_position === null ? [] : [r.mention_position]);
    return { key, date: runs[0].run_date, model: runs[0].model, count: runs.length,
      rate: ok.length ? ok.filter((r) => r.brand_mentioned).length / ok.length : null,
      position: positions.length ? positions.reduce((a, b) => a + b, 0) / positions.length : null,
      cost: runs.reduce((sum, r) => sum + Number(r.cost_usd), 0) / runs.length,
      duration: runs.reduce((sum, r) => sum + r.duration_ms, 0) / runs.length,
      errors: runs.filter((r) => r.status === "error").length };
  });
}

export default function AdminCalibracaoPage() {
  const { isAdmin, isLoading: roleLoading } = useUserRole();
  const { data: runs = [], isLoading, error } = useQuery({
    queryKey: ["admin_model_calibration"], enabled: isAdmin,
    queryFn: async () => {
      // Paginate: a calibration series can exceed the API's 1,000-row default.
      const all: Run[] = [];
      for (let offset = 0; ; offset += 1000) {
        const { data, error } = await supabase.from("model_calibration_runs").select("*").order("run_date", { ascending: false }).order("created_at", { ascending: false }).order("id").range(offset, offset + 999);
        if (error) throw error;
        all.push(...(data ?? []));
        if ((data?.length ?? 0) < 1000) return all;
      }
    },
  });
  if (roleLoading || (isAdmin && isLoading)) return <p className="text-muted-foreground">Carregando...</p>;
  if (!isAdmin) return <div className="flex h-64 flex-col items-center justify-center gap-3"><ShieldAlert className="h-10 w-10 text-destructive" /><p>Acesso restrito a administradores.</p></div>;
  if (error) return <p role="alert">Não foi possível carregar a comparação.</p>;
  return <div className="space-y-6">
    <div><h1 className="text-2xl font-bold">Comparação ChatGPT</h1><p className="text-sm text-muted-foreground">Verificação interna dos modelos atual e Luna. Não altera os resultados dos clientes.</p></div>
    <div className="overflow-x-auto rounded-xl border border-border"><Table>
      <TableHeader><TableRow>{["Dia", "Modelo", "Respostas", "Taxa de menção", "Posição média", "Custo médio (US$)", "Tempo médio", "Erros"].map((label) => <TableHead key={label}>{label}</TableHead>)}</TableRow></TableHeader>
      <TableBody>{summarizeCalibration(runs).map((group) => <TableRow key={group.key}>
        <TableCell>{group.date.split("-").reverse().join("/")}</TableCell><TableCell>{group.model}</TableCell><TableCell>{group.count}</TableCell>
        <TableCell>{group.rate === null ? "—" : `${(group.rate * 100).toFixed(1)}%`}</TableCell><TableCell>{group.position?.toFixed(1) ?? "—"}</TableCell>
        <TableCell>{group.cost.toFixed(6)}</TableCell><TableCell>{(group.duration / 1000).toFixed(1)} s</TableCell><TableCell>{group.errors}</TableCell>
      </TableRow>)}</TableBody>
    </Table></div>
    {!runs.length && <p className="text-muted-foreground">Nenhuma rodada registrada.</p>}
    {["gpt-4o-mini", "gpt-6-luna"].map((model) => <section key={model} className="space-y-3"><h2 className="text-lg font-semibold">Últimas 10 respostas — {model}</h2>
      {runs.filter((r) => r.model === model).slice(0, 10).map((run) => <details key={run.id} className="rounded-lg border border-border p-4"><summary className="cursor-pointer">{run.run_date} · {run.path === "plain" ? "Sem busca" : "Com busca"} · {run.status === "ok" ? "Concluída" : run.status === "running" ? "Em andamento" : "Erro"}</summary><p className="mt-3 whitespace-pre-wrap text-sm">{run.answer_text || run.error || "Aguardando resposta."}</p></details>)}
    </section>)}
  </div>;
}