# 거래처 원장 모듈 구현 계획 (Phase 0)

- 작성일 2026-11-30 · 상태: **Phase 0~5 구현 완료** (질문은 모두 기본안, 배포는 Vercel + Supabase)
- 기준 원본: `docs/prototype/yj-ledger.html` (공유 아티팩트에서 그대로 저장, 40,692 bytes)
- 결정이 필요한 질문은 [QUESTIONS.md](QUESTIONS.md)에 모았다. 이 계획은 각 질문의 기본안을 전제로 썼다.

## 1. 프로토타입 분석

### 1.1 그대로 가져갈 것

| 구분 | 내용 |
|---|---|
| 화면 | 홈, 미수채권, 미지급금, 거래처 원장, 견적요청·견적서(준비 중) |
| 구조 | `book(kind)` 하나로 미수·미지급을 모두 그림 → `LedgerBook` 컴포넌트를 kind로 재사용 |
| 용어 | 매출/수금/매출처/미수채권, 매입/지급/매입처/미지급금 (`T` 사전 → `lib/terms.ts`) |
| 상태 우선순위 | 완료 → 연체 → 부분 → 미결. 만기 당일은 연체가 아니다 |
| 목록 | 필터 칩 6종, 거래처 행 클릭으로 좁히기/해제, 회차 수, 결제율 막대 |
| 상세 | 오른쪽 520px 패널, 합계·결제액·잔액 3칸, 회차별 잔액, 빠른 입력 |
| 디자인 | `:root` 라이트/다크 토큰, 메뉴 220px, 본문 1180px, 900px 이하 상단 메뉴 |

### 1.2 시드 검산 (프로토타입 계산 함수를 실제로 실행한 결과, 기준일 2026-11-30)

| 전표 | 거래처 | 합계 | 결제액 | 잔액 | 상태 |
|---|---|---:|---:|---:|---|
| P-2610-001 | 대한스토리지(주) | 44,000,000 | 30,000,000 | 14,000,000 | 부분 |
| S-2610-001 | 한빛정보통신(주) | 55,000,000 | 30,000,000 | 25,000,000 | 연체 |
| P-2610-002 | 넥스트서버(주) | 41,800,000 | 20,000,000 | 21,800,000 | 부분 |
| S-2611-001 | 미래데이터센터(주) | 51,920,000 | 15,000,000 | 36,920,000 | 부분 |
| P-2611-001 | 코어네트웍스(주) | 13,640,000 | 0 | 13,640,000 | 미결 |
| S-2611-002 | 가람대학교 정보전산원 | 35,200,000 | 0 | 35,200,000 | 미결 |
| S-2609-003 | 한빛정보통신(주) | 9,240,000 | 9,240,000 | 0 | 완료 |
| P-2609-004 | 대한스토리지(주) | 6,600,000 | 6,600,000 | 0 | 완료 |

미수채권 **97,120,000** · 미지급금 **49,440,000** · 연체 미수 **25,000,000 (1건)** · 11월 수금 **15,000,000** / 지급 **30,000,000**

이 값을 Phase 1의 회귀 테스트로 쓴다. P-2610-001은 만기가 2026-11-30이라 12월 1일부터 "연체"로 바뀐다. 따라서 테스트는 기준일을 주입한다.

### 1.3 옮기면서 고칠 것

| # | 프로토타입의 문제 | 영향 | 대응 |
|---|---|---|---|
| 1 | 부가세를 `Math.round`로 계산 | 공급가 15원이면 2원(요구사항은 절사 1원) | 정수 연산 `supply / 10n` |
| 2 | 오늘 날짜가 UTC | 한국 시간 오전 9시 전에는 어제로 계산되어 연체 판정이 틀림 | `Asia/Seoul` 업무일 함수 하나로 통일 |
| 3 | 채번 = 같은 달 건수 + 1 | 9월 매출은 `-003` 한 건뿐이라 `-002` 다음 등록이 `-003`과 **중복** | 월별 카운터 행을 트랜잭션에서 증가. 시드는 최대 번호로 초기화 |
| 4 | 결제율을 반올림 | 99.5% 이상이면 잔액이 남아도 100%로 표시 | 내림. 잔액 0일 때만 100% |
| 5 | 오류가 나면 폼을 다시 그림 | 입력값이 사라짐 | 입력값 유지, 필드별 오류 |
| 6 | 검색이 대소문자를 구분 | `dl380`으로 찾지 못함 | 대소문자 무시 |
| 7 | 결제일이 전표일보다 빠른지, 미래인지 검사하지 않음 | 원장 순서와 잔액이 왜곡됨 | 규칙 확정 후 서버에서 검사 (질문 9) |
| 8 | 거래처 유형이 하나뿐 | 매입·매출 겸업 불가 | `isSales`, `isPurchase` |
| 9 | 표의 행을 마우스로만 열 수 있음 | 키보드 접근 불가 | 행 안의 전표번호를 링크로, 패널은 포커스 트랩 |

## 2. 기술 스택 확정안

2026-11-30에 npm 레지스트리에서 확인한 버전이다. **`latest`를 그대로 설치하면 깨지는 조합이 있어 버전을 고정한다.**

| 영역 | 선택 | 근거 |
|---|---|---|
| 런타임 | Node.js 26 LTS (설치됨 26.13.0), npm 11 | 추가 설치 불필요 |
| 프레임워크 | Next.js 16.4 App Router, React 19.3 | 권장안 유지 |
| 언어 | **TypeScript 6.0.x** strict | `latest`는 7.0.2지만 typescript-eslint가 `<6.1.0`만 지원 |
| 린트 | **ESLint 9.x** | `latest`는 10이지만 eslint-plugin-react가 9까지만 지원 |
| DB | PostgreSQL 17 | Prisma 최소 요건 15 충족 |
| ORM | **Prisma 7.10.1** + `@prisma/adapter-pg` | `latest` 태그가 **8.0.0-rc** (정식 아님). Better Auth도 7까지 지원 |
| UI | Tailwind 4.3, shadcn/ui, next-themes | 권장안 유지 |
| 인증 | **Better Auth 1.7** (이메일+비밀번호, DB 세션) | 아래 참고 |
| 검증 | Zod 4.6 | 권장안 유지 |
| 엑셀 | ExcelJS 4.4 (`xlsx` 어댑터 뒤에 격리) | 마지막 배포가 오래되어 교체 가능하게 둔다. 내보내기에만 사용 |
| 테스트 | Vitest 5.1, Playwright 1.65 | 권장안 유지 |

**인증을 Auth.js 대신 Better Auth로 제안하는 이유.** Auth.js v5는 아직 베타(5.0.0-beta.32)이고, Auth.js 팀이 2025년 9월 새 프로젝트에는 Better Auth를 권장한다고 공지했다([공지](https://github.com/nextauthjs/next-auth/discussions/13252)). DB 세션이라 퇴사자의 접속을 즉시 끊을 수 있고, Supabase에 묶이지 않아 사내 서버로도 옮길 수 있다. 공개 가입은 끄고 관리자만 계정을 만든다.

### 2.1 로컬 PostgreSQL

현재 PC에는 Docker, PostgreSQL, WSL이 모두 없다.

| 안 | 설치 | 장단점 |
|---|---|---|
| **A. PostgreSQL 17 네이티브 (권장)** | `winget install PostgreSQL.PostgreSQL.17` (관리자 권한) | 실제 운영과 같은 엔진, WSL 불필요, 무료 |
| B. Docker Desktop | WSL2 + Docker, 재부팅 | 환경 격리가 좋음. **직원 250명 미만이면서 연매출 1천만 달러 미만일 때만 무료**([약관](https://docs.docker.com/subscription-billing/desktop-license/)) |
| C. Supabase 개발 프로젝트 | 가입 | 설치 없음. 인터넷이 필요하고 1주 미사용 시 일시정지, 테스트가 느림 |

### 2.2 배포 비교 (요금은 공식 페이지 2026-11-30 확인, 세금·환율 별도)

| | A. Vercel Pro + Supabase Pro | B. 사내 서버 Docker | C. 무료 플랜 조합 |
|---|---|---|---|
| 월 비용 | 약 **$45부터** (Vercel $20 + Supabase $25), 배포 담당자 1명 기준 | 서버·전기·관리 인력 (소프트웨어 무료) | $0 |
| 백업 | 7일 보관 포함. 시점 복구는 +$100/월 | 직접 구성 (`pg_dump` + 외부 보관) | 없음 |
| 외부 접속 | HTTPS 바로 사용 | VPN 또는 역방향 프록시 필요 | 가능 |
| 데이터 위치 | 클라우드 (서울 리전 선택) | 사내 | 클라우드 |
| 장애 대응 | 사업자 | 담당자 | 1주 미사용 시 DB 정지 |
| 판단 | **서버 담당자가 없거나 외근 접속이 필요하면 권장** | 사내 보관 방침이 있으면 권장 | **운영 부적합** |

Vercel Hobby는 비상업용으로 알려져 있으나 이번에 연 공식 페이지에서는 해당 문구를 확인하지 못했다. 운영 전에 약관을 다시 확인한다. 앱은 `output: "standalone"`과 표준 Postgres만 쓰므로 A와 B 사이를 옮길 수 있다.

## 3. 폴더 구조

```text
docs/                     PLAN, QUESTIONS, prototype/
prisma/                   schema.prisma, migrations/, seed.ts
src/
  app/
    (auth)/login/
    (app)/                인증 레이아웃: 홈, ar, ap, partners, rfq, quotes, settings
    api/                  auth/[...all], export/[report]
  modules/
    registry.ts           메뉴·홈 버튼·권한의 단일 정의
    ledger/               schema · lib · server · components · io
    partners/             schema · lib · server · components
    settings/             자사 정보, 사용자
    audit/                server · components
    rfq/  quotes/         빈 모듈 (준비 중 화면)
  components/             ui(shadcn), DataTable, MoneyCell, StatusBadge, DetailPanel, AppShell
  lib/                    db, auth, permissions, clock(KST), money, action, errors
  io/                     가져오기·내보내기 공용 계약, xlsx 어댑터 (이카운트 어댑터 자리)
tests/  unit/  integration/  e2e/
```

의존 방향은 `app → modules → lib`. `modules/*/lib`는 React·Prisma·Next를 import하지 못하게 ESLint로 막는다. 모듈끼리는 각 모듈의 `index.ts`가 공개한 것만 쓴다.

## 4. DB 스키마 (ERD)

```mermaid
erDiagram
  Company ||--o{ Document : "자사"
  Partner ||--o{ Document : "거래"
  Partner ||--o{ Payment : "결제"
  Document ||--|{ DocumentLine : "품목"
  Payment ||--|{ PaymentAllocation : "배분"
  Document ||--o{ PaymentAllocation : "정산"
  User ||--o{ Document : "작성"
  User ||--o{ Payment : "작성"
  User ||--o{ AuditLog : "행위"
  User ||--o{ Session : "로그인"
  User ||--o{ Account : "자격 증명"
  Company {
    uuid id PK
    text name
    text bizNo
    text ceo
    enum vatRounding "FLOOR|ROUND"
  }
  Partner {
    uuid id PK
    text name
    text bizNo UK "숫자 10자리"
    text ceo
    text contact
    text phone
    text email
    text address
    bool isSales
    bool isPurchase
    int termDays "기본 30"
    text memo
    bool isActive
    int version
  }
  Document {
    uuid id PK
    enum kind "SALES|PURCHASE"
    text docNo UK
    uuid companyId FK
    uuid partnerId FK
    date docDate
    date dueDate
    enum taxType "TAXABLE|EXEMPT|ZERO"
    enum vatRounding "등록 시점 값"
    bigint supplyAmount
    bigint vatAmount
    bigint totalAmount
    text memo
    uuid createdBy FK
    int version
    timestamptz createdAt
    timestamptz updatedAt
    timestamptz deletedAt
  }
  DocumentLine {
    uuid id PK
    uuid documentId FK
    int seq
    text itemName
    text spec
    int quantity
    bigint unitPrice
    bigint supplyAmount
  }
  Payment {
    uuid id PK
    enum kind "RECEIPT|DISBURSEMENT"
    uuid partnerId FK
    date payDate
    bigint amount
    enum method
    text memo
    text idempotencyKey UK
    uuid createdBy FK
    timestamptz createdAt
    timestamptz canceledAt
    uuid canceledBy FK
    text cancelReason
  }
  PaymentAllocation {
    uuid paymentId PK
    uuid documentId PK
    bigint amount
  }
  DocCounter {
    enum kind PK
    text yymm PK
    int lastSeq
  }
  User {
    uuid id PK
    text name
    text email UK
    enum role
    bool isActive
    bool mustChangePassword
  }
  Session {
    uuid id PK
    uuid userId FK
    timestamptz expiresAt
  }
  Account {
    uuid id PK
    uuid userId FK
    text passwordHash
  }
  AuditLog {
    bigint id PK
    uuid actorId FK
    timestamptz at
    text action
    text entity
    text entityId
    jsonb before
    jsonb after
  }
```

### 4.1 정합성 규칙

초안 대비 추가: 취소자·사유, 등록 시점의 반올림 방식, `version`(동시 수정 감지), `idempotencyKey`(두 번 클릭 방지), `DocCounter`.

| 규칙 | 구현 |
|---|---|
| 잔액·상태를 저장하지 않음 | 뷰 `document_balance`에서 계산. 상태는 기준일이 필요하므로 조회 시 매개변수로 판정 |
| SQL 상태 판정 = 순수 함수 | 같은 사례표를 양쪽에 돌리는 통합 테스트로 일치 확인 |
| 초과 결제 금지 | 전표 행을 `SELECT … FOR UPDATE`로 잠그고 잔액을 다시 계산. 여러 전표는 id 순으로 잠가 교착 방지 |
| 합계를 결제액보다 작게 수정 금지 | 같은 잠금 안에서 검사 |
| Σ배분 = 결제액, 배분 대상의 거래처·구분 일치 | 지연 제약 트리거 (커밋 시 검사) |
| 금액 범위, `합계 = 공급가 + 부가세`, 면세·영세 부가세 0 | CHECK 제약 |
| 채번 | `INSERT … ON CONFLICT DO UPDATE … RETURNING`을 전표 등록과 같은 트랜잭션에서 실행. 999 초과 시 4자리 |
| 감사 로그 | 변경과 같은 트랜잭션에 기록. 앱 DB 계정에는 INSERT·SELECT만 허용 |
| 금액 타입 | DB `BIGINT` ↔ TS `bigint`, 클라이언트 전송은 문자열. 계산에 `number` 사용 금지 |
| 날짜 | DB `DATE`, 앱에서는 `YYYY-MM-DD` 문자열 |

결제가 남아 있는 전표는 거래처를 바꾸거나 삭제할 수 없다. 전표일을 고쳐도 전표번호는 유지한다.

## 5. 라우트와 권한

| 경로 | 화면 | 조회 | 변경 |
|---|---|---|---|
| `/login` | 로그인 | 모두 | - |
| `/` | 홈 | 전 역할 | - |
| `/ar` | 미수채권 (`?doc=`로 상세 패널) | 전 역할 | 매출 전표: ADMIN·ACCOUNTING·SALES(등록만) / 수금: ADMIN·ACCOUNTING |
| `/ap` | 미지급금 | 전 역할 (질문 5) | ADMIN·ACCOUNTING |
| `/partners` | 거래처 목록 | 전 역할 | ADMIN·ACCOUNTING (질문 6) |
| `/partners/[id]/ledger` | 거래처 원장 | 전 역할 | - |
| `/rfq`, `/quotes` | 준비 중 | 전 역할 | - |
| `/settings/company` | 자사 정보·반올림 | ADMIN | ADMIN |
| `/settings/users` | 사용자·권한 | ADMIN | ADMIN |
| `/settings/audit` | 감사 로그 | ADMIN | 불가 |
| `/api/auth/[...all]` | 인증 | - | - |
| `/api/export/[report]` | 엑셀 (ar·ap·ledger) | ADMIN·ACCOUNTING | - |

- 변경은 모두 Server Action이며 `authorizedAction(permission, schema, handler)` 래퍼를 거친다: 세션 확인 → DB에서 현재 역할·활성 확인 → 권한 → Zod → 트랜잭션(변경 + 감사 로그).
- 조회 함수와 엑셀 라우트도 같은 권한 표를 서버에서 검사한다. 미들웨어만으로 막지 않는다.
- 겸업 거래처의 원장은 미수채권/미지급금 탭으로 나누며 서로 상계하지 않는다.

## 6. 단계별 일정

작업량 기준이며 질문 답변과 확인 시간은 빼고 센 값이다.

| 단계 | 산출물 | 확인 방법 | 예상 |
|---|---|---|---|
| 0 | 이 계획서, 질문, CLAUDE.md | 문서 검토 | 완료 |
| 1 | 프로젝트 세팅, 스키마·마이그레이션, 시드, 계산 로직 | `npm test`, 시드 잔액이 1.2절과 일치, 동시 채번·동시 결제 테스트 | 2일 |
| 2 | 로그인·권한, 레이아웃, 다크 모드, 홈 | 역할 4종 로그인, 지표가 1.2절과 일치 | 2일 |
| 3 | 미수·미지급 화면, 전표 등록·수정, 분할 결제·취소 | 완료 기준 1~7 수동 확인 | 4일 |
| 4 | 거래처 관리, 원장, 엑셀, 설정 | 완료 기준 8, 엑셀 합계 대조 | 3일 |
| 5 | 준비 중 화면, 감사 로그 화면, E2E, README | 완료 기준 1~10 E2E 통과 | 2일 |

합계 약 13일. 감사 로그 **기록**과 서버 권한 검사는 Phase 5가 아니라 Phase 2~3에서 함께 만든다.

## 7. 테스트 전략

- **단위**: 금액·부가세(절사/반올림, 면세·영세, 큰 수), 상태(만기 전날/당일/다음 날), 원장 정렬·누적·기초잔액, 결제 검증, KST 경계(08:59/09:00).
- **통합(실제 Postgres)**: 동시 채번 50건, 동시 결제로 잔액 초과 시도, 취소 후 잔액 복원, CHECK·트리거, 역할별 권한 표 전체.
- **E2E**: 전용 DB에 거래처 6곳만 넣고 시작한다. 시드 전표가 있으면 대한스토리지 잔액이 이미 14,000,000원이라 완료 기준 1의 44,000,000원과 어긋나기 때문이다. 만기 경과는 `NODE_ENV=production`에서 무시되는 테스트용 기준일로 재현한다.
- 완료 기준 9는 버튼 유무와 함께 VIEWER 세션으로 Server Action과 엑셀 API를 직접 호출해 거부를 확인한다.

## 8. 실행 전 승인이 필요한 작업

| 시점 | 작업 | 이유 |
|---|---|---|
| Phase 1 | `winget install PostgreSQL.PostgreSQL.17` (Windows 서비스 추가, 관리자 권한) | 로컬 DB |
| Phase 1 | DB `yjs_erp_dev`, `yjs_erp_test`, `yjs_erp_e2e`와 앱 계정 생성 | 개발·테스트 분리 |
| Phase 1 | `npm install` (2절의 패키지, 프로젝트 폴더 안) | 앱 의존성 |
| Phase 5 | `npx playwright install chromium` | E2E 브라우저 |
| 배포 | Vercel·Supabase 가입 또는 사내 서버 준비 | 사용자가 직접 진행 |

DB 비밀번호는 설치 중에 사용자가 직접 정하고 `.env`에 넣는다. `.env`는 커밋하지 않는다.
