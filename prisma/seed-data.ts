import { randomUUID } from "node:crypto";
import { toDbDate } from "../src/lib/clock";
import type { Db } from "../src/lib/db";
import { calcTotals, lineSupply } from "../src/modules/ledger/lib";

// 프로토타입(docs/prototype/yj-ledger.html)의 SEED 를 그대로 옮긴 값
const PARTNERS = [
  ["pA1", "대한스토리지(주)", "2148100001", "이정민 과장", "PURCHASE"],
  ["pA2", "넥스트서버(주)", "1208600002", "최윤아 대리", "PURCHASE"],
  ["pA3", "코어네트웍스(주)", "1058700003", "정태호 차장", "PURCHASE"],
  ["pB1", "한빛정보통신(주)", "2018110001", "박성훈 팀장", "SALES"],
  ["pB2", "미래데이터센터(주)", "1078610002", "김하늘 과장", "SALES"],
  ["pB3", "가람대학교 정보전산원", "1358210003", "오세진 주무관", "SALES"],
] as const;
const DOCS = [
  ["d1", "PURCHASE", "P-2610-001", "pA1", "2026-10-08", "올플래시 스토리지 AFF A250 1식", 1, 40_000_000n, "2026-11-30"],
  ["d2", "SALES", "S-2610-001", "pB1", "2026-10-15", "올플래시 스토리지 AFF A250 구축", 1, 50_000_000n, "2026-11-15"],
  ["d3", "PURCHASE", "P-2610-002", "pA2", "2026-10-20", "랙 서버 DL380 Gen11", 4, 9_500_000n, "2026-12-20"],
  ["d4", "SALES", "S-2611-001", "pB2", "2026-11-03", "랙 서버 DL380 Gen11 공급·설치", 4, 11_800_000n, "2026-12-31"],
  ["d5", "PURCHASE", "P-2611-001", "pA3", "2026-11-05", "25G 스위치 및 광모듈", 2, 6_200_000n, "2026-12-05"],
  ["d6", "SALES", "S-2611-002", "pB3", "2026-11-10", "백업 스토리지 증설(조달)", 1, 32_000_000n, "2026-12-10"],
  ["d7", "SALES", "S-2609-003", "pB1", "2026-09-12", "스토리지 유지보수 연간", 1, 8_400_000n, "2026-10-12"],
  ["d8", "PURCHASE", "P-2609-004", "pA1", "2026-09-05", "유지보수 연장 계약", 1, 6_000_000n, "2026-10-05"],
] as const;
const PAYS = [
  ["d1", "2026-10-31", 20_000_000n, "TRANSFER", "1차 지급"],
  ["d1", "2026-11-20", 10_000_000n, "TRANSFER", "2차 지급"],
  ["d2", "2026-10-30", 30_000_000n, "TRANSFER", "선금"],
  ["d3", "2026-11-25", 20_000_000n, "NOTE", "부분 지급"],
  ["d7", "2026-10-10", 9_240_000n, "TRANSFER", "전액 수금"],
  ["d8", "2026-10-05", 6_600_000n, "TRANSFER", "전액 지급"],
  ["d4", "2026-11-28", 15_000_000n, "TRANSFER", "계약금"],
] as const;

/** 자사·사용자·거래처만 (E2E, 통합 테스트용) */
export async function seedBase(db: Db) {
  const company = await db.company.create({ data: { name: "용진솔루션" } });
  // 로그인 정보가 없는 시스템 사용자. 실제 계정은 Phase 2 에서 만든다.
  const user = await db.user.create({ data: { name: "시드", email: "seed@example.test", role: "ADMIN" } });
  const partners: Record<string, string> = {};
  for (const [key, name, bizNo, contact, kind] of PARTNERS) {
    const p = await db.partner.create({ data: { name, bizNo, contact, isSales: kind === "SALES", isPurchase: kind === "PURCHASE" } });
    partners[key] = p.id;
  }
  return { company, user, partners };
}

export async function seedAll(db: Db) {
  const base = await seedBase(db);
  const docs: Record<string, { id: string; partnerId: string; kind: "SALES" | "PURCHASE" }> = {};
  const counters = new Map<string, { kind: "SALES" | "PURCHASE"; yymm: string; lastSeq: number }>();
  for (const [key, kind, docNo, pid, date, itemName, quantity, unitPrice, due] of DOCS) {
    const line = { quantity, unitPrice };
    const { supply, vat, total } = calcTotals([line], "TAXABLE");
    const partnerId = base.partners[pid]!;
    const doc = await db.document.create({
      data: {
        kind, docNo, companyId: base.company.id, partnerId, docDate: toDbDate(date), dueDate: toDbDate(due),
        taxType: "TAXABLE", vatRounding: "FLOOR", supplyAmount: supply, vatAmount: vat, totalAmount: total,
        createdBy: base.user.id, lines: { create: { ...line, seq: 1, itemName, supplyAmount: lineSupply(line) } },
      },
    });
    docs[key] = { id: doc.id, partnerId, kind };
    const yymm = docNo.slice(2, 6), seq = Number(docNo.slice(7));
    const prev = counters.get(kind + yymm);
    counters.set(kind + yymm, { kind, yymm, lastSeq: Math.max(prev?.lastSeq ?? 0, seq) });
  }
  // 다음 채번이 기존 번호와 겹치지 않도록 최대 번호로 맞춘다.
  await db.docCounter.createMany({ data: [...counters.values()] });
  for (const [key, date, amount, method, memo] of PAYS) {
    const doc = docs[key]!;
    await db.payment.create({
      data: {
        kind: doc.kind === "SALES" ? "RECEIPT" : "DISBURSEMENT", partnerId: doc.partnerId, payDate: toDbDate(date),
        amount, method, memo, idempotencyKey: randomUUID(), createdBy: base.user.id,
        allocations: { create: { documentId: doc.id, amount } },
      },
    });
  }
  return { ...base, docs };
}
