import { NextResponse } from "next/server";
import axios from "axios";
import { sessionStorage } from "@/lib/ghl/client";
import { describeError } from "@/lib/describe-error";

export interface SessionData {
  locationId: string;
  accessToken: string;
  locationName?: string;
  userId?: string;
  email?: string;
}

/** HighLevel sends strings, arrays or objects here. The dashboard can only show text. */
function toText(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === "string") return value;
  if (Array.isArray(value) && value.every((item) => typeof item === "string")) {
    return value.join(", ");
  }
  return JSON.stringify(value, null, 2);
}

/**
 * Wraps an API handler with standard error handling and formatting.
 */
export function handleApiError(
  error: unknown,
  defaultMessage = "API request failed",
): NextResponse {
  console.error("[API Error]", describeError(error));

  let status = 500;
  let message = defaultMessage;
  let details: string | null = null;

  if (axios.isAxiosError(error)) {
    const ghlError = error.response?.data;
    status = error.response?.status || 500;
    message =
      toText(ghlError?.message) || error.message || "External API error";
    details = toText(ghlError?.errors || ghlError);
  } else if (error instanceof Error) {
    message = error.message;
  }

  return NextResponse.json(
    {
      success: false,
      error: message,
      details: details,
    },
    { status },
  );
}

/**
 * Validates `locationId` and retrieves the active session.
 */
export async function getActiveSession(locationId?: string): Promise<{
  session?: SessionData;
  errorResponse?: NextResponse;
}> {
  if (!locationId) {
    return {
      errorResponse: NextResponse.json(
        { error: "locationId is required" },
        { status: 400 },
      ),
    };
  }

  const session = await sessionStorage.get(locationId);
  if (!session) {
    return {
      errorResponse: NextResponse.json(
        {
          error: "No active session for this location. Please re-authorize.",
          code: "SESSION_NOT_FOUND",
        },
        { status: 401 },
      ),
    };
  }

  return {
    session: {
      locationId: session.locationId,
      accessToken: session.accessToken,
      locationName: session.locationName,
      userId: session.userId,
      email: session.email,
    },
  };
}
