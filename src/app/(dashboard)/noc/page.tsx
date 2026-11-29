import { redirect } from "next/navigation";

/** "Ao vivo" (Centro de operações) saiu do produto em 29/11/2026; links antigos caem no Painel. */
export default function NocPage() {
  redirect("/dashboard");
}
