-- Append-only and identity-immutability triggers (LLD 04 §4.5, LLD 07 §4.3,
-- LLD 09 §4.3). These are hand-written in a Drizzle custom migration because
-- Drizzle Kit does not model SQLite triggers.
--
-- `inventory_balances` is intentionally mutable: it is a projection updated in
-- the same transaction as the ledger. `assets` stays mutable for `status`,
-- `base_id` and `updated_at`; only its identity columns are frozen.

CREATE TRIGGER trg_stock_movements_no_update BEFORE UPDATE ON stock_movements
BEGIN
  SELECT RAISE(ABORT, 'APPEND_ONLY: stock_movements');
END;
--> statement-breakpoint
CREATE TRIGGER trg_stock_movements_no_delete BEFORE DELETE ON stock_movements
BEGIN
  SELECT RAISE(ABORT, 'APPEND_ONLY: stock_movements');
END;
--> statement-breakpoint
CREATE TRIGGER trg_adjustments_no_update BEFORE UPDATE ON adjustments
BEGIN
  SELECT RAISE(ABORT, 'APPEND_ONLY: adjustments');
END;
--> statement-breakpoint
CREATE TRIGGER trg_adjustments_no_delete BEFORE DELETE ON adjustments
BEGIN
  SELECT RAISE(ABORT, 'APPEND_ONLY: adjustments');
END;
--> statement-breakpoint
CREATE TRIGGER trg_assets_identity_immutable
BEFORE UPDATE OF serial_number, equipment_type_id, created_at ON assets
BEGIN
  SELECT RAISE(ABORT, 'IMMUTABLE: asset identity');
END;
--> statement-breakpoint
CREATE TRIGGER audit_logs_no_update BEFORE UPDATE ON audit_logs
BEGIN
  SELECT RAISE(ABORT, 'audit_logs is append-only');
END;
--> statement-breakpoint
CREATE TRIGGER audit_logs_no_delete BEFORE DELETE ON audit_logs
BEGIN
  SELECT RAISE(ABORT, 'audit_logs is append-only');
END;
--> statement-breakpoint
CREATE TRIGGER trg_assignment_returns_no_update BEFORE UPDATE ON assignment_returns
BEGIN
  SELECT RAISE(ABORT, 'APPEND_ONLY: assignment_returns');
END;
--> statement-breakpoint
CREATE TRIGGER trg_assignment_returns_no_delete BEFORE DELETE ON assignment_returns
BEGIN
  SELECT RAISE(ABORT, 'APPEND_ONLY: assignment_returns');
END;
--> statement-breakpoint
CREATE TRIGGER trg_expenditures_no_update BEFORE UPDATE ON expenditures
BEGIN
  SELECT RAISE(ABORT, 'APPEND_ONLY: expenditures');
END;
--> statement-breakpoint
CREATE TRIGGER trg_expenditures_no_delete BEFORE DELETE ON expenditures
BEGIN
  SELECT RAISE(ABORT, 'APPEND_ONLY: expenditures');
END;
--> statement-breakpoint
CREATE TRIGGER trg_expenditure_items_no_update BEFORE UPDATE ON expenditure_items
BEGIN
  SELECT RAISE(ABORT, 'APPEND_ONLY: expenditure_items');
END;
--> statement-breakpoint
CREATE TRIGGER trg_expenditure_items_no_delete BEFORE DELETE ON expenditure_items
BEGIN
  SELECT RAISE(ABORT, 'APPEND_ONLY: expenditure_items');
END;
