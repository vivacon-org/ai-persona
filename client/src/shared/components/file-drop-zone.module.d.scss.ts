export type Styles = {
  drop: string;
  over: string;
};

export type ClassNames = keyof Styles;

declare const styles: Styles;

export default styles;
