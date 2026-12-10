"use client";

/** Gaveta da Prospecção (quadros NovaProspeccao, Empresa e Celular): 480px à direita; no celular, de baixo. */
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import type { ReactNode } from "react";

import { useArcPortalTarget } from "@/components/arc/arc-scope-context";

import { CloseIcon } from "./icons";
import s from "./prospeccao.module.css";

export function ProspectSheet({ open, onOpenChange, title, subtitle, label, menu, children }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  subtitle?: ReactNode;
  label: string;
  menu?: ReactNode;
  children: ReactNode;
}) {
  const container = useArcPortalTarget();
  return (
    <DialogPrimitive.Root open={open} onOpenChange={(next) => onOpenChange(next)}>
      <DialogPrimitive.Portal container={container ?? undefined}>
        <div className="arc-venancor" data-skin="diretor" style={{ display: "contents" }}>
          <DialogPrimitive.Backdrop className={s.scrim} />
          <DialogPrimitive.Popup className={s.sheet} aria-label={label}>
            <span className={s.grip} aria-hidden="true" />
            <div className={s.sheetHead}>
              <div className={s.sheetTitleWrap}>
                <DialogPrimitive.Title className={s.sheetTitle}>{title}</DialogPrimitive.Title>
                {subtitle ? <DialogPrimitive.Description className={`${s.sheetSub} ${s.num}`}>{subtitle}</DialogPrimitive.Description> : null}
              </div>
              {menu}
              <DialogPrimitive.Close className={`${s.iconBtn} ${s.closeBtn}`} aria-label="Fechar"><CloseIcon /></DialogPrimitive.Close>
            </div>
            {children}
          </DialogPrimitive.Popup>
        </div>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
