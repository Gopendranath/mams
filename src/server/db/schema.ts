/**
 * Application schema entry point.
 *
 * Better Auth's generated tables are re-exported here so the Drizzle adapter
 * and application code share one schema object. Domain tables are added in
 * their owning modules as the LLD set is implemented.
 *
 * Order matters: Better Auth's `user` table must be exported first so the
 * first migration creates it before referencing tables.
 */
export * from "./auth-schema";
export * from "./schema/idempotency";
