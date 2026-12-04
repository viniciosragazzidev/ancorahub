-- ERP (04/12/2026): o Financeiro, o Gerente Financeiro e o diretor preparam e aprovam sozinhos (decisão do diretor).
-- Estas travas exigiam duas pessoas no banco e recusavam a aprovação ("valor fora da regra"). Quem não pode aprovar
-- sozinho continua barrado pelo sistema (assertIndependentReview); o fechamento do mês segue com duas pessoas.
ALTER TABLE erp_financial_entries DROP CONSTRAINT IF EXISTS erp_financial_entries_independent_approval;
ALTER TABLE erp_settlements DROP CONSTRAINT IF EXISTS erp_settlements_independent_approval;
ALTER TABLE erp_offsets DROP CONSTRAINT IF EXISTS erp_offsets_independent_approval;
ALTER TABLE erp_payouts DROP CONSTRAINT IF EXISTS erp_payouts_independent_approval;
ALTER TABLE erp_payouts DROP CONSTRAINT IF EXISTS erp_payouts_independent_settlement;
