-- ERP › Solicitações (04/12/2026): o corretor pode mandar o boleto junto com a proposta e o comprovante.
-- Só aditiva: duas colunas anuláveis. Sem elas o campo do boleto é ignorado e o resto segue igual.
ALTER TABLE "commission_requests" ADD COLUMN IF NOT EXISTS "boleto_key" text;
ALTER TABLE "commission_requests" ADD COLUMN IF NOT EXISTS "boleto_name" text;
