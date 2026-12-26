import { handleHorizonGet } from "@/lib/horizon/handlers";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return handleHorizonGet(req);
}
