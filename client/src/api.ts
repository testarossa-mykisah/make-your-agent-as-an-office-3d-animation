import type { Actions } from "../../server/src/actions";
import type { input, output } from "zod";

type ActionName = keyof typeof Actions;
export type ApiRequest<Name extends ActionName> = input<(typeof Actions)[Name]["request"]>;
export type ApiResponse<Name extends ActionName> = output<(typeof Actions)[Name]["response"]>;

type ActionClient = {
  [Name in ActionName]: (args: ApiRequest<Name>) => Promise<ApiResponse<Name>>;
};

export const api = new Proxy({} as ActionClient, {
  get: (_target, name: string) => async (args: unknown) => {
    const response = await fetch(`/api/actions/${encodeURIComponent(name)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(args),
    });
    const body = await response.json();
    if (!response.ok) {
      throw new Error(typeof body?.error === "string" ? body.error : "Permintaan gagal.");
    }
    return body;
  },
});
