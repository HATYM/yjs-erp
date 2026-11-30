import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type Prisma } from "@/generated/prisma/client";

export type Db = PrismaClient;
export type Tx = Prisma.TransactionClient;

/** ca 를 주면 서버 인증서와 호스트 이름을 검증하며 TLS 로 접속한다 */
export function createDb(connectionString: string, max = 10, ca?: string): Db {
  const ssl = ca ? { ssl: { ca: ca.replaceAll("\\n", "\n"), rejectUnauthorized: true } } : {};
  return new PrismaClient({ adapter: new PrismaPg({ connectionString, max, ...ssl }) });
}

export const isLocalUrl = (url: string): boolean => ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);

/** 원격 DB는 반드시 검증된 TLS 로만 접속한다 */
export function remoteCa(url: string, ca = process.env.DATABASE_CA_CERT): string | undefined {
  if (isLocalUrl(url)) return undefined;
  if (!ca?.includes("BEGIN CERTIFICATE"))
    throw new Error("원격 DB에는 DATABASE_CA_CERT(서버 CA 인증서)가 필요합니다. docs/DEPLOY.md 를 확인하세요.");
  if (/[?&]ssl/i.test(url)) throw new Error("DATABASE_URL 에서 ssl 로 시작하는 옵션을 빼세요. 인증서 검증이 꺼질 수 있습니다.");
  return ca;
}

const store = globalThis as unknown as { yjsDb?: Db };
export function getDb(): Db {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL 이 없습니다. scripts/setup-db.ps1 을 먼저 실행하세요.");
  return (store.yjsDb ??= createDb(url, Number(process.env.DB_POOL_MAX) || 10, remoteCa(url)));
}
