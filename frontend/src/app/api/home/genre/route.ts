import { NextRequest, NextResponse } from "next/server";
import { getDiscoverCategory } from "@/lib/discover";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id")?.trim() ?? "";
  if (!id) {
    return NextResponse.json({ error: "Missing genre 'id'" }, { status: 400 });
  }
  try {
    const data = await getDiscoverCategory(id);
    return NextResponse.json(data);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to load category";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
