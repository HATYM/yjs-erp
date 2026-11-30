import { formatWon } from "@/lib/money";
import { cn } from "@/lib/utils";

export const Money = ({ value, className }: { value: bigint; className?: string }) => <span className={cn("num", className)}>{formatWon(value)}</span>;
