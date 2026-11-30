import { expect, it, test } from "vitest";
import { cleanInput, explain, redact } from "../../scripts/setup-safety";

const ESC = String.fromCharCode(27);
test.each([["abc123", "abc123"], [`${ESC}[200~abc123${ESC}[201~`, "abc123"], [" abc123 ", "abc123"], ["a b!@#", "a b!@#"], ["", ""]])("붙여넣은 비밀번호 정리 #%#", (raw, want) => expect(cleanInput(raw)).toBe(want));
it("오류 문구에서 비밀번호와 접속 주소의 인증 정보를 지운다", () => {
  const out = redact("fail p@ss/1 and p%40ss%2F1 at postgresql://u:other@host/db", ["p@ss/1"]);
  for (const s of ["p@ss/1", "p%40ss%2F1", "other"]) expect(out).not.toContain(s);
  expect(out).toContain("host/db");
});
it("원인을 알려 준다", () => { expect(explain("28P01", "")).toContain("비밀번호"); expect(explain("", "ECIRCUITBREAKER")).toContain("10분"); expect(explain("X", "y")).toBe(""); });
