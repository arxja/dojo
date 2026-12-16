import { describe, it, expect } from "vitest";
import { Request, Response, Router, RouterTrie } from "./ts/main";

// ── helpers ────────────────────────────────────────────────

function makeReq(
  method: string,
  path: string,
  headers: Record<string, string> = {},
): Request {
  return { method, path, headers, params: {} };
}

function makeRes() {
  const captured = { statusCode: 200, body: "", ended: false };
  const res: Response = {
    statusCode: 200,
    end(body = "") {
      captured.body = body;
      captured.statusCode = res.statusCode;
      captured.ended = true;
    },
  };
  return { res, captured };
}

function run(
  app: Router,
  method: string,
  path: string,
  headers: Record<string, string> = {},
) {
  const { res, captured } = makeRes();
  app.handle(makeReq(method, path, headers), res);
  return captured;
}

// ── Router: routing ────────────────────────────────────────

describe("Router – routing", () => {
  it("matches a static GET route", () => {
    const app = new Router();
    app.get("/about", (_req, res) => res.end("About"));
    expect(run(app, "GET", "/about").body).toBe("About");
  });

  it("matches a static POST route", () => {
    const app = new Router();
    app.post("/submit", (_req, res) => res.end("submitted"));
    expect(run(app, "POST", "/submit").body).toBe("submitted");
  });

  it("exposes a dynamic param on req.params", () => {
    const app = new Router();
    app.get("/users/:id", (req, res) => res.end(`id=${req.params.id}`));
    expect(run(app, "GET", "/users/42").body).toBe("id=42");
  });

  it("exposes multiple dynamic params", () => {
    const app = new Router();
    app.get("/users/:id/posts/:postId", (req, res) =>
      res.end(`${req.params.id}/${req.params.postId}`),
    );
    expect(run(app, "GET", "/users/7/posts/99").body).toBe("7/99");
  });

  it("prefers a static segment over a dynamic one", () => {
    const app = new Router();
    app.get("/users/me", (_req, res) => res.end("me"));
    app.get("/users/:id", (req, res) => res.end(`id=${req.params.id}`));

    expect(run(app, "GET", "/users/me").body).toBe("me");
    expect(run(app, "GET", "/users/123").body).toBe("id=123");
  });

  it("returns 404 for an unknown path", () => {
    const app = new Router();
    app.get("/about", (_req, res) => res.end("About"));
    expect(run(app, "GET", "/nope").statusCode).toBe(404);
  });

  it("returns 405 when the path exists but the method doesn't", () => {
    const app = new Router();
    app.get("/about", (_req, res) => res.end("About"));
    expect(run(app, "POST", "/about").statusCode).toBe(405);
  });

  it("keeps GET and POST handlers on the same path", () => {
    const app = new Router();
    app.get("/x", (_req, res) => res.end("get"));
    app.post("/x", (_req, res) => res.end("post"));

    expect(run(app, "GET", "/x").body).toBe("get");
    expect(run(app, "POST", "/x").body).toBe("post");
  });
});

// ── Router: middleware ─────────────────────────────────────

describe("Router – middleware", () => {
  it("runs global middleware before the handler", () => {
    const order: string[] = [];
    const app = new Router();
    app.use((_req, _res, next) => {
      order.push("global");
      next();
    });
    app.get("/", (_req, res) => {
      order.push("handler");
      res.end("ok");
    });

    run(app, "GET", "/");
    expect(order).toEqual(["global", "handler"]);
  });

  it("runs path middleware only for matching paths", () => {
    const hits: string[] = [];
    const app = new Router();
    app.use("/api", (_req, _res, next) => {
      hits.push("api-mw");
      next();
    });
    app.get("/api/thing", (_req, res) => res.end("thing"));
    app.get("/other", (_req, res) => res.end("other"));

    run(app, "GET", "/api/thing");
    expect(hits).toEqual(["api-mw"]);

    hits.length = 0;
    run(app, "GET", "/other");
    expect(hits).toEqual([]);
  });

  it("path middleware is prefix-matched (parent applies to child routes)", () => {
    const hits: string[] = [];
    const app = new Router();
    app.use("/api", (_req, _res, next) => {
      hits.push("api");
      next();
    });
    app.use("/api/protected", (_req, _res, next) => {
      hits.push("protected");
      next();
    });
    app.get("/api/protected/data", (_req, res) => res.end("secret"));

    const out = run(app, "GET", "/api/protected/data");
    expect(hits).toEqual(["api", "protected"]);
    expect(out.body).toBe("secret");
  });

  it("middleware can short-circuit by not calling next()", () => {
    let handlerRan = false;
    const app = new Router();
    app.use("/api", (_req, res) => {
      res.statusCode = 401;
      res.end("Unauthorized");
    });
    app.get("/api/x", (_req, res) => {
      handlerRan = true;
      res.end("ok");
    });

    const out = run(app, "GET", "/api/x");
    expect(out.statusCode).toBe(401);
    expect(out.body).toBe("Unauthorized");
    expect(handlerRan).toBe(false);
  });

  it("middleware can pass an error to next() → 500", () => {
    const app = new Router();
    app.use((_req, _res, next) => next(new Error("boom")));
    app.get("/", (_req, res) => res.end("never"));
    expect(run(app, "GET", "/").statusCode).toBe(500);
  });

  it("global then path middleware run in order", () => {
    const order: string[] = [];
    const app = new Router();
    app.use((_req, _res, next) => {
      order.push("g1");
      next();
    });
    app.use((_req, _res, next) => {
      order.push("g2");
      next();
    });
    app.use("/api", (_req, _res, next) => {
      order.push("api");
      next();
    });
    app.get("/api/x", (_req, res) => {
      order.push("handler");
      res.end("ok");
    });

    run(app, "GET", "/api/x");
    expect(order).toEqual(["g1", "g2", "api", "handler"]);
  });

  it("req.params is set before the handler runs", () => {
    let seen: Record<string, string> | undefined;
    const app = new Router();
    app.get("/u/:id", (req, res) => {
      seen = { ...req.params };
      res.end("ok");
    });

    run(app, "GET", "/u/5");
    expect(seen).toEqual({ id: "5" });
  });
});

// ── Trie (unit) ────────────────────────────────────────────

describe("RouterTrie", () => {
  it("matches a static path", () => {
    const t = new RouterTrie<number>();
    t.insert("/a/b", 1);
    expect(t.match("/a/b")).toEqual({ values: [1], params: {} });
  });

  it("matches a dynamic segment and exposes params", () => {
    const t = new RouterTrie<string>();
    t.insert("/users/:id", "h");
    expect(t.match("/users/9")).toEqual({
      values: ["h"],
      params: { id: "9" },
    });
  });

  it("returns null for an unknown path", () => {
    const t = new RouterTrie<number>();
    t.insert("/a", 1);
    expect(t.match("/b")).toBeNull();
  });

  it("stores multiple values at the same node", () => {
    const t = new RouterTrie<string>();
    t.insert("/x", "get");
    t.insert("/x", "post");
    expect(t.match("/x")?.values).toEqual(["get", "post"]);
  });

  it("collect() returns every value along the path, root first", () => {
    const t = new RouterTrie<string>();
    t.insert("/api", "a");
    t.insert("/api/protected", "b");
    t.insert("/api/protected/data", "c");

    const out = t.collect("/api/protected/data/extra").map((m) => m.values);
    expect(out).toEqual([["a"], ["b"], ["c"]]);
  });

  it("collect() snapshots params per node", () => {
    const t = new RouterTrie<string>();
    t.insert("/u/:id", "at-id");
    t.insert("/u/:id/posts/:postId", "at-post");

    const out = t.collect("/u/1/posts/2");
    // First node must see only { id }, second must see { id, postId }.
    // If the trie shared one `params` object, both would show the final shape.
    expect(out[0]?.params).toEqual({ id: "1" });
    expect(out[1]?.params).toEqual({ id: "1", postId: "2" });
  });
});
