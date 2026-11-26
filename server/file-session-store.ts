import { randomUUID } from "crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "fs/promises";
import session, { type SessionData } from "express-session";
import { resolve } from "path";

type StoreCallback = (error?: unknown) => void;
type GetCallback = (error: unknown, value?: SessionData | null) => void;

export class FileSessionStore extends session.Store {
  private readonly directory: string;

  constructor() {
    super();
    this.directory = resolve(process.env.RESUMEHUB_DATA_DIR || resolve(process.cwd(), ".resumehub-data"), "sessions");
  }

  private sessionPath(sessionId: string) {
    if (!/^[A-Za-z0-9_-]+$/.test(sessionId)) {
      throw new Error("Invalid session identifier.");
    }
    return resolve(this.directory, `${sessionId}.json`);
  }

  private async write(sessionId: string, value: SessionData) {
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    const path = this.sessionPath(sessionId);
    const temporaryPath = `${path}.${randomUUID()}.tmp`;
    await writeFile(temporaryPath, JSON.stringify(value), { encoding: "utf8", mode: 0o600 });
    try {
      await rename(temporaryPath, path);
    } catch (error) {
      await unlink(temporaryPath);
      throw error;
    }
  }

  get(sessionId: string, callback: GetCallback) {
    void (async () => {
      try {
        const content = await readFile(this.sessionPath(sessionId), "utf8");
        const value = JSON.parse(content) as SessionData;
        const expires = value.cookie?.expires ? new Date(value.cookie.expires).getTime() : undefined;
        if (expires !== undefined && expires <= Date.now()) {
          await unlink(this.sessionPath(sessionId));
          callback(null, null);
          return;
        }
        callback(null, value);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
          callback(null, null);
          return;
        }
        callback(error);
      }
    })();
  }

  set(sessionId: string, value: SessionData, callback?: StoreCallback) {
    void this.write(sessionId, value).then(
      () => callback?.(),
      (error: unknown) => callback?.(error),
    );
  }

  touch(sessionId: string, value: SessionData, callback?: StoreCallback) {
    this.set(sessionId, value, callback);
  }

  destroy(sessionId: string, callback?: StoreCallback) {
    void unlink(this.sessionPath(sessionId)).then(
      () => callback?.(),
      (error: unknown) => {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
          callback?.();
          return;
        }
        callback?.(error);
      },
    );
  }
}
