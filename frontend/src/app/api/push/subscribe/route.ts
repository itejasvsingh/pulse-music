import { NextRequest, NextResponse } from "next/server";

export async function POST(req: NextRequest) {
  try {
    const { userId, subscription } = await req.json();
    
    if (!userId || !subscription) {
      return NextResponse.json({ error: "userId and subscription required" }, { status: 400 });
    }

    // Store subscription in Firestore
    // await admin.firestore().collection("pushSubscriptions").doc(userId).set({
    //   subscription,
    //   createdAt: FieldValue.serverTimestamp(),
    // });

    console.log("[Push] Subscription registered for user:", userId);
    
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[Push] Subscribe error:", err);
    return NextResponse.json({ error: "Failed to subscribe" }, { status: 500 });
  }
}