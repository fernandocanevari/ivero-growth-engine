import { Link } from "react-router-dom";
import { ArrowRight, CalendarCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PanelCard } from "@/components/dashboard/PanelCard";
import { useCollectionQuestions } from "@/hooks/useCollectionQuestions";
import { useQuestionReviewDismissal } from "./review-dismissal";
import { questionCopy } from "./questions-copy";

export function QuestionReviewNotice({ brandId, onSuggest, disabled = false }: { brandId: string; onSuggest?: () => void; disabled?: boolean }) {
  const { hidden, dismiss } = useQuestionReviewDismissal(brandId);
  if (hidden) return null;
  return <PanelCard icon={CalendarCheck} title={questionCopy.review} testId="question-review-notice">
    <div className="flex flex-wrap gap-2">
      {onSuggest ? <Button size="sm" disabled={disabled} onClick={onSuggest}>Ver novas sugestões</Button>
        : <Button asChild size="sm"><Link to="/dashboard/monitoramento">Ver novas sugestões <ArrowRight className="h-3.5 w-3.5" /></Link></Button>}
      <Button variant="ghost" size="sm" className="hover:bg-primary/10 hover:text-foreground" disabled={disabled} onClick={dismiss}>Continuar com as mesmas</Button>
    </div>
  </PanelCard>;
}
// The overview requests status only; it never waits for it or starts suggestions.
export function CollectionReviewCard({ brandId }: { brandId?: string }) {
  const { status } = useCollectionQuestions(brandId, false);
  if (!brandId || !status.data?.review_due || !status.data.can_change) return null;
  return <QuestionReviewNotice brandId={brandId} />;
}
