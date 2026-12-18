"use client";
import Link from "next/link";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { SOURCING_HINT, SOURCING_LABEL, SOURCINGS } from "../lib";

export type PickVendor = { id: string; sourcing: string; name: string; contact: string; title: string; email: string };
const th = "border-b border-line bg-sunk px-2 py-1.5 text-center text-[11.5px] font-semibold whitespace-nowrap text-muted";
const td = "border-b border-line px-2 py-1.5 text-center";

/**
 * 국내 업체·해외 업체 표(선택·업체·담당자·직함·이메일)에서 여러 곳을 고른다.
 * sent: 이미 보낸 업체(보냄 표시), failed: 마지막 발송이 실패한 업체(실패 표시)
 */
export function VendorPicker({ vendors, picked, onChange, sent, failed = [] }: {
  vendors: PickVendor[]; picked: Set<string>; onChange: (next: Set<string>) => void; sent?: Set<string>; failed?: string[];
}) {
  const [q, setQ] = useState("");
  const shown = (v: PickVendor) => !q.trim() || `${v.name} ${v.contact} ${v.email}`.toLowerCase().includes(q.trim().toLowerCase());
  const toggle = (ids: string[], on: boolean) => { const n = new Set(picked); for (const id of ids) { if (on) n.add(id); else n.delete(id); } onChange(n); };

  if (!vendors.length) return <p className="text-muted">등록된 견적 업체가 없습니다. <Link className="text-ar underline" href="/rfq/vendors">업체 목록 관리</Link>에서 엑셀 표를 붙여 넣어 한 번에 등록하세요.</p>;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <input aria-label="업체 검색" value={q} onChange={(e) => setQ(e.target.value)} placeholder="업체·담당자·이메일 검색" className="rounded-sm border border-line bg-surface px-2.5 py-1.5 text-[12.5px]" />
        <span className="text-[12.5px] text-muted">{picked.size}곳 선택</span>
        {picked.size > 0 && <button type="button" className="text-[12.5px] text-ar underline" onClick={() => onChange(new Set())}>선택 해제</button>}
        <Link className="ml-auto text-[12.5px] text-ar underline" href="/rfq/vendors">업체 목록 관리</Link>
      </div>
      <div className="grid grid-cols-2 gap-3 max-[1100px]:grid-cols-1">
        {SOURCINGS.map((g) => {
          const list = vendors.filter((v) => v.sourcing === g);
          const visible = list.filter(shown);
          const ids = visible.map((v) => v.id);
          const all = ids.length > 0 && ids.every((id) => picked.has(id));
          return (
            <div key={g} className="min-w-0 overflow-hidden rounded-md border border-line" data-testid={`vendors-${g}`}>
              <div className="flex items-center gap-2 border-b border-line bg-sunk px-3 py-2 text-[13px] font-bold">
                {SOURCING_LABEL[g]}<span className="font-normal text-muted">{list.filter((v) => picked.has(v.id)).length}/{list.length}</span>
                <span className="ml-auto text-[11.5px] font-normal text-muted">{SOURCING_HINT[g]}</span>
              </div>
              <div className="max-h-[420px] overflow-auto">
                <table className="w-full text-[12.5px]">
                  <thead><tr>
                    <th className={cn(th, "w-[44px]")}><label className="flex flex-col items-center gap-0.5"><input type="checkbox" checked={all} disabled={!ids.length} onChange={(e) => toggle(ids, e.target.checked)} aria-label={`${SOURCING_LABEL[g]} 전체 선택`} />선택</label></th>
                    <th className={th}>업체</th><th className={th}>담당자</th><th className={th}>직함</th><th className={th}>이메일</th>
                  </tr></thead>
                  <tbody>
                    {visible.length === 0 && <tr><td colSpan={5} className="px-3 py-3 text-center text-muted">{list.length ? "검색에 맞는 업체가 없습니다." : "등록된 업체가 없습니다."}</td></tr>}
                    {visible.map((v) => (
                      <tr key={v.id} className={cn("cursor-pointer hover:bg-sunk", picked.has(v.id) && "bg-ar-tint/50")} onClick={(e) => { if ((e.target as HTMLElement).tagName !== "INPUT") toggle([v.id], !picked.has(v.id)); }}>
                        <td className={td}><input type="checkbox" checked={picked.has(v.id)} onChange={(e) => toggle([v.id], e.target.checked)} aria-label={`${v.name} ${v.email}`} /></td>
                        <td className={cn(td, "font-medium whitespace-nowrap")}>
                          {v.name}
                          {sent?.has(v.id) && <span className="ml-1 rounded-full bg-ok-tint px-1.5 text-[10.5px] font-normal text-ok">보냄</span>}
                          {failed.includes(v.id) && <span className="ml-1 rounded-full bg-danger-tint px-1.5 text-[10.5px] font-normal text-danger">실패</span>}
                        </td>
                        <td className={cn(td, "whitespace-nowrap")}>{v.contact}</td>
                        <td className={cn(td, "whitespace-nowrap")}>{v.title}</td>
                        <td className={cn(td, "num text-[12px] [overflow-wrap:anywhere]")}>{v.email}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** 발송 확인 창 문구 */
export function confirmSend(chosen: PickVendor[], sent?: Set<string>) {
  const again = sent ? chosen.filter((v) => sent.has(v.id)).map((v) => v.name) : [];
  return [`${chosen.length}곳에 견적요청 메일을 보냅니다.`, again.length ? `이미 보낸 곳: ${again.join(", ")} (다시 보냅니다)` : "", "", chosen.map((v) => `· ${v.name} <${v.email}>`).join("\n")].filter((s) => s !== "").join("\n");
}
