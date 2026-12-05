import { createAuthenticator } from "./auth/createAuthenticator";
import type { Env } from "./env";
import { createApp } from "./http/app";
import { D1DocumentRepository } from "./repositories/D1DocumentRepository";
import { D1UserRepository } from "./repositories/D1UserRepository";
import { OpenFoodFactsLookup } from "./services/OpenFoodFactsLookup";
import { D1SpaceRepository } from "./repositories/D1SpaceRepository";
import { SpaceService } from "./services/SpaceService";
import { D1PushRepository } from "./repositories/D1PushRepository";
import { PushService } from "./services/PushService";
import { WebPushSender } from "./push/WebPushSender";
import { D1ActivityRepository } from "./repositories/D1ActivityRepository";
import { ActivityService } from "./services/ActivityService";
import { SyncService } from "./services/SyncService";

/** Composition root: the only place concrete classes are chosen. */
function build(env: Env, origin: string) {
  const clock = { now: () => Date.now() };
  const users = new D1UserRepository(env.DB);
  const spaces = new D1SpaceRepository(env.DB);
  const space = new SpaceService(users, spaces, clock);
  const pushRepo = new D1PushRepository(env.DB);
  return createApp({
    authenticator: () => createAuthenticator(env),
    sync: new SyncService(users, new D1DocumentRepository(env.DB), clock, (u) => space.scopeOf(u)),
    space,
    push: new PushService(users, spaces, pushRepo, new WebPushSender(pushRepo, origin), clock),
    activity: new ActivityService(new D1ActivityRepository(env.DB), clock),
    nutrition: new OpenFoodFactsLookup(),
    clock
  });
}

let app: ReturnType<typeof build> | undefined;

export default {
  // Only /api/* reaches this Worker (see "run_worker_first"); everything else is served as static files.
  fetch(request: Request, env: Env, ctx: ExecutionContext): Response | Promise<Response> {
    app ??= build(env, new URL(request.url).origin);
    return app.fetch(request, env, ctx);
  }
} satisfies ExportedHandler<Env>;
