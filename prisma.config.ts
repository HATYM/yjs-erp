import { config } from "dotenv";
import { defineConfig } from "prisma/config";

config({ quiet: true });

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  // 마이그레이션은 소유자 계정으로, 앱은 권한이 제한된 계정(DATABASE_URL)으로 접속한다.
  datasource: { url: process.env.MIGRATE_DATABASE_URL ?? "" },
});
