export interface SimuladorAnswer {
  name: string;
  answered: boolean;
  mentioned: boolean;
  text: string;
  pages?: { title: string; uri: string }[];
}

export function simuladorScenario(rows: readonly SimuladorAnswer[]) {
  const total = rows.length;
  const answered = rows.filter((row) => row.answered).length;
  const cited = rows.filter((row) => row.answered && row.mentioned).length;
  const scenario = answered < 2 ? "few" : cited === answered ? "all" : cited > 0 ? "some" : "none";
  return { scenario, total, answered, cited, missing: total - answered } as const;
}

// Redirect URLs do not identify a consulted site. Use a domain in the page title
// when available; otherwise omit that source rather than inventing a domain.
export function consultedSites(pages: SimuladorAnswer["pages"] = []) {
  const counts = new Map<string, number>();
  for (const page of pages) {
    let host: string;
    try { host = new URL(page.uri).hostname.replace(/^www\./, ""); }
    catch { continue; }
    if (host === "vertexaisearch.cloud.google.com") {
      const domain = page.title.match(/(?:https?:\/\/)?(?:www\.)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)(?:[\/\s:]|$)/i)?.[1];
      if (!domain || domain === host) continue;
      host = domain.toLowerCase();
    }
    counts.set(host, (counts.get(host) ?? 0) + 1);
  }
  return [...counts].map(([domain, count]) => ({ domain, count }));
}
