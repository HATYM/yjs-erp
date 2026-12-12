import { BusinessError } from "@/lib/errors";
import { cleanKeyword, parseJuso } from "../lib/address";

const API = "https://business.juso.go.kr/addrlink/addrLinkApi.do";

/** 도로명주소 검색. 승인키(JUSO_KEY)는 서버에만 두고 브라우저로 보내지 않는다. 권한은 actions.ts 에서 검사 */
export async function searchAddress(keyword: string, page: number, rawKey = process.env.JUSO_KEY) {
  // Vercel 에 붙여 넣을 때 따라 들어간 공백·줄바꿈·따옴표는 지운다
  const key = rawKey?.trim().replace(/^["']|["']$/g, "").trim();
  if (!key) throw new BusinessError("NOT_CONFIGURED", "주소 검색이 아직 설정되지 않았습니다. 관리자가 business.juso.go.kr 승인키를 Vercel 환경변수 JUSO_KEY 에 넣어야 합니다. 그 전에는 주소를 직접 입력하세요.");
  const q = cleanKeyword(keyword);
  if (q.length < 2) throw new BusinessError("INVALID", "검색어를 두 글자 이상 입력하세요(예: 정자일로 95).", "q");
  const params = new URLSearchParams({ confmKey: key, currentPage: String(page), countPerPage: "10", keyword: q, resultType: "json" });
  let body: unknown;
  try {
    const res = await fetch(API, { method: "POST", body: params, signal: AbortSignal.timeout(8_000), cache: "no-store" });
    if (!res.ok) throw new Error(String(res.status));
    body = await res.json();
  } catch {
    throw new BusinessError("UPSTREAM", "주소 검색 서버에 연결하지 못했습니다. 잠시 후 다시 시도하거나 주소를 직접 입력하세요.");
  }
  const r = parseJuso(body as Parameters<typeof parseJuso>[0]);
  if (!r.ok) throw new BusinessError("UPSTREAM", r.message, "q");
  return r.data;
}
