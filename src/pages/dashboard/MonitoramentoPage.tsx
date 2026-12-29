import { motion } from "framer-motion";
import { BarChart3 } from "lucide-react";
import { useBrandSettings } from "@/hooks/useBrandSettings";
import { EmptyStatePage } from "@/components/dashboard/EmptyStatePage";
import { QuestionsSection } from "@/components/dashboard/monitoramento/QuestionsSection";
import { ResultsSection } from "@/components/dashboard/monitoramento/ResultsSection";

export default function MonitoramentoPage() {
  const { data: settings, isLoading } = useBrandSettings();
  const hasBrand = !!settings?.brand_name;
  if (isLoading) return null;
  if (!hasBrand) return <EmptyStatePage
    icon={<BarChart3 className="h-12 w-12" />}
    title="Monitoramento Multi-IA"
    subtitle="Acompanhe menções da sua marca em cada modelo de IA."
    message="Nenhum dado de monitoramento disponível ainda"
    description="Configure sua marca nas configurações para começar."
    hasBrand={false}
  />;
  return <div className="space-y-6 max-w-6xl">
    <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}>
      <h1 className="text-2xl font-bold font-display text-foreground">Monitoramento Multi-IA</h1>
      <p className="text-foreground/70 mt-1">Acompanhe menções da sua marca em cada modelo de IA.</p>
    </motion.div>
    <ResultsSection key={`results-${settings.id}`} brandId={settings.id} brandName={settings.brand_name} />
    <QuestionsSection key={settings.id} brandId={settings.id} />
  </div>;
}
