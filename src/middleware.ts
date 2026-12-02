import { NextResponse, type NextRequest } from "next/server";
import { verifySessionToken } from "@/lib/session";

const PUBLIC_PATHS = [
  "/",
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/accept-invite",
  "/privacy",
  "/hero-demo",
  "/preview/mobile-demo",
];

const PROTECTED_PREFIXES = [
  "/account",
  "/admin",
  "/employee",
  "/manager",
  "/notifications",
  "/superadmin",
  "/trial-expired",
  "/api/clients",
  "/api/export",
  "/api/smart-log",
  "/api/tools",
  "/riki",
];

const COOKIE_NAME = process.env.SESSION_COOKIE_NAME ?? "shadowy_session";

function isProtectedPath(pathname: string) {
  return PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

function roleHome(role: string) {
  switch (role) {
    case "ADMIN":
      return "/admin/dashboard";
    case "MANAGER":
      return "/manager/dashboard";
    case "EMPLOYEE":
      return "/employee/smart-log";
    default:
      return "/login";
  }
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Allow Next internals, static assets, and routes with their own auth
  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/favicon") ||
    pathname.startsWith("/api/auth/") ||
    pathname.startsWith("/api/cron/")
  ) {
    return NextResponse.next();
  }

  const token = req.cookies.get(COOKIE_NAME)?.value;
  const session = token ? await verifySessionToken(token) : null;

  const isPublic = PUBLIC_PATHS.includes(pathname);
  const isProtected = isProtectedPath(pathname);

  // Authenticated user on public auth pages -> push to their home
  if (session && (pathname === "/login" || pathname === "/register")) {
    return NextResponse.redirect(new URL(roleHome(session.role), req.url));
  }

  if (isPublic) return NextResponse.next();

  // Let Next.js render its regular 404 page for unknown routes instead of
  // treating every unmatched URL as a protected page.
  if (!isProtected) return NextResponse.next();

  // Protected areas
  if (!session) {
    const url = new URL("/login", req.url);
    url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }

  // Role-area enforcement
  if (pathname.startsWith("/admin") && session.role !== "ADMIN") {
    return NextResponse.redirect(new URL(roleHome(session.role), req.url));
  }
  if (pathname.startsWith("/manager") && session.role !== "MANAGER" && session.role !== "ADMIN") {
    return NextResponse.redirect(new URL(roleHome(session.role), req.url));
  }
  if (pathname.startsWith("/employee") && session.role !== "EMPLOYEE") {
    return NextResponse.redirect(new URL(roleHome(session.role), req.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};
