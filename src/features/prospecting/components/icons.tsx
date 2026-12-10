/** Ícones de traço do artifact "Marketing · Prospecção". */
const base = { fill: "none", stroke: "currentColor", strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;

export const ChevronDown = () => <svg width="16" height="16" viewBox="0 0 24 24" strokeWidth="1.8" {...base}><path d="M6 9l6 6 6-6" /></svg>;
export const BackIcon = () => <svg width="18" height="18" viewBox="0 0 24 24" strokeWidth="1.8" {...base}><path d="M15 18l-6-6 6-6" /></svg>;
export const PlusIcon = () => <svg width="16" height="16" viewBox="0 0 24 24" strokeWidth="2" {...base}><path d="M12 5v14M5 12h14" /></svg>;
export const CloseIcon = ({ size = 18 }: { size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" strokeWidth={size < 16 ? 2 : 1.8} {...base}><path d="M6 6l12 12M18 6L6 18" /></svg>;
export const SearchIcon = () => <svg width="22" height="22" viewBox="0 0 24 24" strokeWidth="1.8" {...base}><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4 4" /></svg>;
export const CheckIcon = () => <svg width="12" height="12" viewBox="0 0 24 24" strokeWidth="3" {...base}><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>;
export const MoreIcon = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></svg>;
