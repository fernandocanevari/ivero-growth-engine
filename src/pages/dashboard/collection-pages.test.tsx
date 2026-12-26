import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  functions: { invoke },
  auth: { getUser: async () => ({ data: { user: { id: "u" } } }), getSession: async () => ({ data: { session: { user: { id: "u" } } } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
  from: (table: string) => {
    const q: any = {}; for (const name of ["select", "eq", "order", "limit", "not", "in", "is", "upsert", "update"]) q[name] = () => q;
    q.maybeSingle = async () => ({ data: table === "profiles" ? { account_type: "individual" } : null, error: null });
    q.then = (resolve: any) => Promise.resolve({ data: [], count: 0, error: null }).then(resolve);
    return q;
  },
} }));
import MonitoramentoPage from "./MonitoramentoPage";
import DashboardOverview from "./DashboardOverview";
import { questionCopy } from "@/components/dashboard/monitoramento/questions-copy";
const base = { ok: true, questions: [], plan_allowed: true, can_change: true, review_due: false, adjustable: false, suggestions_left_today: 3, locked_until: null, latest_reading: null, latest_suggestion: null };
let client: QueryClient;
beforeEach(() => { localStorage.clear(); invoke.mockReset(); invoke.mockResolvedValue({ data: base }); client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } }); });
afterEach(() => { cleanup(); client.clear(); });
const mount = (node: React.ReactNode) => render(<QueryClientProvider client={client}><MemoryRouter>{node}</MemoryRouter></QueryClientProvider>);
function seed(brand: object | null) {
  client.setQueryData(["brand_settings"], brand); client.setQueryData(["auth-user-id"], "u"); client.setQueryData(["has-diagnostic", "u"], false); client.setQueryData(["brand_profile"], null); client.setQueryData(["onboarding_responses"], null); client.setQueryData(["competitors", "b"], []); client.setQueryData(["user_roles", "u"], []);
}
it("no brand keeps the existing empty state without calling the function", async () => { seed(null); mount(<MonitoramentoPage />); expect(await screen.findByText("Nenhum dado de monitoramento disponível ainda")).toBeInTheDocument(); expect(screen.getByRole("button", { name: /Configurar marca/ })).toBeInTheDocument(); expect(invoke).not.toHaveBeenCalled(); });
it("brand shows the real question section and no mock charts or totals", async () => { seed({ id: "b", brand_name: "Marca" }); mount(<MonitoramentoPage />); await screen.findByText(questionCopy.startTitle); expect(screen.getByRole("heading", { name: "Monitoramento Multi-IA" })).toBeInTheDocument(); expect(screen.queryByText("Total de Menções")).toBeNull(); expect(document.querySelector(".recharts-wrapper")).toBeNull(); expect(invoke.mock.calls.every(c => c[1].body.action === "status")).toBe(true); });
it("the real overview remains visible while its status request is pending", async () => { seed({ id: "b", brand_name: "Marca" }); invoke.mockImplementation(() => new Promise(() => {})); mount(<DashboardOverview />); expect(await screen.findByText("Seu diagnóstico ainda não foi gerado")).toBeInTheDocument(); expect(screen.queryByText(questionCopy.review)).toBeNull(); await waitFor(() => expect(invoke).toHaveBeenCalled()); expect(invoke.mock.calls.every(c => c[1].body.action === "status")).toBe(true); });
it("the real overview adds the compact review link without paid actions", async () => { seed({ id: "b", brand_name: "Marca" }); invoke.mockResolvedValue({ data: { ...base, review_due: true } }); mount(<DashboardOverview />); expect(await screen.findByText(questionCopy.review)).toBeInTheDocument(); expect(screen.getByRole("link", { name: /Ver novas sugestões/ })).toHaveAttribute("href", "/dashboard/monitoramento"); expect(screen.getByText("Seu diagnóstico ainda não foi gerado")).toBeInTheDocument(); expect(invoke.mock.calls.every(c => c[1].body.action === "status")).toBe(true); });
