import { STATUS_LABEL, type DocKind, type DocStatus } from "@/modules/ledger/lib";
import { cn } from "@/lib/utils";

export function StatusBadge({ status, kind }: { status: DocStatus; kind: DocKind }) {
  const tone = {
    DONE: "bg-ok-tint text-ok", OVERDUE: "bg-danger-tint text-danger", OPEN: "bg-sunk text-muted",
    PARTIAL: kind === "SALES" ? "bg-ar-tint text-ar" : "bg-ap-tint text-ap",
  }[status];
  return <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-bold whitespace-nowrap", tone)}>{STATUS_LABEL[status]}</span>;
}
