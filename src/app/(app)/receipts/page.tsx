import type { Metadata } from "next";
import { requirePage } from "@/lib/auth/session";
import { PaymentEntryPage } from "@/modules/ledger/components/payment-entry-page";

export const metadata: Metadata = { title: "수금 등록" };

export default async function Page({ searchParams }: PageProps<"/receipts">) {
  await requirePage("payment.write");
  return <PaymentEntryPage kind="SALES" params={await searchParams} />;
}
