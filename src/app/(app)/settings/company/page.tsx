import type { Metadata } from "next";
import { PageHead, Panel } from "@/components/ui/panel";
import { requirePage } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { formatBizNo } from "@/modules/partners";
import { CompanyForm } from "@/modules/settings/components/company-form";

export const metadata: Metadata = { title: "자사 정보" };

export default async function Page() {
  await requirePage("settings.manage");
  const c = await getDb().company.findFirstOrThrow();
  return (
    <>
      <PageHead crumb="설정" title="자사 정보" />
      <Panel title="회사와 부가세"><CompanyForm company={{ name: c.name, bizNo: c.bizNo ? formatBizNo(c.bizNo) : "", ceo: c.ceo ?? "", vatRounding: c.vatRounding }} /></Panel>
    </>
  );
}
