"use client";
export function toast(msg: string, sub?: string) {
  let t = document.querySelector<HTMLElement>(".toast");
  if (!t) { t = document.createElement("div"); t.className = "toast"; document.body.appendChild(t); }
  t.innerHTML = "";
  const title = document.createElement("div"); title.className = "toast-title"; title.textContent = msg;
  t.appendChild(title);
  if (sub) { const s = document.createElement("div"); s.className = "toast-sub"; s.textContent = sub; t.appendChild(s); }
  t.classList.add("show");
  clearTimeout((t as unknown as { _t?: number })._t);
  (t as unknown as { _t?: number })._t = window.setTimeout(() => t.classList.remove("show"), 2600);
}
