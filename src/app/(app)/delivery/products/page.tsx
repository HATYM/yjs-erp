import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { PageHead, Panel } from "@/components/ui/panel";
import { requirePage } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { one, uuidOrEmpty } from "@/modules/ledger/lib";
import { PRODUCT_PAGE_SIZES } from "@/modules/delivery/lib";
import { ProductForm, ProductTable, UploadBox } from "@/modules/delivery/components/products-admin";
import { DeliveryTabs } from "@/modules/delivery/components/tabs";
import { listProducts } from "@/modules/delivery/server/queries";

export const metadata: Metadata = { title: "품목 관리" };
const stamp = (d: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", dateStyle: "short", timeStyle: "short" }).format(d);

export default async function Page({ searchParams }: PageProps<"/delivery/products">) {
  await requirePage("product.manage");
  const p = await searchParams;
  const q = one(p.q).trim().slice(0, 200);
  const sizeRaw = Number(one(p.size));
  const size = (PRODUCT_PAGE_SIZES as readonly number[]).includes(sizeRaw) ? sizeRaw : 50;
  const db = getDb();
  const list = await listProducts(db, q, size, Math.max(1, Math.trunc(Number(one(p.page))) || 1));
  const href = (patch: Record<string, string | number>) => {
    const s = new URLSearchParams({ ...(q && { q }), ...(size !== 50 && { size: String(size) }), ...(list.page > 1 && { page: String(list.page) }), ...Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, String(v)])) });
    if (s.get("page") === "1") s.delete("page");
    return s.size ? `/delivery/products?${s}` : "/delivery/products";
  };
  const editId = uuidOrEmpty(p.edit);
  const editing = editId ? await db.product.findUnique({ where: { id: editId } }) : null;
  return (
    <>
      <PageHead sticky crumb="영업 › 납품확인서" title="품목 관리" action={<DeliveryTabs active="products" canWrite canManage />}>
        전체 {list.total.toLocaleString("ko-KR")}개 · 자동 등록 {list.auto.toLocaleString("ko-KR")}개 · 검색 결과 {list.count.toLocaleString("ko-KR")}개. 관리자만 볼 수 있습니다.
      </PageHead>
      <Panel title="엑셀로 등록"><UploadBox kind="products" /></Panel>
      <Panel title={editing ? "품목 수정" : "품목 등록"}>
        <ProductForm item={editing && { id: editing.id, pn: editing.pn, description: editing.description }} cancelHref={href({})} />
      </Panel>
      <Panel title="품목 리스트" action={
        <div className="flex items-center gap-1.5 text-xs">
          {list.page > 1 && <><Link className="text-ar" href={href({ page: 1 })}>처음</Link><Link className="text-ar" href={href({ page: list.page - 1 })}>이전</Link></>}
          <span className="num">{list.page} / {list.pages}</span>
          {list.page < list.pages && <><Link className="text-ar" href={href({ page: list.page + 1 })}>다음</Link><Link className="text-ar" href={href({ page: list.pages })}>마지막</Link></>}
        </div>}>
        <Form action="/delivery/products" className="flex flex-wrap items-center gap-2 px-[18px] py-3">
          <input name="q" aria-label="품목 검색" defaultValue={q} placeholder="P/N 또는 Description 검색" className="w-[260px] rounded-sm border border-line bg-surface px-2.5 py-1.5 text-[13px]" />
          <select name="size" aria-label="페이지당 건수" defaultValue={String(size)} className="rounded-sm border border-line bg-surface px-2 py-1.5 text-[13px]">{PRODUCT_PAGE_SIZES.map((n) => <option key={n}>{n}</option>)}</select>
          <Button type="submit" size="sm">검색</Button>
          <Button asChild size="sm"><Link href="/delivery/products">초기화</Link></Button>
        </Form>
        <ProductTable rows={list.rows.map((r) => ({ id: r.id, pn: r.pn, description: r.description, source: r.source, created: stamp(r.createdAt), updated: stamp(r.updatedAt) }))}
          editBase={href({})} />
      </Panel>
    </>
  );
}
