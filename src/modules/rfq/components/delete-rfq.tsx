"use client";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useAction } from "@/lib/use-action";
import { deleteRfqAction } from "../server/actions";

/** 삭제(soft delete). done 이 있으면 지운 뒤 그 주소로 간다 */
export function DeleteRfq({ id, label, done }: { id: string; label: string; done?: string }) {
  const router = useRouter();
  const { busy, error, run } = useAction(deleteRfqAction, () => (done ? router.push(done) : router.refresh()));
  return (
    <>
      <Button size="sm" variant="danger" disabled={busy} aria-label={`${label} 삭제`}
        onClick={() => { if (confirm(`견적요청을 삭제하시겠습니까?\n${label}\n발송 기록과 함께 감사 로그에 남습니다.`)) void run({ id }); }}>삭제</Button>
      {error && <span role="alert" className="text-[12px] whitespace-normal text-danger">{error.message}</span>}
    </>
  );
}
