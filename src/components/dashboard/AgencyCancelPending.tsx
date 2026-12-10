import { useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { readFunctionErrorMessage } from "@/lib/function-error";
import { formatBRL } from "@/lib/pricing-rules";

const FALLBACK = "Não conseguimos cancelar o pedido agora. Tente de novo em instantes.";

export function AgencyCancelPending({ brandId, brandName, valor, onDone }: { brandId: string; brandName: string; valor: number | null; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const close = () => { if (!busy) setOpen(false); };

  const confirm = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    let data: { ok?: boolean } | null = null;
    let error: unknown = null;
    try {
      try {
        const response = await supabase.functions.invoke("agency-manage-brand", {
          body: { action: "cancel_pending", brand_id: brandId },
        });
        data = response.data;
        error = response.error;
      } catch (e) {
        error = e;
      }
      if (!error && data?.ok) {
        setOpen(false);
        toast({ title: "Pedido cancelado", description: "A cobrança foi cancelada. Você já pode incluir ou reativar outra marca." });
        onDone();
      } else {
        toast({
          title: "Não foi possível cancelar",
          description: await readFunctionErrorMessage(error, data, FALLBACK),
          variant: "destructive",
        });
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <>
      <Button variant="link" className="h-auto p-0 text-xs font-normal text-[#854F0B] underline underline-offset-2" data-testid="agency-cancel-pending" onClick={() => setOpen(true)}>
        Cancelar pedido
      </Button>
      <Dialog open={open} onOpenChange={(o) => !o && close()}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Cancelar o pedido da {brandName}?</DialogTitle>
            <DialogDescription className="sr-only">Cancelar pedido</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-foreground">
              {valor != null
                ? `Vamos cancelar a cobrança de ${formatBRL(valor)}. Nada muda na sua assinatura e você pode pedir de novo quando quiser.`
                : "Vamos cancelar a cobrança em aberto. Nada muda na sua assinatura e você pode pedir de novo quando quiser."}
            </p>
            <p className="text-sm text-muted-foreground">Se você já pagou, não cancele: a confirmação chega aqui em instantes.</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={close} disabled={busy}>Voltar</Button>
            <Button variant="destructive" data-testid="agency-cancel-pending-confirm" onClick={confirm} disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-label="Enviando" /> : "Cancelar pedido"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
