import { createIsolatedTestApiEnvironment } from "./test-server-env";

const api = Bun.spawn(
  [process.execPath, "--no-env-file", "apps/api/dist/index.js"],
  {
    env: createIsolatedTestApiEnvironment(Bun.env),
    stdin: "ignore",
    stdout: "inherit",
    stderr: "inherit",
  },
);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => api.kill(signal));
}

process.exitCode = await api.exited;
