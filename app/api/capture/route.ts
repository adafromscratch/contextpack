import { body, checkLocalOrigin, endpoint } from "@/lib/http";
import { capture } from "@/lib/capture";
import { captureInput } from "@/lib/schema";

export function POST(req: Request) {
  return endpoint(async () => {
    checkLocalOrigin(req);
    const result = await capture(await body(req, captureInput, 300_000));
    return Response.json(result.source, { status: result.duplicate ? 200 : 201 });
  });
}
