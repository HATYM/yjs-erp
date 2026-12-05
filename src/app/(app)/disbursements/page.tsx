import type { Metadata } from "next";
import { requirePage } from "@/lib/auth/session";
import { PaymentEntryPage } from "@/modules/ledger/components/payment-entry-page";

export const metadata: Metadata = { title: "지급 등록" };

export default async function Page({ searchParams }: PageProps<"/disbursements">) {
  await requirePage("payment.write");
  return <PaymentEntryPage kind="PURCHASE" params={await searchParams} />;
}
