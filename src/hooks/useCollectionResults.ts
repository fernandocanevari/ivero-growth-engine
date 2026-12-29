import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { knownRows, type ResultRow } from "@/components/dashboard/monitoramento/results-model";
export function useCollectionResults(brandId?: string) {
  const [visible, setVisible] = useState(() => typeof document !== "undefined" && document.visibilityState === "visible");
  useEffect(() => {
    const changed = () => setVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", changed);
    return () => document.removeEventListener("visibilitychange", changed);
  }, []);
  return useQuery({
    queryKey: ["collection-results", brandId], enabled: !!brandId, retry: false, staleTime: 30_000, refetchOnWindowFocus: false,
    refetchIntervalInBackground: false,
    refetchInterval: query => visible && query.state.data?.rows.some(row => row.cited === null) ? 30_000 : false,
    queryFn: async () => {
      const readings = await supabase.from("collection_readings").select("id,status,started_at,finished_at")
        .eq("brand_id", brandId!).in("status", ["completed", "partial"]).order("started_at", { ascending: false }).limit(2);
      if (readings.error) throw readings.error;
      const latest = readings.data?.[0];
      if (!latest) return null;
      const answers = await supabase.from("collection_answer_results").select("question_id,engine,repetition,cited,brand_position").eq("reading_id", latest.id);
      if (answers.error) throw answers.error;
      const rows = knownRows((answers.data ?? []).filter(row => row.question_id !== null && row.engine !== null && row.repetition !== null) as ResultRow[]);
      const questions = await supabase.from("collection_questions").select("id,texto,created_at")
        .in("id", [...new Set(rows.map(row => row.question_id))]).order("created_at", { ascending: true });
      if (questions.error) throw questions.error;
      return { latest, hasPrevious: readings.data.length >= 2, rows,
        questions: [...(questions.data ?? [])].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id)) };
    },
  });
}
