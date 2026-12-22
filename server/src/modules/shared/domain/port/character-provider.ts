export interface CharacterProvider {
  /** The full profile (name, style, voice, rules): read by the AI that writes prompts and captions. */
  profile(): Promise<string>;
  /** Her appearance in a few lines, for the image model. Empty when not filled in. */
  look(): Promise<string>;
  characterName(): Promise<string | null>;
}
