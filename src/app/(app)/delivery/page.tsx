import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PageHead } from "@/components/ui/panel";
import { UploadBox } from "@/modules/delivery/components/products-admin";
import { requirePage } from "@/lib/auth/session";
import { todayKst } from "@/lib/clock";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { one, uuidOrEmpty } from "@/modules/ledger/lib";
import { blankNote, type EditorNote } from "@/modules/delivery/lib";
import { DeliveryEditor } from "@/modules/delivery/components/editor";
import { DeliveryTabs } from "@/modules/delivery/components/tabs";
import { getNote, listSenders, type Note } from "@/modules/delivery/server/queries";

export const metadata: Metadata = { title: "납품확인서" };

const toEditor = (n: Note): EditorNote => ({ ...n, boxCount: String(n.boxCount), lines: n.lines.map((l) => ({ ...l, quantity: String(l.quantity) })) });

/** 납품확인서 입력. ?edit=ID 수정, ?view=ID 보기(&print=1 이면 바로 인쇄) */
export default async function Page({ searchParams }: PageProps<"/delivery">) {
  const user = await requirePage("delivery.read");
  const p = await searchParams;
  const canWrite = can(user.role, "delivery.write");
  const editId = canWrite ? uuidOrEmpty(p.edit) : "";
  const viewId = uuidOrEmpty(p.view);
  if (!canWrite && !viewId) redirect("/delivery/history");
  const canProducts = can(user.role, "product.manage");
  const db = getDb();
  const [senders, note] = await Promise.all([listSenders(db), editId || viewId ? getNote(db, editId || viewId) : null]);
  if ((editId || viewId) && !note) notFound();
  const me = senders.find((s) => s.name === user.name) ?? { name: "", phone: "" };
  const blank = blankNote(todayKst(), me);
  return (
    <>
      <PageHead sticky crumb="영업" title={editId ? "납품확인서 수정" : viewId ? "납품확인서 보기" : "납품확인서 입력"}
        action={<DeliveryTabs active="create" canWrite={canWrite} canManage={can(user.role, "product.manage")} />}>
        A4 위쪽 절반 또는 A5 한 장에 인쇄됩니다. 등록하면 납품 이력에 저장되고 전 직원이 함께 봅니다.
      </PageHead>
      {canWrite && !viewId && (
        <details className="rounded-[12px] border border-line bg-surface print:hidden">
          <summary className="cursor-pointer px-[18px] py-3 text-[13.5px] font-bold">엑셀로 한 번에 등록 (거래처{canProducts && " · 품목"})</summary>
          <div className="border-t border-line">
            <p className="px-[18px] pt-3 text-[13px] font-bold">거래처 (회사명·주소·담당자·직함·연락처)</p>
            <UploadBox kind="contacts" />
            {canProducts && <><p className="border-t border-line px-[18px] pt-3 text-[13px] font-bold">품목 (SKU(P/N)·Description)</p><UploadBox kind="products" /></>}
          </div>
        </details>
      )}
      <DeliveryEditor key={editId || viewId || "new"} initial={note ? toEditor(note) : blank} blank={blank} senders={senders.map(({ name, phone }) => ({ name, phone }))}
        canWrite={canWrite} readOnly={!!viewId && !editId} autoPrint={!!viewId && one(p.print) === "1"} />
    </>
  );
}
