export type HttpMethods =
  | "GET"
  | "POST"
  | "PUT"
  | "DELETE"
  | "PATCH"
  | "OPTIONS"
  | "HEAD";

export interface Request {
  method: string;
  path: string;
  headers: Record<string, string | undefined>;
  params: Record<string, string>;
  user?: { id: number; name: string };
}

export interface Response {
  statusCode: number;
  end(body?: string): void;
}

export type NextFunction = (err?: unknown) => void;

export type Middleware = (
  req: Request,
  res: Response,
  next: NextFunction,
) => void;
export type RouteHandler = (req: Request, res: Response) => void;

class TrieNode<T> {
  children = new Map<string, TrieNode<T>>();
  values: T[] = [];
  paramName: string | null = null;
  isDynamic = false;
}

export interface TrieMatch<T> {
  values: T[];
  params: Record<string, string>;
}

export class RouterTrie<T> {
  private root = new TrieNode<T>();

  insert(pattern: string, value: T): void {
    let node = this.root;
    for (const segment of parsePath(pattern)) {
      const isDynamic = segment.startsWith(":");
      const key = isDynamic ? ":" : segment;

      let child = node.children.get(key);
      if (!child) {
        child = new TrieNode<T>();
        child.isDynamic = isDynamic;
        child.paramName = isDynamic ? segment.slice(1) : null;
        node.children.set(key, child);
      }
      node = child;
    }
    node.values.push(value);
  }

  /** Full match: only succeeds if the path ends at a node with values. */
  match(path: string): TrieMatch<T> | null {
    const { node, params } = this.walk(path);
    if (!node || node.values.length === 0) return null;
    return { values: node.values, params };
  }

  /** Prefix match: collect every node's values along the way (for middleware). */
  collect(path: string): TrieMatch<T>[] {
    const results: TrieMatch<T>[] = [];
    const params: Record<string, string> = {};
    let node: TrieNode<T> = this.root;

    if (node.values.length)
      results.push({ values: node.values, params: { ...params } });

    for (const segment of parsePath(path)) {
      if (!node) break;
      const next = node.children.get(segment) ?? node.children.get(":");
      if (!next) break;
      if (next.isDynamic && next.paramName) params[next.paramName] = segment;
      node = next;
      if (node.values.length)
        results.push({ values: node.values, params: { ...params } });
    }
    return results;
  }

  private walk(path: string): {
    node: TrieNode<T> | undefined;
    params: Record<string, string>;
  } {
    const params: Record<string, string> = {};
    let node: TrieNode<T> = this.root; 
    for (const segment of parsePath(path)) {
      if (!node) return { node: undefined, params };
      const next = node.children.get(segment) ?? node.children.get(":");
      if (!next) return { node: undefined, params };
      if (next.isDynamic && next.paramName) params[next.paramName] = segment;
      node = next;
    }
    return { node, params };
  }
}

export function parsePath(path: string): string[] {
  return path.split("/").filter((s) => s.length > 0);
}

export interface RouteRecord {
  method: string;
  handler: RouteHandler;
}

type Found =
  | { kind: "ok"; record: RouteRecord; params: Record<string, string> }
  | { kind: "not-found" }
  | { kind: "method-not-allowed"; allowed: string[] };

export class Router {
  private routes = new RouterTrie<RouteRecord>();
  private pathMiddleware = new RouterTrie<Middleware>();
  private globalMiddleware: Middleware[] = [];

  use(fn: Middleware): void;
  use(path: string, fn: Middleware): void;
  use(pathOrFn: string | Middleware, fn?: Middleware): void {
    if (typeof pathOrFn === "function") {
      this.globalMiddleware.push(pathOrFn);
    } else if (typeof fn === "function") {
      this.pathMiddleware.insert(pathOrFn, fn);
    }
  }

  get(path: string, handler: RouteHandler): void {
    this.add("GET", path, handler);
  }
  post(path: string, handler: RouteHandler): void {
    this.add("POST", path, handler);
  }

  private add(method: string, path: string, handler: RouteHandler): void {
    this.routes.insert(path, { method, handler });
  }

  private find(path: string, method: string): Found {
    const match = this.routes.match(path);
    if (!match) return { kind: "not-found" };
    const record = match.values.find((r) => r.method === method);
    if (!record)
      return {
        kind: "method-not-allowed",
        allowed: match.values.map((r) => r.method),
      };
    return { kind: "ok", record, params: match.params };
  }

  handle(req: Request, res: Response): void {
    req.params = {};
    const found = this.find(req.path, req.method);

    const chain: Middleware[] = [
      ...this.globalMiddleware,
      ...this.pathMiddleware.collect(req.path).flatMap((m) => m.values),
    ];

    const run = (i: number, err?: unknown): void => {
      if (err) {
        res.statusCode = 500;
        res.end("Internal Server Error");
        return;
      }
      if (i < chain.length) {
        chain[i]!(req, res, (e) => run(i + 1, e));
        return;
      }
      if (found.kind === "not-found") {
        res.statusCode = 404;
        res.end("404 Not Found");
        return;
      }
      if (found.kind === "method-not-allowed") {
        res.statusCode = 405;
        res.end("405 Method Not Allowed");
        return;
      }
      req.params = found.params;
      found.record.handler(req, res);
    };

    run(0);
  }
}

const app = new Router();

app.use((req, _res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.path}`);
  next();
});

app.use("/api/protected", (req, res, next) => {
  if (!req.headers.authorization) {
    res.statusCode = 401;
    res.end("Unauthorized");
    return;
  }
  req.user = { id: 1, name: "John" };
  next();
});

app.get("/", (_req, res) => res.end("Home Page"));
app.get("/about", (_req, res) => res.end("About Page"));
app.get("/users/:id", (req, res) => res.end(`User Profile: ${req.params.id}`));
app.get("/users/:id/posts/:postId", (req, res) =>
  res.end(`User ${req.params.id}, Post ${req.params.postId}`));
app.get("/api/protected", (req, res) => res.end(`Protected data for ${req.user?.name}`));

function simulate(method: string, path: string, headers: Record<string, string> = {}) {
  const req: Request = { method, path, headers, params: {} };
  const res: Response = {
    statusCode: 200,
    end: (data = "") => console.log(`${res.statusCode} -> ${data}`),
  };
  app.handle(req, res);
}

simulate("GET", "/");
simulate("GET", "/about");
simulate("GET", "/users/123");
simulate("GET", "/users/456/posts/789");
simulate("GET", "/api/protected", { authorization: "Bearer token" });
simulate("GET", "/api/protected");          // 401
simulate("POST", "/about");                 // 405
simulate("GET", "/nonexistent");   