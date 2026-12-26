import { handleHorizonRecommendPost } from "@/lib/horizon/handlers";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  return handleHorizonRecommendPost(req);
}
