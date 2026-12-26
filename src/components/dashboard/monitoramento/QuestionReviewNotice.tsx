import { Link } from "react-router-dom";
import { ArrowRight, CalendarCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useCollectionQuestions } from "@/hooks/useCollectionQuestions";
import { useQuestionReviewDismissal } from "./review-dismissal";
import { questionCopy } from "./questions-copy";

export function QuestionReviewNotice({ brandId, onSuggest, disabled = false }: { brandId: string; onSuggest?: () => void; disabled?: boolean }) {
  const { hidden, dismiss } = useQuestionReviewDismissal(brandId);
  if (hidden) return null;
  return <div className="rounded-xl border border-primary/20 bg-primary/5 p-5" data-testid="question-review-notice">
    <div className="flex items-start gap-3">
      <CalendarCheck className="h-5 w-5 text-primary shrink-0 mt-0.5" />
      <div className="space-y-3">
        <p className="text-sm font-medium text-foreground">{questionCopy.review}</p>
        <div className="flex flex-wrap gap-2">
          {onSuggest ? <Button size="sm" disabled={disabled} onClick={onSuggest}>Ver novas sugestões</Button>
            : <Button asChild size="sm"><Link to="/dashboard/monitoramento">Ver novas sugestões <ArrowRight className="h-3.5 w-3.5" /></Link></Button>}
          <Button variant="ghost" size="sm" disabled={disabled} onClick={dismiss}>Continuar com as mesmas</Button>
        </div>
      </div>
    </div>
  </div>;
}
// The overview requests status only; it never waits for it or starts suggestions.
export function CollectionReviewCard({ brandId }: { brandId?: string }) {
  const { status } = useCollectionQuestions(brandId, false);
  if (!brandId || !status.data?.review_due || !status.data.can_change) return null;
  return <QuestionReviewNotice brandId={brandId} />;
}
