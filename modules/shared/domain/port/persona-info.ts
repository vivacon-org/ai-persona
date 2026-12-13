export interface PersonaInfo {
  profile(): Promise<string>;
  characterName(): Promise<string | null>;
}
