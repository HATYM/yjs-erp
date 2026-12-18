export const ENTITIES = { Document: "전표", Payment: "수금·지급", Partner: "거래처", User: "사용자", Company: "자사 정보", Report: "엑셀", SiteCredential: "사이트 비밀번호", Rfq: "견적요청", RfqVendor: "견적 업체" } as const;
export const ACTIONS = { CREATE: "등록", UPDATE: "수정", DELETE: "삭제", CANCEL: "취소", CHANGE_PASSWORD: "비밀번호 변경", RESET_PASSWORD: "비밀번호 초기화", EXPORT: "엑셀 다운로드", REVEAL: "비밀번호 보기", SEND: "메일 발송" } as const;

const FIELD: Record<string, string> = {
  docNo: "전표번호", kind: "구분", partnerId: "거래처", docDate: "전표일", dueDate: "만기", taxType: "과세 구분", supplyAmount: "공급가", vatAmount: "부가세", totalAmount: "합계",
  memo: "메모", lines: "품목", deletedAt: "삭제 일시", payDate: "결제일", amount: "금액", method: "방법", allocations: "전표 배분", canceledAt: "취소 일시", cancelReason: "취소 사유", canceledBy: "취소한 사람",
  siteName: "사이트명", url: "사이트 주소", username: "아이디", recordDate: "일자", note1: "비고1", note2: "비고2", passwordChanged: "비밀번호 변경",
  name: "이름·상호", bizNo: "사업자번호", ceo: "대표자", contact: "담당자", phone: "연락처", email: "이메일", address: "주소", isSales: "매출처", isPurchase: "매입처",
  termDays: "결제조건(일)", isActive: "사용 중", role: "권한", mustChangePassword: "비밀번호 변경 필요", vatRounding: "부가세 처리", rows: "행 수", query: "조건",
};
const HIDDEN = new Set(["id", "version", "createdAt", "updatedAt", "createdBy", "companyId", "idempotencyKey", "documentId", "paymentId", "image", "emailVerified", "passwordEnc", "updatedBy"]);
const MONEY = new Set(["supplyAmount", "vatAmount", "totalAmount", "amount"]);

export type Change = { field: string; before: string; after: string };
type Json = Record<string, unknown>;

function show(field: string, v: unknown): string {
  if (v === null || v === undefined || v === "") return "-";
  if (typeof v === "boolean") return v ? "예" : "아니요";
  if (MONEY.has(field) && /^\d+$/.test(String(v))) return `${BigInt(String(v)).toLocaleString("ko-KR")}원`;
  if (/Date$/.test(field)) return String(v).slice(0, 10);
  if (field === "lines" && Array.isArray(v))
    return v.map((l: Json) => `${l.itemName} ${l.quantity} × ${show("amount", l.unitPrice)}`).join(" / ");
  if (field === "allocations" && Array.isArray(v)) return v.map((a: Json) => show("amount", a.amount)).join(" / ");
  return typeof v === "object" ? JSON.stringify(v) : String(v);
}

/** 바뀐 항목만. 등록처럼 이전 값이 없으면 채워진 항목을 모두 보여 준다 */
export function diff(before: unknown, after: unknown): Change[] {
  const obj = (v: unknown): Json => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});
  const [b, a] = [obj(before), obj(after)];
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])].filter((k) => !HIDDEN.has(k));
  // 관계(lines 등)는 한쪽에만 실려 있으면 바뀐 것으로 보지 않는다
  const both = Object.keys(b).length > 0 && Object.keys(a).length > 0;
  return keys
    .filter((k) => !(both && (k === "lines" || k === "allocations") && !(k in b && k in a)))
    .map((k) => ({ field: FIELD[k] ?? k, before: show(k, b[k]), after: show(k, a[k]) }))
    .filter((c) => c.before !== c.after);
}
