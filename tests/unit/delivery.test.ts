import { describe, expect, it } from "vitest";
import { convertRecord } from "../../scripts/import-delivery";
import { blankNote, historyHref, noteFileName, parseHistoryFilter, receiverLine, senderLine } from "@/modules/delivery/lib";

describe("납품 이력 조회 조건(주소)", () => {
  it("값을 검증하고 같은 주소로 되돌린다", () => {
    const f = parseHistoryFilter({ from: "2026-12-01", to: "bad", method: "택배", sender: " 하 ", size: "50", page: "3", sort: "asc", pn: "AFF", adv: "1" });
    expect(f).toMatchObject({ from: "2026-12-01", to: "", method: "택배", sender: "하", size: 50, page: 3, asc: true, pn: "AFF", adv: true });
    expect(historyHref(f, { page: 1 })).toBe("/delivery/history?from=2026-12-01&sender=%ED%95%98&method=%ED%83%9D%EB%B0%B0&pn=AFF&sort=asc&adv=1&size=50");
    expect(parseHistoryFilter({ method: "비행기", size: "7", page: "-1" })).toMatchObject({ method: "", size: 20, page: 1 });
    expect(historyHref(parseHistoryFilter({}))).toBe("/delivery/history");
  });
  it("원본과 같은 표기", () => {
    expect(senderLine({ senderCompany: "주식회사 용진솔루션", senderName: "하태영", senderPhone: "" })).toBe("주식회사 용진솔루션  하태영");
    expect(receiverLine({ receiverName: "홍길동", receiverTitle: "주임", receiverPhone: "010-1" })).toBe("홍길동 주임 010-1");
    expect(noteFileName("2026-12-11", "A/B:C")).toBe("2026-12-11 납품확인서 A_B_C");
    expect(blankNote("2026-12-11", { name: "김", phone: "1" })).toMatchObject({ senderName: "김", senderPhone: "1", method: "퀵(오토바이)", boxCount: "1", cutLine: true });
  });
});

describe("NAS 납품확인서 이력 변환", () => {
  const body = {
    fields: { date: "2026-12-04", company: "주식회사 용진솔루션", address: "서울", sender: "하태영", phone: "", method: "퀵(오토바이)", box: "2", dest: "부산", receiver: "가람", person: "홍", position: "", contact: "" },
    rows: [["PN-1", "스토리지", "3"], ["", "설치", "1"]], cut: false, companyMode: "default",
  };
  it("필드 이름을 바꾸고 수량을 숫자로", () => {
    const r = convertRecord(body);
    expect(r.ok && r.input).toMatchObject({ noteDate: "2026-12-04", boxCount: 2, receiverCompany: "가람", cutLine: false, lines: [{ pn: "PN-1", quantity: 3 }, { pn: "", description: "설치", quantity: 1 }] });
  });
  it("틀린 이력은 이유를 알려 준다", () => {
    const r = convertRecord({ ...body, fields: { ...body.fields, receiver: "" }, rows: [["", "", "0"]] });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/receiverCompany/);
  });
});
