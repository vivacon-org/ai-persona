export interface PersonaProvider {
  profile(): Promise<string>;
  characterName(): Promise<string | null>;
}
