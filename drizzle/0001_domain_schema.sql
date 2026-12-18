CREATE TABLE `assignment_items` (
	`id` text PRIMARY KEY NOT NULL,
	`assignment_id` text NOT NULL,
	`equipment_type_id` text NOT NULL,
	`asset_id` text,
	`quantity` integer NOT NULL,
	`returned_qty` integer DEFAULT 0 NOT NULL,
	`expended_qty` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`assignment_id`) REFERENCES `assignments`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`equipment_type_id`) REFERENCES `equipment_types`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`asset_id`) REFERENCES `assets`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "ck_assignment_items_quantity" CHECK("assignment_items"."quantity" > 0),
	CONSTRAINT "ck_assignment_items_serialized_quantity" CHECK("assignment_items"."asset_id" IS NULL OR "assignment_items"."quantity" = 1),
	CONSTRAINT "ck_assignment_items_returned_qty" CHECK("assignment_items"."returned_qty" >= 0),
	CONSTRAINT "ck_assignment_items_expended_qty" CHECK("assignment_items"."expended_qty" >= 0),
	CONSTRAINT "ck_assignment_items_settled_lte_quantity" CHECK("assignment_items"."returned_qty" + "assignment_items"."expended_qty" <= "assignment_items"."quantity")
);
--> statement-breakpoint
CREATE INDEX `ix_assignment_items_assignment` ON `assignment_items` (`assignment_id`);--> statement-breakpoint
CREATE INDEX `ix_assignment_items_equipment` ON `assignment_items` (`equipment_type_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `ux_assignment_items_assignment_asset` ON `assignment_items` (`assignment_id`,`asset_id`) WHERE "assignment_items"."asset_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `ux_assignment_items_assignment_type` ON `assignment_items` (`assignment_id`,`equipment_type_id`) WHERE "assignment_items"."asset_id" IS NULL;--> statement-breakpoint
CREATE TABLE `assignment_returns` (
	`id` text PRIMARY KEY NOT NULL,
	`assignment_item_id` text NOT NULL,
	`quantity` integer NOT NULL,
	`returned_at` text NOT NULL,
	`returned_by_id` text NOT NULL,
	`notes` text,
	`client_operation_id` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`assignment_item_id`) REFERENCES `assignment_items`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`returned_by_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "ck_assignment_returns_quantity" CHECK("assignment_returns"."quantity" > 0),
	CONSTRAINT "ck_assignment_returns_notes" CHECK("assignment_returns"."notes" IS NULL OR length("assignment_returns"."notes") <= 500)
);
--> statement-breakpoint
CREATE INDEX `ix_assignment_returns_item_returned` ON `assignment_returns` (`assignment_item_id`,`returned_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `ux_assignment_returns_operation` ON `assignment_returns` (`client_operation_id`);--> statement-breakpoint
CREATE TABLE `assignments` (
	`id` text PRIMARY KEY NOT NULL,
	`base_id` text NOT NULL,
	`assignee_name` text NOT NULL,
	`assignee_service_number` text NOT NULL,
	`assignee_rank` text NOT NULL,
	`assignee_unit` text NOT NULL,
	`assigned_at` text NOT NULL,
	`status` text DEFAULT 'OPEN' NOT NULL,
	`notes` text,
	`client_operation_id` text NOT NULL,
	`created_by_id` text NOT NULL,
	`closed_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`base_id`) REFERENCES `bases`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`created_by_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "ck_assignments_status" CHECK("assignments"."status" IN ('OPEN', 'PARTIALLY_RETURNED', 'RETURNED')),
	CONSTRAINT "ck_assignments_closed_at" CHECK(("assignments"."status" = 'RETURNED') = ("assignments"."closed_at" IS NOT NULL)),
	CONSTRAINT "ck_assignments_assignee_name" CHECK(length(trim("assignments"."assignee_name")) BETWEEN 1 AND 200),
	CONSTRAINT "ck_assignments_service_number" CHECK(length("assignments"."assignee_service_number") BETWEEN 1 AND 64),
	CONSTRAINT "ck_assignments_rank" CHECK(length("assignments"."assignee_rank") BETWEEN 1 AND 64),
	CONSTRAINT "ck_assignments_unit" CHECK(length("assignments"."assignee_unit") BETWEEN 1 AND 120),
	CONSTRAINT "ck_assignments_notes" CHECK("assignments"."notes" IS NULL OR length("assignments"."notes") <= 1000),
	CONSTRAINT "ck_assignments_assigned_at" CHECK("assignments"."assigned_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ux_assignments_operation` ON `assignments` (`client_operation_id`);--> statement-breakpoint
CREATE INDEX `ix_assignments_base_status` ON `assignments` (`base_id`,`status`);--> statement-breakpoint
CREATE INDEX `ix_assignments_base_assigned_at` ON `assignments` (`base_id`,`assigned_at`);--> statement-breakpoint
CREATE INDEX `ix_assignments_service_number` ON `assignments` (`assignee_service_number`);--> statement-breakpoint
CREATE TABLE `expenditure_items` (
	`id` text PRIMARY KEY NOT NULL,
	`expenditure_id` text NOT NULL,
	`equipment_type_id` text NOT NULL,
	`quantity` integer NOT NULL,
	`asset_id` text,
	`assignment_item_id` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`expenditure_id`) REFERENCES `expenditures`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`equipment_type_id`) REFERENCES `equipment_types`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`asset_id`) REFERENCES `assets`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`assignment_item_id`) REFERENCES `assignment_items`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "ck_expenditure_items_quantity" CHECK("expenditure_items"."quantity" > 0),
	CONSTRAINT "ck_expenditure_items_serialized_quantity" CHECK("expenditure_items"."asset_id" IS NULL OR "expenditure_items"."quantity" = 1)
);
--> statement-breakpoint
CREATE INDEX `ix_expenditure_items_expenditure` ON `expenditure_items` (`expenditure_id`);--> statement-breakpoint
CREATE INDEX `ix_expenditure_items_assignment` ON `expenditure_items` (`assignment_item_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `ux_expenditure_items_asset` ON `expenditure_items` (`expenditure_id`,`asset_id`) WHERE "expenditure_items"."asset_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `ux_expenditure_items_type` ON `expenditure_items` (`expenditure_id`,`equipment_type_id`) WHERE "expenditure_items"."asset_id" IS NULL AND "expenditure_items"."assignment_item_id" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `ux_expenditure_items_assignment` ON `expenditure_items` (`expenditure_id`,`assignment_item_id`) WHERE "expenditure_items"."assignment_item_id" IS NOT NULL;--> statement-breakpoint
CREATE TABLE `expenditures` (
	`id` text PRIMARY KEY NOT NULL,
	`base_id` text NOT NULL,
	`expended_at` text NOT NULL,
	`reason` text NOT NULL,
	`notes` text,
	`client_operation_id` text NOT NULL,
	`recorded_by_id` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`base_id`) REFERENCES `bases`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`recorded_by_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "ck_expenditures_expended_at" CHECK("expenditures"."expended_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "ck_expenditures_reason" CHECK(length(trim("expenditures"."reason")) BETWEEN 1 AND 500),
	CONSTRAINT "ck_expenditures_notes" CHECK("expenditures"."notes" IS NULL OR length("expenditures"."notes") <= 1000)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ux_expenditures_operation` ON `expenditures` (`client_operation_id`);--> statement-breakpoint
CREATE INDEX `ix_expenditures_base_expended_at` ON `expenditures` (`base_id`,`expended_at`);--> statement-breakpoint
CREATE INDEX `ix_expenditures_recorded_by_created` ON `expenditures` (`recorded_by_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `audit_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_id` text,
	`action` text NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text NOT NULL,
	`base_id` text,
	`before_json` text,
	`after_json` text,
	`correlation_id` text NOT NULL,
	`ip_address` text,
	`user_agent` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`actor_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`base_id`) REFERENCES `bases`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "ck_audit_logs_action_format" CHECK(length("audit_logs"."action") <= 64
        AND "audit_logs"."action" GLOB '[A-Z][A-Z0-9]*_[A-Z][A-Z0-9_]*'),
	CONSTRAINT "ck_audit_logs_entity_type_format" CHECK(length("audit_logs"."entity_type") <= 64
        AND "audit_logs"."entity_type" GLOB '[A-Z][A-Z0-9_]*'),
	CONSTRAINT "ck_audit_logs_entity_id_length" CHECK(length("audit_logs"."entity_id") BETWEEN 1 AND 128),
	CONSTRAINT "ck_audit_logs_correlation_id_length" CHECK(length("audit_logs"."correlation_id") BETWEEN 1 AND 128),
	CONSTRAINT "ck_audit_logs_ip_address_length" CHECK("audit_logs"."ip_address" IS NULL OR length("audit_logs"."ip_address") <= 45),
	CONSTRAINT "ck_audit_logs_user_agent_length" CHECK("audit_logs"."user_agent" IS NULL OR length("audit_logs"."user_agent") <= 512),
	CONSTRAINT "ck_audit_logs_before_json" CHECK("audit_logs"."before_json" IS NULL OR json_valid("audit_logs"."before_json")),
	CONSTRAINT "ck_audit_logs_after_json" CHECK("audit_logs"."after_json" IS NULL OR json_valid("audit_logs"."after_json")),
	CONSTRAINT "ck_audit_logs_actor_or_system" CHECK("audit_logs"."actor_id" IS NOT NULL OR "audit_logs"."action" = 'RECONCILIATION_RUN'),
	CONSTRAINT "ck_audit_logs_snapshot_present" CHECK("audit_logs"."before_json" IS NOT NULL OR "audit_logs"."after_json" IS NOT NULL)
);
--> statement-breakpoint
CREATE INDEX `idx_audit_logs_entity` ON `audit_logs` (`entity_type`,`entity_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_audit_logs_actor` ON `audit_logs` (`actor_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_audit_logs_base` ON `audit_logs` (`base_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_audit_logs_action` ON `audit_logs` (`action`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_audit_logs_correlation` ON `audit_logs` (`correlation_id`);--> statement-breakpoint
CREATE TABLE `user_base_access` (
	`user_id` text NOT NULL,
	`base_id` text NOT NULL,
	`granted_by` text,
	`created_at` text NOT NULL,
	PRIMARY KEY(`user_id`, `base_id`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`base_id`) REFERENCES `bases`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`granted_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `ix_user_base_access_base_user` ON `user_base_access` (`base_id`,`user_id`);--> statement-breakpoint
CREATE TABLE `bases` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT "ck_bases_code_format" CHECK("bases"."code" = upper("bases"."code")
        AND length("bases"."code") BETWEEN 2 AND 16
        AND "bases"."code" GLOB '[A-Z][A-Z0-9-]*'
        AND "bases"."code" NOT GLOB '*[^A-Z0-9-]*'),
	CONSTRAINT "ck_bases_name_length" CHECK(length(trim("bases"."name")) BETWEEN 2 AND 120),
	CONSTRAINT "ck_bases_is_active" CHECK("bases"."is_active" IN (0, 1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ux_bases_code` ON `bases` (`code`);--> statement-breakpoint
CREATE INDEX `ix_bases_active_name` ON `bases` (`is_active`,`name`);--> statement-breakpoint
CREATE TABLE `equipment_types` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`category` text NOT NULL,
	`tracking_mode` text NOT NULL,
	`unit_of_measure` text NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT "ck_equipment_types_category" CHECK("equipment_types"."category" IN ('VEHICLE', 'WEAPON', 'AMMUNITION', 'OTHER')),
	CONSTRAINT "ck_equipment_types_tracking_mode" CHECK("equipment_types"."tracking_mode" IN ('QUANTITY', 'SERIALIZED')),
	CONSTRAINT "ck_equipment_types_name_length" CHECK(length(trim("equipment_types"."name")) BETWEEN 2 AND 80),
	CONSTRAINT "ck_equipment_types_uom_format" CHECK(length("equipment_types"."unit_of_measure") BETWEEN 1 AND 16
        AND "equipment_types"."unit_of_measure" GLOB '[A-Z][A-Z0-9_]*'
        AND "equipment_types"."unit_of_measure" NOT GLOB '*[^A-Z0-9_]*'),
	CONSTRAINT "ck_equipment_types_is_active" CHECK("equipment_types"."is_active" IN (0, 1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ux_equipment_types_name` ON `equipment_types` ("name" COLLATE NOCASE);--> statement-breakpoint
CREATE INDEX `ix_equipment_types_active_category` ON `equipment_types` (`is_active`,`category`);--> statement-breakpoint
CREATE TABLE `idempotency_keys` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`endpoint` text NOT NULL,
	`key` text NOT NULL,
	`request_hash` text NOT NULL,
	`status_code` integer NOT NULL,
	`response_body` text NOT NULL,
	`request_id` text NOT NULL,
	`created_at` text NOT NULL,
	`expires_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "idempotency_keys_endpoint_check" CHECK(length("idempotency_keys"."endpoint") between 1 and 512),
	CONSTRAINT "idempotency_keys_key_check" CHECK(length("idempotency_keys"."key") between 1 and 255),
	CONSTRAINT "idempotency_keys_request_hash_check" CHECK(length("idempotency_keys"."request_hash") = 64),
	CONSTRAINT "idempotency_keys_status_code_check" CHECK("idempotency_keys"."status_code" between 200 and 299)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idempotency_keys_user_endpoint_key_uq` ON `idempotency_keys` (`user_id`,`endpoint`,`key`);--> statement-breakpoint
CREATE INDEX `idempotency_keys_expires_at_idx` ON `idempotency_keys` (`expires_at`);--> statement-breakpoint
CREATE TABLE `adjustments` (
	`id` text PRIMARY KEY NOT NULL,
	`base_id` text NOT NULL,
	`equipment_type_id` text NOT NULL,
	`asset_id` text,
	`quantity_delta` integer NOT NULL,
	`reason` text NOT NULL,
	`occurred_at` text NOT NULL,
	`actor_id` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`base_id`) REFERENCES `bases`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`equipment_type_id`) REFERENCES `equipment_types`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`asset_id`) REFERENCES `assets`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`actor_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "ck_adjustments_quantity_nonzero" CHECK("adjustments"."quantity_delta" <> 0),
	CONSTRAINT "ck_adjustments_reason_length" CHECK(length(trim("adjustments"."reason")) BETWEEN 5 AND 500),
	CONSTRAINT "ck_adjustments_occurred_at" CHECK("adjustments"."occurred_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
);
--> statement-breakpoint
CREATE INDEX `ix_adjustments_base_occurred` ON `adjustments` (`base_id`,`occurred_at`);--> statement-breakpoint
CREATE INDEX `ix_adjustments_type_occurred` ON `adjustments` (`equipment_type_id`,`occurred_at`);--> statement-breakpoint
CREATE TABLE `assets` (
	`id` text PRIMARY KEY NOT NULL,
	`equipment_type_id` text NOT NULL,
	`serial_number` text NOT NULL,
	`status` text NOT NULL,
	`base_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`equipment_type_id`) REFERENCES `equipment_types`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`base_id`) REFERENCES `bases`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "ck_assets_serial_length" CHECK(length(trim("assets"."serial_number")) BETWEEN 1 AND 64),
	CONSTRAINT "ck_assets_status" CHECK("assets"."status" IN ('IN_STOCK', 'IN_TRANSIT', 'ASSIGNED', 'EXPENDED', 'RETIRED')),
	CONSTRAINT "ck_assets_location" CHECK(("assets"."status" = 'IN_TRANSIT' AND "assets"."base_id" IS NULL)
        OR ("assets"."status" <> 'IN_TRANSIT' AND "assets"."base_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ux_assets_type_serial` ON `assets` (`equipment_type_id`,`serial_number`);--> statement-breakpoint
CREATE INDEX `ix_assets_base_type_status` ON `assets` (`base_id`,`equipment_type_id`,`status`);--> statement-breakpoint
CREATE INDEX `ix_assets_status` ON `assets` (`status`);--> statement-breakpoint
CREATE TABLE `inventory_balances` (
	`base_id` text NOT NULL,
	`equipment_type_id` text NOT NULL,
	`on_hand_qty` integer DEFAULT 0 NOT NULL,
	`assigned_qty` integer DEFAULT 0 NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`base_id`, `equipment_type_id`),
	FOREIGN KEY (`base_id`) REFERENCES `bases`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`equipment_type_id`) REFERENCES `equipment_types`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "ck_inventory_balances_on_hand" CHECK("inventory_balances"."on_hand_qty" >= 0),
	CONSTRAINT "ck_inventory_balances_assigned" CHECK("inventory_balances"."assigned_qty" >= 0),
	CONSTRAINT "ck_inventory_balances_assigned_lte_on_hand" CHECK("inventory_balances"."assigned_qty" <= "inventory_balances"."on_hand_qty")
);
--> statement-breakpoint
CREATE TABLE `stock_movements` (
	`id` text PRIMARY KEY NOT NULL,
	`base_id` text NOT NULL,
	`equipment_type_id` text NOT NULL,
	`asset_id` text,
	`quantity_delta` integer NOT NULL,
	`kind` text NOT NULL,
	`source_type` text NOT NULL,
	`source_id` text NOT NULL,
	`source_line_id` text NOT NULL,
	`dedupe_key` text NOT NULL,
	`occurred_at` text NOT NULL,
	`recorded_at` text NOT NULL,
	`actor_id` text NOT NULL,
	FOREIGN KEY (`base_id`) REFERENCES `bases`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`equipment_type_id`) REFERENCES `equipment_types`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`asset_id`) REFERENCES `assets`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`actor_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "ck_stock_movements_quantity_nonzero" CHECK("stock_movements"."quantity_delta" <> 0),
	CONSTRAINT "ck_stock_movements_kind" CHECK("stock_movements"."kind" IN ('PURCHASE', 'TRANSFER_OUT', 'TRANSFER_IN', 'EXPENDITURE', 'ADJUSTMENT')),
	CONSTRAINT "ck_stock_movements_source_type" CHECK("stock_movements"."source_type" IN ('PURCHASE', 'TRANSFER', 'EXPENDITURE', 'ADJUSTMENT')),
	CONSTRAINT "ck_stock_movements_sign" CHECK(("stock_movements"."kind" = 'PURCHASE' AND "stock_movements"."quantity_delta" > 0)
        OR ("stock_movements"."kind" = 'TRANSFER_IN' AND "stock_movements"."quantity_delta" > 0)
        OR ("stock_movements"."kind" = 'TRANSFER_OUT' AND "stock_movements"."quantity_delta" < 0)
        OR ("stock_movements"."kind" = 'EXPENDITURE' AND "stock_movements"."quantity_delta" < 0)
        OR ("stock_movements"."kind" = 'ADJUSTMENT' AND "stock_movements"."quantity_delta" <> 0)),
	CONSTRAINT "ck_stock_movements_source_kind" CHECK(("stock_movements"."source_type" = 'PURCHASE' AND "stock_movements"."kind" = 'PURCHASE')
        OR ("stock_movements"."source_type" = 'TRANSFER' AND "stock_movements"."kind" IN ('TRANSFER_OUT', 'TRANSFER_IN'))
        OR ("stock_movements"."source_type" = 'EXPENDITURE' AND "stock_movements"."kind" = 'EXPENDITURE')
        OR ("stock_movements"."source_type" = 'ADJUSTMENT' AND "stock_movements"."kind" = 'ADJUSTMENT')),
	CONSTRAINT "ck_stock_movements_occurred_at" CHECK("stock_movements"."occurred_at" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ux_stock_movements_dedupe_key` ON `stock_movements` (`dedupe_key`);--> statement-breakpoint
CREATE INDEX `ix_stock_movements_base_type_occurred` ON `stock_movements` (`base_id`,`equipment_type_id`,`occurred_at`);--> statement-breakpoint
CREATE INDEX `ix_stock_movements_type_occurred` ON `stock_movements` (`equipment_type_id`,`occurred_at`);--> statement-breakpoint
CREATE INDEX `ix_stock_movements_occurred` ON `stock_movements` (`occurred_at`);--> statement-breakpoint
CREATE INDEX `ix_stock_movements_base_recorded` ON `stock_movements` (`base_id`,`recorded_at`);--> statement-breakpoint
CREATE INDEX `ix_stock_movements_asset` ON `stock_movements` (`asset_id`);--> statement-breakpoint
CREATE INDEX `ix_stock_movements_source` ON `stock_movements` (`source_type`,`source_id`);--> statement-breakpoint
CREATE TABLE `purchase_items` (
	`id` text PRIMARY KEY NOT NULL,
	`purchase_id` text NOT NULL,
	`equipment_type_id` text NOT NULL,
	`line_no` integer NOT NULL,
	`tracking_mode` text NOT NULL,
	`quantity` integer NOT NULL,
	`asset_ids_json` text,
	FOREIGN KEY (`purchase_id`) REFERENCES `purchases`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`equipment_type_id`) REFERENCES `equipment_types`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "ck_purchase_items_line_no" CHECK("purchase_items"."line_no" > 0),
	CONSTRAINT "ck_purchase_items_quantity" CHECK("purchase_items"."quantity" > 0),
	CONSTRAINT "ck_purchase_items_tracking_mode" CHECK("purchase_items"."tracking_mode" IN ('QUANTITY', 'SERIALIZED')),
	CONSTRAINT "ck_purchase_items_asset_ids" CHECK(("purchase_items"."tracking_mode" = 'QUANTITY' AND "purchase_items"."asset_ids_json" IS NULL)
        OR ("purchase_items"."tracking_mode" = 'SERIALIZED'
          AND "purchase_items"."asset_ids_json" IS NOT NULL
          AND json_valid("purchase_items"."asset_ids_json")
          AND json_array_length("purchase_items"."asset_ids_json") = "purchase_items"."quantity"))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ux_purchase_items_type` ON `purchase_items` (`purchase_id`,`equipment_type_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `ux_purchase_items_line` ON `purchase_items` (`purchase_id`,`line_no`);--> statement-breakpoint
CREATE INDEX `ix_purchase_items_equipment` ON `purchase_items` (`equipment_type_id`,`purchase_id`);--> statement-breakpoint
CREATE TABLE `purchases` (
	`id` text PRIMARY KEY NOT NULL,
	`base_id` text NOT NULL,
	`purchase_date` text NOT NULL,
	`reference` text,
	`status` text DEFAULT 'RECORDED' NOT NULL,
	`client_operation_id` text NOT NULL,
	`recorded_by` text NOT NULL,
	`recorded_at` text NOT NULL,
	FOREIGN KEY (`base_id`) REFERENCES `bases`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`recorded_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "ck_purchases_status" CHECK("purchases"."status" IN ('RECORDED')),
	CONSTRAINT "ck_purchases_date" CHECK("purchases"."purchase_date" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
        AND date("purchases"."purchase_date") IS "purchases"."purchase_date"),
	CONSTRAINT "ck_purchases_reference_length" CHECK("purchases"."reference" IS NULL
        OR length("purchases"."reference") BETWEEN 1 AND 200)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ux_purchases_operation` ON `purchases` (`client_operation_id`);--> statement-breakpoint
CREATE INDEX `ix_purchases_base_date` ON `purchases` (`base_id`,`purchase_date`);--> statement-breakpoint
CREATE INDEX `ix_purchases_base_recorded` ON `purchases` (`base_id`,`recorded_at`);--> statement-breakpoint
CREATE TABLE `transfer_items` (
	`id` text PRIMARY KEY NOT NULL,
	`transfer_id` text NOT NULL,
	`equipment_type_id` text NOT NULL,
	`quantity` integer NOT NULL,
	`asset_ids_json` text,
	FOREIGN KEY (`transfer_id`) REFERENCES `transfers`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`equipment_type_id`) REFERENCES `equipment_types`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "ck_transfer_items_quantity" CHECK("transfer_items"."quantity" > 0),
	CONSTRAINT "ck_transfer_items_asset_ids" CHECK("transfer_items"."asset_ids_json" IS NULL OR json_valid("transfer_items"."asset_ids_json"))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ux_transfer_items_type` ON `transfer_items` (`transfer_id`,`equipment_type_id`);--> statement-breakpoint
CREATE INDEX `ix_transfer_items_transfer` ON `transfer_items` (`transfer_id`);--> statement-breakpoint
CREATE INDEX `ix_transfer_items_equipment` ON `transfer_items` (`equipment_type_id`);--> statement-breakpoint
CREATE TABLE `transfers` (
	`id` text PRIMARY KEY NOT NULL,
	`source_base_id` text NOT NULL,
	`destination_base_id` text NOT NULL,
	`status` text DEFAULT 'DRAFT' NOT NULL,
	`notes` text,
	`version` integer DEFAULT 1 NOT NULL,
	`client_operation_id` text,
	`dispatch_date` text,
	`receive_date` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`created_by` text NOT NULL,
	`dispatched_by` text,
	`received_by` text,
	`cancelled_by` text,
	`reversed_by` text,
	`dispatched_at` text,
	`received_at` text,
	`cancelled_at` text,
	`reversed_at` text,
	FOREIGN KEY (`source_base_id`) REFERENCES `bases`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`destination_base_id`) REFERENCES `bases`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`dispatched_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`received_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`cancelled_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`reversed_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "ck_transfers_source_destination" CHECK("transfers"."source_base_id" <> "transfers"."destination_base_id"),
	CONSTRAINT "ck_transfers_status" CHECK("transfers"."status" IN ('DRAFT', 'DISPATCHED', 'RECEIVED', 'CANCELLED', 'REVERSED')),
	CONSTRAINT "ck_transfers_version" CHECK("transfers"."version" >= 1),
	CONSTRAINT "ck_transfers_business_dates" CHECK(("transfers"."dispatch_date" IS NULL
          OR "transfers"."dispatch_date" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
        AND ("transfers"."receive_date" IS NULL
          OR "transfers"."receive_date" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')),
	CONSTRAINT "ck_transfers_receive_after_dispatch" CHECK("transfers"."receive_date" IS NULL
        OR "transfers"."dispatch_date" IS NULL
        OR "transfers"."receive_date" >= "transfers"."dispatch_date"),
	CONSTRAINT "ck_transfers_status_fields" CHECK(("transfers"."status" = 'DRAFT'
          AND "transfers"."dispatch_date" IS NULL AND "transfers"."dispatched_by" IS NULL AND "transfers"."dispatched_at" IS NULL
          AND "transfers"."receive_date" IS NULL AND "transfers"."received_by" IS NULL AND "transfers"."received_at" IS NULL
          AND "transfers"."cancelled_by" IS NULL AND "transfers"."cancelled_at" IS NULL
          AND "transfers"."reversed_by" IS NULL AND "transfers"."reversed_at" IS NULL)
        OR ("transfers"."status" = 'DISPATCHED'
          AND "transfers"."dispatch_date" IS NOT NULL AND "transfers"."dispatched_by" IS NOT NULL AND "transfers"."dispatched_at" IS NOT NULL
          AND "transfers"."receive_date" IS NULL AND "transfers"."received_by" IS NULL AND "transfers"."received_at" IS NULL
          AND "transfers"."cancelled_by" IS NULL AND "transfers"."cancelled_at" IS NULL
          AND "transfers"."reversed_by" IS NULL AND "transfers"."reversed_at" IS NULL)
        OR ("transfers"."status" = 'RECEIVED'
          AND "transfers"."dispatch_date" IS NOT NULL AND "transfers"."dispatched_by" IS NOT NULL AND "transfers"."dispatched_at" IS NOT NULL
          AND "transfers"."receive_date" IS NOT NULL AND "transfers"."received_by" IS NOT NULL AND "transfers"."received_at" IS NOT NULL
          AND "transfers"."cancelled_by" IS NULL AND "transfers"."cancelled_at" IS NULL
          AND "transfers"."reversed_by" IS NULL AND "transfers"."reversed_at" IS NULL)
        OR ("transfers"."status" = 'CANCELLED'
          AND "transfers"."dispatch_date" IS NULL AND "transfers"."dispatched_by" IS NULL AND "transfers"."dispatched_at" IS NULL
          AND "transfers"."receive_date" IS NULL AND "transfers"."received_by" IS NULL AND "transfers"."received_at" IS NULL
          AND "transfers"."cancelled_by" IS NOT NULL AND "transfers"."cancelled_at" IS NOT NULL
          AND "transfers"."reversed_by" IS NULL AND "transfers"."reversed_at" IS NULL)
        OR ("transfers"."status" = 'REVERSED'
          AND "transfers"."dispatch_date" IS NOT NULL AND "transfers"."dispatched_by" IS NOT NULL AND "transfers"."dispatched_at" IS NOT NULL
          AND "transfers"."receive_date" IS NULL AND "transfers"."received_by" IS NULL AND "transfers"."received_at" IS NULL
          AND "transfers"."cancelled_by" IS NULL AND "transfers"."cancelled_at" IS NULL
          AND "transfers"."reversed_by" IS NOT NULL AND "transfers"."reversed_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX `transfers_source_status_created_idx` ON `transfers` (`source_base_id`,`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `transfers_destination_status_created_idx` ON `transfers` (`destination_base_id`,`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `transfers_status_dispatched_idx` ON `transfers` (`status`,`dispatched_at`);--> statement-breakpoint
CREATE INDEX `transfers_status_dispatch_date_idx` ON `transfers` (`status`,`dispatch_date`);--> statement-breakpoint
CREATE UNIQUE INDEX `transfers_client_operation_uq` ON `transfers` (`client_operation_id`);