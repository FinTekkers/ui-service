import type { Actions } from "@sveltejs/kit";
import { deleteSecurity } from "$lib/security-delete";

// US-417: the dry-run → confirm delete actions, shared by /data/securities
// and /data/securities/<uuid> (SecurityDeleteFlow posts to either).
export const securityDeleteActions: Actions = {
  dryRun: async ({ request, locals }) => {
    const formData = await request.formData();
    const uuidHex = formData.get("uuidHex") as string;
    if (!uuidHex)
      return {
        deleteResult: {
          success: false,
          totalCount: 0,
          affectedEntities: [],
          warnings: [],
          error: "Missing UUID",
        },
      };
    // US-526: the dry run authenticates like the confirm below. Without
    // the key the broker answers UNAUTHENTICATED ("API key required") and
    // the confirmation never opens.
    const result = await deleteSecurity(
      uuidHex,
      true,
      false,
      locals.user?.apiKey
    );
    return { deleteResult: result, uuidHex };
  },

  confirmDelete: async ({ request, locals }) => {
    const formData = await request.formData();
    const uuidHex = formData.get("uuidHex") as string;
    const force = formData.get("force") === "true";
    if (!uuidHex)
      return {
        deleteResult: {
          success: false,
          totalCount: 0,
          affectedEntities: [],
          warnings: [],
          error: "Missing UUID",
        },
      };
    const result = await deleteSecurity(
      uuidHex,
      false,
      force,
      locals.user?.apiKey
    );
    return { deleteResult: result };
  },
};
