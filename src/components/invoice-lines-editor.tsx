"use client";

import { useState } from "react";

/**
 * Line-items editor for the new-invoice form: it starts with one row,
 * "Add line" appends more, and every row beyond the first can be
 * removed, so the one-row minimum is enforced structurally on the
 * client. The inputs keep the parallel description/qty/unitPrice
 * field names the server action already parses; blank rows are
 * ignored there exactly as before, and the Zod contract is unchanged.
 *
 * The live totals preview duplicates the two tiny pure helpers from
 * src/lib/money.ts (round-half-up tax rounding and the "MXN $"
 * display format) because this is a client component and must not
 * import server code. Keep the copies in sync with money.ts.
 */

/** Same rounding as roundHalfUp in src/lib/money.ts. */
function roundHalfUp(value: number): number {
  return Math.floor(value + 0.5);
}

/** Same display format as formatMoney in src/lib/money.ts. */
function formatMoney(cents: number): string {
  const amount = (cents / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `MXN $${amount}`;
}

/** "150.00" → 15000 cents; blank or unparsable → 0 for the preview. */
function toCents(raw: string): number {
  const amount = Number(raw);
  return Number.isFinite(amount) ? Math.round(amount * 100) : 0;
}

type LineRow = {
  key: number;
  description: string;
  qty: string;
  unitPrice: string;
};

const DEFAULT_TAX_RATE_BP = "1600";

export function InvoiceLinesEditor() {
  const [rows, setRows] = useState<LineRow[]>([
    { key: 0, description: "", qty: "1", unitPrice: "" },
  ]);
  const [nextKey, setNextKey] = useState(1);
  const [taxRateBp, setTaxRateBp] = useState(DEFAULT_TAX_RATE_BP);

  const inputClass =
    "rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100";

  function updateRow(key: number, patch: Partial<Omit<LineRow, "key">>) {
    setRows((current) =>
      current.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    );
  }

  function addRow() {
    setRows((current) => [
      ...current,
      { key: nextKey, description: "", qty: "", unitPrice: "" },
    ]);
    setNextKey((key) => key + 1);
  }

  function removeRow(key: number) {
    setRows((current) =>
      current.length > 1 ? current.filter((row) => row.key !== key) : current,
    );
  }

  const subtotalCents = rows.reduce(
    (sum, row) => sum + (Number(row.qty) || 0) * toCents(row.unitPrice),
    0,
  );
  const taxCents = roundHalfUp(
    (subtotalCents * (Number(taxRateBp) || 0)) / 10_000,
  );
  const totalCents = subtotalCents + taxCents;

  return (
    <div className="flex flex-col gap-4">
      <label className="flex w-fit flex-col gap-1 text-sm text-zinc-700 dark:text-zinc-300">
        Tax (IVA)
        <select
          name="taxRateBp"
          value={taxRateBp}
          onChange={(event) => setTaxRateBp(event.target.value)}
          className={inputClass}
        >
          <option value="1600">16% IVA</option>
          <option value="800">8% IVA</option>
          <option value="0">0%</option>
        </select>
      </label>

      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm text-zinc-700 dark:text-zinc-300">
          Line items
        </legend>
        {rows.map((row, index) => (
          <div key={row.key} className="flex flex-wrap items-center gap-2">
            <input
              name="description"
              maxLength={200}
              value={row.description}
              onChange={(event) =>
                updateRow(row.key, { description: event.target.value })
              }
              placeholder={`Line item ${index + 1} description`}
              className={`min-w-48 flex-1 ${inputClass}`}
            />
            <input
              name="qty"
              type="number"
              min={1}
              max={10000}
              value={row.qty}
              onChange={(event) =>
                updateRow(row.key, { qty: event.target.value })
              }
              placeholder="Qty"
              className={`w-20 ${inputClass}`}
            />
            <input
              name="unitPrice"
              type="number"
              min={0}
              step="0.01"
              value={row.unitPrice}
              onChange={(event) =>
                updateRow(row.key, { unitPrice: event.target.value })
              }
              placeholder="Unit price (MXN)"
              className={`w-44 ${inputClass}`}
            />
            {rows.length > 1 && (
              <button
                type="button"
                onClick={() => removeRow(row.key)}
                className="rounded-md border border-zinc-300 px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 dark:border-zinc-700 dark:text-red-400 dark:hover:bg-red-950"
              >
                Remove
              </button>
            )}
          </div>
        ))}
        <button
          type="button"
          onClick={addRow}
          className="w-fit rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-400 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
        >
          Add line
        </button>
      </fieldset>

      <dl className="flex flex-col gap-1 self-end text-sm text-zinc-600 dark:text-zinc-400">
        <div className="flex justify-between gap-8">
          <dt>Subtotal</dt>
          <dd className="tabular-nums">{formatMoney(subtotalCents)}</dd>
        </div>
        <div className="flex justify-between gap-8">
          <dt>Tax</dt>
          <dd className="tabular-nums">{formatMoney(taxCents)}</dd>
        </div>
        <div className="flex justify-between gap-8 text-base font-semibold text-zinc-900 dark:text-zinc-50">
          <dt>Total</dt>
          <dd className="tabular-nums">{formatMoney(totalCents)}</dd>
        </div>
      </dl>
    </div>
  );
}
