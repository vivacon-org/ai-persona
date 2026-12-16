export type Styles = {
  badge: string;
  big: string;
  expired: string;
  "hot-card": string;
  "hot-row": string;
  hotCard: string;
  hotRow: string;
  link: string;
  "media-poster": string;
  "media-thumbnail": string;
  mediaPoster: string;
  mediaThumbnail: string;
  panel: string;
  small: string;
  today: string;
  todo: string;
};

export type ClassNames = keyof Styles;

declare const styles: Styles;

export default styles;
