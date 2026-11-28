import { defineCloudflareConfig } from "@opennextjs/cloudflare";

/**
 * This Worker currently runs with D1 and static assets only.
 * Audio uploads use the D1 chunk store when no AUDIO R2 binding exists.
 * Keep the OpenNext incremental cache optional so production does not
 * require an R2 cache bucket merely to boot or serve letters.
 */
export default defineCloudflareConfig({});
