export interface VerifiedFirebaseUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  isGuest: boolean;
}

/**
 * Verifies a Firebase ID token (both Google users and Anonymous Guests)
 * using the Firebase Auth REST API.
 */
export async function verifyFirebaseIdToken(
  authHeader: string | null
): Promise<VerifiedFirebaseUser | null> {
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return null;
  }
  const idToken = authHeader.slice(7).trim();
  if (!idToken) return null;

  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  if (!apiKey) return null;

  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
        signal: AbortSignal.timeout(6000),
      }
    );

    if (!res.ok) return null;
    const data = (await res.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        emailVerified?: boolean;
      }>;
    };

    const user = data.users?.[0];
    if (!user?.localId) return null;

    const email = user.email ? user.email.toLowerCase() : null;
    const emailVerified = Boolean(user.emailVerified);
    const isGuest = !email;

    return {
      uid: user.localId,
      email,
      emailVerified,
      isGuest,
    };
  } catch {
    return null;
  }
}
