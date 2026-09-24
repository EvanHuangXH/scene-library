"use client";
export function FormatBadge({ format }: { format: "current" | "legacy" }) {
  return format === "current"
    ? <span className="badge badge-blue"><span className="dot" />新品</span>
    : <span className="badge badge-yellow"><span className="dot" />老品</span>;
}
export function PsdBadge({ present }: { present: boolean }) {
  return present
    ? <span className="badge badge-green"><span className="dot" />PSD</span>
    : <span className="badge badge-gray">无 PSD</span>;
}
