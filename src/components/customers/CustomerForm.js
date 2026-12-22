"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { createCustomerSchema, fieldErrors } from "@/lib/customers/schema";
import { apiFetch, ApiRequestError } from "@/lib/customers/client";
import { card, btnPrimary, btnSecondary, ErrorBox } from "./ui";
import Link from "next/link";

const EMPTY = { name: "", phone: "", email: "", address: "", country: "", notes: "" };
const FIELDS = Object.keys(EMPTY);

const input =
  "w-full rounded-xl border border-line bg-ivory px-4 py-3 text-base text-ink outline-none placeholder:text-muted/60 focus:border-gold-deep";

function Field({ label, name, error, required, children }) {
  return (
    <div>
      <label htmlFor={name} className="mb-1 block text-sm font-medium text-ink">
        {label}
        {required && <span className="text-gold-deep"> *</span>}
      </label>
      {children}
      {error && <p id={`${name}-error`} role="alert" className="mt-1 text-sm text-red-700">{error}</p>}
    </div>
  );
}

/** mode "create" (POST) or "edit" (PATCH with only the changed fields). */
export default function CustomerForm({ mode, customer }) {
  const router = useRouter();
  const initial = customer ? Object.fromEntries(FIELDS.map((f) => [f, customer[f] ?? ""])) : EMPTY;
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const submitting = useRef(false); // synchronous guard against double taps
  const idempotencyKey = useRef(crypto.randomUUID()); // one key per form instance / submission attempt

  const set = (name) => (e) => {
    setValues((v) => ({ ...v, [name]: e.target.value }));
    if (errors[name]) setErrors((x) => ({ ...x, [name]: undefined }));
  };

  async function onSubmit(e) {
    e.preventDefault();
    if (submitting.current) return;
    setFormError("");

    const parsed = createCustomerSchema.safeParse(values);
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setErrors({});

    let url = "/api/customers";
    let method = "POST";
    let payload = parsed.data;
    if (mode === "edit") {
      // Send only what actually changed, so untouched fields are never overwritten.
      const before = Object.fromEntries(FIELDS.map((f) => [f, (customer[f] ?? "").trim() || null]));
      payload = Object.fromEntries(FIELDS.filter((f) => (parsed.data[f] ?? null) !== before[f]).map((f) => [f, parsed.data[f] ?? null]));
      if (Object.keys(payload).length === 0) {
        setFormError("No changes to save.");
        return;
      }
      url = `/api/customers/${customer.id}`;
      method = "PATCH";
    }

    submitting.current = true;
    setSaving(true);
    try {
      const saved = await apiFetch(url, {
        method,
        headers: { "Content-Type": "application/json", ...(mode === "create" ? { "Idempotency-Key": idempotencyKey.current } : {}) },
        body: JSON.stringify(payload),
      });
      router.replace(`/customers/${saved.id}?${mode === "create" ? "created" : "updated"}=1`);
      // keep the button locked while navigating
    } catch (err) {
      if (err instanceof ApiRequestError && err.fields) setErrors(err.fields);
      setFormError(err.message);
      submitting.current = false;
      setSaving(false);
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className={`${card} space-y-4 p-4 md:p-6`}>
      {formError && <ErrorBox message={formError} />}

      <Field label="Customer name" name="name" error={errors.name} required>
        <input id="name" value={values.name} onChange={set("name")} className={input} autoComplete="off" maxLength={150} aria-invalid={!!errors.name} aria-describedby={errors.name ? "name-error" : undefined} />
      </Field>
      <Field label="Phone number" name="phone" error={errors.phone} required>
        <input id="phone" type="tel" inputMode="tel" value={values.phone} onChange={set("phone")} className={input} placeholder="+1 555 000 0000" maxLength={30} aria-invalid={!!errors.phone} />
      </Field>
      <Field label="Email" name="email" error={errors.email}>
        <input id="email" type="email" inputMode="email" value={values.email} onChange={set("email")} className={input} autoCapitalize="none" maxLength={255} aria-invalid={!!errors.email} />
      </Field>
      <Field label="Country" name="country" error={errors.country}>
        <input id="country" value={values.country} onChange={set("country")} className={input} maxLength={100} />
      </Field>
      <Field label="Address" name="address" error={errors.address}>
        <textarea id="address" rows={3} value={values.address} onChange={set("address")} className={input} maxLength={1000} />
      </Field>
      <Field label="Notes" name="notes" error={errors.notes}>
        <textarea id="notes" rows={3} value={values.notes} onChange={set("notes")} className={input} maxLength={4000} />
      </Field>

      <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:justify-end">
        <Link href={mode === "edit" ? `/customers/${customer.id}` : "/customers"} className={btnSecondary}>Cancel</Link>
        <button type="submit" disabled={saving} className={btnPrimary}>
          {saving && <Loader2 size={16} className="animate-spin" />}
          {saving ? "Saving…" : mode === "edit" ? "Save Changes" : "Add Customer"}
        </button>
      </div>
    </form>
  );
}
