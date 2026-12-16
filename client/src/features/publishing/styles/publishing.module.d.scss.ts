export type Styles = {
  avatar: string;
  checks: string;
  col: string;
  dots: string;
  error: string;
  grow: string;
  images: string;
  "img-row": string;
  imgRow: string;
  "media-thumbnail": string;
  mediaThumbnail: string;
  mini: string;
  on: string;
  order: string;
  phone: string;
  "phone-caption": string;
  "phone-head": string;
  phoneCaption: string;
  phoneHead: string;
  pick: string;
  pickgrid: string;
  "post-media-strip": string;
  postMediaStrip: string;
  "publication-row": string;
  publicationRow: string;
  selected: string;
  warn: string;
};

export type ClassNames = keyof Styles;

declare const styles: Styles;

export default styles;
