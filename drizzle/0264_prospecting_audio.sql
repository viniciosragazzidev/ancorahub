-- Áudio da Prospecção (11/12/2026): o áudio enviado à empresa fica guardado (OGG/Opus em base64) para ouvir de novo na conversa.
ALTER TABLE "prospecting_messages" ADD COLUMN IF NOT EXISTS "audio" text;
