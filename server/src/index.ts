import { serve } from "bun";
import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { ActionError, Actions } from "./actions";
import { openOfficeDatabase } from "./database";

const production = Bun.argv.includes("--production");
const assetDir = resolve(import.meta.dir, "../../dist/client");
if (production && !await Bun.file(resolve(assetDir, "index.html")).exists()) {
  throw new Error("Build belum tersedia. Jalankan bun run build terlebih dahulu.");
}
const index = production
  ? Bun.file(resolve(assetDir, "index.html"))
  : (await import("../../client/index.html")).default;
const assets = production
  ? Object.fromEntries(readdirSync(assetDir, { withFileTypes: true })
      .filter((file) => file.isFile() && file.name !== "index.html")
      .map(({ name }) => [`/${name}`, Bun.file(resolve(assetDir, name))]))
  : {};

const db = openOfficeDatabase(Bun.env.OFFICE_DB_PATH);
await Actions.seedDefaults.execute(db, {});

const server = serve({
  hostname: "127.0.0.1",
  port: Number(Bun.env.OFFICE_PORT ?? 3000),
  maxRequestBodySize: 1024 * 1024,
  development: !production,
  routes: {
    ...assets,
    "/": index,
    "/api/actions/:action": {
      async POST(request, server) {
        const origin = request.headers.get("origin");
        if (origin && origin !== server.url.origin) {
          return Response.json({ error: "Origin tidak diizinkan." }, { status: 403 });
        }
        const name = request.params.action;
        if (!Object.hasOwn(Actions, name)) {
          return Response.json({ error: "Aksi tidak ditemukan." }, { status: 404 });
        }
        const action = Actions[name as keyof typeof Actions];
        let input: unknown;
        try {
          input = await request.json();
        } catch {
          return Response.json({ error: "Masukan harus berupa JSON." }, { status: 400 });
        }
        try {
          const result = await action.execute(db, input);
          return Response.json(result);
        } catch (error) {
          if (error instanceof ActionError) {
            return Response.json({ error: error.message }, { status: error.status });
          }
          console.error(`Aksi ${name} gagal`, error);
          return Response.json({ error: "Terjadi kendala di server." }, { status: 500 });
        }
      },
    },
  },
  fetch: () => new Response("Halaman tidak ditemukan.", { status: 404 }),
});

console.log(`Space 3D Agen berjalan di ${server.url}`);
