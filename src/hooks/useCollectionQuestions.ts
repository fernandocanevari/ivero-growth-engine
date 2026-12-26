import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { requestCollectionQuestions, QuestionsRequestError, type QuestionsStatus, type QuestionSuggestion } from "@/lib/collection-questions-client";

export const collectionQuestionsKey = (brandId?: string) => ["collection-questions", brandId] as const;
export const questionsInProgress = (status?: QuestionsStatus) => ["reserved", "running"].includes(status?.latest_reading?.status ?? "");
export function useCollectionQuestions(brandId?: string, onPage = true) {
  const client = useQueryClient();
  const [visible, setVisible] = useState(() => typeof document !== "undefined" && document.visibilityState === "visible");
  const status = useQuery({
    queryKey: collectionQuestionsKey(brandId),
    enabled: !!brandId,
    queryFn: async () => {
      const result = await requestCollectionQuestions<QuestionsStatus>({ action: "status", brand_id: brandId! });
      if (result.ok === false) throw new QuestionsRequestError(result);
      return result;
    },
    retry: false,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
    refetchIntervalInBackground: false,
    refetchInterval: query => onPage && visible && questionsInProgress(query.state.data) ? 30_000 : false,
  });
  const running = questionsInProgress(status.data);
  useEffect(() => {
    const changed = () => {
      const next = document.visibilityState === "visible";
      setVisible(next);
      if (next && onPage && running) void status.refetch();
    };
    document.addEventListener("visibilitychange", changed);
    return () => document.removeEventListener("visibilitychange", changed);
  }, [onPage, running, status.refetch]);
  const refresh = () => client.invalidateQueries({ queryKey: collectionQuestionsKey(brandId) });
  const suggest = useMutation({
    mutationFn: () => requestCollectionQuestions<{ ok: true } & QuestionSuggestion>({ action: "suggest", brand_id: brandId! }),
    retry: false,
    onSettled: refresh,
  });
  const confirm = useMutation({
    mutationFn: (questions: string[]) => requestCollectionQuestions<{ ok: true; locked_until?: string }>({ action: "confirm", brand_id: brandId!, questions }),
    retry: false,
    onSuccess: result => { if (result.ok) void refresh(); },
  });
  return { status, suggest, confirm };
}
