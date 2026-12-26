import actionMenu from "@/shared/components/action-menu.module.scss";
import appDropdown from "@/shared/components/app-dropdown.module.scss";
import comparisonGrid from "@/shared/components/comparison-grid.module.scss";
import fileDropZone from "@/shared/components/file-drop-zone.module.scss";
import iconButton from "@/shared/components/icon-button.module.scss";
import multiSelectDropdown from "@/shared/components/multi-select-dropdown.module.scss";
import notificationBadge from "@/shared/components/notification-badge.module.scss";
import base from "./base.module.scss";

export default {
  ...actionMenu,
  ...appDropdown,
  ...comparisonGrid,
  ...fileDropZone,
  ...iconButton,
  ...multiSelectDropdown,
  ...notificationBadge,
  ...base,
};
