/**
 * "Unidade" e "WhatsApp" no visual Lite. Mesmas informações da aba atual: o estado da unidade (sem edição aqui, as
 * alterações ficam na Central de Distribuição) e o atalho para o WhatsApp pessoal.
 */
import Link from "next/link";
import { ArrowRight } from "@/components/icons";

import { formatLiteDate } from "@/components/lite/format/date";
import page from "@/components/lite/page/lite-page.module.css";

import styles from "@/components/lite/page/lite-sections.module.css";
import { StatusDot } from "@/components/lite/vivo";

type BranchInfo = { id: string; name: string; status: "active" | "inactive"; acceptingLeads: boolean; autoDistribute: boolean; createdAt: Date };

export function UnitLite({ branch }: { branch: BranchInfo | null }) {
  if (!branch) {
    return (
      <div className={styles.group}>
        <div className={styles.row}>
          <div className={styles.rowText}>
            <p className={styles.rowTitle}>Todas as unidades da corretora</p>
            <p className={styles.rowDescription}>
              A identidade da unidade continua em Filiais. Recebimento, auto-distribuição, filas, regras e elegibilidade são definidos em um único lugar: a Central de Distribuição.
            </p>
          </div>
        </div>
        <div className={styles.footer}>
          <Link href="/distribuicao?view=filas" className={styles.link}>
            Abrir a Central de Distribuição
            <ArrowRight aria-hidden="true" size={16} />
          </Link>
        </div>
      </div>
    );
  }
  const active = branch.status === "active";
  return (
    <div className={styles.group}>
      <div className={styles.row}>
        <div className={styles.rowText}>
          <p className={styles.rowTitle}>{branch.name}</p>
          <p className={styles.rowDescription}>Criada em {formatLiteDate(branch.createdAt, { day: "numeric", month: "long", year: "numeric" })}</p>
        </div>
        <StatusDot tone={active ? "success" : "neutral"}>{active ? "Ativa" : "Inativa"}</StatusDot>
      </div>
      <div className={styles.row}>
        <div className={styles.rowText}>
          <p className={styles.rowTitle}>Configuração de distribuição</p>
          <p className={styles.rowDescription}>Esta tela mostra o estado da unidade; todas as alterações de recebimento e distribuição ficam na Central de Distribuição.</p>
        </div>
        <div className={styles.badges}>
          <StatusDot tone={branch.acceptingLeads ? "success" : "neutral"}>{branch.acceptingLeads ? "Recebendo leads" : "Recebimento pausado"}</StatusDot>
          <StatusDot tone={branch.autoDistribute ? "success" : "neutral"}>{branch.autoDistribute ? "Auto-distribuição ativa" : "Auto-distribuição pausada"}</StatusDot>
        </div>
      </div>
      <div className={styles.footer}>
        <Link href="/distribuicao?view=filas" className={page.button}>Abrir a Central de Distribuição</Link>
      </div>
    </div>
  );
}

export function WhatsappLite() {
  return (
    <div className={styles.group}>
      <div className={styles.row}>
        <div className={styles.rowText}>
          <p className={styles.rowTitle}>WhatsApp pessoal de atendimento</p>
          <p className={styles.rowDescription}>Conecte somente o número usado por você. A conexão é isolada por usuário e não altera a identidade da corretora.</p>
        </div>
        <Link href="/integrations/whatsapp" className={page.primaryButton}>Configurar meu WhatsApp</Link>
      </div>
    </div>
  );
}
