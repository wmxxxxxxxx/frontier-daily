import { handleHorizonConfigPut } from "@/lib/horizon/handlers";

export const dynamic = "force-dynamic";

export async function PUT(req: Request) {
  return handleHorizonConfigPut(req);
}
