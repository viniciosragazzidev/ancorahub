"use client";

/** Gaveta da revisão (artifact "IA · Treinar a IA", quadros Main e Celular): 480px à direita; no celular, de baixo. */
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import type { ReactNode } from "react";

import { useArcPortalTarget } from "@/components/arc/arc-scope-context";
import { cn } from "@/lib/utils";

import t from "./treinar.module.css";

export function CloseIcon() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>;
}

export function ReviewSheet({ open, onOpenChange, title, subtitle, children }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
}) {
  const container = useArcPortalTarget();
  return (
    <DialogPrimitive.Root open={open} onOpenChange={(next) => onOpenChange(next)}>
      <DialogPrimitive.Portal container={container ?? undefined}>
        <div className={cn("arc-venancor")} data-skin="diretor" style={{ display: "contents" }}>
          <DialogPrimitive.Backdrop className={t.scrim} />
          <DialogPrimitive.Popup className={t.sheet} aria-label="Revisar caso">
            <span className={t.grip} aria-hidden="true" />
            <div className={t.sheetHead}>
              <div className={t.sheetTitleWrap}>
                <DialogPrimitive.Title className={t.sheetTitle}>{title}</DialogPrimitive.Title>
                {subtitle ? <DialogPrimitive.Description className={t.sheetSub}>{subtitle}</DialogPrimitive.Description> : null}
              </div>
              <DialogPrimitive.Close className={t.close} aria-label="Fechar"><CloseIcon /></DialogPrimitive.Close>
            </div>
            {children}
          </DialogPrimitive.Popup>
        </div>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
