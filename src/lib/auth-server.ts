import { createRemoteJWKSet, jwtVerify } from "jose";

export interface VerifiedFirebaseUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  isGuest: boolean;
}

const FIREBASE_JWKS = createRemoteJWKSet(
  new URL(
    "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"
  )
);

/**
 * Verifies a Firebase ID token locally (<2ms) using Google's cached JWKS via `jose`
 * (supports both Google users and Anonymous Guests with zero per-request outbound RTT).
 */
export async function verifyFirebaseIdToken(
  authHeader: string | null
): Promise<VerifiedFirebaseUser | null> {
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return null;
  }
  const idToken = authHeader.slice(7).trim();
  if (!idToken) return null;

  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim();
  if (!projectId) return null;

  try {
    const { payload } = await jwtVerify(idToken, FIREBASE_JWKS, {
      issuer: `https://securetoken.google.com/${projectId}`,
      audience: projectId,
      algorithms: ["RS256"],
    });

    const uid = typeof payload.sub === "string" ? payload.sub.trim() : "";
    if (!uid) return null;

    const rawEmail =
      typeof payload.email === "string" ? payload.email.trim().toLowerCase() : null;
    const emailVerified = Boolean(payload.email_verified);
    const firebaseClaim = payload.firebase as
      | { sign_in_provider?: string }
      | undefined;
    const isAnonymous = firebaseClaim?.sign_in_provider === "anonymous";
    const isGuest = isAnonymous || !rawEmail;

    return {
      uid,
      email: isGuest ? null : rawEmail,
      emailVerified: isGuest ? false : emailVerified,
      isGuest,
    };
  } catch {
    return null;
  }
}
