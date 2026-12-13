# 배포 가이드: Vercel + Supabase

2026-11-30에 공식 문서를 확인해 작성했습니다. **실제 Supabase·Vercel에서 실행해 검증한 것은 아닙니다.** 처음에는 실제 거래 데이터 없이 끝까지 따라 해 보고, 9절을 모두 확인한 뒤 사용하세요.

가입, 결제, 비밀번호 입력은 담당자가 직접 합니다. 예상 비용은 월 약 $45부터입니다(Vercel Pro $20 + Supabase Pro $25, 세금·추가 사용량 별도).

## 순서 요약

1. Supabase 프로젝트 → 2. **외부 API 끄기** → 3. 앱 계정 → 4. 인증서와 접속 정보 → 5. 마이그레이션 → 6. 첫 관리자 → 7. Vercel → 8. 백업 → 9. 최종 확인

**순서를 바꾸지 마세요.** 앱 계정(3)이 마이그레이션(5)보다 먼저 있어야 권한이 부여됩니다.

## 1. Supabase 프로젝트

- 조직 요금제 **Pro**, 리전 **Seoul (ap-northeast-2)**, PostgreSQL 17.
- 무료 요금제는 1주 미사용 시 멈추고 백업이 없으므로 운영에 쓰지 않습니다.
- DB 비밀번호는 비밀번호 관리자로 만들고 보관합니다.

## 2. 외부 API(Data API) 끄기 — 필수

Supabase는 public 스키마의 테이블 권한을 `anon`, `authenticated`, `service_role`에 기본으로 줍니다. 켜 두면 앱의 로그인과 권한 검사를 거치지 않고 테이블에 접근할 수 있습니다. 이 앱은 Data API를 쓰지 않습니다.

1. **Integrations → Data API**에서 **Enable Data API**를 끕니다. ([공식 문서](https://supabase.com/docs/guides/api/securing-your-api))
2. 마이그레이션 `00000000000004_lock_external_api`가 세 역할의 권한도 함께 회수합니다. 둘 다 적용해 이중으로 막습니다.

테이블을 Supabase 화면의 표 편집기로 만들거나 고치지 마세요. 항상 마이그레이션으로 바꿉니다.

> 프로젝트를 만들 때 꺼도 켜진 상태로 생성된 사례가 있었습니다. **만든 뒤 반드시 이 화면에서 다시 확인하세요.**

## 3~6절을 한 번에 실행하기

`supabase-ca.crt`를 프로젝트 폴더에 두고 **Enforce SSL**을 켠 뒤 실행합니다. 입력 창이 열리며 DB 비밀번호는 표시되거나 저장되지 않습니다. 중간에 실패해도 다시 실행할 수 있습니다.

```powershell
powershell -STA -ExecutionPolicy Bypass -File scripts/setup-production.ps1 -Ref <PROJECT-REF> -PoolerHost <POOLER-HOST> -AppUrl https://<접속 주소>
```

앱 계정, 마이그레이션, 첫 관리자까지 만들고 Vercel에 넣을 값을 `.env.vercel`에 저장합니다(Git에서 제외). 내용을 Vercel의 **Production** 환경 변수에 붙여 넣은 뒤 파일을 지우세요. 이 명령을 쓰면 아래 3~6절은 건너뜁니다.

## 3. 앱 계정 만들기

앱은 삭제가 제한된 `yjs_app` 계정으로만 접속합니다. 비밀번호가 SQL 기록에 평문으로 남지 않도록 `psql`의 `\password`로 정합니다.

Supabase **SQL Editor**에서 실행:

```sql
CREATE ROLE yjs_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
```

**Database Settings → SSL Configuration**에서 CA 인증서를 내려받아 프로젝트 폴더에 `supabase-ca.crt`로 저장하고(Git에서 제외됨) **Enforce SSL**을 켭니다.

이어서 PowerShell에서 실행합니다. `<…>`는 Supabase **Connect** 화면의 값입니다. 먼저 postgres 비밀번호를 묻고, `\password yjs_app`을 입력하면 새 비밀번호를 두 번 묻습니다. 새 비밀번호는 **영문과 숫자만 32자 이상**으로 만드세요(특수문자는 접속 주소에서 변환이 필요합니다). 끝나면 `\q`로 나옵니다.

```powershell
& "C:\Program Files\PostgreSQL\17\bin\psql.exe" "host=<POOLER-HOST> port=5432 user=postgres.<PROJECT-REF> dbname=postgres sslmode=verify-full sslrootcert=supabase-ca.crt"
```

## 4. 인증서와 접속 정보

프로젝트 폴더에 `.env.deploy`를 만듭니다. Next.js가 자동으로 읽지 않는 이름이라 로컬 앱이 운영 DB에 붙지 않습니다. Git에서도 제외됩니다.

```ini
MIGRATE_DATABASE_URL="postgresql://postgres.<PROJECT-REF>:<POSTGRES-비밀번호>@<POOLER-HOST>:5432/postgres?sslmode=require&sslaccept=strict&sslcert=./supabase-ca.crt"
DATABASE_CA_FILE="supabase-ca.crt"
```

- 포트 **5432(Session pooler)** 를 씁니다. 직접 접속은 IPv6 전용이라 사내망에서 안 될 수 있습니다.
- `sslcert` 경로는 명령을 실행하는 프로젝트 폴더 기준입니다. 파일을 찾지 못하면 절대 경로(`D:/…/supabase-ca.crt`)로 바꾸세요.
- 비밀번호에 특수문자가 있으면 URL 인코딩해야 합니다.

## 5. 마이그레이션

```powershell
powershell -ExecutionPolicy Bypass -File scripts/migrate-production.ps1
```

표시되는 대상 DB 주소를 확인한 뒤 `yes`를 입력합니다.

## 6. 첫 관리자

```powershell
npm run admin:create
```

자사 정보와 관리자를 만들고 임시 비밀번호를 한 번만 보여 줍니다. 다음 경우에는 만들지 않고 이유를 알려 줍니다.

- `yjs_app`의 권한이 맞지 않음 → 3절과 5절의 순서를 확인합니다.
- 외부 API 역할이 테이블에 접근할 수 있음 → 2절을 확인합니다.
- 이미 사용자가 있음.

**시드와 개발 계정(`db:seed`, `dev:users`)은 운영 DB에서 실행되지 않습니다.**

## 7. Vercel

1. 요금제 **Pro**로 [새 프로젝트](https://vercel.com/new)를 만들고 GitHub의 `yjs-erp`를 연결합니다. 무료(Hobby) 요금제의 업무용 허용 여부는 확인하지 못했으니 [약관](https://vercel.com/legal/terms)을 직접 확인하세요.
2. 환경 변수는 **Production에만** 넣고 Sensitive로 표시합니다. Preview에 넣으면 시험 배포가 운영 데이터에 접속합니다.

| 이름 | 값 |
|---|---|
| `DATABASE_URL` | `postgresql://yjs_app.<PROJECT-REF>:<앱-비밀번호>@<POOLER-HOST>:6543/postgres` (**ssl 옵션을 붙이지 않음**) |
| `DATABASE_CA_CERT` | `supabase-ca.crt` 파일의 내용 전체 |
| `DB_POOL_MAX` | `5` |
| `BETTER_AUTH_SECRET` | 아래 명령으로 만든 값. 다른 환경과 공유하지 않음 |
| `BETTER_AUTH_URL` | 실제 접속 주소 (예: `https://erp.example.co.kr`) |

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

3. 배포합니다. 함수 리전은 `vercel.json`에 서울(`icn1`)로 지정되어 있습니다.
4. **Settings → Deployment Protection**을 켜서 Preview 주소를 보호합니다.
5. `MIGRATE_DATABASE_URL`은 Vercel에 **넣지 않습니다**.

`DATABASE_URL`은 **6543(Transaction pooler)** 을 씁니다. 원격 DB인데 `DATABASE_CA_CERT`가 없거나 주소에 ssl 옵션이 있으면 앱이 접속을 거부합니다.

저장소가 **공개**이므로 `main`에 올린 코드는 누구나 볼 수 있고 바로 운영에 배포됩니다. 실제 데이터와 비밀값을 커밋하지 마세요. 사내용이라면 비공개 전환을 권합니다.

## 8. 백업과 복구

- Supabase Pro는 매일 백업을 7일 보관합니다. 시점 복구(PITR)는 별도 요금(월 $100/7일)입니다.
- 7일보다 오래 보관하려면 주 1회 이상 내려받아 사내 저장소에 보관합니다. 파일에는 거래 데이터와 비밀번호 해시가 들어 있으니 접근을 제한하세요.

```powershell
& "C:\Program Files\PostgreSQL\17\bin\pg_dump.exe" -Fc --schema=public --no-owner -f "backup.dump" "host=<POOLER-HOST> port=5432 user=postgres.<PROJECT-REF> dbname=postgres sslmode=verify-full sslrootcert=supabase-ca.crt"
```

- **분기마다 복구를 시험합니다.** 별도 DB에 되살려 미수채권·미지급금 합계가 화면과 같은지 확인합니다. 복구해 보지 않은 백업은 백업이 아닙니다.

## 9. 사용 전 최종 확인

- [ ] 로그인하지 않고 `/ar`, `/api/export/ar`에 접속하면 차단된다
- [ ] 아래 SQL 결과가 **0행**이다 (외부 API 역할의 테이블 권한)

```sql
SELECT r.rolname, c.relname FROM pg_roles r CROSS JOIN pg_class c
WHERE r.rolname IN ('anon', 'authenticated', 'service_role')
  AND c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'v', 'p')
  AND has_table_privilege(r.oid, c.oid, 'SELECT, INSERT, UPDATE, DELETE');
```

- [ ] Data API가 꺼져 있다
- [ ] 관리자가 임시 비밀번호를 바꾸고, 역할별 사용자를 추가했다
- [ ] 조회 계정에 등록 버튼이 없다
- [ ] 로그인을 11번 틀리면 잠시 차단된다 (접속 IP가 올바르게 전달되는지 확인)
- [ ] 시험 전표를 등록·결제·취소하고 감사 로그에 남는지 확인했다
- [ ] 백업을 내려받아 복구해 보았다
- [ ] **자사 정보**의 부가세 처리 방식을 확인했다

시험 자료는 화면에서 삭제해도 이력으로 남습니다. 깨끗하게 시작하려면 시험을 마친 뒤 Supabase 프로젝트를 새로 만들어 1절부터 다시 진행하세요.

## 사이트 비밀번호 암호화 키

`VAULT_KEY`(64자리 hex)를 Vercel Production 에 넣어야 사이트 비밀번호 메뉴를 쓸 수 있습니다. **키를 잃으면 저장한 비밀번호를 되살릴 수 없으니** 비밀번호 관리자에 따로 보관하세요. 키를 바꾸면 기존 항목을 볼 수 없습니다.

```powershell
node scripts/push-vercel-env.mjs <프로젝트> <팀> https://<접속 주소> .env.vault
```

## 주소 검색 승인키 (선택)

납품확인서·거래처 관리의 **주소 검색** 버튼은 행정안전부 도로명주소 검색 API 를 씁니다. 키가 없으면 버튼을 눌렀을 때 설정 안내가 나오고, 주소는 직접 입력할 수 있습니다.

1. https://business.juso.go.kr 에 담당자가 직접 가입·로그인합니다.
2. 위쪽 메뉴 **주소정보 자료제공 › 주소정보 API 연계**(https://business.juso.go.kr/jst/jstAddressApiList) 에서 **도로명주소 · 검색 API** 카드의 **신청하기**를 누릅니다(팝업 API·모바일 팝업 API·영문주소 검색 API 가 아님). 시스템 개발 상태는 **운영**, 활용 URL 은 `https://yjs-erp.vercel.app` (접속 주소가 다르면 그 주소)을 넣습니다.
3. 발급된 승인키를 Vercel 프로젝트 **Settings › Environment Variables** 에 `JUSO_KEY` 로 넣고(Production), **Redeploy** 합니다.
4. 거래처 관리에서 주소 검색 → "정자일로 95" 를 검색해 결과가 나오는지 확인합니다.

승인키는 서버에서만 쓰고 브라우저로 보내지 않습니다. 저장소·대화에 붙여 넣지 마세요. 개발 PC 에서 시험하려면 `.env` 에 `JUSO_KEY=` 를 넣습니다.

## 로그인 메일 인증 코드 (회사 메일 SMTP, 필수)

모든 직원은 로그인할 때마다 비밀번호 다음에 **메일로 받은 6자리 코드**(5분 유효, 5번 틀리면 새 코드)를 입력합니다. 기기 기억(다음 로그인 건너뛰기)은 없습니다. 메일은 회사 Google Workspace 계정으로 보냅니다.

**순서가 중요합니다.** SMTP 설정 없이 마이그레이션 `00000000000011_email_otp` 가 적용된 앱이 배포되면 아무도 로그인할 수 없습니다.

1. **계정 이메일 확인**: 관리 › 사용자 목록의 이메일이 모두 본인이 실제로 받는 메일인지 확인합니다. 받을 수 없는 주소의 계정은 로그인할 수 없습니다(관리자 계정부터 확인).
2. **보내는 계정 준비**: 발송용 Google Workspace 계정(예: `noreply@회사도메인`)에 2단계 인증을 켜고, https://myaccount.google.com/apppasswords 에서 **앱 비밀번호**(16자리)를 만듭니다. 관리 콘솔에서 앱 비밀번호가 막혀 있으면 Workspace 관리자가 허용합니다.
3. **Vercel 환경 변수**: 담당자가 터미널에서 직접 넣습니다(값은 입력 창에 붙여 넣고, 저장소·대화에 남기지 않습니다).
   ```powershell
   npx vercel env add SMTP_HOST --environment production --project yjs-erp --scope hatym --force
   ```
   같은 방법으로 `SMTP_HOST`=`smtp.gmail.com`, `SMTP_PORT`=`465`, `SMTP_USER`=보내는 계정 주소, `MAIL_FROM`=`용진솔루션 <보내는 계정 주소>` 를 넣고, `SMTP_PASS`(앱 비밀번호)는 `--sensitive` 를 붙여 넣습니다.
4. **DB 업데이트**: '업데이트 배포'의 `-MigrateOnly` 로 마이그레이션 `00000000000011_email_otp` 를 적용합니다.
5. **배포** 후 로그인해 메일로 코드가 오는지 확인합니다. 코드 대신 "메일 서버 로그인에 실패했습니다" 가 나오면 `SMTP_USER`·`SMTP_PASS` 를, "인증 코드 메일을 보낼 수 없습니다" 가 나오면 빠진 변수를 확인하고 **Redeploy** 합니다.

긴급히 메일 인증을 끄려면 owner 계정으로 `UPDATE "User" SET "twoFactorEnabled" = false;` 를 실행합니다(다시 켤 때는 `true`). 개발 PC(`npm run dev`)에서 `SMTP_*`·`MAIL_FROM` 을 넣지 않으면 메일 대신 개발 서버 터미널에 `[개발 메일]` 로 코드가 나옵니다. E2E 는 `MAIL_OUTBOX_DIR` 파일에서 코드를 읽습니다(Vercel 에서는 쓰지 않음).

## 관리자 임시 비밀번호 재발급

관리자 비밀번호를 잊었거나 임시 비밀번호를 놓쳤을 때, DB 비밀번호와 관리자 이메일만 넣어 새 임시 비밀번호를 받습니다. 사이트 설정은 바뀌지 않습니다.

```powershell
powershell -STA -ExecutionPolicy Bypass -File scripts/setup-production.ps1 -Ref <PROJECT-REF> -PoolerHost <POOLER-HOST> -AppUrl https://<접속 주소> -ResetAdmin
```

## 업데이트 배포

> 마이그레이션은 아래 명령의 입력 창에 DB 비밀번호만 넣어 적용합니다. 앱 계정 비밀번호는 바뀌지 않습니다.
> `powershell -STA -ExecutionPolicy Bypass -File scripts/setup-production.ps1 -Ref <PROJECT-REF> -PoolerHost <POOLER-HOST> -AppUrl https://<접속 주소> -MigrateOnly`

1. 로컬에서 `npm run check`, `npm test`, `npm run test:int`, `npm run test:e2e`를 모두 통과시킵니다.
2. 마이그레이션이 있으면 백업 후 5절을 **먼저** 실행합니다. 이전 버전 앱과도 호환되게 작성하고, 열 삭제는 다음 배포로 미룹니다.
3. `main`에 올리면 Vercel이 배포합니다.
4. 문제가 있으면 Vercel **Deployments → Instant Rollback**으로 되돌립니다. DB는 되돌아가지 않습니다.

## 회의록 (마이그레이션 12)

영업 › 회의록 메뉴(`/meetings`, 내부 회의: 주간·월간·분기·연간·수시)는 새 표 `Meeting`·`MeetingTask` 를 씁니다. 앱을 배포하기 **전에** '업데이트 배포'의 `-MigrateOnly` 로 마이그레이션 `00000000000012_meeting` 을 적용합니다(앱 계정 권한과 RLS 정책도 함께 들어갑니다). 새 환경 변수는 없습니다. 적용 전에 배포하면 회의록 화면만 오류가 나고 다른 화면은 그대로입니다.

참석자 체크박스 목록(`MeetingMember`)은 마이그레이션 `00000000000013_meeting_member` 입니다. 같은 방법(`-MigrateOnly`)으로 먼저 적용한 뒤 배포하고, 회의록 › **참석자 목록** 화면에서 직원 이름을 쉼표로 한 번에 추가합니다. 이름은 저장소에 넣지 않습니다.

## 납품확인서 기존 데이터 옮기기 (NAS → 운영, 한 번)

NAS 납품확인서 시스템(`\\192.168.50.10\delivery doc`)의 납품 이력과 품목 리스트를 옮긴다. 원본 계정·작업 로그는 옮기지 않는다.

1. 위 '업데이트 배포'로 마이그레이션 `00000000000008_delivery_note`, `00000000000009_delivery_contact`, `00000000000010_delivery_print_options` 를 먼저 적용한다.
2. NAS 의 `data\delivery.db` 를 저장소 **밖**(예: 바탕화면)에 복사한다. 실제 거래 데이터이므로 저장소에 넣지 않는다.
3. 운영 마이그레이션 접속 정보(`.env.deploy` 의 owner 접속 주소, 인증서 포함)를 `MIGRATE_DATABASE_URL` 로 두고 실행한다.
   `npm run delivery:import -- "<복사한 delivery.db>" <관리자 이메일>`
4. "납품 이력 N건 중 N건, 품목 M개 중 M개를 옮겼습니다. 거래처 …개, 보내는 담당자 …명을 새로 넣었습니다." 를 확인한다. 받는 곳은 거래처 DB로, 보내는 담당자는 콤보박스 목록으로 들어간다. 다시 실행해도 이미 옮긴 것은 건너뛴다.
5. 납품확인서 메뉴에서 이력과 품목 수를 원본과 비교한 뒤 NAS 컨테이너(`yongjin-delivery`)를 멈춘다. `backup` 폴더는 보관한다.

## 문제 해결

| 증상 | 확인할 것 |
|---|---|
| 배포는 됐는데 모든 화면이 오류 | Production 환경 변수 5개가 있는지, 넣은 뒤 다시 배포했는지 |
| `Tenant or user not found` | 사용자 이름이 `yjs_app.<PROJECT-REF>` 형식인지 |
| `self-signed certificate` | `DATABASE_CA_CERT`에 `BEGIN`·`END` 줄까지 전체를 넣었는지 |
| `permission denied` (42501) | 앱 계정을 마이그레이션보다 먼저 만들었는지 |
| 로그인이 403 `Invalid origin` | `BETTER_AUTH_URL`이 실제 접속 주소와 같은지 |
| 마이그레이션이 멈춤 | 포트가 6543이 아니라 5432인지 |

3절보다 5절을 먼저 실행해 앱 계정에 권한이 없다면, 데이터가 없을 때는 프로젝트를 새로 만들어 순서대로 다시 하는 것이 가장 안전합니다.
