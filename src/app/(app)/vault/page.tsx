import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { DetailPanel } from "@/components/detail-panel";
import { Button } from "@/components/ui/button";
import { PageHead, Panel } from "@/components/ui/panel";
import { requirePage } from "@/lib/auth/session";
import { fromDbDate, todayKst } from "@/lib/clock";
import { getDb } from "@/lib/db";
import { one, uuidOrEmpty } from "@/modules/ledger/lib";
import { VaultForm } from "@/modules/vault/components/vault-form";
import { VaultTable } from "@/modules/vault/components/vault-table";
import { listCredentials, vaultKey } from "@/modules/vault/server/services";

export const metadata: Metadata = { title: "사이트 비밀번호" };

export default async function Page({ searchParams }: PageProps<"/vault">) {
  await requirePage("vault.manage");
  const p = await searchParams;
  const q = one(p.q).trim().slice(0, 100);
  const base = q ? `/vault?q=${encodeURIComponent(q)}` : "/vault";
  const join = (extra: string) => `${base}${base.includes("?") ? "&" : "?"}${extra}`;
  const db = getDb();
  const editId = uuidOrEmpty(p.edit);
  const [rows, editing] = await Promise.all([
    listCredentials(db, q),
    editId ? db.siteCredential.findFirst({ where: { id: editId, deletedAt: null } }) : null,
  ]);
  const hasKey = vaultKey() !== null;
  return (
    <>
      <PageHead sticky crumb="관리" title="사이트 비밀번호" action={hasKey && <Button asChild variant="primary"><Link scroll={false} href={join("form=new")}>+ 사이트 등록</Link></Button>}>
        관리자와 경리만 볼 수 있습니다. 비밀번호는 암호화해 저장하고, 볼 때마다 감사 로그에 남습니다.
      </PageHead>
      {!hasKey && <p role="alert" className="rounded-lg border border-danger bg-danger-tint px-[18px] py-3 text-danger">암호화 키(VAULT_KEY)가 설정되지 않았습니다. 설정 전에는 등록하거나 볼 수 없습니다.</p>}
      <Panel title="사이트 목록" action={<span className="text-xs text-muted">{rows.length}곳</span>}>
        <Form key={q} action="/vault" scroll={false} className="flex flex-wrap items-center gap-2 px-[18px] py-3">
          <input name="q" aria-label="검색" placeholder="사이트명·주소·아이디·비고 검색" defaultValue={q} className="w-[260px] rounded-sm border border-line bg-surface px-2.5 py-1.5 text-[13px]" />
          <Button type="submit" size="sm">조회</Button>
          {q && <Button asChild size="sm"><Link scroll={false} href="/vault">조건 지우기</Link></Button>}
        </Form>
        <VaultTable rows={rows} editBase={base} />
      </Panel>
      {hasKey && one(p.form) === "new" && <DetailPanel key="new" crumb="사이트 비밀번호" title="사이트 등록" closeHref={base} keepOpen><VaultForm today={todayKst()} closeHref={base} /></DetailPanel>}
      {hasKey && editing && (
        <DetailPanel key={editing.id} crumb="사이트 비밀번호" title={`${editing.siteName} 수정`} closeHref={base} keepOpen>
          <VaultForm today={todayKst()} closeHref={base} item={{ id: editing.id, version: editing.version, siteName: editing.siteName, url: editing.url, username: editing.username, recordDate: fromDbDate(editing.recordDate), note1: editing.note1, note2: editing.note2 }} />
        </DetailPanel>
      )}
    </>
  );
}
