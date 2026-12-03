/** Ícones copiados do artifact aprovado (traço 2, cantos redondos), para a tela ficar 1:1. */
import type { ReactNode } from "react";

function Svg({ children, width = 2, join = false }: { children: ReactNode; width?: number; join?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin={join ? "round" : undefined} aria-hidden="true">
      {children}
    </svg>
  );
}

export const IconBack = () => <Svg><path d="m15 18-6-6 6-6" /></Svg>;
export const IconNext = () => <Svg><path d="m9 18 6-6-6-6" /></Svg>;
export const IconDown = () => <Svg><path d="m6 9 6 6 6-6" /></Svg>;
export const IconPlus = () => <Svg><path d="M12 5v14M5 12h14" /></Svg>;
export const IconClose = () => <Svg><path d="M18 6 6 18M6 6l12 12" /></Svg>;
export const IconInfo = () => <Svg><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 7.5v.01" /></Svg>;
export const IconAlert = () => <Svg><circle cx="12" cy="12" r="9" /><path d="M12 8v5M12 16.5v.01" /></Svg>;
export const IconFile = () => <Svg join><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /></Svg>;
export const IconCheck = () => <Svg width={2.4} join><path d="m5 12 5 5 9-10" /></Svg>;
export const IconCalendar = () => <Svg><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M9 3v4M15 3v4" /></Svg>;
export const IconSearch = () => <Svg><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></Svg>;
export const IconExternal = () => <Svg><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></Svg>;
export const IconDownload = () => <Svg><path d="M12 4v12m0 0-5-5m5 5 5-5" /><path d="M5 20h14" /></Svg>;
export const IconUpload = () => <Svg join><path d="M12 16V4m0 0-5 5m5-5 5 5" /><path d="M5 20h14" /></Svg>;
export const IconAnchor = () => <Svg><circle cx="12" cy="5" r="2" /><path d="M12 7v14M5 12H3a9 9 0 0 0 18 0h-2M8 10h8" /></Svg>;
export const IconDots = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>
);
