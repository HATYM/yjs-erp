import type { Metadata } from "next";
import { requirePage } from "@/lib/auth/session";
import { BookPage } from "@/modules/ledger/components/book-page";

export const metadata: Metadata = { title: "미지급금" };

export default async function Page({ searchParams }: PageProps<"/ap">) {
  const user = await requirePage("ledger.read");
  return <BookPage kind="PURCHASE" user={user} params={await searchParams} />;
}
