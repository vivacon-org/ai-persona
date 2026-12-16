export type Styles = {
  active: string;
  "app-dropdown-chevron": string;
  "app-dropdown-compact": string;
  "app-dropdown-options": string;
  "app-dropdown-trigger": string;
  "app-dropdown-value": string;
  "app-nav": string;
  appDropdownChevron: string;
  appDropdownCompact: string;
  appDropdownOptions: string;
  appDropdownTrigger: string;
  appDropdownValue: string;
  appNav: string;
  brand: string;
  collapsed: string;
  dot: string;
  label: string;
  logo: string;
  "nav-foot": string;
  "nav-items": string;
  "nav-preferences": string;
  "nav-spacer": string;
  navFoot: string;
  navItems: string;
  navPreferences: string;
  navSpacer: string;
  "notification-badge": string;
  notificationBadge: string;
  off: string;
  on: string;
  "sidebar-label-in": string;
  "sidebar-toggle": string;
  sidebarLabelIn: string;
  sidebarToggle: string;
};

export type ClassNames = keyof Styles;

declare const styles: Styles;

export default styles;
