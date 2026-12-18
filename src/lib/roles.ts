export const ROLE_LABELS = {
  ADMIN: "Admin",
  BASE_COMMANDER: "Base Commander",
  LOGISTICS_OFFICER: "Logistics Officer",
} as const;

export type Role = keyof typeof ROLE_LABELS;

export function roleLabel(role?: string | null): string {
  if (!role) return ROLE_LABELS.LOGISTICS_OFFICER;
  return ROLE_LABELS[role as Role] ?? role;
}

export function baseContextLabel(role?: string | null): string {
  return role === "ADMIN" ? "All bases" : "Scoped bases";
}
