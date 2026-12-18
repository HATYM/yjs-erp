import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHead } from "@/components/ui/panel";
import { requirePage } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { uuidOrEmpty } from "@/modules/ledger/lib";
import { RfqEditor } from "@/modules/rfq/components/editor";
import { titlePrefix } from "@/modules/rfq/lib";
import { getRfq } from "@/modules/rfq/server/queries";

export const metadata: Metadata = { title: "견적요청 수정" };

export default async function Page({ params }: PageProps<"/rfq/[id]/edit">) {
  await requirePage("rfq.write");
  const id = uuidOrEmpty((await params).id);
  const db = getDb();
  const [r, company] = await Promise.all([id ? getRfq(db, id) : null, db.company.findFirst({ select: { name: true } })]);
  if (!r) notFound();
  return (
    <>
      <PageHead crumb={`영업 › 견적요청 › ${r.rfqNo}`} title="견적요청 수정">{r.sends.length ? "이미 보낸 메일은 바뀌지 않습니다. 고친 내용은 다음에 보낼 때부터 나갑니다." : "고친 뒤 저장하세요."}</PageHead>
      <RfqEditor initial={{ id: r.id, version: r.version, title: r.title, customerId: r.customerId, dueDate: r.dueDate, note: r.note, lines: r.lines.map((l) => ({ ...l, quantity: String(l.quantity) })) }} prefix={titlePrefix(company?.name ?? "")} cancelHref={`/rfq/${r.id}`} />
    </>
  );
}
