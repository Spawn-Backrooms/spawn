import { syncCatalogToWorld, type SyncConfig } from "./sync";

type WorkerEnv = Env & Partial<Pick<SyncConfig, "SPAWN_TOKEN" | "SPAWN_GIT_AUTH">> & { SYNC_SECRET?: string };

const encoder = new TextEncoder();

async function constantTimeEqual(a: string, b: string): Promise<boolean> {
  const [da, db] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(a)),
    crypto.subtle.digest("SHA-256", encoder.encode(b)),
  ]);
  const ba = new Uint8Array(da);
  const bb = new Uint8Array(db);
  let diff = 0;
  for (let i = 0; i < ba.length; i++) diff |= ba[i] ^ bb[i];
  return diff === 0;
}

function extractBearer(header: string | null): string | null {
  if (!header) return null;
  const m = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return m ? m[1] : null;
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") {
      return Response.json({ ok: true, service: "spawn-lattice-sync" });
    }
    if (request.method === "POST" && url.pathname === "/sync") {
      if (!env.SYNC_SECRET) {
        return Response.json({ ok: false, error: "sync_secret_unconfigured" }, { status: 503 });
      }
      const token = extractBearer(request.headers.get("authorization"));
      if (!token || !(await constantTimeEqual(token, env.SYNC_SECRET))) {
        return Response.json({ ok: false, error: "unauthorized" }, { status: 401 });
      }
      const dryRun = url.searchParams.get("dry_run") === "1" || url.searchParams.get("dry_run") === "true";
      try {
        const report = await syncCatalogToWorld(env, { dryRun });
        console.log(JSON.stringify({ event: "lattice_sync", trigger: "http", ...report }));
        return Response.json(report);
      } catch (err) {
        const message = err instanceof Error ? err.message : "sync_failed";
        console.error(JSON.stringify({ event: "lattice_sync_error", trigger: "http", message }));
        return Response.json({ ok: false, error: message }, { status: 500 });
      }
    }
    return Response.json({ ok: false, error: "not_found" }, { status: 404 });
  },

  async scheduled(_controller: ScheduledController, env: WorkerEnv, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      syncCatalogToWorld(env, { dryRun: false })
        .then((report) => {
          console.log(JSON.stringify({ event: "lattice_sync", trigger: "cron", ...report }));
        })
        .catch((err) => {
          const message = err instanceof Error ? err.message : "sync_failed";
          console.error(JSON.stringify({ event: "lattice_sync_error", trigger: "cron", message }));
        }),
    );
  },
} satisfies ExportedHandler<WorkerEnv>;
