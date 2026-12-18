"use client";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { MAX_VENDORS } from "../lib";
import { sendRfqAction } from "../server/actions";
import type { SendResult } from "../server/services";
import { confirmSend, VendorPicker, type PickVendor } from "./vendor-picker";

/** 저장한 견적요청을 업체 여러 곳에 (다시) 보낸다. lastOk: 이미 보낸 업체, failed: 마지막 발송이 실패한 업체 */
export function SendPanel({ rfqId, vendors, lastOk, failed }: { rfqId: string; vendors: PickVendor[]; lastOk: string[]; failed: string[] }) {
  const router = useRouter();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [results, setResults] = useState<SendResult[] | null>(null);
  const { busy, error, run } = useAction(sendRfqAction, (r) => { setResults(r); setPicked(new Set(r.filter((x) => !x.ok).map((x) => x.vendorId))); router.refresh(); });
  const sent = useMemo(() => new Set(lastOk), [lastOk]);
  const chosen = vendors.filter((v) => picked.has(v.id));
  const over = chosen.length > MAX_VENDORS;
  function send() {
    if (confirm(confirmSend(chosen, sent))) { setResults(null); void run({ id: rfqId, vendorIds: chosen.map((v) => v.id) }); }
  }
  return (
    <Panel title="업체 선택과 메일 발송" action={
      <div className="flex flex-wrap items-center gap-2">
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
        <VendorPicker vendors={vendors} picked={picked} onChange={setPicked} sent={sent} failed={failed} />
        <p className="text-[12px] text-muted">업체마다 따로 보내므로 다른 업체 주소는 보이지 않습니다. 본문에 품목 표를 넣고, 단가를 채울 수 있는 엑셀을 첨부합니다. 업체의 답장은 보낸 사람의 메일로 갑니다.</p>
      </div>
    </Panel>
  );
}
