import { useEffect, useRef, useState } from "react";

const systemClock = () => Date.now();
export const SIMULATION_REPEAT_MESSAGE = "Você já simulou essa pergunta algumas vezes. Experimente uma pergunta diferente para ver outro resultado.";

/** Screen-only guard: only completed, non-rate-limited requests consume a repeat. */
export function useSimulationGuard(clock: () => number = systemClock) {
  const [remaining, setRemaining] = useState(0);
  const [message, setMessage] = useState("");
  const deadline = useRef(0);
  const inFlight = useRef<string | null>(null);
  const consecutive = useRef({ question: "", count: 0 });
  const interval = useRef<ReturnType<typeof setInterval> | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (interval.current !== null) clearInterval(interval.current);
    };
  }, []);

  const begin = (question: string) => {
    const normalized = question.trim().toLowerCase().replace(/\s+/g, " ");
    if (!normalized || inFlight.current !== null || clock() < deadline.current) return false;
    if (consecutive.current.question === normalized && consecutive.current.count >= 3) {
      setMessage(SIMULATION_REPEAT_MESSAGE);
      return false;
    }
    setMessage("");
    inFlight.current = normalized;
    return true;
  };

  const finish = (completed: boolean) => {
    const question = inFlight.current;
    inFlight.current = null;
    if (!mounted.current || !completed || question === null) return;
    consecutive.current = {
      question,
      count: consecutive.current.question === question ? consecutive.current.count + 1 : 1,
    };
    deadline.current = clock() + 60_000;
    setRemaining(60);
    if (interval.current !== null) clearInterval(interval.current);
    interval.current = setInterval(() => {
      const seconds = Math.max(0, Math.ceil((deadline.current - clock()) / 1000));
      setRemaining(seconds);
      if (seconds === 0 && interval.current !== null) {
        clearInterval(interval.current);
        interval.current = null;
      }
    }, 1000);
  };

  return { begin, finish, remaining, message, coolingDown: remaining > 0, label: remaining > 0 ? `Disponível em ${remaining}s` : undefined };
}