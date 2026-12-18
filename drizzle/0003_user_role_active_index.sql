-- LLD 02 §4.1: `(role, is_active)` serves the last-admin count
-- (`countActiveAdmins`). `user` is Better Auth-generated, so the index lives in
-- a custom migration instead of the Drizzle schema.
--
-- No CHECK constraints are added to Better Auth's `user` table: SQLite cannot
-- add a table constraint in place, and the only way would be a full table
-- rebuild of an auth-owned table. The role/is_active values are already
-- validated by Zod at the write paths and the enum is enforced in service code.
CREATE INDEX ix_user_role_is_active ON user (role, is_active);
