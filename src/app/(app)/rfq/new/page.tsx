import type { Metadata } from "next";
import { PageHead } from "@/components/ui/panel";
import { requirePage } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { one, uuidOrEmpty } from "@/modules/ledger/lib";
import { RfqEditor, type EditorRfq } from "@/modules/rfq/components/editor";
import { titleTemplate } from "@/modules/rfq/lib";
import { getRfq, listVendors } from "@/modules/rfq/server/queries";

export const metadata: Metadata = { title: "견적요청 작성" };

/** ?from=<id> 이면 그 요청의 내용을 복사해 새로 만든다 */
export default async function Page({ searchParams }: PageProps<"/rfq/new">) {
  await requirePage("rfq.write");
  const db = getDb();
  const fromId = uuidOrEmpty(one((await searchParams).from));
  const [company, src, vendors] = await Promise.all([db.company.findFirst({ select: { name: true } }), fromId ? getRfq(db, fromId) : null, listVendors(db, { activeOnly: true })]);
  const initial: EditorRfq = src
    ? { title: src.title, customerId: src.customerId, dueDate: "", note: src.note, lines: src.lines.map((l) => ({ ...l, quantity: String(l.quantity) })) }
    : { title: titleTemplate(company?.name ?? ""), customerId: "", dueDate: "", note: "", lines: [] };
  return (
    <>
      <PageHead crumb="영업 › 견적요청" title="견적요청 작성">{src ? `${src.rfqNo}의 내용을 복사했습니다. 고칠 곳을 고친 뒤 저장하세요.` : "제목의 OOO 를 바꾸고 품목을 붙여 넣은 뒤, 아래에서 업체를 골라 '저장하고 메일 발송'을 누르세요. 요청 번호는 저장할 때 붙습니다."}</PageHead>
      <RfqEditor initial={initial} vendors={vendors} cancelHref="/rfq" />
    </>
  );
}
