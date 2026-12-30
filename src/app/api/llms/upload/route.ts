/**
 * app/api/llms/upload/route.ts
 * ----------------------------
 * Final step:
 *   1. Retrieve stored access token
 *   2. Upload the provided content to GHL Media Storage
 *   3. Create /llms.txt redirect rule (a failure is returned as redirectError)
 *   4. Delete older generated files, once the redirect points to the new one
 *
 * POST /api/llms/upload
 * Body: { locationId, content, domainId?, baseUrl? }
 */

import { after, NextRequest, NextResponse } from "next/server";
import { getActiveSession, handleApiError } from "@/lib/api-utils";
import { uploadLlmsTxt, cleanupOldLlmsFiles } from "@/lib/ghl/media";
import { tryCreateLlmsRedirect, type RedirectOutcome } from "@/lib/ghl/redirects";
import { getLlmsTxtFilename } from "@/lib/ghl/llms-generator";
import { describeError } from "@/lib/describe-error";

export const runtime = "nodejs";

interface UploadRequestBody {
  locationId: string;
  content: string;
  domainId?: string;
  baseUrl?: string;
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const body = (await request.json()) as Partial<UploadRequestBody>;
    const { locationId, content, domainId, baseUrl } = body;

    if (!content) {
      return NextResponse.json(
        { error: "content is required" },
        { status: 400 }
      );
    }

    const { session, errorResponse } = await getActiveSession(locationId);
    if (errorResponse) return errorResponse;

    const { accessToken, locationId: activeLocationId } = session!;





    // ── Step 1: Upload to GHL Media Storage ───────────────────────────────
    const fileName = getLlmsTxtFilename();
    const uploadResult = await uploadLlmsTxt(
      content,
      fileName,
      activeLocationId,
      accessToken
    );

    // ── Step 2: Create /llms.txt redirect ─────────────────────────────────
    let outcome: RedirectOutcome = { redirect: null, redirectError: null };
    const targetDomain = domainId || baseUrl;

    if (targetDomain) {
      outcome = await tryCreateLlmsRedirect(
        activeLocationId,
        targetDomain,
        uploadResult.fileUrl,
        accessToken
      );
    }

    // ── Step 3: Cleanup old files (after the response) ───────────────────
    // If the redirect failed, an older redirect may still use an older file.
    if (outcome.redirect) {
      after(() =>
        cleanupOldLlmsFiles(activeLocationId, accessToken, uploadResult.fileId).catch(
          (err) => console.error("[Upload] Cleanup error:", describeError(err))
        )
      );
    }

    return NextResponse.json({
      success: true,
      fileUrl: uploadResult.fileUrl,
      fileName: uploadResult.fileName,
      ...outcome,
    });
  } catch (error: unknown) {
    return handleApiError(error, "Upload failed");
  }
}
