import { DurableObject } from "cloudflare:workers";
import { allowed, beat, probe, push, silent } from "./core.js";

/** One per Pi: remembers the last beat; its alarm goes off when the next one is overdue. */
export class Watch extends DurableObject {
  beat(body) {
    return beat(this.ctx.storage, body, Date.now());
  }
  alarm() {
    return silent(this.ctx.storage, () => probe(this.env), (data) => push(this.env, data, true), Date.now());
  }
}

export default {
  async fetch(req, env) {
    const path = new URL(req.url).pathname;
    if (req.method !== "POST" || (path !== "/beat" && path !== "/push")) return new Response(null, { status: 404 });
    if (!(await allowed(req.headers.get("authorization"), env.WATCH_KEY))) return new Response(null, { status: 401 });
    const body = await req.text().then((t) => (t.length > 8000 ? null : JSON.parse(t))).catch(() => null);
    if (path === "/beat") {
      if (!["up", "reboot", "shutdown"].includes(body?.state)) return new Response(null, { status: 400 });
      return Response.json(await env.WATCH.get(env.WATCH.idFromName("pi")).beat({ state: body.state, muted: body.muted === true }));
    }
    if (typeof body?.blob !== "string" || body.blob.length > 3800) return new Response(null, { status: 400 }); // Google takes 4 KB
    try {
      await push(env, { blob: body.blob }, body.urgent === true);
      return Response.json({});
    } catch (e) {
      console.log(String(e));
      return Response.json({ error: String(e.message ?? e) }, { status: 502 });
    }
  },
};
