import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { PageHead } from "@/components/ui/panel";
import { requirePage } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { VendorsAdmin } from "@/modules/rfq/components/vendors-admin";
import { listVendors } from "@/modules/rfq/server/queries";

export const metadata: Metadata = { title: "견적 업체 목록" };

export default async function Page() {
  await requirePage("rfq.write");
  const vendors = (await listVendors(getDb(), { activeOnly: false })).map(({ _count, ...v }) => ({ ...v, sendCount: _count.sends }));
  return (
    <>
      <PageHead crumb="영업 › 견적요청" title="견적 업체 목록" action={<Button asChild><Link href="/rfq">견적요청 목록</Link></Button>}>
        견적요청 메일을 받을 업체입니다. 국내 업체는 국내 재고를 운영하는 업체, 해외 업체는 해외에서 소싱하는 국내 업체입니다. 거래처 관리(장부)와는 따로 관리합니다.
      </PageHead>
      <VendorsAdmin vendors={vendors} />
    </>
  );
}
