"use client";

import { useRouter } from "next/navigation";
import { ChevronLeft } from "@/components/icons/lucide-marker";

import { cn } from "@/lib/utils";

import { goBackInApp } from "./light-navigation";

/**
 * Goes back in history when the previous entry is inside the app, otherwise to
 * the parent route (replacing the current entry, so back never loops between two
 * screens). A deep link (push notification, shared URL) never "goes back" out of the app.
 */
export function LightBackButton({ fallbackHref, alwaysParent = false, className }: { fallbackHref: string; alwaysParent?: boolean; className?: string }) {
  const router = useRouter();

  return (
    <button
      type="button"
      aria-label="Voltar"
      onClick={() => goBackInApp(router, fallbackHref, alwaysParent)}
      className={cn(
        "grid size-11 shrink-0 place-items-center rounded-full bg-(--surface) text-(--foreground) shadow-(--shadow-resting) transition-transform active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100",
        className,
      )}
    >
      <ChevronLeft className="size-[18px]" aria-hidden="true" />
    </button>
  );
}
