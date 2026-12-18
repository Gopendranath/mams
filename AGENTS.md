# AGENTS.md

Project: **Military Asset Management System (MAMS)**. Repository for an auditable, multi-base military inventory and logistics web application: the design documents plus a Next.js application base. The documents remain the source of truth; the code implements them incrementally.

Stack constraints (fixed by the assignment, not open to replacement): Next.js App Router with TypeScript and React, SQLite, Better Auth, REST APIs. UI styling is Tailwind CSS + shadcn/ui; validation is Zod; data access is Drizzle ORM.

## Read before working

| Document | Reach for it when |
|---|---|
| `HLD.md` | You need the architecture, scope, business rules, inventory model, RBAC matrix or API overview. |
| `HLD.full.md` | You need the pre-condensation long-form HLD for detail trimmed from `HLD.md`. Deployment content was removed from both; do not resurrect it. |
| `DESIGN.md` | You touch anything visual or interactive: tokens, typography, layout, components, states, accessibility, optimistic-UI policy. |
| `LLD/00-architecture-contract.md` | You read or write any LLD. It owns naming, enums, table ownership, API/error/transaction conventions and the LLD template. |
| `LLD/01`-`LLD/09` | You need module-level detail. The contract's file map says which LLD owns what. |

One fact, one owner: architecture lives in `HLD.md`, cross-cutting LLD conventions in the contract, visual rules in `DESIGN.md`, module detail in its LLD. Update the owner and fix references; never fork a copy.

## Invariants

- **Ledger is truth.** `stock_movements` is append-only; `inventory_balances` is a rebuildable projection updated in the same transaction. Never edit a posted movement or balance by hand.
- **Stock semantics.** On-hand = assigned + available. Assignments change allocation only. Expenditures reduce on-hand (and assigned when consumed from it). Transfers leave source on-hand at dispatch and enter destination on-hand at receipt; the gap is in-transit. Conserved quantity is on-hand + in-transit.
- **One transaction per command.** `BEGIN IMMEDIATE`, no external I/O inside, status guards with row-count checks, availability re-checked inside the transaction.
- **Authorization is server-side.** Every base-bound operation resolves scope; out-of-scope is 404. Frontend hiding is never a control.
- **Deployment is undecided.** Do not introduce Docker, a hosting platform, a backup vendor or a persistent-volume assumption. SQLite's durable-storage and single-writer constraints remain.
- **No military costume.** No camouflage, insignia, flags or stencil type in the interface (see `DESIGN.md`).
- **No optimistic authority.** Safe UI state may update optimistically; stock, balances and transfer status only from the server response.

## Editing the documents

- Keep each document's established structure: HLD section numbering, LLD template sections 1-13 (contract section 13), DESIGN.md canonical sections plus its parameter appendix.
- Mermaid diagrams must stay valid and internally consistent with the prose (same entity, status and node names).
- Tables must stay well-formed: every row in a table block has the same pipe count as its header.
- Record a contested decision as a `DEVIATION` block in the contract's format (section 15) instead of silently diverging.
- Adding or removing an LLD means updating the contract's file map and table-ownership map in the same change.
- When spawning parallel writers, give each the contract as shared context and one file of ownership; reconcile cross-file interfaces before editing.

## Terminology (never rename)

Roles: `ADMIN`, `BASE_COMMANDER`, `LOGISTICS_OFFICER`.
Movement kinds: `PURCHASE`, `TRANSFER_OUT`, `TRANSFER_IN`, `EXPENDITURE`, `ADJUSTMENT`.
Transfer statuses: `DRAFT`, `DISPATCHED`, `RECEIVED`, `CANCELLED`, `REVERSED`.
Assignment statuses: `OPEN`, `PARTIALLY_RETURNED`, `RETURNED`.
Asset statuses: `IN_STOCK`, `IN_TRANSIT`, `ASSIGNED`, `EXPENDED`, `RETIRED`.
Stock terms: on-hand, assigned, available, in-transit, expended.

## Environment

Windows 11, PowerShell 7 (`pwsh`). Not a git repository. Use `rg`/`Select-String` for searching, and prefer targeted reads over loading whole documents.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
