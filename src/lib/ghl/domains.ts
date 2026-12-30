/**
 * lib/ghl/domains.ts
 * ------------------
 * Derives the list of domains connected to a GHL sub-account.
 *
 * GHL has no public /locations/{id}/domains endpoint.
 * Based on empirical testing, the only reliable public sources are:
 *
 *  1. redirect rules    — every redirect rule carries a connected domain
 *  2. funnels/websites  — attached to specific domains
 *  3. location.domain   — the branded domain (may be empty)
 *  4. location.website  — free text from the business profile
 *
 * Only 1 and 2 prove that a domain is connected. 3 and 4 are often hosted
 * elsewhere, so they are returned with `connected: false`: a redirect on a
 * domain that is not connected fails with "Domain does not exist".
 */

import { getGhlClient } from "./client";

export interface GHLDomain {
  id: string;
  domainName: string;
  /** False when the domain is only a guess from the business profile */
  connected: boolean;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Strips protocol and path — returns null for non-domain strings.
 * Keeps "www.": the platform treats www.example.com and example.com as
 * different domains.
 */
export function normalizeDomain(raw: string | undefined | null): string | null {
  if (!raw || typeof raw !== "string") return null;
  const s = raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "");
  // Must contain a dot to be a real domain
  return s.includes(".") ? s : null;
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Returns deduplicated domains for a location from multiple GHL sources.
 */
export async function fetchDomains(
  locationId: string,
  accessToken: string,
): Promise<GHLDomain[]> {
  const client = getGhlClient(accessToken);
  const seen = new Set<string>();
  const domains: GHLDomain[] = [];

  const add = (raw: string | undefined | null, connected: boolean) => {
    const host = normalizeDomain(raw);
    if (!host || seen.has(host)) return;
    seen.add(host);
    domains.push({ id: host, domainName: host, connected });
  };

  // 1. Redirect Rules
  try {
    let offset = 0;
    const limit = 20;

    while (true) {
      const rdrResp = await client.get("/funnels/lookup/redirect/list", {
        params: { locationId, limit, offset },
      });
      const page: Array<{ domain?: string; deleted?: boolean }> =
        rdrResp.data?.data ?? rdrResp.data?.redirects ?? [];

      for (const r of page) {
        if (!r.deleted && r.domain) add(r.domain, true);
      }

      if (page.length < limit) break;
      offset += limit;
    }
  } catch (err) {
    // Silent fail for redirects
  }

  // 2. Funnels & Websites
  try {
    const funnelsResp = await client.get("/funnels/funnel/list", {
      params: { locationId },
    });
    const funnels = funnelsResp.data?.funnels ?? [];
    for (const f of funnels) {
      add(f.domain || f.domainId, true);
    }
  } catch (err) {
    // Silent fail for funnels
  }

  // 3. Direct Domain List (if available in future/with more scopes)
  try {
    const domainsResp = await client.get("/funnels/lookup/domain/list", {
      params: { locationId },
    });
    const direct = domainsResp.data?.data ?? domainsResp.data?.domains ?? [];
    for (const d of direct) {
      const name = typeof d === "string" ? d : (d.domainName || d.domain || d.name);
      add(name, true);
    }
  } catch (err) {
    // Silent fail for domain list
  }

  // 4. Location Profile — last, so a connected domain is never marked as a guess
  try {
    const locResp = await client.get(`/locations/${locationId}`);
    const loc = locResp.data?.location;
    add(loc?.domain, false);
    add(loc?.website, false);
  } catch (err) {
    // Silent fail for location info
  }

  return domains;
}

/**
 * Finds a domain entry by matching a domain name string.
 */
export async function findDomainIdByName(
  locationId: string,
  domainName: string,
  accessToken: string,
): Promise<string | null> {
  const domains = await fetchDomains(locationId, accessToken);
  const normalized = normalizeDomain(domainName) ?? "";

  const match = domains.find(
    (d) => d.domainName === normalized || normalized.endsWith(d.domainName),
  );

  return match ? match.id : null;
}
