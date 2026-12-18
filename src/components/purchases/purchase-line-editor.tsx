"use client";

import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { Field, controlClasses } from "./field";
import {
  MAX_QUANTITY,
  MAX_SERIALS,
  MAX_SERIAL_LENGTH,
  controlIds,
  parseSerials,
} from "./purchase-form-validation";
import type { EquipmentOption, LineDraft } from "./types";

export interface LineIssues {
  type?: string;
  quantity?: string;
  serials?: string;
}

type PurchaseLineEditorProps = {
  line: LineDraft;
  index: number;
  equipmentTypes: EquipmentOption[];
  /** Types already chosen on other lines; hidden from this line's options. */
  unavailableTypeIds: ReadonlySet<string>;
  issues: LineIssues;
  canRemove: boolean;
  disabled: boolean;
  onChange: (patch: Partial<LineDraft>) => void;
  onRemove: () => void;
  onTouched: (field: "type" | "quantity" | "serials") => void;
};

/**
 * One purchase line: equipment first, then the field its tracking mode
 * demands (quantity or serial list). The shape is never guessed - it follows
 * the selected catalog entry.
 */
export function PurchaseLineEditor({
  line,
  index,
  equipmentTypes,
  unavailableTypeIds,
  issues,
  canRemove,
  disabled,
  onChange,
  onRemove,
  onTouched,
}: PurchaseLineEditorProps) {
  const selectedType = equipmentTypes.find(
    (type) => type.id === line.equipmentTypeId,
  );
  const options = equipmentTypes.filter(
    (type) =>
      type.id === line.equipmentTypeId || !unavailableTypeIds.has(type.id),
  );
  const serials = parseSerials(line.serials);
  const headingId = `line-${line.key}-heading`;
  const typeControl = controlIds.lineType(line.key);

  return (
    <fieldset
      aria-labelledby={headingId}
      className="min-w-0 rounded-lg border border-line bg-surface-sunken/40 p-3 md:p-4"
    >
      <div className="flex items-center justify-between gap-3">
        <h3
          id={headingId}
          className="text-label font-semibold uppercase text-ink-secondary"
        >
          Line {index + 1}
        </h3>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onRemove}
          disabled={!canRemove || disabled}
          className="size-11 text-ink-muted hover:text-danger md:size-8"
          aria-label={`Remove line ${index + 1}`}
        >
          <Trash2 aria-hidden="true" />
        </Button>
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Field
          label="Equipment type"
          htmlFor={typeControl}
          required
          error={issues.type}
        >
          {(control) => (
            <Select
              value={line.equipmentTypeId}
              onValueChange={(value) =>
                onChange({
                  equipmentTypeId: value,
                  quantity: "",
                  serials: "",
                })
              }
              onOpenChange={(open) => {
                if (!open) onTouched("type");
              }}
              disabled={disabled}
              required={control.required}
            >
              <SelectTrigger
                id={control.id}
                aria-invalid={control["aria-invalid"]}
                aria-describedby={control["aria-describedby"]}
                className="h-11 w-full md:h-9"
              >
                <SelectValue placeholder="Select equipment" />
              </SelectTrigger>
              <SelectContent>
                {options.map((type) => (
                  <SelectItem key={type.id} value={type.id}>
                    {type.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </Field>

        {!selectedType ? (
          <p className="self-end pb-2 text-xs text-ink-muted">
            Choose equipment to enter a quantity or serial numbers.
          </p>
        ) : selectedType.trackingMode === "QUANTITY" ? (
          <Field
            label={`Quantity (${selectedType.unitOfMeasure})`}
            htmlFor={controlIds.lineQuantity(line.key)}
            required
            hint={`Whole number, 1–${MAX_QUANTITY.toLocaleString("en-GB")}.`}
            error={issues.quantity}
          >
            {(control) => (
              <Input
                {...control}
                type="number"
                inputMode="numeric"
                min={1}
                max={MAX_QUANTITY}
                step={1}
                value={line.quantity}
                onChange={(event) => onChange({ quantity: event.target.value })}
                onBlur={() => onTouched("quantity")}
                className="h-11 md:h-9"
              />
            )}
          </Field>
        ) : (
          <Field
            label="Serial numbers"
            htmlFor={controlIds.lineSerials(line.key)}
            required
            hint={`One per line. ${serials.length} entered; up to ${MAX_SERIALS}, each ${MAX_SERIAL_LENGTH} characters or fewer.`}
            error={issues.serials}
            className="sm:col-span-2"
          >
            {(control) => (
              <textarea
                {...control}
                rows={4}
                value={line.serials}
                onChange={(event) => onChange({ serials: event.target.value })}
                onBlur={() => onTouched("serials")}
                placeholder={"SN-0001\nSN-0002"}
                spellCheck={false}
                autoCapitalize="characters"
                className={cn(
                  controlClasses,
                  "h-auto min-h-24 resize-y py-2 font-mono text-mono",
                )}
              />
            )}
          </Field>
        )}
      </div>
    </fieldset>
  );
}
