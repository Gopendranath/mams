"use client";

import { Loader2, Plus, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type RefObject,
} from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Field } from "./field";
import { PurchaseLineEditor } from "./purchase-line-editor";
import {
  MAX_LINES,
  MAX_REFERENCE,
  controlIds,
  mapConflictDetails,
  mapServerIssues,
  parseSerials,
  validateDraft,
} from "./purchase-form-validation";
import type { BaseOption, EquipmentOption, IssueMap, LineDraft } from "./types";

type PurchaseFormProps = {
  bases: BaseOption[];
  equipmentTypes: EquipmentOption[];
  /** UTC day from the server, so the date cap never depends on the browser. */
  today: string;
};

interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  };
  requestId?: string;
}

interface ApiPurchaseBody {
  id: string;
}

type LineTouchedField = "type" | "quantity" | "serials";

const NEW_LINE_FIELDS: Pick<
  LineDraft,
  "equipmentTypeId" | "quantity" | "serials"
> = { equipmentTypeId: "", quantity: "", serials: "" };

function createLine(n: number): LineDraft {
  return { key: `l${n}`, ...NEW_LINE_FIELDS };
}

function issueLabel(control: string, lines: LineDraft[]): string {
  if (control === controlIds.base) return "Base";
  if (control === controlIds.date) return "Purchase date";
  if (control === controlIds.reference) return "Reference";
  if (control === controlIds.lines) return "Lines";
  const match = /^line-(.+)-(type|quantity|serials)$/.exec(control);
  if (match) {
    const index = lines.findIndex((line) => line.key === match[1]);
    const field =
      match[2] === "type"
        ? "equipment"
        : match[2] === "serials"
          ? "serials"
          : "quantity";
    return index >= 0 ? `Line ${index + 1} ${field}` : "Line";
  }
  return "Field";
}

function lineTouchedControl(key: string, field: LineTouchedField): string {
  if (field === "quantity") return controlIds.lineQuantity(key);
  if (field === "serials") return controlIds.lineSerials(key);
  return controlIds.lineType(key);
}

function buildPurchaseItems(
  lines: LineDraft[],
  equipmentById: ReadonlyMap<string, EquipmentOption>,
) {
  return lines.map((line) => {
    const type = equipmentById.get(line.equipmentTypeId);
    if (type?.trackingMode === "SERIALIZED") {
      return {
        equipmentTypeId: line.equipmentTypeId,
        assetSerialNumbers: parseSerials(line.serials),
      };
    }
    return {
      equipmentTypeId: line.equipmentTypeId,
      quantity: Number(line.quantity),
    };
  });
}

function mapFailureIssues(
  status: number,
  details: Record<string, unknown> | undefined,
  lines: LineDraft[],
): IssueMap {
  if (status === 400) return mapServerIssues(details, lines);
  if (status === 409) return mapConflictDetails(details, lines);
  if (status === 404) {
    return {
      [controlIds.base]: "This base is not available to you. Choose another.",
    };
  }
  return {};
}

function failureMessage(
  status: number,
  serverMessage: string | undefined,
  mappedIssueCount: number,
  clientOperationConflict: boolean,
): string {
  if (status === 403) return "You do not have permission to record purchases.";
  if (clientOperationConflict) {
    return "This submission was already processed. Check the purchases list before trying again.";
  }
  if (status === 409 && mappedIssueCount === 0) {
    return "This purchase conflicts with existing data. Review the details and try again.";
  }
  if (status === 422) {
    return "This attempt was already sent with different details. Review the form and submit again.";
  }
  if (status === 429) return "Too many requests. Wait a moment and try again.";
  if (status >= 500) {
    return "Something went wrong on the server. Your entries are kept - try again.";
  }
  return serverMessage ?? "The purchase could not be recorded.";
}

function PurchaseIssueSummary({
  summaryRef,
  issues,
  formError,
  showListLink,
  lines,
}: {
  summaryRef: RefObject<HTMLDivElement | null>;
  issues: Array<[string, string]>;
  formError: string | null;
  showListLink: boolean;
  lines: LineDraft[];
}) {
  if (issues.length === 0 && !formError) return null;

  return (
    <div
      ref={summaryRef}
      tabIndex={-1}
      role="alert"
      className="rounded-xl border border-danger/30 bg-danger-soft/60 p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger/40"
    >
      <div className="flex items-start gap-2">
        <TriangleAlert
          className="mt-0.5 size-4 shrink-0 text-danger"
          aria-hidden="true"
        />
        <div className="space-y-2">
          <p className="text-sm font-semibold text-danger">
            This purchase was not recorded
          </p>
          {formError ? (
            <p className="text-xs text-danger">{formError}</p>
          ) : null}
          {showListLink ? (
            <Link
              href="/purchases"
              className="inline-block text-xs font-medium text-danger underline underline-offset-2"
            >
              Open the purchases list
            </Link>
          ) : null}
          {issues.length > 0 ? (
            <ul className="list-disc space-y-1 pl-4 text-xs text-danger">
              {issues.map(([control, message]) => (
                <li key={control}>
                  <a
                    href={`#${control}`}
                    className="underline underline-offset-2"
                  >
                    {issueLabel(control, lines)}: {message}
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function PurchaseDocumentFields({
  bases,
  today,
  baseId,
  purchaseDate,
  reference,
  issues,
  onBaseChange,
  onDateChange,
  onReferenceChange,
  onTouched,
  onClearServerIssue,
}: {
  bases: BaseOption[];
  today: string;
  baseId: string;
  purchaseDate: string;
  reference: string;
  issues: IssueMap;
  onBaseChange: (value: string) => void;
  onDateChange: (value: string) => void;
  onReferenceChange: (value: string) => void;
  onTouched: (control: string) => void;
  onClearServerIssue: (control: string) => void;
}) {
  return (
    <section
      aria-labelledby="purchase-document-heading"
      className="rounded-xl bg-card p-4 shadow-card md:p-6"
    >
      <h2
        id="purchase-document-heading"
        className="text-title font-semibold text-ink"
      >
        Document
      </h2>
      <p className="mt-0.5 text-xs text-ink-muted">
        Where and when the stock arrived.
      </p>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <Field
          label="Base"
          htmlFor={controlIds.base}
          required
          hint="Only bases in your scope are listed."
          error={issues[controlIds.base]}
        >
          {(control) => (
            <Select
              value={baseId}
              onValueChange={(value) => {
                onBaseChange(value);
                onClearServerIssue(controlIds.base);
              }}
              onOpenChange={(open) => {
                if (!open) onTouched(controlIds.base);
              }}
              required={control.required}
            >
              <SelectTrigger
                id={control.id}
                aria-invalid={control["aria-invalid"]}
                aria-describedby={control["aria-describedby"]}
                className="h-11 w-full md:h-9"
              >
                <SelectValue placeholder="Select a base" />
              </SelectTrigger>
              <SelectContent>
                {bases.map((base) => (
                  <SelectItem key={base.id} value={base.id}>
                    {base.code} · {base.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </Field>
        <Field
          label="Purchase date"
          htmlFor={controlIds.date}
          required
          hint="UTC day; today or earlier."
          error={issues[controlIds.date]}
        >
          {(control) => (
            <Input
              {...control}
              type="date"
              max={today}
              value={purchaseDate}
              onChange={(event) => {
                onDateChange(event.target.value);
                onClearServerIssue(controlIds.date);
              }}
              onBlur={() => onTouched(controlIds.date)}
              className="h-11 md:h-9"
            />
          )}
        </Field>
        <Field
          label="Reference"
          htmlFor={controlIds.reference}
          hint={`Optional supplier or PO reference, up to ${MAX_REFERENCE} characters.`}
          error={issues[controlIds.reference]}
          className="sm:col-span-2"
        >
          {(control) => (
            <Input
              {...control}
              value={reference}
              maxLength={MAX_REFERENCE}
              placeholder="PO-2026-0142"
              onChange={(event) => {
                onReferenceChange(event.target.value);
                onClearServerIssue(controlIds.reference);
              }}
              onBlur={() => onTouched(controlIds.reference)}
              className="h-11 md:h-9"
            />
          )}
        </Field>
      </div>
    </section>
  );
}

function PurchaseLineRow({
  line,
  index,
  lines,
  equipmentTypes,
  issues,
  disabled,
  onChange,
  onRemove,
  onTouched,
}: {
  line: LineDraft;
  index: number;
  lines: LineDraft[];
  equipmentTypes: EquipmentOption[];
  issues: IssueMap;
  disabled: boolean;
  onChange: (patch: Partial<LineDraft>) => void;
  onRemove: () => void;
  onTouched: (field: LineTouchedField) => void;
}) {
  return (
    <PurchaseLineEditor
      line={line}
      index={index}
      equipmentTypes={equipmentTypes}
      unavailableTypeIds={
        new Set(
          lines
            .filter((entry) => entry.key !== line.key)
            .map((entry) => entry.equipmentTypeId)
            .filter(Boolean),
        )
      }
      issues={{
        type: issues[controlIds.lineType(line.key)],
        quantity: issues[controlIds.lineQuantity(line.key)],
        serials: issues[controlIds.lineSerials(line.key)],
      }}
      canRemove={lines.length > 1}
      disabled={disabled}
      onChange={onChange}
      onRemove={onRemove}
      onTouched={onTouched}
    />
  );
}

function PurchaseLinesSection({
  lines,
  equipmentTypes,
  issues,
  pending,
  onAddLine,
  onUpdateLine,
  onRemoveLine,
  onLineTouched,
}: {
  lines: LineDraft[];
  equipmentTypes: EquipmentOption[];
  issues: IssueMap;
  pending: boolean;
  onAddLine: () => void;
  onUpdateLine: (key: string, patch: Partial<LineDraft>) => void;
  onRemoveLine: (key: string) => void;
  onLineTouched: (key: string, field: LineTouchedField) => void;
}) {
  return (
    <section
      aria-labelledby="purchase-lines-heading"
      className="rounded-xl bg-card p-4 shadow-card md:p-6"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2
            id="purchase-lines-heading"
            className="text-title font-semibold text-ink"
          >
            Lines
          </h2>
          <p className="mt-0.5 text-xs text-ink-muted">
            One line per equipment type. Quantity-tracked items take a quantity;
            serialized items take serial numbers.
          </p>
        </div>
        <span className="shrink-0 font-mono text-xs tabular-nums text-ink-muted">
          {lines.length}/{MAX_LINES}
        </span>
      </div>

      <div className="mt-4 flex flex-col gap-4">
        {lines.map((line, index) => (
          <PurchaseLineRow
            key={line.key}
            line={line}
            index={index}
            lines={lines}
            equipmentTypes={equipmentTypes}
            issues={issues}
            disabled={pending}
            onChange={(patch) => onUpdateLine(line.key, patch)}
            onRemove={() => onRemoveLine(line.key)}
            onTouched={(field) => onLineTouched(line.key, field)}
          />
        ))}
      </div>

      {issues[controlIds.lines] ? (
        <p
          id={controlIds.lines}
          className="mt-2 text-xs font-medium text-danger"
        >
          {issues[controlIds.lines]}
        </p>
      ) : null}

      <Button
        type="button"
        variant="outline"
        onClick={onAddLine}
        disabled={lines.length >= MAX_LINES || pending}
        className="mt-4 h-11 md:h-9"
      >
        <Plus aria-hidden="true" />
        Add line
      </Button>
    </section>
  );
}

/**
 * The purchase document form. Client validation mirrors LLD 05 for fast,
 * field-attached feedback; the server response remains authoritative for
 * stock, catalog state and duplicates, and its envelope is mapped back onto
 * the same fields.
 */
export function PurchaseForm({
  bases,
  equipmentTypes,
  today,
}: PurchaseFormProps) {
  const router = useRouter();
  const [baseId, setBaseId] = useState(
    bases.length === 1 ? (bases[0]?.id ?? "") : "",
  );
  const [purchaseDateOverride, setPurchaseDateOverride] = useState<
    string | null
  >(null);
  const purchaseDate = purchaseDateOverride ?? today;
  const [reference, setReference] = useState("");
  const [lines, setLines] = useState<LineDraft[]>(() => [createLine(1)]);
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const [submitted, setSubmitted] = useState(false);
  const [pending, setPending] = useState(false);
  const [serverIssues, setServerIssues] = useState<IssueMap>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [errorShowsListLink, setErrorShowsListLink] = useState(false);
  const [focusSignal, setFocusSignal] = useState(0);

  const nextLineNumber = useRef(2);
  const idempotencyKey = useRef<string | null>(null);
  const summaryRef = useRef<HTMLDivElement>(null);

  const equipmentById = useMemo(
    () => new Map(equipmentTypes.map((type) => [type.id, type])),
    [equipmentTypes],
  );

  const clientIssues = useMemo(
    () =>
      validateDraft(
        { baseId, purchaseDate, reference, lines },
        equipmentById,
        today,
      ),
    [baseId, purchaseDate, reference, lines, equipmentById, today],
  );

  const shownIssues: IssueMap = {};
  for (const [control, message] of Object.entries(clientIssues)) {
    if (submitted || touched.has(control)) shownIssues[control] = message;
  }
  for (const [control, message] of Object.entries(serverIssues)) {
    shownIssues[control] = message;
  }
  const summaryIssues = Object.entries(shownIssues);

  useEffect(() => {
    if (focusSignal > 0) summaryRef.current?.focus();
  }, [focusSignal]);

  function focusSummary() {
    setFocusSignal((value) => value + 1);
  }

  function markTouched(control: string) {
    setTouched((current) =>
      current.has(control) ? current : new Set(current).add(control),
    );
  }

  function clearServerIssue(control: string) {
    setServerIssues((current) => {
      if (!(control in current)) return current;
      const next = { ...current };
      delete next[control];
      return next;
    });
  }

  function updateLine(key: string, patch: Partial<LineDraft>) {
    setLines((current) =>
      current.map((line) => (line.key === key ? { ...line, ...patch } : line)),
    );
    clearServerIssue(controlIds.lineType(key));
    clearServerIssue(controlIds.lineQuantity(key));
    clearServerIssue(controlIds.lineSerials(key));
  }

  function addLine() {
    if (lines.length >= MAX_LINES) return;
    const line = createLine(nextLineNumber.current);
    nextLineNumber.current += 1;
    setLines((current) => [...current, line]);
  }

  function removeLine(key: string) {
    setLines((current) =>
      current.length <= 1
        ? current
        : current.filter((line) => line.key !== key),
    );
    clearServerIssue(controlIds.lineType(key));
    clearServerIssue(controlIds.lineQuantity(key));
    clearServerIssue(controlIds.lineSerials(key));
  }

  function handleFailure(status: number, body: ApiErrorBody | null): void {
    const error = body?.error;
    const details = error?.details;
    const mapped = mapFailureIssues(status, details, lines);

    // A 4xx is a definitive answer: a retry with the same payload is not
    // idempotent-safe, so the next attempt gets a fresh key. Network errors
    // and 5xx keep the key so a retry can replay instead of duplicating.
    if ([400, 404, 409, 422].includes(status)) idempotencyKey.current = null;

    const clientOperationConflict =
      status === 409 && typeof details?.clientOperationId === "string";

    setServerIssues(mapped);
    setErrorShowsListLink(status === 409 || status === 422);
    setFormError(
      failureMessage(
        status,
        error?.message,
        Object.keys(mapped).length,
        clientOperationConflict,
      ),
    );
    focusSummary();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    setSubmitted(true);
    setFormError(null);
    setErrorShowsListLink(false);
    setServerIssues({});

    const issues = validateDraft(
      { baseId, purchaseDate, reference, lines },
      equipmentById,
      today,
    );
    if (Object.keys(issues).length > 0 || bases.length === 0) {
      focusSummary();
      return;
    }

    const payload = {
      baseId,
      purchaseDate,
      ...(reference.trim() ? { reference: reference.trim() } : {}),
      items: buildPurchaseItems(lines, equipmentById),
    };

    if (idempotencyKey.current === null) {
      idempotencyKey.current = crypto.randomUUID();
    }
    const key = idempotencyKey.current;
    setPending(true);
    try {
      const response = await fetch("/api/v1/purchases", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": key,
        },
        body: JSON.stringify(payload),
      });

      if (response.status === 401) {
        router.push("/sign-in");
        return;
      }

      const body = (await response.json().catch(() => null)) as
        | ApiPurchaseBody
        | ApiErrorBody
        | null;

      if (!response.ok) {
        handleFailure(response.status, body as ApiErrorBody | null);
        return;
      }

      toast.success("Purchase recorded.");
      router.push(`/purchases/${(body as ApiPurchaseBody).id}`);
      router.refresh();
    } catch {
      setFormError(
        "The request could not reach the server. Your entries are kept - check your connection and try again.",
      );
      focusSummary();
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      aria-busy={pending}
      aria-label="Record purchase"
      className="flex flex-col gap-6"
    >
      {bases.length === 0 ? (
        <p
          role="status"
          className="rounded-md border border-warn/30 bg-warn-soft px-3 py-2 text-xs text-warn"
        >
          No active base is in your scope, so a purchase cannot be recorded. Ask
          an Admin for base access.
        </p>
      ) : null}

      <PurchaseIssueSummary
        summaryRef={summaryRef}
        issues={summaryIssues}
        formError={formError}
        showListLink={errorShowsListLink}
        lines={lines}
      />

      <PurchaseDocumentFields
        bases={bases}
        today={today}
        baseId={baseId}
        purchaseDate={purchaseDate}
        reference={reference}
        issues={shownIssues}
        onBaseChange={setBaseId}
        onDateChange={setPurchaseDateOverride}
        onReferenceChange={setReference}
        onTouched={markTouched}
        onClearServerIssue={clearServerIssue}
      />

      <PurchaseLinesSection
        lines={lines}
        equipmentTypes={equipmentTypes}
        issues={shownIssues}
        pending={pending}
        onAddLine={addLine}
        onUpdateLine={updateLine}
        onRemoveLine={removeLine}
        onLineTouched={(key, field) =>
          markTouched(lineTouchedControl(key, field))
        }
      />

      <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center justify-end gap-2 border-t border-line bg-paper/95 px-4 py-3 backdrop-blur md:static md:mx-0 md:border-0 md:bg-transparent md:p-0">
        <Button asChild variant="ghost" className="h-11 md:h-9">
          <Link href="/purchases">Cancel</Link>
        </Button>
        <Button
          type="submit"
          disabled={pending || bases.length === 0}
          className="h-11 min-w-40 md:h-9"
        >
          {pending ? (
            <>
              <Loader2 className="animate-spin" aria-hidden="true" />
              Recording…
            </>
          ) : (
            "Record purchase"
          )}
        </Button>
      </div>
    </form>
  );
}
