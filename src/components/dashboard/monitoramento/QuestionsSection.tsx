import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Check, ClipboardList, Clock, Loader2, Lock, Pencil, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction } from "@/components/ui/alert-dialog";
import { PanelBlock, PanelCard } from "@/components/dashboard/PanelCard";
import { useCollectionQuestions } from "@/hooks/useCollectionQuestions";
import { QuestionsRequestError, type QuestionRefusal, type QuestionSuggestion } from "@/lib/collection-questions-client";
import { questionCopy, questionDate, questionError, progressCopy, refusalMessage } from "./questions-copy";
import { QuestionReviewNotice } from "./QuestionReviewNotice";

type Draft = { questions: string[]; baseline: string[]; source?: QuestionSuggestion["source"]; site_read_at?: string | null };
export function QuestionsSection({ brandId }: { brandId: string }) {
  const { status, suggest, confirm } = useCollectionQuestions(brandId);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [hideLatest, setHideLatest] = useState(false);
  const [dialog, setDialog] = useState<"confirm" | "replace" | "cancel" | null>(null);
  const [alert, setAlert] = useState("");
  const [errors, setErrors] = useState<Record<number, string>>({});
  const busy = useRef(false);
  const data = status.data;
  const pending = suggest.isPending || confirm.isPending;
  const applyRefusal = (result: QuestionRefusal) => {
    setAlert(refusalMessage(result));
    setErrors(Object.fromEntries((result.failures ?? []).map(failure => [failure.index, questionError(failure.reason)])));
  };
  const savedSuggestion = data?.questions.length === 0 && !hideLatest ? data.latest_suggestion : null;
  const editor = draft ?? (savedSuggestion ? { ...savedSuggestion, baseline: [...savedSuggestion.questions] } : null);
  const dirty = !!editor && editor.questions.some((text, i) => text !== editor.baseline[i]);
  const ask = async () => {
    if (busy.current || !data?.can_change || data.suggestions_left_today <= 0) return;
    busy.current = true; setAlert(""); setErrors({}); setDialog(null);
    try {
      const result = await suggest.mutateAsync();
      if (result.ok === false) applyRefusal(result);
      else { setDraft({ ...result, baseline: [...result.questions] }); setHideLatest(false); }
    } catch { setAlert(questionCopy.network); }
    finally { busy.current = false; }
  };
  const approve = async () => {
    if (busy.current || !editor || !data?.can_change) return;
    busy.current = true; setAlert(""); setErrors({});
    try {
      const result = await confirm.mutateAsync([...editor.questions]);
      if (result.ok === false) applyRefusal(result);
      else { setDraft(null); setHideLatest(true); }
    } catch { setAlert(questionCopy.network); }
    finally { busy.current = false; setDialog(null); }
  };
  const cancel = () => { setDraft(null); setHideLatest(true); setErrors({}); setAlert(""); setDialog(null); };
  const feedback = <>{suggest.isPending && <p role="status" className="text-sm text-foreground flex items-start gap-2"><Loader2 className="h-4 w-4 animate-spin shrink-0 mt-0.5" />{questionCopy.preparing}</p>}{alert && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-foreground">{alert}</p>}</>;
  if (!data) {
    const message = status.error instanceof QuestionsRequestError ? refusalMessage(status.error.refusal) : status.error ? questionCopy.network : "Buscando suas perguntas…";
    return <PanelCard icon={ClipboardList} title={<span role={status.error ? "alert" : "status"} className="text-sm font-normal text-foreground/80">{message}</span>} testId="questions-status-card">{null}</PanelCard>;
  }
  if (!data.plan_allowed) return <PanelCard icon={Lock} title={questionCopy.planTitle} subtitle={<span className="text-sm text-foreground/80">{questionCopy.planText}</span>} testId="questions-plan-card"><Button asChild variant="outline" size="sm" className="hover:bg-primary/10 hover:text-foreground"><Link to="/dashboard/assinatura">Ver planos</Link></Button></PanelCard>;
  return <section aria-label="Perguntas da sua marca" className="space-y-4">
    {!editor && data.questions.length === 5 && data.review_due && data.can_change && <QuestionReviewNotice brandId={brandId} onSuggest={() => void ask()} disabled={pending || data.suggestions_left_today <= 0} />}
    <PanelCard icon={ClipboardList} title={editor ? "Confira as 5 perguntas" : data.questions.length ? "As 5 perguntas da sua marca" : questionCopy.startTitle} subtitle={<span className="text-sm text-foreground/80">{questionCopy.startText}</span>} testId="questions-main-card">
      <div className="space-y-6">
        {editor ? <>
          {editor.source && <p className="text-sm text-foreground/80">{editor.source === "cadastro" ? questionCopy.registration : `Preparadas a partir do seu site, consultado em ${questionDate(editor.site_read_at)}`}</p>}
          <div className="space-y-4">{editor.questions.map((text, index) => <div key={index} className="space-y-2">
            <div className="flex items-center justify-between gap-3"><Label htmlFor={`question-${index}`}>Pergunta {index + 1}</Label><span id={`question-count-${index}`} className="text-xs text-foreground/70">{[...text].length}/300</span></div>
            <Textarea id={`question-${index}`} value={text} maxLength={300} disabled={pending} aria-invalid={!!errors[index]} aria-describedby={`question-count-${index}${errors[index] ? ` question-error-${index}` : ""}`} onChange={event => { const questions = [...editor.questions]; questions[index] = event.target.value; setDraft({ ...editor, questions }); setErrors(previous => { const next = { ...previous }; delete next[index]; return next; }); }} />
            {errors[index] && <p id={`question-error-${index}`} className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-foreground">{errors[index]}</p>}
          </div>)}</div>
          <div className="flex flex-wrap items-center gap-3"><Button variant="outline" className="hover:bg-primary/10 hover:text-foreground" disabled={pending || !data.can_change || data.suggestions_left_today <= 0} onClick={() => dirty ? setDialog("replace") : void ask()}><RefreshCw className="h-4 w-4" />Pedir outras sugestões</Button><span className="text-sm text-foreground/70">Restam {data.suggestions_left_today} hoje</span></div>
          {data.suggestions_left_today <= 0 && <p className="text-sm text-foreground/80">{questionCopy.rateLimited}</p>}
          {feedback}
          <div className="flex flex-wrap items-center gap-3 border-t pt-5"><Button disabled={pending || !data.can_change} onClick={() => setDialog("confirm")}><Check className="h-4 w-4" />Confirmar estas 5 perguntas</Button><Button variant="link" disabled={pending} onClick={() => dirty ? setDialog("cancel") : cancel()}>Cancelar</Button></div>
        </> : data.questions.length ? <>
          <ol className="space-y-3">{data.questions.map((q, i) => <li key={q.id}><PanelBlock className="flex items-start gap-3"><span className="text-xs font-semibold text-primary rounded-full bg-primary/10 h-6 w-6 inline-flex items-center justify-center shrink-0">{i + 1}</span><p className="text-sm text-foreground leading-relaxed">{q.texto}</p></PanelBlock></li>)}</ol>
          {data.locked_until && <p className="text-sm font-medium text-foreground">Perguntas fixas até {questionDate(data.locked_until)}.</p>}
          {data.adjustable && data.can_change && <div className="space-y-3"><p className="text-sm text-foreground/80">{questionCopy.adjustable}</p><Button variant="outline" className="hover:bg-primary/10 hover:text-foreground" disabled={pending} onClick={() => { const questions = data.questions.map(q => q.texto); setDraft({ questions, baseline: [...questions] }); setAlert(""); }}><Pencil className="h-4 w-4" />Ajustar perguntas</Button></div>}
          {feedback}
        </> : <>
          <Button disabled={pending || !data.can_change || data.suggestions_left_today <= 0} onClick={() => void ask()}>Sugerir perguntas</Button>
          {data.suggestions_left_today <= 0 && <p className="text-sm text-foreground/80">{questionCopy.rateLimited}</p>}{feedback}
        </>}
      </div>
    </PanelCard>
    {data.questions.length > 0 && <PanelCard icon={Clock} title="Andamento" subtitle="O que já perguntamos às IAs." tone="accent" testId="questions-progress-card">
      <PanelBlock tone="accent" className="space-y-2" aria-live="polite">{progressCopy(data).map(line => <p key={line} className="text-sm text-foreground/80">{line}</p>)}</PanelBlock>
    </PanelCard>}
    <AlertDialog open={!!dialog} onOpenChange={open => { if (!open && !pending) setDialog(null); }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{dialog === "confirm" ? "Confirmar estas 5 perguntas?" : dialog === "replace" ? questionCopy.replace : questionCopy.discard}</AlertDialogTitle><AlertDialogDescription className="text-foreground/80">{dialog === "confirm" ? data.adjustable || !data.latest_reading ? questionCopy.firstConfirmation : questionCopy.confirmation : dialog === "cancel" ? questionCopy.discardText : "Suas alterações só serão trocadas quando as novas sugestões estiverem prontas."}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel className="hover:bg-primary/10 hover:text-foreground" disabled={pending}>Voltar</AlertDialogCancel><AlertDialogAction disabled={pending} onClick={event => { event.preventDefault(); if (dialog === "confirm") void approve(); else if (dialog === "replace") void ask(); else cancel(); }}>{dialog === "confirm" ? "Confirmar" : dialog === "replace" ? "Trocar" : "Descartar"}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </section>;
}
