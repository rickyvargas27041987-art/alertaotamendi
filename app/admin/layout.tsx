import type { Metadata } from "next";
import type { ReactNode } from "react";
import MonitorSession from "../components/MonitorSession";
import { MONITOR_NAME, brandMetadataIcons } from "@/lib/brand";

export const metadata: Metadata = {
    title: MONITOR_NAME,
    applicationName: MONITOR_NAME,
    manifest: "/monitor-manifest.webmanifest",
    icons: brandMetadataIcons("monitor"),
    appleWebApp: { capable: true, title: MONITOR_NAME, statusBarStyle: "black-translucent" },
};

export default function AdminLayout({ children }: { children: ReactNode }) {
  return <MonitorSession>{children}</MonitorSession>;
}
