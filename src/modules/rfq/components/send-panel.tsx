"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { MAX_VENDORS, SOURCING_LABEL, type Sourcing } from "../lib";
import { sendRfqAction } from "../server/actions";
import type { SendResult } from "../server/services";

type Vendor = { id: string; name: string; email: string; contact: string; sourcing: string };
const GROUPS: (Sourcing | "")[] = ["국내", "해외", ""];

/**
 * 국내 업체·해외 업체 묶음에서 여러 곳을 골라 한 번에 견적요청 메일을 보낸다.
 * lastOk: 이미 보낸 업체(표시용), failed: 마지막 발송이 실패한 업체(다시 고르기 버튼)
 */
export function SendPanel({ rfqId, vendors, lastOk, failed, canPartner }: { rfqId: string; vendors: Vendor[]; lastOk: string[]; failed: string[]; canPartner: boolean }) {
  const router = useRouter();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  const [results, setResults] = useState<SendResult[] | null>(null);
  const { busy, error, run } = useAction(sendRfqAction, (r) => { setResults(r); setPicked(new Set(r.filter((x) => !x.ok).map((x) => x.partnerId))); router.refresh(); });
  const sent = useMemo(() => new Set(lastOk), [lastOk]);
  const shown = (v: Vendor) => !q.trim() || `${v.name} ${v.email} ${v.contact}`.toLowerCase().includes(q.trim().toLowerCase());
  const mailable = (v: Vendor) => !!v.email.trim();
  const toggle = (ids: string[], on: boolean) => setPicked((p) => { const n = new Set(p); for (const id of ids) { if (on) n.add(id); else n.delete(id); } return n; });
  const chosen = vendors.filter((v) => picked.has(v.id));
  const over = chosen.length > MAX_VENDORS;

  function send() {
    const en = chosen.filter((v) => v.sourcing === "해외").length;
    const again = chosen.filter((v) => sent.has(v.id)).map((v) => v.name);
    const msg = [`${chosen.length}곳에 견적요청 메일을 보냅니다.`, en ? `해외 업체 ${en}곳은 영어로 보냅니다.` : "", again.length ? `이미 보낸 곳: ${again.join(", ")} (다시 보냅니다)` : "", "", chosen.map((v) => `· ${v.name} <${v.email}>`).join("\n")].filter((s) => s !== "").join("\n");
    if (confirm(msg)) { setResults(null); void run({ id: rfqId, partnerIds: chosen.map((v) => v.id) }); }
  }

  return (
    <Panel title="업체 선택과 메일 발송" action={
      <div className="flex flex-wrap items-center gap-2">
        <input aria-label="업체 검색" value={q} onChange={(e) => setQ(e.target.value)} placeholder="업체명·이메일 검색" className="rounded-sm border border-line bg-surface px-2.5 py-1.5 text-[12.5px]" />
        {failed.length > 0 && <Button size="sm" onClick={() => setPicked(new Set(failed))}>실패한 {failed.length}곳 다시 고르기</Button>}
        <Button variant="primary" disabled={busy || !chosen.length || over} onClick={send}>{busy ? `보내는 중… (${chosen.length}곳)` : `견적요청 메일 발송 (${chosen.length}곳)`}</Button>
      </div>}>
      <div className="flex flex-col gap-3 px-[18px] py-3">
        {error && <p role="alert" className="rounded-md border border-danger bg-danger-tint px-3 py-2 text-[13px] text-danger">{error.message}</p>}
        {over && <p role="alert" className="text-[12.5px] text-danger">한 번에 {MAX_VENDORS}곳까지 보낼 수 있습니다. 나눠서 보내 주세요.</p>}
        {results && (
          <div role="status" className={cn("rounded-md border px-3 py-2 text-[13px]", results.every((r) => r.ok) ? "border-ok bg-ok-tint text-ok" : "border-danger bg-danger-tint")} data-testid="send-result">
            <b>{results.filter((r) => r.ok).length}곳 발송 완료{results.some((r) => !r.ok) && `, ${results.filter((r) => !r.ok).length}곳 실패`}</b>
            {results.some((r) => !r.ok) && <ul className="mt-1 list-disc pl-5 text-danger">{results.filter((r) => !r.ok).map((r) => <li key={r.partnerId}>{r.partnerName}: {r.error}</li>)}</ul>}
            {results.some((r) => !r.ok) && <p className="mt-1 text-ink">실패한 곳은 다시 골라 두었습니다. 원인을 고친 뒤 다시 보내세요.</p>}
          </div>
        )}
        {vendors.length === 0 && <p className="text-muted">사용 중인 매입처가 없습니다.{canPartner && <> <Link className="text-ar underline" href="/partners">거래처 관리</Link>에서 매입처를 등록하세요.</>}</p>}
        <div className="grid grid-cols-3 gap-3 max-[1000px]:grid-cols-1">
          {GROUPS.map((g) => {
            const list = vendors.filter((v) => v.sourcing === g);
            if (g === "" && list.length === 0) return null;
            const visible = list.filter(shown);
            const selectable = visible.filter(mailable).map((v) => v.id);
            const all = selectable.length > 0 && selectable.every((id) => picked.has(id));
            return (
              <fieldset key={g || "none"} className="flex min-w-0 flex-col rounded-md border border-line" data-testid={`vendors-${g || "none"}`}>
                <legend className="sr-only">{SOURCING_LABEL[g]}</legend>
                <label className="flex items-center gap-2 border-b border-line bg-sunk px-3 py-2 text-[13px] font-bold">
                  <input type="checkbox" checked={all} disabled={!selectable.length} onChange={(e) => toggle(selectable, e.target.checked)} aria-label={`${SOURCING_LABEL[g]} 전체 선택`} />
                  {SOURCING_LABEL[g]}<span className="font-normal text-muted">{list.filter((v) => picked.has(v.id)).length}/{list.length}</span>
                  {g === "해외" && <span className="ml-auto rounded-full bg-ar-tint px-2 text-[11px] font-normal text-ar">영어로 발송</span>}
                </label>
                <ul className="max-h-[320px] overflow-auto">
                  {visible.length === 0 && <li className="px-3 py-3 text-[12.5px] text-muted">{list.length ? "검색에 맞는 업체가 없습니다." : g === "" ? "" : "거래처 관리에서 매입처의 소싱 구분을 정하면 여기에 나옵니다."}</li>}
                  {visible.map((v) => (
                    <li key={v.id} className="border-b border-line last:border-0">
                      <label className={cn("flex items-start gap-2 px-3 py-1.5 text-[13px]", mailable(v) ? "hover:bg-sunk" : "opacity-60")}>
                        <input type="checkbox" className="mt-1" checked={picked.has(v.id)} disabled={!mailable(v)} onChange={(e) => toggle([v.id], e.target.checked)} aria-label={v.name} />
                        <span className="min-w-0 flex-1">
                          <span className="font-medium">{v.name}</span>
                          {sent.has(v.id) && <span className="ml-1.5 rounded-full bg-ok-tint px-1.5 text-[10.5px] text-ok">보냄</span>}
                          {failed.includes(v.id) && <span className="ml-1.5 rounded-full bg-danger-tint px-1.5 text-[10.5px] text-danger">실패</span>}
                          <span className="block truncate text-[11.5px] text-muted">{mailable(v) ? `${v.contact ? `${v.contact} · ` : ""}${v.email}` : "이메일 없음 — 거래처 관리에서 넣으세요"}</span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </fieldset>
            );
          })}
        </div>
        <p className="text-[12px] text-muted">업체마다 따로 보내므로 다른 업체 주소는 보이지 않습니다. 본문에 품목 표를 넣고, 단가를 채울 수 있는 엑셀을 첨부합니다. 업체의 답장은 보낸 사람의 메일로 갑니다.</p>
      </div>
    </Panel>
  );
}
