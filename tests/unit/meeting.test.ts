import { describe, expect, it } from "vitest";
import { blankMeeting, filledTasks, hasAttendee, splitNames, toggleAttendees, meetingFileName, meetingHref, parseMeetingFilter, taskState, timeRange } from "@/modules/meeting/lib";
import { MODULES } from "@/modules/registry";

describe("회의록 lib", () => {
  it("목록 조건: 잘못된 값은 버리고, 주소로 되돌린다", () => {
    const f = parseMeetingFilter({ from: "2026-12-01", to: "어제", kind: "월간", q: "견적", open: "1", page: "3" });
    expect(f).toEqual({ from: "2026-12-01", to: "", kind: "월간", q: "견적", open: true, page: 3 });
    expect(meetingHref(f)).toBe("/meetings?from=2026-12-01&kind=%EC%9B%94%EA%B0%84&q=%EA%B2%AC%EC%A0%81&open=1&page=3");
    expect(parseMeetingFilter({ kind: "격주" }).kind).toBe("");
    expect(meetingHref(parseMeetingFilter({ page: "-1" }))).toBe("/meetings");
  });
  it("할 일: 빈 줄 제외, 완료 → 기한 지남(당일은 아님) → 진행", () => {
    expect(filledTasks([{ content: "", owner: " ", dueDate: "", done: true }, { content: "", owner: "", dueDate: "2026-12-20", done: false }])).toHaveLength(1);
    expect(taskState({ done: true, dueDate: "2026-01-01" }, "2026-12-13")).toBe("done");
    expect(taskState({ done: false, dueDate: "2026-12-12" }, "2026-12-13")).toBe("late");
    expect(taskState({ done: false, dueDate: "2026-12-13" }, "2026-12-13")).toBe("open");
    expect(taskState({ done: false, dueDate: "" }, "2026-12-13")).toBe("open");
  });
  it("표시 도우미와 기본값", () => {
    expect(timeRange("14:00", "15:30")).toBe("14:00–15:30");
    expect(timeRange("", "15:30")).toBe("15:30");
    expect(meetingFileName("2026-12-13", "주간", "영업/기술")).toBe("2026-12-13 주간 회의록 영업_기술");
    expect(blankMeeting("2026-12-13", "하태영")).toMatchObject({ meetingDate: "2026-12-13", kind: "주간", method: "대면", attendees: "하태영", tasks: [{ content: "" }] });
  });
  it("참석자 체크박스: 목록 순서대로, 직접 입력한 이름은 뒤에 유지, 전체 선택·해제", () => {
    const list = ["가", "나", "다"];
    expect(splitNames(" 나, 홍길동 주임,나\n다 ")).toEqual(["나", "홍길동 주임", "다"]);
    expect(toggleAttendees("다, 홍길동", ["가"], true, list)).toBe("가, 다, 홍길동");
    expect(toggleAttendees("가, 다, 홍길동", ["다"], false, list)).toBe("가, 홍길동");
    expect(toggleAttendees("홍길동", list, true, list)).toBe("가, 나, 다, 홍길동");
    expect(toggleAttendees("가, 나, 다, 홍길동", list, false, list)).toBe("홍길동");
    expect(hasAttendee("A, b", "B")).toBe(true);
    expect(hasAttendee("가나", "가")).toBe(false);
  });
  it("영업 메뉴 순서: 견적요청 → 견적서 → 납품확인서 → 회의록", () => {
    expect(MODULES.filter((m) => m.group === "영업").map((m) => m.title)).toEqual(["견적요청", "견적서", "납품확인서", "회의록"]);
  });
});
