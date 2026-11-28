import tailwind from "bun-plugin-tailwind";

const result = await Bun.build({
  entrypoints: ["client/index.html"],
  outdir: "dist/client",
  target: "browser",
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [tailwind],
});

for (const message of result.logs) console.error(message);
if (!result.success) process.exit(1);
console.log("Build selesai. Jalankan bun run start untuk membuka aplikasi.");
