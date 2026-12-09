import Link from "next/link";
import { API_KEY_WHEN } from "@/lib/setup-prompt";

export function ApiKeyAside() {
  const [before, after] = API_KEY_WHEN.split("API key");
  return <p className="api-key-aside">{before}<Link href="/developers#api-key">API key</Link>{after}</p>;
}
