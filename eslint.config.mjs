import next from "eslint-config-next/core-web-vitals";
import ts from "eslint-config-next/typescript";

const config = [
  ...next,
  ...ts,
  { ignores: [".next/**", "src/generated/**", "docs/**", "next-env.d.ts"] },
  {
    // 계산 로직은 UI·DB·프레임워크를 몰라야 한다.
    files: ["src/modules/*/lib/**"],
    rules: {
      "no-restricted-imports": ["error", {
        patterns: [{ group: ["react", "react-*", "next", "next/*", "@prisma/*", "@/generated/*", "@/lib/db", "server-only", "**/server/**"], message: "lib 는 순수 함수만 둡니다." }],
      }],
    },
  },
];
export default config;
