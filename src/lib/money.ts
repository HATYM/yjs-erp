export const MAX_AMOUNT = 999_999_999_999_999n;

const formatter = new Intl.NumberFormat("ko-KR");
export const formatWon = (amount: bigint): string => formatter.format(amount);

/** "1,000" 같은 입력을 원 단위 정수로. 소수·문자가 있으면 null */
export function parseWon(input: string): bigint | null {
  const text = input.trim();
  if (!/^-?(\d+|\d{1,3}(,\d{3})+)$/.test(text)) return null;
  return BigInt(text.replaceAll(",", ""));
}
