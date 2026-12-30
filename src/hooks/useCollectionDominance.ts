import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { parseCompanies, type DominanceRow } from "@/components/dashboard/dominancia/dominance-model";

export type DominanceReading = { id: string; status: string; started_at: string; finished_at: string | null };

export function useCollectionDominance(brandId?: string) {
  return useQuery({
    queryKey: ["collection-dominance", brandId], enabled: !!brandId, retry: false, staleTime: 30_000, refetchOnWindowFocus: false,
    queryFn: async (): Promise<{ reading: DominanceReading; rows: DominanceRow[] } | null> => {
      const readings = await supabase.from("collection_readings").select("id,status,started_at,finished_at")
        .eq("brand_id", brandId!).in("status", ["completed", "partial"]).order("started_at", { ascending: false }).limit(1);
      if (readings.error) throw readings.error;
      const reading = readings.data?.[0];
      if (!reading) return null;
      const answers = await supabase.from("collection_answer_results").select("reading_id,question_id,engine,repetition,cited,brand_position,companies").eq("reading_id", reading.id);
      if (answers.error) throw answers.error;
      const data = answers.data ?? [];
      if (data.length === 1000) throw new Error("Answer row limit reached");
      const rows = data.filter(row => row.reading_id !== null && row.question_id !== null && row.engine !== null && row.repetition !== null)
        .map(row => ({ reading_id: row.reading_id!, question_id: row.question_id!, engine: row.engine!, repetition: row.repetition!, cited: row.cited, brand_position: row.brand_position, companies: parseCompanies(row.companies) }));
      return { reading: reading as DominanceReading, rows };
    },
  });
}
