import type { Metadata } from "next";
import { PageHead, Panel } from "@/components/ui/panel";
import { requirePage } from "@/lib/auth/session";
import { PasswordForm } from "@/modules/settings/components/password-form";

export const metadata: Metadata = { title: "비밀번호 변경" };

export default async function Page() {
  const user = await requirePage("account.self");
  return (
    <>
      <PageHead title="비밀번호 변경">{user.mustChangePassword ? "처음 로그인했거나 비밀번호가 초기화되었습니다. 새 비밀번호를 정해야 업무 화면을 쓸 수 있습니다." : "변경하면 다른 기기의 로그인이 모두 해제됩니다."}</PageHead>
      <Panel title="새 비밀번호"><PasswordForm /></Panel>
    </>
  );
}
