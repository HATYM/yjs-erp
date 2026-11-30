/** 하이픈·공백을 뺀 숫자 10자리. 형식이 틀리면 null */
export function normalizeBizNo(input: string): string | null {
  const digits = input.replace(/[\s-]/g, "");
  return /^\d{10}$/.test(digits) ? digits : null;
}
export const formatBizNo = (d: string): string => (/^\d{10}$/.test(d) ? `${d.slice(0, 3)}-${d.slice(3, 5)}-${d.slice(5)}` : d);

/** 국세청 사업자등록번호 검증번호. 불일치는 경고로만 쓴다 */
export function hasValidCheckDigit(digits: string): boolean {
  if (!/^\d{10}$/.test(digits)) return false;
  const n = [...digits].map(Number);
  const sum = [1, 3, 7, 1, 3, 7, 1, 3, 5].reduce((s, w, i) => s + w * n[i]!, 0) + Math.floor((n[8]! * 5) / 10);
  return (10 - (sum % 10)) % 10 === n[9];
}
