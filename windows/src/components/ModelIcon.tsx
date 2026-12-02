/// <reference types="vite/client" />
// Usage: show the model family mark next to its accessible text label.
import families from "../../../Sources/ModelIconFamilies.json";

const marks = import.meta.glob<string>("../../../Sources/Assets.xcassets/model-*.imageset/mark.png", {
  eager: true, import: "default", query: "?url",
});

export default function ModelIcon({ name }: { name: string }) {
  const normalized = name.toLowerCase().replace(/[^a-z0-9]/g, "");
  const family = families.find(id => normalized.includes(id)) ?? "other";
  const src = marks[`../../../Sources/Assets.xcassets/model-${family}.imageset/mark.png`];
  return <img src={src} alt="" aria-hidden="true" className="model-family-icon" />;
}
