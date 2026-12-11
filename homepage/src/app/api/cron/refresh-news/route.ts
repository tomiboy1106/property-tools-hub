import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { isAuthorizedCronRequest } from "@/lib/cron-auth";
import { refreshRealEstateNews } from "@/lib/real-estate-news";

export async function GET(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return new Response("Unauthorized", { status: 401 });
  }

  const result = await refreshRealEstateNews();
  const stored = result.storage === "written";
  if (stored) {
    revalidatePath("/");
  }

  const payload = {
    ...result,
    ok: stored && !result.stale,
    stored,
    revalidated: stored,
  };
  const log = JSON.stringify({ event: "news-refresh", ...payload });
  if (!payload.ok || result.sources.some((source) => source.error)) {
    console.warn(log);
  } else {
    console.info(log);
  }

  return NextResponse.json(payload, { status: payload.ok ? 200 : 503 });
}
