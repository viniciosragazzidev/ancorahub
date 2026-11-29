/** Corpo da seção "Extensão" no visual Lite, a partir dos dados já carregados (sem acesso ao banco aqui). */
import page from "@/components/lite/page/lite-page.module.css";
import { updateExtensionSettingsAction } from "@/features/browser-extension/actions";
import { desconectarExtensaoAction } from "@/features/browser-extension/conexao-actions";

import { ExtensionConnectLite, ExtensionHelpLite } from "./extension-lite-parts";
import styles from "@/components/lite/page/lite-sections.module.css";
import { StatusDot } from "@/components/lite/vivo";

export type ExtensionLiteData = { enabled: boolean; minimumVersion: string; extensionVersion: string; canConfigure: boolean; conectada: boolean };

export function ExtensionLiteView({ data }: { data: ExtensionLiteData }) {
  return (
    <div className={styles.group}>
      <div className={styles.row}>
        <div className={styles.rowText}>
          <p className={styles.rowTitle}>Atendimento contextual no WhatsApp Web</p>
          <p className={styles.rowDescription}>Conecte o seu navegador ao CRM para abrir rapidamente o lead certo durante o atendimento. A extensão nunca envia mensagens automaticamente.</p>
        </div>
      </div>
      <div className={styles.formBody}>
        <div className={styles.badges}>
          <a href="/downloads/ancorahub-assistant.zip" download className={page.primaryButton}>Baixar extensão v{data.extensionVersion}</a>
          <ExtensionHelpLite version={data.extensionVersion} />
        </div>
        <p className={styles.note}>Versão do pacote: {data.extensionVersion} · Versão mínima: {data.minimumVersion}. Para atualizar, baixe e extraia a nova versão pelo CRM e clique em “Atualizar” em chrome://extensions.</p>
        <p className={styles.note}>Para instalar: abra chrome://extensions, ative o modo desenvolvedor, clique em “Carregar sem compactação” e escolha a pasta extraída. Depois, no popup da extensão, clique em “Conectar ao CRM”; o código desta tela fica como alternativa.</p>
      </div>
      <div className={styles.row}>
        {data.canConfigure ? (
          <form action={updateExtensionSettingsAction} className={styles.badges} style={{ alignItems: "center" }}>
            <input type="hidden" name="enabled" value={data.enabled ? "false" : "true"} />
            <button type="submit" className={page.button}>{data.enabled ? "Desativar para a empresa" : "Habilitar para a empresa"}</button>
            <StatusDot tone={data.enabled ? "success" : "neutral"}>{data.enabled ? "Ativa para a empresa" : "Desativada pela empresa"}</StatusDot>
          </form>
        ) : (
          <p className={styles.note}>A disponibilidade é definida pelo Diretor. Quando habilitada, você pode instalar e conectar o seu navegador nesta tela.</p>
        )}
      </div>
      <div className={styles.row}>
        <div className={styles.rowText}>
          <p className={styles.rowTitle}>{data.conectada ? "Extensão conectada" : "Conectar extensão"}</p>
          <p className={styles.rowDescription}>{data.conectada ? "Há um aparelho conectado à sua conta." : "No navegador, clique no ícone da extensão e em Conectar ao CRM."}</p>
        </div>
        {data.conectada ? (
          <form action={desconectarExtensaoAction}>
            <button type="submit" className={page.button}>Desconectar todos os aparelhos</button>
          </form>
        ) : null}
      </div>
      <ExtensionConnectLite />
      <div className={styles.row}>
        <p className={styles.note}>O painel só aparece no WhatsApp Web para leads atribuídos ao seu usuário e à sua unidade. A sessão é revogável por aparelho.</p>
      </div>
    </div>
  );
}
