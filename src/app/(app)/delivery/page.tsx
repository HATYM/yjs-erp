import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PageHead } from "@/components/ui/panel";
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

/** 납품확인서 제작. ?edit=ID 수정, ?view=ID 보기(&print=1 이면 바로 인쇄) */
export default async function Page({ searchParams }: PageProps<"/delivery">) {
  const user = await requirePage("delivery.read");
  const p = await searchParams;
  const canWrite = can(user.role, "delivery.write");
  const editId = canWrite ? uuidOrEmpty(p.edit) : "";
  const viewId = uuidOrEmpty(p.view);
  if (!canWrite && !viewId) redirect("/delivery/history");
  const db = getDb();
  const [senders, note] = await Promise.all([listSenders(db), editId || viewId ? getNote(db, editId || viewId) : null]);
  if ((editId || viewId) && !note) notFound();
  const me = senders.find((s) => s.name === user.name) ?? { name: "", phone: "" };
  const blank = blankNote(todayKst(), me);
  return (
    <>
      <PageHead crumb="영업" title={editId ? "납품확인서 수정" : viewId ? "납품확인서 보기" : "납품확인서 제작"}
        action={<DeliveryTabs active="create" canWrite={canWrite} canManage={can(user.role, "product.manage")} />}>
        A4 위쪽 절반에 인쇄됩니다. 등록하면 납품 이력에 저장되고 전 직원이 함께 봅니다.
      </PageHead>
      <DeliveryEditor key={editId || viewId || "new"} initial={note ? toEditor(note) : blank} blank={blank} senders={senders.map(({ name, phone }) => ({ name, phone }))}
        canWrite={canWrite} readOnly={!!viewId && !editId} autoPrint={!!viewId && one(p.print) === "1"} />
    </>
  );
}
