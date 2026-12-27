import Dashboard from "@/components/Dashboard";
import { getSourceById, listFolders, listSources } from "@/lib/db";

export const dynamic = "force-dynamic";

export default function Page() {
  const folders = listFolders();
  const entries = listSources();
  const first = entries[0] ? getSourceById(entries[0].id) : undefined;
  return <Dashboard initialFolders={folders} initialEntries={entries} initialDocument={first} />;
}
