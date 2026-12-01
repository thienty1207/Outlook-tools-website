import { expect, test } from "bun:test";
import { apiRequestBodyLimitBytes, serveApi } from "../src/http-server";

test("rejects oversized chunked HTTP bodies when the API reads them", async () => {
  let handlerCalls = 0;
  const server = serveApi({
    hostname: "127.0.0.1",
    port: 0,
    fetch: async (request) => {
      handlerCalls += 1;
      try {
        await request.arrayBuffer();
        return new Response("reached API handler");
      } catch {
        return new Response("request body rejected", { status: 413 });
      }
    },
  });

  try {
    const bytes = new TextEncoder().encode("x".repeat(apiRequestBodyLimitBytes + 1));
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    });
    const response = await fetch(new URL("/api/test", server.url), {
      method: "POST",
      headers: { "content-type": "application/octet-stream" },
      body: stream,
      duplex: "half",
    } as RequestInit);

    expect(response.status).toBe(413);
    expect(handlerCalls).toBe(1);
  } finally {
    server.stop(true);
  }
});
