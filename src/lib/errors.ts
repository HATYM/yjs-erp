/** 사용자에게 그대로 보여 줄 수 있는 업무 규칙 오류 */
export class BusinessError extends Error {
  constructor(readonly code: string, message: string, readonly field?: string) {
    super(message);
    this.name = "BusinessError";
  }
}
