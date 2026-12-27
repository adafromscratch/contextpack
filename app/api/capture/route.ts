import { z } from "zod";
import { failure, Problem, body, endpoint } from "@/lib/http";
import { capture } from "@/lib/capture";
import { captureInput } from "@/lib/schema";

export { body, endpoint, failure, Problem };

export function POST(req: Request) {
  return endpoint(async () => {
    const result = await capture(await body(req, captureInput));
    return Response.json(result.source, { status: result.duplicate ? 200 : 201 });
  });
}
