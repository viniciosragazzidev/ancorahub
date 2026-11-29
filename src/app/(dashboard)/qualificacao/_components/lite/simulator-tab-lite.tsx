"use client";

/**
 * "Simulador" (Crescimento · Configurar IA, 29/11/2026): cópia 1:1 do artifact
 * https://claude.ai/artifact/5672ATuAL4L13uK6Q6Jkhn#artboard-Simulador. A conversa de teste à esquerda e a memória
 * extraída à direita. A conversa e a memória vêm do hub; "Ver alertas" e "Recomeçar conversa" ficam no topo da página.
 */
import { useEffect, useRef, type FormEvent } from "react";

import { cm } from "@/features/comercial-lite/comercial-kit";
import { cn } from "@/lib/utils";

import type { SimMemory } from "../simulator-memory";
import { Card, cf } from "../configurar/configurar-kit";

const MEMORY_FIELDS: Array<[keyof SimMemory, string]> = [["nome", "Nome"], ["plano", "Plano"], ["vidas", "Vidas"], ["idade", "Idade"], ["cidade", "Cidade"], ["email", "E-mail"]];

export function SimulatorTabLite({ messages, input, onInput, onSend, loading, memory }: {
  messages: Array<{ sender: "user" | "bot"; text: string }>;
  input: string;
  onInput: (value: string) => void;
  onSend: (event: FormEvent) => void;
  loading: boolean;
  memory: SimMemory;
}) {
  const thread = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = thread.current;
    if (node && typeof node.scrollTo === "function") node.scrollTo({ top: node.scrollHeight });
  }, [messages.length, loading]);
  return (
    <div className={cf.side}>
      <Card id="simulator-title" title="Conversa de teste" description="Você escreve como o cliente; a IA responde como no WhatsApp.">
        <div ref={thread} className={cf.thread} aria-live="polite">
          {messages.map((message, index) => (
            <p key={index} className={cn(cf.bub, message.sender === "bot" ? cf.bot : cf.user)}>{message.text}</p>
          ))}
          {loading ? <span className={cf.typing}>A IA está escrevendo…</span> : null}
        </div>
        <form onSubmit={onSend} className={cf.composer}>
          <input className={cf.input} aria-label="Resposta do cliente" value={input} onChange={(event) => onInput(event.target.value)} placeholder="Digite a resposta do cliente" />
          <button type="submit" className={cf.send} disabled={loading || !input.trim()} aria-label="Enviar resposta do cliente">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
          </button>
        </form>
      </Card>
      <Card id="memory-title" title="Memória extraída" description="O que a IA já entendeu.">
        <div className={cf.cb}>
          <dl className={cm.dl} style={{ gridTemplateColumns: "90px 1fr" }}>
            {MEMORY_FIELDS.map(([key, label]) => (
              <div key={key} style={{ display: "contents" }}>
                <dt>{label}</dt>
                <dd>{memory[key] ? memory[key] : <span className={cm.muted}>Não informado</span>}</dd>
              </div>
            ))}
          </dl>
        </div>
      </Card>
    </div>
  );
}
