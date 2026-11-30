"use client";
import { useState } from "react";
import type { ActionResult } from "./action-core";

const NETWORK = { ok: false, code: "NETWORK", message: "서버에 연결하지 못했습니다. 연결을 확인하고 다시 누르세요." } as const;

/** Server Action 실행 상태. 성공하면 onDone 을 부르고, 실패하면 입력을 그대로 둔 채 오류를 보여 준다 */
export function useAction<T>(action: (raw: unknown) => Promise<ActionResult<T>>, onDone: (data: T) => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; fields: Record<string, string> } | null>(null);
  async function run(raw: unknown) {
    if (busy) return;
    setBusy(true);
    setError(null);
    const r = await action(raw).catch((): ActionResult<T> => NETWORK);
    setBusy(false);
    if (r.ok) onDone(r.data);
    else setError({ message: r.message, fields: r.fields ?? {} });
  }
  return { busy, error, fields: error?.fields ?? {}, run };
}
