import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { PageHead, Panel } from "@/components/ui/panel";
import { requirePage } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { one, uuidOrEmpty } from "@/modules/ledger/lib";
import { CONTACT_PAGE_SIZES } from "@/modules/delivery/lib";
import { ContactForm, ContactTable, SenderList } from "@/modules/delivery/components/contacts-admin";
import { UploadBox } from "@/modules/delivery/components/products-admin";
import { DeliveryTabs } from "@/modules/delivery/components/tabs";
import { listContacts, listSenders } from "@/modules/delivery/server/queries";

export const metadata: Metadata = { title: "거래처 관리" };
const stamp = (d: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", dateStyle: "short" }).format(d);

export default async function Page({ searchParams }: PageProps<"/delivery/contacts">) {
  const user = await requirePage("contact.manage");
  const p = await searchParams;
  const q = one(p.q).trim().slice(0, 200);
  const sizeRaw = Number(one(p.size));
  const size = (CONTACT_PAGE_SIZES as readonly number[]).includes(sizeRaw) ? sizeRaw : 50;
  const db = getDb();
  const [list, senders] = await Promise.all([listContacts(db, q, size, Math.max(1, Math.trunc(Number(one(p.page))) || 1)), listSenders(db)]);
  const href = (patch: Record<string, string | number>) => {
    const s = new URLSearchParams({ ...(q && { q }), ...(size !== 50 && { size: String(size) }), ...(list.page > 1 && { page: String(list.page) }), ...Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, String(v)])) });
    if (s.get("page") === "1") s.delete("page");
    return s.size ? `/delivery/contacts?${s}` : "/delivery/contacts";
  };
  const editId = uuidOrEmpty(p.edit);
  const editing = editId ? await db.deliveryContact.findUnique({ where: { id: editId } }) : null;
  // ?copy=ID: 그 거래처 값을 채운 새 등록 화면
  const copyId = editing ? "" : uuidOrEmpty(p.copy);
  const copying = copyId ? await db.deliveryContact.findUnique({ where: { id: copyId } }) : null;
  const canDelete = can(user.role, "delivery.delete");
  return (
    <>
      <PageHead sticky crumb="영업 › 납품확인서" title="거래처 관리" action={<DeliveryTabs active="contacts" canWrite canManage={can(user.role, "product.manage")} />}>
        납품확인서의 받는 곳·보내는 곳에서 불러오는 거래처입니다. 전체 {list.total.toLocaleString("ko-KR")}개 · 검색 결과 {list.count.toLocaleString("ko-KR")}개. 삭제는 관리자만 할 수 있습니다.
      </PageHead>
      <Panel title="보내는 담당자 (작성 화면 콤보박스)">
        <SenderList rows={senders} editId={uuidOrEmpty(p.sender)} base={href({})} canDelete={canDelete} />
      </Panel>
      <Panel title="엑셀로 등록"><UploadBox kind="contacts" /></Panel>
      <Panel title={editing ? "거래처 수정" : copying ? "거래처 등록 (복사)" : "거래처 등록"}>
        <ContactForm key={editing?.id ?? (copying ? `copy-${copying.id}` : "new")} item={editing && { ...editing, updated: "" }}
          from={copying && { ...copying, updated: "" }} cancelHref={href({})} />
      </Panel>
      <Panel title="거래처 리스트" action={
        <div className="flex items-center gap-1.5 text-xs">
          {list.page > 1 && <><Link className="text-ar" href={href({ page: 1 })}>처음</Link><Link className="text-ar" href={href({ page: list.page - 1 })}>이전</Link></>}
          <span className="num">{list.page} / {list.pages}</span>
          {list.page < list.pages && <><Link className="text-ar" href={href({ page: list.page + 1 })}>다음</Link><Link className="text-ar" href={href({ page: list.pages })}>마지막</Link></>}
        </div>}>
        <Form action="/delivery/contacts" className="flex flex-wrap items-center gap-2 px-[18px] py-3">
          <input name="q" aria-label="거래처 검색" defaultValue={q} placeholder="회사명, 담당자, 주소, 연락처 검색" className="w-[280px] rounded-sm border border-line bg-surface px-2.5 py-1.5 text-[13px]" />
          <select name="size" aria-label="페이지당 건수" defaultValue={String(size)} className="rounded-sm border border-line bg-surface px-2 py-1.5 text-[13px]">{CONTACT_PAGE_SIZES.map((n) => <option key={n}>{n}</option>)}</select>
          <Button type="submit" size="sm">검색</Button>
          <Button asChild size="sm"><Link href="/delivery/contacts">초기화</Link></Button>
        </Form>
        <ContactTable rows={list.rows.map(({ updatedAt, ...r }) => ({ ...r, updated: stamp(updatedAt) }))} editBase={href({})} canDelete={canDelete} />
      </Panel>
    </>
  );
}
