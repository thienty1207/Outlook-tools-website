import { timingSafeEqual } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { initialAdminSchema } from "@brt/contracts";
import { createDatabase } from "@brt/db";
import { createAdminAccountService } from "./admin-accounts";
import { createIdentity } from "./auth";
import { parseEnvironment } from "./config/env";

async function readHidden(prompt: string): Promise<string> {
  if (!stdin.isTTY || typeof stdin.setRawMode !== "function") {
    throw new Error("Run this command from an interactive terminal so the password stays hidden.");
  }
  stdout.write(prompt);
  stdin.setRawMode(true);
  stdin.resume();
  return await new Promise<string>((resolve, reject) => {
    let value = "";
    const onData = (chunk: Buffer) => {
      for (const character of chunk.toString("utf8")) {
        if (character === "\u0003") {
          cleanup();
          stdout.write("\r\n");
          reject(new Error("Cancelled."));
          return;
        }
        if (character === "\r" || character === "\n") {
          cleanup();
          stdout.write("\r\n");
          resolve(value);
          return;
        }
        if (character === "\u007f" || character === "\b") {
          value = [...value].slice(0, -1).join("");
        } else if (character >= " ") {
          value += character;
        }
      }
    };
    const cleanup = () => {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
    };
    stdin.on("data", onData);
  });
}

async function main(): Promise<void> {
  let database: ReturnType<typeof createDatabase> | undefined;
  try {
    const environment = parseEnvironment();
    if (!environment.DATABASE_URL) throw new Error("DATABASE_URL is required.");
    if (!environment.AUTH_SECRET || environment.AUTH_SECRET.length < 32) {
      throw new Error("AUTH_SECRET must contain at least 32 characters.");
    }
    const terminal = createInterface({ input: stdin, output: stdout });
    const name = await terminal.question("Administrator display name: ");
    const email = await terminal.question("Administrator email: ");
    terminal.close();
    const password = await readHidden("Administrator password (16+ characters, hidden): ");
    const confirmation = await readHidden("Confirm password (hidden): ");
    const passwordLength = [...password].length;
    if (passwordLength < 16 || passwordLength > 128) {
      throw new Error("Use a 16–128 character password for this bootstrap.");
    }
    const left = Buffer.from(password);
    const right = Buffer.from(confirmation);
    if (left.length !== right.length || !timingSafeEqual(left, right)) {
      throw new Error("Passwords do not match.");
    }
    const parsed = initialAdminSchema.safeParse({ name, email, password });
    if (!parsed.success) throw new Error("Enter a valid name, email, and 16–128 character password.");

    database = createDatabase(environment.DATABASE_URL);
    const identity = createIdentity(database.db, environment);
    const service = createAdminAccountService(database.client, {
      hash: async (secret) => (await identity.$context).password.hash(secret),
    });
    await service.provisionInitialAdmin(parsed.data);
    console.info("Initial administrator created. The bootstrap is now closed while any user record exists.");
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown provisioning error.";
    console.error(`Initial administrator provisioning failed: ${message}`);
    process.exitCode = 1;
  } finally {
    await database?.close();
  }
}

if (import.meta.main) await main();
