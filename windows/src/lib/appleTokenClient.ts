// Usage: load the account catalog and quote media with the saved AppleToken key.
import { buildPayload } from "./payload";
import { dataURI } from "./imageEncoding";
import { FALClientLike, StatusUpdate, sleep } from "./falClient";
import { readTextIfExists, httpFetch } from "./platform";
import { AppleTokenCatalogModel, JSONValue, MediaFile, ModelSpec } from "./types";

async function providerFetch(path: string, init: RequestInit): Promise<Response> {
  if (!path.startsWith("/") || path.startsWith("//")) throw new Error("Invalid AppleToken route");
  const key = await readTextIfExists("appletoken_key");
  if (!key) throw new Error("Add your AppleToken API key in Settings.");
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");
  headers.set("User-Agent", "FALStudio/1.5");
  headers.set("Authorization", "Bearer " + key);
  return httpFetch("https://appletoken.app/v2" + path, { ...init, headers });
}

const APPLETOKEN_PREFIX = "appletoken:";
const APPLETOKEN_VIDEO_PREFIX = "appletoken:video:";
const APPLETOKEN_IMAGE_PREFIX = "appletoken:image:";
const ASSET_POLL_MS = 3_000;
const JOB_POLL_MS = 5_000;
const ASSET_TIMEOUT_MS = 120_000;
const JOB_TIMEOUT_MS = 1_800_000;

export interface AppleTokenQuote {
  quoteID: string | null;
  price: number;
  available: number;
  estimated: boolean;
  expiresAt: string;
}

export interface GenerationApproval {
  quoteID: string | null;
  quotedPrice: number;
}

export interface AppleTokenAsset {
  id: string;
  reference: string;
  status: "active";
  type: "image" | "video" | "audio";
}

export interface AppleTokenAssetRecord {
  id: string;
  reference: string;
  status: "processing" | "active" | "failed";
  type: "image" | "video" | "audio";
  name: string;
  sha256: string | null;
  bytes: number | null;
  createdAt: number | null;
}

/** Read the models enabled for this AppleToken account. The response is
 * normalized here so the UI catalog never has to trust unknown API shapes. */
export async function listAppleTokenModels(
  signal: AbortSignal
): Promise<AppleTokenCatalogModel[]> {
  const response = await requestJSON("/models", { signal });
  if (!Array.isArray(response.data)) {
    throw new Error("AppleToken returned an unreadable model list.");
  }

  const models: AppleTokenCatalogModel[] = [];
  for (const value of response.data) {
    if (typeof value !== "object" || value === null || Array.isArray(value)) continue;
    const id = value.id;
    const modality = value.modality;
    if (
      typeof id !== "string" ||
      (modality !== "image" && modality !== "video" && modality !== "text")
    ) continue;

    if ((value.status && value.status !== "active") || objectValue(value.availability).state === "unavailable") continue;
    const constraints = objectValue(value.constraints);
    const pricing = objectValue(value.pricing);
    const formats = stringArray(constraints.responseFormats);
    if (modality === "image" && !formats?.some(f => f === "url" || f === "b64_json")) continue;
    const ref = typeof value.ref === "string" ? value.ref : id;
    if (/lip-sync|face-recognition|avatar|motion-control|tts|identify-face|vcube-video-|video-upscale/i.test(ref)) continue;
    models.push({
      ref,
      id,
      label: typeof value.label === "string" && value.label.trim()
        ? value.label.trim()
        : id,
      modality,
      constraints: {
        responseFormats: formats,
        sizes: stringArray(constraints.sizes),
        resolutions: stringArray(constraints.resolutions),
        allowedSeconds: numberArray(
          constraints.allowedSeconds ?? constraints.allowed_seconds
        ),
        minSeconds: finiteNumber(
          constraints.minSeconds ?? constraints.min_seconds
        ),
        maxSeconds: finiteNumber(
          constraints.maxSeconds ?? constraints.max_seconds
        ),
        aspectRatios: stringArray(
          constraints.aspectRatios ?? constraints.aspect_ratios
        ),
        maxInputImages: finiteNumber(
          constraints.maxInputImages ?? constraints.max_input_images
        ),
        audio: typeof constraints.audio === "boolean" ? constraints.audio : undefined,
      },
      pricing: {
        from: finiteNumber(pricing.from),
        to: finiteNumber(pricing.to),
        unit: typeof pricing.unit === "string" ? pricing.unit : undefined,
      },
    });
  }
  return models;
}

export function isAppleTokenSpec(spec: ModelSpec): boolean {
  return spec.endpoint.startsWith(APPLETOKEN_PREFIX);
}

export function isAppleTokenVideoSpec(spec: ModelSpec): boolean {
  return spec.endpoint.startsWith(APPLETOKEN_VIDEO_PREFIX);
}

export function isAppleTokenImageSpec(spec: ModelSpec): boolean {
  return spec.endpoint.startsWith(APPLETOKEN_IMAGE_PREFIX);
}

export function appleTokenModelID(endpoint: string): string {
  if (!endpoint.startsWith(APPLETOKEN_PREFIX)) {
    throw new Error("This is not an AppleToken model.");
  }
  const parts = endpoint.split(":");
  if (parts.length < 3 || (parts[1] !== "video" && parts[1] !== "image")) {
    throw new Error("This AppleToken model endpoint is invalid.");
  }
  return parts.slice(2).join(":");
}

export async function quoteAppleToken(
  spec: ModelSpec,
  prompt: string,
  values: Record<string, JSONValue>,
  refDatas: Uint8Array[],
  endRefData: Uint8Array | null,
  assetReferences: Array<string | null>,
  signal: AbortSignal
): Promise<AppleTokenQuote> {
  if (!isAppleTokenSpec(spec)) {
    throw new Error("AppleToken quotes are only available for AppleToken models.");
  }

  const payload = buildPayload(
    spec,
    prompt,
    values,
    refDatas.map((bytes) => dataURI(bytes)),
    endRefData ? dataURI(endRefData) : null
  );
  payload.model = appleTokenModelID(spec.endpoint);

  const preparedAssets = assetReferences.filter(
    (reference): reference is string => typeof reference === "string"
  );
  if (isAppleTokenVideoSpec(spec) && preparedAssets.length > 0) {
    // AppleToken assets are reusable character/reference material, not start
    // frame URLs. The API requires them in input_references with an explicit
    // role, and rejects using an asset before its status is active.
    delete payload.image_url;
    delete payload.frame_images;
    payload.input_references = preparedAssets.map((reference) => ({
      type: "image",
      url: reference,
      role: "reference_image",
    }));
  }

  const response = await requestJSON("/quote", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal,
  });
  if (response.model !== payload.model) throw new Error("AppleToken quoted a different model. Refresh the catalog.");
  const quoteID = typeof response.quote_id === "string" ? response.quote_id : null;
  const price = numberField(response, "price");
  const available = numberField(response, "available");
  if (price < 0 || available < price) throw new Error("Insufficient AppleToken balance for this quote.");
  const expiresAt = typeof response.expires_at === "string"
    ? response.expires_at
    : new Date(Date.now() + 15 * 60_000).toISOString();
  return {
    quoteID,
    price,
    available,
    estimated: response.estimated === true,
    expiresAt,
  };
}

export async function prepareAppleTokenAsset(
  bytes: Uint8Array,
  mime: string,
  name: string,
  signal: AbortSignal
): Promise<AppleTokenAsset> {
  const created = await requestJSON("/assets", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ source: dataURI(bytes, mime), name, type: "image" }),
    signal,
  });
  const id = stringField(created, "id");
  const reference = stringField(created, "reference");
  let assetStatus = typeof created.status === "string" ? created.status : "processing";
  if (assetStatus === "active" || assetStatus === "ready") {
    return { id, reference, status: "active", type: "image" };
  }

  const deadline = Date.now() + ASSET_TIMEOUT_MS;
  while (Date.now() < deadline) {
    await sleep(ASSET_POLL_MS, signal);
    const asset = await requestJSON(`/assets/${id}`, { signal });
    assetStatus = typeof asset.status === "string" ? asset.status : "processing";
    if (assetStatus === "active" || assetStatus === "ready") {
      return {
        id,
        reference: typeof asset.reference === "string" ? asset.reference : reference,
        status: "active",
        type: "image",
      };
    }
    if (assetStatus === "failed") {
      throw new Error("AppleToken could not activate the reference image.");
    }
  }
  throw new Error("Timed out while AppleToken prepared the reference image.");
}

/** Read the account-level AppleToken asset library. This is the sync path for
 * assets created or updated in AppleToken's own portal. */
export async function listAppleTokenAssets(
  signal: AbortSignal
): Promise<AppleTokenAssetRecord[]> {
  const response = await requestJSON(
    "/assets?limit=100&type=image",
    { signal }
  );
  if (!Array.isArray(response.data)) {
    throw new Error("AppleToken returned an unreadable asset list.");
  }

  const assets: AppleTokenAssetRecord[] = [];
  for (const value of response.data) {
    if (typeof value !== "object" || value === null || Array.isArray(value)) continue;
    const id = value.id;
    const reference = value.reference;
    const status = value.status;
    const type = value.type;
    if (
      typeof id !== "string" ||
      typeof reference !== "string" ||
      (status !== "processing" && status !== "active" && status !== "failed") ||
      (type !== "image" && type !== "video" && type !== "audio")
    ) continue;
    assets.push({
      id,
      reference,
      status,
      type,
      name: typeof value.name === "string" && value.name.trim()
        ? value.name.trim()
        : id,
      sha256: typeof value.sha256 === "string" ? value.sha256 : null,
      bytes: typeof value.bytes === "number" ? value.bytes : null,
      createdAt: typeof value.created_at === "number" ? value.created_at : null,
    });
  }
  return assets;
}

/** Fetch the small account asset preview exposed by AppleToken. A missing
 * endpoint is treated as "no thumbnail" so asset references still work. */
export async function fetchAppleTokenAssetThumbnail(
  assetID: string,
  signal: AbortSignal
): Promise<string | null> {
  const response = await providerFetch(
    `/assets/${encodeURIComponent(assetID)}/thumbnail`,
    { signal }
  );
  if (response.status === 404) return null;
  if (!response.ok) return null;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.toLocaleLowerCase().startsWith("image/")) return null;
  return URL.createObjectURL(await response.blob());
}

export class AppleTokenClient implements FALClientLike {
  async generate(
    endpoint: string,
    _queued: boolean,
    payload: Record<string, JSONValue>,
    onUpdate: StatusUpdate,
    signal: AbortSignal
  ): Promise<MediaFile[]> {
    if (endpoint.startsWith(APPLETOKEN_IMAGE_PREFIX)) {
      onUpdate("GENERATING", null);
      return generateImages(payload, signal);
    }

    if (!endpoint.startsWith(APPLETOKEN_VIDEO_PREFIX)) {
      throw new Error("Unknown AppleToken media endpoint.");
    }
    const quoteID = typeof payload.quote_id === "string" ? payload.quote_id : null;
    if (!quoteID) {
      throw new Error("Get a fresh AppleToken quote before generating.");
    }

    const submitted = await requestJSON("/videos/generations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ quote_id: quoteID, confirm: true }),
      signal,
    });
    const jobID = stringField(submitted, "id");
    onUpdate("PROCESSING", jobID);

    const deadline = Date.now() + JOB_TIMEOUT_MS;
    while (Date.now() < deadline) {
      const job = await requestJSON(`/videos/${jobID}`, { signal });
      const state = typeof job.status === "string" ? job.status : "processing";
      onUpdate(state.toUpperCase(), jobID);
      if (state === "completed") {
        const response = await providerFetch(
          `/videos/${jobID}/content`,
          { signal }
        );
        if (!response.ok) {
          throw new Error(`AppleToken could not download the video (HTTP ${response.status}).`);
        }
        return [{
          bytes: new Uint8Array(await response.arrayBuffer()),
          fileExtension: "mp4",
        }];
      }
      if (state === "failed") {
        const detail = errorMessage(job);
        throw new Error(`AppleToken generation failed${detail ? `: ${detail}` : "."}`);
      }
      await sleep(JOB_POLL_MS, signal);
    }
    throw new Error("Timed out waiting for AppleToken video generation.");
  }

  async generateText(): Promise<string> {
    throw new Error("Prompt improvement is not connected for AppleToken models yet.");
  }
}

async function generateImages(
  payload: Record<string, JSONValue>,
  signal: AbortSignal
): Promise<MediaFile[]> {
  const response = await requestJSON("/images/generations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal,
  });
  if (!Array.isArray(response.data) || response.data.length === 0) {
    throw new Error("AppleToken returned no images.");
  }

  const files: MediaFile[] = [];
  for (const value of response.data) {
    if (typeof value !== "object" || value === null || Array.isArray(value)) continue;
    let bytes: Uint8Array | null = null;
    if (typeof value.b64_json === "string") {
      bytes = decodeBase64(value.b64_json);
    } else if (typeof value.url === "string") {
      const imageResponse = await httpFetch(value.url, { signal });
      if (!imageResponse.ok) {
        throw new Error(`AppleToken could not download an image (HTTP ${imageResponse.status}).`);
      }
      bytes = new Uint8Array(await imageResponse.arrayBuffer());
    }
    if (bytes) {
      files.push({ bytes, fileExtension: imageExtension(bytes) });
    }
  }
  if (files.length === 0) {
    throw new Error("AppleToken returned image data in an unreadable format.");
  }
  return files;
}

function decodeBase64(value: string): Uint8Array {
  const raw = atob(value);
  const bytes = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index++) {
    bytes[index] = raw.charCodeAt(index);
  }
  return bytes;
}

function imageExtension(bytes: Uint8Array): string {
  if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return "png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "jpeg";
  }
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") {
    return "webp";
  }
  return "png";
}

async function requestJSON(
  url: string,
  init: RequestInit
): Promise<Record<string, JSONValue>> {
  const response = await providerFetch(url, init);
  const text = await response.text();
  if (!response.ok) {
    const detail = text.trim().slice(0, 500);
    throw new Error(
      `AppleToken returned HTTP ${response.status}${detail ? `: ${detail}` : ""}`
    );
  }
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new Error("not an object");
    }
    return parsed as Record<string, JSONValue>;
  } catch {
    throw new Error(`AppleToken returned an unreadable response: ${text.slice(0, 200)}`);
  }
}

function objectValue(value: JSONValue | undefined): Record<string, JSONValue> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value
    : {};
}

function stringArray(value: JSONValue | undefined): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const items = value.filter((item): item is string => typeof item === "string");
  return items.length > 0 ? items : undefined;
}

function numberArray(value: JSONValue | undefined): number[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const items = value.filter(
    (item): item is number => typeof item === "number" && Number.isFinite(item)
  );
  return items.length > 0 ? items : undefined;
}

function finiteNumber(value: JSONValue | undefined): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function stringField(value: Record<string, JSONValue>, key: string): string {
  const field = value[key];
  if (typeof field !== "string" || field.length === 0) {
    throw new Error(`AppleToken response is missing ${key}.`);
  }
  return field;
}

function numberField(value: Record<string, JSONValue>, key: string): number {
  const field = value[key];
  if (typeof field !== "number" || !Number.isFinite(field)) {
    throw new Error(`AppleToken response is missing ${key}.`);
  }
  return field;
}

function errorMessage(value: Record<string, JSONValue>): string | null {
  const error = value.error;
  if (typeof error === "string") return error;
  if (typeof error === "object" && error !== null && !Array.isArray(error)) {
    return typeof error.message === "string" ? error.message : JSON.stringify(error);
  }
  return null;
}
