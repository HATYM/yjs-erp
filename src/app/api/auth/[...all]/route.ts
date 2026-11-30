import { getAuth } from "@/lib/auth/auth";
import { isConfigured } from "@/lib/config";

// 화면에 필요한 세 경로만 연다. 이름·비밀번호 변경 등은 감사 로그가 남는 Server Action 으로만 한다.
const ALLOWED: Record<string, "GET" | "POST"> = {
  "/api/auth/sign-in/email": "POST",
  "/api/auth/sign-out": "POST",
  "/api/auth/get-session": "GET",
};

async function handle(request: Request) {
  if (ALLOWED[new URL(request.url).pathname] !== request.method)
    return Response.json({ message: "지원하지 않는 요청입니다." }, { status: 404 });
  if (!isConfigured()) return Response.json({ message: "시스템을 준비하고 있습니다." }, { status: 503 });
  return getAuth().handler(request);
}
export { handle as GET, handle as POST };
