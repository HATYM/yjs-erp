import { useId } from "react";
import { cn } from "@/lib/utils";

/** 라벨 + 입력 + 오류 문구 */
export function Field({ label, error, className, ...props }: React.ComponentProps<"input"> & { label: string; error?: string }) {
  const id = useId();
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <label htmlFor={id} className="text-xs font-medium text-muted">{label}</label>
      <input id={id} aria-invalid={!!error} aria-describedby={error ? `${id}-e` : undefined}
        className="w-full rounded-sm border border-line bg-surface px-2.5 py-1.5 text-[13.5px] text-ink aria-invalid:border-danger" {...props} />
      {error && <p id={`${id}-e`} className="text-[12.5px] text-danger">{error}</p>}
    </div>
  );
}
