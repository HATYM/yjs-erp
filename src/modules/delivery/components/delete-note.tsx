"use client";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useAction } from "@/lib/use-action";
import { deleteNoteAction } from "../server/actions";

export function DeleteNote({ id, label }: { id: string; label: string }) {
  const router = useRouter();
  const { busy, error, run } = useAction(deleteNoteAction, () => router.refresh());
  return (
    <>
      <Button size="sm" variant="danger" disabled={busy} aria-label={`${label} 삭제`}
        onClick={() => { if (confirm(`납품 이력을 삭제하시겠습니까?\n${label}\n삭제한 내용은 감사 로그에 남습니다.`)) void run({ id }); }}>삭제</Button>
      {error && <span role="alert" className="text-[12px] whitespace-normal text-danger">{error.message}</span>}
    </>
  );
}
