import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

// shared/ and data/ sit beside frontend/, so widen the root Next compiles from.
export default { turbopack: { root }, outputFileTracingRoot: root };
