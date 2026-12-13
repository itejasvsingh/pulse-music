import { NextRequest, NextResponse } from "next/server";

export async function POST(req: NextRequest) {
  try {
    const { token } = await req.json();
    
    if (!token) {
      return NextResponse.json({ error: "Token required" }, { status: 400 });
    }

    // In production, associate token with user in Firestore
    // await admin.firestore().collection("fcmTokens").doc(token).set({
    //   userId: currentUser.uid,
    //   updatedAt: FieldValue.serverTimestamp(),
    // });

    console.log("[Push] Token received:", token.substring(0, 20) + "...");
    
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[Push] Token error:", err);
    return NextResponse.json({ error: "Failed to process token" }, { status: 500 });
  }
}