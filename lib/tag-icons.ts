import type { LucideIcon } from "lucide-react";
import type { TagIconId } from "@/lib/space-tags";
import {
  Bath, BedDouble, Camera, CircleQuestionMark, DoorOpen, Flag, Gem, Heart, Info, Landmark, Leaf, Lightbulb,
  Link2, MapPin, Sofa, Sparkles, Star, TriangleAlert, Utensils, Video, Wrench
} from "lucide-react";
import { __iconNode as info } from "lucide-react/dist/esm/icons/info.mjs";
import { __iconNode as star } from "lucide-react/dist/esm/icons/star.mjs";
import { __iconNode as camera } from "lucide-react/dist/esm/icons/camera.mjs";
import { __iconNode as video } from "lucide-react/dist/esm/icons/video.mjs";
import { __iconNode as link } from "lucide-react/dist/esm/icons/link-2.mjs";
import { __iconNode as pin } from "lucide-react/dist/esm/icons/map-pin.mjs";
import { __iconNode as wrench } from "lucide-react/dist/esm/icons/wrench.mjs";
import { __iconNode as alert } from "lucide-react/dist/esm/icons/triangle-alert.mjs";
import { __iconNode as question } from "lucide-react/dist/esm/icons/circle-question-mark.mjs";
import { __iconNode as door } from "lucide-react/dist/esm/icons/door-open.mjs";
import { __iconNode as utensils } from "lucide-react/dist/esm/icons/utensils.mjs";
import { __iconNode as bed } from "lucide-react/dist/esm/icons/bed-double.mjs";
import { __iconNode as bath } from "lucide-react/dist/esm/icons/bath.mjs";
import { __iconNode as sofa } from "lucide-react/dist/esm/icons/sofa.mjs";
import { __iconNode as lightbulb } from "lucide-react/dist/esm/icons/lightbulb.mjs";
import { __iconNode as landmark } from "lucide-react/dist/esm/icons/landmark.mjs";
import { __iconNode as flag } from "lucide-react/dist/esm/icons/flag.mjs";
import { __iconNode as heart } from "lucide-react/dist/esm/icons/heart.mjs";
import { __iconNode as gem } from "lucide-react/dist/esm/icons/gem.mjs";
import { __iconNode as leaf } from "lucide-react/dist/esm/icons/leaf.mjs";
import { __iconNode as sparkles } from "lucide-react/dist/esm/icons/sparkles.mjs";

type IconNode = [string, Record<string, string>][];

/** The icons a tag's disc can carry, like a Mattertag's icon: shown in the space, the list and the card. */
export const tagIcons = [
  { id: "info", label: "Information", Icon: Info, node: info },
  { id: "star", label: "Highlight", Icon: Star, node: star },
  { id: "camera", label: "Photo", Icon: Camera, node: camera },
  { id: "video", label: "Video", Icon: Video, node: video },
  { id: "link", label: "Link", Icon: Link2, node: link },
  { id: "pin", label: "Place", Icon: MapPin, node: pin },
  { id: "landmark", label: "Landmark", Icon: Landmark, node: landmark },
  { id: "question", label: "Question", Icon: CircleQuestionMark, node: question },
  { id: "alert", label: "Caution", Icon: TriangleAlert, node: alert },
  { id: "wrench", label: "Maintenance", Icon: Wrench, node: wrench },
  { id: "door", label: "Entrance", Icon: DoorOpen, node: door },
  { id: "utensils", label: "Kitchen", Icon: Utensils, node: utensils },
  { id: "bed", label: "Bedroom", Icon: BedDouble, node: bed },
  { id: "bath", label: "Bathroom", Icon: Bath, node: bath },
  { id: "sofa", label: "Living", Icon: Sofa, node: sofa },
  { id: "lightbulb", label: "Idea", Icon: Lightbulb, node: lightbulb },
  { id: "flag", label: "Flag", Icon: Flag, node: flag },
  { id: "heart", label: "Favorite", Icon: Heart, node: heart },
  { id: "gem", label: "Detail", Icon: Gem, node: gem },
  { id: "leaf", label: "Nature", Icon: Leaf, node: leaf },
  { id: "sparkles", label: "Feature", Icon: Sparkles, node: sparkles }
] as const satisfies readonly { id: TagIconId; label: string; Icon: LucideIcon; node: IconNode }[];

export function tagIcon(id: string | undefined): (typeof tagIcons)[number] | undefined {
  return id ? tagIcons.find(icon => icon.id === id) : undefined;
}

const escapeAttribute = (value: string) => value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/** An icon as standalone SVG markup in a color, for drawing onto a canvas. */
export function tagIconSvg(id: string, color: string, size = 24, strokeWidth = 2.25) {
  const icon = tagIcon(id);
  if (!icon) return null;
  const shapes = (icon.node as IconNode).map(([tag, attributes]) => `<${tag} ${Object.entries(attributes).filter(([name]) => name !== "key")
    .map(([name, value]) => `${name}="${escapeAttribute(value)}"`).join(" ")}/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${escapeAttribute(color)}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round">${shapes}</svg>`;
}
