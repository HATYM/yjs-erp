/** 로그인 상태가 바뀔 때는 전체 이동으로 이전 사용자의 화면 캐시를 비운다 */
export function hardNavigate(path: "/" | "/login") {
   
  window.location.assign(path);
}
