import { describe, expect, it } from "vitest";
import { belongsTo, buildRanking, buildDominance, buildGroups, isNonCompetitor, NAME_SUFFIXES, NON_COMPETITOR_NAMES, normalizeName, parseCompanies, positionOf, splitVisible, type DominanceEntry, type DominanceRow } from "./dominance-model";
import { dominanceCopy as copy } from "./dominance-copy";

const REFERENCE = `chatgpt|1f02|1|true|1|Sicoob;Cresol;Unicred
chatgpt|1f02|2|true|1|Sicoob;Cresol;Unicred
chatgpt|1f02|3|false||Banco Central;FGCoop
chatgpt|5661|1|false||Banco Central;FGC;FGCoop
chatgpt|5661|2|false||
chatgpt|5661|3|false||
chatgpt|752b|1|false||
chatgpt|752b|2|false||
chatgpt|752b|3|false||
chatgpt|76c9|1|true|1|Sicoob
chatgpt|76c9|2|true|1|Sicoob
chatgpt|76c9|3|true|1|Sicoob
chatgpt|afe9|1|false||Banco do Brasil;Itaú Empresas
chatgpt|afe9|2|true|3|Banco do Brasil;Sicoob;Itaú Emps;Itaú Empresas;Santander Empresas
chatgpt|afe9|3|true|5|Banco do Brasil;Itaú Empresas;Sicoob;Cresol
google_ai|1f02|1|true|3|Cresol;Sicoob
google_ai|1f02|2|true|1|Cresol;Unicred
google_ai|1f02|3|true|2|Sicoob
google_ai|5661|1|true|5|Itaú Unibanco;Bradesco;Santander;Sicoob
google_ai|5661|2|true|5|Itaú Unibanco;Bradesco;Santander;Banco do Brasil;Sicoob
google_ai|5661|3|true|2|Sicoob
google_ai|752b|1|true|2|Sicoob;Cresol
google_ai|752b|2|true|2|Sicoob;Cresol
google_ai|752b|3|false||
google_ai|76c9|1|true|2|Sicoob
google_ai|76c9|2|true|1|Sicoob
google_ai|76c9|3|true|1|Cresol
google_ai|afe9|1|false||Nubank;Banco Inter;C6 Bank;PagBank;Banco do Brasil;Itaú;Santander
google_ai|afe9|2|false||Nubank PJ;C6 Bank;Cora;Banco do Brasil;Itaú;Caixa Econômica Federal;BNDES
google_ai|afe9|3|false||Nubank PJ;Banco Inter;C6 Bank;PagBank;Banco do Brasil;Itaú;Santander`;
const COMPETITORS = ["Sicoob", "Unicred", "Banco do Brasil", "Itaú", "Bradesco"];
function referenceRows(): DominanceRow[] {
  return REFERENCE.split("\n").map(line => {
    const [engine, question, repetition, cited, position, names] = line.split("|");
    return { reading_id: "r1", question_id: question, engine, repetition: Number(repetition), cited: cited === "null" ? null : cited === "true", brand_position: position ? Number(position) : null, companies: names ? names.split(";").map(name => ({ name })) : [] };
  });
}

let seq = 0;
const answer = (engine: string, cited: boolean | null, names: string[] = []): DominanceRow => ({ reading_id: "r", question_id: `q${seq}`, engine, repetition: ++seq, cited, brand_position: cited ? 1 : null, companies: names.map(name => ({ name })) });
const entry = (name: string, count: number, registered = false): DominanceEntry => ({ key: name, name, count, pct: count * 10, registered, brand: false });
const counts = (engine: ReturnType<typeof buildDominance>["engines"][number]) => Object.fromEntries(engine.others.map(item => [item.name, item.count]));

describe("P204 dominance model", () => {
  it("R1 normalizes case, accents, punctuation, hyphens and spaces", () => {
    expect(normalizeName("  Itaú-Unibanco  S.A. ")).toBe("itau unibanco s a");
    expect(normalizeName("CAIXA   Econômica")).toBe("caixa economica");
    expect(normalizeName("Procon-SP")).toBe("procon sp");
  });
  it.each(NON_COMPETITOR_NAMES.map(name => [name]))("R2 excludes %s", name => { expect(isNonCompetitor(name.toUpperCase())).toBe(true); expect(isNonCompetitor(`${name} Brasil`)).toBe(true); });
  it("R2 excludes Procon-SP and keeps names that only share letters", () => {
    expect(isNonCompetitor("Procon-SP")).toBe(true); expect(isNonCompetitor("Banco Central do Brasil")).toBe(true);
    expect(isNonCompetitor("Googleplex Pet")).toBe(false); expect(isNonCompetitor("Cresol")).toBe(false);
  });
  it("R2 never drops a registered competitor", () => {
    const result = buildDominance([answer("chatgpt", false, ["Google", "Bing", "Procon-SP"])], ["Google"], "Marca");
    expect(counts(result.engines[0])).toEqual({ Google: 1 });
  });
  it("R3 merges suffix variants into the registered name and counts once per answer", () => {
    expect(NAME_SUFFIXES).toContain("unibanco");
    const result = buildDominance([answer("chatgpt", false, ["Itaú Emps", "Itaú Empresas"]), answer("chatgpt", false, ["Itaú Unibanco"]), answer("chatgpt", false, ["itau"])], ["Itaú"], "Marca");
    expect(counts(result.engines[0])).toEqual({ "Itaú": 3 });
  });
  it("R3 merges unregistered variants into the shortest present name and keeps other names apart", () => {
    const groups = buildGroups(["Nubank PJ", "Nubank", "Banco do Brasil Seguros", "Banco Inter", "Banco do Brasil"], []);
    expect(groups.get("nubank pj")).toEqual(groups.get("nubank"));
    expect(groups.get("nubank pj")!.name).toBe("Nubank");
    expect(groups.get("banco do brasil seguros")!.key).not.toBe(groups.get("banco do brasil")!.key);
    expect(groups.get("banco inter")!.key).not.toBe(groups.get("banco do brasil")!.key);
    expect(belongsTo("Itaú Empresarial", "Itau")).toBe(true); expect(belongsTo("Banco do Brasil Seguros", "Banco do Brasil")).toBe(false);
    expect(buildGroups(["Nubank PJ"], []).get("nubank pj")!.name).toBe("Nubank PJ");
  });
  it("R4 never turns the brand or its sub-names into competitor rows", () => {
    const result = buildDominance([answer("chatgpt", true, ["Sicredi", "Sicredi Pioneira", "SICREDI-RS", "Sicoob"])], ["Sicredi"], "Sicredi");
    expect(result.engines[0].others.map(item => item.name)).toEqual(["Sicoob"]);
  });
  it("R4 excludes pending answers from totals, brand counts and company counts", () => {
    const result = buildDominance([answer("chatgpt", true, ["Sicoob"]), answer("chatgpt", false, ["Sicoob"]), answer("chatgpt", null, ["Sicoob", "Cresol"])], [], "Marca");
    const engine = result.engines[0];
    expect([engine.total, engine.brandCount, engine.pending, engine.brand.pct]).toEqual([2, 1, 1, 50]);
    expect(counts(engine)).toEqual({ Sicoob: 2 });
    expect(result.pending).toBe(1);
  });
  it("ignores unknown engines and parses companies defensively", () => {
    expect(buildDominance([answer("perplexity", true, ["X"])], [], "Marca").engines).toEqual([]);
    expect(parseCompanies([{ name: "A", quote: "q" }, { name: 3 }, null, "B", [{ name: "C" }]])).toEqual([{ name: "A" }]);
    expect(parseCompanies({ name: "A" })).toEqual([]);
  });
  it("shows registered competitors with zero, hides unregistered zero and orders by count then name", () => {
    const result = buildDominance([answer("chatgpt", false, ["Zeta", "Beta"]), answer("chatgpt", false, ["Beta", "Alfa"]), answer("chatgpt", false, ["Alfa"])], ["Bradesco"], "Marca");
    expect(result.engines[0].others.map(item => [item.name, item.count])).toEqual([["Alfa", 2], ["Beta", 2], ["Zeta", 1], ["Bradesco", 0]]);
    expect(result.engines[0].others.find(item => item.name === "Bradesco")!.pct).toBe(0);
  });
  it("shows the top six and the brand outside them without registered priority", () => {
    const others = [entry("A", 9), entry("B", 8), entry("C", 7), entry("D", 6), entry("E", 5), entry("F", 4), entry("G", 3), entry("R1", 0, true), entry("R2", 0, true)];
    const split = splitVisible(buildRanking({ ...entry("Marca", 0), brand: true }, others));
    expect(split.visible.map(item => item.name)).toEqual(["A", "B", "C", "D", "E", "F", "Marca"]);
    expect(split.hiddenCount).toBe(3);
    const many = Array.from({ length: 8 }, (_, i) => entry(`R${i}`, 1, true));
    expect(splitVisible(buildRanking({ ...entry("Marca", 2), brand: true }, [...many, entry("U", 9)])).visible).toHaveLength(6);
  });
  it.each([
    [0, [5], "absent", "fora do ranking"],
    [4, [4], "tied", "1º empatado com A"],
    [4, [4, 4], "tied", "1º empatado"],
    [5, [4], "close-lead", "1º, por pouco"],
    [6, [4], "close-lead", "1º, por pouco"],
    [7, [4], "lead", "1º lugar"],
    [3, [4], "close-behind", "2º, perto do líder"],
    [2, [4, 3], "close-behind", "3º, perto do líder"],
    [1, [4, 3, 2], "behind", "4º lugar"],
    [3, [], "lead", "1º lugar"],
  ])("R5 brand %i against %j is %s", (brand, values, kind, chip) => {
    const position = positionOf(brand, values.map((count, i) => entry(String.fromCharCode(65 + i), count)));
    expect(position.kind).toBe(kind); expect(copy.chip(position)).toBe(chip);
  });
  it("R5 sentences name the best placed company, alphabetically on ties", () => {
    const s = (brand: number, values: [string, number][]) => copy.sentence(positionOf(brand, values.map(([n, c]) => entry(n, c))), "Marca", brand * 10, "chatgpt");
    expect(s(0, [["A", 2]])).toBe("Não apareceu nas respostas desta IA.");
    expect(s(4, [["Zeta", 4], ["Beta", 4]])).toBe("Uma resposta a mais muda o líder.");
    expect(s(5, [["A", 4]])).toBe("Diferença pequena, vale acompanhar.");
    expect(s(7, [["A", 4]])).toBe("Folga boa sobre A.");
    expect(s(3, [["A", 4]])).toBe("Diferença pequena para o líder.");
    expect(s(1, [["A", 4]])).toBe("A aparece mais nesta IA.");
  });
  it("reproduces the reference verification numbers", () => {
    const result = buildDominance(referenceRows(), COMPETITORS, "Sicredi");
    const [chatgpt, google] = result.engines;
    expect([chatgpt.id, chatgpt.total, chatgpt.brandCount, Math.round(chatgpt.brand.pct!)]).toEqual(["chatgpt", 15, 7, 47]);
    expect([google.id, google.total, google.brandCount, Math.round(google.brand.pct!)]).toEqual(["google_ai", 15, 11, 73]);
    expect(counts(chatgpt)).toMatchObject({ Sicoob: 7, "Itaú": 3, "Banco do Brasil": 3, Cresol: 3, Unicred: 2, Bradesco: 0 });
    expect(counts(google)).toMatchObject({ Sicoob: 9, "Itaú": 5, Cresol: 5, "Banco do Brasil": 4, Santander: 4, Bradesco: 2, Unicred: 1, Nubank: 3 });
    expect(copy.chip(chatgpt.position)).toBe("1º empatado com Sicoob");
    expect(copy.chip(google.position)).toBe("1º, por pouco");
    const all = result.engines.flatMap(engine => engine.others.map(item => normalizeName(item.name)));
    expect(all.some(name => /banco central|fgc/.test(name))).toBe(false);
    expect(result.summary.visible.map(item => [item.name, item.count, Math.round(item.pct!)])).toEqual([["Sicredi", 18, 60], ["Sicoob", 16, 53], ["Cresol", 8, 27], ["Itaú", 8, 27]]);
    expect([result.summary.brandCount, result.summary.total, result.summary.pct]).toEqual([18, 30, 60]);
  });
  it("returns empty results for empty input", () => {
    const result = buildDominance([], [], "Marca");
    expect(result.engines).toEqual([]); expect(result.summary).toMatchObject({ total: 0, brandCount: 0, pct: null, ranking: [], visible: [] });
  });
});

const brandEntry = (count: number) => ({ ...entry("Marca", count), brand: true });
describe("P206 ranking rules", () => {
  it("R6 shares tie ranks 1, 1, 3 and puts the brand first only on a tie", () => {
    expect(buildRanking(brandEntry(4), [entry("Zeta", 4), entry("Alfa", 2)]).map(e => [e.name, e.rank])).toEqual([["Marca", 1], ["Zeta", 1], ["Alfa", 3]]);
    expect(buildRanking(brandEntry(2), [entry("Zeta", 5), entry("Alfa", 5)]).map(e => [e.name, e.rank])).toEqual([["Alfa", 1], ["Zeta", 1], ["Marca", 3]]);
  });
  it("R6 places the brand third instead of pinning it", () => {
    const ranking = buildRanking(brandEntry(3), [entry("A", 5), entry("B", 4), entry("C", 2)]);
    expect(splitVisible(ranking).visible.map(e => [e.name, e.rank])).toEqual([["A", 1], ["B", 2], ["Marca", 3], ["C", 4]]);
  });
  it("R7 appends the brand with its real ninth rank after the sixth row", () => {
    const ranking = buildRanking(brandEntry(1), Array.from({ length: 8 }, (_, i) => entry(`E${i}`, 9 - i)));
    const split = splitVisible(ranking);
    expect(split.visible.map(e => e.rank)).toEqual([1, 2, 3, 4, 5, 6, 9]);
    expect(split.visible[6].brand).toBe(true); expect(split.hiddenCount).toBe(2);
  });
  it("R7 gives a registered fourteenth place no special slot", () => {
    const ranking = buildRanking(brandEntry(15), [...Array.from({ length: 12 }, (_, i) => entry(`E${i}`, 14 - i)), entry("Registered", 1, true)]);
    expect(splitVisible(ranking).visible.some(e => e.registered)).toBe(false);
    expect(ranking.find(e => e.registered)!.rank).toBe(14);
    expect(ranking.map(e => e.rank)).toEqual(Array.from({ length: 14 }, (_, i) => i + 1));
  });
  it("R7 fewer than six positive entries have no hidden rows", () => {
    const ranking = buildRanking(brandEntry(2), [entry("A", 1)]);
    expect(splitVisible(ranking)).toEqual({ visible: ranking, hiddenCount: 0 });
  });
  it("R7 registered zero stays hidden even if it would fit and has a real tied rank", () => {
    const ranking = buildRanking(brandEntry(1), [entry("A", 2), entry("R1", 0, true), entry("R2", 0, true)]);
    expect(splitVisible(ranking).visible.map(e => e.name)).toEqual(["A", "Marca"]);
    expect(splitVisible(ranking).hiddenCount).toBe(2);
    expect(ranking.filter(e => e.registered).map(e => e.rank)).toEqual([3, 3]);
  });
  it("R10 summary keeps four rows and appends the sixth-place brand", () => {
    const rows = Array.from({ length: 6 }, (_, i) => answer("chatgpt", i === 0, ["A", ...(i < 5 ? ["B"] : []), ...(i < 4 ? ["C"] : []), ...(i < 3 ? ["D"] : []), ...(i < 2 ? ["E"] : [])]));
    const summary = buildDominance(rows, [], "Marca").summary;
    expect(summary.visible.map(e => [e.name, e.rank])).toEqual([["A", 1], ["B", 2], ["C", 3], ["D", 4], ["Marca", 6]]);
  });
  it("R11 formats ranked labels and the hidden-count link", () => {
    expect(copy.rowLabel("Marca", 3, 15, 9)).toBe("9º, Marca: 3 de 15 respostas");
    expect(copy.showAll(8)).toBe("Mostrar o restante do ranking (8)");
    expect(copy.registeredItem("Itaú", 3, 100 / 3)).toBe("Itaú 3º (33%)");
  });
  it("R12 reference registered entries are in real ranking order", () => {
    const model = buildDominance(referenceRows(), COMPETITORS, "Sicredi");
    expect(model.engines.map(e => e.ranking.filter(r => r.registered).map(r => copy.registeredItem(r.name, r.rank, r.pct)))).toEqual([
      ["Sicoob 1º (47%)", "Banco do Brasil 3º (20%)", "Itaú 3º (20%)", "Unicred 6º (13%)", "Bradesco 8º (0%)"],
      ["Sicoob 2º (60%)", "Itaú 3º (33%)", "Banco do Brasil 5º (27%)", "Bradesco 9º (13%)", "Unicred 12º (7%)"],
    ]);
  });
});

describe("P209 short sentences", () => {
  it.each([
    [0, "absent", "Não apareceu nas respostas desta IA."],
    [4, "tied", "Uma resposta a mais muda o líder."],
    [5, "close-lead", "Diferença pequena, vale acompanhar."],
    [7, "lead", "Folga boa sobre A."],
    [3, "close-behind", "Diferença pequena para o líder."],
    [1, "behind", "A aparece mais nesta IA."],
  ])("%s produces %s without repeating percentages", (count, kind, text) => {
    const position = positionOf(Number(count), [entry("A", 4)]);
    expect(position.kind).toBe(kind);
    const sentence = copy.sentence(position, "Marca", Number(count) * 10, "google_ai");
    expect(sentence).toBe(text);
    expect(sentence).not.toContain("%");
  });
  it("keeps the no-leader fallback unchanged", () => {
    expect(copy.sentence(positionOf(3, []), "Marca", 30, "chatgpt")).toBe("Marca aparece em 30% das respostas.");
  });
});

describe("P210 public development banks", () => {
  it.each(["BNDES", "bndes", "BNDES Finame", "Banco Nacional de Desenvolvimento Econômico e Social"])("R2 excludes %s", name => {
    expect(isNonCompetitor(name)).toBe(true);
  });
  it.each(["Banco do Brasil", "Caixa Econômica Federal"])("R2 keeps banking competitor %s", name => {
    expect(isNonCompetitor(name)).toBe(false);
  });
  it("excludes unregistered BNDES from every ranking and hidden count", () => {
    const names = ["A", "B", "C", "D", "E", "F", "G", "H"];
    const rows = ["chatgpt", "google_ai", "claude"].map(engine => answer(engine, true, [...names, "BNDES", "BNDES Finame", "Banco Nacional de Desenvolvimento Econômico e Social"]));
    const result = buildDominance(rows, ["A"], "Marca");
    const withoutBndes = buildDominance(rows.map(row => ({ ...row, companies: names.map(name => ({ name })) })), ["A"], "Marca");
    expect(result).toEqual(withoutBndes);
    expect(result.engines).toHaveLength(3);
    result.engines.forEach(engine => {
      expect(engine.ranking.map(item => item.name)).toEqual(["Marca", ...names]);
      expect(engine.hiddenCount).toBe(3);
    });
    expect(result.summary.ranking.map(item => item.name)).toEqual(["Marca", ...names]);
  });
  it("keeps registered BNDES in every engine and the summary", () => {
    const rows = ["chatgpt", "google_ai", "claude"].map(engine => answer(engine, true, ["BNDES", "Banco do Brasil"]));
    const result = buildDominance(rows, ["BNDES"], "Marca");
    result.engines.forEach(engine => {
      expect(engine.ranking.find(item => item.name === "BNDES")).toMatchObject({ registered: true, count: 1, rank: 1 });
    });
    expect(result.summary.ranking.find(item => item.name === "BNDES")).toMatchObject({ registered: true, count: 3, rank: 1 });
  });
  it("removes only the unregistered Sicredi reference row without changing other positions", () => {
    const rows = referenceRows();
    const result = buildDominance(rows, COMPETITORS, "Sicredi");
    const withBndes = buildDominance(rows, [...COMPETITORS, "BNDES"], "Sicredi");
    result.engines.forEach((engine, i) => {
      expect(engine.ranking.map(item => [item.name, item.count, item.rank])).toEqual(withBndes.engines[i].ranking.filter(item => item.name !== "BNDES").map(item => [item.name, item.count, item.rank]));
    });
    const google = result.engines.find(engine => engine.id === "google_ai")!;
    expect(google.ranking).toHaveLength(14);
    expect(google.hiddenCount).toBe(8);
    expect(withBndes.engines.find(engine => engine.id === "google_ai")!.hiddenCount).toBe(9);
    expect(result.summary.ranking.map(item => [item.name, item.count, item.rank])).toEqual(withBndes.summary.ranking.filter(item => item.name !== "BNDES").map(item => [item.name, item.count, item.rank]));
  });
});
