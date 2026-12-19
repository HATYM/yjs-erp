# 용진솔루션 통합 업무 시스템

현재 단계: **Phase 5까지 구현 완료 (실제 배포는 안 함)**. 질문은 모두 기본안으로 승인됨(2026-11-30).
계획은 `docs/PLAN.md`, 결정 사항은 `docs/QUESTIONS.md`, 화면 원본은 `docs/prototype/yj-ledger.html`.

## 스택

Next.js 16 · React 19 · TypeScript 6.0 strict · Tailwind 4 + shadcn/ui · PostgreSQL 17 · Prisma 7.10 · Better Auth · Zod 4 · Vitest · Playwright

버전 고정 (2026-11-30 확인): `prisma@latest`는 8 RC, TypeScript 7은 typescript-eslint 미지원, ESLint 10은 eslint-plugin-react 미지원. `@latest`로 올리지 말 것.

## 실행 명령

환경: Windows PowerShell. 처음 한 번 `setup-db.ps1` → `db:migrate` → `db:seed` → `dev:users`.

```powershell
powershell -ExecutionPolicy Bypass -File scripts/setup-db.ps1  # DB·계정·.env 생성
npm run dev          # 개발 서버
npm test             # 단위 테스트
npm run test:int     # 통합 테스트 (Postgres)
npm run test:e2e     # 빌드 후 E2E (설치된 Edge, 전용 DB, 임시 계정)
npm run db:generate  # 스키마를 바꾼 뒤 클라이언트 생성
npm run db:migrate   # 마이그레이션
npm run db:seed      # 시드 (개발 환경 전용)
npm run dev:users    # 역할별 개발 계정 생성 (비밀번호는 .env 에만 저장)
npm run check        # 타입 + 린트
```

## 코딩 규칙

- 금액은 원 단위 정수. TS는 `bigint`, DB는 `BIGINT`, 클라이언트 전송은 문자열. `number`·float 계산 금지.
- 금액 계산과 상태 판정은 `src/modules/ledger/lib`의 순수 함수로만 한다. React·Prisma·Next를 import하지 않고, 오늘 날짜는 인자로 받는다.
- 잔액과 상태는 저장하지 않는다.
- 날짜는 `YYYY-MM-DD`. 오늘은 `src/lib/clock`(Asia/Seoul)만 쓴다. `toISOString().slice(0, 10)` 금지.
- 변경은 `authorizedAction`을 거친다(세션 → 권한 → Zod → 트랜잭션 + AuditLog). 조회와 엑셀도 서버에서 권한을 검사한다.
- 결제 등록과 전표 수정은 전표 행을 잠근 뒤 잔액을 다시 계산한다.
- DB 접속 계정은 둘: 앱 `yjs_app`(삭제 제한, AuditLog 추가만), 마이그레이션·시드 `yjs_owner`. 테이블을 추가하면 마이그레이션에 GRANT 도 넣는다.
- `ledger/server/services.ts` 는 권한을 검사하지 않는다. 화면·API 에서 직접 부르지 말 것.
- `effect` override 는 Prisma 7.10 CLI 의 취약점(GHSA-7589-6fvf-x4pw) 때문. Prisma 를 올리면 제거 여부 확인.
- 권한은 `src/lib/permissions.ts` 표 하나로 정의한다. 모든 `page.tsx` 는 `requirePage(권한)` 을 직접 부른다(레이아웃 검사에 의존하지 않는다).
- `"use server"` 파일에는 `authorizedAction` 으로 감싼 함수만 export 한다.
- `/api/auth` 는 로그인·로그아웃·세션 조회만 연다. 나머지 계정 변경은 감사 로그가 남는 Server Action 으로 한다.
- 엑셀은 모듈이 `SheetSpec` 을 만들고 `src/io/xlsx.ts` 가 파일로 바꾼다. 이카운트 변환기는 `src/io/ecount/` 에 추가한다. 내려받기는 감사 로그(EXPORT)에 남긴다.
- 운영은 Vercel + Supabase(`docs/DEPLOY.md`). Supabase Data API 역할(anon·authenticated·service_role)에는 어떤 권한도 주지 않는다. 운영 접속 정보는 `.env.deploy` 에만 둔다.
- `scripts/setup-production.ts` 의 터미널 출력과 `.env.vercel` 내용은 읽거나 출력하지 않는다.
- 테이블을 추가하는 마이그레이션은 끝에 `SELECT yjs_app_policies();` 를 넣는다(Supabase 가 RLS 를 자동으로 켬). 운영 적용은 `scripts/setup-production.ps1 -MigrateOnly`.
- 사이트 비밀번호(`modules/vault`)는 `VAULT_KEY`(AES-256-GCM)로 암호화한다. 키를 잃으면 복구할 수 없다. 평문·암호문을 감사 로그나 화면 목록에 넣지 않는다.
- 원격 DB 접속은 `DATABASE_CA_CERT` 로 인증서를 검증한다. 검증을 끄는 옵션을 넣지 않는다.
- 사용자 변경은 감사 로그에 비밀번호·외시가 들어가지 않게 `SAFE` 열만 읽는다. 임시 비밀번호는 화면에 한 번만 보여 준다.
- `uuid` override 는 ExcelJS 4.4 의 취약점(GHSA-w5hq-g745-h8pq) 때문.
- 원격 저장소(HATYM/yjs-erp)는 **공개**다. push 는 사용자가 요청할 때만 하고, 커밋 작성자는 GitHub 비공개 주소를 쓴다(로컬 설정됨).
- `.env` 의 비밀번호를 화면·로그·대화에 출력하지 않는다.
- 로그인은 메일 OTP 2단계(Better Auth `twoFactor`, 모든 직원 `User.twoFactorEnabled`, 입번, 기기 기억 없음). 메일은 `src/lib/mail.ts`(회사 Google Workspace SMTP, `SMTP_*`·`MAIL_FROM` 은 Vercel 에만). `/api/auth` 필터는 `src/lib/auth/handler.ts`(two-factor 는 send-otp·verify-otp 만, `trustDevice` 거부). 코드는 외시로 저장하고 감사 로그·응답에 넣지 않는다.
- 목록 조건과 상세 패널의 열림 상태는 주소(searchParams)에 둔다. 값은 `lib/filter.ts` 로 검증한다.
- 결제는 삭제하지 않고 취소한다(사유 필수). 전표는 soft delete.
- 결제 수정은 기존 결제를 `수정: 사유`로 취소하고 새 결제를 만든다(`replacePayment`). 메모만 바뀌면 메모만 고친다. DB 트리거가 결제 행 변경을 막는다.
- 전자세금계산서 승인번호(`Document.taxInvoiceNo`)는 숫자 24자리로 저장하고 화면에서 8-8-8 로 보인다. 같은 kind 안에서 중복 불가(부분 유일 인덱스).
- 모듈은 `schema / server / components / lib`로 나누고, 다른 모듈은 `index.ts`를 통외서만 쓴다. 새 모듈은 `src/modules/registry.ts`에 등록한다.
- 색은 테마 토큰만 쓴다: 미수채권 `--ar`, 미지급금 `--ap`, 연체 `--danger`, 완료 `--ok`.
- UI 문구는 한국어. 오류에는 원인과 외결 방법을 함께 쓴다. 금액은 `MoneyCell`(오른쪽 정렬, tabular-nums).
- `.env`와 실제 거래 데이터는 커밋하지 않는다.
- 납품확인서(`modules/delivery`)는 NAS 납품확인서 시스템(192.168.50.10:8002, Flask)을 옮긴 것. 화면 배치·엑셀 양식(`io/template-data.ts`, 제품 3줄)은 원본을 따르되, 사용자 요청으로 제목·비고/Serial Number 열(`excel.ts` 의 `addRemarkColumn`)과 출력 옵션(용지 A4/A5 각각 용지 전체, 취급주의 이미지, 전표에 저장. 중앙 절취선 옵션은 없앰, `cutLine` 열은 남김)을 더했다. 인쇄 순서는 보내는 곳 → 납품품목 → 배송 정보 → 받는 곳. 품목이 한 장을 넘으면 인쇄·PDF 는 다음 장에 품목 표를 이어 싣고(배송·받는 곳은 마지막 장) 아래에 보내는 회사명·쪽 번호를 넣는다(`components/paper.tsx`, 엑셀은 3줄까지). 보내는 담당자 콤보박스는 `DeliverySender`(거래처 관리 화면에서 관리)에서 만들고 코드에 직원 이름·연락처를 넣지 않는다. 받는 곳·보내는 곳 불러오기는 `DeliveryContact`(거래처 DB, ERP `Partner` 와 별개, 등록 시 받는 곳 자동 추가). 기존 데이터는 `npm run delivery:import`(DEPLOY.md), `delivery.db` 는 저장소에 넣지 않는다.
- 납품 이력은 soft delete, 품목(`Product`)은 실제 삭제(납품확인서는 품목명을 복사외 저장). P/N 유일성은 `lower(btrim(pn))` 함수 인덱스.
- 회의록(`modules/meeting`, `/meetings`, 메뉴는 영업 › 납품확인서 다음)은 **내부 회의만** 다룬다(종류 주간·월간·분기·연간·수시, 거래처·거래처 참석자 없음). soft delete, 할 일(`MeetingTask`)은 수정 때 통째로 바꾼다. 조회 전원, 작성·수정 `meeting.write`(관리자·경리·영업), 삭제는 작성자 본인 또는 `meeting.delete`(관리자). 인쇄는 상세 화면 A4 세로(`components/print.tsx` 사본). 참석자 체크박스 목록은 `MeetingMember`(회의록 › 참석자 목록 화면에서 관리)에서 만들고 코드에 직원 이름을 넣지 않는다. 회의록에는 참석자를 글자로 저장한다.
- 견적요청(`modules/rfq`, `/rfq`, 영업 › 첫 메뉴)은 품목을 엑셀에서 붙여 넣고(`lib` 의 `parsePastedItems`: 머리글로 열 맞춤, 없으면 양식 순서 Condition·P/N·P/N#2·제품명·수량) 견적 업체 여러 곳에 메일을 **업체마다 따로** 보낸다. 업체는 거래처(`Partner`)와 별개인 `RfqVendor`(구분 국내=국내 재고 운영·해외=해외 소싱하는 국내 업체, 업체·담당자·직함·이메일, `/rfq/vendors` 에서 엑셀 표 붙여넣기 또는 구분별 '+ 업체 추가' 줄로 등록·같은 이메일은 내용 고침. 삭제는 보낸 적 없으면 행 삭제, 보낸 적 있으면 `deletedAt` 만 채워 목록·발송에서 뺌(발송 기록은 이름·이메일 사본), 지운 업체의 이메일을 다시 넣으면 되살림). 작성 화면에서 업체를 바로 골라 '저장하고 메일 발송'. 코드·시험에 실제 업체 연락처를 넣지 않는다. 메일은 모두 한국어, 인사말 `업체 담당자 직함님`, 제목은 요청 제목(새 요청은 `[견적요청_회사명] 제조사_OOO`, OOO 가 남으면 저장 거부) + 번호, 보내는 사람 이름(`fromName`, 주소는 `MAIL_FROM`)과 답장(replyTo)은 보낸 직원, 엑셀 첨부(`io/document.ts`, 회사 견적요청서 양식의 셀 서식을 그대로: 시트 전체 흰색 단색 채우기(눈금선 감춤)·열 너비·파랑 머리글·노랑 단가 칸·비고 칸·견적요청일·회신 기한). 메일 문구는 사용자가 정한 대로(끝은 `이름 드림`). Condition 을 여러 개 고른 품목은 메일·엑셀에서 Condition 마다 한 줄로 펼친다(`expandConditions`). Condition 은 New·Bulk·Refur·Renew 체크박스 목록(여러 개, "New, Refur" 로 저장). 번호는 `YYMMDD#NN`(`RfqCounter`). 발송 기록 `RfqSend` 는 추가만 한다(예전 기록은 `partnerId`). 작성·발송·업체 관리 `rfq.write`(관리자·경리·영업), 삭제는 작성자 또는 `rfq.delete`(관리자). 한 번에 50곳까지.

## 작업 방식

- 단계마다 동작하는 상태로 커밋하고 한 일과 확인 방법을 보고한다.
- 패키지 설치, DB 생성, 외부 서비스 가입은 먼저 알리고 승인받는다.
- 결정할 것은 추측하지 말고 모아서 묻는다.

## 도메인 용어집

| 용어 | 코드 | 뜻 |
|---|---|---|
| 자사(X) | `Company` | 용진솔루션 |
| 거래처 | `Partner` | 입입처·입출처(겸업 가능) |
| 입입처(A) / 입출처(B) | `isPurchase` / `isSales` | 사 오는 곳 / 파는 곳 |
| 전표 | `Document` | 입출 `SALES`(S-YYMM-###), 입입 `PURCHASE`(P-YYMM-###) |
| 미수채권 / 미지급금 | AR / AP | 입출 전표 잔액 합 / 입입 전표 잔액 합 |
| 수금 / 지급 | `RECEIPT` / `DISBURSEMENT` | 받은 돈 / 준 돈 |
| 배분 | `PaymentAllocation` | 결제액을 전표에 나눈 것 |
| 공급가 | `supplyAmount` | Σ(수량 × 단가) |
| 부가세 | `vatAmount` | 공급가 10%, 기본 절사. 면세·영세 0 |
| 합계 / 결제액 / 잔액 | total / paid / balance | 공급가+부가세 / 취소 제외 배분 합 / 합계−결제액 |
| 완료 | `DONE` | 잔액 0 |
| 연체 | `OVERDUE` | 잔액 > 0, 만기 < 오늘 (만기 당일은 아님) |
| 부분 / 미결 | `PARTIAL` / `OPEN` | 결제액 > 0 / 결제액 0 |

상태 판정 순서: 완료 → 연체 → 부분 → 미결. 원장 정렬: 일자순, 같은 날은 전표가 결제보다 먼저.
