import { PageHead } from "@/components/ui/panel";
import { requirePage } from "@/lib/auth/session";

export default async function Page() {
  await requirePage("account.self");
  return <PageHead title="권한이 없습니다">이 화면을 볼 권한이 없습니다. 필요하면 관리자에게 권한을 요청하세요.</PageHead>;
}
