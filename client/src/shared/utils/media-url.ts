export const mediaUrl: (key: string) => string = (key: string) =>
  "/media/" + key.split("/").map(encodeURIComponent).join("/");
