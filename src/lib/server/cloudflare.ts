import type { D1Like } from "@/lib/letter/repository";
import type { R2Like } from "./uploadStore";

/** Bindings declared in wrangler.jsonc. */
export interface CloudflareBindings {
  DB?: D1Like;
  AUDIO?: R2Like;
}

/**
 * The Worker's bindings when running on Cloudflare (or `wrangler`-backed
 * preview); null under plain `next dev`, where local stores are used.
 *
 * If R2 is not configured, adapt the existing D1 binding to the small R2
 * interface used by the upload store. This keeps user-imported audio durable
 * across Worker requests and devices without writing to the Worker filesystem.
 */
export async function cloudflareBindings(): Promise<CloudflareBindings | null> {
  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    const { env } = await getCloudflareContext({ async: true });
    const bindings = env as unknown as CloudflareBindings;
    if (bindings.AUDIO || !bindings.DB) return bindings;

    const { createD1AudioBucket } = await import("./d1AudioBucket");
    return { ...bindings, AUDIO: createD1AudioBucket(bindings.DB) };
  } catch {
    return null;
  }
}
