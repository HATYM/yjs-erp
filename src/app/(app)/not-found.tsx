import Link from "next/link";
import { Button } from "@/components/ui/button";
import { PageHead } from "@/components/ui/panel";

export default function NotFound() {
  return <PageHead title="찾을 수 없습니다" action={<Button asChild><Link href="/">홈으로</Link></Button>}>주소가 잘못되었거나 없는 자료입니다. 목록에서 다시 선택하세요.</PageHead>;
}
