import { Hono, type Context } from "hono";
import { extname, isAbsolute, relative, resolve, sep } from "node:path";

export interface AppDependencies {
  checkDatabase: () => Promise<void>;
  staticRoot?: string;
}

export function createApp(dependencies: AppDependencies) {
  const app = new Hono();
  const staticRoot = resolve(
    dependencies.staticRoot ?? resolve(import.meta.dir, "../../web/dist")
  );

  app.use("/api/*", async (context, next) => {
    await next();
    context.header("Cache-Control", "no-store");
  });

  app.get("/api/health/live", (context) => context.json({ status: "ok" as const }));

  app.get("/api/health/ready", async (context) => {
    try {
      await dependencies.checkDatabase();
      return context.json({ status: "ready" as const });
    } catch {
      return context.json({ status: "unavailable" as const }, 503);
    }
  });

  const apiNotFound = (context: Context) => {
    const requestId = crypto.randomUUID();
    context.header("X-Request-Id", requestId);
    return context.json(
      { error: { code: "NOT_FOUND", message: "Not found" }, requestId },
      404
    );
  };

  app.all("/api", apiNotFound);
  app.all("/api/*", apiNotFound);

  app.get("*", async (context) => {
    if (context.req.method !== "GET") return context.notFound();

    let requestedPath: string;
    try {
      requestedPath = decodeURIComponent(context.req.path);
    } catch {
      return context.notFound();
    }

    const relativePath = requestedPath.replace(/^\/+/, "");
    const filePath = resolve(staticRoot, relativePath);
    const fromRoot = relative(staticRoot, filePath);
    if (fromRoot === ".." || fromRoot.startsWith(`..${sep}`) || isAbsolute(fromRoot)) {
      return context.notFound();
    }

    const file = Bun.file(filePath);
    if (await file.exists()) {
      const headers = new Headers({
        "Content-Type": file.type || "application/octet-stream",
        "Cache-Control": requestedPath.startsWith("/assets/")
          ? "public, max-age=31536000, immutable"
          : "no-cache"
      });
      return new Response(file, { headers });
    }

    if (extname(requestedPath) || !context.req.header("accept")?.includes("text/html")) {
      return context.notFound();
    }

    const index = Bun.file(resolve(staticRoot, "index.html"));
    if (!(await index.exists())) return context.notFound();

    return new Response(index, {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-cache"
      }
    });
  });

  return app;
}
