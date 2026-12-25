import { fail, redirect, type Actions } from "@sveltejs/kit";
import { optionFormInputOf } from "$lib/optionForm";
import { createOption } from "$lib/server/option-create";

// US-471: create an option. The form's values go to the ledger as typed;
// its violations come back as sent, with the values, so the form keeps them.
export const actions: Actions = {
  create: async ({ request, locals }) => {
    // A form action skips the layout's sign-in redirect, so check here too.
    if (!locals.user) {
      throw redirect(
        303,
        `/login?redirectTo=${encodeURIComponent("/data/securities/new")}`
      );
    }
    const values = optionFormInputOf(await request.formData());
    const result = await createOption(values, locals.user.apiKey);
    if (result.ok) {
      throw redirect(303, `/data/securities/${result.uuid}`);
    }
    if ("violations" in result) {
      return fail(422, { violations: result.violations, values });
    }
    return fail(result.status, { error: result.error, values });
  },
};
