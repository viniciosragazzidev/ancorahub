import { redirect } from "next/navigation";

/** Listas da equipe mudaram para Leads › Leads Listagens (1/12/2026, pedido do diretor). */
export default function TeamListsRoute() {
  redirect("/leads?fonte=listagem");
}
