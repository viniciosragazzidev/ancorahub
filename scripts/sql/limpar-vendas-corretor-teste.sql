-- Limpa as vendas do "Corretor Teste" para recomeçar o teste do zero (04/12/2026).
--
-- Apaga, só desse corretor:
--   * as vendas (e, em cascata, o cronograma de comissão e o cliente ativo da venda);
--   * as solicitações de comissão e adiantamento (e o histórico delas);
--   * os lançamentos do ERP dele ou dessas vendas, com baixas, compensações, repasses e comprovantes ligados.
--   * os clientes da carteira dele (Minha carteira), que nascem da venda.
-- NÃO apaga: o usuário, os leads e a trilha de auditoria do ERP (erp_events é só de inclusão).
--
-- Como usar (banco do Coolify, ancorahub-db):
--   1. Rode o bloco PRÉVIA e confira se é o corretor certo e as contagens.
--   2. Rode o bloco LIMPEZA inteiro. Ele termina em ROLLBACK: nada é gravado.
--   3. Se as contagens do fim estiverem certas, troque o ROLLBACK final por COMMIT e rode de novo.
-- Precisa de um usuário dono das tabelas (o mesmo das migrações), porque desliga as travas do ERP só dentro da transação.

-- Há 3 usuários "Corretor Teste" (04/12/2026). Os ids abaixo são os limpos. Para poupar um, tire o id da PRÉVIA e da LIMPEZA e troque o 3 da trava.
--   e7ee925b-133d-4a39-a525-548a639e1f72  corretor@teste.com
--   628f57da-7d80-4de2-a233-a9b3eb832ee9  corretor@ancorasaude.com.br
--   teste-corretor                        corretor.teste@ancorahub.test

-- ============================== PRÉVIA ==============================
-- Uma linha por corretor, para ver de quem é cada venda e solicitação.
SELECT u.id, u.email,
  (SELECT count(*) FROM sales s WHERE s.broker_id = u.id) AS vendas,
  (SELECT count(*) FROM commission_requests r WHERE r.broker_id = u.id) AS solicitacoes,
  (SELECT count(*) FROM erp_financial_entries e
     WHERE e.beneficiary_id = u.id OR e.sale_id IN (SELECT s.id FROM sales s WHERE s.broker_id = u.id)) AS lancamentos_erp,
  (SELECT count(*) FROM erp_payouts p WHERE p.beneficiary_id = u.id) AS repasses
FROM "user" u
WHERE u.id IN ('e7ee925b-133d-4a39-a525-548a639e1f72', '628f57da-7d80-4de2-a233-a9b3eb832ee9', 'teste-corretor');

-- ============================== LIMPEZA ==============================
BEGIN;

CREATE TEMP TABLE alvo_corretor ON COMMIT DROP AS
  SELECT id FROM "user"
  WHERE id IN ('e7ee925b-133d-4a39-a525-548a639e1f72', '628f57da-7d80-4de2-a233-a9b3eb832ee9', 'teste-corretor')
    AND name ILIKE 'Corretor Teste';

-- Trava: só segue se todo id da lista existe e se chama "Corretor Teste" (evita apagar um corretor de verdade).
DO $$
BEGIN
  IF (SELECT count(*) FROM alvo_corretor) <> 3 THEN
    RAISE EXCEPTION 'Algum id da lista não é um "Corretor Teste". Confira a lista antes de seguir.';
  END IF;
END $$;
CREATE TEMP TABLE alvo_vendas ON COMMIT DROP AS SELECT s.id FROM sales s WHERE s.broker_id IN (SELECT id FROM alvo_corretor);
CREATE TEMP TABLE alvo_lancamentos ON COMMIT DROP AS
  SELECT e.id FROM erp_financial_entries e
  WHERE e.beneficiary_id IN (SELECT id FROM alvo_corretor) OR e.sale_id IN (SELECT id FROM alvo_vendas);
CREATE TEMP TABLE alvo_repasses ON COMMIT DROP AS
  SELECT p.id FROM erp_payouts p WHERE p.beneficiary_id IN (SELECT id FROM alvo_corretor)
  UNION SELECT i.payout_id FROM erp_payout_items i WHERE i.entry_id IN (SELECT id FROM alvo_lancamentos);
CREATE TEMP TABLE alvo_documentos ON COMMIT DROP AS
  SELECT d.id FROM erp_documents d
  WHERE d.financial_entry_id IN (SELECT id FROM alvo_lancamentos) OR d.payout_id IN (SELECT id FROM alvo_repasses)
  UNION SELECT s.evidence_document_id FROM erp_settlements s WHERE s.entry_id IN (SELECT id FROM alvo_lancamentos)
  UNION SELECT e.evidence_document_id FROM erp_financial_entries e WHERE e.id IN (SELECT id FROM alvo_lancamentos) AND e.evidence_document_id IS NOT NULL
  UNION SELECT p.evidence_document_id FROM erp_payouts p WHERE p.id IN (SELECT id FROM alvo_repasses) AND p.evidence_document_id IS NOT NULL;

-- Travas do ERP (fatos aprovados são imutáveis): desligadas só nesta transação.
ALTER TABLE erp_financial_entries DISABLE TRIGGER erp_entries_immutable;
ALTER TABLE erp_settlements DISABLE TRIGGER erp_settlements_immutable;
ALTER TABLE erp_offsets DISABLE TRIGGER erp_offsets_immutable;
ALTER TABLE erp_payouts DISABLE TRIGGER erp_payouts_immutable;

DELETE FROM erp_offsets WHERE advance_entry_id IN (SELECT id FROM alvo_lancamentos) OR commission_entry_id IN (SELECT id FROM alvo_lancamentos);
DELETE FROM erp_payout_items WHERE payout_id IN (SELECT id FROM alvo_repasses) OR entry_id IN (SELECT id FROM alvo_lancamentos);
DELETE FROM erp_settlements WHERE entry_id IN (SELECT id FROM alvo_lancamentos) OR payout_id IN (SELECT id FROM alvo_repasses);
UPDATE erp_payouts SET evidence_document_id = NULL WHERE id IN (SELECT id FROM alvo_repasses);
DELETE FROM erp_payouts WHERE id IN (SELECT id FROM alvo_repasses);
UPDATE erp_financial_entries SET evidence_document_id = NULL WHERE id IN (SELECT id FROM alvo_lancamentos);
DELETE FROM erp_documents WHERE id IN (SELECT id FROM alvo_documentos);
DELETE FROM erp_financial_entries WHERE id IN (SELECT id FROM alvo_lancamentos);

ALTER TABLE erp_financial_entries ENABLE TRIGGER erp_entries_immutable;
ALTER TABLE erp_settlements ENABLE TRIGGER erp_settlements_immutable;
ALTER TABLE erp_offsets ENABLE TRIGGER erp_offsets_immutable;
ALTER TABLE erp_payouts ENABLE TRIGGER erp_payouts_immutable;

-- Solicitações do corretor (o histórico sai em cascata).
DELETE FROM commission_requests WHERE broker_id IN (SELECT id FROM alvo_corretor);

-- O que aponta para a venda sem cascata: solta a ligação, sem apagar a implantação nem o documento.
UPDATE erp_implantations SET sale_id = NULL WHERE sale_id IN (SELECT id FROM alvo_vendas);
UPDATE erp_documents SET sale_id = NULL WHERE sale_id IN (SELECT id FROM alvo_vendas);

-- Vendas (cronograma de comissão e cliente ativo saem em cascata; proposta convertida fica sem a venda).
DELETE FROM sales WHERE id IN (SELECT id FROM alvo_vendas);

-- Clientes da carteira (Minha carteira): nascem da venda e não saem com ela. O que aponta para eles sai em cascata ou fica sem o cliente.
DELETE FROM clients WHERE corretor_id IN (SELECT id FROM alvo_corretor);

-- Conferência: tudo deve dar 0.
SELECT
  (SELECT count(*) FROM sales WHERE broker_id IN (SELECT id FROM alvo_corretor)) AS vendas_restantes,
  (SELECT count(*) FROM commission_requests WHERE broker_id IN (SELECT id FROM alvo_corretor)) AS solicitacoes_restantes,
  (SELECT count(*) FROM erp_financial_entries WHERE beneficiary_id IN (SELECT id FROM alvo_corretor)) AS lancamentos_restantes,
  (SELECT count(*) FROM erp_payouts WHERE beneficiary_id IN (SELECT id FROM alvo_corretor)) AS repasses_restantes,
  (SELECT count(*) FROM clients WHERE corretor_id IN (SELECT id FROM alvo_corretor)) AS clientes_restantes;

ROLLBACK; -- troque por COMMIT depois de conferir as contagens acima
