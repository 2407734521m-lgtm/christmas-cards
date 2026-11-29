import { toPublicLetter } from "@/lib/letter/delivery";
import { getLetterRepository } from "@/lib/server/letterStore";
import { fail, ok, toErrorResponse } from "@/lib/server/http";

type Context = { params: Promise<{ id: string }> };

const REFUSALS = {
  "not-found": ["找不到这封信", 404],
  "not-delivered": ["这封信还在路上", 409],
  recalled: ["这封信已被寄件人撤回", 410],
  "limit-reached": ["这封信已达到打开次数上限", 410],
  expired: ["这封信已超过有效期", 410],
} as const;

/** Open the sealed letter; the successful request consumes exactly one view. */
export async function POST(_request: Request, { params }: Context): Promise<Response> {
  try {
    const { id } = await params;
    const now = new Date();
    const result = await (await getLetterRepository()).markOpened(id, now);
    if (!result.ok) {
      const [message, status] = REFUSALS[result.reason];
      return fail(message, status);
    }
    return ok(toPublicLetter(result.letter, now, true));
  } catch (error) {
    return toErrorResponse(error, "POST /api/letters/:id/opened");
  }
}
