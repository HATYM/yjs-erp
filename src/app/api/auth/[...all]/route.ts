import { getAuth } from "@/lib/auth/auth";
import { ALLOWED, authRoute } from "@/lib/auth/handler";
import { isConfigured, setupStatus } from "@/lib/config";

async function handle(request: Request) {
  if (!isConfigured() && ALLOWED[new URL(request.url).pathname] === request.method) return Response.json(setupStatus(), { status: 503 });
  return authRoute(getAuth, request);
}
export { handle as GET, handle as POST };
