import { motion } from "framer-motion";
import { Target } from "lucide-react";
import { InfoTooltip } from "@/components/InfoTooltip";
import { useBrandSettings } from "@/hooks/useBrandSettings";
import { EmptyStatePage } from "@/components/dashboard/EmptyStatePage";
import { DominanceSection } from "@/components/dashboard/dominancia/DominanceSection";
import { dominanceCopy as copy } from "@/components/dashboard/dominancia/dominance-copy";

export default function DominanciaPage() {
  const { data: settings, isLoading } = useBrandSettings();
  if (isLoading) return null;
  if (!settings?.brand_name) return <EmptyStatePage icon={<Target className="h-12 w-12" />} title={copy.title} subtitle={copy.subtitle} message={copy.noBrandTitle} description={copy.noBrand} hasBrand={false} />;
  return <div className="space-y-6 max-w-6xl">
    <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}>
      <h1 className="flex items-center text-2xl font-bold font-display text-foreground">{copy.title} <InfoTooltip text={copy.tooltip} /></h1>
      <p className="text-foreground/70 mt-1">{copy.subtitle}</p>
    </motion.div>
    <DominanceSection key={`dominance-${settings.id}`} brandId={settings.id} brandName={settings.brand_name} />
  </div>;
}
