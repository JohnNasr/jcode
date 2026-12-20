// Dev: start Vite, then Electron pointed at it. Closing the window stops both.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { createServer } from "vite";

const server = await createServer();
await server.listen();
const url = server.resolvedUrls.local[0];

const electron = createRequire(import.meta.url)("electron"); // path to the binary
const child = spawn(electron, ["."], {
  stdio: "inherit",
  env: { ...process.env, JCODE_DESK_DEV_URL: url },
});
child.on("exit", async (code) => {
  await server.close();
  process.exit(code ?? 0);
});
