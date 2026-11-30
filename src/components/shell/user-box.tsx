"use client";
import { KeyRound, LogOut, SunMoon } from "lucide-react";
import { useTheme } from "next-themes";
import Link from "next/link";
import { useState } from "react";
import { hardNavigate } from "@/lib/hard-navigate";

const item = "flex items-center gap-2 rounded-sm px-1.5 py-1 hover:bg-white/10 whitespace-nowrap";

export function UserBox({ name, role }: { name: string; role: string }) {
  const { resolvedTheme, setTheme } = useTheme();
  const [error, setError] = useState(false);
  async function signOut() {
    const res = await fetch("/api/auth/sign-out", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).catch(() => null);
    // 전체 이동으로 화면 캐시까지 비운다.
    if (res?.ok) hardNavigate("/login");
    else setError(true);
  }
  return (
    <div className="mt-auto flex flex-col gap-0.5 text-xs max-[900px]:mt-0 max-[900px]:flex-row max-[900px]:items-center">
      <div className="px-1.5 pb-1 whitespace-nowrap max-[900px]:hidden"><b className="text-[13px]">{name}</b> <span className="opacity-75">{role}</span></div>
      <button type="button" className={item} onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}><SunMoon size={14} aria-hidden />밝기 전환</button>
      <Link href="/account/password" className={item}><KeyRound size={14} aria-hidden />비밀번호 변경</Link>
      <button type="button" className={item} onClick={signOut}><LogOut size={14} aria-hidden />로그아웃</button>
      {error && <p role="alert" className="px-1.5">로그아웃하지 못했습니다. 연결을 확인하고 다시 누르세요.</p>}
    </div>
  );
}
