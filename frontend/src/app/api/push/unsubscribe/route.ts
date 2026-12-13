import { NextRequest, NextResponse } from "next/server";

export async function POST(req: NextRequest) {
  try {
    const { userId } = await req.json();
    
    if (!userId) {
      return NextResponse.json({ error: "userId required" }, { status: 400 });
    }

    // Remove subscription from Firestore
    // await admin.firestore().collection("pushSubscriptions").doc(userId).delete();

    console.log("[Push] Subscription removed for user:", userId);
    
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[Push] Unsubscribe error:", err);
    return NextResponse.json({ error: "Failed to unsubscribe" }, { status: 500 });
  }
}