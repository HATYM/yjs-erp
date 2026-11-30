"use client";
import { Button } from "@/components/ui/button";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-start gap-3">
      <h1 className="text-[22px] font-bold">화면을 불러오지 못했습니다</h1>
      <p className="text-muted">잠시 후 다시 시도하세요. 계속되면 관리자에게 알려 주세요.</p>
      <Button onClick={reset}>다시 시도</Button>
    </div>
  );
}
