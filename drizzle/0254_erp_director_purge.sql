-- ERP (04/12/2026): o diretor pode apagar solicitações e lançamentos do financeiro.
-- As travas continuam valendo para todo o resto. Só a transação que o sistema abre para a exclusão do diretor liga
-- "ancorahub.erp_purge" (SET LOCAL, vale só até o fim dela), e a exclusão fica registrada antes em erp_events.
CREATE OR REPLACE FUNCTION erp_protect_financial_fact() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('ancorahub.erp_purge', true) = 'on' THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF OLD.status IN ('approved', 'confirmed') OR TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Approved ERP financial facts are immutable';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION erp_protect_payout() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('ancorahub.erp_purge', true) = 'on' THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' OR OLD.status IN ('settled', 'cancelled') THEN RAISE EXCEPTION 'Settled or cancelled ERP payouts are immutable'; END IF;
  RETURN NEW;
END;
$$;
