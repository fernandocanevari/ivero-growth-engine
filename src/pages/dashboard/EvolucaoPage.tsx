import { motion } from "framer-motion";
import { TrendingUp } from "lucide-react";
import { useBrandSettings } from "@/hooks/useBrandSettings";
import { EmptyStatePage } from "@/components/dashboard/EmptyStatePage";
import { EvolutionSection } from "@/components/dashboard/evolucao/EvolutionSection";
import { evolutionCopy as copy } from "@/components/dashboard/evolucao/evolution-copy";

export default function EvolucaoPage() {
  const { data: settings, isLoading } = useBrandSettings();
  if (isLoading) return null;
  if (!settings?.brand_name) return <EmptyStatePage icon={<TrendingUp className="h-12 w-12" />} title={copy.title} subtitle={copy.subtitle} message={copy.noBrandTitle} description={copy.noBrand} hasBrand={false} />;
  return <div className="space-y-6 max-w-6xl">
    <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}>
      <h1 className="text-2xl font-bold font-display text-foreground">{copy.title}</h1>
      <p className="text-foreground/70 mt-1">{copy.subtitle}</p>
    </motion.div>
    <EvolutionSection key={`evolution-${settings.id}`} brandId={settings.id} brandName={settings.brand_name} />
  </div>;
}