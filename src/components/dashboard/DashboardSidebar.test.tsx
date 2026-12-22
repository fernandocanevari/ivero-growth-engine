import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";
import { SidebarProvider } from "@/components/ui/sidebar";

// --- Mocks dos hooks consumidos pela sidebar ---
let IS_ADMIN = false;
vi.mock("@/hooks/useUserRole", () => ({
  useUserRole: () => ({ isAdmin: IS_ADMIN, isLoading: false }),
}));
vi.mock("@/hooks/useBrandSettings", () => ({
  useBrandSettings: () => ({ data: { brand_name: "Minha Marca" } }),
}));
vi.mock("@/hooks/useSubscriptionStatus", () => ({
  useSubscriptionStatus: () => ({ isPaid: true, isTrial: false, isAdmin: IS_ADMIN, isLoading: false }),
}));
vi.mock("@/hooks/usePerceptionAlerts", () => ({
  usePerceptionAlerts: () => ({ unreadCount: 0 }),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { signOut: vi.fn().mockResolvedValue({}) } },
}));
vi.mock("@/lib/analytics", () => ({ resetIdentity: vi.fn() }));

import { DashboardSidebar } from "./DashboardSidebar";

function Harness({ initialPath = "/dashboard/visibilidade-ia" }: { initialPath?: string }) {
  function CurrentPath() {
    const loc = useLocation();
    return <span data-testid="current-path">{loc.pathname}</span>;
  }
  return (
    <MemoryRouter initialEntries={[initialPath]}>
      <SidebarProvider>
        <DashboardSidebar />
        <Routes>
          <Route path="/dashboard" element={<div data-testid="page-content">Conteúdo Dashboard</div>} />
          <Route path="/dashboard/visibilidade-ia" element={<div data-testid="page-content">Conteúdo Visibilidade IA</div>} />
          <Route path="*" element={<CurrentPath />} />
        </Routes>
      </SidebarProvider>
    </MemoryRouter>
  );
}

describe("DashboardSidebar — persistência após navegação", () => {
  beforeEach(() => {
    document.cookie = "";
    IS_ADMIN = false;
  });

  it("renderiza o item Painel com link para /dashboard", () => {
    render(<Harness />);
    const link = screen.getByRole("link", { name: /^Painel$/i });
    expect(link).toBeInTheDocument();
    expect(link).toHaveAttribute("href", "/dashboard");
  });

  it("permanece renderizada após clicar em 'Painel' e carregar a página", () => {
    render(<Harness initialPath="/dashboard/visibilidade-ia" />);

    expect(screen.getByText("Ivero")).toBeInTheDocument();
    expect(screen.getByText("Conteúdo Visibilidade IA")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: /^Painel$/i }));

    // Sidebar continua montada E página de destino renderizou
    expect(screen.getByText("Ivero")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Painel$/i })).toBeInTheDocument();
    expect(screen.getByText("Conteúdo Dashboard")).toBeInTheDocument();
  });

  it("mantém a sidebar ao navegar entre sub-rotas e migra o aria-current", () => {
    render(<Harness initialPath="/dashboard" />);

    expect(screen.getByRole("link", { name: /^Painel$/i })).toHaveAttribute("aria-current", "page");

    fireEvent.click(screen.getByRole("link", { name: /Visibilidade IA/i }));

    expect(screen.getByText("Ivero")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Painel$/i })).not.toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: /Visibilidade IA/i })).toHaveAttribute("aria-current", "page");
  });

  it("após remount (simulando reload) a sidebar volta com Painel ativo", () => {
    const { unmount } = render(<Harness initialPath="/dashboard" />);
    expect(screen.getByText("Ivero")).toBeInTheDocument();
    unmount();

    render(<Harness initialPath="/dashboard" />);
    expect(screen.getByText("Ivero")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Painel$/i })).toHaveAttribute("aria-current", "page");
  });

  it("aplica as classes de contraste do estado ativo no item selecionado", () => {
    render(<Harness initialPath="/dashboard" />);
    const link = screen.getByRole("link", { name: /^Painel$/i });
    expect(link.className).toMatch(/bg-primary\/10/);
    expect(link.className).toMatch(/text-primary/);
    expect(link.className).toMatch(/before:bg-primary/);
  });

  it("NÃO marca o item Painel como ativo quando em uma sub-rota (end: true)", () => {
    render(<Harness initialPath="/dashboard/visibilidade-ia" />);
    const link = screen.getByRole("link", { name: /^Painel$/i });
    expect(link).not.toHaveAttribute("aria-current", "page");
  });

  it("não mostra o teste do Diagnóstico para quem não é admin", () => {
    render(<Harness />);
    expect(screen.queryByRole("link", { name: "Teste do Diagnóstico" })).not.toBeInTheDocument();
  });

  it("mostra o teste do Diagnóstico ao admin ao lado da calibração", () => {
    IS_ADMIN = true;
    render(<Harness />);
    expect(screen.getByRole("link", { name: "Teste do Diagnóstico" })).toHaveAttribute("href", "/dashboard/admin/teste-diagnostico");
    expect(screen.getByRole("link", { name: "Comparação ChatGPT" })).toBeInTheDocument();
  });
});
