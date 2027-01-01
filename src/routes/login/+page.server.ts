import { redirect } from "@sveltejs/kit";
import * as Yup from "yup";
import { superValidate } from "sveltekit-superforms/server";
import { yup } from "sveltekit-superforms/adapters";
import { brokerLogin, setApiKeyCookie } from "$lib/grpc-auth";
import { safeRedirectTarget } from "$lib/redirectTarget";
import { setAuthEvent } from "$lib/server/authEvent";

const DASHBOARD_ROUTE = "/data/portfolios";

const signInSchema = Yup.object({
  email: Yup.string().email().required("Email is required"),
  password: Yup.string().required("Password is required"),
});

export const actions = {
  login: async ({ request, cookies, url }) => {
    const form = await superValidate(request, yup(signInSchema));

    if (!form.valid) {
      return {
        formError: { message: "Please fix the errors below" },
        errors: form.errors,
      };
    }

    const result = await brokerLogin({
      email: form.data.email,
      password: form.data.password,
    });

    if (!result.success) {
      // US-531: `loginFailed` tells the page to send one `login_failed`
      // event. A validation-only error carries none, so it sends nothing.
      return {
        formError: { message: result.error ?? "Login failed" },
        loginFailed: "wrong_details",
      };
    }

    // Store API key in secure httpOnly cookie
    if (result.apiKey) {
      setApiKeyCookie(cookies, result.apiKey);
    }
    setAuthEvent(cookies, "login", "password");

    // Redirect to the page they were trying to access, or dashboard
    const redirectTo = safeRedirectTarget(
      url.searchParams.get("redirectTo"),
      DASHBOARD_ROUTE
    );
    throw redirect(303, redirectTo);
  },
};
