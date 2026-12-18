import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import { PageHead, Panel } from "@/components/ui/panel";
import { requirePage } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { one, uuidOrEmpty } from "@/modules/ledger/lib";
import { DeleteRfq } from "@/modules/rfq/components/delete-rfq";
import { SendPanel } from "@/modules/rfq/components/send-panel";
import { getRfq, listVendors } from "@/modules/rfq/server/queries";

const th = "border-b border-line bg-sunk px-2.5 py-2 text-left text-[11.5px] font-semibold whitespace-nowrap text-muted";
const td = "border-b border-line px-2.5 py-1.5 align-top [overflow-wrap:anywhere]";
const stamp = (iso: string) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", dateStyle: "short", timeStyle: "short" }).format(new Date(iso));

export async function generateMetadata({ params }: PageProps<"/rfq/[id]">): Promise<Metadata> {
  const id = uuidOrEmpty((await params).id);
  const r = id ? await getRfq(getDb(), id) : null;
  return { title: r ? `견적요청 ${r.rfqNo}` : "견적요청" };
}

export default async function Page({ params, searchParams }: PageProps<"/rfq/[id]">) {
  const user = await requirePage("rfq.read");
  const id = uuidOrEmpty((await params).id);
  const db = getDb();
  const [r, vendors] = await Promise.all([id ? getRfq(db, id) : null, listVendors(db, { activeOnly: true })]);
  if (!r) notFound();
  const p = await searchParams;
  const canWrite = can(user.role, "rfq.write");
  const canDelete = canWrite && (can(user.role, "rfq.delete") || r.createdBy === user.id);
  // 업체별 마지막 발송 결과
  const last = new Map<string, boolean>();
  for (const s of r.sends) if (s.vendorId && !last.has(s.vendorId)) last.set(s.vendorId, s.ok);
  const lastOk = [...last].filter(([, ok]) => ok).map(([pid]) => pid);
  const failed = [...last].filter(([, ok]) => !ok).map(([pid]) => pid).filter((pid) => vendors.some((v) => v.id === pid));
  const label = `${r.rfqNo} ${r.title}`;
  return (
    <>
      <PageHead sticky crumb="영업 › 견적요청" title={r.title} action={
        <div className="flex flex-wrap items-center gap-1.5">
          <Button asChild><a href={`/api/rfq/${r.id}`}>엑셀 내려받기</a></Button>
          {canWrite && <Button asChild><Link href={`/rfq/${r.id}/edit`}>수정</Link></Button>}
          {canWrite && <Button asChild><Link href={`/rfq/new?from=${r.id}`}>복사</Link></Button>}
          {canDelete && <DeleteRfq id={r.id} label={label} done="/rfq" />}
          <Button asChild><Link href="/rfq">목록</Link></Button>
        </div>}>
        {[r.rfqNo, r.dueDate && `회신 기한 ${r.dueDate}`, `작성 ${r.creatorName}`].filter(Boolean).join(" · ")}
      </PageHead>
      {one(p.saved) === "1" && one(p.sendError) !== "1" && <p role="status" className="rounded-lg border border-ok bg-ok-tint px-[18px] py-3 text-ok">저장했습니다. 아래에서 업체를 골라 견적요청 메일을 보내세요.</p>}
      {one(p.sendError) === "1" && <p role="alert" className="rounded-lg border border-danger bg-danger-tint px-[18px] py-3 text-danger">저장은 했지만 메일을 보내지 못했습니다. 업체 목록이 바뀌었을 수 있습니다. 아래에서 업체를 다시 골라 보내세요.</p>}
      {/^\d+$/.test(one(p.sent) ?? "") && (() => {
        const ok = Number(one(p.sent)), bad = /^\d+$/.test(one(p.failed) ?? "") ? Number(one(p.failed)) : 0;
        return <p role="status" data-testid="send-result" className={cn("rounded-lg border px-[18px] py-3", bad ? "border-danger bg-danger-tint text-danger" : "border-ok bg-ok-tint text-ok")}>
          저장하고 {ok}곳에 견적요청 메일을 보냈습니다.{bad > 0 && ` ${bad}곳은 보내지 못했습니다. 아래 발송 기록에서 원인을 보고 '실패한 곳 다시 고르기'로 다시 보내세요.`}
        </p>;
      })()}
      <Panel title={`품목 ${r.lines.length}줄`}>
        <div className="overflow-auto">
          <table className="w-full min-w-[760px] text-center text-[12.5px]" data-testid="rfq-items">
            <thead><tr>{["#", "Condition", "P/N", "P/N#2", "제품명", "수량", "비고"].map((h, i) => <th key={i} className={cn(th, "text-center")}>{h}</th>)}</tr></thead>
            <tbody>{r.lines.map((l, i) => (
              <tr key={i}>
                <td className={cn(td, "text-muted")}>{i + 1}</td><td className={td}>{l.condition}</td><td className={cn(td, "num")}>{l.pn}</td><td className={cn(td, "num")}>{l.pn2}</td>
                <td className={cn(td, "min-w-[220px]")}>{l.itemName}</td><td className={cn(td, "num")}>{l.quantity.toLocaleString("ko-KR")}</td><td className={td}>{l.note}</td>
              </tr>))}
            </tbody>
          </table>
        </div>
        {r.note && <p className="border-t border-line px-[18px] py-3 text-[13px] whitespace-pre-wrap"><span className="text-muted">비고 </span>{r.note}</p>}
      </Panel>
      {canWrite && <SendPanel rfqId={r.id} vendors={vendors} lastOk={lastOk} failed={failed} />}
      <Panel title={`발송 기록 ${r.sends.length}건`}>
        <div className="overflow-auto">
          <table className="w-full min-w-[720px] text-[12.5px]" data-testid="rfq-sends">
            <thead><tr>{["보낸 시각", "업체", "메일", "결과", "보낸 사람"].map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
            <tbody>
              {r.sends.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-muted">아직 보낸 메일이 없습니다.</td></tr>}
              {r.sends.map((s) => (
                <tr key={s.id}>
                  <td className={cn(td, "num whitespace-nowrap")}>{stamp(s.sentAt)}</td><td className={td}>{s.partnerName}</td><td className={cn(td, "num")}>{s.email}</td>
                  <td className={td}>{s.ok ? <span className="text-ok">보냄</span> : <span className="text-danger">실패 — {s.error}</span>}</td>
                  <td className={cn(td, "whitespace-nowrap")}>{s.senderName}</td>
                </tr>))}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}
