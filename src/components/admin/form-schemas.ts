import { z } from "zod";
import type { FieldErrors } from "./types";

export const roleValues = [
  "ADMIN",
  "BASE_COMMANDER",
  "LOGISTICS_OFFICER",
] as const;

export const categoryValues = [
  "VEHICLE",
  "WEAPON",
  "AMMUNITION",
  "OTHER",
] as const;

export const trackingModeValues = ["QUANTITY", "SERIALIZED"] as const;

export const unitOfMeasurePattern = /^[A-Z][A-Z0-9_]{0,15}$/;

export const createUserFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Enter a name.")
    .max(100, "Use 100 characters or fewer."),
  email: z.email("Enter a valid email address.").max(254),
  password: z
    .string()
    .min(12, "Use at least 12 characters.")
    .max(128, "Use 128 characters or fewer."),
  role: z.enum(roleValues),
});

export const editUserFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Enter a name.")
    .max(100, "Use 100 characters or fewer."),
  role: z.enum(roleValues),
  isActive: z.boolean(),
});

export const baseCreateFormSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2, "Use at least 2 characters.")
    .max(16, "Use 16 characters or fewer.")
    .regex(
      /^[A-Za-z][A-Za-z0-9-]*$/,
      "Letters, digits and hyphens; must start with a letter.",
    ),
  name: z
    .string()
    .trim()
    .min(2, "Use at least 2 characters.")
    .max(120, "Use 120 characters or fewer."),
});

export const baseEditFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Use at least 2 characters.")
    .max(120, "Use 120 characters or fewer."),
  isActive: z.boolean(),
});

export const equipmentCreateFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Use at least 2 characters.")
    .max(80, "Use 80 characters or fewer."),
  category: z.enum(categoryValues),
  trackingMode: z.enum(trackingModeValues),
  unitOfMeasure: z
    .string()
    .trim()
    .toUpperCase()
    .regex(
      unitOfMeasurePattern,
      "Uppercase letters, digits or underscores; max 16 characters.",
    ),
});

export const equipmentEditFormSchema = equipmentCreateFormSchema
  .omit({ trackingMode: true })
  .extend({ isActive: z.boolean() });

/** First message per field, keyed by dotted path. */
export function toFieldErrors(error: z.ZodError): FieldErrors {
  const errors: FieldErrors = {};
  for (const issue of error.issues) {
    const key = issue.path.map(String).join(".");
    if (key && !errors[key]) errors[key] = issue.message;
  }
  return errors;
}

/** Focus target order: first invalid field wins. */
export function firstErrorField(
  errors: FieldErrors,
  order: readonly string[],
): string | undefined {
  return order.find((field) => Boolean(errors[field]));
}
