import type { BuiltinPetKind } from "../../core/petLibrary";
import { chaosGooseRenderer } from "./chaosGoose";
import { chillCapybaraRenderer } from "./chillCapybara";
import { orangeCatRenderer } from "./orangeCat";
import { pixelShibaRenderer } from "./pixelShiba";
import type { CharacterRenderer } from "./types";

const CHARACTER_RENDERERS: Record<BuiltinPetKind, CharacterRenderer> = {
  "orange-cat": orangeCatRenderer,
  "chaos-goose": chaosGooseRenderer,
  "pixel-shiba": pixelShibaRenderer,
  "chill-capybara": chillCapybaraRenderer,
};

export function getCharacterRenderer(
  kind: BuiltinPetKind | undefined
): CharacterRenderer {
  if (kind && CHARACTER_RENDERERS[kind]) {
    return CHARACTER_RENDERERS[kind];
  }
  return orangeCatRenderer;
}

export {
  chaosGooseRenderer,
  chillCapybaraRenderer,
  orangeCatRenderer,
  pixelShibaRenderer,
};
export type {
  CharacterDrawContext,
  CharacterGeometry,
  CharacterRenderer,
} from "./types";
