# 용진솔루션 통합 업무 시스템

거래처 원장 모듈: 매출·매입 전표, 미수채권·미지급금, 분할 수금·지급, 거래처 원장, 엑셀, 감사 로그.

Next.js 16 · TypeScript · PostgreSQL 17 · Prisma 7 · Better Auth

## 처음 실행 (Windows PowerShell)

필요한 것: Node.js 24.11 이상(26 권장), PostgreSQL 17, Git. 아래 명령은 프로젝트 폴더에서 실행합니다.

```powershell
npm ci
```

DB 3개와 계정, `.env`를 만듭니다. 설치할 때 정한 postgres 비밀번호를 입력합니다.

```powershell
powershell -ExecutionPolicy Bypass -File scripts/setup-db.ps1
```

```powershell
npm run db:generate
```

```powershell
npm run db:migrate
```

```powershell
npm run db:seed
```

역할별 개발 계정을 만듭니다. 비밀번호는 `.env`의 `DEV_*_PASSWORD`에만 저장됩니다.

```powershell
npm run dev:users
```

```powershell
npm run dev
```

`http://localhost:3000`에 `admin@example.test`로 로그인합니다.

## 명령

| 명령 | 하는 일 |
|---|---|
| `npm run dev` | 개발 서버 (이 PC에서만 접속) |
| `npm run check` | 타입과 린트 |
| `npm test` | 단위 테스트 |
| `npm run test:int` | 통합 테스트. 이름이 `_test`로 끝나는 DB만 비우고 씁니다 |
| `npm run test:e2e` | 빌드 후 E2E. 설치된 Edge와 `_e2e` DB, 임시 계정을 씁니다 |
| `npm run db:migrate` | 개발 DB에 마이그레이션 적용 |
| `npm run admin:create` | 운영 DB의 첫 관리자 생성 |

## 문서

- [배포 가이드 (Vercel + Supabase)](docs/DEPLOY.md)
- [구현 계획](docs/PLAN.md) · [결정 사항](docs/QUESTIONS.md)
- [코딩 규칙과 용어집](CLAUDE.md)

## 새 모듈 추가

1. `src/modules/<이름>/`에 `schema / server / components / lib`를 만듭니다.
2. `src/modules/registry.ts`에 한 줄을 추가하면 메뉴와 홈 버튼에 나타납니다.
3. `src/app/(app)/<이름>/page.tsx`에서 `requirePage(권한)`을 부릅니다.
4. 변경은 `authorizedAction`으로 감싸고 같은 트랜잭션에서 `recordAudit`을 부릅니다.
5. 테이블을 추가하면 마이그레이션에 `yjs_app` 권한(GRANT)을 넣습니다.
