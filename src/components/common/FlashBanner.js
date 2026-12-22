"use client";

import { useEffect, useState } from "react";
import { Banner } from "@/components/customers/ui";

/** Shows (once) the message left by a delete/other action that redirected here. */
export default function FlashBanner() {
  const [msg, setMsg] = useState("");
  useEffect(() => {
    const m = window.sessionStorage.getItem("flash");
    if (m) { window.sessionStorage.removeItem("flash"); queueMicrotask(() => setMsg(m)); }
  }, []);
  return msg ? <Banner onClose={() => setMsg("")}>{msg}</Banner> : null;
}
