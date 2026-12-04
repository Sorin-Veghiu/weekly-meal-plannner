import { createAuthenticator } from "./auth/createAuthenticator";
import type { Env } from "./env";
import { createApp } from "./http/app";
import { D1DocumentRepository } from "./repositories/D1DocumentRepository";
import { D1UserRepository } from "./repositories/D1UserRepository";
import { OpenFoodFactsLookup } from "./services/OpenFoodFactsLookup";
import { D1SpaceRepository } from "./repositories/D1SpaceRepository";
import { SpaceService } from "./services/SpaceService";
import { SyncService } from "./services/SyncService";

/** Composition root: the only place concrete classes are chosen. */
function build(env: Env) {
  const clock = { now: () => Date.now() };
  const users = new D1UserRepository(env.DB);
  const space = new SpaceService(users, new D1SpaceRepository(env.DB), clock);
  return createApp({
    authenticator: () => createAuthenticator(env),
    sync: new SyncService(users, new D1DocumentRepository(env.DB), clock, (u) => space.scopeOf(u)),
    space,
    nutrition: new OpenFoodFactsLookup(),
    clock
  });
}

let app: ReturnType<typeof build> | undefined;

export default {
  // Only /api/* reaches this Worker (see "run_worker_first"); everything else is served as static files.
  fetch(request: Request, env: Env, ctx: ExecutionContext): Response | Promise<Response> {
    app ??= build(env);
    return app.fetch(request, env, ctx);
  }
} satisfies ExportedHandler<Env>;
