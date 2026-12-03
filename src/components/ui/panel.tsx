import { cn } from "@/lib/utils";

export function Panel({ title, action, children, className }: { title: React.ReactNode; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("min-w-0 overflow-hidden rounded-lg border border-line bg-surface", className)}>
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-line px-[18px] py-3.5">
        <h2 className="text-[15px] font-bold">{title}</h2>{action}
      </div>
      {children}
    </section>
  );
}

/** sticky: 스크롤해도 제목과 버튼을 화면 위에 고정한다 (좁은 화면에서는 위쪽 메뉴 줄 아래) */
export function PageHead({ crumb, title, children, action, sticky }: { crumb?: string; title: string; children?: React.ReactNode; action?: React.ReactNode; sticky?: boolean }) {
  return (
    <div className={cn("flex flex-wrap items-end justify-between gap-3", sticky && "sticky top-0 z-[5] -mx-4 -my-3 border-b border-line bg-bg px-4 py-3 max-[900px]:top-[var(--shell-top,0px)]")}>
      <div>
        {crumb && <span className="text-xs text-muted">{crumb}</span>}
        <h1 className="text-[22px] font-bold">{title}</h1>
        {children && <p className="mt-1 text-[13px] text-muted">{children}</p>}
      </div>
      {action}
    </div>
  );
}
