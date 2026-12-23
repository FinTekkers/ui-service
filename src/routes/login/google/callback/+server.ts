import { google } from "$lib/server/oauth";
import { ObjectParser } from "@pilcrowjs/object-parser";
import { createUser, getUserFromGoogleId } from "$lib/server/user";
import {
  createSession,
  generateSessionToken,
  setSessionTokenCookie,
} from "$lib/server/session";
import { decodeIdToken } from "arctic";
import {
  brokerProvisionApiKey,
  setApiKeyCookie,
  setUserInfoCookies,
} from "$lib/grpc-auth";

import type { RequestEvent } from "./$types";
import type { OAuth2Tokens } from "arctic";

async function ensureBrokerApiKey(
  event: RequestEvent,
  email: string,
  name: string
): Promise<void> {
  // US-446: the sign-up code comes from the host env file only. Unset, the
  // sign-in goes ahead with no API key: there is no default code.
  const signupCode = process.env.FINTEKKERS_SIGNUP_CODE?.trim();
  if (!signupCode) {
    console.error("FINTEKKERS_SIGNUP_CODE is not set; no API key provisioned");
    return;
  }
  try {
    const result = await brokerProvisionApiKey(email, name, signupCode);
    if (result.success && result.apiKey) {
      setApiKeyCookie(event.cookies, result.apiKey);
    } else {
      console.error(
        "Broker ProvisionApiKey failed for Google SSO user:",
        email,
        result.error
      );
    }
  } catch (err) {
    console.error("ensureBrokerApiKey threw unexpectedly:", err);
  }
}

export async function GET(event: RequestEvent): Promise<Response> {
  console.log("Callback received from Google");

  const storedState = event.cookies.get("google_oauth_state") ?? null;
  const codeVerifier = event.cookies.get("google_code_verifier") ?? null;
  const code = event.url.searchParams.get("code");
  const state = event.url.searchParams.get("state");

  if (storedState === null || codeVerifier === null) {
    return new Response(
      `Expected non-null cookies: 
		storedState=${storedState}
		codeVerifier=${codeVerifier}
		`,
      {
        status: 400,
      }
    );
  }

  if (code === null || state === null) {
    return new Response(
      `Missing URL paramaters; 
			code=${code}
			state=${state}
		`,
      {
        status: 400,
      }
    );
  }
  if (storedState !== state) {
    return new Response(
      `Stored cookie does not match the callback:
			google_oauth_state=${storedState}
			state=${state}
		`,
      {
        status: 400,
      }
    );
  }

  let tokens: OAuth2Tokens;
  try {
    tokens = await google.validateAuthorizationCode(code, codeVerifier);
  } catch (e) {
    return new Response(
      `Error validating the auth code: message: ${e}
		`,
      {
        status: 400,
      }
    );
  }

  const claims = decodeIdToken(tokens.idToken());
  const claimsParser = new ObjectParser(claims);

  const googleId = claimsParser.getString("sub");
  const name = claimsParser.getString("name");
  const picture = claimsParser.getString("picture");
  const email = claimsParser.getString("email");

  // Always refresh user info cookies from Google on every login
  setUserInfoCookies(event.cookies, name, email);
  // Provision/refresh API key — must complete before redirect so cookie is sent
  await ensureBrokerApiKey(event, email, name);

  const existingUser = getUserFromGoogleId(googleId);
  if (existingUser !== null) {
    console.log(`Returning user: ${name}`);
    const sessionToken = generateSessionToken();
    const session = createSession(sessionToken, existingUser.id);
    setSessionTokenCookie(event, sessionToken, session.expiresAt);
    return new Response(null, {
      status: 302,
      headers: {
        Location: "/data/portfolios",
      },
    });
  }

  const user = createUser(googleId, email, name, picture);
  const sessionToken = generateSessionToken();
  const session = createSession(sessionToken, user.id);
  setSessionTokenCookie(event, sessionToken, session.expiresAt);
  console.log(`New user: ${name}`);
  return new Response(null, {
    status: 302,
    headers: {
      Location: "/data/portfolios",
    },
  });
}
