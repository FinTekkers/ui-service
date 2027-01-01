import { redirect } from "@sveltejs/kit";

export const load = async ({ locals, url, cookies }) => {
  if (!locals.user) {
    const redirectTo = encodeURIComponent(url.pathname + url.search);
    throw redirect(302, `/login?redirectTo=${redirectTo}`);
  }

  // US-522: the name for the top bar, or null when there is none. Broker
  // auth (password/API key) reads the cookie itself, avoiding the hook's
  // "User" placeholder for a missing name.
  const navName =
    locals.user.id === "broker-auth"
      ? cookies.get("ft_user_name") || null
      : locals.user.name || null;

  return {
    user: locals.user,
    navName,
  };
};
