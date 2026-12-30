/**
 * lib/ghl/redirects.ts
 * ---------------------
 * Creates a 301 redirect rule via the GHL Funnels Redirect API.
 * Maps  yourdomain.com/llms.txt  →  <hosted file URL>
 *
 * Endpoint: POST /funnels/lookup/redirect
 */

import axios from "axios";
import { describeError } from "@/lib/describe-error";
import { getGhlClient } from "./client";
import { normalizeDomain } from "./domains";

export interface RedirectResult {
  id?: string;
  locationId: string;
  path: string;
  targetUrl: string;
}

export interface GHLRedirect {
  _id?: string;
  id?: string;
  path: string;
  domain: string;
}

export interface RedirectOutcome {
  redirect: RedirectResult | null;
  redirectError: {
    domain: string;
    message: string;
    domainNotConnected: boolean;
  } | null;
}

interface GHLErrorResponse {
  message?: string | string[];
}

/**
 * Creates (or updates) a redirect rule that maps /llms.txt to the
 * hosted file URL so visitors and crawlers resolve it correctly.
 */
export async function createLlmsRedirect(
  locationId: string,
  domainName: string,
  targetUrl: string,
  accessToken: string
): Promise<RedirectResult> {
  const client = getGhlClient(accessToken);
  const cleanDomain = normalizeDomain(domainName) ?? domainName;
  const payload = {
    locationId,
    domain: cleanDomain,
    path: "/llms.txt",
    target: targetUrl,
    action: "url",
  };

  try {
    const resp = await client.post("/funnels/lookup/redirect", payload);

    return {
      id: resp.data?.id,
      locationId,
      path: "/llms.txt",
      targetUrl,
    };
  } catch (error: unknown) {
    if (axios.isAxiosError(error)) {
      const errorData = error.response?.data as GHLErrorResponse | undefined;
      const allMessages = JSON.stringify(errorData).toLowerCase();
      const isDuplicate = allMessages.includes("already exists");
      const status = error.response?.status;

      if ((status === 400 || status === 422) && isDuplicate) {
        let existing: GHLRedirect | undefined;
        let similar: GHLRedirect | undefined;
        let currentOffset = 0;
        let hasMore = true;

        while (hasMore) {
          const listResp = await client.get("/funnels/lookup/redirect/list", {
            params: { locationId, limit: 20, offset: currentOffset },
          });

          // GHL actually returns the array inside `data`, not `redirects`
          const redirects: GHLRedirect[] = listResp.data?.data || listResp.data?.redirects || [];
          
          if (redirects.length === 0) break;

          // GHL sometimes strips leading slashes
          const llmsRules = redirects.filter(
            (r) => r.path === "/llms.txt" || r.path === "llms.txt",
          );
          existing = llmsRules.find(
            (r) => normalizeDomain(r.domain) === cleanDomain,
          );
          // Used only without an exact match, in case GHL formats the domain differently
          similar ??= llmsRules.find((r) => r.domain?.includes(cleanDomain));

          if (existing) break;

          currentOffset += 20;
          if (redirects.length < 20) hasMore = false;
        }

        existing ??= similar;

        if (existing) {
          const redirectId = existing._id || existing.id;
          await client.patch(
            `/funnels/lookup/redirect/${redirectId}`,
            {
              locationId,
              target: targetUrl,
              action: "url",
            }
          );

          return {
            id: redirectId,
            locationId,
            path: "/llms.txt",
            targetUrl,
          };
        } else {
          console.warn("[Redirect] Could not find the existing rule in the URL redirects list. It might be attached directly to a Funnel or Website page.");
          throw new Error("Conflict: The path '/llms.txt' is currently being used by a Funnel or Website page in your account. Please delete or rename that page's path in the dashboard so we can create the redirect.");
        }
      }
    }
    throw error;
  }
}

/**
 * Creates the redirect without throwing. By this point the file is already
 * uploaded, so a redirect problem must not be reported as a failed upload.
 */
export async function tryCreateLlmsRedirect(
  locationId: string,
  domainName: string,
  targetUrl: string,
  accessToken: string,
): Promise<RedirectOutcome> {
  try {
    const redirect = await createLlmsRedirect(
      locationId,
      domainName,
      targetUrl,
      accessToken,
    );
    return { redirect, redirectError: null };
  } catch (error: unknown) {
    console.error("[Redirect] Could not create redirect:", describeError(error));

    const apiMessage = axios.isAxiosError(error)
      ? (error.response?.data as GHLErrorResponse | undefined)?.message
      : undefined;
    const message =
      (Array.isArray(apiMessage) ? apiMessage.join(", ") : apiMessage) ||
      (error instanceof Error ? error.message : "Unknown error");

    return {
      redirect: null,
      redirectError: {
        domain: normalizeDomain(domainName) ?? domainName,
        message,
        domainNotConnected: message.toLowerCase().includes("domain does not exist"),
      },
    };
  }
}
