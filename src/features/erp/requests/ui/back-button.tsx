"use client";

import { useRouter } from "next/navigation";

import { goBackInApp } from "@/components/light/light-navigation";

import { IconBack } from "./icons";
import styles from "./requests.module.css";

export function BackButton({ fallback }: { fallback: string }) {
  const router = useRouter();
  return <button type="button" className={styles.ic} aria-label="Voltar" onClick={() => goBackInApp(router, fallback)}><IconBack /></button>;
}
