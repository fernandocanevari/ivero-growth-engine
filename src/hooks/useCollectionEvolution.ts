import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { buildEvolution, type EvolutionRow } from "@/components/dashboard/evolucao/evolution-model";

export function useCollectionEvolution(brandId?: string) {
  return useQuery({
    queryKey: ["collection-evolution", brandId], enabled: !!brandId, retry: false, staleTime: 30_000, refetchOnWindowFocus: false,
    queryFn: async () => {
      const readings = await supabase.from("collection_readings").select("id,status,started_at,finished_at")
        .eq("brand_id", brandId!).in("status", ["completed", "partial"]).order("started_at", { ascending: false }).limit(12);
      if (readings.error) throw readings.error;
      if (!readings.data?.length) return null;
      const ids = readings.data.map(reading => reading.id);
      const fetchAnswers = async (readingIds: string[]) => {
        const result = await supabase.from("collection_answer_results").select("reading_id,question_id,engine,repetition,cited,brand_position").in("reading_id", readingIds);
        if (result.error) throw result.error;
        return result.data ?? [];
      };
      let answers = await fetchAnswers(ids);
      if (answers.length === 1000) {
        if (ids.length < 2) throw new Error("Answer row limit reached");
        const middle = Math.ceil(ids.length / 2);
        const parts = await Promise.all([fetchAnswers(ids.slice(0, middle)), fetchAnswers(ids.slice(middle))]);
        if (parts.some(part => part.length === 1000)) throw new Error("Answer row limit reached");
        answers = parts.flat();
      }
      const questions = await supabase.from("collection_questions").select("id,texto,created_at").eq("brand_id", brandId!)
        .order("created_at", { ascending: true }).order("id", { ascending: true });
      if (questions.error) throw questions.error;
      const rows = answers.filter(row => row.reading_id !== null && row.question_id !== null && row.engine !== null && row.repetition !== null) as EvolutionRow[];
      return buildEvolution(readings.data, rows, questions.data ?? []);
    },
  });
}