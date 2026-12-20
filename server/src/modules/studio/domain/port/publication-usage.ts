export interface PublicationUsage {
  usedResultIds(): Promise<Set<string>>;
  pendingResultIds(): Promise<Set<string>>;
}
