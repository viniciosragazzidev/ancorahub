"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Eye, MessageCircle } from "@/components/icons";
import { BottomSheet } from "@/components/arc/bottom-sheet/bottom-sheet";
import { Button } from "@/components/arc/button/button";
import page from "@/components/lite/page/lite-page.module.css";
import styles from "./lead-social.module.css";

/** Back to the previous screen of the app; from outside (link, notification) it goes to the list. */
function BackButton({ fallbackHref }: { fallbackHref: string }) {
  const router = useRouter();
  function goBack() {
    const fromApp = typeof document !== "undefined" && document.referrer.startsWith(window.location.origin);
    if (fromApp && window.history.length > 1) router.back();
    else router.push(fallbackHref);
  }
  return (
    <Button variant="ghost" size="sm" className={`${page.iconButton} ${styles.backButton}`} aria-label="Voltar" title="Voltar" onClick={goBack}>
      <ArrowLeft size={20} aria-hidden="true" />
    </Button>
  );
}

/**
 * Conversation first. The eye owns all lead context, at every screen width.
 * dataFirst (corretor, 01/12/2026): the lead's data fills the screen and the top button flips to the messages
 * (the qualification and the WhatsApp history); the same button flips back to the data.
 */
export function LeadSocialLayout({ dataFirst = false, ...props }: LeadSocialLayoutProps & { dataFirst?: boolean }) {
  return dataFirst ? <DataFirstLayout {...props} /> : <ConversationFirstLayout {...props} />;
}

type LeadSocialLayoutProps = {
  header: ReactNode;
  next: ReactNode;
  details?: ReactNode;
  side?: ReactNode;
  conversation: ReactNode;
  detailOverlayActive?: boolean;
  actions?: ReactNode;
  /** Where the back button goes when there is no previous screen of the app (opened from a link or a notification). */
  backHref?: string;
  /** One more button beside "Dados" (25/11: Observações), with the same look; it gets the button class. */
  headerAction?: (className: string) => ReactNode;
};

function DataFirstLayout({ header, next, details, side, conversation, detailOverlayActive = false, actions, backHref, headerAction }: LeadSocialLayoutProps) {
  const [view, setView] = useState<"data" | "messages">("data");
  // The conversation mounts on the first open (it scrolls to the last message while visible) and stays mounted.
  const [messagesOpened, setMessagesOpened] = useState(false);
  const showMessages = view === "messages";
  function flip() {
    if (!showMessages) setMessagesOpened(true);
    setView(showMessages ? "data" : "messages");
  }
  return <div className={`${styles.root} ${styles.focusRoot}`}>
    <header className={styles.focusHeader}>
      <div className={styles.focusIdentity}>
        {backHref ? <BackButton fallbackHref={backHref} /> : null}
        <div className={styles.phoneHeaderMain}>{header}</div>
        {!detailOverlayActive && headerAction ? headerAction(styles.dataButton) : null}
        {!detailOverlayActive ? (
          <Button variant="ghost" size="sm" className={styles.dataButton} aria-label={showMessages ? "Ver dados do lead" : "Ver mensagens"} title={showMessages ? "Ver dados do lead" : "Ver mensagens"} onClick={flip}>
            {showMessages ? <Eye size={18} aria-hidden="true" /> : <MessageCircle size={18} aria-hidden="true" />}
            <span className={styles.dataShort} aria-hidden="true">{showMessages ? "Dados" : "Mensagens"}</span>
            <span className={styles.dataLong} aria-hidden="true">{showMessages ? "Dados do lead" : "Ver mensagens"}</span>
          </Button>
        ) : null}
      </div>
      {actions ? <div className={styles.focusActions}>{actions}</div> : null}
    </header>
    <section className={styles.dataView} hidden={showMessages} aria-label="Dados do lead">
      <div className={styles.dataInner}>
        {details}
        {next}
        {side}
      </div>
    </section>
    {messagesOpened ? (
      <section className={styles.conversation} hidden={!showMessages} aria-labelledby="lead-conversation-title">
        <h2 id="lead-conversation-title" className={styles.srOnly}>Mensagens do lead</h2>
        <div className={styles.conversationBody}>{conversation}</div>
      </section>
    ) : null}
  </div>;
}

function ConversationFirstLayout({ header, next, details, side, conversation, detailOverlayActive = false, actions, backHref, headerAction }: {
  header: ReactNode;
  next: ReactNode;
  details?: ReactNode;
  side?: ReactNode;
  conversation: ReactNode;
  detailOverlayActive?: boolean;
  actions?: ReactNode;
  /** Where the back button goes when there is no previous screen of the app (opened from a link or a notification). */
  backHref?: string;
  /** One more button beside "Dados" (25/11: Observações), with the same look; it gets the button class. */
  headerAction?: (className: string) => ReactNode;
}) {
  const eye = useRef<HTMLButtonElement>(null);
  const previousOverlay = useRef(detailOverlayActive);
  useEffect(() => {
    const returned = previousOverlay.current && !detailOverlayActive;
    previousOverlay.current = detailOverlayActive;
    if (!returned) return;
    const frame = requestAnimationFrame(() => eye.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [detailOverlayActive]);
  return <div className={`${styles.root} ${styles.focusRoot}`}>
    <header className={styles.focusHeader}>
      <div className={styles.focusIdentity}>
        {backHref ? <BackButton fallbackHref={backHref} /> : null}
        <div className={styles.phoneHeaderMain}>{header}</div>
        {!detailOverlayActive && headerAction ? headerAction(styles.dataButton) : null}
        {!detailOverlayActive && (next || details || side) ? (
          <BottomSheet className="arc-venancor" trigger={<Button ref={eye} variant="ghost" size="sm" className={styles.dataButton} aria-label="Ver dados do cliente" title="Ver dados do cliente"><Eye size={18} aria-hidden="true" /><span className={styles.dataShort} aria-hidden="true">Dados</span><span className={styles.dataLong} aria-hidden="true">Dados do lead</span></Button>}
            title="Dados do cliente" closeLabel="Fechar dados do cliente" detents={[0.92]}>
            <div className="flex min-w-0 flex-col gap-4 pb-6">
              {next}
              {details}
              {side}
            </div>
          </BottomSheet>
        ) : null}
      </div>
      {actions ? <div className={styles.focusActions}>{actions}</div> : null}
    </header>
    <section className={styles.conversation} aria-labelledby="lead-conversation-title">
      <h2 id="lead-conversation-title" className={styles.srOnly}>Conversa no WhatsApp</h2>
      <div className={styles.conversationBody}>{conversation}</div>
    </section>
  </div>;
}
