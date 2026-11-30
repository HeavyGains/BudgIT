import Link from "next/link";
import { Screen } from "@/components/Screen";

export default function NotFound() {
  return (
    <Screen title="Page not found" intro="That screen does not exist.">
      <Link href="/" className="button button--primary">
        Go home
      </Link>
    </Screen>
  );
}
