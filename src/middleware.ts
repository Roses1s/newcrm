import { NextRequest, NextResponse } from "next/server";
import { jwtVerify } from "jose";
import { getJwtSecret } from "@/lib/jwt-secret";

const SESSION_COOKIE = "session";

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  // Отчёты CSP (0.19.5) браузер шлёт без cookie — пускаем без входа.
  if (pathname === "/api/csp-report") return NextResponse.next();
  const token = req.cookies.get(SESSION_COOKIE)?.value;

  let isAuthed = false;
  if (token) {
    try {
      const { payload } = await jwtVerify(token, getJwtSecret());
      if (payload.userId) isAuthed = true;
    } catch {
      isAuthed = false;
    }
  }

  const isLogin = pathname === "/login";

  if (!isAuthed && !isLogin) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  if (isAuthed && isLogin) {
    const url = req.nextUrl.clone();
    url.pathname = "/leads";
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

// Исключаем статику и файлы с расширением.
export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.).*)"],
};
