import type { JSX } from "react";
const ICON_PATHS: Record<string, string> = {
  "media-stack": "M8 3h11a2 2 0 0 1 2 2v11H8zM3 8v11a2 2 0 0 0 2 2h11",
  "sidebar-collapse": "M15 6 9 12 15 18",
  "chevron-left": "M15 6 9 12 15 18",
  "chevron-right": "M9 6 15 12 9 18",
  "chevron-down": "M6 9 12 15 18 9",
  check: "M5 12 10 17 19 8",
  more: "M5 11.5v1M12 11.5v1M19 11.5v1M4.5 12h1M11.5 12h1M18.5 12h1",
  theme: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 0v20",
  sun: "M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5",
  moon: "M21 13a9 9 0 1 1-10-10 8 8 0 0 0 10 10Z",
  globe: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM2 12h20M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20Z",
  today: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z",
  dashboard: "M3 3v18h18M7 14l4-4 4 2 5-7",
  "metric-views": "M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Zm7 0a3 3 0 1 0 6 0 3 3 0 0 0-6 0Z",
  "metric-likes": "M20.8 5.7a5 5 0 0 0-7.1 0L12 7.4l-1.7-1.7a5 5 0 0 0-7.1 7.1L12 21l8.8-8.2a5 5 0 0 0 0-7.1Z",
  "metric-reactions": "M22 12a10 10 0 1 0-20 0 10 10 0 0 0 20 0ZM8 14a4.5 4.5 0 0 0 8 0M9 9h.01M15 9h.01",
  "metric-comments":
    "M21 11.5a8.4 8.4 0 0 1-8.8 8.1 10 10 0 0 1-3.6-.7L4 21l1.6-4A7.7 7.7 0 0 1 3 11.5a9 9 0 1 1 18 0Z",
  "metric-shares": "M14 4v4C8 8 4 12 3 19c2.7-3.7 6-5.7 11-5.7v4.2L21 11l-7-7Z",
  "metric-reach":
    "M16 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2m18 0v-2a4 4 0 0 0-3-3.9M13.5 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm3-3.8a4 4 0 0 1 0 7.6",
  "metric-saved": "M6 4h12v17l-6-4-6 4V4Z",
  trends: "M3 17l6-6 4 4 8-8M15 7h6v6",
  refresh: "M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5M21 12a9 9 0 0 1-15 6.7L3 16M3 21v-5h5",
  lock: "M6 11h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1ZM8 11V7a4 4 0 0 1 8 0v4",
  shield: "M12 3l8 3v6c0 4.5-3.2 7.7-8 9-4.8-1.3-8-4.5-8-9V6ZM8.7 12l2.4 2.4 4.4-4.6",
  devices: "M4 5h16v3M4 5v11h7M2 19h9M15 11h6v9h-6Z",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5",
  "log-out": "M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5M16 8l4 4-4 4M20 12H9",
  persona: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
  candidates:
    "M12 3l1.9 4.6L18.5 9l-4.6 1.9L12 15.5l-1.9-4.6L5.5 9l4.6-1.4zM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9zM5 15l.6 1.4L7 17l-1.4.6L5 19l-.6-1.4L3 17l1.4-.6z",
  watermark:
    "M20 5.5 14.5 11m-9 9L11 14.5M14.5 11 19 6.5a2.1 2.1 0 0 0-3-3L11.5 8m3 3-3-3m0 0L4 15.5V20h4.5L16 12.5M4 20h16",
  publish: "M22 2 11 13M22 2l-7 20-4-9-9-4z",
  autopilot: "M3 10h18M8 2v4M16 2v4M5 4h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z",
  earn: "M12 2v20M17 5.5H9.5a3.25 3.25 0 0 0 0 6.5h5a3.25 3.25 0 0 1 0 6.5H6",
  inbox: "M22 12h-6l-2 3h-4l-2-3H2M5.5 5h13L22 12v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6z",
  setup:
    "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
};

export function Icon({ name, size = 18 }: { name: string; size?: number }): JSX.Element {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={ICON_PATHS[name] ?? ""} />
    </svg>
  );
}
