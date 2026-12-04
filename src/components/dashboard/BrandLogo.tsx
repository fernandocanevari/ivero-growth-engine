import { useEffect, useState } from "react";
import { brandInitials } from "@/components/dashboard/agency-billing-theme";

interface BrandLogoProps {
  name: string | null | undefined;
  logoUrl?: string | null;
  /** Classes da caixa do avatar (tamanho, arredondamento, tom). */
  className?: string;
  testId?: string;
}

/** Avatar da marca: logo quando houver URL válida, senão as iniciais de sempre. Nunca busca nada. */
export function BrandLogo({ name, logoUrl, className = "", testId }: BrandLogoProps) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [logoUrl]);
  const showImg = typeof logoUrl === "string" && logoUrl !== "" && !failed;
  if (showImg) {
    return (
      <span aria-hidden="true" data-testid={testId} className={`${className} overflow-hidden bg-white`}>
        <img
          src={logoUrl}
          alt={`Logo ${name ?? ""}`.trim()}
          loading="lazy"
          className="h-full w-full object-contain bg-white"
          onError={() => setFailed(true)}
        />
      </span>
    );
  }
  return (
    <span aria-hidden="true" data-testid={testId} className={className}>
      {brandInitials(name)}
    </span>
  );
}
