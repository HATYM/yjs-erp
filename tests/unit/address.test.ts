import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanKeyword, fullAddress, parseJuso } from "@/modules/delivery/lib/address";
import { searchAddress } from "@/modules/delivery/server/address";

describe("도로명주소 검색", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("검색어에서 API 가 거부하는 특수문자·예약어를 지운다", () => {
    expect(cleanKeyword("  정자일로 95 ")).toBe("정자일로 95");
    expect(cleanKeyword("법원로8길 8; drop <b>'x'")).toBe("법원로8길 8 b x");
    expect(cleanKeyword("가".repeat(100))).toHaveLength(80);
  });

  it("응답을 읽고, 오류 코드는 원인과 해결 방법으로 바꾼다", () => {
    const ok = parseJuso({ results: { common: { errorCode: "0", totalCount: "12", currentPage: "1" }, juso: [{ roadAddr: "서울특별시 송파구 법원로8길 8 (문정동, SK V1)", roadAddrPart1: "서울특별시 송파구 법원로8길 8", jibunAddr: "서울특별시 송파구 문정동 642", zipNo: "05854", bdNm: "SK V1" }] } });
    expect(ok).toEqual({ ok: true, data: { total: 12, page: 1, hits: [{ road: "서울특별시 송파구 법원로8길 8 (문정동, SK V1)", base: "서울특별시 송파구 법원로8길 8", jibun: "서울특별시 송파구 문정동 642", zip: "05854", building: "SK V1" }] } });
    expect(parseJuso({ results: { common: { errorCode: "E0001", errorMessage: "승인되지 않은 KEY 입니다." } } })).toMatchObject({ ok: false, message: expect.stringContaining("JUSO_KEY") });
    expect(parseJuso({ results: { common: { errorCode: "E9999", errorMessage: "?" } } })).toMatchObject({ ok: false, message: expect.stringContaining("E9999") });
    expect(parseJuso({})).toMatchObject({ ok: false });
  });

  it("주소는 (우편번호) 기본주소, 상세주소 (건물명) 으로 만든다", () => {
    const hit = { zip: "08377", base: "서울특별시 구로구 디지털로33길 28", building: "우림이비지센터1차" };
    expect(fullAddress(hit, " 1001호 ")).toBe("(08377) 서울특별시 구로구 디지털로33길 28, 1001호 (우림이비지센터1차)");
    expect(fullAddress(hit, "")).toBe("(08377) 서울특별시 구로구 디지털로33길 28 (우림이비지센터1차)");
    expect(fullAddress({ ...hit, building: "" }, "1001호")).toBe("(08377) 서울특별시 구로구 디지털로33길 28, 1001호");
    // 기본주소가 없는 응답(roadAddrPart1 누락)은 roadAddr 를 쓴다
    expect(parseJuso({ results: { common: { errorCode: "0", totalCount: "1" }, juso: [{ roadAddr: "도로 1", zipNo: "1" }] } })).toMatchObject({ ok: true, data: { hits: [{ base: "도로 1" }] } });
  });

  it("승인키는 서버에서만 보내고, 없으면 설정 안내", async () => {
    await expect(searchAddress("정자일로 95", 1, "")).rejects.toMatchObject({ code: "NOT_CONFIGURED" });
    await expect(searchAddress("가", 1, "k")).rejects.toMatchObject({ code: "INVALID" });
    const fetch = vi.fn(async () => new Response(JSON.stringify({ results: { common: { errorCode: "0", totalCount: "1", currentPage: "2" }, juso: [{ roadAddr: "도로", jibunAddr: "지번", zipNo: "1", bdNm: "" }] } })));
    vi.stubGlobal("fetch", fetch);
    expect(await searchAddress("정자일로 95", 2, ' "secret-key"\n')).toMatchObject({ total: 1, page: 2, hits: [{ road: "도로" }] });
    const body = (fetch.mock.calls[0] as unknown as [string, { body: URLSearchParams }])[1].body;
    expect(Object.fromEntries(body)).toMatchObject({ confmKey: "secret-key", keyword: "정자일로 95", currentPage: "2", resultType: "json" });
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("down"); }));
    await expect(searchAddress("정자일로 95", 1, "k")).rejects.toMatchObject({ code: "UPSTREAM" });
  });
});
