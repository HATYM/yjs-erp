"use client";
import { Check, Copy, Eye, EyeOff } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { deleteCredentialAction, revealCredentialAction } from "../server/actions";
import type { CredentialRow } from "../server/services";

const SHOW_SECONDS = 30;
const td = "border-b border-line px-2.5 py-2 align-middle";

function Secret({ id }: { id: string }) {
  const [value, setValue] = useState<string | null>(null);
  const [left, setLeft] = useState(0);
  const [copied, setCopied] = useState(false);
  const reveal = useAction(revealCredentialAction, (v) => { setValue(v); setLeft(SHOW_SECONDS); });
  // 일정 시간이 지나면 화면에서 다시 가린다.
  useEffect(() => {
    if (!value) return;
    const t = setInterval(() => setLeft((s) => { if (s <= 1) { setValue(null); setCopied(false); return 0; } return s - 1; }), 1000);
    return () => clearInterval(t);
  }, [value]);
  async function copy() {
    const v = value ?? (await revealCredentialAction({ id }).then((r) => (r.ok ? r.data : null)).catch(() => null));
    if (!v) return;
    await navigator.clipboard.writeText(v);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }
  return (
    <div className="flex items-center gap-1.5 whitespace-nowrap">
      <span className="num min-w-[88px]" data-testid="secret">{value ?? "••••••••"}</span>
      {value
        ? <Button size="sm" aria-label="가리기" onClick={() => { setValue(null); setLeft(0); }}><EyeOff size={13} aria-hidden />가리기 {left}초</Button>
        : <Button size="sm" aria-label="비밀번호 보기" disabled={reveal.busy} onClick={() => void reveal.run({ id })}><Eye size={13} aria-hidden />보기</Button>}
      <Button size="sm" aria-label="비밀번호 복사" onClick={() => void copy()}>{copied ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}{copied ? "복사됨" : "복사"}</Button>
      {reveal.error && <p role="alert" className="text-[12.5px] whitespace-normal text-danger">{reveal.error.message}</p>}
    </div>
  );
}

function Remove({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [armed, setArmed] = useState(false);
  const { busy, error, run } = useAction(deleteCredentialAction, () => router.refresh());
  return (
    <>
      {armed
        ? <><Button size="sm" variant="danger" disabled={busy} aria-label={`${name} 삭제 확정`} onClick={() => void run({ id })}>삭제 확정</Button><Button size="sm" onClick={() => setArmed(false)}>그만두기</Button></>
        : <Button size="sm" variant="danger" aria-label={`${name} 삭제`} onClick={() => setArmed(true)}>삭제</Button>}
      {error && <p role="alert" className="w-full text-[12.5px] text-danger">{error.message}</p>}
    </>
  );
}

/** editBase: 수정 링크의 앞부분(검색 조건 포함). 서버에서 함수를 넘길 수 없어 문자열로 받는다 */
export function VaultTable({ rows, editBase }: { rows: CredentialRow[]; editBase: string }) {
  const editHref = (id: string) => `${editBase}${editBase.includes("?") ? "&" : "?"}edit=${id}`;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px]" data-testid="vault">
        <thead><tr>{["사이트명", "사이트 주소", "아이디", "비밀번호", "일자", "비고1", "비고2", ""].map((h, i) => <th key={i} className="border-b border-line bg-sunk px-2.5 py-2 text-left text-[11.5px] font-medium whitespace-nowrap text-muted">{h}</th>)}</tr></thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={8} className="p-7 text-center text-muted">등록된 사이트가 없습니다.</td></tr>}
          {rows.map((r) => (
            <tr key={r.id} className="hover:bg-sunk">
              <td className={cn(td, "font-medium whitespace-nowrap")}>{r.siteName}</td>
              <td className={td}>{r.url ? <a className="block max-w-[200px] truncate text-ar hover:underline" title={r.url} href={r.url} target="_blank" rel="noopener noreferrer">{r.url}</a> : <span className="text-muted">-</span>}</td>
              <td className={cn(td, "num")}>{r.username || <span className="text-muted">-</span>}</td>
              <td className={td}><Secret key={`${r.id}-${r.version}`} id={r.id} /></td>
              <td className={cn(td, "num whitespace-nowrap")}>{r.recordDate}</td>
              <td className={cn(td, "min-w-[80px]")}>{r.note1}</td>
              <td className={cn(td, "min-w-[80px]")}>{r.note2}</td>
              <td className={cn(td, "whitespace-nowrap")}><div className="flex gap-1.5">
                <Button asChild size="sm"><Link scroll={false} aria-label={`${r.siteName} 수정`} href={editHref(r.id)}>수정</Link></Button>
                <Remove id={r.id} name={r.siteName} />
              </div></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
