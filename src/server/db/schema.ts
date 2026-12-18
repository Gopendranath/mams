/**
 * Application schema entry point.
 *
 * Better Auth's generated tables are re-exported first so the first migration
 * creates `user` before referencing tables (LLD 01 §4.4). Domain fragments
 * follow, one file per owning LLD, sorted by file name.
 */
export * from "./auth-schema";
export * from "./schema/assignments";
export * from "./schema/audit";
export * from "./schema/auth-app";
export * from "./schema/bases";
export * from "./schema/equipment";
export * from "./schema/idempotency";
export * from "./schema/inventory";
export * from "./schema/purchases";
export * from "./schema/transfers";
