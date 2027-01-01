export const runtime = "nodejs";

import { NextResponse } from "next/server";
import { HfImportError, importFromHuggingFace, parseHfModelId } from "@/lib/catalogs/hf-config";

/** Returns the mapped fields for the form to show; nothing is saved here. */
export async function POST(req: Request) {
  const body = await req.json().catch(() => null) as { modelId?: unknown } | null;
  const id = typeof body?.modelId === "string" ? parseHfModelId(body.modelId) : null;
  if (!id) {
    return NextResponse.json({ error: "Enter a Hugging Face model id such as deepseek-ai/DeepSeek-V3." }, { status: 400 });
  }
  try {
    return NextResponse.json({ model: await importFromHuggingFace(id) });
  } catch (err) {
    const error = err instanceof HfImportError ? err.message : "Import failed.";
    return NextResponse.json({ error }, { status: 422 });
  }
}
