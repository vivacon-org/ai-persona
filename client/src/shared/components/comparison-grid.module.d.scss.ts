export type Styles = {
  compare: string;
  expired: string;
};

export type ClassNames = keyof Styles;

declare const styles: Styles;

export default styles;
