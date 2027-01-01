import { redirect } from "@sveltejs/kit";
import { clearApiKeyCookie } from "$lib/grpc-auth";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ cookies }) => {
  console.log("Logging out...");
  cookies.delete("session", { path: "/" });
  // US-522: Log out ends every kind of session — Google (session), password
  // and API key (ft_api_key) — and clears the saved name, so the next
  // person on this browser never sees it.
  clearApiKeyCookie(cookies);
  cookies.delete("ft_user_name", { path: "/" });
  throw redirect(302, "/login");
};
