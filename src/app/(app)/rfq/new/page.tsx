import type { Metadata } from "next";
import { PageHead } from "@/components/ui/panel";
import { requirePage } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { one, uuidOrEmpty } from "@/modules/ledger/lib";
import { RfqEditor, type EditorRfq } from "@/modules/rfq/components/editor";
import { titlePrefix } from "@/modules/rfq/lib";
import { getRfq } from "@/modules/rfq/server/queries";

export const metadata: Metadata = { title: "견적요청 작성" };

/** ?from=<id> 이면 그 요청의 내용을 복사해 새로 만든다 */
export default async function Page({ searchParams }: PageProps<"/rfq/new">) {
  await requirePage("rfq.write");
  const db = getDb();
  const fromId = uuidOrEmpty(one((await searchParams).from));
  const [company, src] = await Promise.all([db.company.findFirst({ select: { name: true } }), fromId ? getRfq(db, fromId) : null]);
  const prefix = titlePrefix(company?.name ?? "");
  const initial: EditorRfq = src
    ? { title: src.title, customerId: src.customerId, dueDate: "", note: src.note, lines: src.lines.map((l) => ({ ...l, quantity: String(l.quantity) })) }
    : { title: prefix, customerId: "", dueDate: "", note: "", lines: [] };
  return (
    <>
      <PageHead crumb="영업 › 견적요청" title="견적요청 작성">{src ? `${src.rfqNo}의 내용을 복사했습니다. 고칠 곳을 고친 뒤 저장하세요.` : "제목 뒤에 제조사와 대표 항목을 쓰고 품목을 붙여 넣은 뒤 저장하세요. 요청 번호는 저장할 때 붙습니다."}</PageHead>
      <RfqEditor initial={initial} prefix={prefix} cancelHref="/rfq" />
    </>
  );
}
