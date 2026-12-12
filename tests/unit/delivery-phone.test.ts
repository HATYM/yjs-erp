import { describe, expect, it } from "vitest";
import { formatPhone, PHONE_RE } from "@/modules/delivery/lib";
import { contactSchema } from "@/modules/delivery/schema";

describe("거래처 연락처", () => {
  it("숫자만 입력해도 하이픈을 붙인다(입력 중에도)", () => {
    expect(["010", "010-", "0101", "0101234", "01012345", "01012345678", "010-1234-56789"].map(formatPhone))
      .toEqual(["010", "010", "010-1", "010-1234", "010-1234-5", "010-1234-5678", "010-1234-5678"]);
    expect(formatPhone("0212345678")).toBe("02-1234-5678");
    expect(formatPhone("021234567")).toBe("02-123-4567");
    expect(formatPhone("0311234567")).toBe("031-123-4567");
    expect(PHONE_RE.test("010-1234-5678") && !PHONE_RE.test("010-") && !PHONE_RE.test("010-12")).toBe(true);
  });

  it("다섯 칸 모두 필수, 연락처는 010-1234-5678 꼴로 저장", () => {
    const ok = contactSchema.parse({ company: "가람", address: "부산", name: "홍", title: "주임", phone: "01012345678" });
    expect(ok.phone).toBe("010-1234-5678");
    const bad = contactSchema.safeParse({ company: "가람", address: "", name: "", title: "", phone: "010-" });
    expect(bad.success ? [] : bad.error.issues.map((i) => i.path[0])).toEqual(["address", "name", "title", "phone"]);
  });
});
