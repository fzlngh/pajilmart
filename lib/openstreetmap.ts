interface Coordinates {
  latitude: number;
  longitude: number;
}

export interface AddressSearchResult {
  place_id: string;
  address: string;
  latitude: number;
  longitude: number;
  city: string;
  postal_code: string;
}

interface NominatimResult {
  osm_type?: unknown;
  osm_id?: unknown;
  display_name?: unknown;
  lat?: unknown;
  lon?: unknown;
  address?: {
    city?: unknown;
    town?: unknown;
    village?: unknown;
    municipality?: unknown;
    county?: unknown;
    postcode?: unknown;
  };
}

const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
const OSRM_URL = "https://router.project-osrm.org/route/v1/driving";
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;
const MIN_SEARCH_INTERVAL_MS = 1_100;

const searchCache = new Map<string, { expiresAt: number; results: AddressSearchResult[] }>();
let searchQueue: Promise<void> = Promise.resolve();
let lastSearchAt = 0;

function asNonEmptyString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function appUserAgent(): string {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
  return appUrl
    ? `Pajilmart/1.0 (${appUrl}; address search)`
    : "Pajilmart/1.0 (address search)";
}

async function fetchNominatim(query: string): Promise<NominatimResult[]> {
  const url = new URL(NOMINATIM_URL);
  url.searchParams.set("q", query);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("countrycodes", "id");
  url.searchParams.set("limit", "6");

  const request = searchQueue.then(async () => {
    const waitMs = Math.max(0, lastSearchAt + MIN_SEARCH_INTERVAL_MS - Date.now());
    if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
    lastSearchAt = Date.now();

    const response = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": appUserAgent(),
      },
      signal: AbortSignal.timeout(8_000),
      cache: "no-store",
    });
    if (!response.ok) {
      throw new Error(`Layanan pencarian OpenStreetMap gagal (HTTP ${response.status}).`);
    }

    const result: unknown = await response.json();
    if (!Array.isArray(result)) throw new Error("Respons pencarian OpenStreetMap tidak valid.");
    return result as NominatimResult[];
  });
  searchQueue = request.then(() => undefined, () => undefined);
  return request;
}

export async function searchAddresses(query: string): Promise<AddressSearchResult[]> {
  const normalizedQuery = query.trim().replace(/\s+/g, " ").toLocaleLowerCase("id-ID");
  const cached = searchCache.get(normalizedQuery);
  if (cached && cached.expiresAt > Date.now()) return cached.results;
  if (cached) searchCache.delete(normalizedQuery);

  const matches = await fetchNominatim(query.trim());
  const results = matches.flatMap((match): AddressSearchResult[] => {
    const latitude = Number(match.lat);
    const longitude = Number(match.lon);
    const osmType = asNonEmptyString(match.osm_type);
    const osmId = match.osm_id;
    const address = asNonEmptyString(match.display_name);
    if (
      !address ||
      !osmType ||
      (typeof osmId !== "number" && typeof osmId !== "string") ||
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180
    ) {
      return [];
    }

    const addressParts = match.address;
    return [{
      place_id: `${osmType}:${osmId}`,
      address,
      latitude,
      longitude,
      city:
        asNonEmptyString(addressParts?.city) ||
        asNonEmptyString(addressParts?.town) ||
        asNonEmptyString(addressParts?.village) ||
        asNonEmptyString(addressParts?.municipality) ||
        asNonEmptyString(addressParts?.county),
      postal_code: asNonEmptyString(addressParts?.postcode),
    }];
  });

  if (searchCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = searchCache.keys().next().value;
    if (oldestKey) searchCache.delete(oldestKey);
  }
  searchCache.set(normalizedQuery, { expiresAt: Date.now() + CACHE_TTL_MS, results });
  return results;
}

export async function drivingDistanceMeters(
  origin: Coordinates,
  destination: Coordinates
): Promise<{ distanceMeters: number; duration: string | null }> {
  const coordinates = [origin, destination]
    .map(({ latitude, longitude }) => `${longitude},${latitude}`)
    .join(";");
  const response = await fetch(`${OSRM_URL}/${coordinates}?overview=false&steps=false`, {
    headers: { "User-Agent": appUserAgent() },
    signal: AbortSignal.timeout(8_000),
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`Layanan rute OpenStreetMap gagal (HTTP ${response.status}).`);
  }
  const result: unknown = await response.json();
  if (!result || typeof result !== "object" || !("code" in result) || result.code !== "Ok") {
    throw new Error("Rute berkendara ke alamat tersebut tidak ditemukan.");
  }
  if (!("routes" in result) || !Array.isArray(result.routes)) {
    throw new Error("Respons rute OpenStreetMap tidak valid.");
  }

  const route: unknown = result.routes[0];
  if (!route || typeof route !== "object" || !("distance" in route)) {
    throw new Error("Rute berkendara ke alamat tersebut tidak ditemukan.");
  }

  const distanceMeters = Number(route.distance);
  if (!Number.isFinite(distanceMeters) || distanceMeters <= 0) {
    throw new Error("Layanan rute OpenStreetMap mengembalikan jarak yang tidak valid.");
  }
  const durationSeconds = "duration" in route ? Number(route.duration) : NaN;
  return {
    distanceMeters,
    duration: Number.isFinite(durationSeconds) ? `${Math.round(durationSeconds)}s` : null,
  };
}
