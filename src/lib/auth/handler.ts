import { MAIL_NOT_CONFIGURED, mailMode } from "../mail";
import { otpRequest } from "./auth";

type Auth = { handler: (request: Request) => Promise<Response> };

// 화면에 필요한 경로만 연다. 이름·비밀번호 변경 등은 감사 로그가 남는 Server Action 으로만 한다.
// 메일 OTP: 비밀번호 확인 뒤 코드 발송(send-otp)과 확인(verify-otp)만 연다. 2단계 인증 켜기·끄기 경로는 열지 않는다.
export const ALLOWED: Record<string, "GET" | "POST"> = {
  "/api/auth/sign-in/email": "POST",
  "/api/auth/sign-out": "POST",
  "/api/auth/get-session": "GET",
  "/api/auth/two-factor/send-otp": "POST",
  "/api/auth/two-factor/verify-otp": "POST",
};

const json = (message: string, status: number) => Response.json({ message }, { status });

/** /api/auth 요청을 거른 뒤 Better Auth 로 넘긴다 */
export async function authRoute(auth: () => Auth, request: Request): Promise<Response> {
  const path = new URL(request.url).pathname;
  if (ALLOWED[path] !== request.method) return json("지원하지 않는 요청입니다.", 404);
  if (!path.startsWith("/api/auth/two-factor/")) return auth().handler(request);

  // 로그인할 때마다 코드를 받는다: 신뢰 기기(trustDevice)로 다음 로그인을 건너뛰는 요청은 받지 않는다
  const text = await request.text();
  let body: unknown;
  try { body = text ? JSON.parse(text) : {}; } catch { return json("요청 형식이 올바르지 않습니다. 화면을 새로 고친 뒤 다시 로그인하세요.", 400); }
  if (typeof body !== "object" || body === null || "trustDevice" in body)
    return json("이 시스템은 로그인할 때마다 인증 코드를 받습니다. 기기 기억 옵션은 쓸 수 없습니다.", 400);
  if (path.endsWith("/send-otp") && mailMode() === "none") return json(MAIL_NOT_CONFIGURED, 503);

  const forward = new Request(request.url, { method: "POST", headers: request.headers, body: text });
  const state: { mailError?: string } = {};
  const res = await otpRequest.run(state, () => auth().handler(forward));
  if (state.mailError) return json(state.mailError, 502);
  return res;
}
