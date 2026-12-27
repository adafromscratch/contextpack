import { listFolders, createFolder } from "@/lib/db";
import { body, checkLocalOrigin, endpoint } from "@/lib/http";
import { folderName } from "@/lib/schema";
import { z } from "zod";

const createInput = z.strictObject({ name: folderName });

export function GET() {
  return endpoint(async () => Response.json(listFolders()));
}

export function POST(req: Request) {
  return endpoint(async () => {
    checkLocalOrigin(req);
    const { name } = await body(req, createInput);
    return Response.json(createFolder(name), { status: 201 });
  });
}
