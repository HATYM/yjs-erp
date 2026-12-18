"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { MAX_VENDORS, SOURCING_HINT, SOURCING_LABEL, SOURCINGS } from "../lib";
import { sendRfqAction } from "../server/actions";
import type { SendResult } from "../server/services";

type Vendor = { id: string; sourcing: string; name: string; contact: string; title: string; email: string };
const th = "border-b border-line bg-sunk px-2 py-1.5 text-center text-[11.5px] font-semibold whitespace-nowrap text-muted";
const td = "border-b border-line px-2 py-1.5 text-center";

/**
 * 국내 업체·해외 업체 표에서 여러 곳을 골라 한 번에 견적요청 메일을 보낸다.
 * lastOk: 이미 보낸 업체(표시용), failed: 마지막 발송이 실패한 업체(다시 고르기 버튼)
 */
export function SendPanel({ rfqId, vendors, lastOk, failed }: { rfqId: string; vendors: Vendor[]; lastOk: string[]; failed: string[] }) {
  const router = useRouter();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  const [results, setResults] = useState<SendResult[] | null>(null);
  const { busy, error, run } = useAction(sendRfqAction, (r) => { setResults(r); setPicked(new Set(r.filter((x) => !x.ok).map((x) => x.vendorId))); router.refresh(); });
  const sent = useMemo(() => new Set(lastOk), [lastOk]);
  const shown = (v: Vendor) => !q.trim() || `${v.name} ${v.contact} ${v.email}`.toLowerCase().includes(q.trim().toLowerCase());
  const toggle = (ids: string[], on: boolean) => setPicked((p) => { const n = new Set(p); for (const id of ids) { if (on) n.add(id); else n.delete(id); } return n; });
  const chosen = vendors.filter((v) => picked.has(v.id));
  const over = chosen.length > MAX_VENDORS;

  function send() {
    const again = chosen.filter((v) => sent.has(v.id)).map((v) => v.name);
    const msg = [`${chosen.length}곳에 견적요청 메일을 보냅니다.`, again.length ? `이미 보낸 곳: ${again.join(", ")} (다시 보냅니다)` : "", "", chosen.map((v) => `· ${v.name} <${v.email}>`).join("\n")].filter((s) => s !== "").join("\n");
    if (confirm(msg)) { setResults(null); void run({ id: rfqId, vendorIds: chosen.map((v) => v.id) }); }
  }

  return (
    <Panel title="업체 선택과 메일 발송" action={
      <div className="flex flex-wrap items-center gap-2">
        <input aria-label="업체 검색" value={q} onChange={(e) => setQ(e.target.value)} placeholder="업체·담당자·이메일 검색" className="rounded-sm border border-line bg-surface px-2.5 py-1.5 text-[12.5px]" />
        <Button asChild size="sm"><Link href="/rfq/vendors">업체 목록 관리</Link></Button>
        {failed.length > 0 && <Button size="sm" onClick={() => setPicked(new Set(failed))}>실패한 {failed.length}곳 다시 고르기</Button>}
        <Button variant="primary" disabled={busy || !chosen.length || over} onClick={send}>{busy ? `보내는 중… (${chosen.length}곳)` : `견적요청 메일 발송 (${chosen.length}곳)`}</Button>
      </div>}>
      <div className="flex flex-col gap-3 px-[18px] py-3">
        {error && <p role="alert" className="rounded-md border border-danger bg-danger-tint px-3 py-2 text-[13px] text-danger">{error.message}</p>}
        {over && <p role="alert" className="text-[12.5px] text-danger">한 번에 {MAX_VENDORS}곳까지 보낼 수 있습니다. 나눠서 보내 주세요.</p>}
        {results && (
          <div role="status" className={cn("rounded-md border px-3 py-2 text-[13px]", results.every((r) => r.ok) ? "border-ok bg-ok-tint text-ok" : "border-danger bg-danger-tint")} data-testid="send-result">
            <b>{results.filter((r) => r.ok).length}곳 발송 완료{results.some((r) => !r.ok) && `, ${results.filter((r) => !r.ok).length}곳 실패`}</b>
            {results.some((r) => !r.ok) && <ul className="mt-1 list-disc pl-5 text-danger">{results.filter((r) => !r.ok).map((r) => <li key={r.vendorId}>{r.vendorName}: {r.error}</li>)}</ul>}
            {results.some((r) => !r.ok) && <p className="mt-1 text-ink">실패한 곳은 다시 골라 두었습니다. 원인을 고친 뒤 다시 보내세요.</p>}
          </div>
        )}
        {vendors.length === 0 && <p className="text-muted">등록된 견적 업체가 없습니다. <Link className="text-ar underline" href="/rfq/vendors">업체 목록 관리</Link>에서 엑셀 표를 붙여 넣어 한 번에 등록하세요.</p>}
        <div className="grid grid-cols-2 gap-3 max-[1100px]:grid-cols-1">
          {SOURCINGS.map((g) => {
            const list = vendors.filter((v) => v.sourcing === g);
            const visible = list.filter(shown);
            const ids = visible.map((v) => v.id);
            const all = ids.length > 0 && ids.every((id) => picked.has(id));
            return (
              <div key={g} className="min-w-0 overflow-hidden rounded-md border border-line" data-testid={`vendors-${g}`}>
                <label className="flex items-center gap-2 border-b border-line bg-sunk px-3 py-2 text-[13px] font-bold">
                  <input type="checkbox" checked={all} disabled={!ids.length} onChange={(e) => toggle(ids, e.target.checked)} aria-label={`${SOURCING_LABEL[g]} 전체 선택`} />
                  {SOURCING_LABEL[g]}<span className="font-normal text-muted">{list.filter((v) => picked.has(v.id)).length}/{list.length}</span>
                  <span className="ml-auto text-[11.5px] font-normal text-muted">{SOURCING_HINT[g]}</span>
                </label>
                <div className="max-h-[360px] overflow-auto">
                  <table className="w-full text-[12.5px]">
                    <thead><tr><th className={cn(th, "w-[32px]")} /><th className={th}>업체</th><th className={th}>담당자</th><th className={th}>직함</th><th className={th}>이메일</th></tr></thead>
                    <tbody>
                      {visible.length === 0 && <tr><td colSpan={5} className="px-3 py-3 text-center text-muted">{list.length ? "검색에 맞는 업체가 없습니다." : "등록된 업체가 없습니다."}</td></tr>}
                      {visible.map((v) => (
                        <tr key={v.id} className={cn("cursor-pointer hover:bg-sunk", picked.has(v.id) && "bg-ar-tint/50")} onClick={(e) => { if ((e.target as HTMLElement).tagName !== "INPUT") toggle([v.id], !picked.has(v.id)); }}>
                          <td className={td}><input type="checkbox" checked={picked.has(v.id)} onChange={(e) => toggle([v.id], e.target.checked)} aria-label={v.name} /></td>
                          <td className={cn(td, "font-medium whitespace-nowrap")}>
                            {v.name}
                            {sent.has(v.id) && <span className="ml-1 rounded-full bg-ok-tint px-1.5 text-[10.5px] font-normal text-ok">보냄</span>}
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
        <p className="text-[12px] text-muted">업체마다 따로 보내므로 다른 업체 주소는 보이지 않습니다. 본문에 품목 표를 넣고, 단가를 채울 수 있는 엑셀을 첨부합니다. 업체의 답장은 보낸 사람의 메일로 갑니다.</p>
      </div>
    </Panel>
  );
}
