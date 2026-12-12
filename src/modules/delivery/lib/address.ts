/**
 * 도로명주소 검색 API(business.juso.go.kr) 요청·응답 처리. 순수 함수.
 * API 는 특수문자·SQL 예약어가 들어간 검색어를 거부하므로 미리 지운다.
 */
/** road: 도로명주소 전체(참고항목 포함), base: 참고항목을 뺀 기본주소(roadAddrPart1) */
export type AddressHit = { road: string; base: string; jibun: string; zip: string; building: string };
export type AddressPage = { total: number; page: number; hits: AddressHit[] };

const RESERVED = /\b(OR|SELECT|INSERT|DELETE|UPDATE|CREATE|DROP|EXEC|UNION|FETCH|DECLARE|TRUNCATE)\b/gi;

export function cleanKeyword(raw: string) {
  return raw.replace(/[%=><[\]'"`;\\]/g, " ").replace(RESERVED, " ").replace(/\s+/g, " ").trim().slice(0, 80);
}

/** API 오류 코드별 안내(원인 + 해결) */
const ERRORS: Record<string, string> = {
  E0001: "주소 검색 승인키가 맞지 않습니다. 관리자가 Vercel 의 JUSO_KEY 값을 확인하세요.",
  E0005: "검색어를 입력하세요.",
  E0006: "주소를 더 자세히 입력하세요(예: 정자일로 95, 정자동 178-4).",
  E0008: "검색어는 한 글자만으로 검색할 수 없습니다. 두 글자 이상 입력하세요.",
  E0009: "검색어는 숫자만으로 검색할 수 없습니다. 도로명이나 동 이름을 함께 입력하세요.",
  E0010: "검색어가 너무 깁니다. 줄여서 입력하세요.",
  E0011: "검색어에 숫자가 너무 깁니다. 건물번호·번지만 입력하세요.",
  E0012: "특수문자가 들어간 검색어는 쓸 수 없습니다. 글자와 숫자만 입력하세요.",
  E0013: "검색어에 쓸 수 없는 단어가 있습니다. 도로명·건물번호로 입력하세요.",
  E0014: "주소 검색 승인키가 이 사이트 주소로 등록되지 않았습니다. 관리자가 business.juso.go.kr 에서 사이트 주소를 확인하세요.",
  E0015: "검색 결과가 너무 많습니다. 주소를 더 자세히 입력하세요.",
};

type Raw = { results?: { common?: { errorCode?: string; errorMessage?: string; totalCount?: string; currentPage?: string }; juso?: { roadAddr?: string; roadAddrPart1?: string; jibunAddr?: string; zipNo?: string; bdNm?: string }[] | null } };

export function parseJuso(body: Raw): { ok: true; data: AddressPage } | { ok: false; message: string } {
  const common = body.results?.common;
  if (!common) return { ok: false, message: "주소 검색 서버의 응답을 읽지 못했습니다. 잠시 후 다시 시도하세요." };
  if (common.errorCode && common.errorCode !== "0")
    return { ok: false, message: ERRORS[common.errorCode] ?? `주소 검색 오류(${common.errorCode}): ${common.errorMessage ?? ""} 잠시 후 다시 시도하세요.` };
  const hits = (body.results?.juso ?? []).map((j) => ({ road: j.roadAddr ?? "", base: (j.roadAddrPart1 || j.roadAddr) ?? "", jibun: j.jibunAddr ?? "", zip: j.zipNo ?? "", building: j.bdNm ?? "" })).filter((h) => h.road);
  return { ok: true, data: { total: Number(common.totalCount ?? 0) || 0, page: Number(common.currentPage ?? 1) || 1, hits } };
}

/** 저장 형식: (우편번호) 기본주소, 상세주소 (건물명). 빈 항목은 뺀다.
 *  예) (08377) 서울특별시 구로구 디지털로33길 28, 1001호 (우림이비지센터1차) */
export function fullAddress(hit: Pick<AddressHit, "zip" | "base" | "building">, detail: string) {
  const zip = hit.zip.trim(), building = hit.building.trim();
  const main = [hit.base.trim(), detail.trim()].filter(Boolean).join(", ");
  return [zip && `(${zip})`, main, building && `(${building})`].filter(Boolean).join(" ");
}
