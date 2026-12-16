export type Styles = {
  inactive: string;
  "notification-badge": string;
  notificationBadge: string;
};

export type ClassNames = keyof Styles;

declare const styles: Styles;

export default styles;
