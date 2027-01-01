import { redirect } from "next/navigation";

export default function InstallPage() {
  // The shared app now has one identity. Old installation URLs remain valid.
  redirect("/");
}
