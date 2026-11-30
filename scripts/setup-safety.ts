/** 오류 문구에서 비밀값과 접속 주소의 인증 정보를 지운다 */
export function redact(text: string, values: Iterable<string>): string {
  const list = [...values].filter(Boolean).flatMap((v) => [v, encodeURIComponent(v)]);
  return list
    .sort((a, b) => b.length - a.length)
    .reduce((t, v) => t.replaceAll(v, "***"), text)
    .replace(/:\/\/[^\s@/]+@/g, "://***@");
}

/** 붙여넣기 제어 문자와 앞뒤 공백을 없앤다 */
export const cleanInput = (raw: string): string =>
  raw.replace(/\u001b\[[0-9;]*[~A-Za-z]/g, "").replace(/[\u0000-\u001f\u007f]/g, "").trim();

export function explain(code: string, message: string): string {
  if (code === "28P01" || /password authentication failed|P1000/.test(message))
    return "비밀번호가 맞지 않습니다. Supabase 프로젝트를 만들 때 정한 DB 비밀번호인지 확인하세요. GitHub 나 Supabase 로그인 비밀번호가 아닙니다.";
  if (/ECIRCUITBREAKER|too many auth/i.test(message)) return "인증 실패가 많아 Supabase 가 접속을 잠시 막았습니다. 10분 뒤 다시 실행하세요.";
  if (/ENOTFOUND|ETIMEDOUT|ECONNREFUSED|EAI_AGAIN/.test(code)) return "Supabase 에 접속하지 못했습니다. 인터넷 연결과 사내 방화벽(5432, 6543 포트)을 확인하세요.";
  if (/CERT/.test(code)) return "서버 인증서를 확인하지 못했습니다. supabase-ca.crt 가 이 프로젝트의 인증서인지 확인하세요.";
  return "";
}
