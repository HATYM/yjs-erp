"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment } from "react";
import { cn } from "@/lib/utils";

export type MenuItem = { path: string; title: string; group: string; ready: boolean };

export function Menu({ items }: { items: MenuItem[] }) {
  const pathname = usePathname();
  const link = (path: string, title: string, ready = true) => {
    const on = path === "/" ? pathname === "/" : pathname === path || pathname.startsWith(`${path}/`);
    return (
      <Link href={path} aria-current={on ? "page" : undefined}
        className={cn("flex items-center justify-between gap-2 rounded-sm px-2.5 py-2 whitespace-nowrap", on ? "bg-on-brand font-bold text-brand" : "opacity-85 hover:bg-white/10 hover:opacity-100")}>
        {title}{!ready && <span className="rounded-full border border-current px-1.5 text-[10px] opacity-70 max-[900px]:hidden">준비 중</span>}
      </Link>
    );
  };
  return (
    <nav aria-label="메뉴" className="flex flex-col gap-0.5 max-[900px]:flex-row">
      {link("/", "홈")}
      {items.map((m, i) => (
        <Fragment key={m.path}>
          {m.group !== items[i - 1]?.group && <span className="px-2.5 pt-3 pb-1 text-[10.5px] tracking-widest opacity-60 max-[900px]:hidden">{m.group}</span>}
          {link(m.path, m.title, m.ready)}
        </Fragment>
      ))}
    </nav>
  );
}
