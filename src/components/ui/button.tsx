import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import { cn } from "@/lib/utils";

const variants = cva("inline-flex items-center justify-center gap-1.5 rounded-md border font-medium disabled:opacity-50", {
  variants: {
    variant: {
      default: "border-line bg-surface text-ink hover:bg-sunk",
      primary: "border-brand bg-brand text-on-brand",
      ar: "border-ar bg-ar text-on-brand",
      ap: "border-ap bg-ap text-on-brand",
      danger: "border-danger bg-surface text-danger",
    },
    size: { default: "px-3.5 py-2", sm: "px-2.5 py-1 text-[12.5px]" },
  },
  defaultVariants: { variant: "default", size: "default" },
});

export function Button({ className, variant, size, asChild, type, ...props }: React.ComponentProps<"button"> & VariantProps<typeof variants> & { asChild?: boolean }) {
  const classes = cn(variants({ variant, size }), className);
  return asChild ? <Slot.Root className={classes} {...props} /> : <button type={type ?? "button"} className={classes} {...props} />;
}
