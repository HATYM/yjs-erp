import { expect, it, test } from "vitest";
import { remoteCa } from "@/lib/db";
import { diff } from "@/modules/audit/lib";

it("감사 로그: 바뀐 항목만, 금액과 품목을 읽기 좋게", () => {
  const line = (n: string, q: number, p: string) => ({ id: "x", itemName: n, quantity: q, unitPrice: p });
  expect(diff({ id: "1", version: 1, totalAmount: "1100", memo: "a", lines: [line("가", 1, "1000")] }, { id: "1", version: 2, totalAmount: "2200", memo: "a", lines: [line("나", 2, "1000")] }))
    .toEqual([{ field: "합계", before: "1,100원", after: "2,200원" }, { field: "품목", before: "가 1 × 1,000원", after: "나 2 × 1,000원" }]);
});
it("감사 로그: 등록은 값이 있는 항목만, 한쪽에만 실린 품목은 변경이 아니다", () => {
  expect(diff(null, { name: "가", memo: "", isSales: true })).toEqual([{ field: "이름·상호", before: "-", after: "가" }, { field: "매출처", before: "-", after: "예" }]);
  expect(diff({ deletedAt: null, lines: [] , memo: "x" }, { deletedAt: "2026-11-30T00:00:00Z", memo: "x" })).toHaveLength(1);
  expect(diff(null, null)).toEqual([]);
});
const CA = "-----BEGIN CERTIFICATE-----";
test.each([["postgresql://a:b@localhost:5432/x", undefined], ["postgresql://a:b@127.0.0.1/x", undefined]])("로컬 DB는 인증서가 필요 없다 %s", (u, w) => expect(remoteCa(u, "")).toBe(w));
it("원격 DB는 CA 인증서가 없거나 ssl 옵션이 있으면 거부", () => {
  expect(remoteCa("postgresql://a:b@db.example.test/x", CA)).toBe(CA);
  for (const ca of ["", "none"]) expect(() => remoteCa("postgresql://a:b@db.example.test/x", ca)).toThrow("DATABASE_CA_CERT");
  expect(() => remoteCa("postgresql://a:b@db.example.test/x?sslmode=no-verify", CA)).toThrow("ssl");
  expect(() => remoteCa("postgresql://a:b@localhost.evil.test/x", "")).toThrow("DATABASE_CA_CERT");
});
