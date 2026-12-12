import Image from "next/image";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { isConfigured } from "@/lib/config";
import { getCurrentUser } from "@/lib/auth/session";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "로그인" };

export default async function LoginPage() {
  if (await getCurrentUser()) redirect("/");
  return (
    <main className="grid min-h-screen place-items-center p-4">
      <div className="w-full max-w-[360px] rounded-lg border border-line bg-surface p-6">
        <div className="mb-5 flex flex-col items-start gap-2">
          <div className="rounded-md bg-white px-2 py-1.5"><Image src="/logo.png" alt="용진솔루션 YONGJIN SOLUTION" width={180} height={38} /></div>
          <div><h1 className="text-[15px] font-bold">용진솔루션</h1><p className="text-[11px] text-muted">통합 업무 시스템</p></div>
        </div>
        {isConfigured() ? <LoginForm /> : <p role="status">시스템을 준비하고 있습니다. 데이터베이스 설정이 끝나면 로그인할 수 있습니다.</p>}
        <p className="mt-4 text-xs text-muted">계정이 없거나 비밀번호를 잊었다면 관리자에게 문의하세요.</p>
      </div>
    </main>
  );
}
