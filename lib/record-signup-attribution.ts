import { db } from "./db";
import { attributionFromCookieHeader, reportSource, type SignupTouch } from "./signup-attribution";

const UNKNOWN_TOUCH: SignupTouch = { source: "unknown", medium: null, campaign: null, referrerHost: null };

export async function rememberSignupSource(userId: string, cookieHeader: string | null) {
  try {
    const touch = attributionFromCookieHeader(cookieHeader) ?? UNKNOWN_TOUCH;
    await db.user.updateMany({
      where: { id: userId, signupSource: null },
      data: {
        signupSource: reportSource(touch.source),
        signupMedium: touch.medium,
        signupCampaign: touch.campaign,
        signupReferrerHost: touch.referrerHost,
      },
    });
  } catch {
    console.error("Signup attribution was not stored");
  }
}
