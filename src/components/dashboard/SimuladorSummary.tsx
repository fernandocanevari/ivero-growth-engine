import { useId, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { consultedSites, simuladorScenario, type SimuladorAnswer } from "@/lib/simulador-scenario";
import { SimuladorAnswerText } from "@/components/dashboard/SimuladorAnswerText";
import { engineLabel } from "@/lib/engine-labels";

const success = "bg-emerald-100 text-emerald-700";
const coral = "bg-[#F5C4B3] text-[#4A1B0C]";
const headlines = {
  all: "Para essa pergunta, você está no caminho certo.",
  some: "Para essa pergunta, você já aparece, mas ainda não em todas as IAs.",
  none: "Para essa pergunta, as IAs ainda não indicam sua marca.",
};
const nextSteps = {
  all: "Agora é manter e reforçar. Suas ações mostram por onde.",
  some: "Dá para melhorar. Suas ações mostram o que fazer primeiro.",
  none: "É um ponto de partida, não um veredito. Suas ações mostram por onde começar.",
  few: "Com tão poucas respostas, ainda não dá para concluir. Tente de novo em alguns minutos.",
};

function AnswerRow({ row }: { row: SimuladorAnswer }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const sites = row.name === "Google Modo IA" ? consultedSites(row.pages) : [];
  return (
    <li className="px-5 py-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium text-foreground">{engineLabel(row.name)}</p>
        <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${!row.answered ? "bg-muted text-muted-foreground" : row.mentioned ? success : coral}`}>
          {!row.answered ? "não respondeu" : row.mentioned ? "citou" : "não citou"}
        </span>
      </div>
      {row.answered && (
        <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className="mt-2 rounded-sm text-xs font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {open ? "Esconder" : "Ver resposta"}
        </button>
      )}
      {row.answered && open && (
        <div id={id} className="mt-3 space-y-3 text-[13px] leading-relaxed text-muted-foreground break-words">
          <SimuladorAnswerText text={row.text} />
          {sites.length > 0 && (
            <div className="border-t border-border pt-3">
              <p className="font-medium text-foreground">Páginas que o Google consultou</p>
              <p className="mt-1">{sites.map(({ domain, count }) => `${domain}${count > 1 ? ` (${count} páginas)` : ""}`).join(" · ")}</p>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

export function SimuladorSummary({ brand, rows, onRetry, retryDisabled = false, retryLabel }: { brand: string; rows: SimuladorAnswer[]; onRetry: () => void; retryDisabled?: boolean; retryLabel?: string }) {
  const navigate = useNavigate();
  const { scenario, total, answered, cited, missing } = simuladorScenario(rows);
  const missingNote = `${missing} ${missing === 1 ? "não respondeu" : "não responderam"} desta vez.`;
  const headline = scenario === "few"
    ? answered === 1 ? `Só 1 das ${total} IAs respondeu desta vez.` : `Nenhuma das ${total} IAs respondeu desta vez.`
    : headlines[scenario];
  const support = scenario === "all"
    ? `${missing ? `As ${answered} IAs que responderam` : `As ${total} IAs`} citaram a ${brand}. ${missing ? `${missingNote} ` : ""}Nesta consulta; as respostas mudam entre perguntas.`
    : scenario === "some"
      ? `${cited} das ${answered} IAs citaram a ${brand}. Nesta consulta; as respostas mudam entre perguntas.${missing ? ` ${missingNote}` : ""}`
      : scenario === "none" ? `Nenhuma das ${answered} IAs citou a ${brand}. Nesta consulta; as respostas mudam entre perguntas.` : null;
  const tone = scenario === "all" ? success : scenario === "some" ? "bg-amber-100 text-amber-700" : scenario === "none" ? coral : "bg-muted text-foreground border-b border-border";
  return (
    <section aria-label="Resultado da simulação" className="overflow-hidden rounded-xl border border-border bg-card">
      <div className={`p-5 ${tone}`}>
        <h2 className="text-xl font-medium leading-snug">{headline}</h2>
        {support && <p className="mt-2 text-[13px] leading-relaxed">{support}</p>}
      </div>
      <ul className="divide-y divide-border">
        {rows.map((row) => <AnswerRow key={row.name} row={row} />)}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-4 bg-primary/5 p-5 text-primary">
        <p className="min-w-0 flex-1 basis-64 text-base font-medium leading-relaxed">{nextSteps[scenario]}</p>
        <Button type="button" variant="outline" disabled={scenario === "few" && retryDisabled} aria-disabled={scenario === "few" && retryDisabled} className="h-auto whitespace-normal border-primary bg-white px-4 py-2 text-sm font-medium text-primary hover:bg-primary/5 hover:text-primary dark:border-ivero-purple-light dark:bg-transparent dark:text-ivero-purple-light" onClick={scenario === "few" ? onRetry : () => navigate("/dashboard/acoes")}>
          {scenario === "few" ? retryLabel || "Simular de novo" : scenario === "none" ? "Ver por onde começar →" : "Ver minhas ações →"}
        </Button>
      </div>
    </section>
  );
}
