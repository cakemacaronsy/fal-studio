// Usage: normalize bundled and live model metadata with the same rules.
import type { AppleTokenCatalogModel, JSONValue } from "./types";

export function parseModels(rows: JSONValue[]): AppleTokenCatalogModel[] {
  const models: AppleTokenCatalogModel[] = [];
  for (const value of rows) {
    if (typeof value !== "object" || value === null || Array.isArray(value)) continue;
    const id = value.id;
    const modality = value.modality;
    if (
      typeof id !== "string" ||
      (modality !== "image" && modality !== "video")
    ) continue;

    if ((value.status && value.status !== "active") || objectValue(value.availability).state === "unavailable") continue;
    const constraints = objectValue(value.constraints);
    const pricing = objectValue(value.pricing);
    const formats = stringArray(constraints.responseFormats);
    if (modality === "image" && !formats?.some(f => f === "url" || f === "b64_json")) continue;
    const ref = typeof value.ref === "string" ? value.ref : id;
    if ([ref, id, value.label, value.upstream_model].some(name => typeof name === "string" && /grok|glm[- ]image/i.test(name))) continue;
    if (["gmi/z-image", "gmi/flux2-dev", "gmi/flux2-klein", "gmi/bria-fibo-generate-1.5"].includes(ref.toLowerCase())) continue;
    if (ref.toLowerCase() === "gmi/kling-o1-image-to-video") continue;
    if (/minimax-h3-regeneration|lip-sync|face-recognition|avatar|motion-control|tts|identify-face|vcube-video-|video-upscale/i.test(ref)) continue;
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
