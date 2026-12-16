import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse, type NextRequest } from "next/server";
import {
  LOCAL_SESSION_COOKIE,
  portalSessionSecret,
  verifyLocalSessionToken,
} from "@/lib/local-session-token";

/**
 * Clerk + local member session proxy (Next.js 16 replacement for middleware.ts).
 *
 * The matcher below is a deliberate allow-list. The 25 Framer HTML routes are
 * force-static route handlers that gzip their own bodies; running auth
 * middleware over them would add an edge invocation per request for no benefit,
 * so they are simply never matched.
 *
 * Authentication here is a first pass only. Role enforcement lives in the page
 * and route-handler guards, which re-read Postgres — see lib/auth/guard.ts.
 */

const isProtectedPage = createRouteMatcher(["/account(.*)", "/admin(.*)"]);

const isProtectedApi = createRouteMatcher([
  "/api/kyc(.*)",
  "/api/admin(.*)",
  "/api/membership(.*)",
  "/api/me(.*)",
]);

const isPublicAuthRoute = createRouteMatcher([
  "/sign-in(.*)",
  "/sign-up(.*)",
  "/api/auth(.*)",
]);

/** Inbound webhooks authenticate themselves via HMAC and must stay public. */
const isWebhookRoute = createRouteMatcher(["/api/webhooks(.*)"]);

const clerkConfigured = Boolean(
  process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && process.env.CLERK_SECRET_KEY
);

function hasClerkState(request: NextRequest): boolean {
  if (
    request.cookies.has("__session") ||
    request.cookies.has("__clerk_db_jwt")
  ) {
    return true;
  }
  const sp = request.nextUrl.searchParams;
  return (
    sp.has("__clerk_handshake") ||
    sp.has("__clerk_status") ||
    sp.has("__clerk_ticket") ||
    sp.has("__clerk_redirect_url")
  );
}

const handler = clerkMiddleware(async (auth, request) => {
  if (isWebhookRoute(request)) return;

  if (isProtectedPage(request) || isProtectedApi(request)) {
    const localToken = request.cookies.get(LOCAL_SESSION_COOKIE)?.value;
    if (localToken) {
      const parsed = await verifyLocalSessionToken(localToken, portalSessionSecret());
      if (parsed) return;
    }
    await auth.protect({
      unauthenticatedUrl: new URL(
        `/sign-in?redirect_url=${encodeURIComponent(request.nextUrl.pathname)}`,
        request.url
      ).toString(),
    });
  }
});

export default async function proxy(request: NextRequest, event: unknown) {
  // Without Clerk keys the SDK throws on construction. Returning a plain
  // pass-through keeps the static marketing site online while the portal
  // reports its own precise "not configured" error at the page level.
  if (!clerkConfigured) return NextResponse.next();
  if (isWebhookRoute(request)) return NextResponse.next();

  // Verified local member session (`ainf_session`): skip Clerk handshake so
  // Aadhaar/mobile members never get bounced to external clerk.accounts.dev.
  const localToken = request.cookies.get(LOCAL_SESSION_COOKIE)?.value;
  if (localToken) {
    const parsed = await verifyLocalSessionToken(localToken, portalSessionSecret());
    if (parsed) return NextResponse.next();
  }

  // On /sign-in, /sign-up, and /api/auth/*, only run clerkMiddleware if the
  // request actually carries Clerk session/handshake state.
  if (isPublicAuthRoute(request) && !hasClerkState(request)) {
    return NextResponse.next();
  }

  // Signed-out browser navigation to protected portal pages with no Clerk cookie
  // redirects directly to /sign-in cleanly without blocking on Clerk handshake.
  if (isProtectedPage(request) && !hasClerkState(request)) {
    const target = request.nextUrl.pathname + request.nextUrl.search;
    return NextResponse.redirect(
      new URL(`/sign-in?redirect_url=${encodeURIComponent(target)}`, request.url)
    );
  }

  // Protected API requests without any local or Clerk session cookie let the
  // route guard return clean 401 JSON directly.
  if (isProtectedApi(request) && !hasClerkState(request)) {
    return NextResponse.next();
  }

  return handler(request, event as Parameters<typeof handler>[1]);
}

export const config = {
  matcher: [
    "/sign-in(.*)",
    "/sign-up(.*)",
    "/account(.*)",
    "/admin(.*)",
    "/(api|trpc)(.*)",
    "/__clerk/:path*",
  ],
};
