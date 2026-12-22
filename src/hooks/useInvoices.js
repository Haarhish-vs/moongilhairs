"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/customers/client";

/** Loads GET /api/invoices/[id] with retry and in-place update support. */
export function useInvoice(id) {
  const [state, setState] = useState({ data: null, error: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    apiFetch(`/api/invoices/${id}`)
      .then((data) => alive && setState({ data, error: null }))
      .catch((e) => alive && setState({ data: null, error: { message: e.message, notFound: e.status === 404 } }));
    return () => { alive = false; };
  }, [id, attempt]);

  const retry = () => { setState({ data: null, error: null }); setAttempt((a) => a + 1); };
  const setData = (data) => setState({ data, error: null });
  return { ...state, retry, setData };
}
