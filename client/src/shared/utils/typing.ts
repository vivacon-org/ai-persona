export const typing: (event: KeyboardEvent) => boolean = (event: KeyboardEvent) => {
  const target: HTMLElement | null = event.target as HTMLElement | null;
  return (
    !!target &&
    (target.tagName === "INPUT" ||
      target.tagName === "TEXTAREA" ||
      target.tagName === "SELECT" ||
      target.isContentEditable)
  );
};
