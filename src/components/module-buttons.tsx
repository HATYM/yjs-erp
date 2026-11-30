import { ArrowDownToLine, ArrowUpFromLine, BookOpen, FileText, MessageSquare } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import type { ModuleDef } from "@/modules/registry";

const ICON = { up: ArrowUpFromLine, down: ArrowDownToLine, book: BookOpen, message: MessageSquare, file: FileText };
const TONE = { ar: "bg-ar-tint text-ar", ap: "bg-ap-tint text-ap", neutral: "bg-sunk text-ink" };

export function ModuleButtons({ modules, metrics }: { modules: ModuleDef[]; metrics: Record<NonNullable<ModuleDef["metric"]>, string> }) {
  return (
    <nav aria-label="업무" className="grid grid-cols-5 gap-3.5 max-[1080px]:grid-cols-3 max-[560px]:grid-cols-2">
      {modules.map((m) => {
        const Icon = ICON[m.icon];
        return (
          <Link key={m.id} href={m.path} className="relative flex min-h-[150px] flex-col gap-2.5 rounded-lg border border-line bg-surface p-[18px] hover:border-ink">
            {!m.ready && <span className="absolute top-3.5 right-3.5 rounded-full bg-sunk px-2 text-[10.5px] text-muted">준비 중</span>}
            <span className={cn("grid size-[38px] place-items-center rounded-md", TONE[m.tone])}><Icon size={20} aria-hidden /></span>
            <b className="text-[15px]">{m.title}</b>
            <span className="text-[12.5px] text-muted">{m.description}</span>
            {m.metric && <span className="mt-auto font-mono font-medium">{metrics[m.metric]}</span>}
          </Link>
        );
      })}
    </nav>
  );
}
