"use client";

import { type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Loader } from "lucide-react";
import { CheckCircle, XCircle } from "@/components/icons/lucide-marker";
import { useInterfaceMotionEnabled } from "@/components/motion/interface-motion-provider";
import { useArcScopeEnabled } from "@/components/arc/arc-scope-context";

import { transitions } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { buttonVariants, type ButtonVariants } from "./button-variants";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ButtonState = "idle" | "loading" | "success" | "error";

type CleanButtonProps = Omit<
  React.ButtonHTMLAttributes<HTMLButtonElement>,
  "onDrag" | "onDragStart" | "onDragEnd" | "onAnimationStart"
>;

export interface StatefulButtonProps
  extends CleanButtonProps,
    ButtonVariants {
  /** Current state of the button. */
  state?: ButtonState;
  /** Icon displayed in idle state (end slot). */
  icon?: ReactNode;
  /** Text shown while loading. */
  loadingText?: ReactNode;
  /** Text shown on success. */
  successText?: ReactNode;
  /** Text shown on error. */
  errorText?: ReactNode;
  /** Override press scale (default 0.96). */
  pressScale?: number;
}

// ---------------------------------------------------------------------------
// Slot content per state
// ---------------------------------------------------------------------------

const stateIcon: Record<ButtonState, ReactNode> = {
  idle: null,
  loading: <Loader className="size-4 animate-spin" />,
  success: <CheckCircle className="size-4" />,
  error: <XCircle className="size-4" />,
};

const pressTransition = transitions.fast;

const swapVariants = {
  initial: { opacity: 0, y: 6 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -6 },
};

// ---------------------------------------------------------------------------
// StatefulButton
// ---------------------------------------------------------------------------

export function StatefulButton({
  state = "idle",
  children,
  icon,
  loadingText = "Aguarde…",
  successText = "Concluído",
  errorText = "Tentar novamente",
  variant = "default",
  size = "default",
  pressScale = 0.96,
  className,
  disabled,
  ...props
}: StatefulButtonProps) {
  const directorLite = useArcScopeEnabled();
  const reduce = useReducedMotion();
  const motionEnabled = useInterfaceMotionEnabled() && !reduce;
  const isPendingOrComplete = state === "loading" || state === "success";

  const stateContent: Record<ButtonState, ReactNode> = {
    idle: (
      <span className="flex items-center gap-2">
        {children}
        {icon}
      </span>
    ),
    loading: (
      <span className="flex items-center gap-2">
        {stateIcon.loading}
        {loadingText}
      </span>
    ),
    success: (
      <span className="flex items-center gap-2">
        {stateIcon.success}
        {successText}
      </span>
    ),
    error: (
      <span className="flex items-center gap-2">
        {stateIcon.error}
        {errorText}
      </span>
    ),
  };

  return (
    <motion.button
      data-slot="button"
      data-motion="static"
      data-variant={directorLite ? variant : undefined}
      data-size={directorLite ? size : undefined}
      data-state={state}
      type="button"
      disabled={disabled || isPendingOrComplete}
      aria-busy={state === "loading"}
      className={cn(
        buttonVariants({ variant, size }),
        "relative overflow-hidden",
        state === "success" && "bg-success border-success text-success-foreground",
        state === "error" && "bg-destructive/10 text-destructive border-destructive/20",
        className,
      )}
      whileTap={motionEnabled ? { scale: pressScale } : undefined}
      transition={motionEnabled ? pressTransition : { duration: 0 }}
      {...props}
    >
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={state}
          variants={motionEnabled ? swapVariants : undefined}
          initial={motionEnabled ? "initial" : false}
          animate={motionEnabled ? "animate" : undefined}
          exit={motionEnabled ? "exit" : undefined}
          transition={motionEnabled ? transitions.fast : { duration: 0 }}
          className="flex items-center gap-2 whitespace-nowrap"
        >
          {stateContent[state]}
        </motion.span>
      </AnimatePresence>
    </motion.button>
  );
}
