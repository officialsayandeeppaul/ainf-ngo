import { NextResponse } from "next/server";
import { isProduction } from "./env";
import { LOCAL_SESSION_COOKIE, LOCAL_SESSION_MAX_AGE } from "./local-session-token";

export function withLocalSessionCookie(response: NextResponse, token: string): NextResponse {
  response.cookies.set(LOCAL_SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: isProduction,
    maxAge: LOCAL_SESSION_MAX_AGE,
  });
  return response;
}

export function clearLocalSessionCookie(response: NextResponse): NextResponse {
  response.cookies.set(LOCAL_SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: isProduction,
    maxAge: 0,
  });
  return response;
}
