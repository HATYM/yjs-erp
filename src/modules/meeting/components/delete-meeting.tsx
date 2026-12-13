"use client";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useAction } from "@/lib/use-action";
import { deleteMeetingAction } from "../server/actions";

/** 삭제(soft delete). done 이 있으면 지운 뒤 그 주소로 간다(상세 화면), 없으면 목록을 새로 고친다 */
export function DeleteMeeting({ id, label, done }: { id: string; label: string; done?: string }) {
  const router = useRouter();
  const { busy, error, run } = useAction(deleteMeetingAction, () => (done ? router.push(done) : router.refresh()));
  return (
    <>
      <Button size="sm" variant="danger" disabled={busy} aria-label={`${label} 삭제`}
        onClick={() => { if (confirm(`회의록을 삭제하시겠습니까?\n${label}\n삭제한 내용은 감사 로그에 남습니다.`)) void run({ id }); }}>삭제</Button>
      {error && <span role="alert" className="text-[12px] whitespace-normal text-danger">{error.message}</span>}
    </>
  );
}
